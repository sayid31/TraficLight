/**
 * Cermin klien dari `server/hitung/tipe.ts` (sumber kebenaran; bentuk JSON harus sama). Tambahan klien: `LABEL_TIPE`.
 */
export const JENIS = ['motor', 'mobil', 'bus', 'truk', 'sepeda', 'becak', 'bentor'] as const;
export type Jenis = (typeof JENIS)[number];

export const TIPE = ['masuk', 'masuk_sisi', 'keluar'] as const;
export type TipeKejadian = (typeof TIPE)[number];

export const LABEL_TIPE: Record<TipeKejadian, string> = {
  masuk: 'Masuk garis',
  masuk_sisi: 'Masuk sisi',
  keluar: 'Keluar',
};

export interface Kejadian {
  /** Nomor urut unik di sesi (tidak dipakai ulang). */
  n: number;
  /** Detik video (jam media). */
  t: number;
  jenis: Jenis;
  tipe: TipeKejadian;
  kecepatan: number;
  catatan?: string;
}

export type PerJenis = Record<Jenis, number>;

export interface SampelAntre {
  menit: number;
  t: number;
  perJenis: PerJenis;
  catatan?: string;
  /** true = diturunkan otomatis dari tabel hitungan (awalZona + masuk - keluar); tidak ada = nilai manual. */
  otomatis?: boolean;
}

/** Isi awal zona antrean pada detik 0 (per jenis). `dilewati` = pengguna melewati isian (dianggap 0). */
export interface AwalZona {
  perJenis: PerJenis;
  dilewati?: boolean;
}

export type SumberWaktu = 'rvfc' | 'currentTime';
export type JenisSesi = 'utama' | 'ulang';

export interface KlipInfo {
  fps: number;
  lebar: number;
  tinggi: number;
  durasi: number;
}

export interface LogGt {
  versi: 1;
  klip: string;
  sid: string;
  jenis: JenisSesi;
  revisi: number;
  dibuat?: string;
  diubah?: string;
  selesai?: boolean;
  sumberWaktu: SumberWaktu;
  klipInfo: KlipInfo;
  penanda: { kameraId: string; nomor: number } | null;
  kejadian: Kejadian[];
  sampelAntre: SampelAntre[];
  catatanKlip: string;
  /** Opsional: log lama tidak punya. Klien mengirim `null` untuk menghapus (reset). */
  awalZona?: AwalZona | null;
}

export interface RingkasSesi {
  sid: string;
  jenis: JenisSesi;
  revisi: number;
  diubah: string;
  selesai: boolean;
  jumlahKejadian: number;
}

export interface KlipGt {
  nama: string;
  durasiDetik: number | null;
  kameraId: string | null;
  sisaUmurJam: number | null;
  jumlahSesi: number;
  codec: string | null;
  terkunci: boolean;
}

export interface InfoKlipGt extends KlipInfo {
  penanda: { kameraId: string; nomor: number } | null;
}

/** Satu sel perbandingan per menit per jenis per tipe. */
export interface SelBanding {
  menit: number;
  jenis: Jenis;
  tipe: TipeKejadian;
  gt: number;
  mesin: number;
}

export type KategoriCocok = 'cocok' | 'hilang' | 'lebih' | 'salah_jenis';

export interface KejadianBanding {
  kategori: KategoriCocok;
  /** Waktu GT (cocok/hilang/salah_jenis) atau waktu mesin (lebih), detik video. */
  t: number;
  jenis: Jenis;
  tipe: TipeKejadian;
  /** Hanya cocok/salah_jenis: waktu kejadian mesin dan selisihnya (mesin - GT). */
  tMesin?: number;
  selisih?: number;
  /** Hanya salah_jenis: jenis yang dicatat mesin. */
  jenisMesin?: Jenis;
  /** Keterangan indikatif; BUKAN klaim penyebab. */
  alasan?: string;
}

export interface SelAntre {
  menit: number;
  jenis: Jenis;
  gt: number;
  mesin: number;
}

export interface HasilBanding {
  keadaan: 'berjalan' | 'selesai' | 'gagal' | 'dibatalkan';
  /** 0..1 bila diketahui. */
  progres?: number | null;
  kode?: string | null;
  pesan?: string | null;
  tabel: SelBanding[];
  /** Antrean detik ke-30 per menit per jenis (hanya menit yang disampel kedua pihak). */
  antre: SelAntre[];
  kejadian: KejadianBanding[];
  /** Median selisih waktu (dtk) pasangan cocok: indikasi jeda reaksi. */
  medianSelisih?: number | null;
  stride?: number | null;
  fpsEfektif?: number | null;
  /** Jumlah kejadian mesin berjenis di luar 7 jenis (mis. `lainnya`) yang tidak dibandingkan. */
  diluarJenis?: number;
  /** Menit klip yang hanya tercakup sebagian. */
  menitParsial?: number[];
  toleransiDetik?: number;
  dibuat?: string;
  /** Peringatan indikatif untuk pembaca (mis. penanda tanpa garis masuk). */
  peringatan?: string[];
  /** Revisi log yang dibandingkan (bila log berubah sesudahnya, hasil ini basi). */
  revisiLog?: number;
  catatan?: string;
}

export interface StatusTugasHitung {
  jenis: 'hitung';
  klip: string;
  sid: string;
  keadaan: 'berjalan' | 'selesai' | 'gagal' | 'dibatalkan';
  progres: number;
  kode?: string;
  pesan?: string;
}
