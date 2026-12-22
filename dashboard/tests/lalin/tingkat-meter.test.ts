/**
 * Tingkat macet dari meter (T2b): fungsi murni, ambang per kaki pada konfigurasi (skema, validasi lama+baru, reducer,
 * salin, ekspor Python) dan pesan `penanda` live.
 */
import { describe, expect, test } from 'bun:test';
import { type AksiPenanda, keadaanAwal, reducerPenanda } from '../../app/lib/penanda/reducer';
import {
  galatKonfigKamera,
  type KonfigKamera,
  keKonfigPython,
  PARAMETER_BAWAAN,
  validKonfigKamera,
} from '../../server/lalin/konfig';
import { aturAmbangTingkat, salinPenanda } from '../../server/lalin/penanda/operasi';
import { validasiKonfig } from '../../server/lalin/penanda/validasi';
import { ringkasPenandaLive } from '../../server/lalin/status-kotak';
import {
  AMBANG_BAWAAN,
  ambangEfektif,
  BATAS_AMBANG,
  galatAmbang,
  keteranganAmbang,
  LABEL_TINGKAT,
  tingkatDariMeter,
  URUT_TINGKAT,
  WARNA_TINGKAT,
  warnaTingkatRgba,
} from '../../server/lalin/tingkat-meter';

function konfigUji(ambang?: number[], skala?: { pita: number; meter: number }[]): KonfigKamera {
  return {
    versi: 1,
    kameraId: 'cam-1',
    ukuranAcuan: { lebar: 1000, tinggi: 500 },
    kaki: [
      {
        id: 'k1',
        nama: 'Timur',
        zonaAntrean: {
          id: 'z1',
          nama: 'Antrean timur',
          titik: [
            [0.4, 0.2],
            [0.6, 0.2],
            [0.6, 0.8],
            [0.4, 0.8],
          ],
        },
        garisBerhenti: {
          id: 'g1',
          nama: 'Garis timur',
          a: [0.4, 0.8],
          b: [0.6, 0.8],
          dari: [0.5, 0.7],
        },
        ...(ambang ? { ambangTingkatMeter: ambang } : {}),
        ...(skala ? { skalaMeter: skala } : {}),
      },
    ],
    garisLain: [],
    zonaLain: [],
    privasi: { lingkaranWajah: [] },
    parameter: PARAMETER_BAWAAN,
  };
}

describe('tingkatDariMeter', () => {
  test('ambang bawaan 50/150/200: batas bawah termasuk tingkat di atasnya', () => {
    expect(AMBANG_BAWAAN).toEqual([50, 150, 200]);
    const kasus: [number, string][] = [
      [0, 'lancar'],
      [49.9, 'lancar'],
      [50, 'padat'],
      [149.9, 'padat'],
      [150, 'macet'],
      [199.9, 'macet'],
      [200, 'macet-parah'],
      [400, 'macet-parah'],
    ];
    for (const [m, k] of kasus) expect(tingkatDariMeter(m)).toBe(k as never);
  });

  test('ambang kustom dan nilai tak sah (negatif/NaN = lancar)', () => {
    expect(tingkatDariMeter(24, [20, 25, 50])).toBe('padat');
    expect(tingkatDariMeter(25, [20, 25, 50])).toBe('macet');
    expect(tingkatDariMeter(-5)).toBe('lancar');
    expect(tingkatDariMeter(Number.NaN)).toBe('lancar');
  });

  test('empat tingkat: label Indonesia, warna berbeda, keterangan rentang', () => {
    expect(URUT_TINGKAT).toEqual(['lancar', 'padat', 'macet', 'macet-parah']);
    expect(URUT_TINGKAT.map((k) => LABEL_TINGKAT[k])).toEqual([
      'Lancar',
      'Padat',
      'Macet',
      'Macet parah',
    ]);
    expect(new Set(URUT_TINGKAT.map((k) => WARNA_TINGKAT[k].hex)).size).toBe(4);
    expect(warnaTingkatRgba('macet-parah', 0.3)).toBe('rgba(224, 49, 49, 0.3)');
    expect(keteranganAmbang([10, 30, 60])).toEqual({
      lancar: '< 10 m',
      padat: '10-30 m',
      macet: '30-60 m',
      'macet-parah': '>= 60 m',
    });
  });
});

describe('ambang tingkat: validasi', () => {
  const kode = (a: number[]) => galatAmbang(a).map((g) => g.kode);
  test('sah', () => {
    expect(galatAmbang([10, 30, 60])).toEqual([]);
    expect(galatAmbang([BATAS_AMBANG.min, 2, BATAS_AMBANG.maks])).toEqual([]);
  });
  test('jumlah, bukan angka, di luar rentang, tidak naik tegas', () => {
    expect(kode([10, 30])).toEqual(['ambang-jumlah']);
    expect(kode([10, 30, 60, 90])).toEqual(['ambang-jumlah']);
    expect(kode([10, Number.NaN, 60])).toEqual(['ambang-bukan-angka']);
    expect(kode([0, 30, 60])).toEqual(['ambang-di-luar']);
    expect(kode([10, 30, 501])).toEqual(['ambang-di-luar']);
    expect(kode([-1, 30, 60])).toEqual(['ambang-di-luar']);
    expect(kode([30, 30, 60])).toEqual(['ambang-tidak-naik']);
    expect(kode([40, 30, 60])).toEqual(['ambang-tidak-naik']);
  });
  test('ambangEfektif: milik kaki bila sah, selain itu bawaan', () => {
    expect(ambangEfektif({})).toEqual([50, 150, 200]);
    expect(ambangEfektif({ ambangTingkatMeter: [5, 15, 40] })).toEqual([5, 15, 40]);
    expect(ambangEfektif({ ambangTingkatMeter: [50, 15, 40] })).toEqual([50, 150, 200]);
  });
});

describe('ambang tingkat: konfigurasi', () => {
  test('konfigurasi lama tanpa ambang tetap sah; dengan ambang sah lewat JSON', () => {
    expect(galatKonfigKamera(konfigUji())).toBeNull();
    expect(validasiKonfig(konfigUji())).toEqual({ ok: true });
    const k = konfigUji([5, 20, 45]);
    expect(validKonfigKamera(k)).toBe(true);
    expect(validasiKonfig(k)).toEqual({ ok: true });
    expect(validKonfigKamera(JSON.parse(JSON.stringify(k)))).toBe(true);
  });

  test('ambang tak sah ditolak validasi dengan jalur kaki', () => {
    const h = validasiKonfig(konfigUji([30, 20, 60]));
    expect(h.ok).toBe(false);
    if (!h.ok) {
      expect(h.galat[0]?.kode).toBe('ambang-tidak-naik');
      expect(h.galat[0]?.jalur).toBe('kaki[0].ambangTingkatMeter');
    }
  });

  test('tidak diekspor ke Python', () => {
    expect(keKonfigPython(konfigUji([5, 20, 45]))).toEqual(keKonfigPython(konfigUji()));
  });

  test('aturAmbangTingkat: pasang, kembalikan bawaan (hapus field), tanpa perubahan = objek sama', () => {
    const a = konfigUji();
    const b = aturAmbangTingkat(a, 'k1', [5, 20, 45]);
    expect(b.kaki[0]?.ambangTingkatMeter).toEqual([5, 20, 45]);
    expect(a.kaki[0]?.ambangTingkatMeter).toBeUndefined();
    expect(aturAmbangTingkat(b, 'k1', [5, 20, 45])).toBe(b);
    const c = aturAmbangTingkat(b, 'k1', null);
    expect('ambangTingkatMeter' in (c.kaki[0] as object)).toBe(false);
    expect(aturAmbangTingkat(a, 'k1', null)).toBe(a);
    expect(() => aturAmbangTingkat(a, 'x', [1, 2, 3])).toThrow('Kaki tidak ditemukan');
  });

  test('salinPenanda membuang ambang (dan skala) untuk kamera lain', () => {
    const asal = konfigUji([5, 20, 45]);
    const h = salinPenanda(asal);
    expect(h.konfig.kaki[0]?.ambangTingkatMeter).toBeUndefined();
    expect(h.peringatan).toContain('ambang tingkat tidak disalin');
    expect(asal.kaki[0]?.ambangTingkatMeter).toEqual([5, 20, 45]);
  });
});

describe('ambang tingkat: reducer', () => {
  const jalan = (s: ReturnType<typeof keadaanAwal>, ...a: AksiPenanda[]) =>
    a.reduce(reducerPenanda, s);
  const edit = () => jalan(keadaanAwal(konfigUji(), 1), { tipe: 'masukModeEdit' });

  test('pasang, undo/redo, kembalikan bawaan', () => {
    let s = jalan(edit(), { tipe: 'aturAmbang', kakiId: 'k1', ambang: [5, 20, 45] });
    expect(s.konfig.kaki[0]?.ambangTingkatMeter).toEqual([5, 20, 45]);
    expect(s.kotor).toBe(true);
    s = jalan(s, { tipe: 'undo' });
    expect(s.konfig.kaki[0]?.ambangTingkatMeter).toBeUndefined();
    s = jalan(s, { tipe: 'redo' });
    expect(s.konfig.kaki[0]?.ambangTingkatMeter).toEqual([5, 20, 45]);
    s = jalan(s, { tipe: 'aturAmbang', kakiId: 'k1', ambang: null });
    expect('ambangTingkatMeter' in (s.konfig.kaki[0] as object)).toBe(false);
  });

  test('ambang tak sah ditolak; tanpa perubahan tidak membuat undo', () => {
    const s0 = edit();
    const n = jalan(s0, { tipe: 'aturAmbang', kakiId: 'k1', ambang: [30, 20, 60] });
    expect(n.konfig).toBe(s0.konfig);
    expect(n.galat).toContain('naik');
    expect(jalan(s0, { tipe: 'aturAmbang', kakiId: 'k1', ambang: null })).toBe(s0);
  });

  test('di mode lihat aksi diabaikan', () => {
    const s = keadaanAwal(konfigUji(), 1);
    expect(reducerPenanda(s, { tipe: 'aturAmbang', kakiId: 'k1', ambang: [5, 20, 45] })).toBe(s);
  });
});

describe('pesan penanda live membawa skala dan ambang (hanya angka)', () => {
  test('kaki dengan skala dan ambang: field ada dan berisi angka saja', () => {
    const skala = [
      { pita: 0, meter: 0 },
      { pita: 0.5, meter: 12 },
      { pita: 1, meter: 30 },
    ];
    const r = ringkasPenandaLive(konfigUji([5, 20, 45], skala));
    expect(r.kaki[0]?.skalaMeter).toEqual(skala);
    expect(r.kaki[0]?.ambangTingkatMeter).toEqual([5, 20, 45]);
    const json = JSON.stringify(r);
    expect(json).not.toMatch(/https?:|rtsp|\.m3u8/i);
    for (const t of r.kaki[0]?.skalaMeter ?? []) {
      expect(typeof t.pita).toBe('number');
      expect(typeof t.meter).toBe('number');
    }
  });

  test('kaki tanpa skala/ambang: field tidak ada (kompatibel mundur)', () => {
    const r = ringkasPenandaLive(konfigUji());
    expect('skalaMeter' in (r.kaki[0] as object)).toBe(false);
    expect('ambangTingkatMeter' in (r.kaki[0] as object)).toBe(false);
  });
});
