/** Pembantu murni video MSE di tile simpang (tanpa DOM, tanpa CCTV). */
import { describe, expect, test } from 'bun:test';
import {
  alasanSementara,
  BATAS_MACET_MS,
  catatGagalMse,
  gagalMse,
  JEDA_COBA_ULANG_MS,
  jadwalCobaLagiMse,
  kotakKeLayar,
  LacakMacet,
  MAKS_COBA_ULANG,
  mulaiCobaLagiMse,
  pilihKameraMse,
  skalaContain,
  teksAlasanFallback,
} from '../app/lib/live/video-simpang';

describe('pilihKameraMse', () => {
  const kaki = [
    { kameraId: 'a', video: 'jpeg' as const },
    { kameraId: 'b', video: 'mse' as const },
    { kameraId: 'c', video: 'mse' as const },
    { kameraId: 'd' },
  ];
  test('semua kamera mse yang dialirkan (bukan hanya satu)', () => {
    expect(pilihKameraMse(kaki, { dialirkan: ['a', 'b', 'c', 'd'] })).toEqual(['b', 'c']);
  });
  test('tanpa kamera mse (mode rgb / status belum ada) = kosong', () => {
    expect(
      pilihKameraMse([{ kameraId: 'a' }, { kameraId: 'b', video: 'jpeg' }], {
        dialirkan: ['a', 'b'],
      }),
    ).toEqual([]);
  });
  test('kamera mse yang tidak dialirkan (ponsel: tile lain tidak digambar) tidak dipilih', () => {
    expect(pilihKameraMse(kaki, { dialirkan: ['b'] })).toEqual(['b']);
    expect(pilihKameraMse(kaki, { dialirkan: ['a', 'd'] })).toEqual([]);
  });
});

describe('fallback MSE per tile dan coba ulang', () => {
  const T0 = 1_000_000;
  test('kegagalan satu kamera tidak memengaruhi kamera lain', () => {
    const m = catatGagalMse({}, 'a', 'buffer-macet', T0);
    expect(gagalMse(m, 'a')?.alasan).toBe('buffer-macet');
    expect(gagalMse(m, 'b')).toBeNull();
    const m2 = catatGagalMse(m, 'b', 'pemutar-galat', T0);
    expect(gagalMse(m2, 'a')).toEqual(gagalMse(m, 'a'));
  });
  test('alasan sementara dijadwalkan ulang 45 dtk; permanen tidak', () => {
    const m = catatGagalMse({}, 'a', 'buffer-macet', T0);
    expect(m.a?.ulangMs).toBe(T0 + JEDA_COBA_ULANG_MS);
    expect(jadwalCobaLagiMse(m, T0 + 5000)).toEqual([['a', JEDA_COBA_ULANG_MS - 5000]]);
    for (const a of ['tak-didukung', 'server-jpeg'] as const) {
      const p = catatGagalMse({}, 'a', a, T0);
      expect(p.a?.ulangMs).toBeNull();
      expect(jadwalCobaLagiMse(p, T0)).toEqual([]);
      expect(mulaiCobaLagiMse(p, 'a')).toBe(p);
    }
    expect(alasanSementara('pemutar-galat')).toBe(true);
    expect(alasanSementara('tak-didukung')).toBe(false);
  });
  test('panggilan ganda saat sudah gagal diabaikan', () => {
    const m = catatGagalMse({}, 'a', 'buffer-macet', T0);
    expect(catatGagalMse(m, 'a', 'pemutar-galat', T0 + 1)).toBe(m);
  });
  test('coba lagi: tile kembali ke video, jeda berlipat, maks lalu menetap JPEG', () => {
    let m = catatGagalMse({}, 'a', 'buffer-macet', T0);
    let t = T0;
    const jeda: number[] = [];
    for (let i = 0; i < MAKS_COBA_ULANG; i++) {
      jeda.push((m.a?.ulangMs ?? 0) - t);
      t = m.a?.ulangMs ?? t;
      m = mulaiCobaLagiMse(m, 'a');
      expect(gagalMse(m, 'a')).toBeNull(); // sedang mencoba MSE lagi
      expect(jadwalCobaLagiMse(m, t)).toEqual([]);
      m = catatGagalMse(m, 'a', 'buffer-macet', t);
    }
    expect(jeda).toEqual([45_000, 90_000, 180_000]);
    expect(gagalMse(m, 'a')?.gagalKali).toBe(MAKS_COBA_ULANG + 1);
    expect(m.a?.ulangMs).toBeNull(); // menetap JPEG sampai live ulang (peta direset)
  });
  test('mulaiCobaLagi hanya memengaruhi kamera itu', () => {
    let m = catatGagalMse({}, 'a', 'buffer-macet', T0);
    m = catatGagalMse(m, 'b', 'buffer-macet', T0);
    m = mulaiCobaLagiMse(m, 'a');
    expect(gagalMse(m, 'a')).toBeNull();
    expect(gagalMse(m, 'b')).not.toBeNull();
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
