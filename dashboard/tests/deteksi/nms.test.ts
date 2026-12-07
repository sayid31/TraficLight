/**
 * Logika murni kepala mentah YOLO + NMS (tanpa model) dan pilihan kepala lewat env.
 */
import { describe, expect, test } from 'bun:test';
import { sesuaikanKepala } from '../../server/deteksi/detektor';
import { hitungLetterbox, pascaolahKeluaran } from '../../server/deteksi/mesin-ort';
import {
  dekodeMentah,
  iouKotak,
  jalurModelKepala,
  type Kandidat,
  KELAS_KENDARAAN,
  kenaliKepala,
  kepalaDariEnv,
  nms,
  pascaolahMentah,
} from '../../server/deteksi/nms';

const k = (x1: number, y1: number, x2: number, y2: number, skor: number, kelas = 2): Kandidat => ({
  x1,
  y1,
  x2,
  y2,
  skor,
  kelas,
});

/** Susun keluaran mentah [1, 4+nc, N] (saluran-utama) dari daftar anchor {cx,cy,w,h,skor per kelas}. */
function mentah(
  nc: number,
  anchor: { c: [number, number, number, number]; s: Record<number, number> }[],
) {
  const n = anchor.length;
  const out = new Float32Array((4 + nc) * n);
  anchor.forEach((a, i) => {
    for (let j = 0; j < 4; j++) out[j * n + i] = a.c[j] as number;
    for (const [kelas, skor] of Object.entries(a.s)) out[(4 + Number(kelas)) * n + i] = skor;
  });
  return { out, saluran: 4 + nc, n };
}

describe('NMS', () => {
  test('iouKotak: identik 1, terpisah 0, setengah tumpang tindih', () => {
    expect(iouKotak(k(0, 0, 10, 10, 1), k(0, 0, 10, 10, 1))).toBe(1);
    expect(iouKotak(k(0, 0, 10, 10, 1), k(10, 0, 20, 10, 1))).toBe(0);
    expect(iouKotak(k(0, 0, 10, 10, 1), k(0, 0, 10, 5, 1))).toBeCloseTo(0.5, 10);
  });

  test('tumpang tindih kelas sama: IoU > 0,5 ditekan, IoU = 0,5 tetap (ambang tegas)', () => {
    const a = k(0, 0, 10, 10, 0.9);
    const tekan = k(0, 0, 10, 6, 0.8); // IoU 0,6
    const pas = k(0, 0, 10, 5, 0.7); // IoU 0,5
    expect(nms([a, tekan, pas])).toEqual([a, pas]);
  });

  test('kelas berbeda tidak saling menekan (per kelas); agnostik menekan', () => {
    const mobil = k(0, 0, 10, 10, 0.9, 2);
    const truk = k(0, 0, 10, 10, 0.8, 7);
    expect(nms([mobil, truk])).toEqual([mobil, truk]);
    expect(nms([mobil, truk], 0.5, 300, true)).toEqual([mobil]);
  });

  test('urut skor menurun; skor sama mempertahankan urutan masuk; yang ditekan tidak menekan lagi', () => {
    const a = k(0, 0, 10, 10, 0.5);
    const b = k(100, 0, 110, 10, 0.9);
    const c = k(200, 0, 210, 10, 0.5);
    expect(nms([a, b, c])).toEqual([b, a, c]);
    // rantai: x menekan y (IoU 7/13 > 0,5); y yang sudah ditekan tidak menekan w (IoU y-w 7/13, x-w 0,25)
    const x = k(0, 0, 10, 10, 0.9);
    const y = k(3, 0, 13, 10, 0.8);
    const w = k(6, 0, 16, 10, 0.7);
    expect(nms([w, y, x])).toEqual([x, w]);
  });

  test('batas jumlah maksDet setelah NMS', () => {
    const banyak = Array.from({ length: 10 }, (_v, i) =>
      k(i * 20, 0, i * 20 + 10, 10, 1 - i / 100),
    );
    const h = nms(banyak, 0.5, 3);
    expect(h).toHaveLength(3);
    expect(h.map((x) => x.x1)).toEqual([0, 20, 40]);
  });
});

describe('dekode kepala mentah [1,4+nc,N]', () => {
  test('xywh -> xyxy, argmax semua kelas lalu filter kelas, skor harus > conf', () => {
    const { out, saluran, n } = mentah(8, [
      { c: [50, 40, 20, 10], s: { 2: 0.6, 7: 0.3 } }, // mobil
      { c: [10, 10, 4, 4], s: { 0: 0.9, 2: 0.5 } }, // terbaik orang -> dibuang (tidak dialihkan ke mobil)
      { c: [10, 10, 4, 4], s: { 3: 0.1 } }, // skor = conf -> dibuang
      { c: [30, 30, 6, 8], s: { 3: 0.2, 5: 0.15 } }, // motor
    ]);
    const d = dekodeMentah(out, saluran, n, 0.1, KELAS_KENDARAAN);
    expect(d).toHaveLength(2);
    expect(d[0]).toMatchObject({ x1: 40, y1: 35, x2: 60, y2: 45, kelas: 2 });
    expect(d[0]?.skor).toBeCloseTo(0.6, 6);
    expect(d[1]).toMatchObject({ x1: 27, y1: 26, x2: 33, y2: 34, kelas: 3 });
    expect(dekodeMentah(out, saluran, n, 0.1)).toHaveLength(3); // tanpa filter kelas: orang ikut
  });

  test('pascaolahMentah: NMS lalu skala balik letterbox dan potong ke tepi frame', () => {
    const lb = hitungLetterbox(1280, 574, 448, 960); // skala x 0,75, y 430/574, atas 9
    const ry = 430 / 574;
    const { out, saluran, n } = mentah(8, [
      { c: [112.5, 9 + 112.5 * ry * (4 / 3), 75, 75 * ry * (4 / 3)], s: { 3: 0.9 } }, // -> [100,100,200,200]
      { c: [113, 9 + 113, 75, 75], s: { 3: 0.8 } }, // duplikat -> ditekan
      { c: [5, 9 + 5, 30, 30], s: { 7: 0.5 } }, // truk keluar tepi kiri/atas -> dipotong 0
    ]);
    const d = pascaolahMentah(out, saluran, n, lb, 1280, 574, {
      conf: 0.1,
      kelas: KELAS_KENDARAAN,
    });
    expect(d).toHaveLength(12);
    expect(d.slice(0, 4).map((v) => Math.round(v * 1000) / 1000)).toEqual([100, 100, 200, 200]);
    expect(d[5]).toBe(3);
    expect(d[6]).toBe(0);
    expect(d[7]).toBe(0);
    expect(d[11]).toBe(7);
  });

  test('pascaolahKeluaran memilih kepala dari bentuk; kepala diminta berbeda = galat jelas', () => {
    const lb = hitungLetterbox(1280, 574, 448, 960);
    const e2e = new Float32Array(6);
    e2e.set([75, 84, 150, 159, 0.9, 2]);
    expect(pascaolahKeluaran(e2e, [1, 1, 6], lb, 1280, 574, { conf: 0.1 })).toHaveLength(6);
    const { out, saluran, n } = mentah(80, [
      { c: [100, 100, 20, 20], s: { 2: 0.9 } },
      { c: [300, 100, 20, 20], s: { 5: 0.9 } },
      { c: [500, 100, 20, 20], s: { 9: 0.9 } }, // lampu lalu lintas: dibuang
      { c: [700, 100, 20, 20], s: { 7: 0.9 } },
      { c: [900, 100, 20, 20], s: { 3: 0.9 } },
      { c: [600, 300, 20, 20], s: { 2: 0.9 } },
      { c: [600, 400, 20, 20], s: { 2: 0.05 } },
    ]);
    expect(pascaolahKeluaran(out, [1, saluran, n], lb, 1280, 574, { conf: 0.1 })).toHaveLength(30);
    expect(() =>
      pascaolahKeluaran(out, [1, saluran, n], lb, 1280, 574, { conf: 0.1, kepala: 'e2e' }),
    ).toThrow(/berkepala nms/);
  });

  test('kenaliKepala dari bentuk keluaran', () => {
    expect(kenaliKepala([1, 300, 6])).toBe('e2e');
    expect(kenaliKepala([1, 84, 8820])).toBe('nms');
    expect(() => kenaliKepala([1, 3, 4])).toThrow(/tidak dikenal/);
    expect(() => kenaliKepala([84, 8820])).toThrow(/tidak dikenal/);
  });
});

describe('pilihan kepala lewat env', () => {
  test('DETEKSI_KEPALA: kosong = nms, nms/e2e diterima, lainnya galat', () => {
    expect(kepalaDariEnv(undefined)).toBe('nms');
    expect(kepalaDariEnv(' E2E ')).toBe('e2e');
    expect(kepalaDariEnv('nms')).toBe('nms');
    expect(() => kepalaDariEnv('nsm')).toThrow(/tidak dikenal/);
  });

  test('jalurModelKepala: <nama>.onnx <-> <nama>-nms.onnx; jalur tetap dipakai apa adanya', () => {
    expect(jalurModelKepala('m/yolo26s-448x960.onnx', 'nms')).toBe('m/yolo26s-448x960-nms.onnx');
    expect(jalurModelKepala('m/yolo26s-448x960-nms.onnx', 'nms')).toBe(
      'm/yolo26s-448x960-nms.onnx',
    );
    expect(jalurModelKepala('m/yolo26s-448x960-nms.onnx', 'e2e')).toBe('m/yolo26s-448x960.onnx');
    expect(jalurModelKepala('m/x.onnx', 'nms', true)).toBe('m/x.onnx');
  });

  test('sesuaikanKepala: bawaan nms; DETEKSI_MODEL diisi = jalur tetap, kepala otomatis kecuali diisi', () => {
    const opsi = { model: 'm/yolo26s-448x960.onnx', H: 448 };
    expect(sesuaikanKepala(opsi, {})).toMatchObject({
      model: 'm/yolo26s-448x960-nms.onnx',
      kepala: 'nms',
    });
    expect(sesuaikanKepala(opsi, { DETEKSI_KEPALA: 'e2e' })).toMatchObject({
      model: 'm/yolo26s-448x960.onnx',
      kepala: 'e2e',
    });
    const tetap = sesuaikanKepala(opsi, { DETEKSI_MODEL: 'm/yolo26s-448x960.onnx' });
    expect(tetap.model).toBe('m/yolo26s-448x960.onnx');
    expect(tetap.kepala).toBeUndefined();
    expect(sesuaikanKepala(opsi, { DETEKSI_MODEL: 'x', DETEKSI_KEPALA: 'e2e' }).kepala).toBe('e2e');
    expect(() => sesuaikanKepala(opsi, { DETEKSI_KEPALA: 'salah' })).toThrow();
  });
});
