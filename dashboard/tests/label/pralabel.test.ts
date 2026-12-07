import { describe, expect, test } from 'bun:test';
import {
  cariUsulan,
  iou,
  jepitConf,
  saringUsulan,
  usulanDariApi,
} from '../../app/lib/label/pralabel';
import { keadaanAwalLabel, reducerLabel } from '../../app/lib/label/reducer';

const p = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2 });
const api = (kelas: number, cx: number, cy: number, w = 0.1, h = 0.1, skor = 0.8) => ({
  kelas,
  cx,
  cy,
  w,
  h,
  skor,
});

describe('iou dan penyaringan', () => {
  test('iou', () => {
    expect(iou(p(0, 0, 1, 1), p(0, 0, 1, 1))).toBeCloseTo(1);
    expect(iou(p(0, 0, 0.5, 0.5), p(0.5, 0.5, 1, 1))).toBe(0);
    expect(iou(p(0, 0, 0.2, 0.2), p(0.1, 0, 0.3, 0.2))).toBeCloseTo(1 / 3);
  });
  test('usulan tumpang tindih kuat (>0,7) disaring, yang lain tetap', () => {
    const ada = [p(0.1, 0.1, 0.3, 0.3)];
    const u = [p(0.1, 0.1, 0.3, 0.31), p(0.2, 0.1, 0.4, 0.3), p(0.6, 0.6, 0.7, 0.7)];
    expect(saringUsulan(u, ada)).toEqual([u[1], u[2]]);
  });
});

describe('usulanDariApi', () => {
  test('kelas di luar 0-6 dan data rusak dibuang; ID berurutan', () => {
    const r = usulanDariApi(
      [
        api(0, 0.5, 0.5),
        api(7, 0.5, 0.5),
        api(6, 0.2, 0.2),
        api(1, 0.5, 0.5, 0, 0.1),
        api(2, Number.NaN, 0.1),
      ],
      10,
    );
    expect(r.map((u) => [u.id, u.kelas])).toEqual([
      [10, 0],
      [11, 6],
    ]);
    expect(r[0]?.skor).toBe(0.8);
  });
  test('cariUsulan memilih yang terkecil', () => {
    const [a, b] = usulanDariApi([api(1, 0.5, 0.5, 0.6, 0.6), api(0, 0.5, 0.5, 0.1, 0.1)], 1);
    expect(cariUsulan([a, b] as never, 0.5, 0.5)?.id).toBe(2);
    expect(cariUsulan([a, b] as never, 0.95, 0.95)).toBeNull();
  });
  test('jepitConf', () => {
    expect(jepitConf(0.01)).toBe(0.05);
    expect(jepitConf(5)).toBe(0.9);
    expect(jepitConf(Number.NaN)).toBe(0.25);
  });
});

describe('reducer usulan', () => {
  const dasar = reducerLabel(keadaanAwalLabel(), {
    tipe: 'muat',
    kotak: [{ kelas: 1, cx: 0.2, cy: 0.2, w: 0.2, h: 0.2 }],
  });
  const us = usulanDariApi([api(1, 0.2, 0.2, 0.2, 0.2), api(0, 0.6, 0.6), api(2, 0.8, 0.3)], 1);
  const dgn = reducerLabel(dasar, { tipe: 'usulan', usulan: us });

  test('usulan menyaring yang tumpang tindih dan tidak mengubah kotak/kotor', () => {
    expect(dgn.usulan).toHaveLength(2);
    expect(dgn.kotak).toHaveLength(1);
    expect(dgn.kotor).toBe(false);
  });
  test('terima satu: pindah ke kotak, kotor, bisa di-undo', () => {
    const s = reducerLabel(reducerLabel(dgn, { tipe: 'pilihUsulan', id: 2 }), {
      tipe: 'terimaUsulan',
    });
    expect(s.kotak).toHaveLength(2);
    expect(s.usulan).toHaveLength(1);
    expect(s.kotor).toBe(true);
    expect(reducerLabel(s, { tipe: 'undo' }).kotak).toHaveLength(1);
  });
  test('terima semua = satu entri undo', () => {
    const s = reducerLabel(dgn, { tipe: 'terimaSemuaUsulan' });
    expect(s.kotak).toHaveLength(3);
    expect(s.usulan).toHaveLength(0);
    expect(new Set(s.kotak.map((k) => k.id)).size).toBe(3);
    expect(reducerLabel(s, { tipe: 'undo' }).kotak).toHaveLength(1);
  });
  test('buang satu dan buang semua tidak mengubah label', () => {
    const a = reducerLabel(reducerLabel(dgn, { tipe: 'pilihUsulan', id: 3 }), {
      tipe: 'buangUsulan',
    });
    expect(a.usulan.map((u) => u.id)).toEqual([2]);
    const b = reducerLabel(dgn, { tipe: 'buangSemuaUsulan' });
    expect(b.usulan).toHaveLength(0);
    expect(b.kotor).toBe(false);
  });
  test('muat (ganti frame) membuang usulan; memilih kotak melepas pilihan usulan', () => {
    expect(reducerLabel(dgn, { tipe: 'muat', kotak: [] }).usulan).toHaveLength(0);
    const s = reducerLabel(reducerLabel(dgn, { tipe: 'pilihUsulan', id: 2 }), {
      tipe: 'pilih',
      id: 1,
    });
    expect(s.usulanTerpilih).toBeNull();
  });
});
