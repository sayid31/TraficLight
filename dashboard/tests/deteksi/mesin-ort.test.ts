/**
 * Logika murni praolah/pascaolah ONNX (tanpa model) dan kunci satu-kamera antara sesi live dan snapshot K1.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { buatLayananCctv, GalatCctv } from '../../server/cctv/layanan';
import { kameraLiveAktif, setKameraLiveAktif } from '../../server/deteksi/kunci-kamera';
import {
  bangunTabel,
  bulatGenap,
  hitungLetterbox,
  KELAS_NAMA,
  pascaolah,
  praolah,
} from '../../server/deteksi/mesin-ort';

describe('letterbox / praolah / pascaolah', () => {
  test('bulatGenap meniru round() Python (setengah ke genap)', () => {
    expect([0.5, 1.5, 2.5, 430.5, 2.4, 2.6].map(bulatGenap)).toEqual([0, 2, 2, 430, 2, 3]);
  });

  test('letterbox 1280x574 -> 448x960: skala 0,75, pad atas/bawah 9 piksel', () => {
    const lb = hitungLetterbox(1280, 574, 448, 960);
    expect(lb.r).toBe(0.75);
    expect(lb.nw).toBe(960);
    expect(lb.nh).toBe(430);
    expect(lb.kiri).toBe(0);
    expect(lb.atas).toBe(9);
    // skala balik per sumbu seperti scale_boxes Ultralytics: 960/1280 dan 430/574 (bukan 0,75)
    expect(lb.rx).toBe(0.75);
    expect(lb.ry).toBe(430 / 574);
  });

  test('tabel resize titik-tetap seperti cv2 INTER_LINEAR: bobot berskala 2048, posisi float32', () => {
    const lb = hitungLetterbox(1280, 574, 448, 960);
    const tb = bangunTabel(1280, 574, lb);
    // x=0: posisi sumber 0,5*4/3-0,5 = 0,1667 -> bobot round(0,8333*2048)=1707, round(0,1667*2048)=341
    expect([tb.xi0[0], tb.xi1[0], tb.xa0[0], tb.xa1[0]]).toEqual([0, 1, 1707, 341]);
    // x=959: posisi 1278,83 -> indeks 1278/1279
    expect([tb.xi0[959], tb.xi1[959]]).toEqual([1278, 1279]);
    // pembesaran: posisi < 0 di tepi kiri -> indeks 0, bobot kedua 0; tepi kanan -> indeks terakhir, bobot kedua 0
    const naik = bangunTabel(2, 1, { r: 2, nw: 4, nh: 2, kiri: 0, atas: 0, rx: 2, ry: 2 });
    expect([naik.xi0[0], naik.xa0[0], naik.xa1[0]]).toEqual([0, 2048, 0]);
    expect([naik.xi0[3], naik.xa0[3], naik.xa1[3]]).toEqual([1, 2048, 0]);
  });

  test('praolah: pad 114/255 di luar gambar, isi seragam di dalam, urutan kanal NCHW', () => {
    const w = 8;
    const h = 4;
    const H = 16;
    const W = 16;
    const lb = hitungLetterbox(w, h, H, W);
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      rgb[i * 3] = 255;
      rgb[i * 3 + 1] = 0;
      rgb[i * 3 + 2] = 51;
    }
    const out = new Float32Array(3 * H * W);
    praolah(rgb, w, h, lb, bangunTabel(w, h, lb), H, W, out);
    const pad = 114 / 255;
    expect(out[0]).toBeCloseTo(pad, 5); // sudut kiri-atas = pad
    const tengah = (lb.atas + 1) * W + lb.kiri + 1;
    expect(out[tengah]).toBeCloseTo(1, 5); // kanal R
    expect(out[H * W + tengah]).toBeCloseTo(0, 5); // kanal G
    expect(out[2 * H * W + tengah]).toBeCloseTo(51 / 255, 5); // kanal B
  });

  test('pascaolah: buang skor < conf dan kelas selain mobil/motor/bus/truk; koordinat kembali ke frame asli', () => {
    const lb = hitungLetterbox(1280, 574, 448, 960);
    const out = new Float32Array(4 * 6);
    // [x1,y1,x2,y2,skor,kelas]
    out.set([75, 9 + 75, 150, 9 + 150, 0.9, 3], 0); // motor, lolos
    out.set([0, 0, 10, 10, 0.05, 2], 6); // skor rendah
    out.set([0, 0, 10, 10, 0.9, 0], 12); // kelas 0 (orang): dibuang
    out.set([-20, -20, 2000, 2000, 0.5, 7], 18); // truk, dipotong ke tepi frame
    const d = pascaolah(out, lb, 1280, 574, 0.1);
    expect(d).toHaveLength(12);
    const ry = 430 / 574;
    expect(d.slice(0, 6)).toEqual([
      100,
      expect.closeTo(75 / ry, 9),
      200,
      expect.closeTo(150 / ry, 9),
      expect.closeTo(0.9, 5),
      3,
    ]);
    expect(d.slice(6, 12)).toEqual([0, 0, 1280, 574, 0.5, 7]);
    // KELAS_NAMA kini memuat jenis baru (sepeda/becak/bentor); id COCO lama tidak berubah.
    expect([2, 3, 5, 7].map((i) => KELAS_NAMA[i])).toEqual(['mobil', 'motor', 'bus', 'truk']);
  });
});

describe('satu kamera aktif: sesi live vs snapshot K1', () => {
  afterEach(() => setKameraLiveAktif(null));

  test('selagi sesi live CCTV berjalan, snapshot ditolak 409 KAMERA_SIBUK; setelahnya normal', async () => {
    const l = buatLayananCctv({
      jalurCsv: () => '/tidak/ada.csv',
      jalurPilihan: () => '/tidak/ada.json',
    });
    setKameraLiveAktif('cam-a');
    expect(kameraLiveAktif()).toBe('cam-a');
    const galat = await l.snapshot.ambil('cam-lain').catch((e: unknown) => e);
    expect(galat).toBeInstanceOf(GalatCctv);
    expect(galat).toMatchObject({ status: 409, code: 'KAMERA_SIBUK' });
    setKameraLiveAktif(null);
    const lain = await l.snapshot.ambil('cam-lain').catch((e: unknown) => e);
    expect(lain).toMatchObject({ status: 404, code: 'KAMERA_TIDAK_ADA' });
  });
});
