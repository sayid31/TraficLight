import { describe, expect, test } from 'bun:test';
import {
  adaptorPenanda,
  LABEL_LEBAR_MIN_PX,
  LABEL_MAKS,
  singkatJenis,
  susunLabel,
  titikPenandaKeLayar,
  tulisSaklar,
  uraiSaklar,
} from '../app/lib/live/label-kotak';
import { gambarPenanda } from '../app/lib/live/penanda-live';
import { skalaContain } from '../app/lib/live/video-simpang';
import type { PenandaLive } from '../server/deteksi/kontrak-live';

const r = (x: number, y: number, w: number, h = 20) => ({ x, y, w, h });

describe('preferensi saklar', () => {
  test('bawaan mati; hanya 1/true yang menyala', () => {
    expect(uraiSaklar(null)).toBe(false);
    expect(uraiSaklar(undefined)).toBe(false);
    expect(uraiSaklar('')).toBe(false);
    expect(uraiSaklar('rusak')).toBe(false);
    expect(uraiSaklar('0')).toBe(false);
    expect(uraiSaklar('1')).toBe(true);
    expect(uraiSaklar(' TRUE ')).toBe(true);
  });
  test('tulis lalu baca kembali', () => {
    expect(uraiSaklar(tulisSaklar(true))).toBe(true);
    expect(uraiSaklar(tulisSaklar(false))).toBe(false);
  });
});

describe('transformasi contain penanda', () => {
  const ukuran = { lebar: 1280, tinggi: 720 };
  test('video 16:9 di elemen lebih tinggi: letterbox atas-bawah', () => {
    const s = skalaContain(640, 480, 1280, 720);
    if (!s) throw new Error('skala null');
    expect(s.skala).toBe(0.5);
    expect(titikPenandaKeLayar([0, 0], ukuran, s)).toEqual([0, s.dy]);
    expect(titikPenandaKeLayar([1, 1], ukuran, s)).toEqual([640, s.dy + 360]);
    expect(titikPenandaKeLayar([0.5, 0.5], ukuran, s)).toEqual([320, 240]);
  });
  test('pillarbox (elemen lebih lebar dari video): dx > 0, dy = 0', () => {
    const s = skalaContain(1000, 400, 1280, 720);
    if (!s) throw new Error('skala null');
    expect(s.dx).toBeGreaterThan(0);
    expect(s.dy).toBe(0);
    expect(titikPenandaKeLayar([0, 0], ukuran, s)[0]).toBeCloseTo(s.dx, 9);
    expect(titikPenandaKeLayar([1, 1], ukuran, s)[1]).toBeCloseTo(400, 9);
  });
  test('letterbox: dy > 0, dx = 0', () => {
    const s = skalaContain(640, 480, 1280, 720);
    if (!s) throw new Error('skala null');
    expect(s.dx).toBe(0);
    expect(s.dy).toBe(60);
  });
  test('ukuran video belum diketahui (0): skalaContain null, tidak ada yang digambar', () => {
    expect(skalaContain(640, 480, 0, 0)).toBeNull();
    expect(skalaContain(0, 480, 1280, 720)).toBeNull();
  });
});

/** Konteks kanvas palsu: melacak translate/scale/save/restore dan merekam titik layar serta tebal garis efektif. */
function kanvasPalsu() {
  type M = { sx: number; dx: number; dy: number };
  let m: M = { sx: 1, dx: 0, dy: 0 };
  const tumpuk: M[] = [];
  const titik: [number, number][] = [];
  const tebalStroke: number[] = [];
  const dasar: Record<string, unknown> = {
    lineWidth: 1,
    save: () => tumpuk.push({ ...m }),
    restore: () => {
      m = tumpuk.pop() ?? m;
    },
    translate: (x: number, y: number) => {
      m = { ...m, dx: m.dx + x * m.sx, dy: m.dy + y * m.sx };
    },
    scale: (a: number) => {
      m = { ...m, sx: m.sx * a };
    },
    moveTo: (x: number, y: number) => titik.push([m.dx + x * m.sx, m.dy + y * m.sx]),
    lineTo: (x: number, y: number) => titik.push([m.dx + x * m.sx, m.dy + y * m.sx]),
    stroke: () => tebalStroke.push((g.lineWidth as number) * m.sx),
  };
  const g: Record<string, unknown> = new Proxy(dasar, {
    get: (t, k: string) => (k in t ? t[k] : () => {}),
    set: (t, k: string, v) => {
      t[k] = v;
      return true;
    },
  });
  return { g: g as unknown as CanvasRenderingContext2D, titik, tebalStroke };
}

describe('gambarPenanda di bawah adaptor contain', () => {
  const penanda: PenandaLive = {
    kaki: [
      {
        nama: 'U',
        zonaAntrean: [
          [0, 0],
          [1, 0],
          [1, 1],
        ],
        garisBerhenti: { a: [0, 1], b: [1, 1], dari: [0.5, 0] },
      },
    ],
    areaLain: [],
  };
  test('titik zona jatuh di piksel layar yang benar (pillarbox) dan tebal garis tetap dalam px layar', () => {
    const s = skalaContain(1000, 400, 1280, 720);
    if (!s) throw new Error('skala null');
    const { g, titik, tebalStroke } = kanvasPalsu();
    const a = adaptorPenanda(s);
    g.save();
    g.translate(a.dx, a.dy);
    g.scale(a.skala, a.skala);
    gambarPenanda(g, penanda, { lebar: 1280, tinggi: 720 }, a.skalaGaris);
    g.restore();
    // poligon zona: (0,0), (1,0), (1,1) berurutan di awal rekaman
    expect(titik[0]?.[0]).toBeCloseTo(s.dx, 6);
    expect(titik[0]?.[1]).toBeCloseTo(0, 6);
    expect(titik[1]?.[0]).toBeCloseTo(s.dx + s.lebar, 6);
    expect(titik[2]?.[1]).toBeCloseTo(s.tinggi, 6);
    // stroke zona antrean (tebal dasar 1,5 sejak T4: garis tepi tipis) tetap 1,5 px layar, bukan 1,5 * skala
    expect(tebalStroke[0]).toBeCloseTo(1.5, 6);
  });
  test('letterbox: offset vertikal terpakai', () => {
    const s = skalaContain(640, 480, 1280, 720);
    if (!s) throw new Error('skala null');
    const { g, titik } = kanvasPalsu();
    const a = adaptorPenanda(s);
    g.translate(a.dx, a.dy);
    g.scale(a.skala, a.skala);
    gambarPenanda(g, penanda, { lebar: 1280, tinggi: 720 }, a.skalaGaris);
    expect(titik[0]).toEqual([0, 60]);
    expect(titik[2]).toEqual([640, 420]);
  });
  test('adaptor: skalaGaris = kebalikan skala', () => {
    expect(adaptorPenanda({ skala: 0.5, dx: 0, dy: 60 })).toEqual({
      dx: 0,
      dy: 60,
      skala: 0.5,
      skalaGaris: 2,
    });
  });
});

describe('singkatan jenis', () => {
  test('empat jenis utama dan tiga jenis tambahan', () => {
    expect(['motor', 'mobil', 'bus', 'truk'].map(singkatJenis)).toEqual([
      'mtr',
      'mbl',
      'bus',
      'trk',
    ]);
    expect(['sepeda', 'becak', 'bentor'].map(singkatJenis)).toEqual(['spd', 'bck', 'btr']);
  });
  test('kelas tak dikenal = 4 huruf pertama; kosong = ?', () => {
    expect(singkatJenis('Traktor')).toBe('trak');
    expect(singkatJenis('ab')).toBe('ab');
    expect(singkatJenis('')).toBe('?');
  });
});

describe('susunLabel', () => {
  const area = { w: 480, h: 270 };
  test('chip di atas kotak, berwarna kotak, hanya jenis', () => {
    const [c] = susunLabel([{ r: r(100, 100, 40), kelas: 'motor', warna: '#fab005' }], area);
    expect(c?.teks).toBe('mtr');
    expect(c?.warna).toBe('#fab005');
    expect(c ? c.y + c.h : 0).toBe(100);
  });
  test('kotak sempit, tersembunyi (terkunci) dilewati', () => {
    const hasil = susunLabel(
      [
        { r: r(10, 100, LABEL_LEBAR_MIN_PX - 1), kelas: 'motor', warna: 'a' },
        { r: r(200, 100, 50), kelas: 'mobil', warna: 'b', tersembunyi: true },
        { r: r(300, 100, LABEL_LEBAR_MIN_PX), kelas: 'bus', warna: 'c' },
      ],
      area,
    );
    expect(hasil.map((c) => c.teks)).toEqual(['bus']);
  });
  test('kotak sebagian keluar tepi atas: chip dijepit ke y=0, tidak dilewati', () => {
    const hasil = susunLabel([{ r: r(10, -30, 40, 50), kelas: 'motor', warna: 'a' }], area);
    expect(hasil.length).toBe(1);
    expect(hasil[0]?.y).toBe(0);
  });
  test('alpha kotak dibawa ke chip (kotak keluar memudar)', () => {
    const [c] = susunLabel([{ r: r(10, 100, 40), kelas: 'motor', warna: 'a', alpha: 0.4 }], area);
    expect(c?.alpha).toBe(0.4);
  });
  test('pemilihan stabil: lebar sama dipecah id, urutan masukan tidak berpengaruh', () => {
    const k = (id: number) => ({ r: r(id * 25, 100, 22), kelas: 'motor', warna: `w${id}`, id });
    const maju = [1, 2, 3, 4, 5, 6].map(k);
    const a = susunLabel(maju, area, 3).map((c) => c.warna);
    const b = susunLabel([...maju].reverse(), area, 3).map((c) => c.warna);
    expect(a).toEqual(['w1', 'w2', 'w3']);
    expect(b).toEqual(a);
  });
  test('tidak muat di atas penuh: dijepit ke area', () => {
    const [b] = susunLabel([{ r: r(470, 100, 40), kelas: 'motor', warna: 'a' }], area);
    expect((b?.x ?? 0) + (b?.w ?? 0)).toBeLessThanOrEqual(area.w);
  });
  test('chip bertabrakan: yang lebih lebar menang, yang lain dilewati', () => {
    const hasil = susunLabel(
      [
        { r: r(100, 100, 30), kelas: 'motor', warna: 'kecil' },
        { r: r(105, 102, 60), kelas: 'mobil', warna: 'besar' },
      ],
      area,
    );
    expect(hasil.map((c) => c.warna)).toEqual(['besar']);
  });
  test('batas jumlah label per frame', () => {
    const banyak = Array.from({ length: 200 }, (_, i) => ({
      r: r((i % 20) * 24, 30 + Math.floor(i / 20) * 24, 22),
      kelas: 'motor',
      warna: 'x',
    }));
    expect(susunLabel(banyak, { w: 600, h: 400 }).length).toBeLessThanOrEqual(LABEL_MAKS);
    expect(susunLabel(banyak, { w: 600, h: 400 }, 5).length).toBe(5);
  });
});
