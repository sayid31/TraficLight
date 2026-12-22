/**
 * Alat "mistar" (T2b plan tingkat macet): logika murni (tanpa React/Konva/DOM, diuji `bun test`), dipakai editor
 * penanda dan video langsung.
 *
 * SUMBU PITA (sama dengan `PengukurAntreanKotak`, `server/lalin/antrean-kotak.ts`): jarak TEGAK LURUS dari garis
 * berhenti (garis tak hingga) ke arah sisi `dari` (sisi datangnya kendaraan), dihitung dalam PIKSEL, dibagi jarak
 * terjauh sudut zona antrean. Jadi pita 0 = garis berhenti, pita 1 = sudut zona terjauh. Klik di kanvas diproyeksikan
 * ke sumbu itu; garis jarak = potongan zona sejajar garis berhenti (di layar, jadi di perspektif kuat garis jalan
 * sebenarnya tidak selalu sejajar: perkiraan).
 *
 * BATASAN: zona nonkonveks (mis. berbentuk L/U) bisa terpotong di lebih dari dua titik per pita; potongan memakai
 * titik terjauh kiri dan kanan sehingga pita di cekungan tergambar menutupi celah (perkiraan). Zona yang tidak
 * menempel garis berhenti: pita di celah (pita < `pitaMin`) tidak digambar, label meter tetap meter sebenarnya.
 *
 * Koordinat masukan/keluaran norm 0..1 terhadap frame; `ukuran` (piksel frame acuan atau frame video) dipakai agar
 * jarak tegak lurus benar pada frame tidak persegi.
 */
import type { Kaki, KonfigKamera } from '@server/lalin/konfig';
import { buatPemeta, skalaSah, type TitikSkala } from '@server/lalin/skala';
import {
  type AmbangTingkat,
  type TingkatKode,
  tingkatDariMeter,
} from '@server/lalin/tingkat-meter';

type P = readonly [number, number];
export type UkuranFrame = { lebar: number; tinggi: number };

/** Jarak antar garis jarak (m). */
export const LANGKAH_JARAK_M = 10;
/** Tombol cepat "+10 m". */
export const LANGKAH_CEPAT_M = 10;
/** Pita terkecil sebuah titik acuan (di bawahnya dianggap di garis berhenti) dan jarak minimum antar titik. */
export const PITA_MIN_ACUAN = 0.01;

export interface GeometriKaki {
  /** Titik zona antrean (norm). */
  zona: readonly P[];
  garis: { a: P; b: P; dari: P };
}

export interface Sumbu {
  /** Garis berhenti titik a (piksel), arah sepanjang garis (satuan), normal ke sisi `dari` (satuan). */
  ax: number;
  ay: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  /** Jarak terjauh sudut zona dari garis berhenti (piksel). */
  span: number;
  /** Pita terdekat yang masih memotong zona (> 0 bila zona tidak menempel garis berhenti). */
  pitaMin: number;
  zona: readonly (readonly [number, number])[];
  ukuran: UkuranFrame;
}

/** Sumbu pita sebuah kaki; null bila garis berhenti nol panjang, `dari` di garis, atau zona tak punya jarak. */
export function buatSumbu(g: GeometriKaki, ukuran: UkuranFrame): Sumbu | null {
  const px = (p: P): [number, number] => [p[0] * ukuran.lebar, p[1] * ukuran.tinggi];
  const [ax, ay] = px(g.garis.a);
  const [bx, by] = px(g.garis.b);
  const [dx, dy] = px(g.garis.dari);
  const panjang = Math.hypot(bx - ax, by - ay);
  if (!(panjang > 1e-9)) return null;
  const tx = (bx - ax) / panjang;
  const ty = (by - ay) / panjang;
  let nx = -ty;
  let ny = tx;
  const sisiDari = (dx - ax) * nx + (dy - ay) * ny;
  if (!(Math.abs(sisiDari) > 1e-9)) return null;
  if (sisiDari < 0) {
    nx = -nx;
    ny = -ny;
  }
  const zona = g.zona.map(px);
  let span = 0;
  let dekat = Number.POSITIVE_INFINITY;
  for (const [x, y] of zona) {
    const d = (x - ax) * nx + (y - ay) * ny;
    span = Math.max(span, d);
    dekat = Math.min(dekat, d);
  }
  if (!(span > 1e-9)) return null;
  return { ax, ay, tx, ty, nx, ny, span, pitaMin: Math.max(0, dekat) / span, zona, ukuran };
}

/** Proyeksikan titik norm ke sumbu: pita 0..1 (sisi garis berhenti yang salah = 0). */
export function pitaDariTitik(s: Sumbu, p: P): number {
  const x = p[0] * s.ukuran.lebar;
  const y = p[1] * s.ukuran.tinggi;
  const d = ((x - s.ax) * s.nx + (y - s.ay) * s.ny) / s.span;
  return d > 0 ? (d < 1 ? d : 1) : 0;
}

/** Potongan zona pada pita tertentu (sejajar garis berhenti): dua ujung (norm), atau null bila tak ada. */
export function potonganPita(s: Sumbu, pita: number): [P, P] | null {
  const D = pita * s.span;
  const titik: { u: number; x: number; y: number }[] = [];
  const dari = (x: number, y: number) => ({
    u: (x - s.ax) * s.tx + (y - s.ay) * s.ty,
    x,
    y,
  });
  const d = (q: readonly [number, number]) => (q[0] - s.ax) * s.nx + (q[1] - s.ay) * s.ny;
  for (let i = 0; i < s.zona.length; i++) {
    const p = s.zona[i] as readonly [number, number];
    const q = s.zona[(i + 1) % s.zona.length] as readonly [number, number];
    const dp = d(p);
    const dq = d(q);
    if (Math.abs(dp - D) < 1e-9) titik.push(dari(p[0], p[1]));
    if ((dp - D) * (dq - D) < 0) {
      const t = (D - dp) / (dq - dp);
      titik.push(dari(p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])));
    }
  }
  if (titik.length === 0) return null;
  let min = titik[0] as (typeof titik)[number];
  let maks = min;
  for (const t of titik) {
    if (t.u < min.u) min = t;
    if (t.u > maks.u) maks = t;
  }
  const norm = (t: { x: number; y: number }): P => [t.x / s.ukuran.lebar, t.y / s.ukuran.tinggi];
  return [norm(min), norm(maks)];
}

// --- rencana gambar -----------------------------------------------------------------------------------------

export interface BagianPita {
  dariM: number;
  keM: number;
  tingkat: TingkatKode;
  /** Di luar titik acuan terjauh: perkiraan (digambar putus-putus). */
  perkiraan: boolean;
  /** Empat sudut (norm): ujung dekat a, ujung dekat b, ujung jauh b, ujung jauh a. */
  sudut: [P, P, P, P];
}

export interface GarisJarak {
  meter: number;
  label: string;
  perkiraan: boolean;
  a: P;
  b: P;
}

export interface TitikAcuanGambar {
  meter: number;
  pita: number;
  a: P;
  b: P;
}

export interface RencanaMistar {
  mode: 'linear' | 'proyektif';
  kualitas: 'baik' | 'kasar';
  /** Meter di ujung zona (perkiraan bila titik acuan terjauh belum di tepi zona). */
  ujungM: number;
  bagian: BagianPita[];
  garis: GarisJarak[];
  acuan: TitikAcuanGambar[];
}

const EPS = 1e-6;
const bulat6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Label meter jarang (T4): tiap 10 m sampai 50 m, lalu tiap 50 m. Garis pembagi tetap tiap pita. */
export function labelMeterTampil(meter: number): boolean {
  const m = Math.round(meter * 1e3) / 1e3;
  return m <= 50 ? m % 10 === 0 : m % 50 === 0;
}

/** Ukuran huruf label pita (piksel layar): mengecil mengikuti perspektif, dijepit ke rentang ini. */
export const FONT_LABEL_MIN_PX = 9;
export const FONT_LABEL_MAKS_PX = 14;
/** Jarak minimum antar label di layar (piksel); lebih dekat dari ini label yang lebih jauh disembunyikan. */
export const JARAK_LABEL_MIN_PX = 14;

export interface LabelPita {
  meter: number;
  /** Titik tengah garis pita di layar (satuan `ukuran`); teks berpusat di sini. */
  x: number;
  y: number;
  /** Ukuran huruf (satuan `ukuran`), mengikuti tinggi band di layar. */
  font: number;
}

/** Titik tengah garis pita (tengah antara tepi kiri dan kanan zona), dalam piksel `ukuran`. */
export function jangkarLabel(j: { a: P; b: P }, ukuran: UkuranFrame): [number, number] {
  return [((j.a[0] + j.b[0]) / 2) * ukuran.lebar, ((j.a[1] + j.b[1]) / 2) * ukuran.tinggi];
}

/** Ukuran huruf dari tinggi band di layar (dua garis bertetangga): 0,7 x tinggi, dijepit `min`..`maks`. */
export function ukuranHurufPerspektif(
  tinggiBand: number,
  min: number = FONT_LABEL_MIN_PX,
  maks: number = FONT_LABEL_MAKS_PX,
): number {
  const f = Number.isFinite(tinggiBand) ? tinggiBand * 0.7 : min;
  return Math.min(maks, Math.max(min, f));
}

/**
 * Label yang boleh digambar: lolos `labelMeterTampil`, berpusat di titik tengah garisnya, ukuran huruf menurut tinggi
 * band, dan tidak berdekatan dengan label terakhir yang tampil (jarak layar < `minPx`; dekat cakrawala garis
 * merapat). `garis` diurut dari dekat ke jauh; `ukuran` mengubah norm ke piksel layar; `min`/`maks` menjepit huruf.
 */
export function rencanaLabelPita(
  garis: readonly { meter: number; a: P; b: P }[],
  ukuran: UkuranFrame,
  minPx: number,
  min: number = FONT_LABEL_MIN_PX,
  maks: number = FONT_LABEL_MAKS_PX,
): LabelPita[] {
  const pusat = garis.map((j) => jangkarLabel(j, ukuran));
  const hasil: LabelPita[] = [];
  let terakhir: [number, number] | null = null;
  for (let i = 0; i < garis.length; i++) {
    const j = garis[i] as (typeof garis)[number];
    if (!labelMeterTampil(j.meter)) continue;
    const [x, y] = pusat[i] as [number, number];
    if (terakhir && Math.hypot(x - terakhir[0], y - terakhir[1]) < minPx) continue;
    const t = pusat[i > 0 ? i - 1 : i + 1];
    const tinggiBand = t ? Math.hypot(x - t[0], y - t[1]) : min;
    hasil.push({ meter: j.meter, x, y, font: ukuranHurufPerspektif(tinggiBand, min, maks) });
    terakhir = [x, y];
  }
  return hasil;
}

/**
 * Rencana gambar pita berwarna tingkat: tepi bagian = kelipatan `langkahM`, ambang tingkat, dan titik acuan terjauh
 * (supaya warna tidak bercampur dan batas "perkiraan" jelas). Null bila skala tak sah atau sumbu tak ada.
 */
export function rencanaMistar(
  g: GeometriKaki,
  skala: readonly TitikSkala[] | undefined,
  ambang: AmbangTingkat,
  ukuran: UkuranFrame,
  langkahM: number = LANGKAH_JARAK_M,
): RencanaMistar | null {
  if (!skala || !skalaSah(skala) || !(langkahM >= 1)) return null;
  const s = buatSumbu(g, ukuran);
  if (!s) return null;
  const pemeta = buatPemeta(skala);
  const ujungM = pemeta.pitaKeMeter(1);
  const terjauh = skala[skala.length - 1] as TitikSkala;
  const adaPerkiraan = terjauh.pita < 1;

  const tepi = new Set<number>([0, bulat6(ujungM)]);
  for (let m = langkahM; m < ujungM - EPS; m += langkahM) tepi.add(bulat6(m));
  for (const a of ambang) if (a > EPS && a < ujungM - EPS) tepi.add(bulat6(a));
  if (adaPerkiraan && terjauh.meter < ujungM - EPS) tepi.add(bulat6(terjauh.meter));
  const urut = [...tepi].sort((a, b) => a - b);

  const bagian: BagianPita[] = [];
  for (let i = 1; i < urut.length; i++) {
    const dariM = urut[i - 1] as number;
    const keM = urut[i] as number;
    // Zona yang tidak menempel garis berhenti: bagian di celah (pita < pitaMin) tidak digambar, awal dijepit.
    const lo = Math.max(pemeta.meterKePita(dariM), s.pitaMin);
    const hi = Math.max(pemeta.meterKePita(keM), s.pitaMin);
    if (hi - lo < 1e-9) continue;
    const c1 = potonganPita(s, lo);
    const c2 = potonganPita(s, hi);
    if (!c1 || !c2) continue;
    bagian.push({
      dariM,
      keM,
      tingkat: tingkatDariMeter(dariM + EPS, ambang),
      perkiraan: adaPerkiraan && dariM >= terjauh.meter - EPS,
      sudut: [c1[0], c1[1], c2[1], c2[0]],
    });
  }
  const garis: GarisJarak[] = [];
  for (let m = langkahM; m < ujungM + EPS; m += langkahM) {
    const pitaGaris = pemeta.meterKePita(m);
    if (pitaGaris < s.pitaMin - 1e-9) continue; // di celah antara garis berhenti dan zona: tak ada yang digambar
    const c = potonganPita(s, pitaGaris);
    if (!c) continue;
    garis.push({
      meter: m,
      label: `${bulat6(m)} m`,
      perkiraan: adaPerkiraan && m > terjauh.meter + EPS,
      a: c[0],
      b: c[1],
    });
  }
  const acuan: TitikAcuanGambar[] = [];
  for (const t of skala.slice(1)) {
    const c = potonganPita(s, t.pita);
    if (c) acuan.push({ meter: t.meter, pita: t.pita, a: c[0], b: c[1] });
  }
  return { mode: pemeta.mode, kualitas: pemeta.kualitas, ujungM, bagian, garis, acuan };
}

// --- penyuntingan titik acuan (daftar `skalaMeter`) ---------------------------------------------------------

export type HasilSunting = { skala: TitikSkala[] } | { galat: string };

const bulat1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Tambah titik acuan di pita hasil klik. Meter awal: di antara dua titik = interpolasi (dibulatkan 0,1 m), di luar
 * titik terjauh = meter terjauh + `LANGKAH_CEPAT_M` (pengguna lalu mengisi jarak sebenarnya). Titik (0, 0) otomatis.
 */
export function tambahAcuan(
  skala: readonly TitikSkala[] | undefined,
  pitaKlik: number,
): HasilSunting {
  const pita = Math.round(pitaKlik * 1000) / 1000;
  if (!(pita >= PITA_MIN_ACUAN))
    return { galat: 'Klik di jalan, di atas garis berhenti (di dalam zona antrean).' };
  const dasar: TitikSkala[] =
    skala && skala.length >= 2 ? skala.map((t) => ({ ...t })) : [{ pita: 0, meter: 0 }];
  if (dasar.some((t) => Math.abs(t.pita - pita) < PITA_MIN_ACUAN))
    return { galat: 'Sudah ada titik acuan di posisi ini. Geser sedikit atau hapus titik lama.' };
  const berikut = dasar.find((t) => t.pita > pita);
  const sebelum = [...dasar].reverse().find((t) => t.pita < pita) as TitikSkala;
  let meter: number;
  if (berikut) {
    const tengah = skalaSah(dasar)
      ? buatPemeta(dasar).pitaKeMeter(pita)
      : (sebelum.meter + berikut.meter) / 2;
    meter = Math.min(berikut.meter - 0.1, Math.max(sebelum.meter + 0.1, bulat1(tengah)));
    if (!(meter > sebelum.meter && meter < berikut.meter))
      return { galat: 'Jarak antar titik acuan terlalu rapat untuk menyisipkan titik di sini.' };
  } else {
    meter = bulat1(sebelum.meter + LANGKAH_CEPAT_M);
  }
  const hasil = [...dasar, { pita, meter }].sort((a, b) => a.pita - b.pita);
  return { skala: hasil };
}

/** Ganti meter titik acuan ke-`indeks` (indeks skala; 0 = garis berhenti tidak bisa diubah). */
export function ubahMeterAcuan(
  skala: readonly TitikSkala[],
  indeks: number,
  meter: number,
): HasilSunting {
  if (indeks < 1 || indeks >= skala.length) return { galat: 'Titik acuan tidak ditemukan.' };
  if (!Number.isFinite(meter)) return { galat: 'Jarak harus berupa angka.' };
  return {
    skala: skala.map((t, i) => (i === indeks ? { pita: t.pita, meter: bulat1(meter) } : { ...t })),
  };
}

/** Hapus titik acuan; sisa kurang dari dua titik berarti skala dihapus (null). */
export function hapusAcuan(skala: readonly TitikSkala[], indeks: number): TitikSkala[] | null {
  const sisa = skala.filter((_, i) => i !== indeks).map((t) => ({ ...t }));
  return indeks >= 1 && sisa.length >= 2 ? sisa : null;
}

// --- kaki dan klik ---------------------------------------------------------------------------------------

/** Geometri sebuah kaki untuk sumbu pita. */
export function geometriDariKaki(k: Kaki): GeometriKaki {
  return {
    zona: k.zonaAntrean.titik,
    garis: { a: k.garisBerhenti.a, b: k.garisBerhenti.b, dari: k.garisBerhenti.dari },
  };
}

/** Klik di kanvas (norm) saat mistar kaki `kakiId` aktif: skala baru (titik acuan ditambah) atau pesan galat. */
export function klikMistar(konfig: KonfigKamera, kakiId: string, titik: P): HasilSunting {
  const k = konfig.kaki.find((x) => x.id === kakiId);
  if (!k) return { galat: 'Kaki tidak ditemukan.' };
  const sumbu = buatSumbu(geometriDariKaki(k), konfig.ukuranAcuan);
  if (!sumbu) return { galat: 'Garis berhenti atau zona antrean kaki ini belum sah untuk diukur.' };
  return tambahAcuan(k.skalaMeter, pitaDariTitik(sumbu, titik));
}
