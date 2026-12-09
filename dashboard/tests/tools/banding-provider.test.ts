import { describe, expect, test } from 'bun:test';
import {
  agregasiParitas,
  catatanToleransi,
  cocokkanKotak,
  dalamToleransiHitung,
  iouKotak,
  ringkasWaktu,
  tabelTeks,
} from '../../tools/banding-provider-logika';

const d = (x1: number, y1: number, x2: number, y2: number, kelas = 0, skor = 0.9) => [
  x1,
  y1,
  x2,
  y2,
  skor,
  kelas,
];

describe('IoU dan pencocokan', () => {
  test('iouKotak', () => {
    expect(iouKotak([0, 0, 10, 10], [0, 0, 10, 10])).toBe(1);
    expect(iouKotak([0, 0, 10, 10], [20, 20, 30, 30])).toBe(0);
    expect(iouKotak([0, 0, 10, 10], [5, 0, 15, 10])).toBeCloseTo(1 / 3, 6);
  });
  test('pencocokan serakah per kelas; kelas beda tidak dipasangkan', () => {
    const a = [...d(0, 0, 10, 10, 0), ...d(50, 50, 60, 60, 1)];
    const b = [...d(0, 0, 10, 10, 1), ...d(1, 0, 11, 10, 0)];
    const c = cocokkanKotak(a, b);
    expect(c.iou).toHaveLength(1);
    expect(c.iou[0]).toBeCloseTo(90 / 110, 6);
    expect(c.jumlahA).toBe(2);
    expect(c.jumlahB).toBe(2);
  });
  test('tiap kotak dipakai sekali (pasangan IoU terbaik menang)', () => {
    const a = d(0, 0, 10, 10);
    const b = [...d(2, 0, 12, 10), ...d(0, 0, 10, 10)];
    const c = cocokkanKotak(a, b);
    expect(c.iou).toEqual([1]);
  });
  test('IoU di bawah 0,5 tidak dipasangkan', () => {
    expect(cocokkanKotak(d(0, 0, 10, 10), d(6, 0, 16, 10)).iou).toHaveLength(0);
  });
});

describe('agregasi', () => {
  test('selisih jumlah <=1, IoU rata-rata, tanpa pasangan', () => {
    const f = [
      { a: d(0, 0, 10, 10), b: d(0, 0, 10, 10) },
      { a: [...d(0, 0, 10, 10), ...d(30, 0, 40, 10)], b: d(0, 0, 10, 10) },
      { a: [], b: [...d(0, 0, 10, 10), ...d(30, 0, 40, 10), ...d(60, 0, 70, 10)] },
      { a: [], b: [] },
    ];
    const r = agregasiParitas(f);
    expect(r.frame).toBe(4);
    expect(r.persenSelisihLe1).toBe(75);
    expect(r.selisihMaks).toBe(3);
    expect(r.pasangan).toBe(2);
    expect(r.tanpaPasanganA).toBe(1);
    expect(r.tanpaPasanganB).toBe(3);
    expect(r.iouRata).toBe(1);
  });
  test('tanpa frame/pasangan: iouRata null, tanpa pembagian nol', () => {
    const r = agregasiParitas([]);
    expect(r.frame).toBe(0);
    expect(r.iouRata).toBeNull();
  });
});

describe('waktu dan toleransi', () => {
  test('ringkasWaktu membuang pemanasan dan menghitung FPS', () => {
    const s = Array.from({ length: 5 }, (_, i) => ({ pra: 5, infer: i < 3 ? 500 : 40, pasca: 5 }));
    const r = ringkasWaktu(s);
    expect(r.dibuang).toBe(3);
    expect(r.frame).toBe(2);
    expect(r.fps).toBe(20);
    expect(r.fpsInferSaja).toBe(25);
  });
  test('dalamToleransiHitung: ±1 atau ±5%', () => {
    expect(dalamToleransiHitung(10, 11)).toBe(true);
    expect(dalamToleransiHitung(100, 105)).toBe(true);
    expect(dalamToleransiHitung(100, 107)).toBe(false);
    expect(dalamToleransiHitung(10, 13)).toBe(false);
  });
  test('catatanToleransi dan tabelTeks tak melempar; tanpa hitungan = tidak diukur', () => {
    const p = agregasiParitas([{ a: d(0, 0, 10, 10), b: d(0, 0, 10, 10) }]);
    const c = catatanToleransi(p, null);
    expect(c[0]?.memenuhi).toBe(true);
    expect(c[1]?.memenuhi).toBe(true);
    expect(c[2]?.nilai).toBe('tidak diukur');
    const c2 = catatanToleransi(p, {
      cpu: { masuk: 10, keluar: 5 },
      dml: { masuk: 14, keluar: 5 },
    });
    expect(c2.find((x) => x.kriteria.includes('masuk'))?.memenuhi).toBe(false);
    expect(c2.find((x) => x.kriteria.includes('keluar'))?.memenuhi).toBe(true);
    const w = ringkasWaktu([{ pra: 1, infer: 2, pasca: 1 }]);
    const t = tabelTeks({
      klip: 'k.mp4',
      model: 'm.onnx',
      stride: 3,
      frame: 1,
      provider: { cpu: 'cpu', dml: 'dml' },
      waktu: { cpu: w, dml: w },
      paritas: p,
      hitungan: null,
      catatan: c,
    });
    expect(t).toContain('USULAN');
    expect(t).toContain('provider aktual');
  });
});
