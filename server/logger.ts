import pino from 'pino';
import { samarkanLog } from './cctv/penyamaran';
import { env, isProd } from './env';
import { logBuffer } from './mcp/log-buffer';
import { registerProcessLogger } from './ssr-log';

// Bun.isStandaloneExecutable is true when running inside a compiled binary (bun build --compile).
// In binary mode we avoid pino-pretty's worker threads and file-based logging.
const isStandalone = Bun.isStandaloneExecutable;

// In-memory ring buffer feeding the MCP log tools and /dev/server-logs. Layered
// into every mode (dev, prod, binary) at info+ so operators and agents can read
// recent lifecycle lines and errors without shell access.
const bufferStream = { stream: logBuffer.asWritable(), level: 'info' as const };

const KEDALAMAN_MAKS = 3;
const KUNCI_TERSTRUKTUR = new Set(['modul', 'jenis', 'level', 'kodeHttp']);

/** Samarkan nilai meta: string sampai kedalaman 3, Error jadi `Nama: pesan` (tanpa stack), sisanya dilepas. */
function samarkanNilai(v: unknown, dalam: number): unknown {
  if (typeof v === 'string') return samarkanLog(v);
  if (v instanceof Error) return samarkanLog(`${v.name}: ${v.message}`);
  if (v === null || typeof v !== 'object') return v;
  if (dalam >= KEDALAMAN_MAKS) return '[dalam]';
  if (Array.isArray(v)) return v.map((x) => samarkanNilai(x, dalam + 1));
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) {
    if (v instanceof Date) return v;
    // Objek non-polos (kelas, Map, URL) akan di-stringify pino setelah hook: ubah jadi teks tersamar sekarang.
    if (v instanceof URL) return samarkanLog(v.href);
    let teks: string;
    try {
      teks = JSON.stringify(v) ?? String(v);
    } catch {
      teks = String(v);
    }
    return samarkanLog(teks);
  }
  const hasil: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    // Field terstruktur yang dipakai penyaring Server log tidak pernah disamarkan di tingkat atas.
    hasil[k] = dalam === 0 && KUNCI_TERSTRUKTUR.has(k) ? x : samarkanNilai(x, dalam + 1);
  }
  return hasil;
}

/** Argumen pemanggilan logger setelah disamarkan: msg, string di meta (kedalaman 3), dan Error. */
export function samarkanArgumenLog(args: unknown[]): unknown[] {
  const [a, ...sisa] = args;
  if (typeof a === 'string') return [samarkanLog(a), ...sisa.map((x) => samarkanNilai(x, 1))];
  const [msg, ...lain] = sisa;
  const pesan = typeof msg === 'string' ? samarkanLog(msg) : undefined;
  if (a instanceof Error) {
    const teks = samarkanLog(`${a.name}: ${a.message}`);
    return [{ galat: teks }, pesan ?? teks, ...lain];
  }
  return [samarkanNilai(a, 0), pesan, ...lain];
}

/** Hook pino: setiap msg dan meta disamarkan sebelum sampai ke stdout, berkas, maupun logBuffer. */
const hooks = {
  logMethod(this: pino.Logger, args: unknown[], method: pino.LogFn) {
    return (method as (...a: unknown[]) => void).apply(this, samarkanArgumenLog(args));
  },
};

async function createLogger() {
  if (isStandalone) {
    // Binary mode: stdout-only JSON logging — no worker threads, no FS writes.
    // Log rotation at the process-manager / container layer (systemd, Docker, etc.).
    return pino(
      { level: 'info', base: { env: env.NODE_ENV }, hooks },
      pino.multistream([{ stream: process.stdout, level: 'info' as const }, bufferStream]),
    );
  }
  if (isProd) {
    // Regular prod (bun run start): stdout + daily-rotating log file via pino-roll.
    // pino-roll's build() creates a SonicBoom stream (no worker threads).
    // pino-roll v4 takes a single options object (v3 took `(file, opts)`).
    const build = (await import('pino-roll')).default;
    const rollStream = await build({
      file: 'logs/app.log',
      frequency: 'daily',
      size: '10m',
      limit: { count: 7 },
      mkdir: true,
    });
    return pino(
      { level: 'info', base: { env: env.NODE_ENV }, hooks },
      pino.multistream([
        { stream: process.stdout, level: 'info' as const },
        { stream: rollStream, level: 'warn' as const },
        bufferStream,
      ]),
    );
  }
  // Dev: pretty console (worker thread) layered with the MCP buffer via multistream. Log warn ke atas juga
  // ditulis ke logs/app.log (seperti prod) supaya tahan restart; di tes tidak ada berkas.
  const berkas =
    env.NODE_ENV === 'test'
      ? []
      : [
          {
            stream: await (await import('pino-roll')).default({
              file: 'logs/app.log',
              frequency: 'daily',
              size: '10m',
              limit: { count: 7 },
              mkdir: true,
            }),
            level: 'warn' as const,
          },
        ];
  return pino(
    { level: 'debug', base: { env: env.NODE_ENV }, hooks },
    pino.multistream([
      ...berkas,
      {
        stream: pino.transport({
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' },
        }),
        level: 'debug' as const,
      },
      bufferStream,
    ]),
  );
}

// Process-wide singleton: server modules imported from app/ are bundled again
// into build/server/index.js (and re-evaluated on Vite SSR reloads). Without this
// each copy would open its own pino-roll writer and pino-pretty worker.
const g = globalThis as typeof globalThis & { __makuroLogger?: pino.Logger };
g.__makuroLogger ??= await createLogger();
export const logger: pino.Logger = g.__makuroLogger;
// Let the SSR entry log through this instance without importing pino (see ssr-log.ts).
registerProcessLogger(logger);
