import { describe, expect, test } from 'bun:test';
import {
  cariSasaran,
  dariLayarP,
  dariYolo,
  geserKotak,
  geserPandang,
  hitungPerKelas,
  jepitPandang,
  type KotakLabel,
  keLayarP,
  keYolo,
  kotakBaruDariSeret,
  PANDANG_AWAL,
  rasioBeda,
  titikPegangan,
  ubahUkuran,
  ukuranMinNorm,
  zoomKe,
} from '../../app/lib/label/kotak';

const W = { lebar: 1000, tinggi: 500 };
const MIN = ukuranMinNorm({ lebar: 1280, tinggi: 574 });
const kotak = (
  id: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  kelas = 0,
): KotakLabel => ({ id, kelas, x1, y1, x2, y2 });

describe('konversi YOLO', () => {
  test('bolak-balik dan dibulatkan 6 desimal', () => {
    const y = { kelas: 2, cx: 0.5, cy: 0.4, w: 0.2, h: 0.1 };
    const k = dariYolo(y, 7);
    expect(k.id).toBe(7);
    expect(k.x1).toBeCloseTo(0.4);
    expect(keYolo(k)).toEqual(y);
  });
  test('kotak di tepi tidak keluar dari 0..1', () => {
    const y = keYolo(kotak(1, -0.2, 0.9, 1.3, 1.5));
    expect(y.cx - y.w / 2).toBeGreaterThanOrEqual(0);
    expect(y.cx + y.w / 2).toBeLessThanOrEqual(1 + 1e-9);
    expect(y.cy + y.h / 2).toBeLessThanOrEqual(1 + 1e-9);
  });
  test('sudut terbalik dirapikan', () => {
    const y = keYolo(kotak(1, 0.6, 0.6, 0.2, 0.2));
    expect(y.w).toBeCloseTo(0.4);
  });
});

describe('keYolo kasus tepi dan acak', () => {
  const sah = (y: ReturnType<typeof keYolo>) => {
    const t = 1e-6;
    expect(y.w).toBeGreaterThan(0);
    expect(y.h).toBeGreaterThan(0);
    for (const v of [y.cx, y.cy, y.w, y.h]) expect(v >= 0 && v <= 1).toBe(true);
    expect(y.cx - y.w / 2).toBeGreaterThanOrEqual(-t);
    expect(y.cx + y.w / 2).toBeLessThanOrEqual(1 + t);
    expect(y.cy - y.h / 2).toBeGreaterThanOrEqual(-t);
    expect(y.cy + y.h / 2).toBeLessThanOrEqual(1 + t);
  };
  test('degenerate (lebar/tinggi 0), di pojok, NaN', () => {
    sah(keYolo(kotak(1, 0.5, 0.5, 0.5, 0.5)));
    sah(keYolo(kotak(1, 1, 1, 1, 1)));
    sah(keYolo(kotak(1, 0, 0, 0, 0)));
    sah(keYolo(kotak(1, 0.3, 0.2, 0.3000001, 0.9)));
    sah(keYolo(kotak(1, Number.NaN, 0.2, 0.5, Number.POSITIVE_INFINITY)));
    sah(keYolo(kotak(1, -5, -5, 7, 7)));
  });
  test('acak (seed tetap)', () => {
    let seed = 12345;
    const r = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    for (let i = 0; i < 2000; i++) {
      const edge = () => [0, 1, r(), r() * 1e-7, 1 - r() * 1e-7][Math.floor(r() * 5)] as number;
      sah(keYolo(kotak(1, edge(), edge(), edge(), edge())));
    }
  });
});

describe('ukuran minimum dan kotak baru', () => {
  test('4 px gambar', () => {
    expect(MIN.w).toBeCloseTo(4 / 1280);
    expect(MIN.h).toBeCloseTo(4 / 574);
  });
  test('klik tanpa seret tidak membuat kotak', () => {
    expect(kotakBaruDariSeret(1, 0, [0.5, 0.5], [0.5001, 0.5001], MIN)).toBeNull();
  });
  test('seret ke segala arah, dijepit 0..1', () => {
    const k = kotakBaruDariSeret(1, 3, [0.9, 0.9], [1.4, -0.3], MIN);
    expect(k).toMatchObject({ kelas: 3, x1: 0.9, x2: 1, y1: 0, y2: 0.9 });
  });
});

describe('geser dan ubah ukuran', () => {
  test('geser menjaga ukuran dan tetap di dalam gambar', () => {
    const k = geserKotak(kotak(1, 0.1, 0.1, 0.3, 0.2), 5, -5);
    expect(k.x2).toBeCloseTo(1);
    expect(k.x2 - k.x1).toBeCloseTo(0.2);
    expect(k.y1).toBe(0);
    expect(k.y2 - k.y1).toBeCloseTo(0.1);
  });
  test('pegangan sudut dan sisi', () => {
    const k = kotak(1, 0.2, 0.2, 0.6, 0.6);
    expect(ubahUkuran(k, 'se', [0.8, 0.9], MIN)).toMatchObject({
      x1: 0.2,
      y1: 0.2,
      x2: 0.8,
      y2: 0.9,
    });
    const e = ubahUkuran(k, 'w', [0.1, 0.9], MIN);
    expect(e.x1).toBe(0.1);
    expect(e.y1).toBe(0.2);
    expect(e.y2).toBe(0.6);
  });
  test('tidak melewati sisi seberang (ukuran minimum tetap)', () => {
    const k = ubahUkuran(kotak(1, 0.2, 0.2, 0.6, 0.6), 'e', [0.1, 0.4], MIN);
    expect(k.x2 - k.x1).toBeCloseTo(MIN.w);
    expect(k.x1).toBe(0.2);
  });
  test('titik pegangan', () => {
    const k = kotak(1, 0.2, 0.2, 0.6, 0.4);
    expect(titikPegangan(k, 'nw')).toEqual([0.2, 0.2]);
    expect(titikPegangan(k, 's')).toEqual([0.4, 0.4]);
    expect(titikPegangan(k, 'e')).toEqual([0.6, 0.30000000000000004]);
  });
});

describe('hit-test', () => {
  const a = kotak(1, 0.1, 0.1, 0.9, 0.9);
  const b = kotak(2, 0.4, 0.4, 0.5, 0.5);
  const hit = (x: number, y: number, terpilih: number | null, tol = 8) =>
    cariSasaran([a, b], terpilih, x * W.lebar, y * W.tinggi, PANDANG_AWAL, W, tol);
  test('badan: kotak terkecil yang memuat titik menang', () => {
    expect(hit(0.45, 0.45, null)).toEqual({ tipe: 'badan', id: 2 });
    expect(hit(0.2, 0.2, null)).toEqual({ tipe: 'badan', id: 1 });
  });
  test('area kosong = null', () => {
    expect(hit(0.02, 0.02, null)).toBeNull();
  });
  test('pegangan hanya pada kotak terpilih, sudut menang atas badan', () => {
    expect(hit(0.1, 0.1, 1)).toEqual({ tipe: 'pegangan', id: 1, pegangan: 'nw' });
    expect(hit(0.1, 0.1, null)).toEqual({ tipe: 'badan', id: 1 });
    expect(hit(0.5, 0.9, 1)).toEqual({ tipe: 'pegangan', id: 1, pegangan: 's' });
  });
  test('toleransi dalam piksel layar', () => {
    expect(hit(0.1 - 5 / W.lebar, 0.1, 1, 8)).toMatchObject({ tipe: 'pegangan' });
    expect(hit(0.1 - 30 / W.lebar, 0.1, 1, 8)).toBeNull();
  });
});

describe('zoom dan geser', () => {
  test('layar <-> norm bolak-balik', () => {
    const p = { skala: 2.5, fx: -0.7, fy: -0.4 };
    const [sx, sy] = keLayarP(p, [0.3, 0.6], W);
    const [nx, ny] = dariLayarP(p, sx, sy, W);
    expect(nx).toBeCloseTo(0.3);
    expect(ny).toBeCloseTo(0.6);
  });
  test('zoom menjaga titik di bawah kursor', () => {
    const p = zoomKe(PANDANG_AWAL, 3, 300, 100, W);
    expect(p.skala).toBe(3);
    const [nx, ny] = dariLayarP(p, 300, 100, W);
    expect(nx).toBeCloseTo(0.3);
    expect(ny).toBeCloseTo(0.2);
  });
  test('skala dijepit 1..8 dan offset tidak keluar batas', () => {
    expect(zoomKe(PANDANG_AWAL, 100, 0, 0, W).skala).toBe(8);
    expect(zoomKe(PANDANG_AWAL, 0.01, 500, 250, W)).toEqual(PANDANG_AWAL);
    const g = geserPandang({ skala: 2, fx: -0.5, fy: -0.5 }, -9999, 9999, W);
    expect(g.fx).toBe(-1);
    expect(g.fy).toBe(0);
    expect(jepitPandang({ skala: 4, fx: 1, fy: -9 })).toEqual({ skala: 4, fx: 0, fy: -3 });
  });
});

describe('lain-lain', () => {
  test('hitung per kelas', () => {
    const j = hitungPerKelas([{ kelas: 0 }, { kelas: 0 }, { kelas: 6 }, { kelas: 9 }]);
    expect(j).toEqual([2, 0, 0, 0, 0, 0, 1]);
  });
  test('rasio beda lebih dari 1%', () => {
    expect(rasioBeda({ lebar: 1280, tinggi: 574 }, { lebar: 1280, tinggi: 574 })).toBe(false);
    expect(rasioBeda({ lebar: 1280, tinggi: 576 }, { lebar: 1280, tinggi: 574 })).toBe(false);
    expect(rasioBeda({ lebar: 1280, tinggi: 720 }, { lebar: 1280, tinggi: 574 })).toBe(true);
  });
});
