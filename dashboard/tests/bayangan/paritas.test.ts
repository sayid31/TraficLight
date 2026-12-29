/**
 * Paritas mesin lampu bayangan TS terhadap Python (`riset/sumo/pembungkus.py` PengendaliLampu + `max_pressure` /
 * `waktu_tetap`). Fixture dibangkitkan `tests/fixtures/bayangan/buat_fixture.py` (masukan sintetis berbenih 1 Hz,
 * 1800 detik). Dibandingkan per tick: fase, tahap, lama tahap, lama merah, titik keputusan, dan perpindahan.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Keputusan,
  lampuAwal,
  langkahLampu,
  maju,
  type ParamLampu,
  putuskanMaxPressure,
  putuskanWaktuTetap,
} from '../../server/bayangan/mesin';

interface TickPy {
  fase: number;
  tahap: string;
  lama_tahap: number;
  lama_merah: number[];
  dipanggil: boolean;
  pindah: { kaki: number; lama_hijau: number; alasan: string } | null;
}

interface FixturePy {
  nama: string;
  algoritma: 'max_pressure' | 'waktu_tetap';
  param_lampu: ParamLampu;
  ambang: number | null;
  rencana: number[];
  tekanan: number[][];
  tick: TickPy[];
  n_pindah_alasan: Record<string, number>;
}

const DIR = join(import.meta.dir, '..', 'fixtures', 'bayangan');
const KASUS = [
  'max-pressure-benih-7',
  'max-pressure-benih-11',
  'max-pressure-merah-maks-60',
  'waktu-tetap',
];

describe('paritas Python', () => {
  for (const nama of KASUS) {
    test(nama, () => {
      const f = JSON.parse(readFileSync(join(DIR, `${nama}.json`), 'utf8')) as FixturePy;
      const k = lampuAwal(4);
      const hitung: Record<string, number> = {};
      for (let t = 1; t <= f.tick.length; t++) {
        const p = f.tekanan[t - 1];
        let dipanggil = false;
        maju(k, 1);
        const h = langkahLampu(k, f.param_lampu, (kk): Keputusan => {
          dipanggil = true;
          return f.algoritma === 'max_pressure'
            ? putuskanMaxPressure(kk.fase, p, { ambang: f.ambang ?? 0, pindahBilaKosong: true })
            : putuskanWaktuTetap(kk.fase, kk.lamaTahap, f.rencana[kk.fase]);
        });
        const py = f.tick[t - 1];
        const ctx = `${nama} t=${t}`;
        expect({ ctx, fase: k.fase, tahap: k.tahap as string }).toEqual({
          ctx,
          fase: py.fase,
          tahap: py.tahap,
        });
        expect(k.lamaTahap).toBeCloseTo(py.lama_tahap, 9);
        for (let i = 0; i < 4; i++) expect(k.lamaMerah[i]).toBeCloseTo(py.lama_merah[i], 9);
        expect({ ctx, dipanggil }).toEqual({ ctx, dipanggil: py.dipanggil });
        const pindahTs: TickPy['pindah'] = h.pindah
          ? { kaki: h.pindah.fase, lama_hijau: h.pindah.lamaHijau, alasan: h.pindah.alasan.jenis }
          : null;
        expect({ ctx, pindah: pindahTs }).toEqual({ ctx, pindah: py.pindah });
        if (h.pindah) hitung[h.pindah.alasan.jenis] = (hitung[h.pindah.alasan.jenis] ?? 0) + 1;
      }
      expect(hitung).toEqual(f.n_pindah_alasan);
    });
  }

  test('fixture mencakup hijau maks, merah terlama, dan keputusan algoritma', () => {
    const semua: Record<string, number> = {};
    for (const nama of KASUS) {
      const f = JSON.parse(readFileSync(join(DIR, `${nama}.json`), 'utf8')) as FixturePy;
      for (const [k, v] of Object.entries(f.n_pindah_alasan)) semua[k] = (semua[k] ?? 0) + v;
    }
    expect(semua.algoritma).toBeGreaterThan(0);
    expect(semua.hijau_maks).toBeGreaterThan(0);
    expect(semua.merah_maks).toBeGreaterThan(0);
  });
});
