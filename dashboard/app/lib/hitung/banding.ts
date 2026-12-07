/** Ringkasan hasil banding (murni, diuji): selisih per sel, MAE, rasio, dan pengelompokan kejadian. */
import { type HasilBanding, JENIS, type Jenis, type KategoriCocok, type SelBanding } from './tipe';

export interface RingkasBanding {
  totalGt: number;
  totalMesin: number;
  /** mesin/GT; null bila GT 0. */
  rasio: number | null;
  /** Rata-rata |mesin-GT| per sel (menit x jenis x tipe) yang GT atau mesinnya > 0; null bila kosong. */
  mae: number | null;
  perJenis: { jenis: Jenis; gt: number; mesin: number }[];
}

export function ringkasBanding(tabel: readonly SelBanding[]): RingkasBanding {
  let totalGt = 0;
  let totalMesin = 0;
  let galat = 0;
  let n = 0;
  const per = new Map<Jenis, { gt: number; mesin: number }>(
    JENIS.map((j) => [j, { gt: 0, mesin: 0 }]),
  );
  for (const s of tabel) {
    totalGt += s.gt;
    totalMesin += s.mesin;
    const p = per.get(s.jenis);
    if (p) {
      p.gt += s.gt;
      p.mesin += s.mesin;
    }
    if (s.gt > 0 || s.mesin > 0) {
      galat += Math.abs(s.mesin - s.gt);
      n += 1;
    }
  }
  return {
    totalGt,
    totalMesin,
    rasio: totalGt > 0 ? totalMesin / totalGt : null,
    mae: n > 0 ? galat / n : null,
    perJenis: JENIS.map((j) => ({ jenis: j, ...(per.get(j) as { gt: number; mesin: number }) })),
  };
}

export function hitungKategori(h: HasilBanding): Record<KategoriCocok, number> {
  const out: Record<KategoriCocok, number> = { cocok: 0, hilang: 0, lebih: 0, salah_jenis: 0 };
  for (const k of h.kejadian) out[k.kategori] += 1;
  return out;
}

/** Menit yang ada di tabel, urut naik. */
export const menitBanding = (tabel: readonly SelBanding[]): number[] =>
  [...new Set(tabel.map((s) => s.menit))].sort((a, b) => a - b);
