import { describe, expect, test } from 'bun:test';
import {
  akanMengganti,
  cariItem,
  cariSasaran,
  daftarItem,
  dariAcuan,
  dariLayar,
  jarakKeSegmen,
  kakiTujuan,
  keAcuan,
  keLayar,
  konfigKosong,
  panahArah,
  terapkanGambar,
  terapkanSeret,
  titikDalamPoligon,
  ukuranLayarDari,
} from '../../../../app/lib/penanda/kanvas';
import type { KonfigKamera } from '../../../../server/lalin/konfig';
import { GalatOperasi } from '../../../../server/lalin/penanda/operasi';
import { validasiKonfig } from '../../../../server/lalin/penanda/validasi';

const LAYAR = { lebar: 1000, tinggi: 500 };

function konfigContoh(): KonfigKamera {
  return {
    ...konfigKosong('klip-uji'),
    kaki: [
      {
        id: 'k1',
        nama: 'Timur',
        zonaAntrean: {
          id: 'z1',
          nama: 'Antrean timur',
          titik: [
            [0.5, 0.4],
            [0.8, 0.4],
            [0.8, 0.7],
            [0.5, 0.7],
          ],
        },
        garisBerhenti: {
          id: 'g1',
          nama: 'Garis timur',
          a: [0.5, 0.8],
          b: [0.8, 0.8],
          dari: [0.65, 0.7],
        },
      },
    ],
    zonaLain: [
      {
        id: 'zl',
        nama: 'Area lain',
        titik: [
          [0.05, 0.05],
          [0.25, 0.05],
          [0.25, 0.25],
        ],
      },
    ],
  };
}

describe('koordinat', () => {
  test('ukuran layar mengikuti rasio frame acuan', () => {
    const u = ukuranLayarDari(640, { lebar: 1280, tinggi: 574 });
    expect(u.lebar).toBe(640);
    expect(u.tinggi).toBeCloseTo(287, 5);
  });

  test('layar <-> norm bolak-balik dan dijepit ke 0..1', () => {
    const n = dariLayar(250, 100, LAYAR);
    expect(n).toEqual([0.25, 0.2]);
    expect(keLayar(n, LAYAR)).toEqual([250, 100]);
    expect(dariLayar(-50, 900, LAYAR)).toEqual([0, 1]);
    expect(dariLayar(Number.NaN, 10, LAYAR)).toEqual([0, 0.02]);
  });

  test('norm <-> piksel acuan (satu desimal)', () => {
    const a = { lebar: 1280, tinggi: 574 };
    expect(keAcuan([0.5, 0.5], a)).toEqual([640, 287]);
    expect(keAcuan([1 / 3, 0.123456], a)).toEqual([426.7, 70.9]);
    expect(dariAcuan(640, 287, a)).toEqual([0.5, 0.5]);
  });
});

describe('geometri', () => {
  test('jarak titik ke segmen: tegak lurus, ujung, segmen nol', () => {
    expect(jarakKeSegmen([5, 3], [0, 0], [10, 0])).toBe(3);
    expect(jarakKeSegmen([-3, 4], [0, 0], [10, 0])).toBe(5);
    expect(jarakKeSegmen([3, 4], [0, 0], [0, 0])).toBe(5);
  });

  test('titik dalam poligon', () => {
    const kotak = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ] as const;
    expect(titikDalamPoligon([5, 5], kotak)).toBe(true);
    expect(titikDalamPoligon([15, 5], kotak)).toBe(false);
    expect(titikDalamPoligon([5, -1], kotak)).toBe(false);
  });

  test('panah arah menjauhi sisi `dari` (tegak lurus garis)', () => {
    const acuan = { lebar: 1000, tinggi: 500 };
    // garis mendatar di y=0.8, dari di atas (y lebih kecil) -> panah ke bawah
    const bawah = panahArah({ a: [0.2, 0.8], b: [0.6, 0.8], dari: [0.4, 0.7] }, acuan, 40);
    expect(bawah.mulai[0]).toBeCloseTo(0.4, 6);
    expect(bawah.mulai[1]).toBeCloseTo(0.8, 6);
    expect(bawah.ke[0]).toBeCloseTo(0.4, 6);
    expect(bawah.ke[1]).toBeCloseTo(0.8 + 40 / 500, 6);
    // dari di bawah -> panah ke atas
    const atas = panahArah({ a: [0.2, 0.8], b: [0.6, 0.8], dari: [0.4, 0.9] }, acuan, 40);
    expect(atas.ke[1]).toBeCloseTo(0.8 - 40 / 500, 6);
    // garis nol panjang tidak melempar
    expect(panahArah({ a: [0.2, 0.8], b: [0.2, 0.8], dari: [0.4, 0.9] }, acuan).ke).toEqual(
      panahArah({ a: [0.2, 0.8], b: [0.2, 0.8], dari: [0.4, 0.9] }, acuan).mulai,
    );
  });
});

describe('daftarItem', () => {
  test('urutan gambar dan penanda baca-saja', () => {
    const items = daftarItem(konfigContoh());
    expect(items.map((i) => i.jenis)).toEqual(['areaLain', 'zonaAntrean', 'garisBerhenti']);
    expect(items.map((i) => i.bacaSaja)).toEqual([false, false, false]);
    expect(cariItem(items, { jenis: 'zonaAntrean', kakiId: 'k1' })?.nama).toBe('Antrean timur');
    expect(cariItem(items, null)).toBeNull();
  });
});

describe('cariSasaran', () => {
  const items = daftarItem(konfigContoh());
  const cari = (
    x: number,
    y: number,
    terpilih = null as null | { jenis: 'zonaAntrean'; kakiId: string },
    bolehEdit = true,
  ) => cariSasaran(items, [x, y], LAYAR, { terpilih, bolehEdit });

  test('titik zona kena walau tidak terpilih, dengan indeksnya', () => {
    const s = cari(800, 200); // titik ke-1 zona antrean (0.8,0.4)
    expect(s?.tipe).toBe('titik');
    expect(s?.tipe === 'titik' && s.indeks).toBe(1);
    expect(s?.item.jenis).toBe('zonaAntrean');
  });

  test('di mode lihat titik tidak jadi sasaran titik tetapi tepi', () => {
    expect(cari(800, 200, null, false)?.tipe).toBe('tepi');
  });

  test('tengah sisi hanya untuk zona terpilih', () => {
    // sisi atas zona: dari (0.5,0.4) ke (0.8,0.4) -> tengah (0.65,0.4) = (650,200)
    const sendiri = cari(650, 200, { jenis: 'zonaAntrean', kakiId: 'k1' });
    expect(sendiri?.tipe).toBe('tengahSisi');
    expect(sendiri?.tipe === 'tengahSisi' && sendiri.indeksSisi).toBe(0);
    expect(cari(650, 200)?.tipe).toBe('tepi');
  });

  test('tepi garis berhenti dan titik `dari` (indeks 2)', () => {
    expect(cari(650, 400)?.tipe).toBe('tepi');
    const dari = cari(650, 350); // dari (0.65,0.7)
    expect(dari?.tipe).toBe('titik');
    expect(dari?.tipe === 'titik' && dari.indeks).toBe(2);
    expect(dari?.item.jenis).toBe('garisBerhenti');
  });

  test('isi zona hanya memilih, bukan tepi', () => {
    const s = cari(650, 280);
    expect(s?.tipe).toBe('isi');
    expect(s?.item.jenis).toBe('zonaAntrean');
  });

  test('di luar semua penanda -> null', () => {
    expect(cari(950, 450)).toBeNull();
  });

  test('area lain bisa diedit: titiknya pegangan, tepi dan isi memilih', () => {
    const titik = cari(50, 25); // titik pertama area lain (0.05,0.05)
    expect(titik?.tipe).toBe('titik');
    expect(titik?.item.jenis).toBe('areaLain');
    expect(cari(100, 50)?.item.jenis).toBe('areaLain');
  });
});

describe('terapkanSeret (pratinjau)', () => {
  test('titik dan tepi mengubah tampilan tanpa mengubah masukan', () => {
    const k = konfigContoh();
    const r = { jenis: 'zonaAntrean', kakiId: 'k1' } as const;
    const a = terapkanSeret(k, { tipe: 'titik', rujukan: r, indeks: 0, ke: [0.4, 0.3] });
    expect(a.kaki[0]?.zonaAntrean.titik[0]).toEqual([0.4, 0.3]);
    expect(k.kaki[0]?.zonaAntrean.titik[0]).toEqual([0.5, 0.4]);
    const b = terapkanSeret(k, { tipe: 'tepi', rujukan: r, dx: 0.05, dy: -0.1 });
    expect(b.kaki[0]?.zonaAntrean.titik[2]?.[0]).toBeCloseTo(0.85, 9);
    expect(b.kaki[0]?.zonaAntrean.titik[2]?.[1]).toBeCloseTo(0.6, 9);
    expect(terapkanSeret(k, null)).toBe(k);
  });

  test('titik dijepit ke dalam frame', () => {
    const k = konfigContoh();
    const a = terapkanSeret(k, {
      tipe: 'titik',
      rujukan: { jenis: 'zonaAntrean', kakiId: 'k1' },
      indeks: 1,
      ke: [1.5, -0.5],
    });
    const t = a.kaki[0]?.zonaAntrean.titik[1] as [number, number];
    expect(t[0]).toBeLessThanOrEqual(1);
    expect(t[1]).toBe(0);
  });

  test('rujukan salah -> tampilan tidak berubah (tidak melempar)', () => {
    const k = konfigContoh();
    expect(
      terapkanSeret(k, {
        tipe: 'titik',
        rujukan: { jenis: 'zonaAntrean', kakiId: 'x' },
        indeks: 0,
        ke: [0, 0],
      }),
    ).toBe(k);
  });
});

describe('terapkanGambar', () => {
  const zona: [number, number][] = [
    [0.1, 0.5],
    [0.4, 0.5],
    [0.4, 0.9],
    [0.1, 0.9],
  ];

  test('zona tanpa kaki membuat kaki baru yang lengkap dan valid', () => {
    const { konfig, rujukan } = terapkanGambar(konfigKosong('klip-uji'), 'zonaAntrean', zona);
    expect(konfig.kaki).toHaveLength(1);
    expect(rujukan).toEqual({ jenis: 'zonaAntrean', kakiId: konfig.kaki[0]?.id });
    expect(konfig.kaki[0]?.zonaAntrean.titik).toEqual(zona);
    expect(validasiKonfig(konfig).ok).toBe(true);
  });

  test('garis berhenti mengganti garis kaki terpilih (id dan nama dipertahankan)', () => {
    const k = konfigContoh();
    const { konfig } = terapkanGambar(
      k,
      'garisBerhenti',
      [
        [0.1, 0.85],
        [0.4, 0.85],
        [0.25, 0.75],
      ],
      'k1',
    );
    const g = konfig.kaki[0]?.garisBerhenti;
    expect(g?.id).toBe('g1');
    expect(g?.nama).toBe('Garis timur');
    expect(g?.a).toEqual([0.1, 0.85]);
    expect(g?.dari).toEqual([0.25, 0.75]);
    expect(k.kaki[0]?.garisBerhenti.a).toEqual([0.5, 0.8]);
  });

  test('garis masuk dibuat pada kaki; tanpa kaki -> galat', () => {
    const { konfig } = terapkanGambar(
      konfigContoh(),
      'garisMasuk',
      [
        [0.5, 0.3],
        [0.8, 0.3],
        [0.65, 0.2],
      ],
      'k1',
    );
    expect(konfig.kaki[0]?.garisMasuk?.dari).toEqual([0.65, 0.2]);
    expect(() =>
      terapkanGambar(konfigKosong('klip-uji'), 'garisMasuk', [
        [0.5, 0.3],
        [0.8, 0.3],
        [0.65, 0.2],
      ]),
    ).toThrow(GalatOperasi);
  });

  test('jumlah titik salah -> galat; titik dijepit', () => {
    expect(() =>
      terapkanGambar(
        konfigContoh(),
        'zonaAntrean',
        [
          [0, 0],
          [1, 1],
        ],
        'k1',
      ),
    ).toThrow(GalatOperasi);
    expect(() =>
      terapkanGambar(
        konfigContoh(),
        'garisBerhenti',
        [
          [0, 0],
          [1, 1],
        ],
        'k1',
      ),
    ).toThrow(GalatOperasi);
    const { konfig } = terapkanGambar(konfigKosong('klip-uji'), 'zonaAntrean', [
      [-1, 0.5],
      [2, 0.5],
      [0.5, 2],
    ]);
    for (const [x, y] of konfig.kaki[0]?.zonaAntrean.titik ?? []) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
      expect(y).toBeLessThanOrEqual(1);
    }
  });

  test('kakiTujuan dan akanMengganti', () => {
    const k = konfigContoh();
    expect(kakiTujuan(k, 'zonaAntrean', null)).toBeUndefined();
    expect(kakiTujuan(k, 'zonaAntrean', { jenis: 'garisBerhenti', kakiId: 'k1' })).toBe('k1');
    expect(kakiTujuan(k, 'garisMasuk', null)).toBe('k1');
    expect(kakiTujuan(k, 'zonaAntrean', { jenis: 'areaLain', id: 'zl' })).toBeUndefined();
    expect(akanMengganti(k, 'zonaAntrean', 'k1')).toBe(true);
    expect(akanMengganti(k, 'garisMasuk', 'k1')).toBe(false);
    expect(akanMengganti(k, 'zonaAntrean', undefined)).toBe(false);
  });

  test('area lain dan jalan keluar: tujuan, mengganti, menggambar', () => {
    const k = konfigContoh();
    const zona: [number, number][] = [
      [0.1, 0.1],
      [0.3, 0.1],
      [0.3, 0.3],
    ];
    expect(kakiTujuan(k, 'areaLain', { jenis: 'zonaAntrean', kakiId: 'k1' })).toBeUndefined();
    expect(kakiTujuan(k, 'zonaKeluar', null)).toBe('k1');
    expect(akanMengganti(k, 'areaLain', undefined)).toBe(false);
    expect(akanMengganti(k, 'zonaKeluar', 'k1')).toBe(false);

    const a = terapkanGambar(k, 'areaLain', zona);
    expect(a.konfig.zonaLain).toHaveLength(2);
    expect(a.rujukan.jenis).toBe('areaLain');
    expect(a.konfig.zonaLain.find((z) => z.id === a.rujukan.id)?.titik).toEqual(zona);
    expect(validasiKonfig(a.konfig).ok).toBe(true);

    const b = terapkanGambar(k, 'zonaKeluar', zona, 'k1');
    expect(b.konfig.kaki[0]?.zonaKeluar?.titik).toEqual(zona);
    expect(akanMengganti(b.konfig, 'zonaKeluar', 'k1')).toBe(true);
    const c = terapkanGambar(
      b.konfig,
      'zonaKeluar',
      zona.map(([x, y]) => [x + 0.1, y]),
      'k1',
    );
    expect(c.konfig.kaki[0]?.zonaKeluar?.id).toBe(b.konfig.kaki[0]?.zonaKeluar?.id);
    expect(() => terapkanGambar(k, 'zonaKeluar', zona)).toThrow(GalatOperasi);
    expect(() => terapkanGambar(k, 'areaLain', zona.slice(0, 2))).toThrow(GalatOperasi);
  });
});
