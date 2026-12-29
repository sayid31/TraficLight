import { describe, expect, test } from 'bun:test';
import { antreanUtama, jumlahMasukKeluarIo, teksRumusAntrean } from '../../app/lib/live/format';
import {
  AntreanIo,
  LapisAntrean,
  type OPSI_ANTREAN_IO_BAWAAN,
  opsiAntreanIoDariEnv,
  PenyaringTerkunci,
  type TrackIo,
} from '../../server/lalin/antrean-io';
import { PengukurAntreanKotak, pitaAntrean } from '../../server/lalin/antrean-kotak';
import { type Kotak, sisi, type Titik, tanda } from '../../server/lalin/geometri';
import { dariKonfigPython } from '../../server/lalin/konfig';
import { MesinLalin } from '../../server/lalin/mesin';
import { garisDekatTepi, pesanDekatTepi, tepiGaris } from '../../server/lalin/penanda/tepi';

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

// ---------------------------------------------------------------------------------------------------------------
// D: antrean % dari kotak
// ---------------------------------------------------------------------------------------------------------------
describe('antrean % dari kotak', () => {
  const A: Titik = [0, 100];
  const B: Titik = [100, 100];
  const tandaDari = tanda(sisi(A, B, [50, 50]));
  const ukur = (...y: number[]) =>
    new PengukurAntreanKotak(ZONA, A, B, tandaDari).ukur(y.map((v) => kotakDi(50, v)));

  test('pitaAntrean: berturut-turut dari garis berhenti, celah 1 pita kosong ditoleransi', () => {
    const t = (idx: number[]) => Array.from({ length: 20 }, (_, i) => idx.includes(i));
    expect(pitaAntrean(t([]), 1)).toBe(0);
    expect(pitaAntrean(t([0, 1, 2]), 1)).toBe(3);
    expect(pitaAntrean(t([0, 2]), 1)).toBe(3); // celah 1
    expect(pitaAntrean(t([0, 3]), 1)).toBe(1); // celah 2 memutus
    expect(pitaAntrean(t([1]), 1)).toBe(2); // pita 0 kosong (celah 1) lalu pita 1
    expect(pitaAntrean(t([2]), 1)).toBe(0); // dua pita kosong di awal
    expect(pitaAntrean(t([0, 2, 4, 6]), 1)).toBe(7);
    expect(pitaAntrean(t([0, 19]), 1)).toBe(1);
  });

  test('pita dari kotak: titik bawah-tengah, jarak dari garis berhenti, 20 pita', () => {
    // zona 100 px, 20 pita x 5 px: y=98 -> pita 0, y=90 -> pita 2, y=80 -> pita 4
    const r = ukur(98, 90, 80);
    expect(r.terisi.flatMap((v, i) => (v ? [i] : []))).toEqual([0, 2, 4]);
    expect(r.pita).toBe(5); // celah 1 pita di 1 dan 3 ditoleransi
    expect(r.persen).toBe(25);
    expect(r.kotakDiZona).toBe(3);
  });

  test('celah dua pita memutus; kotak di luar zona tidak ikut; semua kotak ikut (diam atau tidak)', () => {
    const p = new PengukurAntreanKotak(ZONA, A, B, tandaDari);
    const r = p.ukur([kotakDi(50, 98), kotakDi(50, 85), kotakDi(500, 98), kotakDi(-30, 98)]);
    expect(r.terisi.flatMap((v, i) => (v ? [i] : []))).toEqual([0, 3]);
    expect(r.pita).toBe(1);
    expect(r.persen).toBe(5);
    expect(r.kotakDiZona).toBe(2);
    expect(p.ukur([]).persen).toBe(0);
  });

  test('titik terjauh masuk pita terakhir (tidak melewati 20)', () => {
    expect(ukur(0.5).terisi[19]).toBe(true);
    expect(ukur(100).terisi[0]).toBe(true);
  });

  test('LapisAntrean.antreanKotak memakai garis berhenti dari konfigurasi', () => {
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
    const lapis = new LapisAntrean(cfg, [], { lebar: 100, tinggi: 100, fpsEfektif: 5 });
    expect(lapis.antreanKotak([tr(1, 50, 98), tr(2, 50, 90)]).z?.persen).toBe(15);
    expect(lapis.antreanKotak([]).z?.persen).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// C3: masuk lewat sisi zona / lahir dekat tepi
// ---------------------------------------------------------------------------------------------------------------
describe('AntreanIo: masuk lewat sisi zona', () => {
  const OPSI = { awalDetik: 1, kosongDetik: 3, selisihDetik: 2, kosongMaks: 0, masukNolDetik: 10 };
  const buat = (opsi: Partial<typeof OPSI_ANTREAN_IO_BAWAAN> = {}) =>
    new AntreanIo(
      [
        {
          zona: 'z',
          poligon: ZONA,
          adaGarisMasuk: true,
          garisMasuk: { a: [0, 0], b: [100, 0] },
          garisBerhenti: {
            a: [0, 100],
            b: [100, 100],
            tandaDari: tanda(sisi([0, 100], [100, 100], [50, 50])),
          },
        },
      ],
      { opsi: { ...OPSI, ...opsi }, diagonal: Math.hypot(100, 100) },
    );
  const langkah = (
    io: AntreanIo,
    t: number,
    deteksi: TrackIo[],
    peristiwa: Parameters<AntreanIo['perbarui']>[0]['peristiwa'] = [],
  ) => io.perbarui({ waktuMs: t, deteksi, peristiwa }).z;

  test('track dari luar zona lalu masuk poligon dihitung masuk sekali (umur >= 3), per jenis', () => {
    const io = buat();
    langkah(io, 0, []);
    langkah(io, 1000, []);
    langkah(io, 1100, [tr(7, -30, 50, 'motor')]);
    langkah(io, 1200, [tr(7, -10, 50, 'motor')]);
    let r = langkah(io, 1300, [tr(7, 20, 50, 'motor')]);
    expect(r?.awal?.total).toBe(0);
    expect(r?.masuk).toBe(1);
    expect(r?.masukSisi).toBe(1);
    expect(r?.total).toBe(1);
    expect(r?.perKelas).toEqual({ motor: 1 });
    expect(r?.masukPerKelas).toEqual({ motor: 1 });
    expect(r?.penyesuaian).toBe(0);
    // terus di zona + peristiwa garis masuk untuk track yang sama = tidak dihitung lagi
    r = langkah(io, 1400, [tr(7, 30, 50, 'motor')], [{ zona: 'z', arah: 'masuk', id: 7 }]);
    expect(r?.masuk).toBe(1);
    r = langkah(io, 1500, [tr(7, 40, 50, 'motor')]);
    expect(r?.total).toBe(1);
  });

  test('garis masuk lebih dulu: lintas sisi sesudahnya tidak menghitung ganda', () => {
    const io = buat();
    langkah(io, 0, []);
    langkah(io, 1000, []);
    langkah(io, 1100, [tr(8, -30, 50)]);
    langkah(io, 1200, [tr(8, -10, 50)], []);
    let r = langkah(io, 1250, [tr(8, 5, 50)], [{ zona: 'z', arah: 'masuk', id: 8 }]);
    expect(r?.masuk).toBe(1);
    r = langkah(io, 1300, [tr(8, 20, 50)]);
    r = langkah(io, 1400, [tr(8, 30, 50)]);
    expect(r?.masuk).toBe(1);
    expect(r?.masukSisi).toBe(0); // lewat garis, bukan sisi
  });

  test('ID berganti di tengah zona TIDAK menambah masuk (track lahir di tengah)', () => {
    const io = buat();
    // nilai awal: track 1 di tengah zona
    langkah(io, 0, [tr(1, 50, 60)]);
    langkah(io, 500, [tr(1, 50, 60)]);
    let r = langkah(io, 1000, [tr(1, 50, 60)]);
    expect(r?.awal?.total).toBe(1);
    // track 1 hilang, track 2 lahir di tempat yang sama dan bertahan
    for (let i = 1; i <= 6; i++) r = langkah(io, 1000 + i * 200, [tr(2, 50, 60)]);
    expect(r?.masuk).toBe(0);
    expect(r?.total).toBe(1);
  });

  test('track lahir di tengah yang sempat keluar-masuk batas zona tetap tidak dihitung (bukan asal luar)', () => {
    const io = buat();
    langkah(io, 0, []);
    langkah(io, 1000, []);
    langkah(io, 1100, [tr(5, 50, 60)]); // lahir di tengah
    langkah(io, 1200, [tr(5, 105, 60)]); // goyang keluar poligon
    langkah(io, 1300, [tr(5, 95, 60)]);
    const r = langkah(io, 1400, [tr(5, 95, 60)]);
    expect(r?.masuk).toBe(0);
  });

  test('lahir dekat tepi masuk (garis masuk) dihitung; ada pendahulu yang baru hilang = tidak', () => {
    const io = buat();
    langkah(io, 0, []);
    langkah(io, 1000, []);
    // id 3 lahir dekat garis masuk (y = 0), tanpa pendahulu
    langkah(io, 1100, [tr(3, 50, 3)]);
    langkah(io, 1200, [tr(3, 50, 4)]);
    let r = langkah(io, 1300, [tr(3, 50, 5)]);
    expect(r?.masuk).toBe(1);
    expect(r?.masukSisi).toBe(1);
    // id 4 hilang di (50, 8); id 5 lahir dekat tepi dan dekat id 4 dalam 2 dtk = lanjutan, bukan kendaraan baru
    langkah(io, 1400, [tr(3, 50, 6), tr(4, 80, 8)]);
    langkah(io, 1500, [tr(3, 50, 7)]);
    langkah(io, 1600, [tr(3, 50, 8), tr(5, 82, 3)]);
    langkah(io, 1700, [tr(3, 50, 9), tr(5, 82, 4)]);
    r = langkah(io, 1800, [tr(3, 50, 10), tr(5, 82, 5)]);
    expect(r?.masuk).toBe(1);
  });

  test('lahir dekat tepi dimatikan lewat opsi', () => {
    const io = buat({ lahirTepi: false });
    langkah(io, 0, []);
    langkah(io, 1000, []);
    langkah(io, 1100, [tr(3, 50, 3)]);
    langkah(io, 1200, [tr(3, 50, 4)]);
    const r = langkah(io, 1300, [tr(3, 50, 5)]);
    expect(r?.masuk).toBe(0);
  });

  test('masuk lewat sisi dimatikan lewat opsi', () => {
    const io = buat({ masukSisi: false });
    langkah(io, 0, []);
    langkah(io, 1000, []);
    langkah(io, 1100, [tr(7, -30, 50)]);
    langkah(io, 1200, [tr(7, -10, 50)]);
    const r = langkah(io, 1300, [tr(7, 20, 50)]);
    expect(r?.masuk).toBe(0);
  });

  test('rumus: total = awal + masuk - keluar + penyesuaian (koreksi otomatis masuk ke penyesuaian)', () => {
    const io = buat();
    langkah(io, 0, [tr(1, 50, 60), tr(2, 50, 80)]);
    let r = langkah(io, 1000, [tr(1, 50, 60), tr(2, 50, 80)]);
    expect(r?.awal?.total).toBe(2);
    expect(teksRumusAntrean({ ...(r as NonNullable<typeof r>) })).toBe(
      '2 = awal 2 + masuk 0 − keluar 0',
    );
    // zona kosong 3 dtk tanpa lintasan keluar -> koreksi
    for (let t = 1500; t <= 4600; t += 500) r = langkah(io, t, []);
    expect(r?.jumlahKoreksi).toBe(1);
    expect(r?.total).toBe(0);
    expect(r?.penyesuaian).toBe(-2);
    expect(r?.total).toBe(
      (r?.awal?.total ?? 0) + (r?.masuk ?? 0) - (r?.keluar ?? 0) + (r?.penyesuaian ?? 0),
    );
    expect(teksRumusAntrean(r as NonNullable<typeof r>)).toBe(
      '0 = awal 2 + masuk 0 − keluar 0 − penyesuaian 2',
    );
  });

  test('peringatan masuk macet: masuk 0 lama sejak nilai awal padahal ada yang keluar', () => {
    const io = buat({ kosongMaks: 100, selisihMin: 1000 });
    const awal = [tr(1, 50, 60), tr(2, 50, 80)];
    langkah(io, 0, awal);
    let r = langkah(io, 1000, awal);
    expect(r?.masukMacet).toBe(false);
    r = langkah(io, 2000, [tr(2, 50, 80)], [{ zona: 'z', arah: 'keluar', id: 1 }]);
    expect(r?.keluar).toBe(1);
    expect(r?.masukMacet).toBe(false); // belum 10 dtk (opsi tes)
    r = langkah(io, 12_100, [tr(2, 50, 80)]);
    expect(r?.masukMacet).toBe(true);
    // masuk pertama menghapus peringatan
    r = langkah(io, 12_200, [tr(2, 50, 80), tr(9, 50, 3)], [{ zona: 'z', arah: 'masuk', id: 9 }]);
    expect(r?.masukMacet).toBe(false);
  });

  test('opsi env baru', () => {
    const o = opsiAntreanIoDariEnv({
      ANTREAN_MASUK_SISI: '0',
      ANTREAN_MASUK_LAHIR_TEPI: '0',
      ANTREAN_MASUK_TEPI_JARAK: '0,1',
    }).io;
    expect(o.masukSisi).toBe(false);
    expect(o.lahirTepi).toBe(false);
    expect(o.tepiJarak).toBe(0.1);
    expect(opsiAntreanIoDariEnv({}).io.masukNolDetik).toBe(120);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// C2: fps terukur
// ---------------------------------------------------------------------------------------------------------------
describe('fps terukur', () => {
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

  test('MesinLalin.aturFpsEfektif mengubah jendela menunggu (8 fps: 12 frame -> 4 fps: 6 frame ~ 1,5 dtk)', () => {
    const m = new MesinLalin(cfg, { lebar: 100, tinggi: 100, fpsEfektif: 8 });
    expect(m.bingkaiRiwayat).toBe(12);
    let h = m.perbarui([]);
    for (let i = 0; i < 7; i++) h = m.perbarui([{ id: 1, kotak: kotakDi(50, 50), kelas: 'mobil' }]);
    expect(h.zona.z?.menunggu).toBe(0); // belum 12 frame
    m.aturFpsEfektif(4);
    expect(m.bingkaiRiwayat).toBe(6);
    h = m.perbarui([{ id: 1, kotak: kotakDi(50, 50), kelas: 'mobil' }]);
    expect(h.zona.z?.menunggu).toBe(1);
    m.aturFpsEfektif(0); // tidak sah: diabaikan
    expect(m.bingkaiRiwayat).toBe(6);
  });

  test('PenyaringTerkunci.aturFpsEfektif: lepas kotak terkunci setara 1 dtk pada fps terukur', () => {
    const f = new PenyaringTerkunci([{ nama: 'z', poligon: ZONA }], {
      lebar: 100,
      tinggi: 100,
      fpsEfektif: 8,
    });
    f.aturFpsEfektif(3);
    // 3 track terkunci, lalu track baru bertumpuk disembunyikan, lepas setelah 3 frame tanpa tumpukan (1 dtk x 3 fps)
    const dasar = [tr(1, 50, 60)];
    for (let i = 0; i < 4; i++) f.saring(dasar);
    expect(f.saring([...dasar, tr(2, 52, 61)]).tersembunyi.map((t) => t.id)).toEqual([2]);
    const jauh = [...dasar, tr(2, 20, 20)];
    expect(f.saring(jauh).tersembunyi).toHaveLength(1);
    expect(f.saring(jauh).tersembunyi).toHaveLength(1);
    expect(f.saring(jauh).tersembunyi).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// C1: garis dekat tepi
// ---------------------------------------------------------------------------------------------------------------
describe('peringatan garis dekat tepi', () => {
  test('tepiGaris: kedua ujung dalam 5% dari satu tepi', () => {
    expect(tepiGaris([0.3, 0.01], [0.5, 0.02])).toBe('atas');
    expect(tepiGaris([0.3, 0.97], [0.5, 0.96])).toBe('bawah');
    expect(tepiGaris([0.02, 0.3], [0.04, 0.6])).toBe('kiri');
    expect(tepiGaris([0.98, 0.3], [0.99, 0.6])).toBe('kanan');
    expect(tepiGaris([0.3, 0.01], [0.5, 0.3])).toBeNull(); // hanya satu ujung
    expect(tepiGaris([0.3, 0.06], [0.5, 0.06])).toBeNull(); // 6% > 5%
    expect(tepiGaris([0.3, 0.05], [0.5, 0.05])).toBe('atas'); // tepat 5% masih diperingatkan
  });

  test('garisDekatTepi pada konfigurasi (garis masuk di tepi atas seperti kasus Magelang)', () => {
    const k = dariKonfigPython(
      {
        lines: [{ name: 'henti', a: [200, 300], b: [500, 200], from: [350, 250] }],
        zones: [
          {
            name: 'antrean',
            garis_henti: 'henti',
            points: [
              [100, 100],
              [600, 100],
              [600, 330],
              [100, 330],
            ],
          },
        ],
        privasi: { lingkaran_wajah: [] },
        margin_abu_px: 0,
      } as never,
      { kameraId: 'cam', ukuran: { lebar: 640, tinggi: 360 } },
    );
    expect(garisDekatTepi(k)).toEqual([]);
    const kaki = k.kaki[0];
    if (!kaki) throw new Error('kaki');
    kaki.garisMasuk = {
      id: 'm',
      nama: 'masuk',
      a: [424 / 640, 5 / 360],
      b: [573 / 640, 12 / 360],
      dari: [0.7, 0.0],
    };
    const w = garisDekatTepi(k);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ jenis: 'masuk', tepi: 'atas' });
    expect(pesanDekatTepi(w[0] as NonNullable<(typeof w)[0]>)).toContain('tepi atas');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// B: format kartu
// ---------------------------------------------------------------------------------------------------------------
describe('format kartu hitungan', () => {
  test('teksRumusAntrean: rumus jelas; null bila nilai awal belum ada / server lama', () => {
    expect(teksRumusAntrean({ total: 6, awal: { total: 8 }, masuk: 0, keluar: 2 })).toBe(
      '6 = awal 8 + masuk 0 − keluar 2',
    );
    expect(
      teksRumusAntrean({ total: 7, awal: { total: 8 }, masuk: 0, keluar: 2, penyesuaian: 1 }),
    ).toBe('7 = awal 8 + masuk 0 − keluar 2 + penyesuaian 1');
    expect(teksRumusAntrean({ total: 3, awal: null, masuk: 0, keluar: 0 })).toBeNull();
    expect(teksRumusAntrean({ total: 3, awal: { total: 3 } })).toBeNull();
  });

  test('jumlahMasukKeluarIo menjumlah semua kaki; null tanpa rincian', () => {
    const io = (masuk: number, keluar: number) => ({
      total: 0,
      perKelas: {},
      awal: { total: 0, perKelas: {} },
      koreksiTerakhir: null,
      jumlahKoreksi: 0,
      selisihBesar: false,
      masuk,
      keluar,
      masukPerKelas: { mobil: masuk },
      keluarPerKelas: { motor: keluar },
      masukSisi: 1,
    });
    const kaki = (a: ReturnType<typeof io> | null) => ({
      nama: 'k',
      antreanIo: a,
      terlihat: { total: 0, perKelas: {} },
      antreanPersen: null,
    });
    expect(jumlahMasukKeluarIo({ kaki: [kaki(io(2, 1)), kaki(io(1, 3)), kaki(null)] })).toEqual({
      masuk: 3,
      keluar: 4,
      masukPerKelas: { mobil: 3 },
      keluarPerKelas: { motor: 4 },
      masukSisi: 2,
    });
    expect(jumlahMasukKeluarIo({ kaki: [kaki(null)] })).toBeNull();
    expect(jumlahMasukKeluarIo({})).toBeNull();
  });

  test('antreanUtama: kotak bila ada, selain itu latar (server lama)', () => {
    expect(antreanUtama({ antreanPersen: 5, antreanKotakPersen: 20 })).toBe(20);
    expect(antreanUtama({ antreanPersen: 5, antreanKotakPersen: null })).toBeNull();
    expect(antreanUtama({ antreanPersen: 5 })).toBe(5);
  });
});
