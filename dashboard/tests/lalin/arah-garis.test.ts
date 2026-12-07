import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  arahGaris,
  balikArahGaris,
  balikArahKaki,
  dariKonfigPython,
  type GarisNorm,
  garisTerbalik,
  type KonfigKamera,
  periksaKonfigPython,
  pesanArahTerbalik,
  validKonfigKamera,
} from '../../server/lalin/konfig';

// Zona persegi (0.3..0.7); garis berhenti di tepi bawah (y=0.7), garis masuk di tepi atas (y=0.3).
const ZONA: [number, number][] = [
  [0.3, 0.3],
  [0.7, 0.3],
  [0.7, 0.7],
  [0.3, 0.7],
];
const bawahBenar: GarisNorm = {
  id: 'g',
  nama: 'g',
  a: [0.3, 0.7],
  b: [0.7, 0.7],
  dari: [0.5, 0.5],
};
const bawahTerbalik: GarisNorm = { ...bawahBenar, dari: [0.5, 0.9] };
const atasBenar: GarisNorm = { id: 'm', nama: 'm', a: [0.3, 0.3], b: [0.7, 0.3], dari: [0.5, 0.1] };
const atasTerbalik: GarisNorm = { ...atasBenar, dari: [0.5, 0.5] };

describe('arahGaris', () => {
  test('garis berhenti: dari di sisi zona = benar, di sisi luar = terbalik', () => {
    expect(arahGaris(bawahBenar, ZONA, 'berhenti')).toBe('benar');
    expect(arahGaris(bawahTerbalik, ZONA, 'berhenti')).toBe('terbalik');
  });
  test('garis masuk: dari di luar zona = benar, di dalam = terbalik', () => {
    expect(arahGaris(atasBenar, ZONA, 'masuk')).toBe('benar');
    expect(arahGaris(atasTerbalik, ZONA, 'masuk')).toBe('terbalik');
  });
  test('tidak bergantung urutan a/b', () => {
    const t = { ...bawahTerbalik, a: bawahTerbalik.b, b: bawahTerbalik.a };
    expect(arahGaris(t, ZONA, 'berhenti')).toBe('terbalik');
  });
  test('titik dari tepat di garis atau garis nol: tidak pasti', () => {
    expect(arahGaris({ ...bawahBenar, dari: [0.5, 0.7] }, ZONA, 'berhenti')).toBe('tidak-pasti');
    expect(arahGaris({ ...bawahBenar, b: bawahBenar.a }, ZONA, 'berhenti')).toBe('tidak-pasti');
    expect(arahGaris(bawahBenar, ZONA.slice(0, 2), 'berhenti')).toBe('tidak-pasti');
  });
  test('zona cekung (bentuk U): titik uji tahan, pusat massa di luar zona', () => {
    // U menghadap atas: lengan kiri/kanan dan dasar; rongga di tengah atas.
    const u: [number, number][] = [
      [0.1, 0.1],
      [0.3, 0.1],
      [0.3, 0.6],
      [0.7, 0.6],
      [0.7, 0.1],
      [0.9, 0.1],
      [0.9, 0.9],
      [0.1, 0.9],
    ];
    // Garis berhenti di tepi dasar rongga (y=0.6): zona (dasar U) ada di bawah (y>0.6).
    const g: GarisNorm = { id: 'g', nama: 'g', a: [0.3, 0.6], b: [0.7, 0.6], dari: [0.5, 0.8] };
    expect(arahGaris(g, u, 'berhenti')).toBe('benar');
    expect(arahGaris({ ...g, dari: [0.5, 0.3] }, u, 'berhenti')).toBe('terbalik');
    expect(arahGaris(g, u, 'masuk')).toBe('terbalik');
    expect(arahGaris({ ...g, dari: [0.5, 0.3] }, u, 'masuk')).toBe('benar');
  });
  test('garis jauh dari zona: pakai rata-rata titik sudut', () => {
    const jauh: GarisNorm = {
      id: 'g',
      nama: 'g',
      a: [0.1, 0.95],
      b: [0.9, 0.95],
      dari: [0.5, 0.8],
    };
    expect(arahGaris(jauh, ZONA, 'berhenti')).toBe('benar'); // zona dan dari sama-sama di atas garis (y lebih kecil)
    expect(arahGaris({ ...jauh, dari: [0.5, 0.99] }, ZONA, 'berhenti')).toBe('terbalik');
  });
});

describe('balikArahGaris', () => {
  test('membalik penilaian dan dua kali = semula', () => {
    const b = balikArahGaris(bawahTerbalik);
    expect(arahGaris(b, ZONA, 'berhenti')).toBe('benar');
    expect(b.a).toEqual(bawahTerbalik.a);
    const kembali = balikArahGaris(b);
    expect(kembali.dari[0]).toBeCloseTo(bawahTerbalik.dari[0], 9);
    expect(kembali.dari[1]).toBeCloseTo(bawahTerbalik.dari[1], 9);
  });
  test('hasil cermin tetap di dalam 0..1', () => {
    const g: GarisNorm = { id: 'g', nama: 'g', a: [0.3, 0.7], b: [0.7, 0.7], dari: [0.5, 0.2] };
    const b = balikArahGaris(g);
    expect(b.dari[1]).toBeLessThanOrEqual(1);
    expect(b.dari[1]).toBeGreaterThan(0.7);
  });
});

function konfigUji(berhenti: GarisNorm, masuk?: GarisNorm): KonfigKamera {
  return {
    versi: 1,
    kameraId: 'x',
    ukuranAcuan: { lebar: 1280, tinggi: 574 },
    kaki: [
      {
        id: 'k1',
        nama: 'Kaki 1',
        zonaAntrean: { id: 'z', nama: 'z', titik: ZONA },
        garisBerhenti: berhenti,
        ...(masuk ? { garisMasuk: masuk } : {}),
      },
    ],
    garisLain: [],
    zonaLain: [],
    privasi: { lingkaranWajah: [] },
    parameter: {
      antrean: { diffThresh: 30, stripThresh: 0.3, nStrips: 20, gapStrips: 2 },
      menunggu: { stillSec: 1.5, stillFrac: 0.004 },
      anchor: 'bottom',
      marginAbuPx: 40,
    },
  };
}

describe('garisTerbalik / balikArahKaki', () => {
  test('melaporkan hanya garis terbalik dan pesannya menyebut dampak', () => {
    expect(garisTerbalik(konfigUji(bawahBenar, atasBenar))).toEqual([]);
    const h = garisTerbalik(konfigUji(bawahTerbalik, atasTerbalik));
    expect(h.map((x) => x.jenis)).toEqual(['berhenti', 'masuk']);
    expect(pesanArahTerbalik(h[0] as never)).toContain('kendaraan keluar tidak akan dihitung');
  });
  test('balikArahKaki memperbaiki satu garis saja dan tetap sah', () => {
    const k = konfigUji(bawahTerbalik, atasTerbalik);
    const k2 = balikArahKaki(k, 'k1', 'berhenti');
    expect(garisTerbalik(k2).map((x) => x.jenis)).toEqual(['masuk']);
    expect(validKonfigKamera(k2)).toBe(true);
    expect(balikArahKaki(k, 'tidak-ada', 'berhenti')).toEqual(k);
  });
  test('config.json acuan (timur) tidak terbalik', () => {
    const cfg = JSON.parse(
      readFileSync(path.join(import.meta.dir, '..', 'fixtures', 'lalin', 'config.json'), 'utf-8'),
    );
    const k = dariKonfigPython(periksaKonfigPython(cfg), {
      kameraId: 'c',
      ukuran: { lebar: 1280, tinggi: 574 },
    });
    expect(garisTerbalik(k)).toEqual([]);
  });
});
