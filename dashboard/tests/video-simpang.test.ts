/** Pembantu murni video MSE di tile simpang (tanpa DOM, tanpa CCTV). */
import { describe, expect, test } from 'bun:test';
import {
  BATAS_MACET_MS,
  kotakKeLayar,
  LacakMacet,
  pilihKameraMse,
  skalaContain,
  teksAlasanFallback,
} from '../app/lib/live/video-simpang';

describe('pilihKameraMse', () => {
  const kaki = [
    { kameraId: 'a', video: 'jpeg' as const },
    { kameraId: 'b', video: 'mse' as const },
    { kameraId: 'c' },
  ];
  test('desktop: kamera yang ditetapkan server dan sedang dialirkan', () => {
    expect(
      pilihKameraMse(kaki, { seluler: false, terpilih: null, dialirkan: ['a', 'b', 'c'] }),
    ).toBe('b');
  });
  test('tanpa kamera mse (mode rgb / status belum ada) = null', () => {
    expect(
      pilihKameraMse([{ kameraId: 'a' }, { kameraId: 'b', video: 'jpeg' }], {
        seluler: false,
        terpilih: null,
        dialirkan: ['a', 'b'],
      }),
    ).toBeNull();
  });
  test('kamera mse yang tidak dialirkan (tanpa sesi / tidak digambar) = null', () => {
    expect(pilihKameraMse(kaki, { seluler: false, terpilih: null, dialirkan: ['a', 'c'] })).toBe(
      null,
    );
  });
  test('ponsel: hanya bila kamera mse juga yang terpilih; kamera lain tetap JPEG', () => {
    expect(pilihKameraMse(kaki, { seluler: true, terpilih: 'b', dialirkan: ['b'] })).toBe('b');
    expect(pilihKameraMse(kaki, { seluler: true, terpilih: 'a', dialirkan: ['a'] })).toBeNull();
    expect(pilihKameraMse(kaki, { seluler: true, terpilih: null, dialirkan: ['b'] })).toBe('b');
  });
});

describe('skalaContain dan kotakKeLayar', () => {
  test('video 16:9 di elemen persegi: letterbox atas-bawah', () => {
    const s = skalaContain(400, 400, 1280, 720);
    expect(s).not.toBeNull();
    expect(s?.skala).toBeCloseTo(400 / 1280, 6);
    expect(s?.dx).toBeCloseTo(0, 6);
    expect(s?.dy).toBeCloseTo((400 - 225) / 2, 6);
  });
  test('video di elemen yang lebih lebar: pillarbox kiri-kanan', () => {
    const s = skalaContain(800, 300, 640, 480);
    expect(s?.skala).toBeCloseTo(300 / 480, 6);
    expect(s?.dx).toBeCloseTo((800 - 400) / 2, 6);
    expect(s?.dy).toBeCloseTo(0, 6);
  });
  test('ukuran nol/tak sah = null (video belum punya dimensi)', () => {
    expect(skalaContain(400, 300, 0, 0)).toBeNull();
    expect(skalaContain(0, 300, 640, 480)).toBeNull();
    expect(skalaContain(400, 300, Number.NaN, 480)).toBeNull();
  });
  test('kotak video -> kanvas mengikuti skala dan pergeseran', () => {
    const s = skalaContain(400, 400, 1280, 720);
    if (!s) throw new Error('skala null');
    const r = kotakKeLayar({ x1: 640, y1: 360, x2: 1280, y2: 720 }, s);
    expect(r.x).toBeCloseTo(200, 4);
    expect(r.y).toBeCloseTo(s.dy + 360 * s.skala, 4);
    expect(r.w).toBeCloseTo(640 * s.skala, 4);
    expect(r.h).toBeCloseTo(360 * s.skala, 4);
  });
});

describe('LacakMacet', () => {
  test('macet hanya bila currentTime tidak maju lebih dari batas', () => {
    const l = new LacakMacet();
    expect(l.perbarui(0, 1)).toBe(false);
    expect(l.perbarui(3000, 1)).toBe(false);
    expect(l.perbarui(BATAS_MACET_MS, 1)).toBe(false);
    expect(l.perbarui(BATAS_MACET_MS + 1, 1)).toBe(true);
  });
  test('maju = hitungan ulang; setelEulang (video baru) = hitungan ulang', () => {
    const l = new LacakMacet(1000);
    l.perbarui(0, 1);
    expect(l.perbarui(900, 1)).toBe(false);
    expect(l.perbarui(950, 1.5)).toBe(false);
    expect(l.perbarui(1900, 1.5)).toBe(false);
    expect(l.perbarui(2000, 1.5)).toBe(true);
    l.setelEulang();
    expect(l.perbarui(5000, 1.5)).toBe(false);
  });
});

describe('teksAlasanFallback', () => {
  test('tiap alasan punya teks Indonesia tanpa alamat', () => {
    for (const a of ['tak-didukung', 'server-jpeg', 'pemutar-galat', 'buffer-macet'] as const) {
      const t = teksAlasanFallback(a);
      expect(t.length).toBeGreaterThan(10);
      expect(t).not.toMatch(/https?:/);
    }
    expect(teksAlasanFallback('buffer-macet')).toContain('8 detik');
  });
});
