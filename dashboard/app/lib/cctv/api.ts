/** Klien endpoint CCTV (/api/app/cctv...). Hanya id; alamat kamera tidak pernah sampai ke browser. */

export type StatusCctv = 'hidup' | 'mati' | 'belum';

export interface KameraCctv {
  id: string;
  lokasi: string;
  nama: string;
  status: StatusCctv;
  memeriksa: boolean;
  alasan: string | null;
  diperiksaPada: string | null;
  periksaBerikutnya: string | null;
  /** 'ui' = CCTV tambahan dari UI. */
  asal?: 'berkas' | 'ui';
}

export interface DaftarCctv {
  pilihanAda: boolean;
  csvAda: boolean;
  kamera: KameraCctv[];
}

export interface SnapshotCctv {
  /** URL blob (wajib dilepas dengan URL.revokeObjectURL). */
  url: string;
  lebar: number;
  tinggi: number;
  diambil: string;
}

export class GalatCctvApi extends Error {
  readonly code: string;
  readonly status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function ubahGalat(res: Response): Promise<GalatCctvApi> {
  try {
    const b = (await res.json()) as { error?: string; code?: string };
    return new GalatCctvApi(
      res.status,
      b.code ?? 'GALAT',
      b.error ?? 'Permintaan gagal. Coba lagi.',
    );
  } catch {
    return new GalatCctvApi(res.status, 'GALAT', 'Permintaan gagal. Coba lagi.');
  }
}

export async function ambilDaftarCctv(): Promise<DaftarCctv> {
  const res = await fetch('/api/app/cctv', { credentials: 'same-origin' });
  if (!res.ok) throw await ubahGalat(res);
  return (await res.json()) as DaftarCctv;
}

export async function periksaUlangCctv(id: string): Promise<KameraCctv> {
  const res = await fetch(`/api/app/cctv/${encodeURIComponent(id)}/periksa`, {
    method: 'POST',
    credentials: 'same-origin',
  });
  if (!res.ok) throw await ubahGalat(res);
  return ((await res.json()) as { kamera: KameraCctv }).kamera;
}

export async function ambilSnapshotCctv(id: string): Promise<SnapshotCctv> {
  const res = await fetch(`/api/app/cctv/${encodeURIComponent(id)}/snapshot`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!res.ok) throw await ubahGalat(res);
  const blob = await res.blob();
  return {
    url: URL.createObjectURL(blob),
    lebar: Number(res.headers.get('x-snapshot-lebar')) || 0,
    tinggi: Number(res.headers.get('x-snapshot-tinggi')) || 0,
    diambil: res.headers.get('x-snapshot-diambil') ?? new Date().toISOString(),
  };
}

export interface StatusAcuan {
  ada: boolean;
  lebar: number | null;
  tinggi: number | null;
  sha256: string | null;
  diambil: string | null;
  ditulis: string | null;
}

/** Keadaan gambar acuan editor penanda untuk kamera ini (tanpa gambar). */
export async function ambilStatusAcuan(id: string): Promise<StatusAcuan> {
  const res = await fetch(`/api/app/cctv/${encodeURIComponent(id)}/acuan`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!res.ok) throw await ubahGalat(res);
  return (await res.json()) as StatusAcuan;
}

export interface StatusLatar {
  ada: boolean;
  lebar: number | null;
  tinggi: number | null;
  jumlahFrame: number | null;
  mulai: string | null;
  selesai: string | null;
  ditulis: string | null;
  sha256: string | null;
  byte: number | null;
  umurMs: number | null;
  basi: boolean;
}

export interface ProsesLatar {
  kameraId: string;
  keadaan: 'menyambung' | 'mengambil' | 'menghitung' | 'selesai' | 'gagal' | 'dibatalkan';
  mode: 'menumpang-live' | 'sambungan-sendiri';
  n: number;
  total: number;
  mulai: string;
  sisaDetik: number | null;
  pesan: string | null;
  memoriPuncakMb: number | null;
  sha256: string | null;
}

export interface InfoLatarKamera {
  latar: StatusLatar;
  proses: ProsesLatar | null;
  pengaturan: { frame: number; durasiDetik: number };
}

const urlLatar = (id: string) => `/api/app/cctv/${encodeURIComponent(id)}/latar`;

/** Keadaan gambar latar antrean + proses pembuatan (super-admin). */
export async function ambilInfoLatar(id: string): Promise<InfoLatarKamera> {
  const res = await fetch(urlLatar(id), { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) throw await ubahGalat(res);
  return (await res.json()) as InfoLatarKamera;
}

export async function mulaiBuatLatar(id: string): Promise<ProsesLatar> {
  const res = await fetch(urlLatar(id), { method: 'POST', credentials: 'same-origin' });
  if (!res.ok) throw await ubahGalat(res);
  return ((await res.json()) as { proses: ProsesLatar }).proses;
}

export async function batalBuatLatar(id: string): Promise<boolean> {
  const res = await fetch(`${urlLatar(id)}/batal`, { method: 'POST', credentials: 'same-origin' });
  if (!res.ok) throw await ubahGalat(res);
  return ((await res.json()) as { dibatalkan: boolean }).dibatalkan;
}

/** "X menit/jam lalu" dari umur dalam milidetik. */
export function teksUmur(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return 'waktu tidak diketahui';
  const menit = Math.floor(ms / 60_000);
  if (menit < 1) return 'baru saja';
  if (menit < 60) return `${menit} menit lalu`;
  const jam = Math.floor(menit / 60);
  if (jam < 48) return `${jam} jam lalu`;
  return `${Math.floor(jam / 24)} hari lalu`;
}

/** Jadikan snapshot terbaru (cache < 60 dtk, atau ambil segar) gambar acuan. */
export async function jadikanAcuanCctv(id: string): Promise<{
  lebar: number;
  tinggi: number;
  sha256: string;
  diambil: string;
}> {
  const res = await fetch(`/api/app/cctv/${encodeURIComponent(id)}/acuan`, {
    method: 'POST',
    credentials: 'same-origin',
  });
  if (!res.ok) throw await ubahGalat(res);
  return (await res.json()) as { lebar: number; tinggi: number; sha256: string; diambil: string };
}

/** Tanggal + jam lokal untuk ISO; '-' bila tidak valid. */
export function teksTanggalWaktu(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleString('id-ID', { hour12: false });
}

const LABEL_ALASAN: Record<string, string> = {
  'batas-waktu': 'tidak menjawab (batas waktu)',
  'http-403': 'ditolak server kamera (403, akses dilarang)',
  'http-429': 'terlalu banyak permintaan ke server kamera (429)',
  'http-4xx': 'ditolak server kamera',
  dns: 'nama host kamera tidak ditemukan (DNS)',
  'http-5xx': 'server kamera bermasalah',
  jaringan: 'tidak terjangkau',
  'bukan-daftar-putar': 'bukan siaran HLS yang valid',
  'tidak-ada-url': 'alamat tidak ada di server',
};

export const labelAlasan = (a: string | null) => (a ? (LABEL_ALASAN[a] ?? a) : null);

export function teksWaktu(iso: string | null): string {
  if (!iso) return 'belum diperiksa';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleTimeString('id-ID', { hour12: false });
}
