import { describe, expect, test } from 'bun:test';
import {
  bulatGenap,
  jarak,
  sisi,
  type Titik,
  tanda,
  titikAcuan,
  titikDalamPoligon,
  tSegmen,
} from '../../server/lalin/geometri';

describe('bulatGenap (round Python: setengah ke genap)', () => {
  test('nilai setengah dibulatkan ke genap terdekat', () => {
    expect([0.5, 1.5, 2.5, 3.5, 4.5, 15.0 / 2].map(bulatGenap)).toEqual([0, 2, 2, 4, 4, 8]);
    expect([-0.5, -1.5, -2.5, -3.5].map(bulatGenap)).toEqual([0, -2, -2, -4]);
  });
  test('selain setengah dibulatkan ke terdekat', () => {
    expect([0.49, 0.51, 1.4999, 1.5001, -0.51, -0.49, 573.2, 573.7].map(bulatGenap)).toEqual([
      0, 1, 1, 2, -1, 0, 573, 574,
    ]);
  });
  test('beda dengan Math.round pada setengah', () => {
    expect(Math.round(2.5)).toBe(3);
    expect(bulatGenap(2.5)).toBe(2);
    expect(Math.round(-2.5)).toBe(-2);
    expect(bulatGenap(-2.5)).toBe(-2);
  });
  test('bukan -0 dan tidak hingga dilewatkan', () => {
    expect(Object.is(bulatGenap(-0.4), 0)).toBe(true);
    expect(Object.is(bulatGenap(-0.5), 0)).toBe(true);
    expect(bulatGenap(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
    expect(Number.isNaN(bulatGenap(Number.NaN))).toBe(true);
  });
  test('fps efektif 10 x 1,5 detik = 15 bingkai; 7 fps x 1,5 = 10,5 -> 10', () => {
    expect(Math.max(2, bulatGenap(10 * 1.5))).toBe(15);
    expect(bulatGenap(7 * 1.5)).toBe(10);
    expect(bulatGenap(5 * 1.5)).toBe(8); // 7,5 -> 8 (genap)
    expect(Math.max(2, bulatGenap(0.5 * 1.5))).toBe(2);
  });
});

describe('sisi, tSegmen, tanda', () => {
  const a: Titik = [50, 100];
  const b: Titik = [250, 100];
  test('tanda produk silang menunjukkan sisi, 0 di garis', () => {
    expect(tanda(sisi(a, b, [150, 90]))).toBe(-1);
    expect(tanda(sisi(a, b, [150, 110]))).toBe(1);
    expect(sisi(a, b, [10, 100])).toBe(0); // perpanjangan garis
    expect(tanda(0)).toBe(0);
  });
  test('tSegmen: 0 di a, 1 di b, di luar 0..1 di luar segmen', () => {
    expect(tSegmen(a, b, [50, 130])).toBe(0);
    expect(tSegmen(a, b, [250, 0])).toBe(1);
    expect(tSegmen(a, b, [150, 0])).toBe(0.5);
    expect(tSegmen(a, b, [30, 0])).toBeLessThan(0);
    expect(tSegmen(a, b, [280, 0])).toBeGreaterThan(1);
  });
  test('jarak', () => {
    expect(jarak([0, 0], [3, 4])).toBe(5);
  });
});

describe('titikAcuan', () => {
  test('bottom = tengah-bawah, center = tengah', () => {
    expect(titikAcuan([10, 20, 30, 60], 'bottom')).toEqual([20, 60]);
    expect(titikAcuan([10, 20, 30, 60], 'center')).toEqual([20, 40]);
  });
});

describe('titikDalamPoligon (tepi termasuk)', () => {
  const persegi: Titik[] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ];
  test('dalam, luar, tepi, sudut', () => {
    expect(titikDalamPoligon(persegi, [5, 5])).toBe(true);
    expect(titikDalamPoligon(persegi, [11, 5])).toBe(false);
    expect(titikDalamPoligon(persegi, [-0.001, 5])).toBe(false);
    expect(titikDalamPoligon(persegi, [10, 5])).toBe(true); // tepi kanan
    expect(titikDalamPoligon(persegi, [5, 0])).toBe(true); // tepi atas
    expect(titikDalamPoligon(persegi, [0, 0])).toBe(true); // sudut
    expect(titikDalamPoligon(persegi, [10, 10])).toBe(true);
  });
  test('tepi miring dan poligon cekung', () => {
    const segitiga: Titik[] = [
      [0, 0],
      [10, 0],
      [0, 10],
    ];
    expect(titikDalamPoligon(segitiga, [5, 5])).toBe(true); // tepi miring
    expect(titikDalamPoligon(segitiga, [6, 5])).toBe(false);
    const huruf: Titik[] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [6, 10],
      [6, 4],
      [4, 4],
      [4, 10],
      [0, 10],
    ];
    expect(titikDalamPoligon(huruf, [5, 7])).toBe(false); // celah di tengah
    expect(titikDalamPoligon(huruf, [5, 2])).toBe(true);
    expect(titikDalamPoligon(huruf, [2, 8])).toBe(true);
    expect(titikDalamPoligon(huruf, [5, 4])).toBe(true); // tepi dalam
  });
  test('poligon kosong', () => {
    expect(titikDalamPoligon([], [0, 0])).toBe(false);
  });
});
