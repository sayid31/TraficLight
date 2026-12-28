/** Klien Server log (/api/app/log-server...). Teks sudah disamarkan di server; alamat CCTV tidak pernah sampai ke sini. */

export type LevelLog = 'info' | 'warn' | 'error';

export type JenisGalat =
  | 'http-403'
  | 'http-429'
  | 'http-4xx'
  | 'http-5xx'
  | 'dns'
  | 'batas-waktu'
  | 'tls'
  | 'lain';

export interface BarisLog {
  seq: number;
  waktu: string;
  level: LevelLog;
  modul: string;
  pesan: string;
  kameraId?: string;
  simpangId?: string;
  jenis?: JenisGalat;
  kodeHttp?: number;
  rincian: Record<string, string | number | boolean | null>;
}

export interface HalamanLog {
  baris: BarisLog[];
  total: number;
  sebelumBerikutnya: number | null;
}

export interface RingkasLog {
  perLevel: Record<string, number>;
  perModul: Record<string, number>;
  satuJam: { galat: number; peringatan: number };
  buffer: { isi: number; kapasitas: number; tertua: string | null; terbaru: string | null };
}

export interface FilterLogState {
  level: '' | LevelLog;
  modul: string;
  kamera: string;
  q: string;
}

export const FILTER_AWAL: FilterLogState = { level: '', modul: '', kamera: '', q: '' };

export const DAFTAR_MODUL = [
  'live',
  'cctv',
  'pantau-otomatis',
  'bayangan',
  'latar',
  'deteksi',
  'db',
  'server',
] as const;

export const LABEL_LEVEL: Record<LevelLog, string> = {
  info: 'Info',
  warn: 'Peringatan',
  error: 'Galat',
};
export const WARNA_LEVEL: Record<LevelLog, string> = { info: 'blue', warn: 'yellow', error: 'red' };

/** Label jenis galat yang jelas untuk pengguna. */
export const LABEL_JENIS: Record<JenisGalat, string> = {
  'http-403': 'Ditolak server kamera (403)',
  'http-429': 'Terlalu banyak permintaan (429)',
  'http-4xx': 'Ditolak server kamera',
  'http-5xx': 'Server kamera bermasalah',
  dns: 'DNS gagal',
  'batas-waktu': 'Batas waktu habis (kamera tidak menjawab)',
  tls: 'Sambungan aman (TLS) gagal',
  lain: 'Sebab tidak diketahui',
};

export function labelJenis(b: Pick<BarisLog, 'jenis' | 'kodeHttp'>): string | null {
  if (!b.jenis) return null;
  const dasar = LABEL_JENIS[b.jenis] ?? b.jenis;
  return b.kodeHttp && !dasar.includes(String(b.kodeHttp))
    ? `${dasar} (HTTP ${b.kodeHttp})`
    : dasar;
}

export class GalatLogApi extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function kueri(f: FilterLogState, extra: Record<string, string | number> = {}): string {
  const p = new URLSearchParams();
  if (f.level) p.set('level', f.level);
  if (f.modul) p.set('modul', f.modul);
  if (f.kamera.trim()) p.set('kamera', f.kamera.trim());
  if (f.q.trim()) p.set('q', f.q.trim());
  for (const [k, v] of Object.entries(extra)) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

async function periksa(res: Response): Promise<Response> {
  if (res.ok) return res;
  let pesan = 'Permintaan gagal. Coba lagi.';
  if (res.status === 403) pesan = 'Hanya pengelola (super-admin) yang boleh melihat server log.';
  else if (res.status === 401) pesan = 'Sesi berakhir. Silakan masuk lagi.';
  else
    try {
      const b = (await res.json()) as { error?: string };
      if (b.error) pesan = b.error;
    } catch {
      // badan bukan JSON: pakai pesan umum
    }
  throw new GalatLogApi(res.status, pesan);
}

const OPSI: RequestInit = { credentials: 'same-origin', cache: 'no-store' };

export async function ambilLog(
  f: FilterLogState,
  extra: Record<string, string | number> = {},
): Promise<HalamanLog> {
  const res = await periksa(await fetch(`/api/app/log-server${kueri(f, extra)}`, OPSI));
  return (await res.json()) as HalamanLog;
}

export async function ambilRingkas(): Promise<RingkasLog> {
  const res = await periksa(await fetch('/api/app/log-server/ringkas', OPSI));
  return (await res.json()) as RingkasLog;
}

/** Unduh NDJSON dengan filter yang sedang dipakai; mengembalikan nama berkas dan isi. */
export async function unduhLog(f: FilterLogState): Promise<{ nama: string; blob: Blob }> {
  const res = await periksa(await fetch(`/api/app/log-server/unduh${kueri(f)}`, OPSI));
  const nama = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1];
  return { nama: nama ?? 'server-log.ndjson', blob: await res.blob() };
}

export function formatWaktu(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('id-ID', { hour12: false });
}
