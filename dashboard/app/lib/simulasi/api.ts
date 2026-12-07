/**
 * Klien endpoint simulasi (/api/app/simulasi...). Khusus super-admin. Galat ditampilkan dari KODE generik
 * (`pesanGalat` di format.ts), bukan dari teks server. Jalur SUMO/Python tidak pernah sampai ke browser.
 */

import { pesanGalat } from './format';

export const KODE_KAKI = ['U', 'T', 'S', 'B'] as const;
export type KodeKaki = (typeof KODE_KAKI)[number];
export type SumberKaki = 'manual' | 'hipotesis' | 'kamera';
export type KunciJenis = 'motor' | 'mobil' | 'bus' | 'truk';
export type KunciBelok = 'kiri' | 'lurus' | 'kanan';

export interface KakiSkenario {
  arus: Record<KunciJenis, number>;
  belok: Record<KunciBelok, number>;
  sumber: SumberKaki;
}
export type KakiPeta = Record<KodeKaki, KakiSkenario>;

export interface Skenario {
  id: string;
  nama: string;
  catatan: string;
  kaki: KakiPeta;
  dibuat: string;
  diubah: string;
  oleh: string | null;
}

export interface RencanaWebster {
  y: Record<KodeKaki, number>;
  yTotal: number;
  siklusS: number;
  hijauS: Record<KodeKaki, number>;
  dipotong: boolean;
}

export type KeadaanTugas = 'berjalan' | 'selesai' | 'gagal' | 'batal';
export interface StatusTugasSimulasi {
  keadaan: KeadaanTugas;
  progres: number;
  run: number;
  totalRun: number;
  algoritma: string | null;
  seed: number | null;
  mulai: string;
  pesan?: string;
  kode?: string;
  hid?: string;
}

export interface StatusSumo {
  siap: boolean;
  masalah: string | null;
  versiSumo: string | null;
  tugas: StatusTugasSimulasi | null;
}

export interface RingkasHasil {
  hid: string;
  nama: string;
  dibuat: string;
  keadaan: string;
  algoritma: string[];
  jumlahSeed: number;
  ukurS: number;
}

export interface Metrik {
  rata: number;
  bawah: number | null;
  atas: number | null;
}
export type KunciMetrik =
  | 'tundaanRataS'
  | 'tungguP95S'
  | 'antreanRataM'
  | 'antreanTerpanjangM'
  | 'lolosPerJam'
  | 'berhentiRata';
export type MetrikKaki = Record<KunciMetrik, Metrik>;

export type TahapDeret = 'hijau' | 'kuning' | 'semua_merah';
/** Cermin `DeretHasil` server (server/simulasi/simpan.ts). Waktu relatif awal ukur; fase hanya saat berubah. */
export interface DeretHasil {
  langkahS: number;
  t0: number;
  fase: { t: number; fase: number; tahap: TahapDeret }[];
  antreanM: Record<KodeKaki, (number | null)[]>;
  /** true bila fase/antrean dipotong ke titik awal; cakupan waktu keduanya bisa berbeda. */
  terpotong?: boolean;
}

export interface HasilAlgoritma {
  /** Hanya untuk seed pertama; hasil lama tidak punya. */
  deret?: DeretHasil;
  perKaki: Record<string, MetrikKaki>;
  mutu: { teleport: number | Metrik; tabrakan: number | Metrik; kekekalanSelisih: number | Metrik };
  hijauRataPerKakiS?: Record<string, number>;
}

export interface DetailHasil {
  hid: string;
  nama: string;
  dibuat: string;
  keadaan: string;
  skenario: { nama?: string; kaki?: KakiPeta } & Record<string, unknown>;
  param: { algoritma: string[]; jumlahSeed: number; ukurS: number; pemanasanS: number };
  algoritma: Record<string, HasilAlgoritma>;
}

export class GalatSimulasiApi extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly rincian: string | null,
    readonly badan: unknown,
    pesan: string,
  ) {
    super(pesan);
    this.name = 'GalatSimulasiApi';
  }
}

export const dasar = '/api/app/simulasi';

async function ubah(res: Response): Promise<GalatSimulasiApi> {
  let code = 'GALAT';
  let rincian: string | null = null;
  let badan: unknown = null;
  try {
    badan = await res.json();
    const b = badan as { code?: unknown; rincian?: unknown };
    if (typeof b.code === 'string') code = b.code;
    if (typeof b.rincian === 'string') rincian = b.rincian;
  } catch {
    // isi bukan JSON
  }
  return new GalatSimulasiApi(res.status, code, rincian, badan, pesanGalat(code, rincian));
}

export async function minta<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = init?.body ? { 'content-type': 'application/json' } : {};
  const res = await fetch(`${dasar}${path}`, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
    ...init,
  });
  if (!res.ok) throw await ubah(res);
  return (await res.json()) as T;
}

const kirim = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const ambilStatus = () => minta<StatusSumo>('/status');
export const ambilDaftarSkenario = async () =>
  (await minta<{ skenario: Skenario[] }>('/skenario')).skenario;
export const buatSkenario = async (o: { nama: string; catatan?: string; kaki: KakiPeta }) =>
  (await minta<{ skenario: Skenario }>('/skenario', kirim('POST', o))).skenario;
export const ubahSkenario = async (
  id: string,
  o: { nama: string; catatan?: string; kaki: KakiPeta },
) =>
  (await minta<{ skenario: Skenario }>(`/skenario/${encodeURIComponent(id)}`, kirim('PUT', o)))
    .skenario;
export const hapusSkenario = (id: string) =>
  minta<unknown>(`/skenario/${encodeURIComponent(id)}`, kirim('DELETE'));
export const hitungRencana = (kaki: KakiPeta, sinyal?: AbortSignal) =>
  minta<RencanaWebster>('/rencana', { ...kirim('POST', { kaki }), signal: sinyal });

export interface MasukanJalankan {
  skenarioId?: string;
  kaki?: KakiPeta;
  nama?: string;
  algoritma: string[];
  jumlahSeed: number;
  ukurS: 1800 | 3600;
}
/** Server membalas `{tugas}`; bentuk lain (tugas langsung) juga diterima. */
function keTugas(b: unknown): StatusTugasSimulasi | null {
  if (!b || typeof b !== 'object') return null;
  const o = b as { tugas?: unknown; keadaan?: unknown };
  if ('tugas' in o) return (o.tugas as StatusTugasSimulasi | null) ?? null;
  return typeof o.keadaan === 'string' ? (b as StatusTugasSimulasi) : null;
}
export const mulaiSimulasi = async (o: MasukanJalankan) =>
  keTugas(await minta<unknown>('/jalankan', kirim('POST', o)));
export const ambilTugas = async () => keTugas(await minta<unknown>('/tugas'));
export const batalkanTugas = async () =>
  keTugas(await minta<unknown>('/tugas/batal', kirim('POST', {})));

export const ambilDaftarHasil = async () =>
  (await minta<{ hasil: RingkasHasil[] }>('/hasil')).hasil;
export const ambilHasil = (hid: string) => minta<DetailHasil>(`/hasil/${encodeURIComponent(hid)}`);
export const hapusHasil = (hid: string) =>
  minta<unknown>(`/hasil/${encodeURIComponent(hid)}`, kirim('DELETE'));
