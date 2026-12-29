/**
 * Server log (/api/app/log-server...): baca-saja atas `logBuffer` dalam bentuk `BarisLog` yang terbaca.
 * HANYA super-admin (anonim 401, lainnya 403). Keluaran disamarkan sekali lagi (penyamaran ganda: hook
 * `logger.ts` sudah menyamarkan saat entri masuk) supaya alamat CCTV tidak pernah keluar lewat API ini.
 * Didaftarkan di server/api/app.ts.
 */
import { Elysia } from 'elysia';
import { samarkanLog } from '../cctv/penyamaran';
import { resolveActor } from '../guard';
import { type BarisLog, keBaris, MODUL_LOG, type NilaiRincian } from '../log/format';
import { LEVEL_NUMBERS, type LogEntry, logBuffer } from '../mcp/log-buffer';
import { ROLES } from '../permissions';

export const LIMIT_BAWAAN = 200;
export const LIMIT_MAKS = 500;
export const LIMIT_UNDUH = 2000;
const SATU_JAM_MS = 3_600_000;
const LEVEL_URUT: Record<BarisLog['level'], number> = { info: 0, warn: 1, error: 2 };

type Jawab = (kode: number, isi: { error: string; code: string }) => unknown;

interface Penyaring {
  level?: BarisLog['level'];
  modul?: string;
  kamera?: string;
  sejak?: number;
  sampai?: number;
  q?: string;
  sebelum?: number;
}

const samarkanNilai = (v: NilaiRincian): NilaiRincian =>
  typeof v === 'string' ? samarkanLog(v) : v;

/** Samarkan lagi semua teks pada satu baris (penyamaran ganda). */
export function samarkanBaris(b: BarisLog): BarisLog {
  const rincian: Record<string, NilaiRincian> = {};
  for (const [k, v] of Object.entries(b.rincian)) rincian[samarkanLog(k)] = samarkanNilai(v);
  const hasil: BarisLog = { ...b, pesan: samarkanLog(b.pesan), rincian };
  if (b.kameraId) hasil.kameraId = samarkanLog(b.kameraId);
  if (b.simpangId) hasil.simpangId = samarkanLog(b.simpangId);
  return hasil;
}

function parseWaktu(s: string | undefined): number | null | undefined {
  if (s === undefined || s === '') return undefined;
  const ms = /^\d+$/.test(s) ? Number(s) : Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

function parseAngka(s: string | undefined): number | null | undefined {
  if (s === undefined || s === '') return undefined;
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/** Ubah query string menjadi penyaring; mengembalikan pesan galat bila ada nilai yang tidak sah. */
function bacaPenyaring(
  query: Record<string, string | undefined>,
  maks: number,
  bawaan: number,
): { penyaring: Penyaring; limit: number } | { galat: string } {
  const p: Penyaring = {};
  // `?q=a&q=b` datang sebagai larik: pakai nilai pertama.
  for (const k of Object.keys(query)) {
    const v = query[k] as unknown;
    if (Array.isArray(v)) query[k] = typeof v[0] === 'string' ? v[0] : undefined;
  }
  if (query.level) {
    if (!Object.hasOwn(LEVEL_URUT, query.level))
      return { galat: 'Level harus info, warn, atau error.' };
    p.level = query.level as BarisLog['level'];
  }
  if (query.modul) {
    if (!(MODUL_LOG as readonly string[]).includes(query.modul))
      return { galat: 'Modul tidak dikenal.' };
    p.modul = query.modul;
  }
  if (query.kamera) p.kamera = query.kamera;
  if (query.q) p.q = query.q.toLowerCase();
  const sejak = parseWaktu(query.sejak);
  const sampai = parseWaktu(query.sampai);
  const sebelum = parseAngka(query.sebelum);
  if (sejak === null || sampai === null) return { galat: 'Waktu sejak/sampai tidak sah.' };
  if (sebelum === null) return { galat: 'Nilai sebelum harus bilangan bulat.' };
  if (sejak !== undefined) p.sejak = sejak;
  if (sampai !== undefined) p.sampai = sampai;
  if (sebelum !== undefined) p.sebelum = sebelum;
  const limitMentah = parseAngka(query.limit);
  if (limitMentah === null) return { galat: 'Limit harus bilangan bulat.' };
  const limit = Math.min(Math.max(limitMentah ?? bawaan, 1), maks);
  return { penyaring: p, limit };
}

function cocok(b: BarisLog, p: Penyaring): boolean {
  if (p.level && LEVEL_URUT[b.level] < LEVEL_URUT[p.level]) return false;
  if (p.modul && b.modul !== p.modul) return false;
  if (p.kamera && b.kameraId !== p.kamera) return false;
  const t = Date.parse(b.waktu);
  if (p.sejak !== undefined && t < p.sejak) return false;
  if (p.sampai !== undefined && t > p.sampai) return false;
  if (p.sebelum !== undefined && b.seq >= p.sebelum) return false;
  if (p.q && !JSON.stringify(b).toLowerCase().includes(p.q)) return false;
  return true;
}

const SEMUA = Number.MAX_SAFE_INTEGER;

/** Baris yang lolos penyaring, urut lama ke baru, sudah disamarkan. Pencarian `q` pada baris yang sudah disamarkan. */
function barisCocok(p: Penyaring): BarisLog[] {
  const mentah: LogEntry[] = logBuffer.query({ limit: SEMUA });
  return mentah.map((e) => samarkanBaris(keBaris(e))).filter((b) => cocok(b, p));
}

/** Hanya super-admin; selain itu 403 (anonim sudah 401). */
const hanyaSuperAdmin = ({
  actor,
  status,
}: {
  actor: { role?: string | null } | null | undefined;
  status: Jawab;
}) => {
  if (actor?.role !== ROLES.SUPER_ADMIN)
    return status(403, {
      error: 'Hanya pengelola (super-admin) yang boleh melihat server log.',
      code: 'FORBIDDEN',
    });
};

const tolak = (status: Jawab, galat: string) =>
  status(400, { error: galat, code: 'FILTER_TIDAK_SAH' });

export const logServerApi = new Elysia()
  .derive(async ({ request }) => ({ actor: await resolveActor(request) }))
  .onBeforeHandle(({ actor, status }) => {
    if (!actor)
      return status(401, { error: 'Silakan masuk terlebih dahulu.', code: 'UNAUTHORIZED' });
  })
  .onBeforeHandle(hanyaSuperAdmin)
  .get('/log-server', ({ query, status }) => {
    const h = bacaPenyaring(query as Record<string, string | undefined>, LIMIT_MAKS, LIMIT_BAWAAN);
    if ('galat' in h) return tolak(status, h.galat);
    const semua = barisCocok(h.penyaring);
    const halaman = semua.slice(-h.limit).reverse();
    const lebihLama = semua.length > halaman.length;
    return {
      baris: halaman,
      total: semua.length,
      /** Isi ke `sebelum` untuk halaman yang lebih lama; null bila sudah habis. */
      sebelumBerikutnya: lebihLama ? (halaman.at(-1)?.seq ?? null) : null,
    };
  })
  .get('/log-server/ringkas', () => {
    const semua = logBuffer.query({ limit: SEMUA }).map((e) => keBaris(e));
    const perLevel: Record<string, number> = { info: 0, warn: 0, error: 0 };
    const perModul: Record<string, number> = Object.fromEntries(MODUL_LOG.map((m) => [m, 0]));
    for (const b of semua) {
      perLevel[b.level] = (perLevel[b.level] ?? 0) + 1;
      perModul[b.modul] = (perModul[b.modul] ?? 0) + 1;
    }
    const sejak = Date.now() - SATU_JAM_MS;
    const st = logBuffer.stats();
    return {
      perLevel,
      perModul,
      satuJam: {
        galat: logBuffer.countSince(LEVEL_NUMBERS.error ?? 50, sejak),
        peringatan:
          logBuffer.countSince(LEVEL_NUMBERS.warn ?? 40, sejak) -
          logBuffer.countSince(LEVEL_NUMBERS.error ?? 50, sejak),
      },
      buffer: {
        isi: st.size,
        kapasitas: st.capacity,
        tertua: st.oldest === null ? null : new Date(st.oldest).toISOString(),
        terbaru: st.newest === null ? null : new Date(st.newest).toISOString(),
      },
    };
  })
  .get('/log-server/unduh', ({ query, status }) => {
    const h = bacaPenyaring(query as Record<string, string | undefined>, LIMIT_UNDUH, LIMIT_UNDUH);
    if ('galat' in h) return tolak(status, h.galat);
    const baris = barisCocok(h.penyaring).slice(-h.limit);
    const isi = baris.map((b) => JSON.stringify(b)).join('\n');
    const stempel = new Date().toISOString().replace(/[:.]/g, '-');
    return new Response(isi ? `${isi}\n` : '', {
      headers: {
        'content-type': 'application/x-ndjson; charset=utf-8',
        'content-disposition': `attachment; filename="server-log-${stempel}.ndjson"`,
        'cache-control': 'no-store',
      },
    });
  });
