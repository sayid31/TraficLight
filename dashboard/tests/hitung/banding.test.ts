import { describe, expect, test } from 'bun:test';
import { hitungKategori, menitBanding, ringkasBanding } from '../../app/lib/hitung/banding';
import type { HasilBanding, SelBanding } from '../../app/lib/hitung/tipe';

const sel = (menit: number, jenis: SelBanding['jenis'], gt: number, mesin: number): SelBanding => ({
  menit,
  jenis,
  tipe: 'masuk',
  gt,
  mesin,
});

describe('ringkas banding', () => {
  test('total, rasio, MAE hanya dari sel non-nol', () => {
    const r = ringkasBanding([sel(0, 'motor', 10, 8), sel(0, 'mobil', 4, 4), sel(1, 'bus', 0, 0)]);
    expect(r.totalGt).toBe(14);
    expect(r.totalMesin).toBe(12);
    expect(r.rasio).toBeCloseTo(12 / 14);
    expect(r.mae).toBe(1);
    expect(r.perJenis.find((p) => p.jenis === 'motor')).toEqual({
      jenis: 'motor',
      gt: 10,
      mesin: 8,
    });
  });
  test('kosong: rasio dan MAE null', () => {
    const r = ringkasBanding([]);
    expect(r.rasio).toBeNull();
    expect(r.mae).toBeNull();
  });
  test('kategori dan menit', () => {
    const h: HasilBanding = {
      keadaan: 'selesai',
      antre: [],
      tabel: [sel(2, 'motor', 1, 1), sel(0, 'motor', 1, 1), sel(2, 'bus', 1, 0)],
      kejadian: [
        { kategori: 'cocok', t: 1, jenis: 'motor', tipe: 'masuk' },
        { kategori: 'hilang', t: 2, jenis: 'motor', tipe: 'masuk' },
        { kategori: 'hilang', t: 3, jenis: 'bus', tipe: 'masuk' },
      ],
    };
    expect(hitungKategori(h)).toEqual({ cocok: 1, hilang: 2, lebih: 0, salah_jenis: 0 });
    expect(menitBanding(h.tabel)).toEqual([0, 2]);
  });
});
