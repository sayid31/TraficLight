/**
 * Pengelola sesi live (SATU sesi untuk seluruh server, BANYAK penonton): sumber (CCTV atau rekaman klip uji) ->
 * deteksi ONNX di worker thread -> ByteTrack -> `MesinLalin` -> pesan yang DISIARKAN ke semua penonton WebSocket.
 * Satu kamera aktif, satu ffmpeg, satu deteksi; penonton tambahan hanya menambah biaya kirim (pesan JSON
 * di-serialisasi sekali per siaran).
 *
 * Aturan keras (keputusan pengguna 20 Nov 2026, nonton bareng 25 Nov 2026):
 *  - Hanya baca; TIDAK ada video/segmen ke disk (frame dan potongan fMP4 hanya di memori).
 *  - Alamat/kunci CCTV tidak pernah masuk pesan klien, log, atau pesan galat. Semua teks yang keluar dari sumber
 *    disamarkan (`samarkan` + turunan alamat); pesan ke klien memakai teks generik.
 *  - Frame TERBARU saja: sumber live berkapasitas 1 (frame lama dibuang), pacing <= `fpsMaks`, tidak ada antrean.
 *  - Sambung ulang otomatis dengan jeda bertambah (2 -> 4 -> 8 ... maks 60 detik).
 *  - Kendali: `mulai` untuk kamera yang sedang aktif = bergabung. Kamera LAIN ditolak `KAMERA_LAIN_AKTIF` (pesan
 *    menyebut nama/id kamera aktif), kecuali super-admin dengan `ganti: true`: sesi lama berhenti dan semua penonton
 *    ikut pindah ke kamera baru. `henti` hanya melepas penonton itu; penonton terakhir yang `henti` = sesi berhenti.
 *    Sambungan putus tidak langsung menghentikan sesi: sesi berhenti bila tidak ada penonton `batasTanpaKlienMs`.
 *  - Backpressure per penonton: penonton yang antrean kirimnya menumpuk dilewati (frame/fragmen), yang lain tidak.
 *  - Mode `mse`: init segment + fragmen sejak keyframe terakhir (GOP) disimpan di memori, sehingga penonton yang
 *    datang belakangan langsung menerima init + GOP lalu fragmen live. Penonton yang fragmennya dilewati menunggu
 *    keyframe berikutnya (bukan menerima potongan tengah GOP).
 *  - Anti-kotak-ganda (26 Nov 2026, `dedup`, bawaan nyala; env DETEKSI_DEDUP=0 di perakitan bawaan = mati, setara
 *    Python): deteksi -> `dedupDeteksi` -> ByteTrack -> `PenyambungTrack` -> mesin (lihat `server/lalin/dedup.ts`).
 *  - Hitungan (26 Nov 2026): "di zona", per kelas, dan menunggu = zona ANTREAN saja; "area lain" terpisah
 *    (`areaLain`). Bila ada garis masuk antrean: masuk/keluar = lintas garis masuk / garis berhenti (sekali per
 *    kendaraan, umur minimum 3 frame); tanpa garis masuk: cara lama (jumlah lintas semua garis, setara Python).
 *    Masuk/keluar kumulatif sejak sesi dimulai (tidak kembali ke 0 saat sumber tersambung ulang / klip diulang).
 *  - Antrean input-output (27 Nov 2026, `LapisAntrean` di `server/lalin/antrean-io.ts`, dibuat ulang bersama mesin):
 *    pelacak -> suara terbanyak + kotak terkunci (hanya bila dedup nyala) -> mesin (kotak tampil saja) ->
 *    penghitung per kaki (`hitungan.kaki`, `hitungan.antreanIo`). Kotak terkunci dikirim dengan `tersembunyi: true`.
 * Modul ini tidak mengimpor basis data/ONNX/ffmpeg langsung: semuanya lewat `DepPengelola` (palsu di tes).
 */
import { samarkan } from '../cctv/penyamaran';
import { type AreaPrivasi, filterPrivasi } from '../cctv/snapshot';
import {
  LapisAntrean,
  type OpsiAntreanIo,
  type OpsiKunci,
  type OpsiLapis,
} from '../lalin/antrean-io';
import { type Citra, citraDariBytes } from '../lalin/citra';
import { dedupDeteksi, PenyambungTrack } from '../lalin/dedup';
import { homografiKalibrasi, kalibrasiAspekBasi, penghitungUjungKal } from '../lalin/kalibrasi';
import { garisMasukPiksel, type KonfigKamera, keKonfigPython } from '../lalin/konfig';
import { type DeteksiLacak, MesinLalin, type PeristiwaAntrean } from '../lalin/mesin';
import { ByteTrack, type Deteksi, KONFIG_BYTETRACK_PADAT } from '../lalin/pelacak/bytetrack';
import { skalaSah } from '../lalin/skala';
import { PelacakStatusKotak, ringkasPenandaLive } from '../lalin/status-kotak';
import { type AmbangTingkat, ambangEfektif } from '../lalin/tingkat-meter';
import { type JenisGalat, klasifikasiGalat, LABEL_JENIS_GALAT } from '../log/format';
import type { KaitSampel } from '../sampel/penulis';
import {
  langkahTingkat,
  type MasukanTingkat,
  type StatusTingkat,
  statusAwalTingkat,
} from '../simpang/tingkat';
import type { InfoVideo, SumberMse } from './aliran-mse';
import type { Detektor, FabrikDetektor } from './detektor';
import { fragmenKunci } from './fmp4';
import type {
  HitunganLive,
  InfoLatarLive,
  KakiLive,
  KeadaanLive,
  KotakLive,
  PenandaLive,
  PesanServer,
  SumberLive,
} from './kontrak-live';
import {
  ambilKunci,
  bisaAmbilKunci,
  kameraDipegang,
  lepasKunci,
  PEMILIK_LIVE,
} from './kunci-kamera';
import { KELAS_NAMA } from './mesin-ort';
import type { FabrikPengode, PengodeJpeg } from './pengode-jpeg';
import {
  type FrameMentah,
  type InfoSumber,
  jedaSambungSebab,
  type KebijakanSambung,
  type SumberVideo,
} from './sumber';
import type { TapHulu } from './tap-hulu';
import { lepasUkurKamera, type PenghitungKamera, ukurKamera } from './ukur';

/** Pendengar frame mentah sesi live (pembuat gambar latar menumpang sesi tanpa sambungan kedua). */
export interface PendengarFrame {
  frame(f: FrameMentah): void;
  /** Sesi berhenti: tidak ada frame lagi. */
  selesai(): void;
}

export const ID_REKAMAN = 'klip-uji';
/** Encode malas: encode ulang dimatikan setelah selama ini tanpa penonton `mse`. */
export const TUNDA_MATI_VIDEO_MS = 5000;
export const AMBANG_PERINGATAN_FPS = 3;
/**
 * Mode tile (Layar pantau simpang, S6): JPEG kecil dari frame yang SUDAH didekode untuk deteksi (tanpa sambungan
 * kedua, tanpa menambah deteksi). Lebar maks 480 px, paling cepat satu gambar tiap 500 ms (±2 FPS) per sesi,
 * pengode terpisah (privasi ditutup di resolusi asli, lalu diperkecil). Hanya di memori, tidak ke disk.
 */
export const LEBAR_TILE = 480;
export const JARAK_TILE_MS = 500;
const KUALITAS_TILE = 7;

/** Ukuran tile (genap, lebar <= LEBAR_TILE, rasio dipertahankan) untuk frame lebar x tinggi. */
export function ukuranTile(lebar: number, tinggi: number): { lebar: number; tinggi: number } {
  if (lebar <= LEBAR_TILE) return { lebar, tinggi };
  const l = LEBAR_TILE;
  const t = Math.max(2, Math.round((tinggi * l) / lebar / 2) * 2);
  return { lebar: l, tinggi: t };
}

/** Filter ffmpeg tile: privasi (resolusi asli) lalu skala; null bila tidak perlu apa-apa. */
export function filterTile(privasi: string | null, lebar: number, tinggi: number): string | null {
  const u = ukuranTile(lebar, tinggi);
  const skala = u.lebar === lebar && u.tinggi === tinggi ? null : `scale=${u.lebar}:${u.tinggi}`;
  return [privasi, skala].filter(Boolean).join(',') || null;
}
/** Batas byte GOP yang disimpan untuk penonton terlambat; lebih dari ini penonton baru menunggu keyframe. */
export const BATAS_GOP_BYTE = 8 * 1024 * 1024;
const PERAN_SUPER_ADMIN = 'super-admin';

/** Batas frekuensi penonton membangunkan sesi yang tidur lama karena 403. */
const JEDA_BANGUN_403_MS = 60_000;

/** Jeda sambung ulang sesi live: 2 -> 4 -> 8 ... maks 60 detik, tanpa menyerah. */
export const SAMBUNG_LIVE: KebijakanSambung = {
  awalMs: 2000,
  maksMs: 60_000,
  faktor: 2,
  maksPercobaan: Number.MAX_SAFE_INTEGER,
};

type KameraAktif = { id: string; sumber: SumberLive; nama: string | null };

/** Galat yang aman dikirim ke klien (pesan sudah tanpa alamat). */
export class GalatLive extends Error {
  constructor(
    public readonly kode: string,
    message: string,
    public readonly kameraAktif?: KameraAktif,
  ) {
    super(message);
  }
}

export interface KlienLive {
  kirim(p: PesanServer): void;
  /** Kirim teks JSON yang sudah diserialisasi (siaran: serialisasi sekali untuk semua penonton). Opsional. */
  kirimTeks?(teks: string): void;
  tutup(): void;
  tersambung(): boolean;
  /** true bila antrean kirim klien menumpuk: frame dilewati (tidak ditumpuk). */
  sibuk?(): boolean;
  /** Kirim pesan BINER (potongan fMP4 mode `mse`). Tidak ada = klien hanya bisa mode JPEG. */
  kirimBiner?(data: Uint8Array): void;
  /**
   * Server memindahkan klien ini dari sesi video-saja ke sesi simpang (penonton tile): penerima (sambungan) mencatat
   * `tile` supaya `henti`/tutup nanti melepasnya dari sesi simpang. Opsional.
   */
  saatDialihkan?(tile: { pengelola: PengelolaLive; klien: KlienLive }): void;
}

/** Penonton yang dicabut dari sesi (lihat `PengelolaLive.cabutPenonton`). */
export interface PenontonDicabut {
  klien: KlienLive;
  konteks: KonteksLive;
  mintaMse: boolean;
}

export interface KonteksLive {
  actor: { id: string; email?: string | null; role?: string | null } | null;
  headers: Headers | null;
}

export type AksiAuditLive = 'mulai' | 'henti';
export interface PeristiwaAuditLive {
  aksi: AksiAuditLive;
  kameraId: string;
  sumber: SumberLive;
  konteks: KonteksLive;
  alasan?: string;
  durasiMs?: number;
  frame?: number;
  /** Jumlah penonton terbanyak selama sesi (hanya pada `henti`). */
  penontonMaks?: number;
}

export interface SumberDibuat {
  sumber: SumberVideo;
  /** Laju frame efektif (fps video / stride, atau laju ambil di live) untuk `MesinLalin`; dibaca setelah `buka()`. */
  fpsEfektif: (info: InfoSumber) => number;
  /** Turunan alamat yang harus disamarkan dari teks apa pun. */
  rahasia: readonly string[];
}

export interface SumberMseDibuat {
  sumber: SumberMse;
  fpsEfektif: (info: InfoSumber) => number;
  rahasia: readonly string[];
}

export interface DepPengelola {
  /**
   * Opsional: pemeriksaan paling awal (sebelum kunci kamera), mis. mode satu kamera ditolak selagi live simpang
   * berjalan. Melempar GalatLive. Sinkron. Mengembalikan `{ tanpaDeteksi: true }` = sesi "video saja" (tanpa detektor,
   * wajib mse, kunci ringan; kamera di luar simpang yang berjalan).
   */
  periksaAwal?(kameraId: string, sumber: SumberLive): undefined | { tanpaDeteksi?: true };
  /** Melempar GalatLive bila kamera/sumber tidak sah atau sedang dipakai. Sinkron. `tanpaDeteksi`: lewati cek model. */
  periksa(kameraId: string, sumber: SumberLive, opsi?: { tanpaDeteksi?: boolean }): void;
  /** Opsional: validasi ulang alamat kamera sebelum diberikan ke ffmpeg; melempar GalatLive (fatal untuk sesi). */
  validasiAlamat?(kameraId: string, sumber: SumberLive): Promise<void>;
  buatSumber(kameraId: string, sumber: SumberLive, fpsMaks: number): SumberDibuat;
  /**
   * Sumber mode `mse` (video langsung + frame deteksi dari satu sambungan). Tidak ada = server hanya mode JPEG.
   * `filterPrivasi` (filter ffmpeg atau null): bila ada, video ke klien di-encode ulang dengan area privasi ditutup.
   */
  buatSumberMse?(
    kameraId: string,
    sumber: SumberLive,
    fpsMaks: number,
    filterPrivasi: string | null,
    opsi?: { enkodeMalas?: boolean; tanpaFrame?: boolean },
  ): SumberMseDibuat;
  fabrikDetektor: FabrikDetektor;
  fabrikPengode: FabrikPengode;
  muatPenanda(kameraId: string): KonfigKamera | null;
  /** Melempar bila berkas privasi rusak (sesi ditolak, bukan lolos). */
  muatPrivasi(kameraId: string): AreaPrivasi | null;
  muatLatar(
    kameraId: string,
    sumber: SumberLive,
    lebar: number,
    tinggi: number,
  ): Promise<Citra | null>;
  /** Keterangan latar untuk klien (`hitungan.latar`), dipanggil setelah `muatLatar`. Tidak ada = tanpa keterangan. */
  infoLatar?(
    kameraId: string,
    sumber: SumberLive,
    lebar: number,
    tinggi: number,
  ): InfoLatarLive | null;
  /** Nama tampilan kamera (dari daftar CCTV, BUKAN alamat). Tidak ada/null = id saja. */
  namaKamera?(kameraId: string, sumber: SumberLive): string | null;
  audit?(e: PeristiwaAuditLive): void;
  log?(pesan: string, meta?: Record<string, unknown>): void;
  /** Kait penulis sampel angka per detik (`server/sampel/`); tidak ada = tidak merekam angka. */
  sampel?: KaitSampel;
}

export interface OpsiPengelola {
  fpsMaks?: number;
  jedaStatusMs?: number;
  batasTanpaKlienMs?: number;
  sambung?: KebijakanSambung;
  /** Jendela pengukuran FPS efektif (ms) dan lama sebelum peringatan FPS boleh muncul (ms). */
  jendelaFpsMs?: number;
  awalPeringatanMs?: number;
  sekarang?: () => number;
  /** Lapisan anti-kotak-ganda pasca-NMS dan pasca-pelacak (bawaan true; false = setara Python). */
  dedup?: boolean;
  /** Ambang antrean input-output dan kotak terkunci (`server/lalin/antrean-io.ts`; bawaan modul itu). */
  antreanIo?: { io?: Partial<OpsiAntreanIo>; kunci?: Partial<OpsiKunci> };
  /** Pemilik dan grup kunci kamera (bawaan `live` tanpa grup = mode satu kamera; simpang: per kamera + grup). */
  kunci?: { pemilik: string; grup?: string | null };
  /**
   * Batas FPS dinamis (anggaran `DETEKSI_FPS_TOTAL` dibagi kamera aktif, S4), dibaca ulang tiap frame. Hasil
   * dibatasi `fpsMaks` dan minimal 0,5. Tidak ada = `fpsMaks` tetap (mode satu kamera, perilaku lama).
   */
  fpsMaksDinamis?: () => number;
  /**
   * Video simpang (tahap 2): sesi ini memakai sumber `mse` walau penonton pertamanya (jangkar) tanpa video, supaya
   * penonton TILE yang meminta `mse` bisa diizinkan. Bawaan mati (perilaku lama: mode ditentukan penonton pertama).
   */
  sesiMse?: boolean;
  /** Encode ulang (privasi/kodek) hanya jalan selagi ada penonton `mse` (lihat `SumberMse.perluVideo`). */
  enkodeMalas?: boolean;
  /** Batas penonton `mse` per kamera (hanya untuk penonton tile); bawaan 3. */
  batasPenontonMse?: number;
  /** Encode malas: ms tanpa penonton `mse` sebelum encode dimatikan (bawaan `TUNDA_MATI_VIDEO_MS`). */
  tundaMatiVideoMs?: number;
}

/** Hitungan masuk/keluar kumulatif per kelas (satu mesin, atau dasar dari mesin-mesin sebelumnya dalam sesi). */
export interface Kumulatif {
  masuk: Record<string, number>;
  keluar: Record<string, number>;
}

export type AlasanHenti =
  | 'henti-simpang'
  | 'ganti-simpang'
  | 'klien-henti'
  | 'tanpa-klien'
  | 'ganti-kamera'
  | 'galat'
  | 'tutup-server'
  | 'mulai-ulang'
  | 'kamera-diubah';

interface Penonton {
  klien: KlienLive;
  konteks: KonteksLive;
  /** Klien meminta video langsung dan sanggup menerima biner. */
  mintaMse: boolean;
  /** Menerima video langsung (sesi memakai sumber `mse`); false = pesan `frame` JPEG. */
  mse: boolean;
  /** Boleh menerima fragmen (aliran dimulai dari keyframe). */
  videoSiap: boolean;
  /** Pesan `video` mode `jpeg` sudah dikirim (klien minta `mse` tetapi sesi memakai JPEG). */
  jpegDiumumkan: boolean;
  fragmenDibuang: number;
  /** Penonton tile (Layar pantau simpang): JPEG kecil ±2 FPS, bukan pesan `frame` resolusi penuh. */
  tile: boolean;
}

/** Pengode JPEG per sumber: resolusi penuh (penonton JPEG) dan tile (penonton tile), keduanya dibuat malas. */
interface PengodeSesi {
  pengode: PengodeJpeg | null;
  buat: (() => PengodeJpeg) | null;
  tile: PengodeJpeg | null;
  buatTile: (() => PengodeJpeg) | null;
  /** Lebar tile / lebar frame. */
  skalaTile: number;
  ukuranTile: { lebar: number; tinggi: number } | null;
  tileTerakhirMs: number;
}

interface Sesi {
  kameraId: string;
  sumber: SumberLive;
  kameraNama: string | null;
  /** Sesi memakai sumber `mse` (penonton pertama meminta dan server sanggup). */
  mse: boolean;
  /** Sesi "video saja": tanpa detektor, latar, mesin, dan frame RGB; FPS selalu 0. Selalu bermode mse. */
  tanpaDeteksi: boolean;
  fragmenDibuang: number;
  penonton: Map<KlienLive, Penonton>;
  penontonMaks: number;
  /** Konteks pemulai sesi (audit per sesi). */
  konteks: KonteksLive;
  keadaan: KeadaanLive;
  pesan?: string;
  /** Jenis galat sumber terakhir (kategori saja, tanpa teks asli); dipakai pesan status. */
  jenisGalat?: JenisGalat;
  percobaan: number;
  /** Galat 403 beruntun pada sambungan sumber (0 = galat terakhir bukan 403 atau sudah pulih); menentukan jeda panjang. */
  beruntun403: number;
  /** Kapan penonton terakhir membangunkan sesi yang tidur lama karena 403 (batas satu kali per menit). */
  bangun403Ms: number;
  dasarSambung: number;
  dihentikan: boolean;
  alasan: AlasanHenti;
  fatal: GalatLive | null;
  seq: number;
  mulaiMs: number;
  pertamaMs: number | null;
  cap: number[];
  terakhirAdaPenontonMs: number;
  sumberAktif: SumberVideo | null;
  rahasia: readonly string[];
  /** Ukuran video setelah sumber dibuka (untuk pesan `video` mode jpeg ke penonton terlambat). */
  ukuran: { lebar: number; tinggi: number } | null;
  /** Mode `mse`: pesan video + init terakhir, dan fragmen sejak keyframe terakhir. */
  video: { info: InfoVideo; init: Uint8Array } | null;
  gop: Uint8Array[];
  gopByte: number;
  /** `gop` diawali keyframe dan lengkap sampai fragmen terakhir. */
  gopSah: boolean;
  /** Fragmen terakhir bisa dibaca status keyframe-nya (false = aliran tak dikenal: kirim apa adanya). */
  kunciDikenal: boolean;
  /** Keterangan latar untuk klien (hanya bila ada penanda dan dep `infoLatar`). */
  infoLatar?: InfoLatarLive;
  /** Geometri penanda untuk klien (undefined = belum dimuat; null = kamera tanpa penanda). */
  penanda?: PenandaLive | null;
  /** Masuk/keluar dari mesin-mesin sebelumnya dalam sesi ini (sumber tersambung ulang = mesin baru). */
  dasarHitung: Kumulatif;
  /** Masuk/keluar kumulatif mesin yang sedang berjalan. */
  hitungMesin: Kumulatif;
  /** Fps terukur sesi live (cctv) yang dipakai mesin untuk jendela "menunggu"; null = belum diukur. */
  fpsPakai: number | null;
  bingkaiFps: number;
  /** Penyedia inferensi aktual (dari detektor setelah dimuat); hanya dikirim ke super-admin. */
  provider?: 'cpu' | 'dml';
  /** Sejak kapan tidak ada penonton `mse` (hanya untuk mode encode malas); null = ada atau belum dihitung. */
  tanpaMseSejakMs?: number | null;
  bangun: (() => void) | null;
  timer: ReturnType<typeof setInterval> | null;
  selesai: Promise<void>;
}

interface MintaMulai {
  kameraId: unknown;
  sumber: unknown;
  mse?: unknown;
  ganti?: unknown;
}

function galatVideoButuhMse(): GalatLive {
  return new GalatLive(
    'VIDEO_BUTUH_MSE',
    'Selagi live simpang berjalan, kamera ini hanya bisa ditonton sebagai video langsung dan browser ini belum mendukungnya. Coba browser lain atau muat ulang halaman.',
  );
}

/** Ukur lama satu pekerjaan async ke `keluar.ms` (hanya bila pengukuran menyala). */
async function ukurKe<T>(keluar: { ms: number }, fn: () => Promise<T>): Promise<T> {
  const t0 = performance.now();
  try {
    return await fn();
  } finally {
    keluar.ms = performance.now() - t0;
  }
}

/** Ukur durasi satu pekerjaan async (hanya dipanggil bila pengukuran menyala). */
async function ukurWaktu<T>(u: PenghitungKamera, nama: string, fn: () => Promise<T>): Promise<T> {
  const t0 = performance.now();
  try {
    return await fn();
  } finally {
    u.catatDurasi(nama, performance.now() - t0);
  }
}

export class PengelolaLive {
  private sesi: Sesi | null = null;
  /** Pergantian (`mulaiUlang`) sedang berjalan: `mulai` lain menunggu sampai model baru ditulis. */
  private pergantian: Promise<void> | null = null;
  /** Penonton yang menunggu dimulai ulang; `henti`/`lepas` di sela pergantian mengeluarkannya. */
  private menungguUlang: Set<KlienLive> | null = null;
  private readonly pendengar = new Set<{ kameraId: string; p: PendengarFrame }>();
  private readonly fpsMaks: number;
  private readonly jedaStatusMs: number;
  private readonly batasTanpaKlienMs: number;
  private readonly sambung: KebijakanSambung;
  private readonly jendelaFpsMs: number;
  private readonly awalPeringatanMs: number;
  private readonly sekarang: () => number;
  private readonly dedup: boolean;
  private readonly opsiIo: NonNullable<OpsiPengelola['antreanIo']>;
  private readonly pemilikKunci: string;
  private readonly grupKunci: string | null;
  private readonly fpsMaksDinamis: (() => number) | null;
  private readonly sesiMse: boolean;
  private readonly enkodeMalas: boolean;
  private readonly batasPenontonMse: number;
  private readonly tundaMatiVideoMs: number;

  constructor(
    private readonly dep: DepPengelola,
    o: OpsiPengelola = {},
  ) {
    this.fpsMaks = o.fpsMaks && o.fpsMaks > 0 ? o.fpsMaks : 5;
    this.jedaStatusMs = o.jedaStatusMs ?? 1000;
    this.batasTanpaKlienMs = o.batasTanpaKlienMs ?? 30_000;
    this.sambung = o.sambung ?? SAMBUNG_LIVE;
    this.jendelaFpsMs = o.jendelaFpsMs ?? 4000;
    this.awalPeringatanMs = o.awalPeringatanMs ?? 3000;
    this.sekarang = o.sekarang ?? Date.now;
    this.dedup = o.dedup ?? true;
    this.opsiIo = o.antreanIo ?? {};
    this.pemilikKunci = o.kunci?.pemilik ?? PEMILIK_LIVE;
    this.grupKunci = o.kunci?.grup ?? null;
    this.fpsMaksDinamis = o.fpsMaksDinamis ?? null;
    this.sesiMse = o.sesiMse === true;
    this.enkodeMalas = o.enkodeMalas === true;
    this.batasPenontonMse = Math.max(1, Math.floor(o.batasPenontonMse ?? 3));
    this.tundaMatiVideoMs = o.tundaMatiVideoMs ?? TUNDA_MATI_VIDEO_MS;
  }

  /** Batas FPS saat ini: `fpsMaks`, atau anggaran dinamis (dibatasi `fpsMaks`, minimal 0,5). */
  fpsBatas(): number {
    if (!this.fpsMaksDinamis) return this.fpsMaks;
    let v: number;
    try {
      v = this.fpsMaksDinamis();
    } catch {
      return this.fpsMaks;
    }
    return Number.isFinite(v) && v > 0 ? Math.max(0.5, Math.min(this.fpsMaks, v)) : this.fpsMaks;
  }

  /** `klien` sedang menjadi penonton sesi aktif. */
  punyaPenonton(klien: KlienLive): boolean {
    return this.sesi?.penonton.has(klien) ?? false;
  }

  /**
   * Tambahkan penonton ke sesi yang SEDANG berjalan (tidak pernah memulai sesi baru). false bila tidak ada sesi atau
   * sesi sedang berhenti. Dipakai koleksi simpang untuk memasang lagi penonton jangkar setelah sewa diperpanjang.
   */
  tambahPenonton(
    klien: KlienLive,
    konteks: KonteksLive,
    opsi: { tile?: boolean; mse?: boolean } = {},
  ): boolean {
    const s = this.sesi;
    if (!s || s.dihentikan) return false;
    if (!s.penonton.has(klien))
      this.gabung(
        s,
        klien,
        konteks,
        opsi.mse === true && typeof klien.kirimBiner === 'function',
        opsi.tile === true,
      );
    return true;
  }

  /**
   * Keadaan video sesi untuk status koleksi/super-admin: mode (`mse` bila sesi memakai sumber `mse`), jumlah penonton
   * `mse`, dan statistik aliran (fps sumber, kbps ke klien, encode ulang). null bila tidak ada sesi.
   */
  get infoVideo(): {
    mode: 'mse' | 'jpeg';
    penontonMse: number;
    fpsSumber: number | null;
    kbpsKlien: number | null;
    encodeUlang: boolean | null;
    encodeAktif: boolean | null;
  } | null {
    const s = this.sesi;
    if (!s) return null;
    let penontonMse = 0;
    for (const p of s.penonton.values()) if (p.mse) penontonMse++;
    const st = s.mse ? (s.sumberAktif as Partial<SumberMse> | null)?.statistik?.() : undefined;
    return {
      mode: s.mse ? 'mse' : 'jpeg',
      penontonMse,
      fpsSumber: st?.fpsSumber ?? null,
      kbpsKlien: st?.kbpsKlien ?? null,
      encodeUlang: st?.encodeUlang ?? null,
      encodeAktif: st?.encodeAktif ?? null,
    };
  }

  /** Sesi aktif adalah "video saja" (tanpa deteksi). */
  get tanpaDeteksi(): boolean {
    return this.sesi?.tanpaDeteksi === true;
  }

  /**
   * Cabut semua penonton dari sesi (TANPA status diam) lalu hentikan sesi dan tunggu selesai (kunci kamera lepas).
   * Dipakai koleksi simpang saat sesi video-saja harus dialihkan menjadi penonton simpang. Daftar kosong bila tidak
   * ada sesi.
   */
  async cabutPenonton(): Promise<PenontonDicabut[]> {
    const s = this.sesi;
    if (!s || s.dihentikan) return [];
    const daftar = [...s.penonton.values()].map((p) => ({
      klien: p.klien,
      konteks: p.konteks,
      mintaMse: p.mintaMse,
    }));
    s.penonton.clear();
    this.berhenti(s, 'ganti-simpang');
    await s.selesai;
    return daftar;
  }

  /** Kirim status diam ke satu klien (dipakai bila pengalihan penonton gagal). */
  kirimDiam(klien: KlienLive): void {
    this.kirimKe(klien, this.statusDiam());
  }

  /** Penyedia inferensi aktual sesi (setelah model dimuat), atau undefined. */
  get provider(): 'cpu' | 'dml' | undefined {
    return this.sesi?.provider;
  }

  /** Ada sesi (berjalan atau sedang berhenti). */
  get aktif(): { kameraId: string; sumber: SumberLive } | null {
    return this.sesi ? { kameraId: this.sesi.kameraId, sumber: this.sesi.sumber } : null;
  }

  get keadaan(): KeadaanLive {
    return this.sesi?.keadaan ?? 'diam';
  }

  get jumlahPenonton(): number {
    return this.sesi?.penonton.size ?? 0;
  }

  /** Ada pendengar frame mentah (mis. pembuat gambar latar yang menumpang sesi live). */
  get adaPendengarFrame(): boolean {
    return this.pendengar.size > 0;
  }

  /** Nama kamera sesi aktif (dari daftar, bukan alamat) atau null. */
  get namaAktif(): string | null {
    return this.sesi ? samarkan(this.sesi.kameraNama ?? '', this.sesi.rahasia) || null : null;
  }

  /**
   * Dengarkan frame mentah (rgb24, sebelum privasi) sesi CCTV kamera `kameraId` yang sedang berjalan. null bila
   * tidak ada sesi untuk kamera itu. Mengembalikan fungsi pelepas. `selesai` dipanggil saat sesi berhenti.
   */
  dengarFrame(kameraId: string, p: PendengarFrame): (() => void) | null {
    const s = this.sesi;
    if (!s || s.dihentikan || s.sumber !== 'cctv' || s.kameraId !== kameraId) return null;
    const e = { kameraId, p };
    this.pendengar.add(e);
    return () => {
      this.pendengar.delete(e);
    };
  }

  /**
   * Pasang tap pada aliran fMP4 hulu sesi CCTV kamera `kameraId` (sesi bermode `mse` yang sudah siap). null bila
   * tidak ada sesi untuk kamera itu, sesi memakai JPEG, atau aliran belum siap. Mengembalikan pelepas.
   */
  pasangTapHulu(kameraId: string, t: TapHulu): (() => void) | 'belum-siap' | null {
    const s = this.sesi;
    if (!s || s.dihentikan || s.sumber !== 'cctv' || s.kameraId !== kameraId || !s.mse) return null;
    const sm = s.sumberAktif as Partial<SumberMse> | null;
    if (!sm) return 'belum-siap'; // sesi mse sedang membuka sumber
    if (!sm.pasangTapHulu) return null;
    return sm.pasangTapHulu(t) ?? 'belum-siap'; // init belum diterima (menyambung / sambung ulang)
  }

  /**
   * `klien` menonton (kameraId, sumber): bergabung ke sesi yang sama, mulai sesi baru, atau (super-admin dengan
   * `ganti: true`) memindahkan sesi beserta semua penontonnya. Melempar GalatLive (pesan aman) bila ditolak.
   */
  async mulai(klien: KlienLive, minta: MintaMulai, konteks: KonteksLive): Promise<void> {
    const { kameraId, sumber } = minta;
    if (typeof kameraId !== 'string' || !kameraId || kameraId.length > 120)
      throw new GalatLive('KAMERA_TIDAK_VALID', 'ID kamera tidak valid.');
    if (sumber !== 'cctv' && sumber !== 'rekaman')
      throw new GalatLive('SUMBER_TIDAK_VALID', 'Sumber harus "cctv" atau "rekaman".');
    if (sumber === 'rekaman' && kameraId !== ID_REKAMAN)
      throw new GalatLive('KAMERA_TIDAK_VALID', `Mode rekaman hanya untuk kamera "${ID_REKAMAN}".`);
    const mintaMse = minta.mse === true && typeof klien.kirimBiner === 'function';
    // Penonton yang ikut pindah saat super-admin mengganti kamera.
    let pindahan: Penonton[] = [];
    for (;;) {
      // Pergantian model berjalan: tunggu sampai model baru tertulis (sesi baru tidak boleh memakai model lama).
      if (this.pergantian) {
        await this.pergantian;
        continue;
      }
      const s = this.sesi;
      // Sesi lama yang sedang berhenti (mis. halaman dimuat ulang, ganti kamera) ditunggu dulu, bukan ditolak.
      if (s?.dihentikan) {
        await s.selesai;
        continue;
      }
      if (!s) break;
      if (s.kameraId === kameraId && s.sumber === sumber) {
        if (s.tanpaDeteksi && !(mintaMse && s.mse)) throw galatVideoButuhMse();
        this.gabung(s, klien, konteks, mintaMse);
        for (const p of pindahan) this.gabung(s, p.klien, p.konteks, p.mintaMse);
        return;
      }
      const superAdmin = konteks.actor?.role === PERAN_SUPER_ADMIN;
      if (superAdmin && minta.ganti === true && pindahan.length === 0) {
        pindahan = [...s.penonton.values()].filter((p) => p.klien !== klien);
        s.penonton.clear(); // dipindah: tidak menerima status diam dari sesi lama
        this.dep.log?.('live: kamera diganti super-admin', {
          dari: s.kameraId,
          ke: kameraId,
          penonton: pindahan.length,
        });
        this.berhenti(s, 'ganti-kamera');
        continue;
      }
      for (const p of pindahan) this.kirimKe(p.klien, this.statusDiam());
      throw this.galatKameraLain(s, superAdmin);
    }
    let tanpaDeteksi = false;
    try {
      tanpaDeteksi = this.dep.periksaAwal?.(kameraId, sumber)?.tanpaDeteksi === true;
      // Video saja = hanya mode mse (satu koneksi hulu, tanpa frame RGB); JPEG butuh detektor/frame.
      if (tanpaDeteksi && !(mintaMse && this.dep.buatSumberMse)) throw galatVideoButuhMse();
      // Kamera yang sama dengan pemegang lain (mis. rekaman klip latih) boleh; kamera lain ditolak.
      if (
        sumber === 'cctv' &&
        !bisaAmbilKunci(kameraId, this.pemilikKunci, this.grupKunci, tanpaDeteksi)
      )
        throw new GalatLive('SESI_SIBUK', 'Satu kamera sedang dipakai. Tunggu sesi itu selesai.');
      this.dep.periksa(kameraId, sumber, tanpaDeteksi ? { tanpaDeteksi: true } : undefined);
    } catch (e) {
      for (const p of pindahan) this.kirimKe(p.klien, this.statusDiam());
      throw e;
    }
    if (
      sumber === 'cctv' &&
      !ambilKunci(kameraId, this.pemilikKunci, this.grupKunci, tanpaDeteksi)
    ) {
      for (const p of pindahan) this.kirimKe(p.klien, this.statusDiam());
      throw new GalatLive('SESI_SIBUK', 'Satu kamera sedang dipakai. Tunggu sesi itu selesai.');
    }

    let nama: string | null = null;
    try {
      nama = this.dep.namaKamera?.(kameraId, sumber) ?? null;
    } catch {
      nama = null;
    }
    const s = {
      kameraId,
      sumber,
      kameraNama: nama ? nama.slice(0, 200) : null,
      mse: tanpaDeteksi || ((mintaMse || this.sesiMse) && Boolean(this.dep.buatSumberMse)),
      tanpaDeteksi,
      fragmenDibuang: 0,
      penonton: new Map(),
      penontonMaks: 0,
      konteks,
      keadaan: 'menghubungkan',
      percobaan: 0,
      beruntun403: 0,
      bangun403Ms: Number.NEGATIVE_INFINITY,
      dasarSambung: 0,
      dihentikan: false,
      alasan: 'galat',
      fatal: null,
      seq: 0,
      mulaiMs: this.sekarang(),
      pertamaMs: null,
      cap: [],
      terakhirAdaPenontonMs: this.sekarang(),
      sumberAktif: null,
      rahasia: [],
      ukuran: null,
      video: null,
      gop: [],
      gopByte: 0,
      gopSah: false,
      kunciDikenal: false,
      dasarHitung: { masuk: {}, keluar: {} },
      hitungMesin: { masuk: {}, keluar: {} },
      fpsPakai: null,
      bingkaiFps: 0,
      bangun: null,
      timer: null,
      selesai: Promise.resolve(),
    } as Sesi;
    this.sesi = s;
    this.dep.audit?.({ aksi: 'mulai', kameraId, sumber, konteks });
    this.dep.log?.('live: sesi dimulai', { kameraId, sumber });
    this.gabung(s, klien, konteks, mintaMse);
    for (const p of pindahan) this.gabung(s, p.klien, p.konteks, p.mintaMse);
    s.timer = setInterval(() => this.ketuk(s), this.jedaStatusMs);
    s.selesai = this.jalankan(s)
      .catch((e) => this.dep.log?.('live: galat tak terduga', { galat: this.aman(s, e) }))
      .finally(() => this.bersihkan(s));
  }

  /** Penonton meminta henti: hanya penonton itu yang dilepas; penonton terakhir = sesi berhenti. */
  henti(klien: KlienLive): void {
    if (this.menungguUlang?.delete(klien)) {
      this.kirimKe(klien, this.statusDiam());
      return;
    }
    const s = this.sesi;
    if (s?.penonton.delete(klien)) {
      this.kirimKe(klien, this.statusDiam());
      this.dep.log?.('live: penonton keluar', { kameraId: s.kameraId, penonton: s.penonton.size });
      if (s.penonton.size === 0) this.berhenti(s, 'klien-henti');
      else this.kirimStatus(s);
      return;
    }
    this.kirimKe(klien, this.statusDiam());
  }

  /** Sambungan klien putus: penonton dilepas; sesi berhenti bila tanpa penonton selama `batasTanpaKlienMs`. */
  lepas(klien: KlienLive): void {
    this.menungguUlang?.delete(klien);
    const s = this.sesi;
    if (!s?.penonton.delete(klien)) return;
    this.dep.log?.('live: penonton terputus', { kameraId: s.kameraId, penonton: s.penonton.size });
    if (s.penonton.size === 0) s.terakhirAdaPenontonMs = this.sekarang();
    else this.kirimStatus(s);
  }

  /** Hentikan sesi bila ada dan tunggu pembersihan selesai (tes, penutupan server). */
  async tutupSemua(alasan: AlasanHenti = 'tutup-server'): Promise<void> {
    const s = this.sesi;
    if (!s) return;
    this.berhenti(s, alasan);
    await s.selesai;
  }

  /**
   * Kamera CCTV `kameraId` diubah (alamat, Referer, nonaktif) atau dihapus: sesi kamera itu dihentikan dan DITUNGGU
   * (`ulang` = false), atau dimulai ulang dengan penonton yang sama (`ulang` = true) agar memakai alamat/header baru.
   * Sesi kamera lain atau rekaman uji tidak disentuh. true bila ada sesi kamera itu.
   */
  async hentikanKamera(kameraId: string, ulang: boolean): Promise<boolean> {
    const s = this.sesi;
    if (s?.sumber !== 'cctv' || s.kameraId !== kameraId) return false;
    if (ulang) {
      await this.mulaiUlang();
      return true;
    }
    this.berhenti(s, 'kamera-diubah');
    await s.selesai;
    return true;
  }

  /**
   * Mulai ulang sesi aktif dari server (mis. model deteksi diganti, keputusan 13 bagian H): sesi lama dihentikan dan
   * DITUNGGU sampai selesai (detektor lama ditutup, satu sesi = satu model), lalu `antara` dijalankan (mis. tulis
   * model aktif), lalu sesi baru dimulai untuk kamera/sumber yang sama dengan semua penonton yang masih tersambung
   * (konteks dan mode video masing-masing). Penonton tidak menerima status "diam" di sela pergantian.
   * Mengembalikan true bila sesi baru berjalan; false bila tidak ada sesi, tidak ada penonton tersambung, atau sesi
   * baru ditolak (penonton menerima galat + status diam). Galat dari `antara` dilempar ulang SETELAH sesi dipulihkan.
   */
  async mulaiUlang(antara?: () => void | Promise<void>): Promise<boolean> {
    if (this.pergantian) await this.pergantian; // pergantian lain diselesaikan dulu
    let selesaiGanti: () => void = () => {};
    this.pergantian = new Promise<void>((r) => {
      selesaiGanti = r;
    });
    const s = this.sesi;
    const pindahan = s ? [...s.penonton.values()] : [];
    this.menungguUlang = new Set(pindahan.map((p) => p.klien));
    let galat: unknown = null;
    try {
      if (s) {
        s.penonton.clear();
        this.dep.log?.('live: sesi dimulai ulang', {
          kameraId: s.kameraId,
          penonton: pindahan.length,
        });
        this.berhenti(s, 'mulai-ulang');
        await s.selesai;
      }
      try {
        await antara?.();
      } catch (e) {
        galat = e;
      }
    } finally {
      // `mulai` yang menunggu boleh lanjut: model baru sudah tertulis.
      this.pergantian = null;
      selesaiGanti();
    }
    const masih = this.menungguUlang;
    this.menungguUlang = null;
    if (!s) {
      if (galat) throw galat;
      return false;
    }
    const hidup = pindahan.filter((p) => {
      if (!masih.has(p.klien)) return false; // menekan henti / putus di sela pergantian
      try {
        return p.klien.tersambung();
      } catch {
        return false;
      }
    });
    let dimulai = false;
    if (hidup.length) {
      try {
        for (const p of hidup)
          await this.mulai(
            p.klien,
            { kameraId: s.kameraId, sumber: s.sumber, mse: p.mintaMse },
            p.konteks,
          );
        dimulai = true;
      } catch (e) {
        const g = e instanceof GalatLive ? e : null;
        for (const p of hidup) {
          if (this.sesi?.penonton.has(p.klien)) continue;
          if (g) this.kirimKe(p.klien, { t: 'galat', kode: g.kode, pesan: g.message });
          this.kirimKe(p.klien, this.statusDiam());
        }
        dimulai = this.sesi !== null;
      }
    }
    if (galat) throw galat;
    return dimulai;
  }

  // ---------------------------------------------------------------- internal

  private labelKamera(s: Sesi): string {
    const id = s.sumber === 'rekaman' ? `rekaman uji (${s.kameraId})` : s.kameraId;
    const teks = s.kameraNama ? `"${s.kameraNama}" (${id})` : `"${id}"`;
    return samarkan(teks, s.rahasia);
  }

  private galatKameraLain(s: Sesi, superAdmin: boolean): GalatLive {
    const nama = s.kameraNama ? samarkan(s.kameraNama, s.rahasia) : null;
    return new GalatLive(
      'KAMERA_LAIN_AKTIF',
      `Kamera lain sedang ditayangkan: ${this.labelKamera(s)}, ditonton ${s.penonton.size} orang. ` +
        (superAdmin
          ? 'Sebagai super-admin Anda bisa mengganti kamera untuk semua penonton.'
          : 'Hanya satu kamera yang bisa ditayangkan pada satu waktu; tonton kamera itu atau tunggu sesinya selesai.'),
      { id: s.kameraId, sumber: s.sumber, nama },
    );
  }

  private gabung(
    s: Sesi,
    klien: KlienLive,
    konteks: KonteksLive,
    mintaMse: boolean,
    tile = false,
  ): void {
    // Sesi yang tidur lama karena 403: penonton yang bergabung mencoba lagi (server kamera mungkin sudah pulih),
    // paling sering sekali per menit agar muat ulang cepat tidak membanjiri sumber.
    if (s.beruntun403 > 0 && s.bangun && this.sekarang() - s.bangun403Ms >= JEDA_BANGUN_403_MS) {
      s.bangun403Ms = this.sekarang();
      s.beruntun403 = 0;
      s.bangun();
    }
    // Penonton tile boleh `mse` hanya bila sesi bermode mse DAN slot penonton masih ada; selain itu dijawab mode
    // `jpeg` (klien jatuh ke tile JPEG). Penonton satu kamera (bukan tile) tidak dibatasi (perilaku lama).
    let bolehMse = mintaMse && s.mse;
    if (bolehMse && tile) {
      let n = 0;
      for (const q of s.penonton.values()) if (q.mse) n++;
      bolehMse = n < this.batasPenontonMse;
    }
    const p: Penonton = {
      klien,
      konteks,
      mintaMse,
      mse: bolehMse,
      videoSiap: false,
      jpegDiumumkan: false,
      fragmenDibuang: 0,
      tile,
    };
    s.penonton.set(klien, p);
    s.penontonMaks = Math.max(s.penontonMaks, s.penonton.size);
    this.dep.log?.('live: penonton bergabung', { kameraId: s.kameraId, penonton: s.penonton.size });
    this.kirimStatus(s);
    if (s.penanda !== undefined)
      this.kirimKe(klien, { t: 'penanda', kameraId: s.kameraId, penanda: s.penanda });
    if (p.mse) {
      this.kirimAwalVideo(s, p);
      this.selaraskanVideo(s);
    } else this.umumkanJpeg(s, p);
  }

  /**
   * Encode malas: nyalakan encode ulang selagi ada penonton `mse`; matikan setelah `TUNDA_MATI_VIDEO_MS` tanpa
   * penonton (menghindari bolak-balik saat halaman dimuat ulang) dan lupakan init/GOP lama (init baru dikirim
   * saat encode menyala lagi). Tanpa efek bila `enkodeMalas` mati.
   */
  private selaraskanVideo(s: Sesi): void {
    if (!this.enkodeMalas || !s.mse) return;
    const sm = s.sumberAktif as Partial<SumberMse> | null;
    if (!sm?.perluVideo) return;
    let ada = false;
    for (const p of s.penonton.values()) if (p.mse) ada = true;
    if (ada) {
      s.tanpaMseSejakMs = null;
      sm.perluVideo(true);
      return;
    }
    const now = this.sekarang();
    s.tanpaMseSejakMs ??= now;
    if (now - s.tanpaMseSejakMs < this.tundaMatiVideoMs) return;
    sm.perluVideo(false);
    if (sm.statistik?.().encodeUlang) {
      s.video = null;
      s.gop = [];
      s.gopByte = 0;
      s.gopSah = false;
    }
  }

  /** Penonton `mse` yang datang belakangan: pesan `video` + init + GOP tersimpan (bila ada). */
  private kirimAwalVideo(s: Sesi, p: Penonton): void {
    const v = s.video;
    if (!v) return; // aliran belum mulai: init datang lewat kirimVideo
    this.kirimKe(p.klien, this.pesanVideo(v.info));
    try {
      p.klien.kirimBiner?.(v.init);
    } catch {
      return;
    }
    if (!s.kunciDikenal) {
      p.videoSiap = true; // aliran tanpa info keyframe: lanjut dari fragmen berikutnya (perilaku lama)
      return;
    }
    p.videoSiap = false;
    if (!s.gopSah) return; // tunggu keyframe berikutnya
    for (const f of s.gop) {
      try {
        p.klien.kirimBiner?.(f);
      } catch {
        return;
      }
    }
    p.videoSiap = true;
  }

  /** Klien minta `mse` tetapi sesi memakai JPEG: beri tahu (sekali) agar klien memilih tampilan JPEG. */
  private umumkanJpeg(s: Sesi, p: Penonton): void {
    if (!p.mintaMse || p.jpegDiumumkan || !s.ukuran) return;
    p.jpegDiumumkan = true;
    this.kirimKe(p.klien, {
      t: 'video',
      mode: 'jpeg',
      mime: 'image/jpeg',
      lebar: s.ukuran.lebar,
      tinggi: s.ukuran.tinggi,
    });
  }

  private berhenti(s: Sesi, alasan: AlasanHenti): void {
    if (s.dihentikan) return;
    s.dihentikan = true;
    s.alasan = alasan;
    s.bangun?.();
    void s.sumberAktif?.tutup().catch(() => {});
  }

  private aman(s: Sesi | null, e: unknown): string {
    const teks = e instanceof Error ? e.message : String(e);
    return samarkan(teks, s?.rahasia ?? []).slice(0, 200);
  }

  /** ` (penyebab)` dari jenis galat terakhir; kosong bila belum diketahui atau tidak terklasifikasi. */
  private akhiranSebab(s: Sesi): string {
    return s.jenisGalat && s.jenisGalat !== 'lain' ? ` (${LABEL_JENIS_GALAT[s.jenisGalat]})` : '';
  }

  private statusDiam(): PesanServer {
    return {
      t: 'status',
      keadaan: 'diam',
      kameraId: null,
      sumber: null,
      fps: 0,
      peringatanFps: false,
      percobaanSambung: 0,
      penonton: 0,
    };
  }

  private kirimKe(k: KlienLive, p: PesanServer): void {
    try {
      k.kirim(p);
    } catch {
      /* klien sudah putus */
    }
  }

  private sibuk(p: Penonton): boolean {
    try {
      return p.klien.sibuk?.() ?? false;
    } catch {
      return false;
    }
  }

  /** Siarkan satu pesan JSON ke penonton terpilih; teks diserialisasi sekali untuk semua. */
  private siarkan(s: Sesi, p: PesanServer, pilih?: (pn: Penonton) => boolean): void {
    let teks: string | null = null;
    for (const pn of s.penonton.values()) {
      if (pilih && !pilih(pn)) continue;
      try {
        if (pn.klien.kirimTeks) {
          teks ??= JSON.stringify(p);
          pn.klien.kirimTeks(teks);
        } else pn.klien.kirim(p);
      } catch {
        /* klien sudah putus */
      }
    }
  }

  /** FPS efektif dari jendela waktu terakhir (frame selesai diproses). */
  private ukurFps(s: Sesi): { fps: number; peringatan: boolean } {
    const now = this.sekarang();
    while (s.cap.length && now - (s.cap[0] as number) > this.jendelaFpsMs) s.cap.shift();
    let fps = 0;
    if (s.cap.length >= 2) {
      const span = (s.cap[s.cap.length - 1] as number) - (s.cap[0] as number);
      if (span > 0) fps = ((s.cap.length - 1) * 1000) / span;
    }
    const lama = s.pertamaMs !== null ? now - s.pertamaMs : 0;
    const peringatan =
      s.keadaan === 'berjalan' && lama >= this.awalPeringatanMs && fps < AMBANG_PERINGATAN_FPS;
    return { fps: Math.round(fps * 10) / 10, peringatan };
  }

  /**
   * Live: jendela "menunggu" (mesin) dan lepas kotak terkunci memakai fps TERUKUR sesi, bukan `fpsMaks` (live nyata
   * ±5 fps padahal `fpsMaks` 8, sehingga jendela 1,5 dtk menjadi ±2,3 dtk). Dievaluasi tiap 15 frame setelah 3 dtk;
   * diterapkan bila selisih >= 20% dari yang dipakai.
   */
  private selaraskanFps(s: Sesi, mesin: MesinLalin | null, lapis: LapisAntrean | null): void {
    s.bingkaiFps++;
    if (s.bingkaiFps % 15 !== 0) return;
    if (s.pertamaMs === null || this.sekarang() - s.pertamaMs < 3000) return;
    const fps = Math.min(this.ukurFps(s).fps, this.fpsBatas());
    if (!(fps > 0)) return;
    if (s.fpsPakai !== null && Math.abs(fps - s.fpsPakai) / s.fpsPakai < 0.2) return;
    s.fpsPakai = fps;
    mesin?.aturFpsEfektif(fps);
    lapis?.aturFpsEfektif(fps);
  }

  private pesanStatus(s: Sesi): PesanServer {
    const { fps, peringatan } = this.ukurFps(s);
    return {
      t: 'status',
      keadaan: s.keadaan,
      kameraId: s.kameraId,
      sumber: s.sumber,
      fps,
      peringatanFps: peringatan,
      percobaanSambung: s.percobaan,
      penonton: s.penonton.size,
      ...(s.tanpaDeteksi ? { tanpaDeteksi: true } : {}),
      ...(s.kameraNama ? { kameraNama: samarkan(s.kameraNama, s.rahasia) } : {}),
      ...(s.pesan ? { pesan: s.pesan } : {}),
    };
  }

  /** Status ke semua penonton; `provider` (bila diketahui) HANYA ke penonton super-admin. */
  private kirimStatus(s: Sesi): void {
    const st = this.pesanStatus(s);
    if (!s.provider) {
      this.siarkan(s, st);
      return;
    }
    const superAdmin = (p: Penonton) => p.konteks.actor?.role === PERAN_SUPER_ADMIN;
    this.siarkan(s, { ...st, provider: s.provider } as PesanServer, superAdmin);
    this.siarkan(s, st, (p) => !superAdmin(p));
  }

  private setKeadaan(s: Sesi, k: KeadaanLive, pesan?: string): void {
    const beda = s.keadaan !== k || s.pesan !== pesan;
    s.keadaan = k;
    s.pesan = pesan;
    if (beda) this.kirimStatus(s);
  }

  /** Detak ~1 Hz: status berkala, laporan sambung ulang internal sumber, pengawas penonton. */
  private ketuk(s: Sesi): void {
    if (s.dihentikan) return;
    const info = s.sumberAktif?.info;
    // Sambung ulang INTERNAL sumber (HLS putus di tengah jalan atau tidak kunjung memberi frame).
    if (info && info.status === 'menyambung' && info.sambungUlang > s.dasarSambung) {
      s.keadaan = 'menyambung-ulang';
      s.percobaan = info.sambungUlang - s.dasarSambung;
      s.pesan = `Sumber terputus, menyambung ulang (percobaan ${s.percobaan}).`;
    }
    const now = this.sekarang();
    for (const [k, p] of s.penonton) {
      let hidup = false;
      try {
        hidup = p.klien.tersambung();
      } catch {
        hidup = false;
      }
      if (!hidup) {
        s.penonton.delete(k);
        // Penonton tile yang dilepas (mis. sewa simpang habis): beri tahu supaya klien tidak tetap "berjalan".
        if (p.tile) this.kirimKe(k, this.statusDiam());
        this.dep.log?.('live: penonton terputus', {
          kameraId: s.kameraId,
          penonton: s.penonton.size,
        });
      }
    }
    this.kirimStatus(s);
    this.selaraskanVideo(s);
    if (s.penonton.size > 0) s.terakhirAdaPenontonMs = now;
    else if (now - s.terakhirAdaPenontonMs >= this.batasTanpaKlienMs)
      this.berhenti(s, 'tanpa-klien');
  }

  private tidur(s: Sesi, ms: number): Promise<void> {
    if (s.dihentikan) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const t = setTimeout(() => {
        s.bangun = null;
        resolve();
      }, ms);
      s.bangun = () => {
        clearTimeout(t);
        s.bangun = null;
        resolve();
      };
    });
  }

  private async jalankan(s: Sesi): Promise<void> {
    let detektor: Detektor | null = null;
    try {
      while (!s.dihentikan) {
        // Pengode JPEG dibuat hanya bila ada penonton mode JPEG (mode `mse` tanpa penonton JPEG: tanpa encode).
        const jpeg: PengodeSesi = {
          pengode: null,
          buat: null,
          tile: null,
          buatTile: null,
          skalaTile: 1,
          ukuranTile: null,
          tileTerakhirMs: 0,
        };
        let sumber: SumberVideo | null = null;
        let tuntas = false;
        try {
          if (!detektor && !s.tanpaDeteksi) {
            const d = this.dep.fabrikDetektor();
            try {
              await d.muat();
            } catch (e) {
              this.dep.log?.('live: model gagal dimuat', { galat: this.aman(s, e) });
              await d.tutup().catch(() => {});
              throw new GalatLive('MODEL_GAGAL', 'Model deteksi tidak bisa dimuat di server.');
            }
            detektor = d;
            s.provider = d.provider;
          }
          const konfigAsli = this.dep.muatPenanda(s.kameraId);
          // Video saja: penanda hanya dipakai untuk area privasi (filter), tanpa mesin/latar/kotak.
          const konfig = s.tanpaDeteksi ? null : konfigAsli;
          // Penanda versi aktif ke semua penonton (sesi mulai dan setiap sumber tersambung ulang).
          s.penanda = konfig ? ringkasPenandaLive(konfig) : null;
          this.siarkan(s, { t: 'penanda', kameraId: s.kameraId, penanda: s.penanda });
          let privasi: AreaPrivasi | null;
          try {
            privasi = this.dep.muatPrivasi(s.kameraId);
          } catch {
            throw new GalatLive(
              'PRIVASI_TIDAK_VALID',
              'Konfigurasi area privasi kamera ini tidak valid; sesi live ditolak.',
            );
          }
          const filter = filterPrivasi(gabungPrivasi(privasi, konfigAsli));
          await this.dep.validasiAlamat?.(s.kameraId, s.sumber);
          const buatMse = s.mse ? this.dep.buatSumberMse : undefined;
          let dibuat: SumberDibuat | SumberMseDibuat;
          if (buatMse) {
            // Sumber dibuka pada batas `fpsMaks` (bukan anggaran dinamis): anggaran bisa naik selama sesi, dan
            // laju sebenarnya diatur pacing tiap frame (frame berlebih dibuang antrean 'terbaru').
            dibuat = buatMse.call(
              this.dep,
              s.kameraId,
              s.sumber,
              this.fpsMaks,
              filter,
              this.enkodeMalas || s.tanpaDeteksi
                ? {
                    ...(this.enkodeMalas ? { enkodeMalas: true } : {}),
                    ...(s.tanpaDeteksi ? { tanpaFrame: true } : {}),
                  }
                : undefined,
            );
            sumber = dibuat.sumber;
            s.sumberAktif = sumber;
            s.rahasia = dibuat.rahasia;
            if (s.dihentikan) break;
            (dibuat.sumber as SumberMse).pasangPenerima({
              video: (info, init) => this.kirimVideo(s, info, init),
              fragmen: (d) => this.kirimFragmen(s, d),
            });
            this.selaraskanVideo(s);
          } else {
            dibuat = this.dep.buatSumber(s.kameraId, s.sumber, this.fpsMaks);
            sumber = dibuat.sumber;
            s.sumberAktif = sumber;
            s.rahasia = dibuat.rahasia;
            if (s.dihentikan) break;
          }
          await sumber.buka();
          if (s.dihentikan) break;
          const { lebar, tinggi } = sumber.info;
          s.ukuran = { lebar, tinggi };
          for (const p of s.penonton.values()) if (!p.mse) this.umumkanJpeg(s, p);
          jpeg.buat = () => this.dep.fabrikPengode({ lebar, tinggi, filter });
          const ut = ukuranTile(lebar, tinggi);
          jpeg.ukuranTile = ut;
          jpeg.skalaTile = ut.lebar / lebar;
          jpeg.buatTile = () =>
            this.dep.fabrikPengode({
              lebar,
              tinggi,
              filter: filterTile(filter, lebar, tinggi),
              kualitas: KUALITAS_TILE,
            });
          const latar = konfig
            ? await this.dep.muatLatar(s.kameraId, s.sumber, lebar, tinggi)
            : null;
          s.infoLatar = konfig
            ? (this.dep.infoLatar?.(s.kameraId, s.sumber, lebar, tinggi) ?? undefined)
            : undefined;
          // Live (cctv): pakai fps terukur sesi bila sudah ada (bukan `fpsMaks`); selain itu bawaan sumber.
          const fpsMesin =
            s.sumber === 'cctv' && s.fpsPakai ? s.fpsPakai : dibuat.fpsEfektif(sumber.info);
          const mesin = konfig ? buatMesin(konfig, lebar, tinggi, fpsMesin, latar) : null;
          const lapis = konfig
            ? buatLapis(konfig, lebar, tinggi, fpsMesin, this.dedup, this.opsiIo)
            : null;
          const statusKotak = konfig ? buatStatusKotak(konfig, lebar, tinggi) : null;
          const pelacak = new ByteTrack(KONFIG_BYTETRACK_PADAT);
          const penyambung = this.dedup ? new PenyambungTrack() : null;
          // Mesin baru: hitungan mesin sebelumnya menjadi dasar (masuk/keluar kumulatif sejak sesi dimulai).
          s.dasarHitung = tambahKumulatif(s.dasarHitung, s.hitungMesin);
          s.hitungMesin = { masuk: {}, keluar: {} };
          s.dasarSambung = sumber.info.sambungUlang;
          // `detektor` null hanya pada sesi video saja: tunggu sumber berakhir (tanpa frame, tanpa pengukuran FPS).
          if (detektor)
            await this.prosesFrame(
              s,
              sumber,
              detektor,
              jpeg,
              mesin,
              pelacak,
              konfig !== null,
              penyambung,
              lapis,
              statusKotak,
            );
          else for await (const _ of sumber.bingkai()) if (s.dihentikan) break;
          // Berkas selesai dibaca (klip uji) = ulang dari awal; selain itu dianggap terputus.
          tuntas = s.sumber === 'rekaman' && sumber.info.status === 'selesai';
        } catch (e) {
          if (e instanceof GalatLive) {
            s.fatal = e;
            return;
          }
          const galat = this.aman(s, e);
          const galatTerakhir = samarkan(sumber?.info.galatTerakhir ?? '', s.rahasia).slice(0, 200);
          const { jenis, kodeHttp } = klasifikasiGalat(`${galat} ${galatTerakhir}`);
          s.jenisGalat = jenis;
          s.beruntun403 = jenis === 'http-403' ? s.beruntun403 + 1 : 0;
          this.dep.log?.('live: sumber gagal', {
            kameraId: s.kameraId,
            galat,
            jenis,
            ...(kodeHttp !== null ? { kodeHttp } : {}),
            ...(galatTerakhir ? { galatTerakhir } : {}),
          });
          // detektor yang mati diganti pada putaran berikutnya
          if (detektor && /detektor|worker|deteksi/i.test(e instanceof Error ? e.message : '')) {
            await detektor.tutup().catch(() => {});
            detektor = null;
          }
        } finally {
          jpeg.pengode?.tutup();
          jpeg.tile?.tutup();
          lepasUkurKamera(s.kameraId);
          s.sumberAktif = null;
          await sumber?.tutup().catch(() => {});
        }
        if (s.dihentikan) break;
        if (tuntas) {
          s.percobaan = 0;
          continue;
        }
        s.percobaan++;
        const jeda = jedaSambungSebab(s.percobaan, this.sambung, s.beruntun403);
        const kapan =
          s.beruntun403 > 0
            ? `mencoba lagi dalam ${Math.round(jeda / 60_000)} menit`
            : 'mencoba lagi';
        this.setKeadaan(
          s,
          'menyambung-ulang',
          `Sumber belum bisa dihubungi${this.akhiranSebab(s)}, ${kapan} (percobaan ${s.percobaan}).`,
        );
        await this.tidur(s, jeda);
      }
    } finally {
      await detektor?.tutup().catch(() => {});
    }
  }

  /**
   * Encode tile; galat TIDAK menggagalkan sesi kamera (deteksi tetap jalan): dicatat aman, pengode tile ditutup,
   * dan `buatTile` dikosongkan supaya tidak dicoba tiap frame. Pengode dibuat lagi saat sumber tersambung ulang.
   */
  private async kodeTile(
    s: Sesi,
    jpeg: PengodeSesi,
    pengode: PengodeJpeg,
    rgb: Uint8Array,
  ): Promise<Uint8Array | null> {
    try {
      return await pengode.kode(rgb);
    } catch (e) {
      this.dep.log?.('live: pengode tile gagal, tile dimatikan', {
        kameraId: s.kameraId,
        galat: this.aman(s, e),
      });
      try {
        pengode.tutup();
      } catch {
        /* abaikan */
      }
      if (jpeg.tile === pengode) jpeg.tile = null;
      jpeg.buatTile = null;
      return null;
    }
  }

  private async prosesFrame(
    s: Sesi,
    sumber: SumberVideo,
    detektor: Detektor,
    jpeg: PengodeSesi,
    mesin: MesinLalin | null,
    pelacak: ByteTrack,
    adaPenanda: boolean,
    penyambung: PenyambungTrack | null = null,
    lapis: LapisAntrean | null = null,
    statusKotak: PelacakStatusKotak | null = null,
  ): Promise<void> {
    let mulaiTerakhir = 0;
    // Pengukuran (DETEKSI_UKUR=1): null bila mati, sehingga semua cabang ukur di bawah tidak berbiaya.
    const u = ukurKamera(s.kameraId);
    let dibuangSumberLalu = sumber.info.dibuang;
    let seqSumberLalu = -1;
    let mulaiPutaranLalu = 0;
    // Tahap 0b: selang kedatangan frame diukur di sisi penerima antrean (sebelum 'terbaru' membuang).
    if (u) sumber.pasangPantauMasuk?.((ms) => u.catatFrameMasuk(ms));
    const it = sumber.bingkai()[Symbol.asyncIterator]();
    while (!s.dihentikan) {
      if (u) {
        const t = performance.now();
        if (mulaiPutaranLalu > 0) u.catatDurasi('putaran', t - mulaiPutaranLalu);
        mulaiPutaranLalu = t;
      }
      // Anggaran FPS bisa berubah selama sesi (jumlah kamera simpang, kolam pindah ke CPU): dibaca tiap frame.
      const jarak = 1000 / this.fpsBatas();
      // pacing: tunggu dulu baru ambil, supaya yang diambil adalah frame TERBARU (yang lama sudah dibuang antrean)
      const tunggu = mulaiTerakhir + jarak - this.sekarang();
      if (tunggu > 1) {
        const tTidur = u ? performance.now() : 0;
        await this.tidur(s, tunggu);
        if (u) u.catatDurasi('tidur', performance.now() - tTidur);
      } else if (u) u.catatDurasi('tidur', 0);
      if (s.dihentikan) return;
      const tNext = u ? performance.now() : 0;
      const r = await it.next();
      if (u) u.catatDurasi('tungguFrame', performance.now() - tNext);
      if (r.done || s.dihentikan) return;
      mulaiTerakhir = this.sekarang();
      const f = r.value;
      if (u) {
        u.catatDurasi('umurFrame', Math.max(0, this.sekarang() - f.diterimaMs));
        // Frame sumber diterima = selisih nomor urut adapter (termasuk yang dibuang antrean 'terbaru').
        const dibuangSkrg = sumber.info.dibuang;
        u.tambah('dibuangSumber', dibuangSkrg - dibuangSumberLalu);
        dibuangSumberLalu = dibuangSkrg;
        u.tambah('sumber', seqSumberLalu < 0 ? 1 : Math.max(1, f.seq - seqSumberLalu));
        seqSumberLalu = f.seq;
        u.setel('res', `${f.lebar}x${f.tinggi}`);
        u.setel('anggaran', String(Math.round(this.fpsBatas() * 100) / 100));
      }
      for (const e of this.pendengar) {
        if (e.kameraId !== s.kameraId || s.sumber !== 'cctv') continue;
        try {
          e.p.frame(f);
        } catch {
          /* pendengar tidak boleh menghentikan sesi */
        }
      }
      let butuhJpeg = false;
      let butuhTile = false;
      let adaTile = false;
      const waktuTile = this.sekarang() - jpeg.tileTerakhirMs >= JARAK_TILE_MS;
      for (const p of s.penonton.values()) {
        if (p.tile && !p.mse) adaTile = true;
        if (this.sibuk(p)) continue;
        if (p.mse) continue;
        if (p.tile) butuhTile ||= waktuTile;
        else if (!p.mse) butuhJpeg = true;
      }
      // Penonton tile terakhir pergi: tutup ffmpeg tile (dibuat lagi saat ada penonton tile baru).
      if (!adaTile && jpeg.tile) {
        jpeg.tile.tutup();
        jpeg.tile = null;
      }
      if (butuhJpeg && !jpeg.pengode && jpeg.buat) jpeg.pengode = jpeg.buat();
      if (butuhTile && !jpeg.tile && jpeg.buatTile) jpeg.tile = jpeg.buatTile();
      const pengode = butuhJpeg ? jpeg.pengode : null;
      const pengodeTile = butuhTile ? jpeg.tile : null;
      if (pengodeTile) jpeg.tileTerakhirMs = this.sekarang();
      let det: Awaited<ReturnType<Detektor['deteksi']>>;
      let gambar: Uint8Array | null;
      let gambarTile: Uint8Array | null;
      const tSemua = u ? performance.now() : 0;
      const wDet = { ms: 0 };
      try {
        [det, gambar, gambarTile] = await Promise.all([
          u
            ? ukurKe(wDet, () => detektor.deteksi(f.data, f.lebar, f.tinggi))
            : detektor.deteksi(f.data, f.lebar, f.tinggi),
          pengode
            ? u
              ? ukurWaktu(u, 'jpeg', () => pengode.kode(f.data))
              : pengode.kode(f.data)
            : Promise.resolve(null),
          pengodeTile
            ? u
              ? ukurWaktu(u, 'tile', () => this.kodeTile(s, jpeg, pengodeTile, f.data))
              : this.kodeTile(s, jpeg, pengodeTile, f.data)
            : Promise.resolve(null),
        ]);
      } catch (e) {
        // Detektor bersama membuang frame lama yang tergantikan frame lebih baru: lewati frame ini saja.
        if ((e as { dibuang?: unknown } | null)?.dibuang === true) continue;
        throw e;
      }
      if (s.dihentikan) return;
      if (detektor.provider && s.provider !== detektor.provider) {
        s.provider = detektor.provider; // kolam bersama pindah dml -> cpu
        this.kirimStatus(s);
      }
      let mulaiLacak = 0;
      if (u) {
        u.tambah('deteksi');
        // infer = praolah + session.run (diukur di Worker); pasca = NMS di Worker.
        u.catatDurasi('infer', (det.praMs ?? 0) + det.inferMs);
        if (det.pascaMs !== undefined) u.catatDurasi('pasca', det.pascaMs);
        u.catatDurasi('semuaDeteksi', performance.now() - tSemua);
        if (det.kirimMs !== undefined) u.catatDurasi('kirim', det.kirimMs);
        // rtt Worker = waktu janji detektor - (antre kolam + salin/kirim + praolah + session.run + NMS).
        u.catatDurasi(
          'rttWorker',
          Math.max(
            0,
            wDet.ms -
              ((det.antreMs ?? 0) +
                (det.kirimMs ?? 0) +
                (det.praMs ?? 0) +
                det.inferMs +
                (det.pascaMs ?? 0)),
          ),
        );
        mulaiLacak = performance.now();
      }
      const dets: Deteksi[] = [];
      for (let i = 0; i + 5 < det.dets.length; i += 6) {
        const kelas = KELAS_NAMA[det.dets[i + 5] as number];
        if (!kelas) continue;
        dets.push({
          kotak: [
            det.dets[i] as number,
            det.dets[i + 1] as number,
            det.dets[i + 2] as number,
            det.dets[i + 3] as number,
          ],
          skor: det.dets[i + 4] as number,
          kelas,
        });
      }
      const lacakPelacak = pelacak.perbarui(this.dedup ? dedupDeteksi(dets).simpan : dets, f.seq);
      const lacak = penyambung ? penyambung.perbarui(lacakPelacak, f.seq) : lacakPelacak;
      const pisah = lapis ? lapis.sebelumMesin(lacak) : { tampil: lacak, tersembunyi: [] };
      const lintasan: { peristiwa: PeristiwaAntrean[] } = { peristiwa: [] };
      const hitungan = hitungDari(
        pisah.tampil,
        mesin,
        adaPenanda,
        f,
        s,
        lapis,
        this.sekarang(),
        lintasan,
      );
      const warna = statusKotak?.perbarui(
        this.sekarang(),
        [...pisah.tampil, ...pisah.tersembunyi],
        lintasan.peristiwa,
      );
      if (warna && warna.keluarBaru > 0) hitungan.keluarBaru = warna.keluarBaru;
      const keKotak = (t: (typeof lacak)[number], sembunyi: boolean): KotakLive => ({
        x1: round1(t.kotak[0]),
        y1: round1(t.kotak[1]),
        x2: round1(t.kotak[2]),
        y2: round1(t.kotak[3]),
        skor: Math.round(t.skor * 100) / 100,
        kelas: t.kelas,
        id: t.id,
        ...(sembunyi ? { tersembunyi: true } : {}),
        ...(warna?.status.get(t.id) ?? {}),
      });
      const kotak: KotakLive[] = [
        ...pisah.tampil.map((t) => keKotak(t, false)),
        ...pisah.tersembunyi.map((t) => keKotak(t, true)),
      ];
      if (lapis) hitungan.kotakTersembunyi = pisah.tersembunyi.length;
      if (s.infoLatar) hitungan.latar = s.infoLatar;
      if (u) u.catatDurasi('lacak', performance.now() - mulaiLacak);
      if (s.pertamaMs === null) s.pertamaMs = this.sekarang();
      s.cap.push(this.sekarang());
      if (s.sumber === 'cctv' && (mesin || lapis)) this.selaraskanFps(s, mesin, lapis);
      try {
        this.dep.sampel?.catat({
          kameraId: s.kameraId,
          sumber: s.sumber,
          waktuMs: this.sekarang(),
          hitungan,
          fps: this.ukurFps(s).fps,
        });
      } catch {
        /* perekaman angka tidak boleh menghentikan sesi */
      }
      if (s.keadaan !== 'berjalan') {
        s.percobaan = 0;
        s.beruntun403 = 0;
        s.dasarSambung = sumber.info.sambungUlang;
        this.setKeadaan(s, 'berjalan');
      }
      // Backpressure per penonton: yang antreannya menumpuk dilewati, yang lain tetap menerima.
      const siap = (p: Penonton) => !this.sibuk(p);
      const mulaiSiar = u ? performance.now() : 0;
      if (gambar) {
        this.siarkan(
          s,
          {
            t: 'frame',
            seq: s.seq,
            pts: Math.round(f.pts * 1000) / 1000,
            lebar: f.lebar,
            tinggi: f.tinggi,
            jpegBase64: Buffer.from(gambar).toString('base64'),
            kotak,
            hitungan,
            fps: this.ukurFps(s).fps,
            // Live: sejak frame diterima dari sumber. Rekaman (berkas, frame menunggu di antrean 'berurutan'):
            // sejak frame diambil pengelola, supaya antrean pembaca tidak dihitung sebagai latensi.
            latensiMs: Math.max(
              0,
              this.sekarang() - (s.sumber === 'rekaman' ? mulaiTerakhir : f.diterimaMs),
            ),
          },
          (p) => !p.mse && !p.tile && siap(p),
        );
      }
      if (gambarTile && jpeg.ukuranTile) {
        // Tile: koordinat kotak diskalakan ke ukuran gambar tile (kontrak: piksel JPEG yang dikirim).
        const k = jpeg.skalaTile;
        this.siarkan(
          s,
          {
            t: 'frame',
            seq: s.seq,
            pts: Math.round(f.pts * 1000) / 1000,
            lebar: jpeg.ukuranTile.lebar,
            tinggi: jpeg.ukuranTile.tinggi,
            jpegBase64: Buffer.from(gambarTile).toString('base64'),
            kotak:
              k === 1
                ? kotak
                : kotak.map((b) => ({
                    ...b,
                    x1: round1(b.x1 * k),
                    y1: round1(b.y1 * k),
                    x2: round1(b.x2 * k),
                    y2: round1(b.y2 * k),
                  })),
            hitungan,
            fps: this.ukurFps(s).fps,
            latensiMs: Math.max(0, this.sekarang() - f.diterimaMs),
          },
          (p) => p.tile && !p.mse && siap(p),
        );
      }
      if (s.mse) {
        // Mode `mse`: hasil deteksi saja (tanpa gambar); `pts` = waktu pada garis waktu video yang dikirim.
        this.siarkan(
          s,
          {
            t: 'deteksi',
            seq: s.seq,
            pts: Number.isFinite(f.pts) ? Math.round(f.pts * 1000) / 1000 : -1,
            kotak,
            hitungan,
            fps: this.ukurFps(s).fps,
            latensiMs: Math.max(0, this.sekarang() - f.diterimaMs),
          },
          (p) => p.mse && siap(p),
        );
        const st = (sumber as Partial<SumberMse>).statistik?.();
        // Pengukuran (DETEKSI_UKUR=1): statistik video ikut baris `[ukur]` kamera (label terakhir saat ringkasan).
        if (u && st && s.seq % 20 === 0) {
          u.setel('mseFps', String(st.fpsSumber));
          u.setel('mseKbps', String(st.kbpsKlien));
          u.setel('mseEnkode', st.encodeAktif ? 'ya' : st.encodeUlang ? 'mati' : 'salin');
        }
        if (st && s.seq > 0 && s.seq % 100 === 0)
          this.dep.log?.('live: ukuran aliran video', {
            kameraId: s.kameraId,
            fpsSumber: st.fpsSumber,
            kbpsKlien: st.kbpsKlien,
            kodek: st.kodek,
            encodeUlang: st.encodeUlang,
            fragmenDibuang: s.fragmenDibuang,
            penonton: s.penonton.size,
            gopByte: s.gopByte,
          });
      }
      if (u) u.catatDurasi('siar', performance.now() - mulaiSiar);
      s.seq++;
    }
  }

  private pesanVideo(info: InfoVideo): PesanServer {
    return { t: 'video', mode: 'mse', mime: info.mime, lebar: info.lebar, tinggi: info.tinggi };
  }

  /** Aliran video (re)mulai: simpan init, pesan `video` lalu init segment (biner) ke semua penonton `mse`. */
  private kirimVideo(s: Sesi, info: InfoVideo, init: Uint8Array): void {
    if (s.dihentikan) return;
    s.video = { info, init };
    s.gop = [];
    s.gopByte = 0;
    s.gopSah = false;
    this.siarkan(s, this.pesanVideo(info), (p) => p.mse);
    this.dep.log?.('live: video langsung dimulai', {
      kameraId: s.kameraId,
      kodek: info.kodek,
      encodeUlang: info.encodeUlang,
    });
    for (const p of s.penonton.values()) {
      if (!p.mse) continue;
      try {
        p.klien.kirimBiner?.(init);
        p.videoSiap = true; // aliran baru dimulai dari keyframe
      } catch {
        /* klien sudah putus */
      }
    }
    // Video saja: tidak ada frame deteksi yang menandai "berjalan"; init video yang diterima menandainya.
    if (s.tanpaDeteksi && s.keadaan !== 'berjalan') {
      s.percobaan = 0;
      s.beruntun403 = 0;
      this.setKeadaan(s, 'berjalan');
    }
  }

  /**
   * Potongan fMP4: disimpan ke GOP (untuk penonton terlambat) lalu dikirim ke tiap penonton `mse`. Penonton yang
   * antreannya menumpuk dilewati dan menunggu keyframe berikutnya; penonton lain tidak terpengaruh.
   */
  private kirimFragmen(s: Sesi, data: Uint8Array): void {
    if (s.dihentikan) return;
    const kunci = fragmenKunci(data);
    s.kunciDikenal = kunci !== null;
    if (kunci === true) {
      s.gop = [data];
      s.gopByte = data.length;
      s.gopSah = true;
    } else if (kunci === false && s.gopSah) {
      s.gop.push(data);
      s.gopByte += data.length;
      if (s.gopByte > BATAS_GOP_BYTE) {
        s.gop = [];
        s.gopByte = 0;
        s.gopSah = false;
      }
    } else if (kunci === null) {
      s.gop = [];
      s.gopByte = 0;
      s.gopSah = false;
    }
    for (const p of s.penonton.values()) {
      if (!p.mse) continue;
      if (!p.videoSiap) {
        if (kunci === false) continue;
        p.videoSiap = true;
      }
      try {
        if (this.sibuk(p)) {
          p.fragmenDibuang++;
          s.fragmenDibuang++;
          if (kunci !== null) p.videoSiap = false;
          continue;
        }
        p.klien.kirimBiner?.(data);
      } catch {
        /* klien sudah putus */
      }
    }
  }

  private bersihkan(s: Sesi): void {
    if (s.timer) clearInterval(s.timer);
    s.timer = null;
    s.video = null;
    s.gop = [];
    if (s.sumber === 'cctv' && kameraDipegang(this.pemilikKunci) === s.kameraId)
      lepasKunci(this.pemilikKunci);
    for (const e of [...this.pendengar]) {
      if (e.kameraId !== s.kameraId) continue;
      this.pendengar.delete(e);
      try {
        e.p.selesai();
      } catch {
        /* abaikan */
      }
    }
    try {
      this.dep.sampel?.selesai(s.kameraId);
    } catch {
      /* abaikan */
    }
    const alasan = s.fatal ? 'galat' : s.alasan;
    if (s.fatal) {
      this.siarkan(s, { t: 'galat', kode: s.fatal.kode, pesan: s.fatal.message });
      s.keadaan = 'galat';
      s.pesan = s.fatal.message;
      this.kirimStatus(s);
    } else {
      s.keadaan = 'diam';
      s.pesan = undefined;
      this.siarkan(s, this.statusDiam());
    }
    this.dep.audit?.({
      aksi: 'henti',
      kameraId: s.kameraId,
      sumber: s.sumber,
      konteks: s.konteks,
      alasan,
      durasiMs: this.sekarang() - s.mulaiMs,
      frame: s.seq,
      penontonMaks: s.penontonMaks,
    });
    this.dep.log?.('live: sesi berhenti', { kameraId: s.kameraId, sumber: s.sumber, alasan });
    if (this.sesi === s) this.sesi = null;
  }
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Area privasi file + lingkaran wajah dari penanda (ternormalisasi, jari-jari terhadap lebar). */
export function gabungPrivasi(
  file: AreaPrivasi | null,
  konfig: KonfigKamera | null,
): AreaPrivasi | null {
  const hasil: AreaPrivasi = {
    lingkaran: [...(file?.lingkaran ?? [])],
    kotak: [...(file?.kotak ?? [])],
  };
  const dalam = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1;
  for (const c of konfig?.privasi.lingkaranWajah ?? []) {
    const [x, y] = c.pusat;
    if (dalam(x) && dalam(y) && dalam(c.jari2) && c.jari2 > 0)
      hasil.lingkaran.push({ x, y, r: c.jari2 });
  }
  return hasil.lingkaran.length || hasil.kotak.length ? hasil : null;
}

export function buatMesin(
  konfig: KonfigKamera,
  lebar: number,
  tinggi: number,
  fpsEfektif: number,
  latar: Citra | null,
): MesinLalin {
  const p = konfig.parameter;
  const ok = latar && latar.lebar === lebar && latar.tinggi === tinggi;
  return new MesinLalin(keKonfigPython(konfig, { lebar, tinggi }), {
    lebar,
    tinggi,
    fpsEfektif,
    garisMasuk: garisMasukPiksel(konfig, { lebar, tinggi }),
    anchor: p.anchor,
    stillSec: p.menunggu.stillSec,
    stillFrac: p.menunggu.stillFrac,
    ...(ok ? { latar } : {}),
    opsiAntrean: {
      diffThresh: p.antrean.diffThresh,
      stripThresh: p.antrean.stripThresh,
      nStrips: p.antrean.nStrips,
      gapStrips: p.antrean.gapStrips,
    },
  });
}

/**
 * Penghitung ujung antrean (meter) per zona dari kalibrasi kamera (T2c), atau objek kosong bila kamera tanpa
 * kalibrasi sah (perilaku T2/T2b tetap). Kalibrasi sah tetapi kaki tanpa geometri yang bisa diukur: tanpa penghitung
 * (antreanMeter null), skala per kaki tetap diabaikan supaya satu aturan berlaku untuk seluruh kamera.
 */
function ujungMeterKalDari(
  konfig: KonfigKamera,
  lebar: number,
  tinggi: number,
): Pick<OpsiLapis, 'ujungMeterKal'> {
  const h = homografiKalibrasi(konfig.kalibrasi, { lebar, tinggi });
  if (!h) return {};
  // Rasio aspek stream beda > 2% dari frame acuan kalibrasi: titik tidak lagi pada benda yang sama. Kalibrasi basi:
  // antreanMeter null untuk semua kaki (skala kaki tetap tidak dipakai, aturan sama dengan kalibrasi aktif).
  if (kalibrasiAspekBasi(konfig.kalibrasi, { lebar, tinggi })) return { ujungMeterKal: {} };
  const peta: Record<string, (pita: number, nPita: number) => number | null> = {};
  for (const k of konfig.kaki) {
    const f = penghitungUjungKal(
      h,
      {
        zona: k.zonaAntrean.titik,
        garis: { a: k.garisBerhenti.a, b: k.garisBerhenti.b, dari: k.garisBerhenti.dari },
      },
      { lebar, tinggi },
    );
    if (f) peta[k.zonaAntrean.nama] = f;
  }
  return { ujungMeterKal: peta };
}

export function buatLapis(
  konfig: KonfigKamera,
  lebar: number,
  tinggi: number,
  fpsEfektif: number,
  aktif: boolean,
  o: NonNullable<OpsiPengelola['antreanIo']>,
): LapisAntrean {
  const opsiKal = ujungMeterKalDari(konfig, lebar, tinggi);
  const lapis = new LapisAntrean(
    keKonfigPython(konfig, { lebar, tinggi }),
    garisMasukPiksel(konfig, { lebar, tinggi }),
    {
      lebar,
      tinggi,
      fpsEfektif,
      anchor: konfig.parameter.anchor,
      aktif,
      skalaMeter: Object.fromEntries(
        konfig.kaki.flatMap((k) => (k.skalaMeter ? [[k.zonaAntrean.nama, k.skalaMeter]] : [])),
      ),
      ...opsiKal,
      ...(o.io ? { io: o.io } : {}),
      ...(o.kunci ? { kunci: o.kunci } : {}),
    },
  );
  metaTingkat.set(lapis, metaTingkatDari(konfig, opsiKal, lebar, tinggi));
  return lapis;
}

/** Keadaan skala, ambang, dan status tingkat macet (T3) per NAMA zona antrean untuk satu lapis. */
interface MetaTingkat {
  skala: Record<string, MasukanTingkat['skala']>;
  ambang: Record<string, AmbangTingkat>;
  status: Map<string, StatusTingkat>;
}
const metaTingkat = new WeakMap<LapisAntrean, MetaTingkat>();

function metaTingkatDari(
  konfig: KonfigKamera,
  opsiKal: Pick<OpsiLapis, 'ujungMeterKal'>,
  lebar: number,
  tinggi: number,
): MetaTingkat {
  const ukuran = { lebar, tinggi };
  const kalibrasiAktif = !!homografiKalibrasi(konfig.kalibrasi, ukuran);
  const basi = kalibrasiAktif && kalibrasiAspekBasi(konfig.kalibrasi, ukuran);
  const meta: MetaTingkat = { skala: {}, ambang: {}, status: new Map() };
  for (const k of konfig.kaki) {
    const nama = k.zonaAntrean.nama;
    meta.ambang[nama] = ambangEfektif(k);
    if (kalibrasiAktif)
      meta.skala[nama] = basi ? 'kalibrasi-basi' : opsiKal.ujungMeterKal?.[nama] ? 'ada' : 'kosong';
    else meta.skala[nama] = k.skalaMeter && skalaSah(k.skalaMeter) ? 'ada' : 'kosong';
  }
  return meta;
}

/** Pelacak status warna kotak (tampilan saja): zona antrean dalam piksel + ada tidaknya garis masuk antrean. */
function buatStatusKotak(konfig: KonfigKamera, lebar: number, tinggi: number): PelacakStatusKotak {
  const zona = keKonfigPython(konfig, { lebar, tinggi })
    .zones.filter((z) => z.garis_henti !== undefined)
    .map((z) => z.points.map((p) => [Math.trunc(p[0]), Math.trunc(p[1])] as const));
  return new PelacakStatusKotak(zona, {
    adaGarisMasuk: garisMasukPiksel(konfig, { lebar, tinggi }).length > 0,
    anchor: konfig.parameter.anchor,
  });
}

/** Jumlahkan dua hitungan kumulatif per kelas (objek baru). */
export function tambahKumulatif(a: Kumulatif, b: Kumulatif): Kumulatif {
  const satu = (x: Record<string, number>, y: Record<string, number>) => {
    const h: Record<string, number> = { ...x };
    for (const [k, v] of Object.entries(y)) h[k] = (h[k] ?? 0) + v;
    return h;
  };
  return { masuk: satu(a.masuk, b.masuk), keluar: satu(a.keluar, b.keluar) };
}

const jumlah = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

/**
 * Masuk/keluar mesin per kelas: hitungan antrean (garis masuk + garis berhenti) bila ada garis masuk; selain itu
 * cara lama (jumlah lintas semua garis per arah Python).
 */
export function kumulatifMesin(mesin: MesinLalin): Kumulatif & { adaGarisMasuk: boolean } {
  const ant = mesin.ringkasanAntrean();
  if (ant.adaGarisMasuk)
    return { adaGarisMasuk: true, masuk: ant.masuk.perKelas, keluar: ant.keluar.perKelas };
  let k: Kumulatif = { masuk: {}, keluar: {} };
  for (const g of Object.values(mesin.ringkasan()))
    k = tambahKumulatif(k, { masuk: g.masuk.perKelas, keluar: g.keluar.perKelas });
  return { adaGarisMasuk: false, ...k };
}

/** Meter dibulatkan 1 desimal (angka skala diisi manusia; presisi lebih tidak bermakna). */
function nilaiMeter(m: number | null): number | null {
  return m === null ? null : round1(m);
}

export function hitungDari(
  lacak: ReadonlyArray<{ id: number; kotak: readonly number[]; kelas: string }>,
  mesin: MesinLalin | null,
  adaPenanda: boolean,
  f: { data: Uint8Array; lebar: number; tinggi: number },
  s: Pick<Sesi, 'dasarHitung' | 'hitungMesin'>,
  lapis: LapisAntrean | null = null,
  waktuMs = 0,
  keluaran?: { peristiwa: PeristiwaAntrean[] },
): HitunganLive {
  const perKelas: Record<string, number> = {};
  if (!mesin) {
    // Tanpa penanda: hanya jumlah kotak total (bukan "di zona").
    for (const t of lacak) perKelas[t.kelas] = (perKelas[t.kelas] ?? 0) + 1;
    return {
      perKelasDiZona: perKelas,
      totalDiZona: lacak.length,
      masuk: 0,
      keluar: 0,
      menunggu: 0,
      antreanPersen: null,
      adaPenanda: false,
    };
  }
  const masukan: DeteksiLacak[] = lacak.map((t) => ({
    id: t.id,
    kotak: [t.kotak[0] as number, t.kotak[1] as number, t.kotak[2] as number, t.kotak[3] as number],
    kelas: t.kelas,
  }));
  const h = mesin.perbarui(masukan, citraDariBytes(f.data, f.lebar, f.tinggi));
  if (keluaran) keluaran.peristiwa = h.peristiwaAntrean;
  const zonaAntrean = new Set(mesin.zonaAntrean);
  let total = 0;
  let menunggu = 0;
  let antrean: number | null = null;
  const lain = { total: 0, perKelas: {} as Record<string, number> };
  for (const [nama, z] of Object.entries(h.zona)) {
    // Hanya zona antrean yang dijumlah; zona lain (tumpang tindih) hanya pembanding.
    if (!zonaAntrean.has(nama)) {
      lain.total += z.n;
      for (const [k, v] of Object.entries(z.perKelas))
        lain.perKelas[k] = (lain.perKelas[k] ?? 0) + v;
      continue;
    }
    total += z.n;
    menunggu += z.menunggu;
    for (const [k, v] of Object.entries(z.perKelas)) perKelas[k] = (perKelas[k] ?? 0) + v;
    if (z.antrean)
      antrean = antrean === null ? z.antrean.persen : Math.max(antrean, z.antrean.persen);
  }
  let kaki: KakiLive[] | undefined;
  let antreanKotak: number | null = null;
  let antreanIo: HitunganLive['antreanIo'];
  if (lapis) {
    const persen: Record<string, number | null> = {};
    for (const nama of zonaAntrean) persen[nama] = h.zona[nama]?.antrean?.persen ?? null;
    const io = lapis.sesudahMesin(waktuMs, masukan, h.peristiwaAntrean, persen);
    kaki = [];
    antreanIo = null;
    const kotakUkur = lapis.antreanKotak(masukan);
    for (const nama of mesin.zonaAntrean) {
      const z = h.zona[nama];
      const r = io[nama] ?? null;
      const ak = kotakUkur[nama];
      if (ak) antreanKotak = antreanKotak === null ? ak.persen : Math.max(antreanKotak, ak.persen);
      const meter = lapis.antreanMeter(nama, ak);
      const tm = metaTingkat.get(lapis);
      let tingkatMacet: KakiLive['tingkatMacet'];
      if (tm && waktuMs > 0) {
        const langkah = langkahTingkat(
          tm.status.get(nama) ?? statusAwalTingkat(),
          {
            waktuMs,
            sehat: true,
            terukur: ak !== undefined,
            skala: tm.skala[nama] ?? 'kosong',
            meter,
            pita: ak?.pita ?? 0,
            nPita: ak?.terisi.length ?? 0,
            menunggu: z?.menunggu ?? 0,
            totalDiZona: z?.n ?? 0,
          },
          tm.ambang[nama],
        );
        tm.status.set(nama, langkah.status);
        tingkatMacet = langkah.hasil;
      }
      kaki.push({
        nama,
        antreanIo: r
          ? {
              total: r.total,
              perKelas: r.perKelas,
              awal: r.awal,
              koreksiTerakhir: r.koreksiTerakhir,
              jumlahKoreksi: r.jumlahKoreksi,
              selisihBesar: r.selisihBesar,
              masuk: r.masuk,
              keluar: r.keluar,
              masukPerKelas: r.masukPerKelas,
              keluarPerKelas: r.keluarPerKelas,
              masukSisi: r.masukSisi,
              penyesuaian: r.penyesuaian,
              masukMacet: r.masukMacet,
              awalMs: r.awalMs,
            }
          : null,
        terlihat: { total: z?.n ?? 0, perKelas: { ...(z?.perKelas ?? {}) } },
        antreanPersen: z?.antrean ? round1(z.antrean.persen) : null,
        ...(ak ? { antreanKotakPersen: round1(ak.persen) } : {}),
        antreanMeter: nilaiMeter(meter),
        ...(tingkatMacet ? { tingkatMacet } : {}),
      });
      if (r) {
        antreanIo ??= { total: 0, perKelas: {} };
        antreanIo.total += r.total;
        for (const [k, v] of Object.entries(r.perKelas))
          antreanIo.perKelas[k] = (antreanIo.perKelas[k] ?? 0) + v;
      }
    }
  }
  const km = kumulatifMesin(mesin);
  s.hitungMesin = { masuk: km.masuk, keluar: km.keluar };
  const sesi = tambahKumulatif(s.dasarHitung, s.hitungMesin);
  return {
    perKelasDiZona: perKelas,
    totalDiZona: total,
    masuk: jumlah(sesi.masuk),
    keluar: jumlah(sesi.keluar),
    menunggu,
    antreanPersen: antrean === null ? null : round1(antrean),
    adaPenanda,
    adaGarisMasuk: km.adaGarisMasuk,
    masukPerKelas: sesi.masuk,
    keluarPerKelas: sesi.keluar,
    areaLain: lain,
    ...(kaki
      ? {
          kaki,
          antreanIo: antreanIo ?? null,
          antreanKotakPersen: antreanKotak === null ? null : round1(antreanKotak),
        }
      : {}),
  };
}
