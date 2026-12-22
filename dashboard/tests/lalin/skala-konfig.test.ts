/**
 * Skala meter pada konfigurasi (T2): skema + validasi (lama dan baru), reducer penanda, ekspor Python tak berubah,
 * dan `KakiLive.antreanMeter` dari kotak sintetis lewat `hitungDari`.
 */
import { describe, expect, test } from 'bun:test';
import {
  type AksiPenanda,
  keadaanAwal,
  reducerPenanda,
  type StatePenanda,
} from '../../app/lib/penanda/reducer';
import { buatLapis, buatMesin, hitungDari } from '../../server/deteksi/pengelola';
import {
  galatKonfigKamera,
  type KonfigKamera,
  keKonfigPython,
  PARAMETER_BAWAAN,
  validKonfigKamera,
} from '../../server/lalin/konfig';
import {
  PERINGATAN_SALIN,
  PERINGATAN_SKALA_SALIN,
  salinPenanda,
  skalaMungkinBasi,
} from '../../server/lalin/penanda/operasi';
import { validasiKonfig } from '../../server/lalin/penanda/validasi';
import { type GalatPenanda, periksaKonfig } from '../../server/penanda/layanan';

const L = 1000;
const T = 500;

function konfigUji(skala?: KonfigKamera['kaki'][number]['skalaMeter']): KonfigKamera {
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
        // Garis berhenti di tepi bawah zona; kendaraan datang dari atas (y kecil).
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
  };
}

const SKALA = [
  { pita: 0, meter: 0 },
  { pita: 1, meter: 30 },
];

describe('skala meter: konfigurasi', () => {
  test('konfigurasi lama tanpa skalaMeter tetap sah (skema dan validasi)', () => {
    const k = konfigUji();
    expect(galatKonfigKamera(k)).toBeNull();
    expect(validasiKonfig(k)).toEqual({ ok: true });
    expect(JSON.parse(JSON.stringify(k))).toEqual(k);
  });

  test('skala sah lolos, lewat JSON tetap sama', () => {
    const k = konfigUji(SKALA);
    expect(validKonfigKamera(k)).toBe(true);
    expect(validasiKonfig(k)).toEqual({ ok: true });
    expect(validKonfigKamera(JSON.parse(JSON.stringify(k)))).toBe(true);
  });

  test('skala tak sah ditolak validasi dengan jalur kaki', () => {
    const k = konfigUji([
      { pita: 0, meter: 0 },
      { pita: 0.5, meter: 20 },
      { pita: 1, meter: 10 },
    ]);
    const h = validasiKonfig(k);
    expect(h.ok).toBe(false);
    if (!h.ok) {
      expect(h.galat[0]?.kode).toBe('skala-meter-tidak-naik');
      expect(h.galat[0]?.jalur).toBe('kaki[0].skalaMeter[2].meter');
    }
  });

  test('satu titik, tujuh titik, pita di luar 0..1: server menolak dengan pesan Indonesia', () => {
    const tujuh = Array.from({ length: 7 }, (_, i) => ({ pita: i / 6, meter: i + 1 }));
    const kasus = [
      [[{ pita: 0, meter: 0 }], 'minimal dua titik'],
      [tujuh, 'maksimal 6 titik'],
      [
        [
          { pita: 0, meter: 0 },
          { pita: 2, meter: 5 },
        ],
        'antara 0% dan 100%',
      ],
    ] as const;
    for (const [skala, teks] of kasus) {
      const k = konfigUji(skala as never);
      let galat: GalatPenanda | null = null;
      try {
        periksaKonfig('cam-1', k);
      } catch (e) {
        galat = e as GalatPenanda;
      }
      expect(galat?.code).toBe('KONFIG_TIDAK_VALID');
      const pesan = (galat?.galat ?? []).map((g) => g.pesan).join(' ');
      expect(pesan).toContain(teks);
    }
  });

  test('ekspor ke format Python tidak membawa skala', () => {
    expect(keKonfigPython(konfigUji(SKALA))).toEqual(keKonfigPython(konfigUji()));
  });
});

describe('skala meter: reducer penanda', () => {
  const jalan = (s: StatePenanda, ...a: AksiPenanda[]) => a.reduce(reducerPenanda, s);
  const edit = () => jalan(keadaanAwal(konfigUji(), 1), { tipe: 'masukModeEdit' });

  test('pasang, undo/redo, hapus skala', () => {
    let s = jalan(edit(), { tipe: 'aturSkala', kakiId: 'k1', skala: SKALA });
    expect(s.konfig.kaki[0]?.skalaMeter).toEqual(SKALA);
    expect(s.kotor).toBe(true);
    s = jalan(s, { tipe: 'undo' });
    expect(s.konfig.kaki[0]?.skalaMeter).toBeUndefined();
    s = jalan(s, { tipe: 'redo' });
    expect(s.konfig.kaki[0]?.skalaMeter).toEqual(SKALA);
    s = jalan(s, { tipe: 'aturSkala', kakiId: 'k1', skala: null });
    expect('skalaMeter' in (s.konfig.kaki[0] as object)).toBe(false);
  });

  test('skala tak sah ditolak: keadaan lama + pesan', () => {
    const s = edit();
    const n = jalan(s, {
      tipe: 'aturSkala',
      kakiId: 'k1',
      skala: [
        { pita: 0, meter: 0 },
        { pita: 1, meter: 900 },
      ],
    });
    expect(n.konfig).toBe(s.konfig);
    expect(n.galat).toContain('meter');
  });

  test('aturSkala tanpa perubahan: objek sama, tidak kotor, tanpa entri undo', () => {
    const s0 = edit();
    // null pada kaki tanpa skala
    const a = jalan(s0, { tipe: 'aturSkala', kakiId: 'k1', skala: null });
    expect(a).toBe(s0);
    // nilai sama diulang
    const b = jalan(s0, { tipe: 'aturSkala', kakiId: 'k1', skala: SKALA });
    const c = jalan(b, { tipe: 'aturSkala', kakiId: 'k1', skala: SKALA.map((t) => ({ ...t })) });
    expect(c).toBe(b);
    expect(c.riwayat.lalu.length).toBe(1);
  });

  test('zona diubah setelah skala: ditandai mungkin basi; "diperiksa" menyegarkan', () => {
    let s = jalan(edit(), { tipe: 'aturSkala', kakiId: 'k1', skala: SKALA });
    const k1 = () => s.konfig.kaki[0] as KonfigKamera['kaki'][number];
    expect(skalaMungkinBasi(k1())).toBe(false);
    s = jalan(s, {
      tipe: 'geserTitik',
      rujukan: { jenis: 'zonaAntrean', kakiId: 'k1' },
      indeks: 0,
      ke: [0.38, 0.18],
    });
    expect(k1().skalaMeter).toEqual(SKALA); // skala tidak hilang
    expect(skalaMungkinBasi(k1())).toBe(true);
    s = jalan(s, { tipe: 'aturSkala', kakiId: 'k1', skala: SKALA });
    expect(skalaMungkinBasi(k1())).toBe(false);
    // garis berhenti digeser juga menandai basi
    s = jalan(s, {
      tipe: 'geserPenanda',
      rujukan: { jenis: 'garisBerhenti', kakiId: 'k1' },
      dx: 0,
      dy: 0.01,
    });
    expect(skalaMungkinBasi(k1())).toBe(true);
  });

  test('skala lama tanpa geometriSkala tidak diberi tanda basi', () => {
    expect(skalaMungkinBasi(konfigUji(SKALA).kaki[0] as never)).toBe(false);
  });

  test('kaki dihapus lalu undo mengembalikan skala', () => {
    let s = jalan(edit(), { tipe: 'aturSkala', kakiId: 'k1', skala: SKALA });
    s = jalan(s, { tipe: 'tambahKaki' });
    s = jalan(s, { tipe: 'hapusKaki', kakiId: 'k1' });
    expect(s.konfig.kaki.some((k) => k.id === 'k1')).toBe(false);
    s = jalan(s, { tipe: 'undo' });
    expect(s.konfig.kaki.find((k) => k.id === 'k1')?.skalaMeter).toEqual(SKALA);
  });

  test('salinPenanda membuang skala dan geometriSkala, peringatan menyebutnya', () => {
    const s = jalan(edit(), { tipe: 'aturSkala', kakiId: 'k1', skala: SKALA });
    const asal = s.konfig;
    const hasil = salinPenanda(asal);
    expect(hasil.konfig.kaki[0]?.skalaMeter).toBeUndefined();
    expect(hasil.konfig.kaki[0]?.geometriSkala).toBeUndefined();
    expect(hasil.peringatan).toContain(PERINGATAN_SKALA_SALIN);
    expect(asal.kaki[0]?.skalaMeter).toEqual(SKALA); // asal tak berubah
    expect(salinPenanda(konfigUji()).peringatan).toBe(PERINGATAN_SALIN);
  });

  test('kaki tak dikenal: pesan galat operasi', () => {
    const n = jalan(edit(), { tipe: 'aturSkala', kakiId: 'x', skala: SKALA });
    expect(n.galat).toContain('Kaki tidak ditemukan');
  });
});

describe('KakiLive.tingkatMacet lewat hitungDari (T3)', () => {
  const kotak = (d: number): number[] => [480, 400 - d - 10, 520, 400 - d];
  /** 130 frame, 1 dtk sekali, jarak kendaraan tetap; mengembalikan kaki pada frame terakhir. */
  function jalan(konfig: KonfigKamera, jarak: number[]) {
    const mesin = buatMesin(konfig, L, T, 10, null);
    const lapis = buatLapis(konfig, L, T, 10, true, {});
    const f = { data: new Uint8Array(L * T * 3), lebar: L, tinggi: T };
    const s = { dasarHitung: { masuk: {}, keluar: {} }, hitungMesin: { masuk: {}, keluar: {} } };
    const lacak = jarak.map((d, i) => ({ id: i + 1, kotak: kotak(d), kelas: 'car' }));
    let kaki: ReturnType<typeof hitungDari>['kaki'];
    for (let i = 0; i < 130; i++)
      kaki = hitungDari(lacak, mesin, true, f, s, lapis, 1000 + i * 1000).kaki;
    return kaki?.[0];
  }

  test('skala ada tanpa antrean = lancar; skala kosong = tidak-dinilai skala-kosong', () => {
    const ada = jalan(konfigUji(SKALA), [])?.tingkatMacet;
    expect(ada?.status).toBe('dinilai');
    expect(ada?.tingkat).toBe('lancar');
    const kosong = jalan(konfigUji(), [5, 20, 35])?.tingkatMacet;
    expect(kosong?.status).toBe('tidak-dinilai');
    expect(kosong?.alasan).toBe('skala-kosong');
  });

  test('ambang kaki dan pita terisi dipakai: 4,5 m dengan ambang [1, 2, 3] = macet-parah', () => {
    const konfig = konfigUji(SKALA);
    (konfig.kaki[0] as { ambangTingkatMeter?: number[] }).ambangTingkatMeter = [1, 2, 3];
    const h = jalan(konfig, [5, 20, 35])?.tingkatMacet;
    expect(h?.tingkat).toBe('macet-parah');
    expect(h?.meterEma).toBe(4.5);
  });

  test('frame tanpa waktu (waktuMs 0): tidak ada tingkatMacet', () => {
    const konfig = konfigUji(SKALA);
    const mesin = buatMesin(konfig, L, T, 10, null);
    const lapis = buatLapis(konfig, L, T, 10, true, {});
    const f = { data: new Uint8Array(L * T * 3), lebar: L, tinggi: T };
    const s = { dasarHitung: { masuk: {}, keluar: {} }, hitungMesin: { masuk: {}, keluar: {} } };
    expect(hitungDari([], mesin, true, f, s, lapis, 0).kaki?.[0]?.tingkatMacet).toBeUndefined();
  });
});

describe('skala meter: KakiLive.antreanMeter', () => {
  // Zona y 100..400 px, garis berhenti y=400: jarak ke garis = 400 - y; 20 pita x 15 px. Titik acuan = bawah-tengah.
  const kotakPadaJarak = (d: number): number[] => [480, 400 - d - 10, 520, 400 - d];

  function ukur(konfig: KonfigKamera, jarak: number[]) {
    const mesin = buatMesin(konfig, L, T, 10, null);
    const lapis = buatLapis(konfig, L, T, 10, true, {});
    const lacak = jarak.map((d, i) => ({ id: i + 1, kotak: kotakPadaJarak(d), kelas: 'car' }));
    const f = { data: new Uint8Array(L * T * 3), lebar: L, tinggi: T };
    const s = { dasarHitung: { masuk: {}, keluar: {} }, hitungMesin: { masuk: {}, keluar: {} } };
    return hitungDari(lacak, mesin, true, f, s, lapis, 0).kaki?.[0];
  }

  test('pita terisi berturut-turut (celah 1) diubah ke meter lewat skala', () => {
    // pita 0, 1, 2 terisi (jarak 5, 20, 35 px) -> 3 pita = 15% zona -> 30 m x 0,15 = 4,5 m
    const k = ukur(konfigUji(SKALA), [5, 20, 35]);
    expect(k?.antreanKotakPersen).toBe(15);
    expect(k?.antreanMeter).toBe(4.5);
  });

  test('celah dua pita memutus antrean: kendaraan terpisah jauh tidak ikut', () => {
    const k = ukur(konfigUji(SKALA), [5, 20, 200]);
    expect(k?.antreanKotakPersen).toBe(10);
    expect(k?.antreanMeter).toBe(3);
  });

  test('titik tengah memakai segmen yang tepat', () => {
    const tengah = [
      { pita: 0, meter: 0 },
      { pita: 0.5, meter: 5 },
      { pita: 1, meter: 30 },
    ];
    // pita 0..9 terisi (10 pita = 50% zona) -> 5 m
    const jarak = Array.from({ length: 10 }, (_, i) => i * 15 + 5);
    expect(ukur(konfigUji(tengah), jarak)?.antreanMeter).toBe(5);
  });

  test('null tanpa skala (antreanKotakPersen tak berubah) dan tanpa antrean', () => {
    const tanpa = ukur(konfigUji(), [5, 20, 35]);
    expect(tanpa?.antreanMeter).toBeNull();
    expect(tanpa?.antreanKotakPersen).toBe(15);
    // skala ada tetapi tidak ada antrean = 0 m (beda dari null = skala kosong)
    const kosong = ukur(konfigUji(SKALA), []);
    expect(kosong?.antreanKotakPersen).toBe(0);
    expect(kosong?.antreanMeter).toBe(0);
    expect(ukur(konfigUji(), [])?.antreanMeter).toBeNull();
  });
});
