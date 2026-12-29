/**
 * Boot a production server (script or compiled binary) on a free port, run the
 * black-box checks, print a table, exit non-zero on any failure.
 *
 *   bun scripts/smoke-server.ts ./makuro-template
 *   bun scripts/smoke-server.ts bun run server/prod.ts
 *   SMOKE_PORT=3090 bun scripts/smoke-server.ts ./makuro-template    (fixed port)
 *
 * Deliberately ignores PORT/NODE_ENV from the auto-loaded .env: the dev server
 * usually owns PORT, and a smoke run must exercise production mode.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runChecks } from './smoke-server.checks';

const cmd = process.argv.slice(2);
if (cmd.length === 0) {
  console.error('Pemakaian: bun scripts/smoke-server.ts <perintah server…>');
  process.exit(2);
}
if (process.env.SMOKE_PORT && Number(process.env.SMOKE_PORT) === Number(process.env.PORT)) {
  console.error('SMOKE_PORT sama dengan PORT dev server — pilih port lain.');
  process.exit(2);
}
const port = Number(process.env.SMOKE_PORT ?? 3090 + Math.floor(Math.random() * 500));
if (port === 3005) {
  console.error('Port 3005 milik server dev pengguna — pilih port lain.');
  process.exit(2);
}
const base = `http://localhost:${port}`;
const BOOT_TIMEOUT_MS = 30_000;
// SQLite sementara: storage/app.db pengguna tidak tersentuh; folder dihapus di akhir.
const tmpDir = mkdtempSync(path.join(tmpdir(), 'smoke-server-'));

// "bun" → executable Bun yang sedang berjalan (di Windows `bun` bisa berupa shim .ps1 yang tidak bisa di-spawn).
if (cmd[0] === 'bun') cmd[0] = process.execPath;

const child = Bun.spawn(cmd, {
  cwd: path.join(import.meta.dir, '..'),
  env: {
    ...process.env,
    PORT: String(port),
    DATABASE_FILE: path.join(tmpDir, 'smoke.db'),
    NODE_ENV: process.env.SMOKE_NODE_ENV ?? 'production',
    // The spoof check needs a server that trusts no proxy, whatever .env/shell set.
    TRUSTED_PROXIES: '',
  },
  stdout: 'pipe',
  stderr: 'pipe',
});
const started = Date.now();
let up = false;
while (Date.now() - started < BOOT_TIMEOUT_MS) {
  try {
    const r = await fetch(`${base}/api/version`);
    if (r.ok) {
      up = true;
      break;
    }
  } catch {
    // not listening yet
  }
  if (child.exitCode !== null) break;
  await Bun.sleep(300);
}
// `bun run <skrip>` menjalankan server sebagai proses cucu; di Windows child.kill() tidak ikut
// menghentikannya (port tetap terpakai), jadi hentikan seluruh pohon proses.
const killTree = () => {
  if (child.exitCode !== null) return;
  if (process.platform === 'win32')
    Bun.spawnSync(['taskkill', '/pid', String(child.pid), '/T', '/F'], {
      stdout: 'ignore',
      stderr: 'ignore',
    });
  child.kill();
};
const finish = async (code: number) => {
  killTree();
  await child.exited;
  try {
    rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // berkas WAL masih terkunci sesaat di Windows; folder temp dibiarkan
  }
  process.exit(code);
};
if (!up) {
  console.error(`Server tidak siap dalam ${BOOT_TIMEOUT_MS / 1000}s (exit ${child.exitCode}).`);
  // Kill first: a still-running server never closes stderr, so reading it would hang forever.
  killTree();
  console.error(await new Response(child.stderr).text());
  await finish(1);
}

const version = (await (await fetch(`${base}/api/version`)).json()) as Record<string, string>;
console.log(
  `\n${cmd.join(' ')}  →  ${base}  (${version.name} v${version.version}, env=${version.env}, bun ${version.bun})\n`,
);
const results = await runChecks(base);
for (const r of results) console.log(`${r.ok ? '✅' : '❌'} ${r.name.padEnd(42)} ${r.detail}`);
const failed = results.filter((r) => !r.ok);
console.log(
  `\n${results.length - failed.length}/${results.length} pemeriksaan lulus${failed.length ? ` — ${failed.length} GAGAL` : ''}\n`,
);
if (version.env !== 'production')
  console.log(
    `⚠️  env=${version.env}: server tidak berjalan dalam mode production (NODE_ENV dari .env?).\n`,
  );
await finish(failed.length ? 1 : 0);
