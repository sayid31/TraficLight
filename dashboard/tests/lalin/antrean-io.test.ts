import { describe, expect, test } from 'bun:test';
import {
  AntreanIo,
  jarakKeSegmen,
  LapisAntrean,
  OPSI_ANTREAN_IO_BAWAAN,
  opsiAntreanIoDariEnv,
  PenyaringTerkunci,
  SuaraKelas,
  type TrackIo,
} from '../../server/lalin/antrean-io';
import type { Kotak, Titik } from '../../server/lalin/geometri';
import { MesinLalin } from '../../server/lalin/mesin';

// Zona antrean persegi 0..100 x 0..100; titik acuan = tengah-bawah kotak.
const ZONA: Titik[] = [
  [0, 0],
  [100, 0],
  [100, 100],
  [0, 100],
];
const kotakDi = (x: number, y: number, s = 10): Kotak => [x - s / 2, y - s, x + s / 2, y];
const tr = (id: number, x: number, y: number, kelas = 'mobil'): TrackIo => ({
  id,
  kotak: kotakDi(x, y),
  kelas,
});
const OPSI = { awalDetik: 1, kosongDetik: 3, selisihDetik: 2, kosongMaks: 0 };
const buatIo = (adaGarisMasuk = true, opsi: Partial<typeof OPSI_ANTREAN_IO_BAWAAN> = OPSI) =>
  new AntreanIo([{ zona: 'z', poligon: ZONA, adaGarisMasuk }], { opsi });

describe('AntreanIo', () => {
  test('nilai awal = median yang terlihat selama masa awal; lintasan masa awal diabaikan', () => {
    const io = buatIo();
    const dua = [tr(1, 50, 50), tr(2, 60, 60, 'motor')];
    // masa awal 1 dtk: 0, 500 ms (terlihat 2, lalu 3 karena kotak sesaat), lintas masuk diabaikan
    let r = io.perbarui({ waktuMs: 0, deteksi: dua, peristiwa: [] });
    expect(r.z?.awal).toBeNull();
    expect(r.z?.total).toBe(2);
    r = io.perbarui({
      waktuMs: 500,
      deteksi: [...dua, tr(3, 70, 70)],
      peristiwa: [{ zona: 'z', arah: 'masuk', id: 3 }],
    });
    expect(r.z?.awal).toBeNull();
    r = io.perbarui({ waktuMs: 1000, deteksi: dua, peristiwa: [] });
    // median mobil [1,2,1] = 1, motor [1,1,1] = 1
    expect(r.z?.awal).toEqual({ total: 2, perKelas: { mobil: 1, motor: 1 } });
    expect(r.z?.total).toBe(2);
    // masuk +1, keluar -1 per jenis
    r = io.perbarui({
      waktuMs: 1100,
      deteksi: [...dua, tr(4, 50, 5, 'bus')],
      peristiwa: [{ zona: 'z', arah: 'masuk', id: 4 }],
    });
    expect(r.z?.perKelas).toEqual({ mobil: 1, motor: 1, bus: 1 });
    r = io.perbarui({
      waktuMs: 1200,
      deteksi: [tr(2, 60, 60, 'motor'), tr(4, 50, 20, 'bus')],
      peristiwa: [{ zona: 'z', arah: 'keluar', id: 1 }],
    });
    expect(r.z?.perKelas).toEqual({ motor: 1, bus: 1 });
    expect(r.z?.total).toBe(2);
  });

  test('track yang sudah termasuk nilai awal tidak dihitung lagi saat melintas garis masuk', () => {
    const io = buatIo(true, { ...OPSI, awalDetik: 0 });
    let r = io.perbarui({ waktuMs: 0, deteksi: [tr(1, 50, 2)], peristiwa: [] });
    expect(r.z?.awal?.total).toBe(1);
    r = io.perbarui({
      waktuMs: 100,
      deteksi: [tr(1, 50, 12)],
      peristiwa: [{ zona: 'z', arah: 'masuk', id: 1 }],
    });
    expect(r.z?.total).toBe(1);
  });

  test('tidak pernah di bawah 0 (per jenis)', () => {
    const io = buatIo(true, { ...OPSI, awalDetik: 0 });
    io.perbarui({ waktuMs: 0, deteksi: [], peristiwa: [] });
    const r = io.perbarui({
      waktuMs: 100,
      deteksi: [tr(1, 50, 99)],
      peristiwa: [
        { zona: 'z', arah: 'keluar', id: 1 },
        { zona: 'z', arah: 'keluar', id: 9 },
      ],
    });
    expect(r.z?.total).toBe(0);
    expect(r.z?.perKelas).toEqual({});
    // keluar yang dinaikkan ke 0 tidak "berutang": masuk berikutnya langsung terhitung
    const r2 = io.perbarui({
      waktuMs: 200,
      deteksi: [tr(1, 50, 99), tr(5, 50, 5)],
      peristiwa: [{ zona: 'z', arah: 'masuk', id: 5 }],
    });
    expect(r2.z?.total).toBe(1);
  });

  test('koreksi otomatis saat zona kosong N detik; lintas masuk memulai ulang hitungan waktu', () => {
    const io = buatIo(true, { ...OPSI, awalDetik: 0 });
    io.perbarui({ waktuMs: 0, deteksi: [], peristiwa: [] });
    // dua masuk yang tidak terlihat lagi di zona (terlewat detektor)
    let r = io.perbarui({
      waktuMs: 100,
      deteksi: [],
      peristiwa: [
        { zona: 'z', arah: 'masuk', id: 1 },
        { zona: 'z', arah: 'masuk', id: 2 },
      ],
    });
    expect(r.z?.total).toBe(2);
    r = io.perbarui({ waktuMs: 2000, deteksi: [], peristiwa: [] });
    expect(r.z?.total).toBe(2);
    // masuk pada 2500 memulai ulang hitungan waktu kosong
    r = io.perbarui({
      waktuMs: 2500,
      deteksi: [],
      peristiwa: [{ zona: 'z', arah: 'masuk', id: 3 }],
    });
    r = io.perbarui({ waktuMs: 3200, deteksi: [], peristiwa: [] });
    expect(r.z?.total).toBe(3);
    expect(r.z?.koreksiTerakhir).toBeNull();
    r = io.perbarui({ waktuMs: 6200, deteksi: [], peristiwa: [] });
    expect(r.z?.total).toBe(0);
    expect(r.z?.koreksiTerakhir).toBe(6200);
    expect(r.z?.jumlahKoreksi).toBe(1);
    // keluar kendaraan yang dulu masuk sebelum koreksi tidak membuat utang
    r = io.perbarui({
      waktuMs: 6300,
      deteksi: [tr(7, 50, 5)],
      peristiwa: [
        { zona: 'z', arah: 'keluar', id: 1 },
        { zona: 'z', arah: 'masuk', id: 7 },
      ],
    });
    expect(r.z?.total).toBe(1);
    // zona kosong lagi tetapi nilai sama dengan yang terlihat: tidak dihitung sebagai koreksi baru
    const io2 = buatIo(true, { ...OPSI, awalDetik: 0 });
    io2.perbarui({ waktuMs: 0, deteksi: [], peristiwa: [] });
    const r3 = io2.perbarui({ waktuMs: 9000, deteksi: [], peristiwa: [] });
    expect(r3.z?.jumlahKoreksi).toBe(0);
  });

  test('koreksi hanya bila antrean % juga rendah (bila latar ada)', () => {
    const io = buatIo(true, { ...OPSI, awalDetik: 0 });
    io.perbarui({ waktuMs: 0, deteksi: [], peristiwa: [] });
    io.perbarui({ waktuMs: 10, deteksi: [], peristiwa: [{ zona: 'z', arah: 'masuk', id: 1 }] });
    let r = io.perbarui({ waktuMs: 5000, deteksi: [], peristiwa: [], antreanPersen: { z: 40 } });
    r = io.perbarui({ waktuMs: 9000, deteksi: [], peristiwa: [], antreanPersen: { z: 40 } });
    expect(r.z?.total).toBe(1);
    io.perbarui({ waktuMs: 9100, deteksi: [], peristiwa: [], antreanPersen: { z: 5 } });
    r = io.perbarui({ waktuMs: 12200, deteksi: [], peristiwa: [], antreanPersen: { z: 5 } });
    expect(r.z?.total).toBe(0);
  });

  test('jenis per track = suara terbanyak, dihitung ulang untuk lintasan lama', () => {
    const io = buatIo(true, { ...OPSI, awalDetik: 0 });
    io.perbarui({ waktuMs: 0, deteksi: [], peristiwa: [] });
    // track 1 masuk saat kelas frame "motor", lalu lebih sering "mobil"
    io.perbarui({
      waktuMs: 100,
      deteksi: [tr(1, 50, 5, 'motor')],
      peristiwa: [{ zona: 'z', arah: 'masuk', id: 1 }],
    });
    let r = io.perbarui({ waktuMs: 200, deteksi: [tr(1, 50, 10, 'mobil')], peristiwa: [] });
    expect(r.z?.perKelas).toEqual({ motor: 1 });
    r = io.perbarui({ waktuMs: 300, deteksi: [tr(1, 50, 15, 'mobil')], peristiwa: [] });
    expect(r.z?.perKelas).toEqual({ mobil: 1 });
    expect(r.z?.terlihat.perKelas).toEqual({ mobil: 1 });
    // keluar sebagai "motor" (kelas frame) tetap mengurangi mobil (suara terbanyak)
    r = io.perbarui({
      waktuMs: 400,
      deteksi: [tr(1, 50, 99, 'motor')],
      peristiwa: [{ zona: 'z', arah: 'keluar', id: 1 }],
    });
    expect(r.z?.perKelas).toEqual({});
  });

  test('peringatan selisih besar setelah bertahan beberapa detik', () => {
    const io = buatIo(true, { ...OPSI, awalDetik: 0, kosongMaks: -1 });
    io.perbarui({ waktuMs: 0, deteksi: [], peristiwa: [] });
    const masuk = [1, 2, 3, 4, 5].map((id) => ({ zona: 'z', arah: 'masuk' as const, id }));
    let r = io.perbarui({ waktuMs: 100, deteksi: [tr(1, 50, 50)], peristiwa: masuk });
    // 5 vs 1: selisih 4 > max(3, 2,5) tetapi belum 2 dtk
    expect(r.z?.total).toBe(5);
    expect(r.z?.selisihBesar).toBe(false);
    r = io.perbarui({ waktuMs: 2200, deteksi: [tr(1, 50, 50)], peristiwa: [] });
    expect(r.z?.selisihBesar).toBe(true);
    // selisih 3 tidak melebihi ambang max(3, 2,5) = 3
    r = io.perbarui({ waktuMs: 2300, deteksi: [tr(1, 50, 50), tr(2, 40, 40)], peristiwa: [] });
    expect(r.z?.selisihBesar).toBe(false);
  });

  test('kaki tanpa garis masuk = null', () => {
    const io = new AntreanIo([
      { zona: 'a', poligon: ZONA, adaGarisMasuk: false },
      { zona: 'b', poligon: ZONA, adaGarisMasuk: true },
    ]);
    const r = io.perbarui({ waktuMs: 0, deteksi: [tr(1, 50, 50)], peristiwa: [] });
    expect(r.a).toBeNull();
    expect(r.b?.terlihat.total).toBe(1);
    expect(io.adaGarisMasuk).toBe(true);
  });
});

describe('SuaraKelas', () => {
  test('suara terbanyak; seri = pemimpin lama; ganti kelas per frame dihitung', () => {
    const s = new SuaraKelas();
    expect(s.tambah(1, 'motor')).toBe('motor');
    expect(s.tambah(1, 'mobil')).toBe('motor'); // seri 1-1: pemimpin lama
    expect(s.tambah(1, 'mobil')).toBe('mobil');
    expect(s.tambah(1, 'motor')).toBe('mobil'); // seri 2-2
    expect(s.gantiFrame).toBe(2);
    expect(s.gantiPemimpin).toBe(1);
    expect(s.trackBerganti.size).toBe(1);
  });
});

describe('PenyaringTerkunci', () => {
  const zona = [
    { nama: 'z', poligon: ZONA, garisMasuk: { a: [0, 0] as Titik, b: [100, 0] as Titik } },
  ];
  const baru = () => new PenyaringTerkunci(zona, { lebar: 1000, tinggi: 0, fpsEfektif: 10 });

  test('track baru di tengah zona yang bertumpuk dengan track terkunci disembunyikan', () => {
    const p = baru(); // jarak masuk = 0,04 x 1000 = 40 px
    for (let i = 0; i < 3; i++) p.saring([tr(1, 50, 60)]);
    const r = p.saring([tr(1, 50, 60), tr(2, 52, 61, 'motor')]);
    expect(r.tampil.map((t) => t.id)).toEqual([1]);
    expect(r.tersembunyi.map((t) => t.id)).toEqual([2]);
    expect(p.statistik.trackDisembunyikan).toBe(1);
    // tetap tersembunyi selama bertumpuk
    expect(p.saring([tr(1, 50, 60), tr(2, 52, 61)]).tersembunyi.map((t) => t.id)).toEqual([2]);
    // dilepas setelah tidak bertumpuk 1 dtk (10 frame)
    let r2 = p.saring([tr(2, 52, 61)]);
    for (let i = 0; i < 9; i++) r2 = p.saring([tr(2, 52, 61)]);
    expect(r2.tampil.map((t) => t.id)).toEqual([2]);
    expect(p.statistik.dilepas).toBe(1);
  });

  test('tidak disembunyikan: dekat garis masuk, tidak bertumpuk, partner belum cukup umur, di luar zona', () => {
    const p = baru();
    for (let i = 0; i < 3; i++) p.saring([tr(1, 50, 30), tr(5, 300, 300)]);
    // dekat garis masuk (y 30 -> jarak 30 < 40)
    expect(p.saring([tr(1, 50, 30), tr(2, 51, 31)]).tersembunyi).toEqual([]);
    // jauh dari garis tetapi tidak bertumpuk
    expect(p.saring([tr(1, 50, 30), tr(3, 20, 90)]).tersembunyi).toEqual([]);
    // di luar zona
    expect(p.saring([tr(5, 300, 300), tr(4, 301, 301)]).tersembunyi).toEqual([]);
    const q = baru();
    q.saring([tr(1, 50, 60)]);
    expect(q.saring([tr(1, 50, 60), tr(2, 51, 61)]).tersembunyi).toEqual([]);
  });

  test('mati = semua tampil', () => {
    const p = new PenyaringTerkunci(zona, {
      lebar: 1000,
      tinggi: 0,
      fpsEfektif: 10,
      opsi: { nyala: false },
    });
    for (let i = 0; i < 3; i++) p.saring([tr(1, 50, 60)]);
    expect(p.saring([tr(1, 50, 60), tr(2, 51, 61)]).tersembunyi).toEqual([]);
  });

  test('jarak titik ke segmen', () => {
    expect(jarakKeSegmen([5, 3], [0, 0], [10, 0])).toBe(3);
    expect(jarakKeSegmen([13, 4], [0, 0], [10, 0])).toBe(5);
  });
});

describe('Mesin + LapisAntrean', () => {
  const cfg = {
    lines: [
      {
        name: 'henti',
        a: [0, 100] as [number, number],
        b: [100, 100] as [number, number],
        from: [50, 50] as [number, number],
      },
    ],
    zones: [
      {
        name: 'z',
        garis_henti: 'henti',
        points: ZONA.map((p) => [p[0], p[1]] as [number, number]),
      },
    ],
  };
  const garisMasuk = [
    {
      name: 'masuk',
      zona: 'z',
      a: [0, 10] as const,
      b: [100, 10] as const,
      from: [50, -50] as const,
    },
  ];

  test('peristiwa antrean per zona dari mesin; masuk - keluar per kaki', () => {
    const mesin = new MesinLalin(cfg, { lebar: 200, tinggi: 200, fpsEfektif: 10, garisMasuk });
    const lapis = new LapisAntrean(cfg, garisMasuk, {
      lebar: 200,
      tinggi: 200,
      fpsEfektif: 10,
      io: { awalDetik: 0 },
    });
    let hasil: ReturnType<LapisAntrean['sesudahMesin']> = {};
    const peristiwa: string[] = [];
    // track 1 bergerak dari luar (y 0) melewati garis masuk (y 10) ke dalam zona, lalu keluar lewat garis henti
    for (let f = 0; f < 30; f++) {
      const y = f * 5;
      const { tampil } = lapis.sebelumMesin([tr(1, 50, y)]);
      const h = mesin.perbarui(tampil);
      for (const p of h.peristiwaAntrean) peristiwa.push(`${p.zona}:${p.arah}:${p.id}`);
      hasil = lapis.sesudahMesin(f * 100, tampil, h.peristiwaAntrean, {});
      if (f === 10) expect(hasil.z?.total).toBe(1);
    }
    expect(peristiwa).toEqual(['z:masuk:1', 'z:keluar:1']);
    expect(hasil.z?.total).toBe(0);
  });

  test('aktif=false (DETEKSI_DEDUP=0): track diteruskan apa adanya (kelas frame, tanpa kunci)', () => {
    const lapis = new LapisAntrean(cfg, garisMasuk, {
      lebar: 200,
      tinggi: 200,
      fpsEfektif: 10,
      aktif: false,
    });
    for (let i = 0; i < 3; i++) lapis.sebelumMesin([tr(1, 50, 60, 'mobil')]);
    const r = lapis.sebelumMesin([tr(1, 50, 60, 'motor'), tr(2, 51, 61)]);
    expect(r.tersembunyi).toEqual([]);
    expect(r.tampil[0]?.kelas).toBe('motor');
    const a = new LapisAntrean(cfg, garisMasuk, { lebar: 200, tinggi: 200, fpsEfektif: 10 });
    for (let i = 0; i < 3; i++) a.sebelumMesin([tr(1, 50, 60, 'mobil')]);
    expect(a.sebelumMesin([tr(1, 50, 60, 'motor')]).tampil[0]?.kelas).toBe('mobil');
  });
});

test('opsi dari env: bawaan, nilai sah, nilai tidak sah, saklar kunci', () => {
  const b = opsiAntreanIoDariEnv({});
  expect(b.io).toEqual({ ...OPSI_ANTREAN_IO_BAWAAN });
  expect(b.kunci.nyala).toBe(true);
  const e = opsiAntreanIoDariEnv({
    ANTREAN_IO_KOSONG_DETIK: '5',
    ANTREAN_IO_SELISIH_RASIO: '0,4',
    ANTREAN_IO_AWAL_DETIK: 'x',
    ANTREAN_KUNCI: '0',
  });
  expect(e.io.kosongDetik).toBe(5);
  expect(e.io.selisihRasio).toBe(0.4);
  expect(e.io.awalDetik).toBe(OPSI_ANTREAN_IO_BAWAAN.awalDetik);
  expect(e.kunci.nyala).toBe(false);
});
