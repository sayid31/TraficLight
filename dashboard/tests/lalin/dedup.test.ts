import { describe, expect, test } from 'bun:test';
import {
  dedupDariEnv,
  dedupDeteksi,
  hitungPasanganGanda,
  ioaDua,
  jenisGanda,
  kelasKompatibel,
  PenyambungTrack,
  type TrackMasuk,
} from '../../server/lalin/dedup';
import type { Kotak } from '../../server/lalin/geometri';

const d = (kotak: Kotak, skor: number, kelas: string) => ({ kotak, skor, kelas });
const t = (id: number, kotak: Kotak, kelas: string, umur = 5): TrackMasuk => ({
  id,
  kotak,
  skor: 0.5,
  kelas,
  umur,
});

describe('dedupDeteksi (pasca-NMS)', () => {
  test('antar-kelas: kotak hampir sama beda kelas = satu, skor tertinggi dipertahankan', () => {
    const h = dedupDeteksi([
      d([0, 0, 10, 10], 0.4, 'mobil'),
      d([0, 0, 10, 11], 0.7, 'truk'),
      d([50, 50, 60, 60], 0.3, 'motor'),
    ]);
    expect(h.simpan.map((x) => x.kelas)).toEqual(['truk', 'motor']);
    expect(h.antarKelas).toBe(1);
    expect(h.terkandung).toBe(0);
  });

  test('antar-kelas IoU <= 0,5 tidak ditekan', () => {
    const h = dedupDeteksi([d([0, 0, 10, 10], 0.9, 'mobil'), d([5, 0, 15, 10], 0.8, 'motor')]);
    expect(h.simpan).toHaveLength(2);
  });

  test('terkandung kelas sama (motor+pengendara vs motor saja) ditekan; beda kelas tidak', () => {
    const besar: Kotak = [0, 0, 10, 20];
    const kecil: Kotak = [0, 10, 10, 20]; // IoU 0,5, IoA 1, rasio luas 0,5
    expect(ioaDua(besar, kecil)).toBe(1);
    const sama = dedupDeteksi([d(besar, 0.6, 'motor'), d(kecil, 0.8, 'motor')]);
    expect(sama.simpan).toHaveLength(1);
    expect(sama.simpan[0]?.kotak).toEqual(kecil);
    expect(sama.terkandung).toBe(1);
    const beda = dedupDeteksi([d(besar, 0.6, 'mobil'), d(kecil, 0.8, 'motor')]);
    expect(beda.simpan).toHaveLength(2);
  });

  test('kotak kecil sekali di dalam kotak besar (rasio luas < 0,3) tidak ditekan', () => {
    const h = dedupDeteksi([d([0, 0, 40, 40], 0.9, 'mobil'), d([10, 10, 20, 20], 0.5, 'mobil')]);
    expect(h.simpan).toHaveLength(2);
  });

  test('kotak gabungan yang memuat dua kendaraan dibuang, dua kendaraan kecil tetap', () => {
    const h = dedupDeteksi([
      d([0, 0, 20, 10], 0.9, 'motor'),
      d([0, 0, 10, 10], 0.5, 'motor'),
      d([10, 0, 20, 10], 0.4, 'motor'),
    ]);
    expect(h.simpan.map((x) => x.kotak)).toEqual([
      [0, 0, 10, 10],
      [10, 0, 20, 10],
    ]);
    expect(h.terkandung).toBe(1);
  });

  test('hitungPasanganGanda menghitung jenis tanpa membuang', () => {
    const p = hitungPasanganGanda([
      d([0, 0, 10, 10], 0.4, 'mobil'),
      d([0, 0, 10, 11], 0.7, 'truk'),
      d([30, 0, 40, 20], 0.5, 'motor'),
      d([30, 10, 40, 20], 0.5, 'motor'),
    ]);
    expect(p).toEqual({ antarKelas: 1, terkandung: 1, terkandungAntarKelas: 0 });
    expect(jenisGanda(d([0, 0, 1, 1], 1, 'a'), d([5, 5, 6, 6], 1, 'b'))).toBeNull();
  });
});

describe('PenyambungTrack (pasca-pelacak)', () => {
  test('track ganda: dua ID aktif pada objek sama -> hanya yang lebih tua keluar', () => {
    const p = new PenyambungTrack();
    const k = p.perbarui([t(1, [0, 0, 10, 10], 'motor', 8), t(2, [0, 0, 10, 10.5], 'mobil', 2)], 1);
    expect(k).toHaveLength(1);
    expect(k[0]?.kelas).toBe('motor');
    expect(p.statistik.gandaDitekan).toBe(1);
  });

  test('ID baru dekat track yang baru hilang (kelas sama) memakai ID lama; umur berlanjut', () => {
    const p = new PenyambungTrack();
    const a = p.perbarui([t(7, [100, 100, 120, 130], 'motor', 1)], 1);
    const idLama = a[0]?.id as number;
    p.perbarui([t(7, [101, 100, 121, 130], 'motor', 2)], 2);
    p.perbarui([], 3); // hilang
    const b = p.perbarui([t(9, [104, 101, 124, 131], 'motor', 2)], 4);
    expect(b[0]?.id).toBe(idLama);
    expect(b[0]?.umur).toBe(4);
    expect(p.statistik.disambung).toBe(1);
    // berikutnya tetap ID yang sama
    expect(p.perbarui([t(9, [105, 101, 125, 131], 'motor', 3)], 5)[0]?.id).toBe(idLama);
  });

  test('tidak disambung bila terlalu jauh, terlalu lama, kelas tak kompatibel, atau ID lama masih hidup', () => {
    const jauh = new PenyambungTrack();
    jauh.perbarui([t(1, [0, 0, 10, 10], 'motor')], 1);
    expect(jauh.perbarui([t(2, [50, 50, 60, 60], 'motor')], 2)[0]?.id).toBe(2);

    const lama = new PenyambungTrack();
    lama.perbarui([t(1, [0, 0, 10, 10], 'motor')], 1);
    expect(lama.perbarui([t(2, [1, 0, 11, 10], 'motor')], 20)[0]?.id).toBe(2);

    const kelas = new PenyambungTrack();
    kelas.perbarui([t(1, [0, 0, 10, 10], 'motor')], 1);
    expect(kelas.perbarui([t(2, [1, 0, 11, 10], 'mobil')], 2)[0]?.id).toBe(2);

    const hidup = new PenyambungTrack();
    hidup.perbarui([t(1, [0, 0, 10, 10], 'motor')], 1);
    const k = hidup.perbarui([t(1, [0, 0, 10, 10], 'motor'), t(2, [6, 0, 16, 10], 'motor')], 2);
    expect(k.map((x) => x.id)).toEqual([1, 2]);
  });

  test('kelas kompatibel: mobil/bus/truk saling; motor hanya motor', () => {
    expect(kelasKompatibel('mobil', 'truk')).toBe(true);
    expect(kelasKompatibel('bus', 'mobil')).toBe(true);
    expect(kelasKompatibel('motor', 'mobil')).toBe(false);
    expect(kelasKompatibel('motor', 'motor')).toBe(true);
  });

  test('ID pelacak lama yang kembali setelah ID stabilnya dipakai track lain mendapat ID baru', () => {
    const p = new PenyambungTrack();
    p.perbarui([t(1, [0, 0, 10, 10], 'motor')], 1);
    p.perbarui([], 2);
    const s = p.perbarui([t(2, [1, 0, 11, 10], 'motor')], 3);
    expect(s[0]?.id).toBe(1);
    const k = p.perbarui([t(1, [0, 0, 10, 10], 'motor'), t(2, [30, 0, 40, 10], 'motor')], 4);
    expect(new Set(k.map((x) => x.id)).size).toBe(2);
  });
});

test('DETEKSI_DEDUP: kosong/1 = nyala, 0 = mati, lainnya galat', () => {
  expect(dedupDariEnv(undefined)).toBe(true);
  expect(dedupDariEnv('')).toBe(true);
  expect(dedupDariEnv('1')).toBe(true);
  expect(dedupDariEnv(' 0 ')).toBe(false);
  expect(dedupDariEnv('off')).toBe(false);
  expect(() => dedupDariEnv('mungkin')).toThrow();
});
