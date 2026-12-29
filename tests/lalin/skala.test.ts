import { describe, expect, test } from 'bun:test';
import {
  BATAS_SKALA,
  bacaPanjangZona,
  galatSkala,
  meterKePita,
  panjangZonaMeter,
  pitaKeMeter,
  skalaDariPanjang,
  skalaSah,
  type TitikSkala,
  ujungAntreanMeter,
} from '../../server/lalin/skala';

const SATU: TitikSkala[] = [
  { pita: 0, meter: 0 },
  { pita: 1, meter: 40 },
];
const TIGA: TitikSkala[] = [
  { pita: 0, meter: 0 },
  { pita: 0.5, meter: 10 },
  { pita: 0.75, meter: 20 },
  { pita: 1, meter: 50 },
];

describe('skala meter: konversi', () => {
  test('satu segmen: linear dan dijepit di ujung', () => {
    expect(pitaKeMeter(SATU, 0)).toBe(0);
    expect(pitaKeMeter(SATU, 0.5)).toBe(20);
    expect(pitaKeMeter(SATU, 1)).toBe(40);
    expect(pitaKeMeter(SATU, -0.3)).toBe(0);
    expect(pitaKeMeter(SATU, 7)).toBe(40);
    expect(pitaKeMeter(SATU, Number.NaN)).toBe(0);
  });

  test('tiga segmen: interpolasi per segmen, titik tengah tepat', () => {
    expect(pitaKeMeter(TIGA, 0.25)).toBe(5);
    expect(pitaKeMeter(TIGA, 0.5)).toBe(10);
    expect(pitaKeMeter(TIGA, 0.625)).toBe(15);
    expect(pitaKeMeter(TIGA, 0.75)).toBe(20);
    expect(pitaKeMeter(TIGA, 0.875)).toBe(35);
    expect(pitaKeMeter(TIGA, 1)).toBe(50);
  });

  test('pita pecahan (mis. 3/20) tidak dibulatkan', () => {
    expect(pitaKeMeter(SATU, 3 / 20)).toBeCloseTo(6, 10);
  });

  test('meter ke pita: kebalikan dan dijepit', () => {
    for (const p of [0, 0.1, 0.5, 0.6, 0.75, 0.9, 1]) {
      expect(meterKePita(TIGA, pitaKeMeter(TIGA, p))).toBeCloseTo(p, 10);
    }
    expect(meterKePita(TIGA, -5)).toBe(0);
    expect(meterKePita(TIGA, 500)).toBe(1);
  });

  test('panjang zona = meter titik terakhir', () => {
    expect(panjangZonaMeter(TIGA)).toBe(50);
    expect(panjangZonaMeter([])).toBe(0);
  });

  test('skalaDariPanjang menyalin titik tengah', () => {
    const tengah = [{ pita: 0.5, meter: 10 }];
    const s = skalaDariPanjang(30, tengah);
    expect(s).toEqual([
      { pita: 0, meter: 0 },
      { pita: 0.5, meter: 10 },
      { pita: 1, meter: 30 },
    ]);
    expect(s[1]).not.toBe(tengah[0]);
  });
});

describe('skala meter: validasi', () => {
  test('skala sah (dua dan banyak titik, panjang batas)', () => {
    expect(galatSkala(SATU)).toEqual([]);
    expect(skalaSah(TIGA)).toBe(true);
    expect(skalaSah(skalaDariPanjang(BATAS_SKALA.minPanjangM))).toBe(true);
    expect(skalaSah(skalaDariPanjang(BATAS_SKALA.maksPanjangM))).toBe(true);
  });

  const kode = (s: TitikSkala[]) => galatSkala(s).map((g) => g.kode);

  test('kurang dari dua titik atau lebih dari enam', () => {
    expect(kode([])).toEqual(['skala-kurang-titik']);
    expect(kode([{ pita: 0, meter: 0 }])).toEqual(['skala-kurang-titik']);
    const banyak = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 1].map((p) => ({ pita: p, meter: p * 10 }));
    expect(kode(banyak)).toEqual(['skala-kelebihan-titik']);
  });

  test('awal bukan (0,0); akhir di pita < 1 sah (titik acuan terjauh mistar)', () => {
    expect(
      kode([
        { pita: 0.1, meter: 0 },
        { pita: 1, meter: 9 },
      ]),
    ).toContain('skala-awal');
    expect(
      kode([
        { pita: 0, meter: 1 },
        { pita: 1, meter: 9 },
      ]),
    ).toContain('skala-awal');
    expect(
      kode([
        { pita: 0, meter: 0 },
        { pita: 0.9, meter: 9 },
      ]),
    ).toEqual([]);
  });

  test('tidak naik tegas (pita atau meter sama/turun)', () => {
    const a = [
      { pita: 0, meter: 0 },
      { pita: 0.5, meter: 10 },
      { pita: 0.5, meter: 12 },
      { pita: 1, meter: 30 },
    ];
    expect(kode(a)).toContain('skala-pita-tidak-naik');
    const b = [
      { pita: 0, meter: 0 },
      { pita: 0.5, meter: 10 },
      { pita: 0.7, meter: 10 },
      { pita: 1, meter: 30 },
    ];
    expect(kode(b)).toContain('skala-meter-tidak-naik');
    const c = [
      { pita: 0, meter: 0 },
      { pita: 0.5, meter: 40 },
      { pita: 1, meter: 30 },
    ];
    expect(kode(c)).toContain('skala-meter-tidak-naik');
  });

  test('angka tak sah: NaN, negatif, pita di luar 0..1', () => {
    expect(
      kode([
        { pita: 0, meter: 0 },
        { pita: 1, meter: Number.NaN },
      ]),
    ).toEqual(['skala-meter-negatif']);
    expect(
      kode([
        { pita: 0, meter: 0 },
        { pita: 1, meter: -4 },
      ]),
    ).toEqual(['skala-meter-negatif']);
    expect(
      kode([
        { pita: 0, meter: 0 },
        { pita: 1.5, meter: 4 },
      ]),
    ).toEqual(['skala-pita-di-luar']);
  });

  test('panjang zona tidak wajar', () => {
    expect(kode(skalaDariPanjang(0.5))).toEqual(['skala-panjang-tak-wajar']);
    expect(kode(skalaDariPanjang(501))).toEqual(['skala-panjang-tak-wajar']);
  });
});

describe('skala meter: ujung antrean', () => {
  test('pita terisi ke meter lewat tepi jauh pita terakhir', () => {
    // 3 pita dari 20 = 15% zona; 40 m x 0,15 = 6 m
    expect(ujungAntreanMeter(SATU, 3, 20)).toBeCloseTo(6, 10);
    expect(ujungAntreanMeter(SATU, 20, 20)).toBe(40);
    expect(ujungAntreanMeter(TIGA, 10, 20)).toBe(10);
  });

  test('null bila tanpa skala, skala tak sah, atau tanpa antrean', () => {
    expect(ujungAntreanMeter(undefined, 3, 20)).toBeNull();
    expect(ujungAntreanMeter([{ pita: 0, meter: 0 }], 3, 20)).toBeNull();
    expect(ujungAntreanMeter(SATU, 3, 0)).toBeNull();
  });

  test('skala sah tanpa pita terisi = 0 m (bukan null)', () => {
    expect(ujungAntreanMeter(SATU, 0, 20)).toBe(0);
  });
});

describe('skala meter: bacaPanjangZona (isian panjang)', () => {
  test('angka dalam rentang apa adanya, dibulatkan 1 desimal', () => {
    expect(bacaPanjangZona(25)).toEqual({ nilai: 25, dijepit: false });
    expect(bacaPanjangZona('12,34')).toEqual({ nilai: 12.3, dijepit: false });
  });
  test('di luar rentang dijepit (600 -> 500, 0,3 -> 1) dan ditandai', () => {
    expect(bacaPanjangZona(600)).toEqual({ nilai: 500, dijepit: true });
    expect(bacaPanjangZona('600')).toEqual({ nilai: 500, dijepit: true });
    expect(bacaPanjangZona(0.3)).toEqual({ nilai: 1, dijepit: true });
    expect(bacaPanjangZona(-5)).toEqual({ nilai: 1, dijepit: true });
  });
  test('kosong atau bukan angka = null', () => {
    expect(bacaPanjangZona('')).toBeNull();
    expect(bacaPanjangZona('abc')).toBeNull();
    expect(bacaPanjangZona(Number.NaN)).toBeNull();
  });
});
