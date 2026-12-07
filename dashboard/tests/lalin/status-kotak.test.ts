import { describe, expect, test } from 'bun:test';
import type { Titik } from '../../server/lalin/geometri';
import { dariKonfigPython } from '../../server/lalin/konfig';
import { PelacakStatusKotak, ringkasPenandaLive } from '../../server/lalin/status-kotak';

const ZONA: Titik[] = [
  [0, 50],
  [100, 50],
  [100, 100],
  [0, 100],
];
const kotakDi = (x: number, y: number) =>
  [x - 5, y - 10, x + 5, y] as [number, number, number, number];

describe('PelacakStatusKotak', () => {
  test('lintas masuk -> antrean (biru); lintas keluar -> keluar (hijau, memudar) lalu kembali luar', () => {
    const p = new PelacakStatusKotak([ZONA], { adaGarisMasuk: true });
    // di luar zona (y=20)
    let h = p.perbarui(0, [{ id: 1, kotak: kotakDi(50, 20) }], []);
    expect(h.status.get(1)).toEqual({ status: 'luar' });
    // melintasi garis masuk
    h = p.perbarui(100, [{ id: 1, kotak: kotakDi(50, 30) }], [{ arah: 'masuk', id: 1 }]);
    expect(h.status.get(1)).toEqual({ status: 'antrean' });
    // lintas keluar
    h = p.perbarui(1000, [{ id: 1, kotak: kotakDi(50, 20) }], [{ arah: 'keluar', id: 1 }]);
    expect(h.keluarBaru).toBe(1);
    expect(h.status.get(1)).toEqual({ status: 'keluar', pudar: 1 });
    h = p.perbarui(2500, [{ id: 1, kotak: kotakDi(50, 20) }], []);
    expect(h.keluarBaru).toBe(0);
    expect(h.status.get(1)?.status).toBe('keluar');
    expect(h.status.get(1)?.pudar).toBeCloseTo(0.5, 2);
    // lewat 3 detik: warna hilang (kembali luar), tidak jadi biru lagi
    h = p.perbarui(4100, [{ id: 1, kotak: kotakDi(50, 20) }], []);
    expect(h.status.get(1)).toEqual({ status: 'luar' });
    h = p.perbarui(4200, [{ id: 1, kotak: kotakDi(50, 80) }], []);
    expect(h.status.get(1)).toEqual({ status: 'luar' });
  });

  test('track yang sudah di dalam zona (nilai awal / terkunci) langsung biru', () => {
    const p = new PelacakStatusKotak([ZONA], { adaGarisMasuk: true });
    const h = p.perbarui(
      0,
      [
        { id: 7, kotak: kotakDi(50, 80) },
        { id: 8, kotak: kotakDi(50, 10) },
      ],
      [],
    );
    expect(h.status.get(7)?.status).toBe('antrean');
    expect(h.status.get(8)?.status).toBe('luar');
  });

  test('kamera tanpa garis masuk: hanya kuning dan hijau', () => {
    const p = new PelacakStatusKotak([ZONA], { adaGarisMasuk: false });
    let h = p.perbarui(0, [{ id: 1, kotak: kotakDi(50, 80) }], [{ arah: 'masuk', id: 1 }]);
    expect(h.status.get(1)?.status).toBe('luar');
    h = p.perbarui(500, [{ id: 1, kotak: kotakDi(50, 80) }], [{ arah: 'keluar', id: 1 }]);
    expect(h.status.get(1)?.status).toBe('keluar');
  });

  test('ID baru mulai dari luar (warna mengikuti ID pelacak)', () => {
    const p = new PelacakStatusKotak([ZONA], { adaGarisMasuk: true });
    p.perbarui(0, [{ id: 1, kotak: kotakDi(50, 20) }], [{ arah: 'masuk', id: 1 }]);
    const h = p.perbarui(100, [{ id: 2, kotak: kotakDi(50, 20) }], []);
    expect(h.status.get(2)?.status).toBe('luar');
  });
});

describe('ringkasPenandaLive', () => {
  test('hanya geometri ternormalisasi (tanpa privasi/parameter)', () => {
    const konfig = dariKonfigPython(
      {
        lines: [{ name: 'henti', a: [0, 24], b: [64, 24], from: [32, 40] }],
        zones: [
          {
            name: 'antrean',
            garis_henti: 'henti',
            points: [
              [0, 24],
              [64, 24],
              [64, 48],
            ],
          },
          {
            name: 'lain',
            points: [
              [0, 0],
              [10, 0],
              [10, 10],
            ],
          },
        ],
      },
      { kameraId: 'x', ukuran: { lebar: 64, tinggi: 48 } },
    );
    const r = ringkasPenandaLive(konfig);
    expect(Object.keys(r).sort()).toEqual(['areaLain', 'kaki']);
    expect(r.kaki[0]?.garisBerhenti.b).toEqual([1, 0.5]);
    expect(r.kaki[0]?.garisMasuk).toBeUndefined();
    expect(r.areaLain.length).toBe(1);
  });
});
