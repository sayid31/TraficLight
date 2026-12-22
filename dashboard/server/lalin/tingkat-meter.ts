/**
 * Tingkat macet dari panjang antrean dalam meter (T2b plan tingkat macet). Modul murni (tanpa Node/Bun), aman diimpor
 * klien dan server; dipakai editor penanda (pita mistar), video langsung, dan nanti T3.
 *
 * Empat tingkat (keputusan pemilik 18 Des 2026): `lancar`, `padat`, `macet`, `macet-parah`. Ambang awal
 * [50, 150, 200] m (keputusan pemilik 22 Des 2026) adalah HIPOTESIS, belum dikalibrasi: tampilan selalu berlabel "eksperimental". Ambang bisa disetel
 * per kaki (`ambangTingkatMeter` pada kaki; tidak diekspor ke Python).
 *
 * Batas bawah termasuk tingkat di atasnya: meter < a lancar; a <= meter < b padat; b <= meter < c macet; >= c macet-parah.
 */

export type TingkatKode = 'lancar' | 'padat' | 'macet' | 'macet-parah';

/** Urutan dari ringan ke berat. */
export const URUT_TINGKAT: readonly TingkatKode[] = ['lancar', 'padat', 'macet', 'macet-parah'];

/** Tiga ambang naik ketat (meter): batas lancar/padat, padat/macet, macet/macet-parah. */
export type AmbangTingkat = readonly [number, number, number];

export const AMBANG_BAWAAN: AmbangTingkat = [50, 150, 200];

export const BATAS_AMBANG = {
  /** Ambang terkecil dan terbesar yang wajar (m). */
  min: 1,
  maks: 500,
} as const;

export const LABEL_TINGKAT: Readonly<Record<TingkatKode, string>> = {
  lancar: 'Lancar',
  padat: 'Padat',
  macet: 'Macet',
  'macet-parah': 'Macet parah',
};

/**
 * Warna tingkat (hijau, kuning, oranye, merah). Selalu tampil bersama teks `LABEL_TINGKAT`, jangan hanya warna.
 * `rgb` = komponen untuk membuat warna translusen.
 */
export const WARNA_TINGKAT: Readonly<Record<TingkatKode, { hex: string; rgb: string }>> = {
  lancar: { hex: '#2f9e44', rgb: '47, 158, 68' },
  padat: { hex: '#f2c200', rgb: '242, 194, 0' },
  macet: { hex: '#f76707', rgb: '247, 103, 7' },
  'macet-parah': { hex: '#e03131', rgb: '224, 49, 49' },
};

export function warnaTingkatRgba(kode: TingkatKode, alfa: number): string {
  return `rgba(${WARNA_TINGKAT[kode].rgb}, ${alfa})`;
}

export interface GalatAmbang {
  kode: string;
  pesan: string;
}

/** Galat ambang (kosong bila sah): tiga angka, dalam rentang wajar, naik ketat. Tidak melempar. */
export function galatAmbang(ambang: readonly number[]): GalatAmbang[] {
  if (ambang.length !== 3)
    return [{ kode: 'ambang-jumlah', pesan: 'Ambang tingkat harus tepat tiga angka (meter).' }];
  if (!ambang.every((n) => Number.isFinite(n)))
    return [{ kode: 'ambang-bukan-angka', pesan: 'Ambang tingkat harus berupa angka.' }];
  const g: GalatAmbang[] = [];
  if (ambang.some((n) => n < BATAS_AMBANG.min || n > BATAS_AMBANG.maks))
    g.push({
      kode: 'ambang-di-luar',
      pesan: `Ambang tingkat harus antara ${BATAS_AMBANG.min} dan ${BATAS_AMBANG.maks} meter.`,
    });
  const [a, b, c] = ambang as [number, number, number];
  if (!(a < b && b < c))
    g.push({
      kode: 'ambang-tidak-naik',
      pesan: 'Ambang tingkat harus naik tegas: lancar < padat < macet < macet parah.',
    });
  return g;
}

export function ambangSah(ambang: readonly number[]): boolean {
  return galatAmbang(ambang).length === 0;
}

/** Ambang yang dipakai sebuah kaki: miliknya bila sah, selain itu bawaan. */
export function ambangEfektif(kaki: { ambangTingkatMeter?: readonly number[] }): AmbangTingkat {
  const a = kaki.ambangTingkatMeter;
  return a && ambangSah(a) ? [a[0] as number, a[1] as number, a[2] as number] : AMBANG_BAWAAN;
}

/** Tingkat untuk panjang antrean (m). Negatif atau bukan angka dianggap 0 (lancar). */
export function tingkatDariMeter(
  meter: number,
  ambang: AmbangTingkat = AMBANG_BAWAAN,
): TingkatKode {
  if (!(meter >= ambang[0])) return 'lancar';
  if (meter < ambang[1]) return 'padat';
  if (meter < ambang[2]) return 'macet';
  return 'macet-parah';
}

/** Rentang meter tiap tingkat untuk keterangan, mis. `padat: 10-30 m`. */
export function keteranganAmbang(ambang: AmbangTingkat): Record<TingkatKode, string> {
  const [a, b, c] = ambang;
  return {
    lancar: `< ${a} m`,
    padat: `${a}-${b} m`,
    macet: `${b}-${c} m`,
    'macet-parah': `>= ${c} m`,
  };
}
