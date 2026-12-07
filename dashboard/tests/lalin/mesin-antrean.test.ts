import { describe, expect, test } from 'bun:test';
import type { Kotak } from '../../server/lalin/geometri';
import { dariKonfigPython, garisMasukPiksel, type KonfigPython } from '../../server/lalin/konfig';
import { type GarisMasukPiksel, MesinLalin, type OpsiMesin } from '../../server/lalin/mesin';

const W = 300;
const H = 300;
// Kendaraan bergerak ke bawah: garis masuk y=50 (luar = atas), zona antrean y 50..150, garis berhenti y=150.
const CFG: Pick<KonfigPython, 'lines' | 'zones'> = {
  lines: [{ name: 'henti', a: [0, 150], b: [300, 150], from: [150, 100] }],
  zones: [
    {
      name: 'antrean',
      garis_henti: 'henti',
      points: [
        [0, 50],
        [300, 50],
        [300, 150],
        [0, 150],
      ],
    },
    {
      name: 'area lain',
      points: [
        [0, 0],
        [300, 0],
        [300, 300],
        [0, 300],
      ],
    },
  ],
};
const MASUK: GarisMasukPiksel = {
  name: 'masuk',
  zona: 'antrean',
  a: [0, 50],
  b: [300, 50],
  from: [150, 20],
};

const kotakDi = (x: number, y: number): Kotak => [x - 10, y - 20, x + 10, y];

function buat(opsi: Partial<OpsiMesin> = {}) {
  return new MesinLalin(CFG, { lebar: W, tinggi: H, fpsEfektif: 10, garisMasuk: [MASUK], ...opsi });
}

/** Jalankan urutan posisi y per frame untuk satu track. */
function jalan(m: MesinLalin, id: number, kelas: string, ys: number[], x = 150) {
  for (const y of ys) m.perbarui([{ id, kotak: kotakDi(x, y), kelas }]);
}

describe('hitungan antrean: garis masuk + garis berhenti, sekali per kendaraan', () => {
  test('melintas garis masuk lalu garis berhenti: masuk 1, keluar 1 per kelas', () => {
    const m = buat();
    jalan(m, 1, 'motor', [30, 40, 60, 100, 140, 160]);
    const r = m.ringkasanAntrean();
    expect(r.adaGarisMasuk).toBe(true);
    expect(r.masuk).toEqual({ total: 1, perKelas: { motor: 1 } });
    expect(r.keluar).toEqual({ total: 1, perKelas: { motor: 1 } });
    expect(m.zonaAntrean).toEqual(['antrean']);
  });

  test('bolak-balik di garis masuk dihitung sekali; arah keluar zona lewat garis masuk tidak dihitung', () => {
    const m = buat();
    jalan(m, 1, 'mobil', [30, 40, 45, 60, 40, 60, 40, 60]);
    expect(m.ringkasanAntrean().masuk.total).toBe(1);
    const n = buat();
    jalan(n, 2, 'mobil', [70, 80, 90, 40, 30]); // mulai di dalam zona, keluar lewat garis masuk
    expect(n.ringkasanAntrean().masuk.total).toBe(0);
  });

  test('umur minimum 3: lintasan track muda ditunda; track yang hilang sebelum cukup umur tidak dihitung', () => {
    const m = buat();
    jalan(m, 1, 'motor', [40, 60]); // lintas pada frame ke-2, lalu hilang
    m.perbarui([]);
    expect(m.ringkasanAntrean().masuk.total).toBe(0);
    jalan(m, 2, 'motor', [40, 60]);
    expect(m.ringkasanAntrean().masuk.total).toBe(0); // ditunda
    jalan(m, 2, 'motor', [70]); // frame ke-3: disahkan
    expect(m.ringkasanAntrean().masuk.total).toBe(1);
    const satu = buat({ umurMinimum: 1 });
    jalan(satu, 1, 'motor', [40, 60]);
    expect(satu.ringkasanAntrean().masuk.total).toBe(1);
  });

  test('ID berganti di tengah zona tidak terhitung masuk lagi', () => {
    const m = buat();
    jalan(m, 1, 'motor', [30, 40, 60, 80]);
    jalan(m, 2, 'motor', [85, 90, 95, 100]); // ID baru di tengah zona
    expect(m.ringkasanAntrean().masuk.total).toBe(1);
  });

  test('tanpa garis masuk: adaGarisMasuk false, keluar tetap dihitung, hitungan setara Python tidak berubah', () => {
    const tanpa = buat({ garisMasuk: [] });
    const dengan = buat();
    for (const m of [tanpa, dengan]) jalan(m, 1, 'truk', [30, 40, 60, 100, 140, 160]);
    const r = tanpa.ringkasanAntrean();
    expect(r.adaGarisMasuk).toBe(false);
    expect(r.masuk.total).toBe(0);
    expect(r.keluar.total).toBe(1);
    expect(tanpa.ringkasan()).toEqual(dengan.ringkasan());
    expect(tanpa.ringkasan().henti?.masuk.total).toBe(1);
  });

  test('garis masuk dengan zona tak dikenal ditolak', () => {
    expect(() => buat({ garisMasuk: [{ ...MASUK, zona: 'tidak ada' }] })).toThrow(/zona/);
  });
});

test('garisMasukPiksel: hanya kaki bergaris masuk, terikat zona antrean kakinya', () => {
  const konfig = dariKonfigPython(
    { lines: CFG.lines, zones: CFG.zones },
    { kameraId: 'x', ukuran: { lebar: W, tinggi: H } },
  );
  expect(garisMasukPiksel(konfig)).toEqual([]);
  const kaki = konfig.kaki[0];
  if (!kaki) throw new Error('kaki tidak ada');
  kaki.garisMasuk = { id: 'm', nama: 'masuk', a: [0, 50 / H], b: [1, 50 / H], dari: [0.5, 20 / H] };
  expect(garisMasukPiksel(konfig)).toEqual([
    { name: 'masuk', zona: 'antrean', a: [0, 50], b: [300, 50], from: [150, 20] },
  ]);
});
