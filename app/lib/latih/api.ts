/**
 * Klien endpoint alat latih (/api/app/latih...). Hanya id kamera dan nama klip; alamat CCTV tidak pernah sampai ke
 * browser. Galat ditampilkan dari KODE generik (`pesanGalat`), bukan dari teks server.
 */

export type KeadaanRekam =
  | 'menyambung'
  | 'merekam'
  | 'memproses'
  | 'selesai'
  | 'gagal'
  | 'dibatalkan';

export interface TugasRekam {
  jenis: 'rekam';
  keadaan: KeadaanRekam;
  kameraId: string;
  nama: string;
  durasiDetik: number;
  hitunganManual: boolean;
  mulai: string;
  sisaDetik: number | null;
  ukuranByte: number;
  kode: string | null;
  pesan: string | null;
  /** Kode penyebab gagal yang aman (mis. SERTIFIKAT, DITOLAK); null bila tidak gagal. */
  alasan?: string | null;
  /** `menumpang` = diambil dari aliran live yang berjalan (tanpa sambungan baru); `sendiri` = sambungan sendiri. */
  mode?: 'menumpang' | 'sendiri';
}

export interface TugasFrame {
  jenis: 'frame';
  keadaan: 'berjalan' | 'selesai' | 'gagal' | 'dibatalkan';
  nama: string;
  intervalDetik: number;
  buangMirip: boolean;
  gt: boolean;
  mulai: string;
  jumlahFrame: number;
  perkiraanFrame: number;
  kode: string | null;
  pesan: string | null;
  klipDihapus: boolean;
}

/** Tugas alat latih (satu pada satu waktu): rekam atau ambil frame. */
export type Tugas = TugasRekam | TugasFrame;

export interface InfoKlip {
  nama: string;
  ukuranByte: number;
  mulai: string;
  durasiDetik: number | null;
  kameraId: string | null;
  gt: boolean | null;
  privasi: boolean | null;
  frameDiambil: boolean | null;
  sisaUmurJam: number | null;
  dikelola: boolean;
  /** true bila perekaman terputus tetapi bagian yang ada sudah cukup panjang. */
  terpotong: boolean | null;
}

export interface KuotaLatih {
  kuotaByte: number;
  terpakaiByte: number;
  sisaByte: number;
  penuh: boolean;
}

export interface DaftarKlipLatih {
  klip: InfoKlip[];
  kuota: KuotaLatih;
  pengaturan: { umurJam: number; umurGtHari: number; hapusSetelahFrame: boolean };
  tugas: Tugas | null;
}

export interface InfoFrameKlip {
  nama: string;
  grup: string;
  jumlah: number;
  berlabel: number;
  /** Dari `berlabel`: frame yang ditandai kosong (tanpa kendaraan); ada di server baru. */
  kosong?: number;
  gt: boolean;
  intervalDetik: number | null;
  diambil: string | null;
}

export interface InfoAlatDataset {
  pythonSiap: boolean;
  pythonMasalah: string | null;
  indonesia: { diatur: number; ada: number };
}

export interface InfoFrame extends InfoAlatDataset {
  klip: InfoFrameKlip[];
  totalFrame: number;
  totalBerlabel: number;
}

export interface InfoGrup {
  grup: string;
  frame: number;
  kotak: number;
  klip: string[];
  gt: boolean;
  peranUsulan: 'otomatis' | 'test';
}

export interface DaftarGrup extends InfoAlatDataset {
  grup: InfoGrup[];
}

export type PeranGrup = 'otomatis' | 'latih' | 'val' | 'test' | 'tidak';

export interface RingkasanDataset {
  kelas: string[];
  split: Record<string, { gambar: number; kotak: number }>;
  kotak_per_kelas: Record<string, Record<string, number>>;
  grup: { train: string[]; val: string[]; test: string[] };
  grup_tidak_dipakai?: string[];
  frame_gt_di_test?: number;
  porsi_tambahan_di_train?: number;
  indonesia_vehicle_v1?: { tersedia: number; dipakai: number };
  peringatan?: string[];
}

export interface InfoDataset {
  ada: boolean;
  ringkasan: RingkasanDataset | null;
  zip: { ukuranByte: number; dibuat: string } | null;
}

export class GalatLatihApi extends Error {
  readonly code: string;
  readonly status: number;
  /** Rincian dari alat Python (aman: hanya nama frame/grup dan angka); hanya untuk kode label/dataset. */
  readonly rincian: string | null;
  constructor(status: number, code: string, rincian: string | null = null) {
    super(
      rincian && KODE_DENGAN_RINCIAN.has(code)
        ? `${pesanGalat(code)} ${rincian}`
        : pesanGalat(code),
    );
    this.status = status;
    this.code = code;
    this.rincian = rincian;
  }
}

const KODE_DENGAN_RINCIAN = new Set([
  'KELAS_TIDAK_VALID',
  'LABEL_TIDAK_VALID',
  'LABEL_GANDA',
  'TIDAK_ADA_LABEL',
  'TIDAK_ADA_FRAME',
  'GRUP_GT_BUKAN_TEST',
  'GRUP_TIDAK_ADA',
  'PERAN_TIDAK_VALID',
  'PEMBAGIAN_TIDAK_VALID',
  'TENTUKAN_VAL_TEST',
  'DATASET_GAGAL',
  'INDONESIA_TIDAK_ADA',
  'RASIO_TIDAK_VALID',
]);

const PESAN: Record<string, string> = {
  KLIP_GT_DITOLAK:
    'Klip hitungan manual tidak diambil frame-nya kecuali dikonfirmasi (frame hanya untuk grup test).',
  FRAME_SUDAH_ADA:
    'Frame klip ini sudah ada. Hapus frame klip ini lebih dulu (frame yang sudah berlabel tidak bisa diganti).',
  FRAME_TIDAK_ADA: 'Frame tidak ditemukan (mungkin sudah dihapus).',
  LIVE_AKTIF: 'Pra-label tidak bisa dipakai saat sesi live berjalan.',
  PRALABEL_SIBUK: 'Pra-label sedang berjalan untuk frame lain. Tunggu sebentar, lalu coba lagi.',
  CONF_SALAH: 'Ambang keyakinan (conf) harus 0,05 sampai 0,9.',
  MODEL_TIDAK_ADA: 'Model deteksi tidak ditemukan di server.',
  LABEL_KOSONG_TANPA_TANDA:
    'Label kosong harus ditandai eksplisit ("Tandai tanpa kendaraan") atau dihapus.',
  KELAS_SALAH: 'Ada kotak dengan kelas yang tidak dikenal.',
  KOORDINAT_SALAH: 'Ada kotak dengan koordinat tidak valid.',
  KOTAK_KELUAR_GAMBAR: 'Ada kotak yang keluar dari gambar.',
  FRAME_KOSONG: 'Pilih minimal satu frame.',
  MINI_GAGAL: 'Thumbnail gagal dibuat.',
  ACUAN_RASIO_BEDA:
    'Rasio aspek frame berbeda dengan penanda/acuan yang ada. Konfirmasi untuk tetap menyimpan.',
  KAMERA_TIDAK_DIKETAHUI: 'Kamera klip ini tidak diketahui.',
  ACUAN_TIDAK_VALID: 'Frame bukan JPEG yang valid.',
  ACUAN_TERLALU_BESAR: 'Frame terlalu besar untuk gambar acuan (maksimal 2 MB).',
  ACUAN_DIMENSI_TIDAK_VALID: 'Ukuran frame di luar batas gambar acuan.',
  ACUAN_GAGAL_TULIS: 'Gambar acuan gagal disimpan di server. Coba lagi.',
  INTERVAL_TIDAK_VALID: 'Interval harus 0,5 sampai 30 detik.',
  PYTHON_TIDAK_ADA:
    'Python untuk alat dataset tidak ditemukan di server (cek .venv atau LATIH_PYTHON).',
  PYTHON_GALAT: 'Alat dataset gagal. Cek log server.',
  DATASET_TIDAK_ADA: 'Dataset belum dibuat.',
  TIDAK_ADA_FRAME: 'Tidak ada frame untuk dikemas.',
  TIDAK_ADA_LABEL: 'Belum ada frame berlabel.',
  KELAS_TIDAK_VALID: 'Ada id kelas di luar 0-6.',
  LABEL_TIDAK_VALID: 'Isi label tidak valid.',
  GRUP_GT_BUKAN_TEST: 'Grup berisi klip hitungan manual, hanya boleh test atau tidak dipakai.',
  GRUP_TIDAK_ADA: 'Ada grup yang tidak ada di data berlabel.',
  PERAN_TIDAK_VALID: 'Peran grup tidak valid.',
  PEMBAGIAN_TIDAK_VALID: 'Pembagian grup tidak valid (butuh minimal 1 grup latih, val, dan test).',
  TENTUKAN_VAL_TEST: 'Tentukan sendiri minimal 1 grup val dan 1 grup test.',
  DATASET_GAGAL: 'Pembuatan dataset gagal.',
  INDONESIA_TIDAK_ADA: 'Folder Indonesia Vehicle v1 belum diatur di server (LATIH_INDONESIA).',
  RASIO_TIDAK_VALID: 'Maks rasio harus 0 sampai 0,9.',
  FORBIDDEN: 'Hanya pengelola (super-admin) yang boleh memakai alat latih.',
  UNAUTHORIZED: 'Sesi berakhir. Silakan masuk lagi.',
  LIVE_KAMERA_LAIN:
    'Rekam hanya untuk kamera yang sedang dipantau. Hentikan pantau dulu, atau pilih kamera yang sedang live.',
  LIVE_TANPA_VIDEO:
    'Live kamera ini memakai tampilan gambar (JPEG) sehingga rekaman tidak bisa menumpang. Hentikan pantau simpang ini, lalu coba lagi.',
  LIVE_BELUM_SIAP: 'Live kamera ini sedang menyambung. Coba lagi beberapa saat.',
  KAMERA_SIBUK: 'Kamera lain sedang dipakai. Tunggu sampai selesai, lalu coba lagi.',
  KUOTA_PENUH: 'Kuota penyimpanan klip penuh. Hapus klip lama lebih dulu.',
  TUGAS_BERJALAN: 'Masih ada tugas alat latih yang berjalan. Tunggu atau batalkan.',
  REKAM_GAGAL: 'Rekaman gagal. Coba lagi; bila berulang, cek log server.',
  HOST_DILARANG: 'Alamat kamera ini tidak diizinkan server.',
  FFMPEG_TIDAK_ADA: 'ffmpeg tidak bisa dijalankan di server (cek FFMPEG_PATH).',
  KAMERA_TIDAK_ADA: 'Kamera tidak ada di daftar CCTV.',
  DURASI_TIDAK_VALID: 'Durasi rekam tidak valid.',
  PRIVASI_TIDAK_VALID: 'Konfigurasi area privasi kamera ini tidak valid. Perbaiki di server.',
  KLIP_TIDAK_ADA: 'Klip tidak ditemukan (mungkin sudah dihapus).',
  KLIP_SEDANG_DIREKAM: 'Klip ini sedang direkam.',
  NAMA_TIDAK_VALID: 'Nama klip tidak valid.',
  VALIDATION: 'Isian tidak valid.',
};

/** Pesan tetap untuk kode galat; kode tak dikenal mendapat pesan umum. */
export function pesanGalat(code: string): string {
  return PESAN[code] ?? 'Permintaan gagal. Coba lagi.';
}

async function ubah(res: Response): Promise<GalatLatihApi> {
  let code = 'GALAT';
  let rincian: string | null = null;
  try {
    const b = (await res.json()) as { code?: unknown; rincian?: unknown };
    if (typeof b.code === 'string') code = b.code;
    if (typeof b.rincian === 'string') rincian = b.rincian;
  } catch {
    // isi bukan JSON
  }
  return new GalatLatihApi(res.status, code, rincian);
}

export const dasar = '/api/app/latih';

export async function jalankan<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...init });
  if (!res.ok) throw await ubah(res);
  return (await res.json()) as T;
}

export const ambilDaftarKlip = () => jalankan<DaftarKlipLatih>(`${dasar}/klip`);

export const ambilTugas = async () =>
  (await jalankan<{ tugas: Tugas | null }>(`${dasar}/tugas`)).tugas;

export async function mulaiRekam(o: {
  kameraId: string;
  durasiDetik: number;
  hitunganManual: boolean;
}): Promise<TugasRekam> {
  const r = await jalankan<{ tugas: TugasRekam }>(`${dasar}/rekam`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(o),
  });
  return r.tugas;
}

export const batalkanRekam = async () =>
  (await jalankan<{ dibatalkan: boolean }>(`${dasar}/tugas/batal`, { method: 'POST' })).dibatalkan;

export const hapusKlipLatih = async (nama: string) =>
  (
    await jalankan<{ dihapus: string }>(`${dasar}/klip/${encodeURIComponent(nama)}`, {
      method: 'DELETE',
    })
  ).dihapus;

export const TUGAS_AKTIF: readonly string[] = ['menyambung', 'merekam', 'memproses', 'berjalan'];
export const tugasAktif = (t: Tugas | null): boolean =>
  t !== null && TUGAS_AKTIF.includes(t.keadaan);

export async function mulaiFrame(
  nama: string,
  o: { intervalDetik: number; buangMirip: boolean; paksa?: boolean },
): Promise<TugasFrame> {
  const r = await jalankan<{ tugas: TugasFrame }>(
    `${dasar}/klip/${encodeURIComponent(nama)}/frame`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(o),
    },
  );
  return r.tugas;
}

export const ambilInfoFrame = () => jalankan<InfoFrame>(`${dasar}/frame`);

export const hapusFrameLatih = async (klip: string) =>
  (
    await jalankan<{ dihapus: number }>(`${dasar}/frame/${encodeURIComponent(klip)}`, {
      method: 'DELETE',
    })
  ).dihapus;

export interface ItemFrame {
  nama: string;
  nomor: number;
  ukuranByte: number;
  berlabel: boolean;
  diFrame: boolean;
  /** Status label (server baru; tidak ada pada server lama). */
  status?: StatusLabel;
  /** Jumlah kotak pada label. */
  kotak?: number;
}

export interface GaleriKlip {
  klip: string;
  kameraId: string | null;
  gt: boolean;
  intervalDetik: number | null;
  diambil: string | null;
  frame: ItemFrame[];
}

export const ambilGaleriKlip = (klip: string) =>
  jalankan<GaleriKlip>(`${dasar}/frame/${encodeURIComponent(klip)}`);

export const urlGambarFrame = (klip: string, nama: string, mini = false) =>
  `${dasar}/frame/${encodeURIComponent(klip)}/${encodeURIComponent(nama)}${mini ? '/mini' : ''}`;

export const hapusFramePilih = (klip: string, nama: string[]) =>
  jalankan<{ dihapus: number; berlabel: number }>(
    `${dasar}/frame/${encodeURIComponent(klip)}/hapus`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nama }),
    },
  );

export interface HasilAcuan {
  kameraId: string;
  lebar: number;
  tinggi: number;
  sha256: string;
  rasioBeda: boolean;
}

/** Galat khusus: rasio aspek beda (409). Membawa ukuran frame dan pembanding untuk modal konfirmasi. */
export class GalatRasioAcuan extends GalatLatihApi {
  constructor(
    readonly frame: { lebar: number; tinggi: number },
    readonly pembanding: { sumber: 'penanda' | 'acuan'; lebar: number; tinggi: number },
  ) {
    super(409, 'ACUAN_RASIO_BEDA');
  }
}

export async function jadikanAcuan(
  klip: string,
  nama: string,
  o: { kameraId?: string; paksa?: boolean },
): Promise<HasilAcuan> {
  const res = await fetch(
    `${dasar}/frame/${encodeURIComponent(klip)}/${encodeURIComponent(nama)}/acuan`,
    {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(o),
    },
  );
  if (res.status === 409) {
    const b = (await res
      .clone()
      .json()
      .catch(() => null)) as {
      code?: string;
      frame?: { lebar: number; tinggi: number };
      pembanding?: { sumber: 'penanda' | 'acuan'; lebar: number; tinggi: number };
    } | null;
    if (b?.code === 'ACUAN_RASIO_BEDA' && b.frame && b.pembanding)
      throw new GalatRasioAcuan(b.frame, b.pembanding);
  }
  if (!res.ok) throw await ubah(res);
  return (await res.json()) as HasilAcuan;
}

export const ambilGrup = () => jalankan<DaftarGrup>(`${dasar}/grup`);

export const ambilInfoDataset = () => jalankan<InfoDataset>(`${dasar}/dataset`);

export async function buatDataset(o: {
  peranGrup: Record<string, PeranGrup>;
  maksRasio: number;
  pakaiIndonesia: boolean;
}) {
  return jalankan<{ ok: true; ringkasan: RingkasanDataset; zipByte: number; peringatan: string[] }>(
    `${dasar}/dataset`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(o),
    },
  );
}

/** Alamat unduh dataset.zip (stream; tombol hanya aktif bila dataset sudah ada). */
export const URL_UNDUH_DATASET = `${dasar}/dataset/unduh`;

export const PERAN_LABEL: Record<PeranGrup, string> = {
  otomatis: 'Otomatis',
  latih: 'Latih',
  val: 'Validasi',
  test: 'Test',
  tidak: 'Tidak dipakai',
};

/** "12,3 MB", "1,2 GB". */
export function teksUkuran(byte: number): string {
  const mb = byte / 1024 / 1024;
  if (mb >= 1024) return `${(mb / 1024).toFixed(1).replace('.', ',')} GB`;
  if (mb >= 1) return `${mb.toFixed(1).replace('.', ',')} MB`;
  return `${Math.max(0, Math.round(byte / 1024))} KB`;
}

/** Perkiraan kasar ukuran klip (MB) untuk durasi tertentu: 8-30 MB per menit (tergantung kamera). */
export function perkiraanUkuranMb(durasiDetik: number): { min: number; maks: number } {
  const menit = durasiDetik / 60;
  return { min: Math.round(menit * 8), maks: Math.round(menit * 30) };
}

export function teksDurasi(detik: number | null): string {
  if (detik === null || !Number.isFinite(detik)) return '-';
  const d = Math.round(detik);
  const m = Math.floor(d / 60);
  const s = d % 60;
  return m > 0 ? `${m} mnt ${String(s).padStart(2, '0')} dtk` : `${s} dtk`;
}

/** Sisa umur sebelum hapus otomatis: "47 jam", "13 hari", "kurang dari 1 jam", atau "tidak dihapus otomatis". */
export function teksSisaUmur(jam: number | null): string {
  if (jam === null) return 'tidak dihapus otomatis';
  if (jam < 1) return 'kurang dari 1 jam';
  if (jam < 72) return `${Math.floor(jam)} jam`;
  return `${Math.floor(jam / 24)} hari`;
}

export const teksKeadaan: Record<KeadaanRekam, string> = {
  menyambung: 'Menyambung ke kamera...',
  merekam: 'Merekam',
  memproses: 'Memproses klip...',
  selesai: 'Selesai',
  gagal: 'Gagal',
  dibatalkan: 'Dibatalkan',
};

// --- label frame di UI (tab Label editor penanda) ---------------------------------------------------------

export type StatusLabel = 'belum' | 'sudah' | 'kosong';

export interface KotakLabelApi {
  kelas: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
}

export interface LabelFrame {
  status: StatusLabel;
  kotak: KotakLabelApi[];
  gt: boolean;
  kameraId: string | null;
}

const urlLabel = (klip: string, nama: string) =>
  `${dasar}/frame/${encodeURIComponent(klip)}/${encodeURIComponent(nama)}/label`;

export const ambilLabelFrame = (klip: string, nama: string) =>
  jalankan<LabelFrame>(urlLabel(klip, nama));

/** Simpan label: `{kotak}` atau `{kosong:true}` (tanda eksplisit tanpa kendaraan). */
export const simpanLabelFrame = (
  klip: string,
  nama: string,
  isi: { kotak: KotakLabelApi[] } | { kosong: true },
) =>
  jalankan<{ status: StatusLabel; kotak: number; gt: boolean }>(urlLabel(klip, nama), {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(isi),
  });

export const hapusLabelFrame = (klip: string, nama: string) =>
  jalankan<{ status: 'belum' }>(urlLabel(klip, nama), { method: 'DELETE' });

// --- pra-label (usulan kotak dari model; tidak menulis label) -------------------------------------------------

export interface UsulanPralabel {
  kelas: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
  skor: number;
}

export const pralabelFrame = (klip: string, nama: string, conf: number) =>
  jalankan<{ kotak: UsulanPralabel[]; inferMs: number }>(
    `${dasar}/frame/${encodeURIComponent(klip)}/${encodeURIComponent(nama)}/pralabel`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ conf }),
    },
  );
