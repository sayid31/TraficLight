/**
 * Lapisan anti-kotak-ganda (26 Nov 2026): satu kendaraan kadang mendapat 2-3 kotak (kelas/ID berbeda) sehingga
 * terhitung lebih dari sekali. Logika murni (tanpa ONNX/Node), dipasang di DUA tempat:
 *   1. Pasca-NMS (`dedupDeteksi`), sebelum pelacak:
 *      a. penekanan ANTAR-KELAS kendaraan: dua kotak berkelas beda dengan IoU > `iouAntarKelas` = satu objek
 *         (NMS bawaan Ultralytics per kelas, jadi pasangan ini lolos); yang berskor tertinggi dipertahankan;
 *      b. penekanan kotak TERKANDUNG (kelas sama): IoA (irisan / luas kotak kecil) >= `ioaTerkandung` dan
 *         luas kecil / luas besar >= `rasioLuasMin` (mis. motor+pengendara vs motor saja). Skor tertinggi menang.
 *         Antar-kelas yang terkandung (mis. motor kecil di dalam kotak mobil) TIDAK ditekan: bisa kendaraan nyata
 *         yang tertutup sebagian.
 *   2. Pasca-pelacak (`PenyambungTrack`):
 *      c. track GANDA: dua track aktif pada objek yang sama (IoU > `iouGanda`, atau terkandung seperti b) = yang
 *         lebih muda tidak dikeluarkan pada frame itu;
 *      d. PENYAMBUNGAN ID: track baru yang muncul dekat track yang baru hilang (<= `jedaMaks` frame, kelas sama
 *         atau kompatibel, jarak pusat <= `jarakMaks` x diagonal kotak lama, ukuran mirip) memakai ID lama, supaya
 *         riwayat lintas garis dan "menunggu" tidak mulai ulang.
 * Bisa dimatikan (env `DETEKSI_DEDUP=0` di pengelola) supaya jalur tetap setara Python (uji kesetaraan 3e).
 * BATASAN: aturan geometris, bukan pengenalan objek. Dua kendaraan yang benar-benar berimpit rapat bisa ikut
 * ditekan/disambung; tanpa hitungan manual efeknya hanya diukur tidak langsung (jumlah pasangan ganda).
 */
import type { Kotak } from './geometri';

export interface KotakBerkelas {
  kotak: Kotak;
  skor: number;
  kelas: string;
}

export interface OpsiDedup {
  iouAntarKelas: number;
  ioaTerkandung: number;
  rasioLuasMin: number;
}

export const OPSI_DEDUP_BAWAAN: Readonly<OpsiDedup> = {
  iouAntarKelas: 0.5,
  ioaTerkandung: 0.8,
  rasioLuasMin: 0.3,
};

const luas = (k: Kotak) => Math.max(0, k[2] - k[0]) * Math.max(0, k[3] - k[1]);

function irisan(a: Kotak, b: Kotak): number {
  const iw = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const ih = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return iw > 0 && ih > 0 ? iw * ih : 0;
}

export function iouDua(a: Kotak, b: Kotak): number {
  const i = irisan(a, b);
  if (i <= 0) return 0;
  const u = luas(a) + luas(b) - i;
  return u > 0 ? i / u : 0;
}

/** Irisan dibagi luas kotak yang LEBIH KECIL (1 = kotak kecil seluruhnya di dalam kotak besar). */
export function ioaDua(a: Kotak, b: Kotak): number {
  const i = irisan(a, b);
  if (i <= 0) return 0;
  const m = Math.min(luas(a), luas(b));
  return m > 0 ? i / m : 0;
}

/** Luas kecil / luas besar (0..1). */
export function rasioLuas(a: Kotak, b: Kotak): number {
  const la = luas(a);
  const lb = luas(b);
  const besar = Math.max(la, lb);
  return besar > 0 ? Math.min(la, lb) / besar : 0;
}

export type JenisGanda = 'antarKelas' | 'terkandung' | null;

/**
 * Jenis pasangan ganda pasca-NMS: `antarKelas` (kelas beda, IoU > ambang), `terkandung` (kelas sama, IoA >= ambang
 * dan rasio luas >= ambang), atau null. Kelas sama dengan IoU > ambang juga dianggap `terkandung` (biasanya sudah
 * dibuang NMS; dipakai agar fungsi idempoten).
 */
export function jenisGanda(
  a: KotakBerkelas,
  b: KotakBerkelas,
  o: OpsiDedup = OPSI_DEDUP_BAWAAN,
): JenisGanda {
  if (a.kelas !== b.kelas) return iouDua(a.kotak, b.kotak) > o.iouAntarKelas ? 'antarKelas' : null;
  if (iouDua(a.kotak, b.kotak) > o.iouAntarKelas) return 'terkandung';
  return ioaDua(a.kotak, b.kotak) >= o.ioaTerkandung &&
    rasioLuas(a.kotak, b.kotak) >= o.rasioLuasMin
    ? 'terkandung'
    : null;
}

export interface HasilDedup<T> {
  simpan: T[];
  antarKelas: number;
  terkandung: number;
}

/**
 * Kotak "gabungan": kotak yang memuat >= 2 kotak lebih kecil berkelas sama (terkandung) yang satu sama lain BUKAN
 * ganda, mis. satu kotak motor menutupi dua motor berdampingan. Kotak seperti ini dibuang lebih dulu (bukan
 * kotak-kotak kecilnya), supaya kendaraan unik tidak ikut hilang.
 */
function kotakGabungan<T extends KotakBerkelas>(dets: readonly T[], o: OpsiDedup): Set<T> {
  const hasil = new Set<T>();
  for (const besar of dets) {
    const lb = luas(besar.kotak);
    const isi = dets.filter(
      (k) =>
        k !== besar &&
        k.kelas === besar.kelas &&
        luas(k.kotak) < lb &&
        jenisGanda(besar, k, o) === 'terkandung' &&
        iouDua(besar.kotak, k.kotak) <= o.iouAntarKelas,
    );
    let lepas = false;
    for (let i = 0; i < isi.length && !lepas; i++)
      for (let j = i + 1; j < isi.length; j++)
        if (jenisGanda(isi[i] as T, isi[j] as T, o) === null) {
          lepas = true;
          break;
        }
    if (lepas) hasil.add(besar);
  }
  return hasil;
}

/**
 * Penekanan rakus urut skor menurun (stabil): kotak yang ganda dengan kotak yang sudah disimpan dibuang. Kotak
 * gabungan (lihat `kotakGabungan`) dibuang lebih dulu dan dihitung sebagai `terkandung`.
 */
export function dedupDeteksi<T extends KotakBerkelas>(
  dets: readonly T[],
  o: OpsiDedup = OPSI_DEDUP_BAWAAN,
): HasilDedup<T> {
  const gabungan = kotakGabungan(dets, o);
  const urut = dets
    .map((d, i) => ({ d, i }))
    .filter((x) => !gabungan.has(x.d))
    .sort((a, b) => b.d.skor - a.d.skor || a.i - b.i)
    .map((x) => x.d);
  const simpan: T[] = [];
  let antarKelas = 0;
  let terkandung = gabungan.size;
  for (const d of urut) {
    let jenis: JenisGanda = null;
    for (const s of simpan) {
      jenis = jenisGanda(s, d, o);
      if (jenis) break;
    }
    if (jenis === 'antarKelas') antarKelas++;
    else if (jenis === 'terkandung') terkandung++;
    else simpan.push(d);
  }
  return { simpan, antarKelas, terkandung };
}

/** Jumlah pasangan ganda per jenis dalam satu frame (diagnostik; tanpa membuang apa pun). */
export function hitungPasanganGanda(
  dets: readonly KotakBerkelas[],
  o: OpsiDedup = OPSI_DEDUP_BAWAAN,
): { antarKelas: number; terkandung: number; terkandungAntarKelas: number } {
  let antarKelas = 0;
  let terkandung = 0;
  let terkandungAntarKelas = 0;
  for (let i = 0; i < dets.length; i++)
    for (let j = i + 1; j < dets.length; j++) {
      const a = dets[i] as KotakBerkelas;
      const b = dets[j] as KotakBerkelas;
      const jenis = jenisGanda(a, b, o);
      if (jenis === 'antarKelas') antarKelas++;
      else if (jenis === 'terkandung') terkandung++;
      else if (
        a.kelas !== b.kelas &&
        ioaDua(a.kotak, b.kotak) >= o.ioaTerkandung &&
        rasioLuas(a.kotak, b.kotak) >= o.rasioLuasMin
      )
        terkandungAntarKelas++;
    }
  return { antarKelas, terkandung, terkandungAntarKelas };
}

// ---------------------------------------------------------------------------------------------------------
// Pasca-pelacak
// ---------------------------------------------------------------------------------------------------------

export interface TrackMasuk {
  id: number;
  kotak: Kotak;
  skor: number;
  kelas: string;
  umur: number;
}

export interface OpsiPenyambung {
  /** Dua track aktif dengan IoU > ini = objek sama (kelas apa pun). */
  iouGanda: number;
  /** Atau terkandung (kelas sama): IoA >= ini dan rasio luas >= `rasioLuasMin`. */
  ioaGanda: number;
  rasioLuasMin: number;
  /** Track yang hilang paling lama sekian frame (nomor frame pelacak) masih boleh disambung. */
  jedaMaks: number;
  /** Jarak pusat maksimum, kelipatan diagonal kotak terakhir track lama. */
  jarakMaks: number;
  /** Rasio luas kotak baru / kotak lama harus di antara 1/x dan x. */
  rasioUkuranMaks: number;
}

export const OPSI_PENYAMBUNG_BAWAAN: Readonly<OpsiPenyambung> = {
  iouGanda: 0.6,
  ioaGanda: 0.8,
  rasioLuasMin: 0.3,
  jedaMaks: 10,
  jarakMaks: 0.6,
  rasioUkuranMaks: 2.5,
};

const KELAS_BESAR: ReadonlySet<string> = new Set(['mobil', 'bus', 'truk']);

/** Kelas boleh disambung: sama, atau sama-sama kendaraan besar (mobil/bus/truk sering tertukar). */
export function kelasKompatibel(a: string, b: string): boolean {
  return a === b || (KELAS_BESAR.has(a) && KELAS_BESAR.has(b));
}

interface Stabil {
  id: number;
  kotak: Kotak;
  kelas: string;
  frameMulai: number;
  frameTerakhir: number;
  /** ID pelacak yang terakhir memakai ID stabil ini. */
  pemilik: number;
}

export interface StatistikPenyambung {
  /** Track pelacak yang tidak dikeluarkan karena ganda dengan track lebih tua (jumlah kejadian per frame). */
  gandaDitekan: number;
  /** Track pelacak baru yang memakai ID lama. */
  disambung: number;
  /** ID stabil baru yang dibuat. */
  idBaru: number;
}

const pusat = (k: Kotak): [number, number] => [(k[0] + k[2]) / 2, (k[1] + k[3]) / 2];
const diagonal = (k: Kotak) => Math.hypot(k[2] - k[0], k[3] - k[1]);

/**
 * Pemeta ID pelacak -> ID stabil + penekan track ganda. Deterministik; `frame` harus naik (nomor frame yang sama
 * dengan yang diberikan ke pelacak). Keluaran urut ID stabil.
 */
export class PenyambungTrack {
  readonly opsi: OpsiPenyambung;
  private readonly peta = new Map<number, number>();
  private readonly terakhirMentah = new Map<number, number>();
  private readonly stabil = new Map<number, Stabil>();
  private idBerikut = 1;
  readonly statistik: StatistikPenyambung = { gandaDitekan: 0, disambung: 0, idBaru: 0 };

  constructor(opsi: Partial<OpsiPenyambung> = {}) {
    this.opsi = { ...OPSI_PENYAMBUNG_BAWAAN, ...opsi };
  }

  private ganda(a: TrackMasuk, b: TrackMasuk): boolean {
    const o = this.opsi;
    if (iouDua(a.kotak, b.kotak) > o.iouGanda) return true;
    return (
      a.kelas === b.kelas &&
      ioaDua(a.kotak, b.kotak) >= o.ioaGanda &&
      rasioLuas(a.kotak, b.kotak) >= o.rasioLuasMin
    );
  }

  private cariSambungan(t: TrackMasuk, frame: number, dipakai: ReadonlySet<number>): Stabil | null {
    const o = this.opsi;
    let terbaik: Stabil | null = null;
    let jarakTerbaik = Number.POSITIVE_INFINITY;
    const [cx, cy] = pusat(t.kotak);
    const lt = luas(t.kotak);
    for (const s of this.stabil.values()) {
      if (dipakai.has(s.id)) continue;
      const jeda = frame - s.frameTerakhir;
      if (jeda < 1 || jeda > o.jedaMaks) continue;
      if (!kelasKompatibel(s.kelas, t.kelas)) continue;
      const ls = luas(s.kotak);
      if (!(ls > 0 && lt > 0)) continue;
      const r = lt / ls;
      if (r > o.rasioUkuranMaks || r < 1 / o.rasioUkuranMaks) continue;
      const [sx, sy] = pusat(s.kotak);
      const d = Math.hypot(cx - sx, cy - sy);
      if (d > o.jarakMaks * diagonal(s.kotak)) continue;
      if (d < jarakTerbaik || (d === jarakTerbaik && terbaik && s.id < terbaik.id)) {
        terbaik = s;
        jarakTerbaik = d;
      }
    }
    return terbaik;
  }

  perbarui(tracks: readonly TrackMasuk[], frame: number): TrackMasuk[] {
    // c. Ganda: yang lebih tua (umur lebih besar, lalu id lebih kecil) dipertahankan.
    const urut = [...tracks].sort((a, b) => b.umur - a.umur || a.id - b.id);
    const lolos: TrackMasuk[] = [];
    for (const t of urut) {
      if (lolos.some((s) => this.ganda(s, t))) {
        this.statistik.gandaDitekan++;
        continue;
      }
      lolos.push(t);
    }
    // ID yang sudah dikenal dulu, baru track baru (supaya track baru tidak merebut ID yang masih hidup).
    const dikenal = lolos.filter((t) => this.peta.has(t.id));
    const baru = lolos.filter((t) => !this.peta.has(t.id));
    const dipakai = new Set<number>();
    const keluar: TrackMasuk[] = [];
    const pakai = (t: TrackMasuk, s: Stabil) => {
      dipakai.add(s.id);
      this.peta.set(t.id, s.id);
      this.terakhirMentah.set(t.id, frame);
      s.kotak = t.kotak;
      s.kelas = t.kelas;
      s.frameTerakhir = frame;
      s.pemilik = t.id;
      keluar.push({ ...t, id: s.id, umur: frame - s.frameMulai + 1 });
    };
    const buatBaru = (t: TrackMasuk): Stabil => {
      const s: Stabil = {
        id: this.idBerikut++,
        kotak: t.kotak,
        kelas: t.kelas,
        frameMulai: frame - Math.max(1, t.umur) + 1,
        frameTerakhir: frame,
        pemilik: t.id,
      };
      this.stabil.set(s.id, s);
      this.statistik.idBaru++;
      return s;
    };
    for (const t of dikenal) {
      const s = this.stabil.get(this.peta.get(t.id) as number);
      // ID stabil sudah dipakai track lain pada frame ini (atau sudah dilupakan): beri ID baru.
      pakai(t, s && !dipakai.has(s.id) ? s : buatBaru(t));
    }
    for (const t of baru) {
      const s = this.cariSambungan(t, frame, dipakai);
      if (s) {
        this.statistik.disambung++;
        pakai(t, s);
      } else pakai(t, buatBaru(t));
    }
    // Pembersihan: ID stabil yang lama tidak terlihat dan pemetaan pelacak yang lama tidak muncul.
    const batas = Math.max(this.opsi.jedaMaks, 1) * 20;
    for (const [id, s] of this.stabil) if (frame - s.frameTerakhir > batas) this.stabil.delete(id);
    for (const [m, f] of this.terakhirMentah)
      if (frame - f > batas) {
        this.terakhirMentah.delete(m);
        this.peta.delete(m);
      }
    return keluar.sort((a, b) => a.id - b.id);
  }
}

/** Baca `DETEKSI_DEDUP`: kosong/1/ya/true/on = nyala (bawaan); 0/tidak/false/off = mati. Lainnya = galat. */
export function dedupDariEnv(nilai: string | undefined): boolean {
  const v = (nilai ?? '').trim().toLowerCase();
  if (v === '' || v === '1' || v === 'ya' || v === 'true' || v === 'on') return true;
  if (v === '0' || v === 'tidak' || v === 'false' || v === 'off') return false;
  throw new Error(`DETEKSI_DEDUP tidak dikenal: "${v.slice(0, 20)}" (pakai 1 atau 0)`);
}
