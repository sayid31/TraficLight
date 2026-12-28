/**
 * Bentuk baris "Server log" yang terbaca manusia, dibuat dari entri mentah `logBuffer` (pino). Hanya field
 * aman yang diteruskan: tanpa env, pid, hostname, stack, maupun objek mentah. Teks sudah disamarkan oleh hook
 * `logger.ts`; di sini hanya dipotong dan disaring jenisnya.
 */
import type { LogEntry } from '../mcp/log-buffer';

export type ModulLog =
  | 'live'
  | 'cctv'
  | 'pantau-otomatis'
  | 'bayangan'
  | 'latar'
  | 'deteksi'
  | 'db'
  | 'server';

export type JenisGalat =
  | 'http-403'
  | 'http-429'
  | 'http-4xx'
  | 'http-5xx'
  | 'dns'
  | 'batas-waktu'
  | 'tls'
  | 'lain';

export type NilaiRincian = string | number | boolean | null;

export interface BarisLog {
  seq: number;
  /** Waktu kejadian, ISO 8601 (UTC). */
  waktu: string;
  level: 'info' | 'warn' | 'error';
  modul: ModulLog;
  pesan: string;
  kameraId?: string;
  simpangId?: string;
  jenis?: JenisGalat;
  kodeHttp?: number;
  rincian: Record<string, NilaiRincian>;
}

export const MODUL_LOG: readonly ModulLog[] = [
  'live',
  'cctv',
  'pantau-otomatis',
  'bayangan',
  'latar',
  'deteksi',
  'db',
  'server',
];

export const JENIS_GALAT: readonly JenisGalat[] = [
  'http-403',
  'http-429',
  'http-4xx',
  'http-5xx',
  'dns',
  'batas-waktu',
  'tls',
  'lain',
];

/** Label Indonesia untuk jenis galat (dipakai pesan status dan UI). */
export const LABEL_JENIS_GALAT: Record<JenisGalat, string> = {
  'http-403': 'ditolak server kamera (403)',
  'http-429': 'terlalu banyak permintaan (429)',
  'http-4xx': 'ditolak server kamera',
  'http-5xx': 'server kamera bermasalah',
  dns: 'nama host tidak ditemukan (DNS)',
  'batas-waktu': 'tidak menjawab (batas waktu)',
  tls: 'gagal sambungan aman (TLS)',
  lain: 'sebab tidak diketahui',
};

/** Batas panjang pesan dan tiap nilai rincian teks. */
export const BATAS_TEKS = 500;

export interface HasilKlasifikasi {
  jenis: JenisGalat;
  kodeHttp: number | null;
}

/** Tebak jenis galat (dan kode HTTP bila ada) dari teks galat/stderr. Tidak pernah melempar. */
export function klasifikasiGalat(teks: string): HasilKlasifikasi {
  const t = String(teks ?? '');
  const kode = /(?:returned|http(?:\s+error)?|status(?:\s+code)?|error)\D{0,12}([45]\d{2})\b/i.exec(
    t,
  );
  const angka = kode ? Number(kode[1]) : null;
  if (
    /resolve hostname|ENOTFOUND|EAI_AGAIN|getaddrinfo|name or service not known|nodename nor servname|dns/i.test(
      t,
    ) &&
    !/dns-timeout/i.test(t)
  )
    return { jenis: 'dns', kodeHttp: null };
  if (/\b(?:ssl|tls)\b|certificate|CERT_|handshake/i.test(t))
    return { jenis: 'tls', kodeHttp: null };
  if (/timed? ?out|timeout|ETIMEDOUT|AbortError|batas waktu/i.test(t))
    return { jenis: 'batas-waktu', kodeHttp: null };
  if (angka === 403 || /forbidden/i.test(t)) return { jenis: 'http-403', kodeHttp: 403 };
  if (angka === 429 || /too many requests/i.test(t)) return { jenis: 'http-429', kodeHttp: 429 };
  if (angka !== null && angka >= 500) return { jenis: 'http-5xx', kodeHttp: angka };
  if (angka !== null) return { jenis: 'http-4xx', kodeHttp: angka };
  if (/\b4XX\b/.test(t)) return { jenis: 'http-4xx', kodeHttp: null };
  if (/\b5XX\b/.test(t)) return { jenis: 'http-5xx', kodeHttp: null };
  return { jenis: 'lain', kodeHttp: null };
}

const levelDari = (n: unknown): BarisLog['level'] =>
  typeof n === 'number' && n >= 50 ? 'error' : typeof n === 'number' && n >= 40 ? 'warn' : 'info';

const KUNCI_TERPISAH = new Set([
  'level',
  'time',
  'msg',
  'seq',
  'modul',
  'kameraId',
  'cctvId',
  'simpangId',
  'jenis',
  'kodeHttp',
]);
/** Tidak pernah masuk rincian: identitas proses dan jejak tumpukan. */
const KUNCI_DILARANG = new Set(['env', 'pid', 'hostname', 'stack', 'err', 'error', 'type']);

const potong = (s: string) => (s.length > BATAS_TEKS ? s.slice(0, BATAS_TEKS) : s);

function modulDari(entri: LogEntry, pesan: string): ModulLog {
  const m = entri.modul;
  if (typeof m === 'string' && (MODUL_LOG as readonly string[]).includes(m)) return m as ModulLog;
  const awal = (pesan.split(':', 1)[0] ?? '').trim().toLowerCase().replace(/\s+/g, '-');
  if (pesan.includes(':') && (MODUL_LOG as readonly string[]).includes(awal))
    return awal as ModulLog;
  return 'server';
}

const teksAtau = (v: unknown): string | undefined =>
  typeof v === 'string' && v !== '' ? potong(v) : undefined;

/** Ubah entri mentah `logBuffer` menjadi `BarisLog` aman tampil. */
export function keBaris(entri: LogEntry): BarisLog {
  const pesan = potong(typeof entri.msg === 'string' ? entri.msg : '');
  const rincian: Record<string, NilaiRincian> = {};
  for (const [k, v] of Object.entries(entri)) {
    if (KUNCI_TERPISAH.has(k) || KUNCI_DILARANG.has(k)) continue;
    if (v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)))
      rincian[k] = v;
    else if (typeof v === 'string') rincian[k] = potong(v);
  }
  const baris: BarisLog = {
    seq: entri.seq ?? 0,
    waktu: new Date(typeof entri.time === 'number' ? entri.time : 0).toISOString(),
    level: levelDari(entri.level),
    modul: modulDari(entri, pesan),
    pesan,
    rincian,
  };
  const kamera = teksAtau(entri.kameraId) ?? teksAtau(entri.cctvId);
  if (kamera) baris.kameraId = kamera;
  const simpang = teksAtau(entri.simpangId);
  if (simpang) baris.simpangId = simpang;
  // Log status CCTV membawa `alasan` (nilai yang sama dengan `JenisGalat`), bukan `jenis`.
  const jenis = [entri.jenis, entri.alasan].find(
    (j): j is JenisGalat => typeof j === 'string' && (JENIS_GALAT as readonly string[]).includes(j),
  );
  if (jenis) baris.jenis = jenis;
  if (typeof entri.kodeHttp === 'number' && Number.isFinite(entri.kodeHttp))
    baris.kodeHttp = entri.kodeHttp;
  return baris;
}
