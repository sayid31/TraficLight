// Kontrak pesan WebSocket tampilan live (`/api/app/live/ws`). Tipe murni, tanpa impor runtime:
// dipakai server (pengelola sesi) dan UI. Koordinat kotak dalam piksel gambar JPEG yang dikirim (lebar x tinggi).
// Jumlah kotak = jumlah deteksi, BUKAN akurasi. Antrean % = persen pita, bukan meter.
import type { HasilTingkat } from '../simpang/tingkat';

export type SumberLive = 'cctv' | 'rekaman';
export type KeadaanLive = 'diam' | 'menghubungkan' | 'berjalan' | 'menyambung-ulang' | 'galat';
export type ModeVideo = 'mse' | 'jpeg';
/**
 * `mse: true` = browser sanggup memutar fMP4 H.264 lewat MediaSource: server boleh mengirim VIDEO LANGSUNG (pesan
 * biner) + pesan `deteksi` tanpa gambar. Tanpa `mse` (atau false) server memakai mode `jpeg` (pesan `frame`).
 * Nonton bareng: satu sesi untuk seluruh server, banyak penonton. `mulai` untuk kamera yang sedang aktif = bergabung;
 * kamera lain ditolak (`KAMERA_LAIN_AKTIF`) kecuali super-admin dengan `ganti: true` (semua penonton ikut pindah).
 * `henti` hanya melepas penonton itu (penonton terakhir = sesi berhenti).
 */
/**
 * `simpangId` (Layar pantau simpang, S6) = penonton TILE untuk kamera `kameraId` di live simpang yang SEDANG
 * berjalan: tidak pernah memulai sesi, hanya bergabung; menerima pesan `frame` JPEG kecil (lebar <= 480 px, ±2 FPS,
 * koordinat kotak sudah diskalakan ke ukuran tile) dan `status`. `sumber` harus 'cctv'; `ganti` diabaikan. `mse: true`
 * (tahap 2) = tile ingin video langsung: dikabulkan hanya untuk kamera bermode mse dan selama slot penonton ada
 * (server mengirim pesan `video` mode `mse` + biner + `deteksi`); selain itu server menjawab `video` mode `jpeg` dan tile
 * tetap menerima `frame` JPEG.
 * Ditolak `SIMPANG_TIDAK_AKTIF` / `KAMERA_BUKAN_SIMPANG` / `KAMERA_BERHENTI`.
 */
export type PesanKlien =
  | {
      t: 'mulai';
      kameraId: string;
      sumber: SumberLive;
      mse?: boolean;
      ganti?: boolean;
      simpangId?: string;
    }
  | { t: 'henti' };
export type KotakLive = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  skor: number;
  kelas: string;
  id: number;
  /**
   * "Kotak terkunci" (27 Nov 2026): track yang lahir di tengah zona antrean dan bertumpuk dengan track yang sudah
   * terkunci di zona. Tidak dihitung; UI menyembunyikannya kecuali saklar "Tampilkan semua kotak" nyala.
   */
  tersembunyi?: boolean;
  /**
   * Status warna kotak (30 Nov 2026, hanya tampilan; mengikuti ID pelacak, ID berganti = kembali 'luar'):
   * 'luar' = belum masuk antrean (kuning), 'antrean' = di dalam antrean (biru), 'keluar' = melintasi garis berhenti
   * ke arah keluar (hijau, memudar sesuai `pudar` 1 -> 0 selama ±3 dtk). Tanpa bidang ini klien memakai kuning.
   */
  status?: 'luar' | 'antrean' | 'keluar';
  pudar?: number;
};
type TitikLive = [number, number];
/**
 * Geometri penanda versi aktif yang dipakai sesi (30 Nov 2026), koordinat ternormalisasi 0..1 terhadap frame video
 * (tanpa URL/gambar). Dikirim ke SEMUA penonton lewat pesan `penanda`.
 */
export type GarisPenandaLive = { a: TitikLive; b: TitikLive; dari: TitikLive };
export type PenandaLive = {
  kaki: {
    nama: string;
    zonaAntrean: TitikLive[];
    garisBerhenti: GarisPenandaLive;
    garisMasuk?: GarisPenandaLive;
    zonaKeluar?: TitikLive[];
    /** Tangga jarak pita -> meter (T2b); hanya angka. Tanpa bidang = skala belum diisi (atau klien lama). */
    skalaMeter?: { pita: number; meter: number }[];
    /** Tiga ambang tingkat macet (m); tanpa bidang = bawaan [50, 150, 200]. */
    ambangTingkatMeter?: number[];
  }[];
  areaLain: TitikLive[][];
  /**
   * Kalibrasi kamera (T2c; hanya angka, opsional, klien lama mengabaikan): bila ada dan sah, `antreanMeter` semua kaki
   * dihitung dengannya dan pita jarak mengikuti perspektif bidang jalan. Titik norm 0..1, urut 1 kiri-dekat,
   * 2 kanan-dekat, 3 kanan-jauh, 4 kiri-jauh.
   */
  kalibrasi?: {
    titik: [number, number][];
    lebarM: number;
    panjangM: number;
    /** Ukuran frame acuan kalibrasi: klien membandingkan rasio aspeknya dengan frame video (beda > 2% = basi). */
    ukuranAcuan?: { lebar: number; tinggi: number };
  };
};
export type JumlahJenisLive = { total: number; perKelas: Record<string, number> };
/**
 * Antrean metode input-output satu kaki (27 Nov 2026): lintas garis masuk ke arah zona dikurangi lintas garis berhenti
 * ke arah keluar, per jenis (suara terbanyak per track), mulai dari nilai awal = yang terlihat di zona saat sesi
 * mulai/tersambung ulang. Tidak pernah negatif. `awal` null = nilai awal masih disiapkan (total = yang terlihat).
 * `koreksiTerakhir` = epoch ms penyesuaian otomatis terakhir saat zona tampak kosong. Jumlah kotak, bukan akurasi.
 */
export type AntreanIoLive = JumlahJenisLive & {
  awal: JumlahJenisLive | null;
  koreksiTerakhir: number | null;
  jumlahKoreksi: number;
  selisihBesar: boolean;
  /**
   * Rumus yang tampil di kartu (1 Des 2026): total = awal + masuk - keluar + penyesuaian. `masuk`/`keluar` dihitung
   * SEJAK nilai awal, sekali per track (masuk bisa lewat garis masuk, sisi zona, atau lahir dekat tepi masuk:
   * `masukSisi` = bagian yang bukan lewat garis). `penyesuaian` = koreksi otomatis/pembulatan ke 0 per jenis.
   * `masukMacet` = masuk 0 lebih dari 2 menit sejak nilai awal padahal ada yang keluar. Semua opsional (klien lama).
   */
  masuk?: number;
  keluar?: number;
  masukPerKelas?: Record<string, number>;
  keluarPerKelas?: Record<string, number>;
  masukSisi?: number;
  penyesuaian?: number;
  masukMacet?: boolean;
  awalMs?: number | null;
};
/** Satu kaki (zona antrean): `antreanIo` null bila kaki ini belum punya garis masuk antrean. */
export type KakiLive = {
  nama: string;
  antreanIo: AntreanIoLive | null;
  /** Pembanding: kendaraan yang terlihat di zona antrean ini sekarang. */
  terlihat: JumlahJenisLive;
  /** Antrean % dari LATAR (pembanding sejak 1 Des 2026; null bila tak ada latar). */
  antreanPersen: number | null;
  /** Antrean % dari KOTAK terdeteksi (utama; 20 pita dari garis berhenti, celah 1 pita). */
  antreanKotakPersen?: number | null;
  /**
   * Ujung antrean dalam meter (T2): tepi jauh pita terakhir pada deretan pita terisi berturut-turut dari garis
   * berhenti (definisi `pitaAntrean`), lewat `skalaMeter` kaki. Null bila skala belum diisi; 0 bila skala ada tetapi tidak ada antrean.
   * Tidak menggantikan `antreanKotakPersen`. Opsional (klien lama).
   */
  antreanMeter?: number | null;
  /**
   * Tingkat macet EKSPERIMENTAL (T3, `server/simpang/tingkat.ts`): `lancar/padat/macet/macet-parah` atau
   * `tidak-dinilai` dengan alasan. Opsional (klien lama mengabaikan; hanya ada bila frame membawa waktu).
   * PENTING: nilai ini dihitung per frame dan TIDAK berubah saat kamera putus (tidak ada frame baru). Klien wajib
   * memeriksa keadaan sesi (`keadaan`, usia pesan terakhir) dan menganggap `tidak-dinilai` (data-basi) bila basi;
   * di sisi ringkasan `tingkatUntukRingkasan` sudah melakukannya.
   */
  tingkatMacet?: HasilTingkat;
};
/**
 * Hitungan per frame. Dengan penanda (26 Nov 2026): `totalDiZona`, `perKelasDiZona`, `menunggu` = zona ANTREAN saja
 * (tanpa "area lain", yang tampil terpisah di `areaLain` sebagai pembanding). Tanpa penanda: jumlah semua kotak.
 * `masuk`/`keluar` kumulatif sejak sesi dimulai:
 *   - `adaGarisMasuk` true: masuk = lintas garis masuk antrean ke arah zona, keluar = lintas garis berhenti ke arah
 *     keluar; tiap kendaraan (track) sekali per garis, hanya track yang terlihat >= 3 frame;
 *   - `adaGarisMasuk` false/tidak ada: cara lama (jumlah lintas semua garis per arah Python).
 * Semua angka = jumlah kotak/track terdeteksi, BUKAN jumlah kendaraan sebenarnya dan bukan akurasi.
 */
export type HitunganLive = {
  perKelasDiZona: Record<string, number>;
  totalDiZona: number;
  masuk: number;
  keluar: number;
  menunggu: number;
  /** Antrean % dari LATAR (pembanding sejak 1 Des 2026; null bila tak ada latar/penanda). */
  antreanPersen: number | null;
  /** Antrean % dari KOTAK (utama; maksimum antar kaki; null/tidak ada tanpa penanda). Persen pita, bukan meter. */
  antreanKotakPersen?: number | null;
  adaPenanda: boolean;
  /** Ada garis masuk antrean di penanda (hanya bila ada penanda). */
  adaGarisMasuk?: boolean;
  /** Rincian `masuk`/`keluar` per kelas (hanya bila ada penanda). */
  masukPerKelas?: Record<string, number>;
  keluarPerKelas?: Record<string, number>;
  /** Zona selain zona antrean (mis. "area lain"), hanya pembanding; tidak dijumlah ke `totalDiZona`. */
  areaLain?: { total: number; perKelas: Record<string, number> };
  /** Keterangan gambar latar kamera CCTV (hanya bila kamera punya penanda). */
  latar?: InfoLatarLive;
  /** Per kaki (zona antrean), hanya bila ada penanda. */
  kaki?: KakiLive[];
  /** Jumlah antrean input-output semua kaki yang punya garis masuk; null = tidak ada kaki bergaris masuk. */
  antreanIo?: JumlahJenisLive | null;
  /** Jumlah kotak terkunci (disembunyikan, tidak dihitung) pada frame ini. */
  kotakTersembunyi?: number;
  /** Lintasan keluar (garis berhenti) baru pada frame ini; klien mengedipkan garis berhenti ±0,5 dtk bila > 0. */
  keluarBaru?: number;
};
/**
 * Gambar latar antrean: `ditulis` = ISO waktu dibuat (klien menghitung umur dan tanda basi > 6 jam);
 * `cocok` false = tidak dipakai (mis. ukuran beda dengan frame live), alasan di `pesan`.
 */
export type InfoLatarLive = {
  ada: boolean;
  cocok: boolean;
  ditulis: string | null;
  pesan: string | null;
};
export type PesanServer =
  | {
      t: 'status';
      keadaan: KeadaanLive;
      kameraId: string | null;
      sumber: SumberLive | null;
      fps: number;
      peringatanFps: boolean;
      percobaanSambung: number;
      pesan?: string;
      /** Jumlah penonton sesi ini (0 saat diam). */
      penonton?: number;
      /** Nama kamera aktif (dari daftar CCTV; bukan alamat). */
      kameraNama?: string;
      /** Sesi "video saja" (tanpa deteksi): kamera di luar simpang yang berjalan; klien menyembunyikan kotak/hitungan. */
      tanpaDeteksi?: boolean;
      /**
       * Hanya pada penonton yang menonton lewat sesi simpang (`KlienTile`): simpang pemilik sesi (id + nama, tanpa
       * alamat kamera).
       */
      simpang?: { id: string; nama: string };
      /**
       * Penyedia inferensi AKTUAL ('cpu' | 'dml'). Opsional dan HANYA untuk super-admin (jangan dikirim ke peran
       * lain). S0: tipe saja; pengisian di pengelola menyusul (S4).
       */
      provider?: 'cpu' | 'dml';
    }
  | {
      t: 'frame';
      seq: number;
      pts: number;
      lebar: number;
      tinggi: number;
      jpegBase64: string;
      kotak: KotakLive[];
      hitungan: HitunganLive;
      fps: number;
      latensiMs: number;
    }
  /**
   * Dikirim SEBELUM pesan biner pertama (dan setiap kali aliran video dimulai ulang, mis. sumber tersambung ulang:
   * klien harus membangun ulang MediaSource). Mode `mse`: pesan biner = potongan fMP4 (pertama = init segment).
   * Mode `jpeg`: tidak ada pesan biner; gambar ada di pesan `frame`. Koordinat kotak = piksel `lebar` x `tinggi`.
   */
  | { t: 'video'; mode: ModeVideo; mime: string; lebar: number; tinggi: number }
  /**
   * Penanda versi aktif sesi (opsional untuk klien lama yang mengabaikan pesan ini): dikirim saat sesi mulai, saat
   * penonton bergabung, dan saat sumber tersambung ulang. `penanda` null = kamera tanpa penanda.
   */
  | { t: 'penanda'; kameraId: string; penanda: PenandaLive | null }
  /**
   * Hasil deteksi mode `mse` (tanpa gambar). `pts` = detik pada garis waktu video yang dikirim (sama dengan
   * `video.currentTime` klien); -1 bila tidak diketahui (gambar kotak terbaru saja).
   */
  | {
      t: 'deteksi';
      seq: number;
      pts: number;
      kotak: KotakLive[];
      hitungan: HitunganLive;
      fps: number;
      latensiMs: number;
    }
  /** `kameraAktif` hanya pada `KAMERA_LAIN_AKTIF`: kamera yang sedang ditayangkan (id + nama, tanpa alamat). */
  | {
      t: 'galat';
      kode: string;
      pesan: string;
      kameraAktif?: { id: string; sumber: SumberLive; nama: string | null };
    };
