/** Logika murni langkah 6 (model): validasi berkas, status versi, format dan selisih hasil banding, pesan galat. */
import { GalatLatihApi, pesanGalat, teksUkuran } from './api';
import type {
  HasilBanding,
  InfoModel,
  ModelBanding,
  StatusTugasModel,
  VersiModel,
} from './model-api';

export const BATAS_BERKAS_BYTE = 120 * 1024 * 1024;
export const BATAS_VERSI = 10;
export const BATAS_CATATAN = 500;
export const ID_KLIP_UJI = 'klip-uji';
export const TEKS_BUKAN_AKURASI =
  'Angka pembanding, bukan akurasi. Akurasi butuh hitungan manual (bagian D).';
export const TEKS_PERKIRAAN_BANDING = '±3-4 menit per menit klip; live harus mati';
export const TEKS_BANDING_BUTUH_LAIN = 'Unggah model lain dulu untuk dibandingkan.';
export const TEKS_KONFIRMASI_LIVE =
  'Live akan dimulai ulang dengan model baru (jeda beberapa detik). Lanjut?';

/** Urutan tampil kelas; yang tidak dikenal menyusul urut abjad. */
const URUTAN_KELAS = ['motor', 'mobil', 'bus', 'truk', 'sepeda', 'becak', 'bentor'];

export function periksaBerkasModel(b: { name: string; size: number }): string | null {
  if (!/\.onnx$/i.test(b.name)) return 'Berkas harus berekstensi .onnx (.pt tidak diterima).';
  if (b.size <= 0) return 'Berkas kosong.';
  if (b.size > BATAS_BERKAS_BYTE)
    return `Berkas ${teksUkuran(b.size)} melebihi batas ${teksUkuran(BATAS_BERKAS_BYTE)}.`;
  return null;
}

const RINCIAN_MODEL: Record<string, string> = {
  NC_SALAH: 'Jumlah kelas harus 4 atau 7 (80 hanya bila server mengizinkan, MODEL_IZINKAN_COCO=1).',
  KELAS_TIDAK_DIKENAL: 'Ada nama kelas yang tidak dikenal.',
  BENTUK_SALAH:
    'Bentuk keluaran model tidak sesuai. Pakai berkas .onnx dari notebook Colab (nama berakhiran -nms.onnx; kepala mentah [1, 4+kelas, N]). Ekspor e2e atau NMS di dalam model ([1,300,6]) ditolak.',
  IMGSZ: 'Ukuran masukan harus kelipatan 32.',
  MUAT_GAGAL: 'Model gagal dimuat oleh mesin ONNX.',
};

const PESAN_MODEL: Record<string, string> = {
  NAMA_TIDAK_VALID: 'Nama versi model tidak valid.',
  MODEL_TIDAK_ADA: 'Versi model tidak ditemukan (mungkin sudah dihapus).',
  BERKAS_TERLALU_BESAR: `Berkas melebihi batas ${teksUkuran(BATAS_BERKAS_BYTE)}.`,
  JENIS_BERKAS: 'Hanya berkas .onnx yang diterima.',
  MODEL_TIDAK_VALID: 'Model tidak lolos pemeriksaan.',
  TUGAS_BERJALAN:
    'Masih ada tugas yang berjalan (model, rekam, frame, pra-label, atau latih). Tunggu atau batalkan.',
  LIVE_AKTIF: 'Live sedang berjalan. Matikan live dulu, atau pilih mulai ulang live.',
  MODEL_AKTIF: 'Model aktif atau model sebelumnya tidak bisa dihapus.',
  MODEL_DIKUNCI_ENV:
    'Model dikunci oleh pengaturan server (DETEKSI_MODEL); tidak bisa diganti dari sini.',
  MODEL_SUDAH_ADA: 'Model dengan isi yang sama sudah diunggah.',
  KONFIRMASI_SALAH:
    'Konfirmasi tidak cocok dengan versi yang dipilih. Muat ulang halaman, lalu coba lagi.',
  BANDING_TIDAK_ADA: 'Hasil banding tidak ditemukan (mungkin sudah dihapus).',
  KLIP_TIDAK_ADA: 'Klip tidak ditemukan (mungkin sudah dihapus).',
  KLIP_DIPAKAI: 'Klip sedang dipakai banding; hapus/ubah setelah banding selesai.',
  CATATAN_TERLALU_PANJANG: 'Catatan terlalu panjang (maksimal 500 karakter).',
  PANJANG_DIBUTUHKAN:
    'Unggahan ditolak karena ukuran berkas tidak terbaca; coba unggah ulang dari browser.',
  KLIP_SEDANG_DIREKAM: 'Klip masih direkam; tunggu rekaman selesai.',
  LATAR_BERJALAN: 'Gambar latar sedang dibuat dari live; tunggu selesai lalu coba lagi.',
  BATAS_VERSI: `Sudah ada ${BATAS_VERSI} versi. Hapus versi lama dulu.`,
};

/** Pesan tetap dari kode galat model; kode umum jatuh ke `pesanGalat`. */
export function pesanModel(code: string, rincian: string | null = null): string {
  const langsung = RINCIAN_MODEL[code];
  if (langsung) return `${PESAN_MODEL.MODEL_TIDAK_VALID} ${langsung}`;
  const dasar = PESAN_MODEL[code] ?? pesanGalat(code);
  const r = code === 'MODEL_TIDAK_VALID' && rincian ? RINCIAN_MODEL[rincian] : undefined;
  return r ? `${dasar} ${r}` : dasar;
}

export function pesanGalatModel(e: unknown): string {
  return e instanceof GalatLatihApi ? pesanModel(e.code, e.rincian) : pesanGalat('GALAT');
}

/** Pesan akhir tugas model yang gagal: pesan server, atau pesan dari kode. */
export function pesanTugasGagal(t: StatusTugasModel): string {
  return t.pesan ?? pesanModel(t.kode ?? 'GALAT');
}

export const tugasModelBerjalan = (t: StatusTugasModel | null): boolean =>
  t !== null && t.keadaan === 'berjalan';

export function judulTugasModel(t: StatusTugasModel): string {
  const nama = t.jenis === 'validasi' ? 'Memeriksa model' : 'Membandingkan model';
  if (t.keadaan === 'selesai')
    return t.jenis === 'validasi' ? 'Model lolos pemeriksaan' : 'Banding selesai';
  if (t.keadaan === 'gagal')
    return t.jenis === 'validasi' ? 'Pemeriksaan model gagal' : 'Banding gagal';
  if (t.keadaan === 'batal') return 'Tugas model dibatalkan';
  return nama;
}

export const persenProgres = (p: number): number =>
  Number.isFinite(p) ? Math.round(Math.min(1, Math.max(0, p)) * 100) : 0;

export type LabelStatus = 'aktif' | 'sebelumnya' | 'bawaan';
export function statusVersi(
  v: Pick<VersiModel, 'id' | 'bawaan'>,
  info: Pick<InfoModel, 'aktif' | 'sebelumnya'>,
): LabelStatus[] {
  const s: LabelStatus[] = [];
  if (v.id === info.aktif) s.push('aktif');
  if (v.id === info.sebelumnya) s.push('sebelumnya');
  if (v.bawaan) s.push('bawaan');
  return s;
}

/** Hapus: bukan bawaan, bukan aktif, bukan sebelumnya. */
export const bolehHapus = (
  v: Pick<VersiModel, 'id' | 'bawaan'>,
  info: Pick<InfoModel, 'aktif' | 'sebelumnya'>,
): boolean => !v.bawaan && v.id !== info.aktif && v.id !== info.sebelumnya;

export const bolehAktifkan = (
  v: Pick<VersiModel, 'id' | 'validasi'>,
  info: Pick<InfoModel, 'aktif' | 'dikunciEnv'>,
) => !info.dikunciEnv && v.id !== info.aktif && v.validasi.ok;

export const teksUkuranMasukan = (v: Pick<VersiModel, 'tinggi' | 'lebar'>): string =>
  `${v.lebar}×${v.tinggi}`;

export function urutkanKelas(nama: Iterable<string>): string[] {
  const unik = [...new Set(nama)];
  const rank = (k: string) => {
    const i = URUTAN_KELAS.indexOf(k);
    return i < 0 ? URUTAN_KELAS.length : i;
  };
  return unik.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** Angka dengan koma desimal: 1,5. null/NaN -> "—". */
export function angka(n: number | null | undefined, digit = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return n.toFixed(digit).replace('.', ',');
}

/** Selisih bertanda: "+3", "-2", "0"; null -> "—". */
export function teksSelisih(n: number | null, digit = 0): string {
  if (n === null || !Number.isFinite(n)) return '—';
  const r = Number(n.toFixed(digit));
  if (r === 0) return '0';
  return `${r > 0 ? '+' : '-'}${angka(Math.abs(r), digit)}`;
}

export const teksInfer = (m: Pick<ModelBanding, 'inferMsMedian' | 'inferMsP95'>): string =>
  `${angka(m.inferMsMedian, 0)} ms (p95 ${angka(m.inferMsP95, 0)} ms)`;

export interface SelKelas {
  total: number;
  rataPerFrame: number;
  trackUnik: number;
  masuk: number;
  keluar: number;
}

export interface BarisKelas {
  kelas: string;
  /** Satu per model; null = kelas tidak ada di model itu. */
  sel: (SelKelas | null)[];
  /** Total deteksi model terakhir dikurangi model pertama; null bila salah satu tidak punya kelas. */
  selisihTotal: number | null;
}

export interface BarisMenit {
  menit: number;
  /** Per model: jumlah masuk dan keluar semua kelas pada menit itu. */
  sel: { masuk: number; keluar: number }[];
}

export interface RingkasBanding {
  idModel: string[];
  baris: BarisKelas[];
  perMenit: BarisMenit[];
  infer: string[];
  antrean: string[];
  frame: number[];
}

export function ringkasBanding(h: Pick<HasilBanding, 'model'>): RingkasBanding {
  const kelas = urutkanKelas(
    h.model.flatMap((m) => [
      ...Object.keys(m.deteksiPerKelas),
      ...Object.keys(m.trackUnikPerKelas),
      ...m.masukKeluarPerMenit.map((x) => x.kelas),
    ]),
  );
  const baris: BarisKelas[] = kelas.map((k) => {
    const sel = h.model.map((m): SelKelas | null => {
      const d = m.deteksiPerKelas[k];
      if (!d) return null;
      let masuk = 0;
      let keluar = 0;
      for (const x of m.masukKeluarPerMenit)
        if (x.kelas === k) {
          masuk += x.masuk;
          keluar += x.keluar;
        }
      return {
        total: d.total,
        rataPerFrame: d.rataPerFrame,
        trackUnik: m.trackUnikPerKelas[k] ?? 0,
        masuk,
        keluar,
      };
    });
    const a = sel[0];
    const b = sel.length > 1 ? sel[sel.length - 1] : null;
    return { kelas: k, sel, selisihTotal: a && b ? b.total - a.total : null };
  });
  const menit = [
    ...new Set(h.model.flatMap((m) => m.masukKeluarPerMenit.map((x) => x.menit))),
  ].sort((a, b) => a - b);
  const perMenit = menit.map((n) => ({
    menit: n,
    sel: h.model.map((m) => {
      let masuk = 0;
      let keluar = 0;
      for (const x of m.masukKeluarPerMenit)
        if (x.menit === n) {
          masuk += x.masuk;
          keluar += x.keluar;
        }
      return { masuk, keluar };
    }),
  }));
  return {
    idModel: h.model.map((m) => m.id),
    baris,
    perMenit,
    infer: h.model.map(teksInfer),
    antrean: h.model.map((m) => (m.rataAntrean === null ? '—' : `${angka(m.rataAntrean, 1)}%`)),
    frame: h.model.map((m) => m.frame),
  };
}

/** Nama pendek versi untuk judul kolom: bawaan, atau nama berkas asli (fallback id). */
export function namaVersi(
  v: Pick<VersiModel, 'id' | 'namaAsli' | 'bawaan'> | undefined,
  id: string,
): string {
  if (id === 'env') return 'Model dari pengaturan server (env)';
  if (!v) return id;
  return v.bawaan ? 'Model bawaan' : v.namaAsli || v.id;
}

/** Perkiraan durasi banding dari durasi klip (detik); null = tidak diketahui. */
export function perkiraanBanding(durasiDetik: number | null): string {
  if (durasiDetik === null || !Number.isFinite(durasiDetik) || durasiDetik <= 0)
    return TEKS_PERKIRAAN_BANDING;
  const menit = durasiDetik / 60;
  const lo = Math.max(1, Math.round(menit * 3));
  const hi = Math.max(lo, Math.round(menit * 4));
  return `±${lo}-${hi} menit untuk klip ini; live harus mati`;
}
