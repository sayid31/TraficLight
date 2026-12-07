import { describe, expect, test } from 'bun:test';
import {
  antreTurunan,
  hitung,
  menitDari,
  turunkanSampel,
  waktuAntre,
} from '../../app/lib/hitung/agregasi';
import {
  BATAS_UNDO,
  keadaanAwal,
  perJenisKosong,
  reducerHitung,
} from '../../app/lib/hitung/kejadian';
import type { SampelAntre } from '../../app/lib/hitung/tipe';

const tambah = (s: ReturnType<typeof keadaanAwal>, t: number, jenis = 'motor' as const) =>
  reducerHitung(s, { tipe: 'tambah', t, jenis, jenisTipe: 'masuk', kecepatan: 1 });

describe('reducer hitung', () => {
  test('tambah mengurutkan menurut waktu dan memberi nomor unik', () => {
    let s = keadaanAwal();
    s = tambah(s, 10);
    s = tambah(s, 5);
    expect(s.kejadian.map((k) => k.t)).toEqual([5, 10]);
    expect(new Set(s.kejadian.map((k) => k.n)).size).toBe(2);
    expect(s.kotor).toBe(true);
  });
  test('undo/redo dan redo dibuang oleh aksi baru', () => {
    let s = tambah(tambah(keadaanAwal(), 1), 2);
    s = reducerHitung(s, { tipe: 'undo' });
    expect(s.kejadian).toHaveLength(1);
    s = reducerHitung(s, { tipe: 'redo' });
    expect(s.kejadian).toHaveLength(2);
    s = reducerHitung(s, { tipe: 'undo' });
    s = tambah(s, 3);
    expect(s.redo).toHaveLength(0);
  });
  test('nomor tidak dipakai ulang setelah undo', () => {
    let s = tambah(keadaanAwal(), 1);
    const n1 = s.kejadian[0]?.n;
    s = reducerHitung(s, { tipe: 'undo' });
    s = tambah(s, 2);
    expect(s.kejadian[0]?.n).not.toBe(n1);
  });
  test('hapus kejadian bisa diurungkan; nomor tak ada = tanpa efek', () => {
    let s = tambah(keadaanAwal(), 1);
    const n = s.kejadian[0]?.n as number;
    expect(reducerHitung(s, { tipe: 'hapus', n: 999 })).toBe(s);
    s = reducerHitung(s, { tipe: 'hapus', n });
    expect(s.kejadian).toHaveLength(0);
    s = reducerHitung(s, { tipe: 'undo' });
    expect(s.kejadian).toHaveLength(1);
  });
  test('sampel antre per menit diganti, ikut undo', () => {
    const sm = (menit: number, motor: number): SampelAntre => ({
      menit,
      t: menit * 60 + 30,
      perJenis: { ...perJenisKosong(), motor },
    });
    let s = reducerHitung(keadaanAwal(), { tipe: 'antre', sampel: sm(0, 3) });
    s = reducerHitung(s, { tipe: 'antre', sampel: sm(0, 5) });
    expect(s.sampelAntre).toHaveLength(1);
    expect(s.sampelAntre[0]?.perJenis.motor).toBe(5);
    s = reducerHitung(s, { tipe: 'undo' });
    expect(s.sampelAntre[0]?.perJenis.motor).toBe(3);
  });
  test('batas undo', () => {
    let s = keadaanAwal();
    for (let i = 0; i < BATAS_UNDO + 20; i++) s = tambah(s, i);
    expect(s.undo.length).toBe(BATAS_UNDO);
  });
  test('muat melanjutkan nomor dan bersih; tersimpan hanya bila revisi sama', () => {
    let s = reducerHitung(keadaanAwal(), {
      tipe: 'muat',
      kejadian: [{ n: 7, t: 3, jenis: 'mobil', tipe: 'keluar', kecepatan: 1 }],
      sampelAntre: [],
    });
    expect(s.kotor).toBe(false);
    expect(s.idBerikut).toBe(8);
    s = tambah(s, 4);
    const rev = s.revisi;
    s = tambah(s, 5);
    expect(reducerHitung(s, { tipe: 'tersimpan', revisi: rev }).kotor).toBe(true);
    expect(reducerHitung(s, { tipe: 'tersimpan', revisi: s.revisi }).kotor).toBe(false);
  });
});

describe('agregasi', () => {
  test('hitung per menit dan total', () => {
    let s = keadaanAwal();
    s = tambah(s, 59.9);
    s = tambah(s, 60);
    s = reducerHitung(s, {
      tipe: 'tambah',
      t: 61,
      jenis: 'bus',
      jenisTipe: 'keluar',
      kecepatan: 1,
    });
    expect(menitDari(59.9)).toBe(0);
    expect(hitung(s.kejadian, 0).masuk.motor).toBe(1);
    expect(hitung(s.kejadian, 1).masuk.motor).toBe(1);
    expect(hitung(s.kejadian, 1).keluar.bus).toBe(1);
    expect(hitung(s.kejadian).masuk.motor).toBe(2);
  });
  test('waktuAntre = menit*60+30', () => {
    expect(waktuAntre(2)).toBe(150);
  });
});

describe('reset hitungan', () => {
  const sampel: SampelAntre = { menit: 0, t: 30, perJenis: perJenisKosong() };
  const terisi = () => {
    let s = tambah(tambah(keadaanAwal(), 1), 2);
    s = reducerHitung(s, { tipe: 'antre', sampel });
    return s;
  };
  test('mengosongkan kejadian dan sampel antre, revisi naik, kotor', () => {
    const s0 = terisi();
    const s = reducerHitung(s0, { tipe: 'reset' });
    expect(s.kejadian).toEqual([]);
    expect(s.sampelAntre).toEqual([]);
    expect(s.revisi).toBe(s0.revisi + 1);
    expect(s.kotor).toBe(true);
  });
  test('satu langkah undo mengembalikan semuanya; redo mengosongkan lagi', () => {
    const s0 = terisi();
    let s = reducerHitung(s0, { tipe: 'reset' });
    s = reducerHitung(s, { tipe: 'undo' });
    expect(s.kejadian).toEqual(s0.kejadian);
    expect(s.sampelAntre).toEqual(s0.sampelAntre);
    s = reducerHitung(s, { tipe: 'redo' });
    expect(s.kejadian).toEqual([]);
  });
  test('sesi kosong: tidak berubah (tanpa revisi, tanpa entri undo)', () => {
    const s0 = keadaanAwal();
    expect(reducerHitung(s0, { tipe: 'reset' })).toBe(s0);
  });
  test('nomor tidak dipakai ulang dan catatan klip dipertahankan', () => {
    let s = reducerHitung(terisi(), { tipe: 'catatanKlip', teks: 'cat' });
    s = reducerHitung(s, { tipe: 'reset' });
    expect(s.catatanKlip).toBe('cat');
    s = tambah(s, 5);
    expect(s.kejadian[0].n).toBe(3);
  });
});

describe('antre turunan', () => {
  const awal = (o: Partial<Record<string, number>> = {}) => ({ ...perJenisKosong(), ...o });
  const muat = (kejadian: ReturnType<typeof keadaanAwal>['kejadian'] = [], durasi = 300) =>
    reducerHitung(keadaanAwal(), { tipe: 'muat', kejadian, sampelAntre: [], durasi });
  const tonton = (s: ReturnType<typeof keadaanAwal>, t: number) =>
    reducerHitung(s, { tipe: 'batas', t });
  const catat = (
    s: ReturnType<typeof keadaanAwal>,
    t: number,
    jenis: 'motor' | 'bus',
    tipe: 'masuk' | 'masuk_sisi' | 'keluar',
  ) => reducerHitung(s, { tipe: 'tambah', t, jenis, jenisTipe: tipe, kecepatan: 1 });

  test('awal + masuk + masuk_sisi - keluar, klem 0, kejadian setelah detik ke-30 tidak dihitung', () => {
    const k = [
      { n: 1, t: 5, jenis: 'motor', tipe: 'masuk', kecepatan: 1 },
      { n: 2, t: 10, jenis: 'motor', tipe: 'masuk_sisi', kecepatan: 1 },
      { n: 3, t: 20, jenis: 'motor', tipe: 'keluar', kecepatan: 1 },
      { n: 4, t: 25, jenis: 'bus', tipe: 'keluar', kecepatan: 1 },
      { n: 5, t: 31, jenis: 'motor', tipe: 'masuk', kecepatan: 1 },
    ] as const;
    const r = antreTurunan([...k], awal({ motor: 2 }), 30);
    expect(r.motor).toBe(3);
    expect(r.bus).toBe(0); // klem: keluar tanpa awal tidak negatif
    expect(antreTurunan([...k], awal(), 30).motor).toBe(1);
    expect(antreTurunan([...k], awal({ motor: 2 }), 30.5).motor).toBe(3);
    expect(antreTurunan([k[4]], awal(), 30).motor).toBe(0);
  });
  test('tepat di detik ke-30 ikut dihitung', () => {
    const k = [{ n: 1, t: 30, jenis: 'motor', tipe: 'masuk', kecepatan: 1 }] as const;
    expect(antreTurunan([...k], awal(), 30).motor).toBe(1);
  });
  test('menit yang belum ditonton atau di luar durasi tidak diturunkan', () => {
    const a = awal({ motor: 1 });
    expect(turunkanSampel([], a, 29.9, 300, new Set())).toEqual([]);
    expect(turunkanSampel([], a, 30, 300, new Set()).map((x) => x.menit)).toEqual([0]);
    expect(turunkanSampel([], a, 200, 300, new Set()).map((x) => x.menit)).toEqual([0, 1, 2]);
    expect(turunkanSampel([], a, 999, 100, new Set()).map((x) => x.menit)).toEqual([0, 1]);
    expect(turunkanSampel([], null, 999, 300, new Set())).toEqual([]);
  });
  test('tanpa awalZona (belum diisi) tidak ada sampel turunan', () => {
    let s = tonton(muat(), 200);
    s = catat(s, 5, 'motor', 'masuk');
    expect(s.sampelAntre).toEqual([]);
  });
  test('isi awal zona menurunkan menit yang sudah ditonton, bertanda otomatis, dan bisa di-undo', () => {
    let s = tonton(muat(), 100);
    s = reducerHitung(s, { tipe: 'awalZona', nilai: { perJenis: awal({ motor: 3 }) } });
    expect(s.sampelAntre.map((x) => [x.menit, x.otomatis, x.perJenis.motor])).toEqual([
      [0, true, 3],
      [1, true, 3],
    ]);
    s = reducerHitung(s, { tipe: 'undo' });
    expect(s.awalZona).toBeNull();
    expect(s.sampelAntre).toEqual([]);
  });
  test('tonton lebih jauh menambah menit tanpa entri undo; tonton mundur tak berubah', () => {
    let s = reducerHitung(tonton(muat(), 40), { tipe: 'awalZona', nilai: { perJenis: awal() } });
    const undo = s.undo.length;
    s = tonton(s, 100);
    expect(s.sampelAntre).toHaveLength(2);
    expect(s.undo).toHaveLength(undo);
    const rev = s.revisi;
    expect(tonton(s, 50)).toBe(s);
    expect(tonton(s, 100).revisi).toBe(rev);
    // batas bertambah tanpa menit baru: revisi tidak naik
    expect(tonton(s, 110).revisi).toBe(rev);
  });
  test('kejadian berubah/dihapus/undo menghitung ulang antre otomatis', () => {
    let s = reducerHitung(tonton(muat(), 100), { tipe: 'awalZona', nilai: { perJenis: awal() } });
    s = catat(s, 10, 'motor', 'masuk');
    s = catat(s, 20, 'motor', 'masuk');
    expect(s.sampelAntre.map((x) => x.perJenis.motor)).toEqual([2, 2]);
    s = catat(s, 70, 'motor', 'keluar'); // setelah menit 0 detik ke-30, sebelum menit 1
    expect(s.sampelAntre.map((x) => x.perJenis.motor)).toEqual([2, 1]);
    s = reducerHitung(s, { tipe: 'undo' });
    expect(s.sampelAntre.map((x) => x.perJenis.motor)).toEqual([2, 2]);
    s = reducerHitung(s, { tipe: 'hapus', n: s.kejadian[0].n });
    expect(s.sampelAntre.map((x) => x.perJenis.motor)).toEqual([1, 1]);
  });
  test('nilai manual tidak pernah ditimpa; hapusAntreManual kembali ke turunan', () => {
    let s = reducerHitung(tonton(muat(), 100), {
      tipe: 'awalZona',
      nilai: { perJenis: awal({ motor: 1 }) },
    });
    s = reducerHitung(s, {
      tipe: 'antre',
      sampel: { menit: 0, t: 30, perJenis: awal({ motor: 9 }), otomatis: true },
    });
    expect(s.sampelAntre[0]).toMatchObject({ menit: 0 });
    expect(s.sampelAntre[0].otomatis).toBeUndefined();
    s = catat(s, 5, 'motor', 'masuk');
    s = reducerHitung(s, { tipe: 'awalZona', nilai: { perJenis: awal({ motor: 4 }) } });
    expect(s.sampelAntre[0].perJenis.motor).toBe(9);
    expect(s.sampelAntre[1].perJenis.motor).toBe(5);
    s = reducerHitung(s, { tipe: 'hapusAntreManual', menit: 0 });
    expect(s.sampelAntre[0]).toMatchObject({ otomatis: true });
    expect(s.sampelAntre[0].perJenis.motor).toBe(5);
    expect(reducerHitung(s, { tipe: 'hapusAntreManual', menit: 0 })).toBe(s);
  });
  test('reset mengosongkan awalZona dan sampel; undo mengembalikan semuanya', () => {
    let s = reducerHitung(tonton(muat(), 100), {
      tipe: 'awalZona',
      nilai: { perJenis: awal({ motor: 2 }) },
    });
    s = catat(s, 5, 'motor', 'masuk');
    const sebelum = s;
    s = reducerHitung(s, { tipe: 'reset' });
    expect(s.awalZona).toBeNull();
    expect(s.sampelAntre).toEqual([]);
    expect(s.kejadian).toEqual([]);
    s = reducerHitung(s, { tipe: 'undo' });
    expect(s.awalZona).toEqual(sebelum.awalZona);
    expect(s.sampelAntre).toEqual(sebelum.sampelAntre);
  });
  test('reset hanya awalZona (tanpa kejadian) tetap mengosongkan; benar-benar kosong tidak berubah', () => {
    let s = reducerHitung(muat(), {
      tipe: 'awalZona',
      nilai: { perJenis: awal(), dilewati: true },
    });
    s = reducerHitung(s, { tipe: 'reset' });
    expect(s.awalZona).toBeNull();
    expect(reducerHitung(s, { tipe: 'reset' })).toBe(s);
  });
  test('muat: batas awal = waktu tercatat terjauh, sampel tersimpan tidak hilang', () => {
    const sampel = [{ menit: 0, t: 30, perJenis: awal({ motor: 2 }), otomatis: true }];
    const s = reducerHitung(keadaanAwal(), {
      tipe: 'muat',
      kejadian: [],
      sampelAntre: sampel,
      awalZona: { perJenis: awal({ motor: 2 }) },
      durasi: 300,
    });
    expect(s.batasTonton).toBe(30);
    expect(s.sampelAntre).toEqual(sampel);
  });
});
