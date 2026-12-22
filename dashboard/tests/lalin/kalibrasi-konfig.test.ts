/**
 * Kalibrasi kamera pada konfigurasi (T2c): skema + validasi (lama dan baru), operasi dan reducer (undo/redo),
 * `salinPenanda`, pesan `penanda` live, dan `KakiLive.antreanMeter` memakai kalibrasi (prioritas atas skala kaki).
 */
import { describe, expect, test } from 'bun:test';
import { type AksiPenanda, keadaanAwal, reducerPenanda } from '../../app/lib/penanda/reducer';
import { buatLapis, buatMesin, hitungDari } from '../../server/deteksi/pengelola';
import { ujungAntreanMeterKal } from '../../server/lalin/kalibrasi';
import {
  galatKonfigKamera,
  type KonfigKamera,
  keKonfigPython,
  PARAMETER_BAWAAN,
  validKonfigKamera,
} from '../../server/lalin/konfig';
import {
  aturKalibrasi,
  PERINGATAN_SALIN,
  PERINGATAN_SKALA_SALIN,
  salinPenanda,
} from '../../server/lalin/penanda/operasi';
import { validasiKonfig } from '../../server/lalin/penanda/validasi';
import { ringkasPenandaLive } from '../../server/lalin/status-kotak';

const L = 1000;
const T = 500;

const KAL = {
  titik: [
    [0.3, 0.95],
    [0.7, 0.95],
    [0.58, 0.45],
    [0.42, 0.45],
  ] as [number, number][],
  lebarM: 3.5,
  panjangM: 12,
};

function konfigUji(
  extra: Partial<KonfigKamera> = {},
  skala?: { pita: number; meter: number }[],
): KonfigKamera {
  return {
    versi: 1,
    kameraId: 'cam-1',
    ukuranAcuan: { lebar: L, tinggi: T },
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
        ...(skala ? { skalaMeter: skala } : {}),
      },
    ],
    garisLain: [],
    zonaLain: [],
    privasi: { lingkaranWajah: [] },
    parameter: PARAMETER_BAWAAN,
    ...extra,
  };
}

const jalan = (s: ReturnType<typeof keadaanAwal>, ...a: AksiPenanda[]) =>
  a.reduce(reducerPenanda, s);
const edit = (k = konfigUji()) => jalan(keadaanAwal(k), { tipe: 'masukModeEdit' });

describe('kalibrasi: konfigurasi', () => {
  test('konfigurasi lama tanpa kalibrasi tetap sah; dengan kalibrasi sah juga', () => {
    expect(galatKonfigKamera(konfigUji())).toBeNull();
    expect(validasiKonfig(konfigUji())).toEqual({ ok: true });
    const k = konfigUji({ kalibrasi: { ...KAL, ukuranAcuan: { lebar: L, tinggi: T } } });
    expect(validKonfigKamera(k)).toBe(true);
    expect(validasiKonfig(k)).toEqual({ ok: true });
    expect(JSON.parse(JSON.stringify(k))).toEqual(k);
  });

  test('kalibrasi tanpa ukuranAcuan (opsional) sah', () => {
    expect(validasiKonfig(konfigUji({ kalibrasi: KAL }))).toEqual({ ok: true });
  });

  test('kalibrasi tak sah ditolak dengan pesan Indonesia dan jalur', () => {
    const lurus = konfigUji({
      kalibrasi: {
        ...KAL,
        titik: [
          [0.1, 0.1],
          [0.3, 0.3],
          [0.5, 0.5],
          [0.7, 0.7],
        ],
      },
    });
    const h = validasiKonfig(lurus);
    expect(h.ok).toBe(false);
    if (!h.ok) {
      expect(h.galat[0]?.kode).toBe('kalibrasi-segaris');
      expect(h.galat[0]?.jalur).toBe('kalibrasi.titik');
      expect(h.galat[0]?.pesan).toContain('segaris');
    }
    const lebar = validasiKonfig(konfigUji({ kalibrasi: { ...KAL, lebarM: 0.1 } }));
    expect(lebar.ok).toBe(false);
    if (!lebar.ok) expect(lebar.galat[0]?.jalur).toBe('kalibrasi.lebarM');
    const luar = validasiKonfig(
      konfigUji({
        kalibrasi: {
          ...KAL,
          titik: [
            [0.3, 0.95],
            [0.7, 0.95],
            [1.5, 0.45],
            [0.42, 0.45],
          ],
        },
      }),
    );
    expect(luar.ok).toBe(false);
  });

  test('tidak diekspor ke format Python', () => {
    const tanpa = keKonfigPython(konfigUji());
    const dengan = keKonfigPython(konfigUji({ kalibrasi: KAL }));
    expect(dengan).toEqual(tanpa);
    expect(JSON.stringify(dengan)).not.toContain('kalibrasi');
  });
});

describe('kalibrasi: operasi dan reducer', () => {
  test('aturKalibrasi memasang, mengisi ukuranAcuan, menghapus; tanpa perubahan = objek sama', () => {
    const k = konfigUji();
    const dipasang = aturKalibrasi(k, KAL);
    expect(dipasang.kalibrasi?.lebarM).toBe(3.5);
    expect(dipasang.kalibrasi?.ukuranAcuan).toEqual({ lebar: L, tinggi: T });
    expect(k.kalibrasi).toBeUndefined(); // tidak mengubah masukan
    expect(aturKalibrasi(dipasang, dipasang.kalibrasi)).toBe(dipasang);
    expect(aturKalibrasi(k, null)).toBe(k);
    expect(aturKalibrasi(dipasang, null).kalibrasi).toBeUndefined();
  });

  test('reducer: pasang -> undo -> redo -> hapus; hanya di mode edit', () => {
    expect(
      reducerPenanda(keadaanAwal(konfigUji()), { tipe: 'aturKalibrasi', kalibrasi: KAL }).konfig
        .kalibrasi,
    ).toBeUndefined();
    const s1 = jalan(edit(), { tipe: 'aturKalibrasi', kalibrasi: KAL });
    expect(s1.konfig.kalibrasi?.panjangM).toBe(12);
    expect(s1.kotor).toBe(true);
    const s2 = jalan(s1, { tipe: 'undo' });
    expect(s2.konfig.kalibrasi).toBeUndefined();
    expect(s2.kotor).toBe(false);
    const s3 = jalan(s2, { tipe: 'redo' });
    expect(s3.konfig.kalibrasi?.lebarM).toBe(3.5);
    const s4 = jalan(s3, { tipe: 'aturKalibrasi', kalibrasi: null });
    expect(s4.konfig.kalibrasi).toBeUndefined();
    expect(jalan(s4, { tipe: 'undo' }).konfig.kalibrasi?.lebarM).toBe(3.5);
  });

  test('reducer: kalibrasi tak sah ditolak, keadaan lama bertahan, galat berpesan Indonesia', () => {
    const s = jalan(edit(), {
      tipe: 'aturKalibrasi',
      kalibrasi: { ...KAL, panjangM: 1000 },
    });
    expect(s.konfig.kalibrasi).toBeUndefined();
    expect(s.galat).toContain('meter');
  });

  test('reducer: pasang kalibrasi tidak membuat entri undo bila sama', () => {
    const s1 = jalan(edit(), { tipe: 'aturKalibrasi', kalibrasi: KAL });
    const jumlah = s1.riwayat.lalu.length;
    const s2 = jalan(s1, { tipe: 'aturKalibrasi', kalibrasi: s1.konfig.kalibrasi });
    expect(s2.riwayat.lalu.length).toBe(jumlah);
  });

  test('salinPenanda membuang kalibrasi dan skala, dengan peringatan', () => {
    const asal = konfigUji({ kalibrasi: KAL });
    const hasil = salinPenanda(asal);
    expect(hasil.konfig.kalibrasi).toBeUndefined();
    expect(asal.kalibrasi).toBeDefined(); // asal tak berubah
    expect(hasil.peringatan).toContain(PERINGATAN_SKALA_SALIN);
    expect(PERINGATAN_SKALA_SALIN).toContain('kalibrasi');
    expect(salinPenanda(konfigUji()).peringatan).toBe(PERINGATAN_SALIN);
  });
});

describe('kalibrasi: pesan penanda live', () => {
  test('berisi angka kalibrasi (termasuk ukuranAcuan untuk uji aspek, tanpa URL) bila sah; tanpa bidang bila tidak ada atau tak sah', () => {
    const p = ringkasPenandaLive(
      konfigUji({ kalibrasi: { ...KAL, ukuranAcuan: { lebar: L, tinggi: T } } }),
    );
    expect(p.kalibrasi).toEqual({
      titik: KAL.titik,
      lebarM: 3.5,
      panjangM: 12,
      ukuranAcuan: { lebar: L, tinggi: T },
    });
    expect(ringkasPenandaLive(konfigUji({ kalibrasi: KAL })).kalibrasi).toEqual({
      titik: KAL.titik,
      lebarM: 3.5,
      panjangM: 12,
    });
    expect(ringkasPenandaLive(konfigUji()).kalibrasi).toBeUndefined();
    expect('kalibrasi' in ringkasPenandaLive(konfigUji())).toBe(false);
    expect(
      ringkasPenandaLive(konfigUji({ kalibrasi: { ...KAL, lebarM: 0 } })).kalibrasi,
    ).toBeUndefined();
  });
});

describe('kalibrasi: aspek stream beda = basi (antreanMeter null)', () => {
  const hasil = {
    persen: 15,
    pita: 3,
    terisi: new Array<boolean>(20).fill(false),
    kotakDiZona: 3,
  };
  const SKALA_KAKI = [
    { pita: 0, meter: 0 },
    { pita: 1, meter: 30 },
  ];
  const kal = { ...KAL, ukuranAcuan: { lebar: L, tinggi: T } };
  const meter = (lebar: number, tinggi: number, konfig: KonfigKamera) =>
    buatLapis(konfig, lebar, tinggi, 10, true, {}).antreanMeter('Antrean timur', hasil);

  test('aspek sama (skala beda) = ada meter; selisih <= 2% = ada; > 2% = null', () => {
    const k = konfigUji({ kalibrasi: kal }, SKALA_KAKI);
    expect(meter(2 * L, 2 * T, k)).not.toBeNull();
    expect(meter(L, Math.round(T * 1.01), k)).not.toBeNull();
    expect(meter(L, 800, k)).toBeNull();
    // skala kaki tidak menyelamatkan kalibrasi basi: satu aturan untuk seluruh kamera
    expect(meter(L, 800, konfigUji({ kalibrasi: kal }, SKALA_KAKI))).toBeNull();
  });

  test('tanpa ukuranAcuan di kalibrasi: tidak ada uji aspek; tanpa kalibrasi: skala kaki', () => {
    expect(meter(L, 800, konfigUji({ kalibrasi: KAL }))).not.toBeNull();
    expect(meter(L, 800, konfigUji({}, SKALA_KAKI))).toBe(4.5);
  });
});

describe('kalibrasi: KakiLive.antreanMeter', () => {
  const kotakPadaJarak = (d: number): number[] => [480, 400 - d - 10, 520, 400 - d];
  function ukur(konfig: KonfigKamera, jarak: number[]) {
    const mesin = buatMesin(konfig, L, T, 10, null);
    const lapis = buatLapis(konfig, L, T, 10, true, {});
    const lacak = jarak.map((d, i) => ({ id: i + 1, kotak: kotakPadaJarak(d), kelas: 'car' }));
    const f = { data: new Uint8Array(L * T * 3), lebar: L, tinggi: T };
    const s = { dasarHitung: { masuk: {}, keluar: {} }, hitungMesin: { masuk: {}, keluar: {} } };
    return hitungDari(lacak, mesin, true, f, s, lapis, 0).kaki?.[0];
  }
  const geom = {
    zona: konfigUji().kaki[0]?.zonaAntrean.titik as [number, number][],
    garis: { a: [0.4, 0.8], b: [0.6, 0.8], dari: [0.5, 0.7] } as {
      a: [number, number];
      b: [number, number];
      dari: [number, number];
    },
  };

  test('dengan kalibrasi: antreanMeter = jarak tanah ujung pita (homografi), bukan skala kaki', () => {
    const SKALA_KAKI = [
      { pita: 0, meter: 0 },
      { pita: 1, meter: 30 },
    ];
    // pita 0,1,2 terisi = 3 pita dari 20
    const k = ukur(konfigUji({ kalibrasi: KAL }, SKALA_KAKI), [5, 20, 35]);
    const harapan = ujungAntreanMeterKal(KAL, geom, { lebar: L, tinggi: T }, 3, 20) as number;
    expect(harapan).toBeGreaterThan(0);
    expect(k?.antreanMeter).toBe(Math.round(harapan * 10) / 10);
    expect(k?.antreanMeter).not.toBe(4.5); // nilai skala kaki (30 m x 15%)
    expect(k?.antreanKotakPersen).toBe(15); // persen pita tidak berubah
  });

  test('kalibrasi berlaku untuk kaki tanpa skala; tanpa antrean = 0 m', () => {
    const k = ukur(konfigUji({ kalibrasi: KAL }), [5, 20, 35]);
    expect(k?.antreanMeter).not.toBeNull();
    expect(ukur(konfigUji({ kalibrasi: KAL }), [])?.antreanMeter).toBe(0);
  });

  test('tanpa kalibrasi (atau tak sah) perilaku T2/T2b persis: skala kaki dipakai', () => {
    const SKALA_KAKI = [
      { pita: 0, meter: 0 },
      { pita: 1, meter: 30 },
    ];
    expect(ukur(konfigUji({}, SKALA_KAKI), [5, 20, 35])?.antreanMeter).toBe(4.5);
    expect(ukur(konfigUji({}), [5, 20, 35])?.antreanMeter).toBeNull();
    // kalibrasi tak sah diabaikan (jatuh ke skala kaki)
    expect(
      ukur(konfigUji({ kalibrasi: { ...KAL, lebarM: 0 } }, SKALA_KAKI), [5, 20, 35])?.antreanMeter,
    ).toBe(4.5);
  });

  test('pita lebih jauh = meter lebih besar dan perspektif (pita jauh lebih panjang di meter)', () => {
    const a = ukur(konfigUji({ kalibrasi: KAL }), [5])?.antreanMeter as number;
    const b = ukur(
      konfigUji({ kalibrasi: KAL }),
      Array.from({ length: 10 }, (_, i) => i * 15 + 5),
    )?.antreanMeter as number;
    expect(b).toBeGreaterThan(a);
  });
});
