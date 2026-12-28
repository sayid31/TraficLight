/**
 * Header HTTP per sumber kamera. Sebagian server kamera (mis. ATCS Denpasar) menjawab 403 bila permintaan tidak
 * membawa `Referer`/`Origin` situs resminya. Tabel bawaan di bawah memetakan AWALAN id kamera ke header itu (hanya
 * domain situs publik, BUKAN host aliran video); bisa ditambah/ditimpa lewat env `CCTV_HEADER_SUMBER`:
 *   {"<awalan-id>": {"referer":"https://...","origin":"https://...","userAgent":"..."}}
 * Kamera tanpa entri tidak mengirim header tambahan. Nilai header tidak pernah dicatat ke log.
 */
import { logger } from '../logger';

export interface HeaderSumber {
  referer?: string;
  origin?: string;
  userAgent?: string;
}

const BAWAAN: Readonly<Record<string, HeaderSumber>> = {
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

/** Header untuk kamera `kameraId` (awalan terpanjang menang; env menimpa bawaan pada awalan yang sama). Kosong = `{}`. */
export function headerSumber(kameraId: string | null | undefined): HeaderSumber {
  if (!kameraId) return {};
  const tabel = { ...BAWAAN, ...tabelEnv() };
  let terbaik: string | null = null;
  for (const awalan of Object.keys(tabel))
    if (kameraId.startsWith(awalan) && (terbaik === null || awalan.length > terbaik.length))
      terbaik = awalan;
  return terbaik === null ? {} : tabel[terbaik];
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

/** Header untuk `fetch` (probe daftar putar). Kosong = `{}`. */
export function headerFetch(kameraId: string | null | undefined): Record<string, string> {
  const h = headerSumber(kameraId);
  return {
    ...(h.referer ? { referer: h.referer } : {}),
    ...(h.origin ? { origin: h.origin } : {}),
    ...(h.userAgent ? { 'user-agent': h.userAgent } : {}),
  };
}
