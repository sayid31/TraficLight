/**
 * Antrean metode INPUT-OUTPUT per kaki (keputusan pengguna 27 Nov 2026): antrean = kendaraan yang melintasi GARIS
 * MASUK ANTREAN ke arah zona dikurangi yang melintasi GARIS BERHENTI ke arah keluar, per jenis. Kendaraan yang sudah
 * di dalam zona tidak dihitung ulang. Logika murni (tanpa YOLO, tanpa Node/Bun); peristiwa lintas berasal dari
 * `MesinLalin` (`HasilBingkai.peristiwaAntrean`: sekali per (garis, track), umur minimum 3 frame).
 *
 * Isi modul:
 *   - `SuaraKelas`: jenis kendaraan per track = SUARA TERBANYAK selama track hidup (seri = jenis yang lebih dulu
 *     memimpin tetap dipakai). Juga menghitung berapa kali kelas per frame berganti dalam satu track (statistik).
 *   - `PenyaringTerkunci`: "kotak terkunci". Track yang LAHIR di tengah zona antrean (bukan dekat garis masuk) dan
 *     bertumpuk dengan track yang sudah terkunci di zona (umur >= 3 frame) tidak dianggap kendaraan baru: kotaknya
 *     disembunyikan dari tampilan bawaan dan tidak diteruskan ke mesin. Dilepas lagi bila tidak lagi bertumpuk
 *     dengan track terkunci selama `kunciLepasDetik`. RISIKO: bisa menyembunyikan kendaraan asli yang sangat rapat.
 *   - `AntreanIo`: penghitung per kaki dengan pengaman:
 *       (a) NILAI AWAL saat sesi mulai/tersambung ulang (objek baru) = median per jenis jumlah kendaraan yang
 *           terlihat di zona selama `awalDetik` pertama; lintasan selama masa itu tidak dihitung, dan lintas masuk
 *           oleh track yang sudah termasuk nilai awal (terlihat di zona saat itu) juga tidak dihitung;
 *       (b) tidak pernah di bawah 0 (per jenis);
 *       (c) KOREKSI OTOMATIS: zona tampak kosong (kotak di zona <= `kosongMaks` DAN antrean % <= `kosongPersen`
 *           bila latar ada) terus-menerus selama `kosongDetik` (lintas masuk memulai ulang hitungan waktu) =
 *           antrean disetel ke yang terlihat (praktis 0); waktu koreksi dicatat;
 *       (d) jenis per track = `SuaraKelas` (dihitung ulang terus, jadi lintasan lama ikut pindah jenis bila
 *           suara terbanyak berubah);
 *       (e) `selisihBesar` bila |antrean hitung - terlihat di zona| > max(`selisihMin`, `selisihRasio` x nilai
 *           yang lebih besar) terus-menerus selama `selisihDetik`.
 *       (f) MASUK LEWAT SISI ZONA (1 Des 2026): track yang terlihat DI LUAR zona lalu masuk ke dalam poligon (bukan lewat
 *           garis masuk) dihitung masuk sekali per track (umur >= 3 frame). Track yang LAHIR di dalam zona TIDAK
 *           dihitung (ID berganti di tengah zona bukan kendaraan baru), kecuali lahir dekat TEPI MASUK (<= `tepiJarak` x
 *           diagonal dari garis masuk, atau dari batas zona di separuh jauh dari garis berhenti), tidak bertumpuk
 *           dengan track lain di zona, dan tidak ada track yang baru hilang (<= `sambungDetik`) di dekatnya. Tiap track
 *           hanya sekali per kaki, lewat garis ataupun sisi (yang lebih dulu menang); track nilai awal tidak dihitung.
 *       (g) `masukMacet`: masuk 0 lebih dari `masukNolDetik` sejak nilai awal padahal ada yang keluar (garis masuk
 *           kemungkinan di luar jalur kendaraan).
 *     Hasil juga memuat rumus: total = awal + masuk - keluar + penyesuaian (penyesuaian = koreksi otomatis/pembulatan
 *     ke 0 per jenis, supaya rumus selalu tepat). Kaki tanpa garis masuk: hasil null (antrean input-output tidak tersedia).
 *
 * Ambang bawaan `OPSI_ANTREAN_IO_BAWAAN`, bisa diubah lewat env (`opsiAntreanIoDariEnv`):
 *   ANTREAN_IO_AWAL_DETIK (1,5), ANTREAN_IO_KOSONG_MAKS (1 kotak), ANTREAN_IO_KOSONG_PERSEN (10),
 *   ANTREAN_IO_KOSONG_DETIK (3), ANTREAN_IO_SELISIH_MIN (3), ANTREAN_IO_SELISIH_RASIO (0,5),
 *   ANTREAN_IO_SELISIH_DETIK (5), ANTREAN_IO_BEKU_DETIK (20), ANTREAN_MASUK_SISI (1), ANTREAN_MASUK_LAHIR_TEPI (1),
 *   ANTREAN_MASUK_TEPI_JARAK (0,04 x diagonal), ANTREAN_MASUK_SAMBUNG_DETIK (2), ANTREAN_MASUK_NOL_DETIK (120),
 *   ANTREAN_KUNCI (1 = nyala, 0 = mati),
 *   ANTREAN_KUNCI_IOU (0,3), ANTREAN_KUNCI_IOA (0,5), ANTREAN_KUNCI_JARAK_MASUK (0,04 x diagonal frame),
 *   ANTREAN_KUNCI_LEPAS_DETIK (1).
 *
 * BATASAN: semua angka = jumlah kotak/track yang terdeteksi, BUKAN jumlah kendaraan sebenarnya dan bukan akurasi.
 * Kendaraan yang tidak terdeteksi saat melintas garis tidak masuk hitungan; koreksi otomatis hanya menolong bila zona
 * benar-benar kosong.
 */

import { type HasilAntreanKotak, PengukurAntreanKotak } from './antrean-kotak';
import { ioaDua, iouDua } from './dedup';
import {
  jarak,
  type Kotak,
  sisi,
  type Titik,
  tanda,
  titikAcuan,
  titikDalamPoligon,
} from './geometri';
import type { KonfigPython } from './konfig';
import type { GarisMasukPiksel, PeristiwaAntrean } from './mesin';
import { type TitikSkala, ujungAntreanMeter } from './skala';

export interface OpsiAntreanIo {
  awalDetik: number;
  kosongMaks: number;
  kosongPersen: number;
  kosongDetik: number;
  selisihMin: number;
  selisihRasio: number;
  selisihDetik: number;
  /** Track yang tidak terlihat selama ini dibekukan (jenisnya tidak berubah lagi). */
  bekuDetik: number;
  /** Hitung masuk untuk track yang masuk zona dari luar lewat sisi zona. */
  masukSisi: boolean;
  /** Hitung masuk untuk track yang lahir dekat tepi masuk zona. */
  lahirTepi: boolean;
  /** Jarak "dekat tepi" sebagai pecahan diagonal frame. */
  tepiJarak: number;
  /** Track yang hilang selama ini dianggap pendahulu track baru di dekatnya (bukan kendaraan baru). */
  sambungDetik: number;
  /** Peringatan masuk macet: masuk 0 selama ini sejak nilai awal padahal ada yang keluar. */
  masukNolDetik: number;
}

export const OPSI_ANTREAN_IO_BAWAAN: Readonly<OpsiAntreanIo> = {
  awalDetik: 1.5,
  kosongMaks: 1,
  kosongPersen: 10,
  kosongDetik: 3,
  selisihMin: 3,
  selisihRasio: 0.5,
  selisihDetik: 5,
  bekuDetik: 20,
  masukSisi: true,
  lahirTepi: true,
  tepiJarak: 0.04,
  sambungDetik: 2,
  masukNolDetik: 120,
};

export interface OpsiKunci {
  nyala: boolean;
  iou: number;
  ioa: number;
  /** Jarak minimum titik acuan track baru ke garis masuk, sebagai pecahan diagonal frame. */
  jarakMasuk: number;
  lepasDetik: number;
}

export const OPSI_KUNCI_BAWAAN: Readonly<OpsiKunci> = {
  nyala: true,
  iou: 0.3,
  ioa: 0.5,
  jarakMasuk: 0.04,
  lepasDetik: 1,
};

type Env = Readonly<Record<string, string | undefined>>;

function bolEnv(env: Env, k: string, bawaan: boolean): boolean {
  const v = env[k]?.trim().toLowerCase();
  if (!v) return bawaan;
  if (v === '0' || v === 'tidak' || v === 'false' || v === 'off') return false;
  if (v === '1' || v === 'ya' || v === 'true' || v === 'on') return true;
  return bawaan;
}

function angkaEnv(env: Env, k: string, bawaan: number, min: number, maks: number): number {
  const s = env[k]?.trim();
  if (!s) return bawaan;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) && n >= min && n <= maks ? n : bawaan;
}

/** Ambang dari env (nilai kosong/tidak sah = bawaan). */
export function opsiAntreanIoDariEnv(env: Env): { io: OpsiAntreanIo; kunci: OpsiKunci } {
  const b = OPSI_ANTREAN_IO_BAWAAN;
  const k = OPSI_KUNCI_BAWAAN;
  const kunciS = env.ANTREAN_KUNCI?.trim().toLowerCase();
  return {
    io: {
      awalDetik: angkaEnv(env, 'ANTREAN_IO_AWAL_DETIK', b.awalDetik, 0, 30),
      kosongMaks: angkaEnv(env, 'ANTREAN_IO_KOSONG_MAKS', b.kosongMaks, 0, 50),
      kosongPersen: angkaEnv(env, 'ANTREAN_IO_KOSONG_PERSEN', b.kosongPersen, 0, 100),
      kosongDetik: angkaEnv(env, 'ANTREAN_IO_KOSONG_DETIK', b.kosongDetik, 0.1, 600),
      selisihMin: angkaEnv(env, 'ANTREAN_IO_SELISIH_MIN', b.selisihMin, 0, 1000),
      selisihRasio: angkaEnv(env, 'ANTREAN_IO_SELISIH_RASIO', b.selisihRasio, 0, 10),
      selisihDetik: angkaEnv(env, 'ANTREAN_IO_SELISIH_DETIK', b.selisihDetik, 0, 600),
      bekuDetik: angkaEnv(env, 'ANTREAN_IO_BEKU_DETIK', b.bekuDetik, 1, 3600),
      masukSisi: bolEnv(env, 'ANTREAN_MASUK_SISI', b.masukSisi),
      lahirTepi: bolEnv(env, 'ANTREAN_MASUK_LAHIR_TEPI', b.lahirTepi),
      tepiJarak: angkaEnv(env, 'ANTREAN_MASUK_TEPI_JARAK', b.tepiJarak, 0, 1),
      sambungDetik: angkaEnv(env, 'ANTREAN_MASUK_SAMBUNG_DETIK', b.sambungDetik, 0, 60),
      masukNolDetik: angkaEnv(env, 'ANTREAN_MASUK_NOL_DETIK', b.masukNolDetik, 1, 86400),
    },
    kunci: {
      nyala: !(kunciS === '0' || kunciS === 'tidak' || kunciS === 'false' || kunciS === 'off'),
      iou: angkaEnv(env, 'ANTREAN_KUNCI_IOU', k.iou, 0, 1),
      ioa: angkaEnv(env, 'ANTREAN_KUNCI_IOA', k.ioa, 0, 1),
      jarakMasuk: angkaEnv(env, 'ANTREAN_KUNCI_JARAK_MASUK', k.jarakMasuk, 0, 1),
      lepasDetik: angkaEnv(env, 'ANTREAN_KUNCI_LEPAS_DETIK', k.lepasDetik, 0, 60),
    },
  };
}

export interface TrackIo {
  id: number;
  kotak: Kotak;
  kelas: string;
}

// ---------------------------------------------------------------------------------------------------------------
// Suara terbanyak
// ---------------------------------------------------------------------------------------------------------------

interface Suara {
  n: Map<string, number>;
  pemimpin: string;
  terakhir: string;
  dilihat: number;
}

export class SuaraKelas {
  private readonly suara = new Map<number, Suara>();
  /** Berapa kali kelas per frame berbeda dari frame sebelumnya dalam satu track (sebelum voting). */
  gantiFrame = 0;
  /** Berapa kali suara terbanyak berpindah jenis. */
  gantiPemimpin = 0;
  /** Track yang kelas per frame-nya pernah berganti. */
  readonly trackBerganti = new Set<number>();

  /** Tambah satu suara; kembalikan jenis suara terbanyak track itu. */
  tambah(id: number, kelas: string, nomor = 0): string {
    let s = this.suara.get(id);
    if (!s) {
      s = { n: new Map([[kelas, 1]]), pemimpin: kelas, terakhir: kelas, dilihat: nomor };
      this.suara.set(id, s);
      return kelas;
    }
    if (s.terakhir !== kelas) {
      this.gantiFrame++;
      this.trackBerganti.add(id);
    }
    s.terakhir = kelas;
    s.dilihat = nomor;
    const v = (s.n.get(kelas) ?? 0) + 1;
    s.n.set(kelas, v);
    if (kelas !== s.pemimpin && v > (s.n.get(s.pemimpin) ?? 0)) {
      s.pemimpin = kelas;
      this.gantiPemimpin++;
    }
    return s.pemimpin;
  }

  kelas(id: number): string | undefined {
    return this.suara.get(id)?.pemimpin;
  }

  lupakan(id: number): void {
    this.suara.delete(id);
  }

  /** Buang track yang terakhir dilihat sebelum `nomor - umur`. */
  bersihkan(nomor: number, umur: number): void {
    for (const [id, s] of this.suara) if (nomor - s.dilihat > umur) this.suara.delete(id);
  }

  get ukuran(): number {
    return this.suara.size;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Kotak terkunci
// ---------------------------------------------------------------------------------------------------------------

export interface ZonaKunci {
  nama: string;
  poligon: readonly Titik[];
  /** Garis masuk antrean zona ini (piksel); tanpa ini syarat "jauh dari garis masuk" selalu terpenuhi. */
  garisMasuk?: { a: Titik; b: Titik };
}

/** Jarak titik ke segmen a-b. */
export function jarakKeSegmen(p: Titik, a: Titik, b: Titik): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

export interface StatistikKunci {
  /** Jumlah track unik yang pernah disembunyikan. */
  trackDisembunyikan: number;
  /** Jumlah kotak-frame yang disembunyikan. */
  kotakDisembunyikan: number;
  /** Track yang dilepas lagi (tidak bertumpuk dengan track terkunci). */
  dilepas: number;
}

const UMUR_KUNCI = 3;
const LUPA_BINGKAI = 150;

export class PenyaringTerkunci {
  private readonly o: OpsiKunci;
  private readonly anchor: 'bottom' | 'center';
  private readonly jarakMasukPx: number;
  private lepasBingkai: number;
  private readonly umur = new Map<number, number>();
  private readonly dilihat = new Map<number, number>();
  /** id tersembunyi -> jumlah frame berturut-turut tanpa tumpukan dengan track terkunci. */
  private readonly sembunyi = new Map<number, number>();
  private nomor = 0;
  readonly statistik: StatistikKunci = { trackDisembunyikan: 0, kotakDisembunyikan: 0, dilepas: 0 };

  constructor(
    private readonly zona: readonly ZonaKunci[],
    u: {
      lebar: number;
      tinggi: number;
      fpsEfektif: number;
      anchor?: 'bottom' | 'center';
      opsi?: Partial<OpsiKunci>;
    },
  ) {
    this.o = { ...OPSI_KUNCI_BAWAAN, ...u.opsi };
    this.anchor = u.anchor ?? 'bottom';
    this.jarakMasukPx = this.o.jarakMasuk * Math.hypot(u.lebar, u.tinggi);
    this.lepasBingkai = Math.max(1, Math.round(this.o.lepasDetik * u.fpsEfektif));
  }

  /** Hitung ulang jendela lepas (frame) dari fps terukur. */
  aturFpsEfektif(fps: number): void {
    if (Number.isFinite(fps) && fps > 0)
      this.lepasBingkai = Math.max(1, Math.round(this.o.lepasDetik * fps));
  }

  private zonaDari(k: Kotak): ZonaKunci | undefined {
    const p = titikAcuan(k, this.anchor);
    return this.zona.find((z) => titikDalamPoligon(z.poligon, p));
  }

  private bertumpuk(a: Kotak, b: Kotak): boolean {
    return iouDua(a, b) >= this.o.iou || ioaDua(a, b) >= this.o.ioa;
  }

  /** Pisahkan track yang tampil dan yang disembunyikan (urutan masukan dipertahankan). */
  saring<T extends TrackIo>(lacak: readonly T[]): { tampil: T[]; tersembunyi: T[] } {
    this.nomor++;
    if (!this.o.nyala || !this.zona.length) return { tampil: [...lacak], tersembunyi: [] };
    // Track terkunci: tidak tersembunyi, sudah cukup umur (sebelum frame ini), titik acuan di zona antrean.
    const terkunci: { t: T; z: ZonaKunci }[] = [];
    for (const t of lacak) {
      if (this.sembunyi.has(t.id) || (this.umur.get(t.id) ?? 0) < UMUR_KUNCI) continue;
      const z = this.zonaDari(t.kotak);
      if (z) terkunci.push({ t, z });
    }
    const tampil: T[] = [];
    const tersembunyi: T[] = [];
    for (const t of lacak) {
      const umur = (this.umur.get(t.id) ?? 0) + 1;
      this.umur.set(t.id, umur);
      this.dilihat.set(t.id, this.nomor);
      if (umur === 1) {
        const z = this.zonaDari(t.kotak);
        if (z) {
          const p = titikAcuan(t.kotak, this.anchor);
          const jauh =
            !z.garisMasuk || jarakKeSegmen(p, z.garisMasuk.a, z.garisMasuk.b) > this.jarakMasukPx;
          if (jauh && terkunci.some((x) => x.z === z && this.bertumpuk(t.kotak, x.t.kotak))) {
            this.sembunyi.set(t.id, 0);
            this.statistik.trackDisembunyikan++;
          }
        }
      } else if (this.sembunyi.has(t.id)) {
        const tumpuk = terkunci.some((x) => this.bertumpuk(t.kotak, x.t.kotak));
        const lepas = tumpuk ? 0 : (this.sembunyi.get(t.id) ?? 0) + 1;
        if (lepas >= this.lepasBingkai) {
          this.sembunyi.delete(t.id);
          this.statistik.dilepas++;
        } else this.sembunyi.set(t.id, lepas);
      }
      if (this.sembunyi.has(t.id)) {
        tersembunyi.push(t);
        this.statistik.kotakDisembunyikan++;
      } else tampil.push(t);
    }
    if (this.nomor % LUPA_BINGKAI === 0) {
      for (const [id, f] of this.dilihat) {
        if (this.nomor - f > LUPA_BINGKAI) {
          this.dilihat.delete(id);
          this.umur.delete(id);
          this.sembunyi.delete(id);
        }
      }
    }
    return { tampil, tersembunyi };
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Penghitung input-output
// ---------------------------------------------------------------------------------------------------------------

export interface KakiIo {
  /** Nama zona antrean kaki ini (sama dengan nama zona di `MesinLalin`). */
  zona: string;
  poligon: readonly Titik[];
  adaGarisMasuk: boolean;
  /** Geometri opsional (piksel) untuk aturan "lahir dekat tepi masuk"; tanpa ini aturan itu dilewati. */
  garisMasuk?: { a: Titik; b: Titik };
  garisBerhenti?: { a: Titik; b: Titik; tandaDari: number };
}

export interface PeristiwaIo {
  zona: string;
  arah: 'masuk' | 'keluar';
  id: number;
  /** Asal peristiwa masuk (bawaan 'garis'); 'sisi' = lewat batas zona, 'tepi' = lahir dekat tepi masuk. */
  via?: 'garis' | 'sisi' | 'tepi';
}

/** Catatan hanya-baca satu masuk/keluar yang DIHITUNG (setelah nilai awal); dipakai alat ukur, bukan live. */
export interface CatatanIo {
  zona: string;
  arah: 'masuk' | 'keluar';
  id: number;
  via: 'garis' | 'sisi' | 'tepi';
  /** Jenis (suara terbanyak) saat kejadian. */
  kelas: string;
  waktuMs: number;
}

export interface MasukanIo {
  /** Waktu frame (ms; jam dinding untuk live). */
  waktuMs: number;
  /** Track yang tampil (sudah disaring kotak terkunci). */
  deteksi: readonly TrackIo[];
  peristiwa: readonly PeristiwaIo[];
  /** Antrean % per zona (null = tidak ada latar). */
  antreanPersen?: Readonly<Record<string, number | null>>;
}

export interface JumlahJenis {
  total: number;
  perKelas: Record<string, number>;
}

export interface HasilKakiIo extends JumlahJenis {
  /** Nilai awal (null = masih menyiapkan; selama itu `total` = yang terlihat). */
  awal: JumlahJenis | null;
  /** Waktu koreksi otomatis terakhir (ms), null bila belum pernah. */
  koreksiTerakhir: number | null;
  jumlahKoreksi: number;
  selisihBesar: boolean;
  /** Pembanding: kendaraan yang terlihat di zona sekarang (per jenis suara terbanyak). */
  terlihat: JumlahJenis;
  /** Masuk dan keluar yang dihitung SEJAK nilai awal (sekali per track; jenis = jenis saat kejadian). */
  masuk: number;
  keluar: number;
  masukPerKelas: Record<string, number>;
  keluarPerKelas: Record<string, number>;
  /** Bagian `masuk` yang berasal dari sisi zona / lahir dekat tepi (bukan garis masuk). */
  masukSisi: number;
  /** total - (awal + masuk - keluar): koreksi otomatis dan pembulatan ke 0 per jenis. 0 bila tak ada. */
  penyesuaian: number;
  /** Masuk 0 lebih dari `masukNolDetik` sejak nilai awal padahal ada yang keluar. */
  masukMacet: boolean;
  /** Waktu nilai awal ditetapkan (ms), null bila belum. */
  awalMs: number | null;
}

interface KeadaanKaki {
  k: KakiIo;
  awal: JumlahJenis | null;
  contoh: Record<string, number>[];
  /** Lintas masuk selama masa awal (diabaikan). */
  masukAwal: Set<number>;
  dasar: Map<string, number>;
  kontrib: Map<number, number>;
  abaikan: Set<number>;
  /** Track yang sudah termasuk nilai dasar (terlihat saat nilai awal/koreksi): lintas masuknya tidak dihitung. */
  diDasar: Set<number>;
  kosongSejak: number | null;
  selisihSejak: number | null;
  koreksiTerakhir: number | null;
  jumlahKoreksi: number;
  awalMs: number | null;
  masukIo: number;
  keluarIo: number;
  masukSisi: number;
  masukKelas: Record<string, number>;
  keluarKelas: Record<string, number>;
  /** Track yang sudah dihitung/diperiksa masuk (garis atau sisi): sekali per track. */
  masukSekali: Set<number>;
  /** Track yang PERTAMA kali terlihat di luar zona (hanya ini yang bisa masuk lewat sisi). */
  awalLuar: Set<number>;
  /** Track lahir dekat tepi masuk (calon masuk). */
  lahirTepi: Set<number>;
  /** Titik acuan terakhir track yang terlihat di zona. */
  titikZona: Map<number, { p: Titik; diag: number }>;
  hilang: { p: Titik; diag: number; ms: number }[];
  spanBerhenti: number;
}

const UMUR_SAH = 3;
const KELAS_TAK_DIKETAHUI = 'lainnya';

function median(a: number[]): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

function jarakKeBatas(p: Titik, poligon: readonly Titik[]): number {
  let m = Number.POSITIVE_INFINITY;
  for (let i = 0, j = poligon.length - 1; i < poligon.length; j = i++)
    m = Math.min(m, jarakKeSegmen(p, poligon[j] as Titik, poligon[i] as Titik));
  return m;
}

const tambahKelas = (o: Record<string, number>, k: string) => {
  o[k] = (o[k] ?? 0) + 1;
};

const jumlah = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

/** Jarak terjauh titik sudut zona ke garis berhenti (ke sisi datang); 0 bila geometri tidak ada. */
function spanBerhenti(k: KakiIo): number {
  const g = k.garisBerhenti;
  if (!g) return 0;
  const pj = Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]) || 1;
  let m = 0;
  for (const p of k.poligon) m = Math.max(m, (sisi(g.a, g.b, p) * g.tandaDari) / pj);
  return m;
}

function jarakKeGarisBerhenti(k: KakiIo, p: Titik): number {
  const g = k.garisBerhenti;
  if (!g) return 0;
  const pj = Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]) || 1;
  return Math.max(0, (sisi(g.a, g.b, p) * g.tandaDari) / pj);
}

export class AntreanIo {
  private readonly o: OpsiAntreanIo;
  private readonly anchor: 'bottom' | 'center';
  private readonly kaki: KeadaanKaki[];
  private readonly suara: SuaraKelas;
  private readonly suaraLuar: boolean;
  private readonly dilihat = new Map<number, number>();
  private readonly umur = new Map<number, number>();
  private readonly diagonal: number;
  private mulaiMs: number | null = null;
  private nomor = 0;
  /** Opsional, hanya baca (alat ukur): dipanggil tiap masuk/keluar yang dihitung. Null (bawaan, live) = tidak ada. */
  catat: ((e: CatatanIo) => void) | null = null;

  constructor(
    kaki: readonly KakiIo[],
    u: {
      anchor?: 'bottom' | 'center';
      opsi?: Partial<OpsiAntreanIo>;
      suara?: SuaraKelas;
      /** Diagonal frame (piksel); tanpa ini aturan "dekat tepi" dilewati. */
      diagonal?: number;
    } = {},
  ) {
    this.diagonal = u.diagonal ?? 0;
    this.o = { ...OPSI_ANTREAN_IO_BAWAAN, ...u.opsi };
    this.anchor = u.anchor ?? 'bottom';
    this.suara = u.suara ?? new SuaraKelas();
    this.suaraLuar = !!u.suara;
    this.kaki = kaki.map((k) => ({
      k,
      awal: null,
      contoh: [],
      masukAwal: new Set(),
      dasar: new Map(),
      kontrib: new Map(),
      abaikan: new Set(),
      diDasar: new Set(),
      kosongSejak: null,
      selisihSejak: null,
      koreksiTerakhir: null,
      jumlahKoreksi: 0,
      awalMs: null,
      masukIo: 0,
      keluarIo: 0,
      masukSisi: 0,
      masukKelas: {},
      keluarKelas: {},
      masukSekali: new Set(),
      awalLuar: new Set(),
      lahirTepi: new Set(),
      titikZona: new Map(),
      hilang: [],
      spanBerhenti: spanBerhenti(k),
    }));
  }

  get adaGarisMasuk(): boolean {
    return this.kaki.some((k) => k.k.adaGarisMasuk);
  }

  private kelas(id: number): string {
    return this.suara.kelas(id) ?? KELAS_TAK_DIKETAHUI;
  }

  /** Proses satu frame; hasil per nama zona antrean (null = kaki tanpa garis masuk). */
  perbarui(m: MasukanIo): Record<string, HasilKakiIo | null> {
    this.nomor++;
    this.mulaiMs ??= m.waktuMs;
    for (const d of m.deteksi) {
      if (!this.suaraLuar) this.suara.tambah(d.id, d.kelas, this.nomor);
      this.dilihat.set(d.id, m.waktuMs);
      this.umur.set(d.id, (this.umur.get(d.id) ?? 0) + 1);
    }
    const masaAwal = m.waktuMs - this.mulaiMs < this.o.awalDetik * 1000;
    const hasil: Record<string, HasilKakiIo | null> = {};
    for (const s of this.kaki) {
      if (!s.k.adaGarisMasuk) {
        hasil[s.k.zona] = null;
        continue;
      }
      const diZona: number[] = [];
      for (const d of m.deteksi)
        if (titikDalamPoligon(s.k.poligon, titikAcuan(d.kotak, this.anchor))) diZona.push(d.id);
      const terlihatKelas: Record<string, number> = {};
      for (const id of diZona) {
        const k = this.kelas(id);
        terlihatKelas[k] = (terlihatKelas[k] ?? 0) + 1;
      }
      const terlihat: JumlahJenis = { total: diZona.length, perKelas: terlihatKelas };
      // Masuk sekali per track per kaki (garis atau sisi, yang lebih dulu menang).
      const peristiwa = [
        ...m.peristiwa.filter((p) => p.zona === s.k.zona),
        ...this.masukBatas(s, m, new Set(diZona)),
      ].filter((p) => {
        if (p.arah !== 'masuk') return true;
        if (s.masukSekali.has(p.id)) return false;
        s.masukSekali.add(p.id);
        return true;
      });
      if (!s.awal) {
        s.contoh.push(terlihatKelas);
        for (const p of peristiwa) if (p.arah === 'masuk') s.masukAwal.add(p.id);
        if (masaAwal) {
          hasil[s.k.zona] = {
            ...terlihat,
            perKelas: { ...terlihatKelas },
            awal: null,
            koreksiTerakhir: null,
            jumlahKoreksi: 0,
            selisihBesar: false,
            terlihat,
            masuk: 0,
            keluar: 0,
            masukPerKelas: {},
            keluarPerKelas: {},
            masukSisi: 0,
            penyesuaian: 0,
            masukMacet: false,
            awalMs: null,
          };
          continue;
        }
        // (a) nilai awal = median per jenis selama masa awal
        const semua = new Set(s.contoh.flatMap((c) => Object.keys(c)));
        const perKelas: Record<string, number> = {};
        for (const k of semua) {
          const v = Math.round(median(s.contoh.map((c) => c[k] ?? 0)));
          if (v > 0) perKelas[k] = v;
        }
        s.awal = { total: jumlah(perKelas), perKelas };
        s.awalMs = m.waktuMs;
        s.dasar = new Map(Object.entries(perKelas));
        const terlihatSet = new Set(diZona);
        for (const id of s.masukAwal) if (!terlihatSet.has(id)) s.abaikan.add(id);
        s.diDasar = terlihatSet;
        s.contoh = [];
        s.masukAwal.clear();
      } else {
        for (const p of peristiwa) {
          if (s.abaikan.has(p.id)) continue;
          if (p.arah === 'masuk' && s.diDasar.delete(p.id)) continue;
          s.kontrib.set(p.id, (s.kontrib.get(p.id) ?? 0) + (p.arah === 'masuk' ? 1 : -1));
          if (p.arah === 'masuk') {
            s.kosongSejak = null;
            s.masukIo++;
            tambahKelas(s.masukKelas, this.kelas(p.id));
            if (p.via && p.via !== 'garis') s.masukSisi++;
          } else {
            s.keluarIo++;
            tambahKelas(s.keluarKelas, this.kelas(p.id));
          }
          this.catat?.({
            zona: s.k.zona,
            arah: p.arah,
            id: p.id,
            via: p.via ?? 'garis',
            kelas: this.kelas(p.id),
            waktuMs: m.waktuMs,
          });
        }
      }
      // Bekukan track lama (jenis tidak berubah lagi)
      const batasBeku = m.waktuMs - this.o.bekuDetik * 1000;
      for (const [id, net] of s.kontrib) {
        if ((this.dilihat.get(id) ?? m.waktuMs) < batasBeku) {
          const k = this.kelas(id);
          s.dasar.set(k, (s.dasar.get(k) ?? 0) + net);
          s.kontrib.delete(id);
        }
      }
      for (const id of s.abaikan)
        if ((this.dilihat.get(id) ?? m.waktuMs) < batasBeku) s.abaikan.delete(id);
      for (const id of s.diDasar)
        if ((this.dilihat.get(id) ?? m.waktuMs) < batasBeku) s.diDasar.delete(id);
      let perKelas = this.hitung(s);
      let total = jumlah(perKelas);
      // (c) koreksi otomatis saat zona tampak kosong
      const persen = m.antreanPersen?.[s.k.zona] ?? null;
      const kosong =
        terlihat.total <= this.o.kosongMaks && (persen === null || persen <= this.o.kosongPersen);
      if (kosong) {
        s.kosongSejak ??= m.waktuMs;
        if (m.waktuMs - s.kosongSejak >= this.o.kosongDetik * 1000 && total !== terlihat.total) {
          const terlihatSet = new Set(diZona);
          s.abaikan = new Set(
            [...s.abaikan, ...[...s.kontrib].filter(([, n]) => n > 0).map(([id]) => id)].filter(
              (id) => !terlihatSet.has(id),
            ),
          );
          s.kontrib.clear();
          s.diDasar = terlihatSet;
          s.dasar = new Map(Object.entries(terlihatKelas));
          s.koreksiTerakhir = m.waktuMs;
          s.jumlahKoreksi++;
          perKelas = this.hitung(s);
          total = jumlah(perKelas);
        }
      } else s.kosongSejak = null;
      // (e) selisih besar
      const beda = Math.abs(total - terlihat.total);
      const ambang = Math.max(
        this.o.selisihMin,
        this.o.selisihRasio * Math.max(total, terlihat.total),
      );
      let selisihBesar = false;
      if (beda > ambang) {
        s.selisihSejak ??= m.waktuMs;
        selisihBesar = m.waktuMs - s.selisihSejak >= this.o.selisihDetik * 1000;
      } else s.selisihSejak = null;
      hasil[s.k.zona] = {
        total,
        perKelas,
        awal: s.awal,
        koreksiTerakhir: s.koreksiTerakhir,
        jumlahKoreksi: s.jumlahKoreksi,
        selisihBesar,
        terlihat,
        masuk: s.masukIo,
        keluar: s.keluarIo,
        masukPerKelas: { ...s.masukKelas },
        keluarPerKelas: { ...s.keluarKelas },
        masukSisi: s.masukSisi,
        penyesuaian: total - ((s.awal?.total ?? 0) + s.masukIo - s.keluarIo),
        masukMacet:
          s.awalMs !== null &&
          s.masukIo === 0 &&
          s.keluarIo > 0 &&
          m.waktuMs - s.awalMs >= this.o.masukNolDetik * 1000,
        awalMs: s.awalMs,
      };
    }
    // Lupakan track lama
    if (this.nomor % 300 === 0) {
      const batas = m.waktuMs - this.o.bekuDetik * 2000;
      for (const [id, t] of this.dilihat) {
        if (t >= batas) continue;
        if (this.kaki.some((s) => s.kontrib.has(id) || s.abaikan.has(id) || s.diDasar.has(id)))
          continue;
        this.dilihat.delete(id);
        this.umur.delete(id);
        for (const s of this.kaki) {
          s.masukSekali.delete(id);
          s.awalLuar.delete(id);
          s.lahirTepi.delete(id);
          s.titikZona.delete(id);
        }
        if (!this.suaraLuar) this.suara.lupakan(id);
      }
    }
    return hasil;
  }

  private dekatTepiMasuk(s: KeadaanKaki, p: Titik, tepiPx: number): boolean {
    const gm = s.k.garisMasuk;
    if (gm && jarakKeSegmen(p, gm.a, gm.b) <= tepiPx) return true;
    return (
      jarakKeBatas(p, s.k.poligon) <= tepiPx &&
      (s.spanBerhenti === 0 || jarakKeGarisBerhenti(s.k, p) >= 0.5 * s.spanBerhenti)
    );
  }

  /**
   * Peristiwa masuk di luar garis masuk (C3): (1) track yang PERTAMA kali terlihat di luar zona lalu berada di dalam
   * poligon (umur >= 3 frame); (2) track yang lahir di dalam zona dekat tepi masuk tanpa pendahulu yang baru hilang
   * di dekatnya dan tanpa tumpukan dengan track lain di zona. Track yang lahir di tengah zona (ID berganti) tidak
   * pernah dihitung.
   */
  private masukBatas(s: KeadaanKaki, m: MasukanIo, diZona: ReadonlySet<number>): PeristiwaIo[] {
    const hasil: PeristiwaIo[] = [];
    const ada = new Set(m.deteksi.map((d) => d.id));
    for (const [id, t] of s.titikZona) {
      if (ada.has(id)) continue;
      s.hilang.push({ p: t.p, diag: t.diag, ms: m.waktuMs });
      s.titikZona.delete(id);
    }
    const batasHilang = m.waktuMs - this.o.sambungDetik * 1000;
    s.hilang = s.hilang.filter((h) => h.ms >= batasHilang);
    const tepiPx = this.o.tepiJarak * this.diagonal;
    for (const d of m.deteksi) {
      const p = titikAcuan(d.kotak, this.anchor);
      const umur = this.umur.get(d.id) ?? 0;
      const dk = Math.hypot(d.kotak[2] - d.kotak[0], d.kotak[3] - d.kotak[1]);
      if (!diZona.has(d.id)) {
        if (umur === 1) s.awalLuar.add(d.id);
        s.titikZona.delete(d.id);
        continue;
      }
      if (!s.masukSekali.has(d.id)) {
        if (
          umur === 1 &&
          this.o.lahirTepi &&
          this.diagonal > 0 &&
          this.dekatTepiMasuk(s, p, tepiPx)
        ) {
          const pendahulu = s.hilang.some((h) => jarak(p, h.p) <= 0.6 * Math.max(dk, h.diag));
          const tumpuk = m.deteksi.some(
            (x) =>
              x.id !== d.id &&
              diZona.has(x.id) &&
              (this.umur.get(x.id) ?? 0) >= UMUR_SAH &&
              (iouDua(d.kotak, x.kotak) >= OPSI_KUNCI_BAWAAN.iou ||
                ioaDua(d.kotak, x.kotak) >= OPSI_KUNCI_BAWAAN.ioa),
          );
          if (!pendahulu && !tumpuk) s.lahirTepi.add(d.id);
        }
        if (umur >= UMUR_SAH) {
          if (this.o.masukSisi && s.awalLuar.has(d.id))
            hasil.push({ zona: s.k.zona, arah: 'masuk', id: d.id, via: 'sisi' });
          else if (s.lahirTepi.has(d.id))
            hasil.push({ zona: s.k.zona, arah: 'masuk', id: d.id, via: 'tepi' });
        }
      }
      s.titikZona.set(d.id, { p, diag: dk });
    }
    return hasil;
  }

  /** (b)+(d): dasar + kontribusi track per jenis suara terbanyak; jenis yang negatif dinaikkan ke 0 (permanen). */
  private hitung(s: KeadaanKaki): Record<string, number> {
    const v = new Map(s.dasar);
    for (const [id, net] of s.kontrib) {
      const k = this.kelas(id);
      v.set(k, (v.get(k) ?? 0) + net);
    }
    const hasil: Record<string, number> = {};
    for (const [k, n] of v) {
      if (n < 0) s.dasar.set(k, (s.dasar.get(k) ?? 0) - n);
      else if (n > 0) hasil[k] = n;
    }
    return hasil;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Lapisan untuk pengelola live dan alat uji (satu tempat, supaya keduanya sama)
// ---------------------------------------------------------------------------------------------------------------

export interface OpsiLapis {
  lebar: number;
  tinggi: number;
  fpsEfektif: number;
  anchor?: 'bottom' | 'center';
  /**
   * true (bawaan, dedup nyala) = kotak terkunci disembunyikan dan kelas track yang diteruskan ke mesin = suara
   * terbanyak. false (DETEKSI_DEDUP=0, setara Python) = track diteruskan apa adanya; penghitung input-output tetap
   * berjalan (tidak mengubah angka setara Python).
   */
  aktif?: boolean;
  io?: Partial<OpsiAntreanIo>;
  kunci?: Partial<OpsiKunci>;
  /** Skala meter per NAMA zona antrean (T2); zona tanpa skala tidak punya `antreanMeter`. */
  skalaMeter?: Readonly<Record<string, readonly TitikSkala[]>>;
  /**
   * Kalibrasi kamera (T2c): penghitung ujung antrean (meter) per NAMA zona antrean dari `penghitungUjungKal`. Bila ada
   * (objek, bukan undefined), `skalaMeter` per zona DIABAIKAN untuk semua zona; zona tanpa penghitung -> null.
   */
  ujungMeterKal?: Readonly<Record<string, (pita: number, nPita: number) => number | null>>;
}

/**
 * Rangkaian per mesin: `sebelumMesin` (suara terbanyak + kotak terkunci) -> `MesinLalin.perbarui(tampil)` ->
 * `sesudahMesin` (penghitung input-output). Dibuat ulang bersama mesin (sumber tersambung ulang = nilai awal baru).
 */
export class LapisAntrean {
  readonly suara = new SuaraKelas();
  readonly kunci: PenyaringTerkunci;
  readonly io: AntreanIo;
  private readonly aktif: boolean;
  private readonly ukurKotak: readonly (readonly [string, PengukurAntreanKotak])[];
  private readonly skala: Readonly<Record<string, readonly TitikSkala[]>>;
  private readonly ujungKal: OpsiLapis['ujungMeterKal'];
  private nomor = 0;

  constructor(
    cfg: Pick<KonfigPython, 'zones'> & Partial<Pick<KonfigPython, 'lines'>>,
    garisMasuk: readonly GarisMasukPiksel[],
    o: OpsiLapis,
  ) {
    this.aktif = o.aktif ?? true;
    this.skala = o.skalaMeter ?? {};
    this.ujungKal = o.ujungMeterKal;
    const zona = cfg.zones
      .filter((z) => z.garis_henti !== undefined)
      .map((z) => {
        const gm = garisMasuk.find((g) => g.zona === z.name);
        const poligon: Titik[] = z.points.map((p) => [Math.trunc(p[0]), Math.trunc(p[1])] as const);
        const gh = cfg.lines?.find((l) => l.name === z.garis_henti);
        const berhenti = gh
          ? {
              a: [gh.a[0], gh.a[1]] as Titik,
              b: [gh.b[0], gh.b[1]] as Titik,
              tandaDari: tanda(
                sisi([gh.a[0], gh.a[1]], [gh.b[0], gh.b[1]], [gh.from[0], gh.from[1]]),
              ),
            }
          : undefined;
        return { nama: z.name, poligon, gm, berhenti };
      });
    this.ukurKotak = zona.flatMap((z) =>
      z.berhenti
        ? [
            [
              z.nama,
              new PengukurAntreanKotak(
                z.poligon,
                z.berhenti.a,
                z.berhenti.b,
                z.berhenti.tandaDari,
                {
                  anchor: o.anchor ?? 'bottom',
                },
              ),
            ] as const,
          ]
        : [],
    );
    this.kunci = new PenyaringTerkunci(
      zona.map((z) => ({
        nama: z.nama,
        poligon: z.poligon,
        ...(z.gm
          ? {
              garisMasuk: {
                a: [z.gm.a[0], z.gm.a[1]] as Titik,
                b: [z.gm.b[0], z.gm.b[1]] as Titik,
              },
            }
          : {}),
      })),
      {
        lebar: o.lebar,
        tinggi: o.tinggi,
        fpsEfektif: o.fpsEfektif,
        ...(o.anchor ? { anchor: o.anchor } : {}),
        opsi: { ...o.kunci, ...(this.aktif ? {} : { nyala: false }) },
      },
    );
    this.io = new AntreanIo(
      zona.map((z) => ({
        zona: z.nama,
        poligon: z.poligon,
        adaGarisMasuk: !!z.gm,
        ...(z.gm
          ? {
              garisMasuk: {
                a: [z.gm.a[0], z.gm.a[1]] as Titik,
                b: [z.gm.b[0], z.gm.b[1]] as Titik,
              },
            }
          : {}),
        ...(z.berhenti ? { garisBerhenti: z.berhenti } : {}),
      })),
      {
        diagonal: Math.hypot(o.lebar, o.tinggi),
        ...(o.anchor ? { anchor: o.anchor } : {}),
        ...(o.io ? { opsi: o.io } : {}),
        suara: this.suara,
      },
    );
  }

  /** Suara terbanyak (semua track) lalu pisahkan kotak terkunci. `tampil` = masukan mesin. */
  sebelumMesin<T extends TrackIo>(lacak: readonly T[]): { tampil: T[]; tersembunyi: T[] } {
    this.nomor++;
    const relabel = lacak.map((t) => {
      const k = this.suara.tambah(t.id, t.kelas, this.nomor);
      return this.aktif && k !== t.kelas ? { ...t, kelas: k } : t;
    });
    if (this.nomor % 300 === 0) this.suara.bersihkan(this.nomor, 600);
    return this.kunci.saring(relabel);
  }

  /** Terapkan fps terukur (jendela waktu kotak terkunci mengikuti laju frame sebenarnya). */
  aturFpsEfektif(fps: number): void {
    this.kunci.aturFpsEfektif(fps);
  }

  /** Antrean % dari kotak per zona antrean (tanpa latar). `tampil` = track yang diteruskan ke mesin. */
  antreanKotak(tampil: readonly TrackIo[]): Record<string, HasilAntreanKotak> {
    const kotak = tampil.map((t) => t.kotak);
    return Object.fromEntries(this.ukurKotak.map(([nama, u]) => [nama, u.ukur(kotak)] as const));
  }

  /**
   * Ujung antrean (meter) zona `nama` dari hasil `antreanKotak`: tepi jauh pita terakhir pada deretan pita terisi
   * berturut-turut dari garis berhenti (celah 1 pita ikut; definisi `pitaAntrean`) lewat skala meter zona itu.
   * Null bila zona tanpa skala atau tanpa hasil; 0 bila skala ada tetapi tidak ada antrean (pita 0). Dengan
   * kalibrasi kamera (`ujungMeterKal`) semua zona memakai homografi dan skala per zona tidak dipakai.
   */
  antreanMeter(nama: string, hasil: HasilAntreanKotak | undefined): number | null {
    if (!hasil) return null;
    // Kalibrasi kamera aktif: berlaku untuk semua zona, skala per kaki tidak dipakai.
    if (this.ujungKal) return this.ujungKal[nama]?.(hasil.pita, hasil.terisi.length) ?? null;
    return ujungAntreanMeter(this.skala[nama], hasil.pita, hasil.terisi.length);
  }

  sesudahMesin(
    waktuMs: number,
    tampil: readonly TrackIo[],
    peristiwa: readonly PeristiwaAntrean[],
    antreanPersen: Readonly<Record<string, number | null>>,
  ): Record<string, HasilKakiIo | null> {
    return this.io.perbarui({ waktuMs, deteksi: tampil, peristiwa, antreanPersen });
  }
}
