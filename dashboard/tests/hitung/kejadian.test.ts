import { describe, expect, test } from 'bun:test';
import { hitung, menitButuhAntre, menitDari, waktuAntre } from '../../app/lib/hitung/agregasi';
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
  test('menitButuhAntre: setelah detik ke-30 dan belum disampel', () => {
    const sampel: SampelAntre[] = [];
    expect(menitButuhAntre(29.9, sampel, 120)).toBeNull();
    expect(menitButuhAntre(30, sampel, 120)).toBe(0);
    expect(menitButuhAntre(59, sampel, 120)).toBe(0);
    expect(menitButuhAntre(95, [{ menit: 1, t: 90, perJenis: perJenisKosong() }], 120)).toBe(0);
    expect(menitButuhAntre(95, [{ menit: 0, t: 30, perJenis: perJenisKosong() }], 120)).toBe(1);
    expect(menitButuhAntre(95, sampel, 120, new Set([1]))).toBe(0);
  });
  test('seek maju beberapa menit: menit terbesar yang belum disampel, tidak macet', () => {
    expect(menitButuhAntre(200, [], 600)).toBe(2);
    expect(menitButuhAntre(200, [], 600, new Set([2]))).toBe(1);
    const s2 = [{ menit: 2, t: 150, perJenis: perJenisKosong() }];
    expect(menitButuhAntre(200, s2, 600)).toBe(1);
    // menit 0 dan 1 disampel/dilewati: tidak ada lagi
    expect(menitButuhAntre(200, s2, 600, new Set([0, 1]))).toBeNull();
  });
  test('menit parsial dilewati; yang di bawahnya tetap dicari', () => {
    // durasi 100: detik ke-30 menit 1 = 90 (<100) valid; menit 2 = 150 tidak valid
    expect(menitButuhAntre(400, [], 100)).toBe(1);
    // durasi 85: menit 1 (90) tidak valid, jatuh ke menit 0
    expect(menitButuhAntre(400, [], 85)).toBe(0);
  });
  test('menit terakhir yang detik ke-30 di luar durasi tidak diminta', () => {
    expect(menitButuhAntre(100, [], 75)).toBe(0);
    expect(menitButuhAntre(100, [{ menit: 0, t: 30, perJenis: perJenisKosong() }], 75)).toBeNull();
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
