/** Agregasi hitungan per menit dan penentu kapan berhenti untuk hitung antrean (murni, diuji). */
import { perJenisKosong } from './kejadian';
import {
  JENIS,
  type Jenis,
  type Kejadian,
  type PerJenis,
  type SampelAntre,
  TIPE,
  type TipeKejadian,
} from './tipe';

export const DETIK_ANTRE = 30;

/** Detik tujuan seek tepat untuk sampel antre menit `m`. */
export const waktuAntre = (m: number) => m * 60 + DETIK_ANTRE;

export type Hitungan = Record<TipeKejadian, Record<Jenis, number>>;

export const hitunganKosong = (): Hitungan => ({
  masuk: perJenisKosong(),
  masuk_sisi: perJenisKosong(),
  keluar: perJenisKosong(),
});

export const menitDari = (t: number): number => Math.max(0, Math.floor(t / 60));

export function hitung(kejadian: readonly Kejadian[], menit?: number): Hitungan {
  const h = hitunganKosong();
  for (const k of kejadian) {
    if (menit !== undefined && menitDari(k.t) !== menit) continue;
    h[k.tipe][k.jenis] += 1;
  }
  return h;
}

export const jumlahTipe = (h: Hitungan, tipe: TipeKejadian): number =>
  JENIS.reduce((j, x) => j + h[tipe][x], 0);

export const jumlahSemua = (h: Hitungan): number => TIPE.reduce((j, t) => j + jumlahTipe(h, t), 0);

/**
 * Antre turunan satu menit: per jenis max(0, awal + sum(masuk + masuk_sisi) - sum(keluar)) untuk kejadian dengan
 * t <= `t30`. Definisi sama dengan mesin (semua kendaraan di zona antrean pada detik ke-30), BUKAN hanya yang berhenti.
 */
export function antreTurunan(kejadian: readonly Kejadian[], awal: PerJenis, t30: number): PerJenis {
  const bersih = perJenisKosong();
  for (const j of JENIS) bersih[j] = awal[j] ?? 0;
  for (const k of kejadian) {
    if (k.t > t30) continue;
    bersih[k.jenis] += k.tipe === 'keluar' ? -1 : 1;
  }
  for (const j of JENIS) bersih[j] = Math.max(0, bersih[j]);
  return bersih;
}

/**
 * Sampel antre otomatis untuk tiap menit m dengan t30 = m*60+30 <= `batas` (waktu terjauh yang sudah ditonton) dan
 * di dalam durasi. Menit yang punya sampel manual (`menitManual`) dilewati: nilai manual tidak pernah ditimpa.
 */
export function turunkanSampel(
  kejadian: readonly Kejadian[],
  awal: PerJenis | null,
  batas: number,
  durasi: number,
  menitManual: ReadonlySet<number>,
): SampelAntre[] {
  if (!awal) return [];
  const hasil: SampelAntre[] = [];
  for (let m = 0; ; m++) {
    const t30 = waktuAntre(m);
    if (t30 > batas || t30 >= durasi) break;
    if (menitManual.has(m)) continue;
    hasil.push({ menit: m, t: t30, perJenis: antreTurunan(kejadian, awal, t30), otomatis: true });
  }
  return hasil;
}

export const jumlahMenit = (durasi: number): number => Math.max(1, Math.ceil(durasi / 60));

export const sampelMenit = (sampel: readonly SampelAntre[], m: number) =>
  sampel.find((s) => s.menit === m) ?? null;

export const totalPerJenis = (p: Record<Jenis, number>): number =>
  JENIS.reduce((j, x) => j + (p[x] ?? 0), 0);
