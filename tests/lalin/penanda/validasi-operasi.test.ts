import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  dariKonfigPython,
  type KonfigKamera,
  PARAMETER_BAWAAN,
  periksaKonfigPython,
} from '../../../server/lalin/konfig';
import {
  GalatOperasi,
  geserPenanda,
  geserTitik,
  hapusKaki,
  hapusPenanda,
  hapusTitik,
  jepitTitik,
  PERINGATAN_SALIN,
  salinPenanda,
  tambahKaki,
  tambahPenanda,
  tambahTitikTengahSisi,
  ubahNama,
} from '../../../server/lalin/penanda/operasi';
import { poligonBersilang, validasiKonfig } from '../../../server/lalin/penanda/validasi';

const UKURAN = { lebar: 1280, tinggi: 574 };

function dasar(): KonfigKamera {
  return {
    versi: 1,
    kameraId: 'cam-1',
    ukuranAcuan: UKURAN,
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
    garisLain: [],
    zonaLain: [],
    privasi: { lingkaranWajah: [] },
    parameter: PARAMETER_BAWAAN,
  };
}

const kodeGalat = (k: KonfigKamera) => {
  const h = validasiKonfig(k);
  return h.ok ? [] : h.galat.map((g) => g.kode);
};

describe('poligonBersilang', () => {
  test('persegi tidak bersilang', () => {
    expect(
      poligonBersilang([
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ]),
    ).toBe(false);
  });
  test('bowtie bersilang', () => {
    expect(
      poligonBersilang([
        [0, 0],
        [10, 10],
        [10, 0],
        [0, 10],
      ]),
    ).toBe(true);
  });
  test('titik berimpit dianggap bermasalah', () => {
    expect(
      poligonBersilang([
        [0, 0],
        [0, 0],
        [10, 0],
        [10, 10],
      ]),
    ).toBe(true);
  });
  test('titik tak berurutan berimpit bermasalah', () => {
    expect(
      poligonBersilang([
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 0],
        [-5, 10],
      ]),
    ).toBe(true);
  });
  test('cekung tanpa silang lolos', () => {
    expect(
      poligonBersilang([
        [0, 0],
        [10, 0],
        [10, 10],
        [5, 3],
        [0, 10],
      ]),
    ).toBe(false);
  });
});

describe('validasiKonfig', () => {
  test('konfigurasi dasar sah', () => {
    expect(validasiKonfig(dasar())).toEqual({ ok: true });
  });
  test('riset/asset/config.json yang dikonversi lolos', () => {
    const cfg = periksaKonfigPython(
      JSON.parse(
        readFileSync(
          path.join(import.meta.dir, '..', '..', 'fixtures', 'lalin', 'config.json'),
          'utf-8',
        ),
      ),
    );
    const k = dariKonfigPython(cfg, { kameraId: 'cam', ukuran: UKURAN });
    const h = validasiKonfig(k);
    expect(h.ok ? [] : h.galat).toEqual([]);
  });
  test('zona bersilang ditolak dengan jalur', () => {
    const k = dasar();
    k.kaki[0]!.zonaAntrean.titik = [
      [0.1, 0.1],
      [0.4, 0.4],
      [0.4, 0.1],
      [0.1, 0.4],
    ];
    const h = validasiKonfig(k);
    expect(h.ok).toBe(false);
    if (!h.ok)
      expect(h.galat[0]).toMatchObject({ kode: 'zona-bersilang', jalur: 'kaki[0].zonaAntrean' });
  });
  test('titik di luar 0..1', () => {
    const k = dasar();
    k.kaki[0]!.garisBerhenti.a = [1.2, 0.5];
    expect(kodeGalat(k)).toContain('titik-di-luar-frame');
  });
  test('zona terlalu kecil dan kurang titik', () => {
    const k = dasar();
    k.kaki[0]!.zonaAntrean.titik = [
      [0.1, 0.1],
      [0.1005, 0.1],
      [0.1, 0.1005],
    ];
    expect(kodeGalat(k)).toContain('zona-terlalu-kecil');
    k.kaki[0]!.zonaAntrean.titik = [
      [0.1, 0.1],
      [0.4, 0.4],
    ];
    expect(kodeGalat(k)).toContain('zona-kurang-titik');
  });
  test('garis dua titik berimpit', () => {
    const k = dasar();
    k.kaki[0]!.garisBerhenti.b = k.kaki[0]!.garisBerhenti.a;
    expect(kodeGalat(k)).toContain('garis-terlalu-pendek');
  });
  test('dari di garis / terlalu dekat / cukup jauh', () => {
    const k = dasar();
    k.kaki[0]!.garisBerhenti.dari = [0.6, 0.8];
    expect(kodeGalat(k)).toContain('dari-di-garis');
    // 574 px * 0.005 = 2.87 px < 5
    k.kaki[0]!.garisBerhenti.dari = [0.6, 0.795];
    expect(kodeGalat(k)).toContain('dari-terlalu-dekat');
    k.kaki[0]!.garisBerhenti.dari = [0.6, 0.78];
    expect(kodeGalat(k)).not.toContain('dari-terlalu-dekat');
    expect(validasiKonfig(k, { jarakMinPiksel: 20 }).ok).toBe(false);
  });
  test('nama kosong, terlalu panjang, ganda', () => {
    const k = dasar();
    k.kaki[0]!.nama = '  ';
    expect(kodeGalat(k)).toContain('nama-kosong');
    k.kaki[0]!.nama = 'x'.repeat(61);
    expect(kodeGalat(k)).toContain('nama-terlalu-panjang');
    const k2 = tambahPenanda(dasar(), 'areaLain');
    k2.zonaLain[0]!.nama = 'Antrean timur';
    expect(kodeGalat(k2)).toContain('nama-ganda');
  });
  test('kaki tidak lengkap dan terlalu banyak', () => {
    const k = dasar();
    (k.kaki[0] as unknown as { zonaAntrean: unknown }).zonaAntrean = undefined;
    expect(kodeGalat(k)).toContain('kaki-tidak-lengkap');
    let b = dasar();
    for (let i = 0; i < 7; i++) b = tambahKaki(b);
    expect(b.kaki.length).toBe(8);
    expect(validasiKonfig(b)).toEqual({ ok: true });
    expect(() => tambahKaki(b)).toThrow('Maksimal 8 kaki');
    expect(kodeGalat({ ...b, kaki: [...b.kaki, ...b.kaki] })).toContain('kaki-terlalu-banyak');
  });
});

describe('operasi', () => {
  test('jepitTitik', () => {
    expect(jepitTitik([-1, 2])).toEqual([0, 1]);
    expect(jepitTitik([2, 2], UKURAN)).toEqual([1279 / 1280, 573 / 574]);
    expect(jepitTitik([0.3, 0.4])).toEqual([0.3, 0.4]);
    expect(jepitTitik([Number.NaN, 0.4])).toEqual([0, 0.4]);
  });
  test('geserTitik tidak mengubah masukan dan menjepit', () => {
    const k = dasar();
    const salinan = structuredClone(k);
    const n = geserTitik(k, { jenis: 'zonaAntrean', kakiId: 'k1' }, 0, [-5, 0.2]);
    expect(k).toEqual(salinan);
    expect(n.kaki[0]!.zonaAntrean.titik[0]).toEqual([0, 0.2]);
    const g = geserTitik(k, { jenis: 'garisBerhenti', kakiId: 'k1' }, 2, [0.1, 0.1]);
    expect(g.kaki[0]!.garisBerhenti.dari).toEqual([0.1, 0.1]);
    expect(() => geserTitik(k, { jenis: 'zonaAntrean', kakiId: 'k1' }, 9, [0, 0])).toThrow(
      GalatOperasi,
    );
  });
  test('geserPenanda memindah seluruh bentuk dan berhenti di tepi frame', () => {
    const k = dasar();
    const r = { jenis: 'zonaAntrean' as const, kakiId: 'k1' };
    const n = geserPenanda(k, r, 0.1, 0.05);
    expect(n.kaki[0]!.zonaAntrean.titik[0]![0]).toBeCloseTo(0.6);
    expect(n.kaki[0]!.zonaAntrean.titik[0]![1]).toBeCloseTo(0.45);
    const kanan = geserPenanda(k, r, 5, 0);
    const xs = kanan.kaki[0]!.zonaAntrean.titik.map((p) => p[0]);
    expect(Math.max(...xs)).toBeCloseTo(1279 / 1280);
    // bentuk tidak berubah
    expect(xs[1]! - xs[0]!).toBeCloseTo(0.3);
    const kiriAtas = geserPenanda(k, r, -5, -5);
    expect(Math.min(...kiriAtas.kaki[0]!.zonaAntrean.titik.map((p) => p[0]))).toBe(0);
    expect(Math.min(...kiriAtas.kaki[0]!.zonaAntrean.titik.map((p) => p[1]))).toBe(0);
    // garis: ketiga titik (termasuk dari) ikut
    const gb = geserPenanda(k, { jenis: 'garisBerhenti', kakiId: 'k1' }, 0, 5);
    expect(gb.kaki[0]!.garisBerhenti.a[1]).toBeCloseTo(573 / 574);
    expect(gb.kaki[0]!.garisBerhenti.dari[1]).toBeCloseTo(573 / 574 - 0.1);
  });
  test('tambah titik di tengah sisi (termasuk sisi penutup)', () => {
    const r = { jenis: 'zonaAntrean' as const, kakiId: 'k1' };
    const n = tambahTitikTengahSisi(dasar(), r, 0);
    expect(n.kaki[0]!.zonaAntrean.titik.length).toBe(5);
    expect(n.kaki[0]!.zonaAntrean.titik[1]).toEqual([0.65, 0.4]);
    const m = tambahTitikTengahSisi(dasar(), r, 3);
    expect(m.kaki[0]!.zonaAntrean.titik[4]).toEqual([0.5, 0.55]);
    expect(() =>
      tambahTitikTengahSisi(dasar(), { jenis: 'garisBerhenti', kakiId: 'k1' }, 0),
    ).toThrow('hanya bisa ditambah pada zona');
  });
  test('hapus titik: minimal 3', () => {
    const r = { jenis: 'zonaAntrean' as const, kakiId: 'k1' };
    const n = hapusTitik(dasar(), r, 1);
    expect(n.kaki[0]!.zonaAntrean.titik.length).toBe(3);
    expect(() => hapusTitik(n, r, 0)).toThrow('minimal 3');
  });
  test('ubahNama', () => {
    const n = ubahNama(dasar(), { jenis: 'garisBerhenti', kakiId: 'k1' }, 'Baru');
    expect(n.kaki[0]!.garisBerhenti.nama).toBe('Baru');
  });
  test('tambah dan hapus penanda per jenis', () => {
    let k = dasar();
    k = tambahPenanda(k, 'garisMasuk', 'k1');
    k = tambahPenanda(k, 'zonaKeluar', 'k1');
    k = tambahPenanda(k, 'areaLain');
    k = tambahPenanda(k, 'areaLain');
    expect(k.kaki[0]!.garisMasuk).toBeDefined();
    expect(k.kaki[0]!.zonaKeluar).toBeDefined();
    expect(k.zonaLain.length).toBe(2);
    expect(new Set(k.zonaLain.map((z) => z.id)).size).toBe(2);
    expect(validasiKonfig(k)).toEqual({ ok: true });
    expect(() => tambahPenanda(k, 'garisMasuk', 'k1')).toThrow(GalatOperasi);
    expect(() => tambahPenanda(k, 'zonaAntrean', 'k1')).toThrow(GalatOperasi);
    k = hapusPenanda(k, { jenis: 'garisMasuk', kakiId: 'k1' });
    k = hapusPenanda(k, { jenis: 'zonaKeluar', kakiId: 'k1' });
    k = hapusPenanda(k, { jenis: 'areaLain', id: k.zonaLain[0]!.id });
    expect(k.kaki[0]!.garisMasuk).toBeUndefined();
    expect(k.zonaLain.length).toBe(1);
    expect(() => hapusPenanda(k, { jenis: 'garisBerhenti', kakiId: 'k1' })).toThrow(GalatOperasi);
  });
  test('tambahKaki dan hapusKaki', () => {
    const k = tambahKaki(dasar());
    expect(k.kaki.length).toBe(2);
    expect(validasiKonfig(k)).toEqual({ ok: true });
    expect(hapusKaki(k, 'k1').kaki.length).toBe(1);
  });
  test('salinPenanda: salinan dalam + peringatan', () => {
    const k = dasar();
    const s = salinPenanda(k);
    expect(s.peringatan).toBe(PERINGATAN_SALIN);
    expect(s.konfig).toEqual(k);
    expect(s.konfig).not.toBe(k);
    expect(s.konfig.kaki[0]).not.toBe(k.kaki[0]);
  });
});
