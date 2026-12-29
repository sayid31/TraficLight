/**
 * Header HTTP per sumber kamera. Sebagian server kamera (mis. ATCS Denpasar) menjawab 403 bila permintaan tidak
 * membawa `Referer`/`Origin` situs resminya. Sumber utama: kolom kamera di DB (`pasangPembacaHeader`); env
 * `CCTV_HEADER_SUMBER` per AWALAN id menang lebih dulu:
 *   {"<awalan-id>": {"referer":"https://...","origin":"https://...","userAgent":"..."}}
 * Kamera tanpa entri tidak mengirim header tambahan. Nilai header tidak pernah dicatat ke log.
 */
import { logger } from '../logger';

export interface HeaderSumber {
  referer?: string;
  origin?: string;
  userAgent?: string;
}

/**
 * Awalan id -> header untuk IMPOR SEKALI (`impor.ts` mengisi kolom kamera di DB) dan untuk jalan mundur
 * `CCTV_SUMBER=berkas` (tanpa pembaca DB). Bila kamera dibaca dari DB, kolom kameralah yang berlaku.
 */
export const AWALAN_AWAL: Readonly<Record<string, HeaderSumber>> = {
  'denpasar-atcs-': {
    referer: 'https://atcs.denpasarkota.go.id',
    origin: 'https://atcs.denpasarkota.go.id',
  },
};

const ENV_NAMA = 'CCTV_HEADER_SUMBER';
const MAKS_AWALAN = 80;
const MAKS_NILAI = 300;

const urlHttpAman = (v: unknown): v is string => {
  if (typeof v !== 'string' || v.length > MAKS_NILAI || /[\r\n]/.test(v)) return false;
  try {
    const u = new URL(v);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password;
  } catch {
    return false;
  }
};

const teksAman = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= MAKS_NILAI && !/[\r\n]/.test(v);

/** Satu entri env: referer/origin wajib URL http(s) tanpa kredensial; userAgent teks satu baris. Tidak valid = null. */
function entriValid(v: unknown): HeaderSumber | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const h: HeaderSumber = {};
  if (o.referer !== undefined) {
    if (!urlHttpAman(o.referer)) return null;
    h.referer = o.referer;
  }
  if (o.origin !== undefined) {
    if (!urlHttpAman(o.origin)) return null;
    h.origin = o.origin;
  }
  if (o.userAgent !== undefined) {
    if (!teksAman(o.userAgent)) return null;
    h.userAgent = o.userAgent;
  }
  return h.referer || h.origin || h.userAgent ? h : null;
}

/** Urai env; rusak = kosong. Peringatan hanya memuat jumlah, tanpa nilai maupun nama awalan. */
export function uraiEnvHeaderSumber(
  mentah: string | undefined,
  peringatan: (pesan: string) => void = (p) => logger.warn(p),
): Record<string, HeaderSumber> {
  const teks = mentah?.trim();
  if (!teks) return {};
  let data: unknown;
  try {
    data = JSON.parse(teks);
  } catch {
    peringatan(`${ENV_NAMA} bukan JSON yang sah; diabaikan, tabel bawaan tetap dipakai`);
    return {};
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    peringatan(`${ENV_NAMA} harus objek JSON; diabaikan, tabel bawaan tetap dipakai`);
    return {};
  }
  const hasil: Record<string, HeaderSumber> = {};
  let dilewati = 0;
  for (const [awalan, nilai] of Object.entries(data)) {
    const e = entriValid(nilai);
    if (!awalan || awalan.length > MAKS_AWALAN || !e) dilewati++;
    else hasil[awalan] = e;
  }
  if (dilewati > 0) peringatan(`${ENV_NAMA}: ${dilewati} entri tidak valid dilewati`);
  return hasil;
}

let cacheMentah: string | undefined;
let cacheTabel: Record<string, HeaderSumber> = {};
let cacheSiap = false;

function tabelEnv(): Record<string, HeaderSumber> {
  const mentah = process.env[ENV_NAMA];
  if (!cacheSiap || mentah !== cacheMentah) {
    cacheTabel = uraiEnvHeaderSumber(mentah);
    cacheMentah = mentah;
    cacheSiap = true;
  }
  return cacheTabel;
}

/** Pembaca header per kamera dari DB (dipasang `layanan.ts`; modul ini tidak mengimpor DB). */
export type PembacaHeader = (kameraId: string) => HeaderSumber | null;
// Di globalThis: salinan modul ini di bundel SSR harus melihat pembaca yang dipasang proses Bun.
const g = globalThis as typeof globalThis & { __pembacaHeaderCctv?: PembacaHeader | null };

/** Pasang (atau lepas dengan null) pembaca header per kamera. */
export function pasangPembacaHeader(p: PembacaHeader | null): void {
  g.__pembacaHeaderCctv = p;
}

function awalanTerbaik(tabel: Record<string, HeaderSumber>, kameraId: string): HeaderSumber | null {
  let terbaik: string | null = null;
  for (const awalan of Object.keys(tabel))
    if (kameraId.startsWith(awalan) && (terbaik === null || awalan.length > terbaik.length))
      terbaik = awalan;
  return terbaik === null ? null : tabel[terbaik];
}

/**
 * Header untuk kamera `kameraId`: (1) env `CCTV_HEADER_SUMBER` menurut awalan (terpanjang menang), (2) kolom kamera
 * di DB lewat pembaca, (3) `{}`. Tanpa pembaca (jalan mundur `CCTV_SUMBER=berkas`): tabel `AWALAN_AWAL` menggantikan (2).
 */
export function headerSumber(kameraId: string | null | undefined): HeaderSumber {
  if (!kameraId) return {};
  const dariEnv = awalanTerbaik(tabelEnv(), kameraId);
  if (dariEnv) return dariEnv;
  const pembaca = g.__pembacaHeaderCctv;
  if (pembaca) return pembaca(kameraId) ?? {};
  return awalanTerbaik({ ...AWALAN_AWAL }, kameraId) ?? {};
}

/** Argumen ffmpeg (sebelum `-i`): `-headers` (Referer/Origin; juga dibawa ke playlist/segmen HLS) dan `-user_agent`. */
export function argsHeaderFfmpeg(kameraId: string | null | undefined): string[] {
  const h = headerSumber(kameraId);
  const args: string[] = [];
  let baris = '';
  if (h.referer) baris += `Referer: ${h.referer}\r\n`;
  if (h.origin) baris += `Origin: ${h.origin}\r\n`;
  if (baris) args.push('-headers', baris);
  if (h.userAgent) args.push('-user_agent', h.userAgent);
  return args;
}

/** Bentuk header `fetch` dari `HeaderSumber`. */
export function headerKeFetch(h: HeaderSumber): Record<string, string> {
  return {
    ...(h.referer ? { referer: h.referer } : {}),
    ...(h.origin ? { origin: h.origin } : {}),
    ...(h.userAgent ? { 'user-agent': h.userAgent } : {}),
  };
}

/** Header untuk `fetch` (probe daftar putar). Kosong = `{}`. */
export function headerFetch(kameraId: string | null | undefined): Record<string, string> {
  return headerKeFetch(headerSumber(kameraId));
}
