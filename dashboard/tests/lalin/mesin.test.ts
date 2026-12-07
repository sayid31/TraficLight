import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Kotak } from '../../server/lalin/geometri';
import type { KonfigPython } from '../../server/lalin/konfig';
import { type DeteksiLacak, MesinLalin, type OpsiMesin } from '../../server/lalin/mesin';
import { bacaJson, bacaJsonl, fixtureTersedia } from './fixture-python';

const W = 300;
const H = 300;
// Garis horizontal y=100 dari x=50 sampai x=250; kendaraan "datang" dari atas (y kecil)
const GARIS: KonfigPython['lines'][number] = {
  name: 'L',
  a: [50, 100],
  b: [250, 100],
  from: [150, 20],
};
const PCU = { mobil: 1, motor: 0.25 };

/** Kotak 20x20 yang titik jangkar bawahnya (x, y). */
function kotakDi(x: number, y: number): Kotak {
  return [x - 10, y - 20, x + 10, y];
}

function det(id: number, kotak: Kotak, kelas: string): DeteksiLacak {
  return { id, kotak, kelas };
}

function buat(
  cfg: Pick<KonfigPython, 'lines' | 'zones'> = { lines: [GARIS], zones: [] },
  opsi: Partial<OpsiMesin> = {},
) {
  return new MesinLalin(cfg, {
    lebar: W,
    tinggi: H,
    fpsEfektif: 10,
    pcu: PCU,
    stillSec: 1.5,
    ...opsi,
  });
}

describe('garis: hitung lintasan (port test_counter.py)', () => {
  test('menyilang dari kedua arah', () => {
    const m = buat();
    m.perbarui([det(1, kotakDi(150, 90), 'mobil'), det(2, kotakDi(120, 110), 'motor')]);
    m.perbarui([det(1, kotakDi(150, 110), 'mobil'), det(2, kotakDi(120, 90), 'motor')]);
    const r = m.ringkasan().L;
    expect(r?.masuk.total).toBe(1);
    expect(r?.masuk.perKelas).toEqual({ mobil: 1 });
    expect(r?.keluar.total).toBe(1);
    expect(r?.keluar.perKelas).toEqual({ motor: 1 });
    expect(r?.keluar.pcu).toBeCloseTo(0.25, 10);
  });

  test('menyilang berkali-kali dihitung sekali', () => {
    const m = buat();
    for (const y of [90, 110, 90, 110, 90]) m.perbarui([det(1, kotakDi(150, y), 'mobil')]);
    expect(m.ringkasan().L?.masuk.total).toBe(1);
    expect(m.ringkasan().L?.keluar.total).toBe(0);
  });

  test('titik tepat di garis ditunda lalu tetap dihitung; menyentuh lalu kembali bukan lintasan', () => {
    let m = buat();
    for (const y of [98, 100, 102]) m.perbarui([det(1, kotakDi(150, y), 'mobil')]);
    expect(m.ringkasan().L?.masuk.total).toBe(1);
    m = buat();
    for (const y of [98, 100, 98]) m.perbarui([det(1, kotakDi(150, y), 'mobil')]);
    expect(m.ringkasan().L?.masuk.total).toBe(0);
    expect(m.ringkasan().L?.keluar.total).toBe(0);
  });

  test.each([30, 280])('di luar ujung garis (x=%d) tidak dihitung', (x) => {
    const m = buat();
    m.perbarui([det(1, kotakDi(x, 90), 'mobil')]);
    m.perbarui([det(1, kotakDi(x, 110), 'mobil')]);
    expect(m.ringkasan().L?.masuk.total).toBe(0);
    expect(m.ringkasan().L?.keluar.total).toBe(0);
  });

  test('tepat di ujung segmen (t = 0 dan t = 1) masih dihitung', () => {
    const m = buat();
    m.perbarui([det(1, kotakDi(50, 90), 'mobil'), det(2, kotakDi(250, 90), 'mobil')]);
    m.perbarui([det(1, kotakDi(50, 110), 'mobil'), det(2, kotakDi(250, 110), 'mobil')]);
    expect(m.ringkasan().L?.masuk.total).toBe(2);
  });

  test('pelacak hilang di tengah lintasan: tetap dihitung saat muncul kembali', () => {
    const m = buat();
    m.perbarui([det(1, kotakDi(150, 90), 'mobil')]);
    for (let i = 0; i < 20; i++) m.perbarui([]);
    const hasil = m.perbarui([det(1, kotakDi(150, 110), 'mobil')]);
    expect(hasil.peristiwa).toEqual([
      { bingkai: 22, garis: 'L', arah: 'masuk', id: 1, kelas: 'mobil' },
    ]);
    expect(m.peristiwa).toHaveLength(1);
  });

  test('pembersihan tiap 300 frame membuang track tak terlihat > 150 frame (titik sebelumnya hilang)', () => {
    const m = buat();
    m.perbarui([det(1, kotakDi(150, 90), 'mobil')]);
    for (let i = 0; i < 298; i++) m.perbarui([det(2, kotakDi(20, 20), 'motor')]);
    m.perbarui([det(2, kotakDi(20, 20), 'motor')]); // frame 300: track 1 (terakhir terlihat frame 1) dibuang
    expect(m.jumlahBingkai).toBe(300);
    m.perbarui([det(1, kotakDi(150, 110), 'mobil')]);
    expect(m.ringkasan().L?.masuk.total).toBe(0); // tanpa titik sebelumnya: tidak ada lintasan

    // Bila belum sampai 300 frame, track yang sama masih dihitung
    const n = buat();
    n.perbarui([det(1, kotakDi(150, 90), 'mobil')]);
    for (let i = 0; i < 200; i++) n.perbarui([det(2, kotakDi(20, 20), 'motor')]);
    n.perbarui([det(1, kotakDi(150, 110), 'mobil')]);
    expect(n.ringkasan().L?.masuk.total).toBe(1);
  });

  test('track yang terlihat baru-baru ini tidak dibuang saat pembersihan', () => {
    const m = buat();
    for (let i = 0; i < 299; i++) m.perbarui([det(1, kotakDi(150, 90), 'mobil')]);
    m.perbarui([det(1, kotakDi(150, 90), 'mobil')]); // frame 300
    m.perbarui([det(1, kotakDi(150, 110), 'mobil')]);
    expect(m.ringkasan().L?.masuk.total).toBe(1);
  });

  test('garis dengan titik from di garis: tanda 0, tidak pernah "masuk"', () => {
    const m = buat({
      lines: [{ name: 'L', a: [50, 100], b: [250, 100], from: [150, 100] }],
      zones: [],
    });
    m.perbarui([det(1, kotakDi(150, 90), 'mobil')]);
    m.perbarui([det(1, kotakDi(150, 110), 'mobil')]);
    expect(m.ringkasan().L?.masuk.total).toBe(0);
    expect(m.ringkasan().L?.keluar.total).toBe(1);
  });
});

describe('zona: jumlah, menunggu, okupansi', () => {
  test('kendaraan diam dihitung menunggu setelah riwayat penuh', () => {
    const zona = {
      name: 'Z',
      points: [
        [0, 150],
        [299, 150],
        [299, 299],
        [0, 299],
      ] as [number, number][],
    };
    const m = buat({ lines: [], zones: [zona] }, { fpsEfektif: 10, stillSec: 1.5 }); // 15 frame diam
    expect(m.bingkaiRiwayat).toBe(15);
    for (let i = 0; i < 15; i++) {
      const h = m.perbarui([
        det(1, kotakDi(100, 200), 'mobil'),
        det(2, kotakDi(20 + 5 * i, 260), 'motor'),
      ]);
      expect(h.zona.Z?.n).toBe(2);
      expect(h.zona.Z?.menunggu).toBe(i === 14 ? 1 : 0); // yang bergerak tidak pernah menunggu
    }
  });

  test('panjang riwayat memakai pembulatan setengah ke genap', () => {
    // 7,5 bingkai -> 8 (genap); 6,5 -> 6; 0,3 -> minimal 2
    expect(buat({ lines: [], zones: [] }, { fpsEfektif: 5, stillSec: 1.5 }).bingkaiRiwayat).toBe(8);
    expect(
      buat({ lines: [], zones: [] }, { fpsEfektif: 6.5 / 1.5, stillSec: 1.5 }).bingkaiRiwayat,
    ).toBe(6);
    expect(buat({ lines: [], zones: [] }, { fpsEfektif: 0.2, stillSec: 1.5 }).bingkaiRiwayat).toBe(
      2,
    );
  });

  test('ambang jarak diam = stillFrac x diagonal', () => {
    const m = buat({ lines: [], zones: [] }, { stillFrac: 0.01 });
    expect(m.jarakDiamPx).toBeCloseTo(0.01 * Math.hypot(W, H), 10);
  });

  test('okupansi zona: gabungan kotak, tidak dihitung dua kali; kotak di luar zona tidak menambah', () => {
    const zona = {
      name: 'Z',
      points: [
        [0, 0],
        [99, 0],
        [99, 99],
        [0, 99],
      ] as [number, number][],
    }; // 100x100 piksel
    const m = buat({ lines: [], zones: [zona] });
    const separuh: Kotak = [0, 0, 49, 99]; // 50x100 piksel = separuh zona
    expect(m.perbarui([det(1, separuh, 'mobil')]).zona.Z?.okupansi).toBe(50);
    const r = m.perbarui([
      det(1, separuh, 'mobil'),
      det(2, separuh, 'motor'),
      det(3, [200, 200, 250, 250], 'mobil'),
    ]);
    expect(r.zona.Z?.okupansi).toBe(50);
    expect(r.zona.Z?.n).toBe(2);
    expect(r.zona.Z?.perKelas).toEqual({ mobil: 1, motor: 1 });
  });

  test('titik acuan tepat di tepi/sudut poligon dihitung', () => {
    const zona = {
      name: 'Z',
      points: [
        [100, 100],
        [200, 100],
        [200, 200],
        [100, 200],
      ] as [number, number][],
    };
    const m = buat({ lines: [], zones: [zona] });
    const r = m.perbarui([
      det(1, kotakDi(100, 200), 'mobil'), // sudut kiri-bawah
      det(2, kotakDi(150, 100), 'mobil'), // tepi atas
      det(3, kotakDi(200, 150), 'motor'), // tepi kanan
      det(4, kotakDi(99, 150), 'motor'), // tepat di luar
    ]);
    expect(r.zona.Z?.n).toBe(3);
    expect(r.zona.Z?.pcu).toBeCloseTo(2.25, 10);
  });

  test('kotak sebagian di luar frame dipotong pada okupansi', () => {
    const zona = {
      name: 'Z',
      points: [
        [0, 0],
        [99, 0],
        [99, 99],
        [0, 99],
      ] as [number, number][],
    };
    const m = buat({ lines: [], zones: [zona] });
    expect(m.perbarui([det(1, [-50, -50, 49, 99], 'mobil')]).zona.Z?.okupansi).toBe(50);
  });

  test('kotak di luar frame dipotong dulu (seperti clip_boxes Ultralytics) sebelum titik acuan', () => {
    const zona = {
      name: 'Z',
      points: [
        [0, 250],
        [W, 250],
        [W, H],
        [0, H],
      ] as [number, number][],
    };
    const m = buat({ lines: [], zones: [zona] });
    // jangkar bawah asli y=340 (di luar zona); setelah dipotong y=300 (tepi zona, termasuk)
    const h = m.perbarui([det(1, [100, 260, 140, 340], 'mobil')]);
    expect(h.zona.Z?.n).toBe(1);
    expect(h.deteksi[0]?.kotak).toEqual([100, 260, 140, 300]);
    // kotak di dalam frame tidak berubah (objek yang sama)
    const k: Kotak = [10, 10, 20, 20];
    expect(m.perbarui([det(2, k, 'motor')]).deteksi[0]?.kotak).toBe(k);
  });

  test('garis_henti yang tidak ada dilaporkan hanya bila latar diberikan', () => {
    const zona = {
      name: 'Z',
      garis_henti: 'H',
      points: [
        [0, 0],
        [99, 0],
        [99, 99],
        [0, 99],
      ] as [number, number][],
    };
    expect(() => buat({ lines: [], zones: [zona] })).not.toThrow();
    const latar = { lebar: W, tinggi: H, data: new Uint8Array(W * H * 3) };
    expect(() => buat({ lines: [], zones: [zona] }, { latar })).toThrow(
      "garis_henti 'H' tidak ada",
    );
    expect(() => buat({ lines: [], zones: [] }, { latar: { ...latar, lebar: 10 } })).toThrow(
      'tidak sama dengan video',
    );
  });
});

describe.skipIf(!fixtureTersedia)(
  'Tingkat 1a: logika murni vs keluaran Python (fixture clip_60s, stride 3)',
  () => {
    type BarisDeteksi = { i: number; dets: [number, number, number, number, number, string][] };
    type BarisKeluaran = {
      i: number;
      zona: Record<string, { n: number; pcu: number; menunggu: number; okupansi: number }>;
      zona_kelas: Record<string, Record<string, number>>;
      diam: number[];
      total: Record<string, { masuk: Record<string, number>; keluar: Record<string, number> }>;
      peristiwa: [string, string, number, string][];
    };
    const cfg = JSON.parse(
      readFileSync(path.join(import.meta.dir, '..', 'fixtures', 'lalin', 'config.json'), 'utf-8'),
    ) as KonfigPython;

    test('hitungan garis, jumlah/menunggu per zona, diam, okupansi, peristiwa SAMA persis tiap frame', () => {
      const meta = bacaJson<{ lebar: number; tinggi: number; fps_efektif: number }>('meta.json');
      const deteksi = bacaJsonl<BarisDeteksi>('deteksi.jsonl');
      const keluaran = bacaJsonl<BarisKeluaran>('keluaran_python.jsonl');
      expect(deteksi.length).toBeGreaterThanOrEqual(100);
      expect(keluaran.length).toBe(deteksi.length);

      const mesin = new MesinLalin(cfg, {
        lebar: meta.lebar,
        tinggi: meta.tinggi,
        fpsEfektif: meta.fps_efektif,
      });
      const beda: string[] = [];
      let totalMenunggu = 0;
      let totalPeristiwa = 0;
      for (let f = 0; f < deteksi.length; f++) {
        const d = deteksi[f] as BarisDeteksi;
        const k = keluaran[f] as BarisKeluaran;
        const h = mesin.perbarui(
          d.dets.map(([id, x1, y1, x2, y2, kelas]) => ({
            id,
            kotak: [x1, y1, x2, y2] as const,
            kelas,
          })),
        );
        const cek = (nama: string, ts: unknown, py: unknown) => {
          if (JSON.stringify(ts) !== JSON.stringify(py) && beda.length < 10) {
            beda.push(`frame ${f} ${nama}: TS=${JSON.stringify(ts)} PY=${JSON.stringify(py)}`);
          }
        };
        for (const [nama, zp] of Object.entries(k.zona)) {
          const zt = h.zona[nama];
          cek(`zona ${nama} n`, zt?.n, zp.n);
          cek(`zona ${nama} menunggu`, zt?.menunggu, zp.menunggu);
          cek(`zona ${nama} okupansi`, zt?.okupansi, zp.okupansi);
          cek(`zona ${nama} pcu`, zt?.pcu, zp.pcu);
          // urutan kunci per kelas tidak dinilai: bandingkan terurut
          const urut = (o: Record<string, number> | undefined) =>
            Object.entries(o ?? {}).sort(([a], [b]) => a.localeCompare(b));
          cek(`zona ${nama} per kelas`, urut(zt?.perKelas), urut(k.zona_kelas[nama]));
          totalMenunggu += zp.menunggu;
        }
        cek(
          'diam',
          h.deteksi.filter((x) => x.diam).map((x) => x.id),
          k.diam,
        );
        cek(
          'peristiwa',
          h.peristiwa.map((e) => [e.garis, e.arah, e.id, e.kelas]),
          k.peristiwa,
        );
        totalPeristiwa += k.peristiwa.length;
        const rs = mesin.ringkasan();
        for (const [garis, arah] of Object.entries(k.total)) {
          for (const dir of ['masuk', 'keluar'] as const) {
            const urut = (o: Record<string, number>) =>
              Object.entries(o).sort(([a], [b]) => a.localeCompare(b));
            cek(`total ${garis} ${dir}`, urut(rs[garis]?.[dir].perKelas ?? {}), urut(arah[dir]));
          }
        }
      }
      expect(beda).toEqual([]);
      // Pastikan data uji bermakna (bukan kosong): ada kendaraan menunggu dan ada lintasan
      expect(totalMenunggu).toBeGreaterThan(0);
      expect(totalPeristiwa).toBeGreaterThan(0);
    });
  },
);
