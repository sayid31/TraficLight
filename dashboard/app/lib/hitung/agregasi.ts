/** Agregasi hitungan per menit dan penentu kapan berhenti untuk hitung antrean (murni, diuji). */
import { perJenisKosong } from './kejadian';
import {
  JENIS,
  type Jenis,
  type Kejadian,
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
 * Menit yang harus disampel antrenya pada waktu `t`: menit TERBESAR yang detik ke-30-nya sudah terlewati dan belum
 * disampel atau dilewati (menit yang detik ke-30-nya di luar durasi tidak diminta). Menit lebih awal yang
 * terlewat karena seek maju tidak ditawarkan otomatis (tetap bisa lewat tombol N).
 */
export function menitButuhAntre(
  t: number,
  sampel: readonly SampelAntre[],
  durasi: number,
  dilewati: ReadonlySet<number> = new Set(),
): number | null {
  const ada = new Set(sampel.map((s) => s.menit));
  for (let m = Math.floor((t - DETIK_ANTRE) / 60); m >= 0; m--) {
    if (waktuAntre(m) >= durasi) continue;
    if (!ada.has(m) && !dilewati.has(m)) return m;
  }
  return null;
}

export const jumlahMenit = (durasi: number): number => Math.max(1, Math.ceil(durasi / 60));

export const sampelMenit = (sampel: readonly SampelAntre[], m: number) =>
  sampel.find((s) => s.menit === m) ?? null;

export const totalPerJenis = (p: Record<Jenis, number>): number =>
  JENIS.reduce((j, x) => j + (p[x] ?? 0), 0);
