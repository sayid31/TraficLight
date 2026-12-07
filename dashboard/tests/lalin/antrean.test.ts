import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PengukurAntrean } from '../../server/lalin/antrean';
import { buatCitra, type Citra, maskPoligon } from '../../server/lalin/citra';
import type { KonfigPython } from '../../server/lalin/konfig';
import { MesinLalin } from '../../server/lalin/mesin';
import { bacaBytes, bacaJson, fixtureTersedia } from './fixture-python';

const W = 300;
const H = 300;

/** Zona x 100..199, y 0..199 dengan garis henti di y=200; kendaraan datang dari atas (y kecil). */
const CFG: Pick<KonfigPython, 'lines' | 'zones'> = {
  lines: [{ name: 'H', a: [100, 200], b: [200, 200], from: [150, 50] }],
  zones: [
    {
      name: 'Z',
      garis_henti: 'H',
      points: [
        [100, 0],
        [199, 0],
        [199, 199],
        [100, 199],
      ],
    },
  ],
};

function siapkan(opsiAntrean: Record<string, number> = {}) {
  const latar = buatCitra(W, H, 80); // jalan abu-abu polos
  const mesin = new MesinLalin(CFG, {
    lebar: W,
    tinggi: H,
    fpsEfektif: 10,
    latar,
    opsiAntrean,
  });
  return { mesin, latar };
}

function isi(frame: Citra, y0: number, y1: number, x0 = 100, x1 = 200, nilai = 220) {
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) frame.data.fill(nilai, (y * W + x) * 3, (y * W + x) * 3 + 3);
}

/** Baris pita s (tebal 10 piksel; pita 0 = terdekat garis henti): zona 200 piksel, 20 pita, label = floor((200-y)/10). */
function barisPita(s: number): [number, number] {
  return [Math.min(199, 191 - 10 * s + 0), Math.min(199, 200 - 10 * s)];
}

function isiPita(frame: Citra, s: number) {
  const [a, b] = barisPita(s);
  isi(frame, a, b + 1);
}

function antrean(mesin: MesinLalin, frame: Citra) {
  const a = mesin.perbarui([], frame).zona.Z?.antrean;
  if (!a) throw new Error('antrean tidak terukur');
  return a;
}

describe('antrean piksel (sintetis, port test_counter.py)', () => {
  test('latar sama dengan frame = 0 pita', () => {
    const { mesin, latar } = siapkan();
    const a = antrean(mesin, { ...latar, data: latar.data.slice() });
    expect(a.persen).toBe(0);
    expect(a.pita).toBe(0);
    expect(a.okupansiLatar).toBe(0);
  });

  test('blok depan menempel garis henti: 4 dari 10 pita = 40% dan okupansi latar ~40%', () => {
    const { mesin, latar } = siapkan({ nStrips: 10, gapStrips: 1 });
    const fr = { ...latar, data: latar.data.slice() };
    isi(fr, 120, 200); // 80 piksel terdekat garis henti
    const a = antrean(mesin, fr);
    expect(a.persen).toBe(40);
    expect(a.pita).toBe(4);
    expect(Math.abs(a.okupansiLatar - 40)).toBeLessThanOrEqual(1.5);
  });

  test('celah kecil tetap tersambung, celah besar memutus (n=10, celah 1)', () => {
    const { mesin, latar } = siapkan({ nStrips: 10, gapStrips: 1 });
    let fr = { ...latar, data: latar.data.slice() };
    isi(fr, 160, 200); // pita 0-1 terisi
    isi(fr, 100, 140); // pita 2 kosong (celah 1 pita), pita 3-4 terisi
    expect(antrean(mesin, fr).persen).toBe(50);
    fr = { ...latar, data: latar.data.slice() };
    isi(fr, 160, 200);
    isi(fr, 20, 80); // celah pita 2..6 kosong: kendaraan jauh ini bukan bagian antrean
    expect(antrean(mesin, fr).persen).toBe(20);
  });

  test('bawaan 20 pita: celah 2 pita tersambung, celah 3 pita memutus', () => {
    const { mesin, latar } = siapkan();
    let fr = { ...latar, data: latar.data.slice() };
    isiPita(fr, 0);
    isiPita(fr, 1);
    isiPita(fr, 4); // pita 2 dan 3 kosong = celah 2
    let a = antrean(mesin, fr);
    expect(a.pita).toBe(5);
    expect(a.persen).toBe(25);
    fr = { ...latar, data: latar.data.slice() };
    isiPita(fr, 0);
    isiPita(fr, 1);
    isiPita(fr, 5); // pita 2,3,4 kosong = celah 3 -> putus
    a = antrean(mesin, fr);
    expect(a.pita).toBe(2);
    expect(a.persen).toBe(10);
  });

  test('fraksi pita: pita terisi penuh mendekati 1, pita jauh 0', () => {
    const { mesin, latar } = siapkan();
    const fr = { ...latar, data: latar.data.slice() };
    isiPita(fr, 0);
    const a = antrean(mesin, fr);
    expect(a.fraksi[0] as number).toBeGreaterThan(0.9);
    expect(a.fraksi[10]).toBe(0);
    expect(a.fraksi).toHaveLength(20);
  });

  test('ambang selisih: perubahan <= 30 diabaikan, > 30 dihitung', () => {
    const { mesin, latar } = siapkan();
    let fr = { ...latar, data: latar.data.slice() };
    isi(fr, 0, 200, 100, 200, 110); // +30 (tidak lebih dari ambang)
    expect(antrean(mesin, fr).persen).toBe(0);
    fr = { ...latar, data: latar.data.slice() };
    isi(fr, 0, 200, 100, 200, 111); // +31
    expect(antrean(mesin, fr).persen).toBe(100);
  });

  test('selisih satu kanal saja cukup (maksimum antar kanal)', () => {
    const { mesin, latar } = siapkan();
    const fr = { ...latar, data: latar.data.slice() };
    for (let y = 0; y < 200; y++)
      for (let x = 100; x < 200; x++) fr.data[(y * W + x) * 3 + 2] = 200;
    expect(antrean(mesin, fr).persen).toBe(100);
  });

  test('bintik kecil dibuang oleh buka morfologi', () => {
    const { mesin, latar } = siapkan();
    const fr = { ...latar, data: latar.data.slice() };
    isi(fr, 150, 152, 120, 122, 255); // 2x2 piksel
    const a = antrean(mesin, fr);
    expect(a.persen).toBe(0);
  });

  test('tidak mulai dari garis henti dianggap nol', () => {
    const { mesin, latar } = siapkan({ nStrips: 10, gapStrips: 1 });
    const fr = { ...latar, data: latar.data.slice() };
    isi(fr, 0, 100); // hanya separuh jauh yang terisi
    expect(antrean(mesin, fr).persen).toBe(0);
  });

  test('tanpa latar atau tanpa frame antrean tidak diukur', () => {
    const tanpaLatar = new MesinLalin(CFG, { lebar: W, tinggi: H, fpsEfektif: 10 });
    expect(tanpaLatar.perbarui([], buatCitra(W, H)).zona.Z?.antrean).toBeUndefined();
    const { mesin } = siapkan();
    expect(mesin.perbarui([]).zona.Z?.antrean).toBeUndefined();
  });

  test('ukuran frame atau latar yang tidak sama ditolak', () => {
    const mask = maskPoligon(W, H, [
      [100, 0],
      [199, 0],
      [199, 199],
      [100, 199],
    ]);
    expect(
      () => new PengukurAntrean(mask, W, H, [100, 200], [200, 200], -1, buatCitra(10, 10)),
    ).toThrow('tidak sama dengan frame');
    const p = new PengukurAntrean(mask, W, H, [100, 200], [200, 200], -1, buatCitra(W, H, 80));
    expect(() => p.ukur(buatCitra(10, 10))).toThrow('tidak sama dengan');
  });

  test('zona kosong ditolak', () => {
    expect(
      () =>
        new PengukurAntrean(
          new Uint8Array(W * H),
          W,
          H,
          [100, 200],
          [200, 200],
          -1,
          buatCitra(W, H, 80),
        ),
    ).toThrow('Zona antrean kosong');
  });
});

describe.skipIf(!fixtureTersedia)(
  'Tingkat 1b: antrean piksel pada 20 frame mentah yang sama vs Python (OpenCV)',
  () => {
    type Meta = {
      lebar: number;
      tinggi: number;
      fps_efektif: number;
      zona_antrean: Record<string, { x0: number; y0: number; x1: number; y1: number }>;
      bingkai_mentah: {
        indeks: number;
        berkas: string;
        zona: Record<
          string,
          { antrean: number; okupansi_latar: number; pita: number; fraksi: number[] }
        >;
      }[];
    };
    const cfg = JSON.parse(
      readFileSync(path.join(import.meta.dir, '..', 'fixtures', 'lalin', 'config.json'), 'utf-8'),
    ) as KonfigPython;

    test('antrean % (batas: +-1 pita), mask depan, fraksi, okupansi latar; waktu per frame', () => {
      const meta = bacaJson<Meta>('meta.json');
      const latar: Citra = { lebar: meta.lebar, tinggi: meta.tinggi, data: bacaBytes('latar.rgb') };
      const mesin = new MesinLalin(cfg, {
        lebar: meta.lebar,
        tinggi: meta.tinggi,
        fpsEfektif: meta.fps_efektif,
        latar,
      });
      const nama = Object.keys(meta.zona_antrean)[0] as string;
      const zm = meta.zona_antrean[nama] as { x0: number; y0: number; x1: number; y1: number };
      const mask = maskPoligon(
        meta.lebar,
        meta.tinggi,
        (cfg.zones.find((z) => z.name === nama) as KonfigPython['zones'][number]).points,
      );
      const g = cfg.lines.find((l) => l.name === 'timur') as KonfigPython['lines'][number];
      const sisiDari = Math.sign(
        (g.b[0] - g.a[0]) * (g.from[1] - g.a[1]) - (g.b[1] - g.a[1]) * (g.from[0] - g.a[0]),
      );
      const pengukur = new PengukurAntrean(
        mask,
        meta.lebar,
        meta.tinggi,
        g.a,
        g.b,
        sisiDari,
        latar,
      );
      expect([pengukur.x0, pengukur.y0, pengukur.x1, pengukur.y1]).toEqual([
        zm.x0,
        zm.y0,
        zm.x1,
        zm.y1,
      ]);

      let dalamSatuPita = 0;
      let selisihPitaMaks = 0;
      let pikselMaskBeda = 0;
      let fraksiMaksBeda = 0;
      let occMaksBeda = 0;
      let waktuTotal = 0;
      for (const b of meta.bingkai_mentah) {
        const frame: Citra = { lebar: meta.lebar, tinggi: meta.tinggi, data: bacaBytes(b.berkas) };
        const py = b.zona[nama] as {
          antrean: number;
          okupansi_latar: number;
          pita: number;
          fraksi: number[];
        };
        const t0 = performance.now();
        const ts = mesin.perbarui([], frame).zona[nama]?.antrean;
        waktuTotal += performance.now() - t0;
        if (!ts) throw new Error('antrean tidak terukur');
        const dPita = Math.abs(ts.pita - py.pita);
        selisihPitaMaks = Math.max(selisihPitaMaks, dPita);
        if (dPita <= 1) dalamSatuPita++;
        occMaksBeda = Math.max(occMaksBeda, Math.abs(ts.okupansiLatar - py.okupansi_latar));
        py.fraksi.forEach((f, i) => {
          fraksiMaksBeda = Math.max(fraksiMaksBeda, Math.abs((ts.fraksi[i] as number) - f));
        });
        const fgPy = bacaBytes(`fg_${String(b.indeks).padStart(4, '0')}.bin`);
        const fgTs = pengukur.maskDepan(frame);
        expect(fgTs.length).toBe(fgPy.length);
        for (let i = 0; i < fgPy.length; i++) if (fgPy[i] !== fgTs[i]) pikselMaskBeda++;
      }
      const n = meta.bingkai_mentah.length;
      console.log(
        `[antrean 1b] frame ${n}; dalam +-1 pita ${dalamSatuPita}/${n}; selisih pita maks ${selisihPitaMaks}; ` +
          `piksel mask depan beda ${pikselMaskBeda}; selisih fraksi maks ${fraksiMaksBeda}; ` +
          `selisih okupansi latar maks ${occMaksBeda}; waktu antrean+logika rata-rata ${(waktuTotal / n).toFixed(1)} ms/frame`,
      );
      expect(n).toBeGreaterThanOrEqual(20);
      expect(dalamSatuPita / n).toBeGreaterThanOrEqual(0.95);
      // Terukur identik; bila OpenCV/versi berubah dan ini gagal, lihat log di atas sebelum melonggarkan.
      expect(pikselMaskBeda).toBe(0);
      expect(fraksiMaksBeda).toBe(0);
      expect(selisihPitaMaks).toBe(0);
      expect(waktuTotal / n).toBeLessThan(200);
    });
  },
);
