import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  dariKonfigPython,
  type KonfigKamera,
  periksaKonfigPython,
} from '../../server/lalin/konfig';
import {
  luasIrisan,
  pesanTumpang,
  zonaTumpangTindih,
} from '../../server/lalin/penanda/tumpang-tindih';

const W = 1000;
const H = 1000;

type Z = { nama: string; titik: [number, number][] };
const kotak = (nama: string, x0: number, y0: number, x1: number, y1: number): Z => ({
  nama,
  titik: [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ],
});

function buat(antrean: Z[], lain: Z[]): KonfigKamera {
  return {
    ukuranAcuan: { lebar: W, tinggi: H },
    kaki: antrean.map((z, i) => ({ id: `k${i}`, nama: `Kaki ${i}`, zonaAntrean: z })),
    garisLain: [],
    zonaLain: lain,
  } as unknown as KonfigKamera;
}

describe('zonaTumpangTindih', () => {
  test('tanpa irisan', () => {
    const k = buat([kotak('A', 0, 0, 0.3, 0.3)], [kotak('L', 0.5, 0.5, 0.9, 0.9)]);
    expect(zonaTumpangTindih(k)).toEqual([]);
  });

  test('irisan sebagian: luas dan persen', () => {
    // A 0..0.4 (400px), L 0.3..0.7 -> irisan lebar 100px x tinggi 400px = 40000; A=160000 -> 25%
    const k = buat([kotak('Antrean 1', 0, 0, 0.4, 0.4)], [kotak('Area lain 2', 0.3, 0, 0.7, 0.4)]);
    const [p] = zonaTumpangTindih(k);
    expect(p?.luasPx).toBeCloseTo(40000, 3);
    expect(p?.persenA).toBeCloseTo(25, 3);
    expect(p?.persenB).toBeCloseTo(25, 3);
    expect(p ? pesanTumpang(p) : '').toContain("tumpang tindih 25% dengan 'Area lain 2'");
  });

  test('satu di dalam yang lain', () => {
    const k = buat([kotak('A', 0.1, 0.1, 0.2, 0.2)], [kotak('L', 0, 0, 0.5, 0.5)]);
    const [p] = zonaTumpangTindih(k);
    expect(p?.persenA).toBeCloseTo(100, 3);
    expect(p?.persenB).toBeCloseTo(4, 3);
  });

  test('poligon cekung (huruf U) dengan kotak di celah tidak beririsan, di kaki beririsan', () => {
    const u: [number, number][] = [
      [0, 0],
      [0.3, 0],
      [0.3, 0.3],
      [0.2, 0.3],
      [0.2, 0.1],
      [0.1, 0.1],
      [0.1, 0.3],
      [0, 0.3],
    ];
    const px = u.map(([x, y]) => [x * W, y * H] as const);
    const celah = kotak('c', 0.11, 0.15, 0.19, 0.28).titik.map(([x, y]) => [x * W, y * H] as const);
    expect(luasIrisan(px, celah)).toBeCloseTo(0, 6);
    const kaki = kotak('k', 0.05, 0.05, 0.25, 0.15).titik.map(([x, y]) => [x * W, y * H] as const);
    // U luas = 0.3*0.3 - 0.1*0.2 = 0.07 -> 70000; irisan: bagian kiri (0.05..0.1 x 0.05..0.15 = 5000)
    // + bawah celah y<0.1: (0.1..0.2 x 0.05..0.1 = 5000) + kanan (0.2..0.25 x 0.05..0.15 = 5000) = 15000
    expect(luasIrisan(px, kaki)).toBeCloseTo(15000, 3);
  });

  test('antrean beda kaki dilaporkan sekali; irisan kecil diabaikan', () => {
    const k = buat([kotak('A', 0, 0, 0.4, 0.4), kotak('B', 0.3, 0, 0.7, 0.4)], []);
    expect(zonaTumpangTindih(k).map((p) => p.jenis)).toEqual(['antrean-antrean']);
    const kecil = buat([kotak('A', 0, 0, 0.4, 0.4)], [kotak('L', 0.399, 0, 0.7, 0.4)]);
    expect(zonaTumpangTindih(kecil)).toEqual([]);
  });

  test('config.json hasil konversi (laporan nilai)', () => {
    const cfg = JSON.parse(
      readFileSync(path.join(import.meta.dir, '..', 'fixtures', 'lalin', 'config.json'), 'utf-8'),
    ) as unknown;
    const norm = dariKonfigPython(periksaKonfigPython(cfg), {
      kameraId: 'cam-uji',
      ukuran: { lebar: 1280, tinggi: 574 },
    });
    const hasil = zonaTumpangTindih(norm);
    console.log(
      'TUMPANG config.json:',
      JSON.stringify(
        hasil.map((p) => [p.a.nama, p.b.nama, Math.round(p.luasPx), p.persenA, p.persenB]),
      ),
    );
    expect(Array.isArray(hasil)).toBe(true);
  });
});
