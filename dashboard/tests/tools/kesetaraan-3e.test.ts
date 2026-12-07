/**
 * Logika murni alat kesetaraan 3e (`tools/kesetaraan-3e.ts`): toleransi, pencocokan kotak, tabel banding.
 * Bagian fixture (tingkat 1 lewat jalur alat) dilewati bila `storage/fixture/` tidak ada.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { KonfigPython } from '../../server/lalin/konfig';
import {
  type BarisKeluaranPy,
  bandingKotak,
  cocokkanKotak,
  type DetLacak,
  jalankanMesin,
  metrikPython,
  okAntrean,
  okHitungan,
  okZona,
  tabelBanding,
} from '../../tools/kesetaraan-3e';
import { bacaJson, bacaJsonl, fixtureTersedia } from '../lalin/fixture-python';

const KELAS = ['mobil', 'motor', 'bus', 'truk'];

describe('toleransi 3e', () => {
  test('hitungan: +-10% atau +-2 kendaraan', () => {
    expect(okHitungan(8, 10)).toBe(true);
    expect(okHitungan(8, 11)).toBe(false);
    expect(okHitungan(0, 2)).toBe(true);
    expect(okHitungan(50, 55)).toBe(true);
    expect(okHitungan(50, 56)).toBe(false);
  });
  test('zona +-15%, antrean +-2 poin', () => {
    expect(okZona(20, 23)).toBe(true);
    expect(okZona(20, 23.1)).toBe(false);
    expect(okZona(0, 0)).toBe(true);
    expect(okZona(0, 0.1)).toBe(false);
    expect(okAntrean(40, 42)).toBe(true);
    expect(okAntrean(40, 42.5)).toBe(false);
  });
});

describe('pencocokan kotak', () => {
  test('rakus berdasarkan IoU, tiap kotak dipakai sekali', () => {
    const a = [
      [0, 0, 10, 10],
      [20, 0, 30, 10],
    ] as [number, number, number, number][];
    const b = [
      [0, 0, 10, 11],
      [100, 100, 110, 110],
    ] as [number, number, number, number][];
    const h = cocokkanKotak(a, b);
    expect(h.cocok).toBe(1);
    expect(h.iou[0]).toBeCloseTo(100 / 110, 6);
    const r = bandingKotak([a, a], [a, b]);
    expect(r.frame).toBe(2);
    expect(r.frameIdentik).toBe(1);
    expect(r.persenACocok).toBe(75);
  });
});

describe('tabel banding', () => {
  const cfg: Pick<KonfigPython, 'lines' | 'zones'> = {
    lines: [{ name: 'g', a: [50, 0], b: [50, 100], from: [0, 50] }],
    zones: [
      {
        name: 'z',
        points: [
          [0, 0],
          [99, 0],
          [99, 99],
          [0, 99],
        ],
      },
    ],
  };
  const opsi = { lebar: 100, tinggi: 100, fpsEfektif: 10 };
  const frame: DetLacak[][] = [
    [[1, 10, 10, 20, 20, 'mobil']],
    [[1, 60, 10, 70, 20, 'mobil']],
    [[1, 80, 10, 90, 20, 'mobil']],
  ];

  test('mesin sama dengan "Python" buatan = selisih nol dan semua dalam toleransi', () => {
    const ts = jalankanMesin(cfg, opsi, frame, KELAS);
    expect(ts.total.g?.masuk).toEqual({ mobil: 1 });
    const py: BarisKeluaranPy[] = ts.zona.z?.n.map((n, i) => ({
      i,
      zona: { z: { n, menunggu: ts.zona.z?.menunggu[i] ?? 0 } },
      zona_kelas: { z: { mobil: n } },
      total: { g: { masuk: i === 2 ? { mobil: 1 } : {}, keluar: {} } },
    })) as BarisKeluaranPy[];
    const t = tabelBanding(metrikPython(py, KELAS), ts, KELAS);
    expect(t.every((b) => b.ok !== false)).toBe(true);
    expect(t.filter((b) => b.ok !== null).every((b) => b.selisih === 0)).toBe(true);
    expect(t.find((b) => b.ukuran === 'masuk g (total)')?.ts).toBe(1);
  });

  test('selisih di luar toleransi ditandai', () => {
    const ts = jalankanMesin(cfg, opsi, frame, KELAS);
    const py: BarisKeluaranPy[] = [0, 1, 2].map((i) => ({
      i,
      zona: { z: { n: 4, menunggu: 0 } },
      zona_kelas: { z: { motor: 4 } },
      total: { g: { masuk: { mobil: 5 }, keluar: {} } },
    }));
    const t = tabelBanding(metrikPython(py, KELAS), ts, KELAS);
    expect(t.find((b) => b.ukuran === 'masuk g (total)')?.ok).toBe(false);
    expect(t.find((b) => b.ukuran === 'zona z rata n')?.ok).toBe(false);
    expect(t.find((b) => b.ukuran === 'zona z selisih abs/frame n')?.ok).toBeNull();
  });
});

describe.skipIf(!fixtureTersedia)('tingkat 1 lewat jalur alat (fixture clip_60s)', () => {
  test('varian A (deteksi + pelacak Python) -> mesin TS: semua baris selisih nol', () => {
    const cfg = JSON.parse(
      readFileSync(path.join(import.meta.dir, '..', 'fixtures', 'lalin', 'config.json'), 'utf8'),
    ) as KonfigPython;
    const meta = bacaJson<{ lebar: number; tinggi: number; fps_efektif: number }>('meta.json');
    const det = bacaJsonl<{ dets: DetLacak[] }>('deteksi.jsonl').map((b) => b.dets);
    const py = metrikPython(bacaJsonl<BarisKeluaranPy>('keluaran_python.jsonl'), KELAS);
    const ts = jalankanMesin(
      cfg,
      { lebar: meta.lebar, tinggi: meta.tinggi, fpsEfektif: meta.fps_efektif },
      det,
      KELAS,
    );
    const t = tabelBanding(py, ts, KELAS);
    expect(t.filter((b) => b.selisih !== 0)).toEqual([]);
  });
});
