/**
 * "Buat penanda dari kalibrasi": geometri zona datar di bidang jalan (murni) dan penerapannya lewat reducer
 * (kaki ada diganti, kaki baru, undo/redo, penolakan).
 */
import { describe, expect, test } from 'bun:test';
import { cobaAksi, keadaanAwal, reducerPenanda } from '../app/lib/penanda/reducer';
import {
  bacaGeser,
  type HasilZona,
  PANJANG_ZONA_BAWAAN_M,
  PANJANG_ZONA_MAKS_M,
  paramZonaBawaan,
  zonaDariKalibrasi,
} from '../app/lib/penanda/zona-dari-kalibrasi';
import { gabungTileTingkat } from '../app/lib/simpang/tingkat-ui';
import { homografiKalibrasi, pikselKeMeter } from '../server/lalin/kalibrasi';
import { arahGaris, type KonfigKamera, PARAMETER_BAWAAN } from '../server/lalin/konfig';

const UKURAN = { lebar: 1280, tinggi: 574 };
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

function konfigUji(kal: KonfigKamera['kalibrasi'] | undefined = KAL): KonfigKamera {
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
          nama: 'Antrean',
          titik: [
            [0.42, 0.15],
            [0.58, 0.15],
            [0.7, 0.9],
            [0.3, 0.9],
          ],
        },
        garisBerhenti: { id: 'g1', nama: 'G', a: [0.3, 0.92], b: [0.7, 0.92], dari: [0.5, 0.6] },
      },
    ],
    garisLain: [],
    zonaLain: [],
    privasi: { lingkaranWajah: [] },
    parameter: PARAMETER_BAWAAN,
    ...(kal ? { kalibrasi: kal } : {}),
  };
}

const meter = (p: readonly [number, number]) => {
  const h = homografiKalibrasi(KAL, UKURAN);
  if (!h) throw new Error('kalibrasi uji harus sah');
  const m = pikselKeMeter(h, [p[0] * UKURAN.lebar, p[1] * UKURAN.tinggi]);
  if (!m) throw new Error('titik tanpa meter');
  return m;
};

function hasilUji(param = { lebarM: 3.5, panjangM: 12, geserM: 0 }): HasilZona {
  const h = zonaDariKalibrasi(KAL, UKURAN, param);
  if (!('hasil' in h)) throw new Error(`harus berhasil: ${'galat' in h ? h.galat : ''}`);
  return h.hasil;
}

describe('zonaDariKalibrasi: geometri', () => {
  test('bawaan: lebar kalibrasi, panjang 40 (usulan), geser 0', () => {
    expect(paramZonaBawaan(KAL)).toEqual({ lebarM: 3.5, panjangM: 40, geserM: 0 });
    expect(PANJANG_ZONA_BAWAAN_M).toBe(40);
    expect(PANJANG_ZONA_MAKS_M).toBe(150);
  });

  test('zona datar di aspal: sudut tepat pada meter yang diminta, sisi sejajar garis berhenti', () => {
    const { zona } = hasilUji({ lebarM: 2, panjangM: 10, geserM: 1 });
    const [dk, dr, jr, jk] = zona.map(meter) as [
      [number, number],
      [number, number],
      [number, number],
      [number, number],
    ];
    // Pusat lebar kalibrasi 1,75 m: x 0,75..2,75; y dari geser 1 sampai 11.
    expect(dk[0]).toBeCloseTo(0.75, 3);
    expect(dk[1]).toBeCloseTo(1, 3);
    expect(dr[0]).toBeCloseTo(2.75, 3);
    expect(dr[1]).toBeCloseTo(1, 3);
    expect(jr[0]).toBeCloseTo(2.75, 3);
    expect(jr[1]).toBeCloseTo(11, 3);
    expect(jk[0]).toBeCloseTo(0.75, 3);
    expect(jk[1]).toBeCloseTo(11, 3);
    // Lebar 2 m dan panjang 10 m di bidang jalan; sisi dekat dan jauh sejajar (y sama).
    expect(Math.hypot(dr[0] - dk[0], dr[1] - dk[1])).toBeCloseTo(2, 3);
    expect(Math.hypot(jk[0] - dk[0], jk[1] - dk[1])).toBeCloseTo(10, 3);
  });

  test('garis berhenti di sisi dekat, garis masuk di ujung jauh, keduanya mengikuti tepi zona', () => {
    const h = hasilUji();
    expect(h.garisBerhenti.a).toEqual(h.zona[0] as [number, number]);
    expect(h.garisBerhenti.b).toEqual(h.zona[1] as [number, number]);
    expect(h.garisMasuk.a).toEqual(h.zona[3] as [number, number]);
    expect(h.garisMasuk.b).toEqual(h.zona[2] as [number, number]);
  });

  test('arah mengikuti aturan mesin: berhenti dari sisi zona, masuk dari sisi luar', () => {
    const h = hasilUji();
    expect(arahGaris(h.garisBerhenti, h.zona, 'berhenti', UKURAN)).toBe('benar');
    expect(arahGaris(h.garisMasuk, h.zona, 'masuk', UKURAN)).toBe('benar');
    // Titik dari di bidang jalan: berhenti di dalam rentang zona (y 0..12), masuk di luar (y > 12).
    expect(meter(h.garisBerhenti.dari)[1]).toBeGreaterThan(0);
    expect(meter(h.garisBerhenti.dari)[1]).toBeLessThan(12);
    expect(meter(h.garisMasuk.dari)[1]).toBeGreaterThan(12);
  });

  test('semua titik hasil berada di dalam gambar (norm 0..1)', () => {
    const h = hasilUji();
    for (const p of [...h.zona, h.garisBerhenti.dari, h.garisMasuk.dari])
      for (const v of p) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
  });
});

describe('zonaDariKalibrasi: penolakan', () => {
  const ok = { lebarM: 3.5, panjangM: 12, geserM: 0 };
  const galat = (kal: Parameters<typeof zonaDariKalibrasi>[0], param = ok) => {
    const h = zonaDariKalibrasi(kal, UKURAN, param);
    return 'galat' in h ? h.galat : null;
  };

  test('kalibrasi kosong atau tak sah', () => {
    expect(galat(null)).toContain('Kalibrasi belum sah');
    expect(
      galat({
        ...KAL,
        titik: [
          [0, 0],
          [1, 1],
          [0, 1],
          [1, 0],
        ],
      }),
    ).toContain('Kalibrasi belum sah');
  });

  test('panjang di atas batas andal 150 m ditolak dengan pesan Indonesia', () => {
    expect(galat(KAL, { ...ok, panjangM: 151 })).toContain('melebihi batas andal 150 m');
  });

  test('parameter tak wajar ditolak', () => {
    expect(galat(KAL, { ...ok, lebarM: 0 })).toContain('Lebar zona');
    expect(galat(KAL, { ...ok, panjangM: Number.NaN })).toContain('Panjang zona');
    expect(galat(KAL, { ...ok, geserM: -1 })).toContain('Geser');
  });

  test('zona yang sampai cakrawala atau batas andal ditolak', () => {
    // Ujung jauh 250 m dari sisi dekat: di luar batas andal 150 m dari persegi acuan.
    const g = galat(KAL, { lebarM: 3.5, panjangM: 150, geserM: 100 });
    expect(g).not.toBeNull();
    expect(g).toMatch(/cakrawala|batas andal|keluar dari gambar/);
  });

  test('bacaGeser: nol sah, koma desimal sah, selain angka tidak', () => {
    expect(bacaGeser('0')).toBe(0);
    expect(bacaGeser(' 2,5 ')).toBe(2.5);
    expect(bacaGeser('')).toBeNull();
    expect(bacaGeser('-1')).toBeNull();
    expect(bacaGeser('1e2')).toBeNull();
  });
});

const edit = () => reducerPenanda(keadaanAwal(konfigUji()), { tipe: 'masukModeEdit' });

describe('zonaDariKalibrasi: titik di luar gambar', () => {
  test('ditolak (tidak dijepit diam-diam) agar zona tetap datar', () => {
    const h = zonaDariKalibrasi(KAL, UKURAN, { lebarM: 40, panjangM: 12, geserM: 0 });
    expect('galat' in h).toBe(true);
    if ('galat' in h) expect(h.galat).toMatch(/keluar dari gambar|cakrawala|batas andal/);
  });
});

describe('cobaAksi (dasar notifikasi sukses)', () => {
  test('berhasil: berubah true, tanpa galat; konfigurasi asli tak tersentuh', () => {
    const k = konfigUji();
    const c = cobaAksi(k, { tipe: 'zonaDariKalibrasi', kakiId: 'k1', hasil: hasilUji() });
    expect(c).toEqual({ galat: null, berubah: true });
    expect(k.kaki[0]?.garisMasuk).toBeUndefined();
  });

  test('kaki tidak ada: galat, tidak berubah', () => {
    const c = cobaAksi(konfigUji(), {
      tipe: 'zonaDariKalibrasi',
      kakiId: 'hilang',
      hasil: hasilUji(),
    });
    expect(c).toEqual({ galat: 'Kaki tidak ditemukan.', berubah: false });
  });

  test('ditolak validasi (zona menyilang): galat berpesan, tidak berubah', () => {
    const h = hasilUji();
    const rusak: HasilZona = {
      ...h,
      zona: [h.zona[0], h.zona[2], h.zona[1], h.zona[3]] as HasilZona['zona'],
    };
    const c = cobaAksi(konfigUji(), { tipe: 'zonaDariKalibrasi', kakiId: 'k1', hasil: rusak });
    expect(c.berubah).toBe(false);
    expect(c.galat).toContain('zona');
  });

  test('hasil identik diterapkan lagi: tidak berubah (tanpa sukses palsu)', () => {
    const hasil = hasilUji();
    const s = reducerPenanda(edit(), { tipe: 'zonaDariKalibrasi', kakiId: 'k1', hasil });
    const c = cobaAksi(s.konfig, { tipe: 'zonaDariKalibrasi', kakiId: 'k1', hasil });
    expect(c).toEqual({ galat: null, berubah: false });
  });
});

describe('gabungTileTingkat', () => {
  const jpeg = { frame: { hitungan: {}, lebar: 480, tinggi: 216 }, terakhirMs: 5 };
  const mse = { frame: { hitungan: { kaki: [] } }, terakhirMs: 9 };

  test('kamera MSE ditimpa hitungan MSE; kamera jatuh ke JPEG tetap frame JPEG (lebar/tinggi utuh)', () => {
    const g = gabungTileTingkat({ a: jpeg, b: jpeg }, { a: mse, b: mse }, new Set(['a']));
    expect(g.a).toBe(mse);
    expect(g.b).toBe(jpeg);
    expect(g.b?.frame?.lebar).toBe(480);
  });

  test('kamera MSE tanpa tile JPEG tetap muncul; tile JPEG tanpa MSE tak berubah', () => {
    const g = gabungTileTingkat({ x: jpeg }, { m: mse }, new Set(['m']));
    expect(g.m).toBe(mse);
    expect(g.x).toBe(jpeg);
  });
});

describe('reducer: zonaDariKalibrasi', () => {
  test('kaki ada: titik zona dan kedua garis diganti, id dan nama dipertahankan, garis masuk dibuat', () => {
    const hasil = hasilUji();
    const s = reducerPenanda(edit(), { tipe: 'zonaDariKalibrasi', kakiId: 'k1', hasil });
    expect(s.galat).toBeNull();
    expect(s.kotor).toBe(true);
    const k = s.konfig.kaki[0];
    expect(s.konfig.kaki).toHaveLength(1);
    expect(k?.id).toBe('k1');
    expect(k?.zonaAntrean.id).toBe('z1');
    expect(k?.zonaAntrean.titik).toEqual(hasil.zona);
    expect(k?.garisBerhenti.id).toBe('g1');
    expect(k?.garisBerhenti.a).toEqual(hasil.garisBerhenti.a);
    expect(k?.garisBerhenti.dari).toEqual(hasil.garisBerhenti.dari);
    expect(k?.garisMasuk?.a).toEqual(hasil.garisMasuk.a);
    expect(k?.garisMasuk?.dari).toEqual(hasil.garisMasuk.dari);
  });

  test('ikut undo dan redo (satu entri)', () => {
    const awal = edit();
    const s = reducerPenanda(awal, {
      tipe: 'zonaDariKalibrasi',
      kakiId: 'k1',
      hasil: hasilUji(),
    });
    expect(s.riwayat.lalu).toHaveLength(1);
    const batal = reducerPenanda(s, { tipe: 'undo' });
    expect(batal.konfig).toBe(awal.konfig);
    expect(reducerPenanda(batal, { tipe: 'redo' }).konfig).toBe(s.konfig);
  });

  test('kakiId null: kaki baru lengkap (zona, berhenti, masuk); kaki lama tidak berubah', () => {
    const hasil = hasilUji();
    const awal = edit();
    const s = reducerPenanda(awal, { tipe: 'zonaDariKalibrasi', kakiId: null, hasil });
    expect(s.galat).toBeNull();
    expect(s.konfig.kaki).toHaveLength(2);
    expect(s.konfig.kaki[0]).toBe(awal.konfig.kaki[0] as never);
    const baru = s.konfig.kaki[1];
    expect(baru?.zonaAntrean.titik).toEqual(hasil.zona);
    expect(baru?.garisBerhenti.b).toEqual(hasil.garisBerhenti.b);
    expect(baru?.garisMasuk?.b).toEqual(hasil.garisMasuk.b);
  });

  test('kaki tidak ada: galat berpesan Indonesia, konfigurasi tak berubah', () => {
    const awal = edit();
    const s = reducerPenanda(awal, {
      tipe: 'zonaDariKalibrasi',
      kakiId: 'tidak-ada',
      hasil: hasilUji(),
    });
    expect(s.galat).toBe('Kaki tidak ditemukan.');
    expect(s.konfig).toBe(awal.konfig);
  });

  test('mode lihat: tidak berubah', () => {
    const lihat = keadaanAwal(konfigUji());
    const s = reducerPenanda(lihat, {
      tipe: 'zonaDariKalibrasi',
      kakiId: 'k1',
      hasil: hasilUji(),
    });
    expect(s).toBe(lihat);
  });
});
