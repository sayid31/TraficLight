/**
 * Logika murni pemutar video langsung di klien: keputusan pemutar (mulai/loncat/tahan/lanjut), pembersihan buffer,
 * dan pemilihan deteksi menurut `video.currentTime`. Kelas `PemutarMse` (DOM) tidak diuji di sini: diuji lewat
 * uji browser headless.
 */
import { describe, expect, test } from 'bun:test';
import { skalaKotak } from '../app/lib/live/format';
import {
  BATAS_TERTINGGAL_DETIK,
  type CatatanDeteksi,
  catatDeteksi,
  deteksiUntukTampil,
  hitungHapus,
  LAJU_KEJAR,
  lajuPemutaran,
  pilihDeteksi,
  putuskanPemutar,
  SIMPAN_DETIK,
  selisihMs,
  TUNDA_DETIK,
} from '../app/lib/live/mse';
import type { KotakLive } from '../server/deteksi/kontrak-live';

const dasar = { mulaiMain: true, paused: false, menahan: false, awal: 0, akhir: 5, waktu: 4 };

describe('putuskanPemutar', () => {
  test('menunggu sampai buffer cukup, lalu mulai dari awal rentang', () => {
    const b = { ...dasar, mulaiMain: false, waktu: 0 };
    expect(putuskanPemutar({ ...b, akhir: TUNDA_DETIK - 0.2 })).toEqual({ aksi: 'tunggu' });
    expect(putuskanPemutar({ ...b, awal: 0.067, akhir: 0.067 + TUNDA_DETIK + 0.01 })).toEqual({
      aksi: 'mulai',
      ke: 0.067,
    });
  });

  test('loncat ke tepi live (dikurangi tunda) bila tertinggal melebihi batas', () => {
    const a = putuskanPemutar({ ...dasar, akhir: 10, waktu: 10 - BATAS_TERTINGGAL_DETIK - 0.1 });
    expect(a).toEqual({ aksi: 'loncat', ke: 10 - TUNDA_DETIK });
    expect(putuskanPemutar({ ...dasar, akhir: 10, waktu: 9 })).toEqual({ aksi: 'tidak' });
    // tidak melompat ke sebelum awal rentang
    expect(putuskanPemutar({ ...dasar, awal: 11.8, akhir: 14, waktu: 11.8 })).toEqual({
      aksi: 'loncat',
      ke: 14 - TUNDA_DETIK,
    });
    expect(putuskanPemutar({ ...dasar, awal: 9.9, akhir: 12, waktu: 9.9 })).toEqual({
      aksi: 'loncat',
      ke: 12 - TUNDA_DETIK,
    });
    // awal rentang lebih baru daripada tepi - tunda: jangan melompat ke sebelum awal
    expect(putuskanPemutar({ ...dasar, awal: 13.9, akhir: 14, waktu: 11 })).toEqual({
      aksi: 'loncat',
      ke: 13.9,
    });
  });

  test('tahan saat buffer habis di tepi, lanjut setelah pulih ke tunda', () => {
    expect(putuskanPemutar({ ...dasar, akhir: 5, waktu: 4.95 })).toEqual({ aksi: 'tahan' });
    const ditahan = { ...dasar, paused: true, menahan: true, akhir: 5, waktu: 5 };
    expect(putuskanPemutar(ditahan)).toEqual({ aksi: 'tidak' });
    expect(putuskanPemutar({ ...ditahan, akhir: 5 + TUNDA_DETIK + 0.01 })).toEqual({
      aksi: 'lanjut',
    });
  });
});

describe('lajuPemutaran', () => {
  test('kejar pelan saat penundaan besar, kembali 1x dekat target, histeresis di antaranya', () => {
    expect(lajuPemutaran(TUNDA_DETIK + 0.9, 1)).toBe(LAJU_KEJAR);
    expect(lajuPemutaran(TUNDA_DETIK + 0.05, LAJU_KEJAR)).toBe(1);
    expect(lajuPemutaran(TUNDA_DETIK + 0.3, LAJU_KEJAR)).toBe(LAJU_KEJAR);
    expect(lajuPemutaran(TUNDA_DETIK + 0.3, 1)).toBe(1);
  });
});

describe('hitungHapus', () => {
  test('tidak menghapus selama buffer pendek; menghapus bagian lama di belakang pemutaran', () => {
    expect(hitungHapus([{ mulai: 0, akhir: SIMPAN_DETIK - 1 }], 4)).toBeNull();
    expect(hitungHapus([{ mulai: 0, akhir: SIMPAN_DETIK + 4 }], 8)).toEqual({
      mulai: 0,
      akhir: 6.5,
    });
    // hampir tak ada yang bisa dihapus -> jangan memanggil remove
    expect(hitungHapus([{ mulai: 0, akhir: SIMPAN_DETIK + 4 }], 1.8)).toBeNull();
    expect(hitungHapus([], 3)).toBeNull();
  });
});

describe('pilihDeteksi dan catatDeteksi', () => {
  const k = (id: number) => [{ x1: 1, y1: 1, x2: 5, y2: 5, skor: 0.9, kelas: 'mobil', id }];

  test('memilih deteksi terakhir yang pts-nya <= waktu; basi atau belum tiba = tidak ada', () => {
    const r: CatatanDeteksi[] = [];
    catatDeteksi(r, { seq: 1, pts: 1.0, kotak: k(1) }, 0);
    catatDeteksi(r, { seq: 2, pts: 1.4, kotak: k(2) }, 0);
    catatDeteksi(r, { seq: 3, pts: 1.8, kotak: k(3) }, 0);
    expect(pilihDeteksi(r, 0.9)).toBeNull();
    expect(pilihDeteksi(r, 1.0)?.seq).toBe(1);
    expect(pilihDeteksi(r, 1.5)?.seq).toBe(2);
    expect(pilihDeteksi(r, 5)).toBeNull(); // terlalu lama sejak deteksi terakhir
    expect(pilihDeteksi(r, 3.2, 2)?.seq).toBe(3);
  });

  test('pts tidak diketahui (-1/NaN) memakai waktu video saat diterima; riwayat dibatasi', () => {
    const r: CatatanDeteksi[] = [];
    expect(catatDeteksi(r, { seq: 1, pts: -1, kotak: [] }, 7.5).pts).toBe(7.5);
    expect(catatDeteksi(r, { seq: 2, pts: Number.NaN, kotak: [] }, 8).pts).toBe(8);
    for (let i = 0; i < 100; i++) catatDeteksi(r, { seq: i, pts: i, kotak: [] }, 0, 10);
    expect(r).toHaveLength(10);
  });

  test('selisihMs: positif = kotak terlambat terhadap video', () => {
    expect(selisihMs(2.5, 2.0)).toBe(500);
    expect(selisihMs(1.0, 1.3)).toBe(-300);
  });
});

const kt = (id: number, x1: number, y1: number, x2: number, y2: number): KotakLive => ({
  x1,
  y1,
  x2,
  y2,
  skor: 0.9,
  kelas: 'mobil',
  id,
});
const cat = (seq: number, pts: number, kotak: KotakLive[]): CatatanDeteksi => ({ seq, pts, kotak });

describe('deteksiUntukTampil (kotak mengikuti gerak)', () => {
  test('null bila belum ada deteksi atau sudah basi', () => {
    expect(deteksiUntukTampil([], 1)).toBeNull();
    expect(deteksiUntukTampil([cat(0, 1, [])], 5)).toBeNull();
  });

  test('halus=false: deteksi apa adanya', () => {
    const r = [cat(0, 1.0, [kt(1, 100, 100, 140, 130)]), cat(1, 1.2, [kt(1, 120, 100, 160, 130)])];
    const d = deteksiUntukTampil(r, 1.1, { halus: false });
    expect(d?.seq).toBe(0);
    expect(d?.kotak[0]?.x1).toBe(100);
    expect(d?.digeser).toBe(0);
  });

  test('interpolasi linear bila deteksi berikutnya sudah ada (id sama)', () => {
    const r = [cat(0, 1.0, [kt(1, 100, 100, 140, 130)]), cat(1, 1.2, [kt(1, 120, 110, 160, 140)])];
    const d = deteksiUntukTampil(r, 1.1);
    expect(d?.kotak[0]?.x1).toBeCloseTo(110, 6);
    expect(d?.kotak[0]?.y1).toBeCloseTo(105, 6);
    expect(d?.kotak[0]?.x2).toBeCloseTo(150, 6);
    expect(d?.digeser).toBe(1);
    // tepat di deteksi: posisi asli
    expect(deteksiUntukTampil(r, 1.0)?.kotak[0]?.x1).toBeCloseTo(100, 6);
  });

  test('ekstrapolasi dari dua deteksi terakhir, dibatasi 300 ms', () => {
    const r = [cat(0, 1.0, [kt(1, 100, 100, 140, 130)]), cat(1, 1.2, [kt(1, 120, 100, 160, 130)])];
    // kecepatan 100 px/dtk; 100 ms setelah deteksi terakhir => +10 px
    expect(deteksiUntukTampil(r, 1.3)?.kotak[0]?.x1).toBeCloseTo(130, 6);
    expect(deteksiUntukTampil(r, 1.3)?.kotak[0]?.x2).toBeCloseTo(170, 6);
    // 0,5 dtk setelah deteksi terakhir: dibatasi 0,3 dtk => +30 px
    expect(deteksiUntukTampil(r, 1.7)?.kotak[0]?.x1).toBeCloseTo(150, 6);
    // matikan ekstrapolasi
    expect(deteksiUntukTampil(r, 1.3, { maksEkstrapolasi: 0 })?.kotak[0]?.x1).toBeCloseTo(120, 6);
  });

  test('id baru atau tanpa pasangan digambar apa adanya; id lain tidak tertukar', () => {
    const r = [
      cat(0, 1.0, [kt(1, 100, 100, 140, 130), kt(2, 300, 50, 340, 80)]),
      cat(1, 1.2, [kt(1, 120, 100, 160, 130), kt(3, 10, 10, 30, 30)]),
    ];
    const d = deteksiUntukTampil(r, 1.3);
    const k2 = d?.kotak.find((k) => k.id === 2);
    expect(d?.kotak.map((k) => k.id).sort()).toEqual([1, 3]);
    expect(k2).toBeUndefined();
    expect(d?.kotak.find((k) => k.id === 3)?.x1).toBe(10); // id baru: tanpa kecepatan
    expect(d?.kotak.find((k) => k.id === 1)?.x1).toBeCloseTo(130, 6);
  });

  test('deteksi berjarak terlalu jauh tidak dipakai untuk kecepatan', () => {
    const r = [cat(0, 0.2, [kt(1, 0, 0, 10, 10)]), cat(1, 1.2, [kt(1, 500, 0, 510, 10)])];
    expect(deteksiUntukTampil(r, 1.3)?.kotak[0]?.x1).toBe(500);
  });

  test('ekstrapolasi tidak keluar frame', () => {
    const r = [cat(0, 1.0, [kt(1, 880, 100, 920, 130)]), cat(1, 1.2, [kt(1, 940, 100, 980, 130)])];
    const d = deteksiUntukTampil(r, 1.5, { lebar: 1000, tinggi: 500 });
    expect(d?.kotak[0]?.x2).toBeLessThanOrEqual(1000);
    expect(d?.kotak[0]?.x2).toBe(1000);
    const kiri = [cat(0, 1.0, [kt(1, 60, 5, 100, 30)]), cat(1, 1.2, [kt(1, 20, 5, 60, 30)])];
    expect(deteksiUntukTampil(kiri, 1.5, { lebar: 1000, tinggi: 500 })?.kotak[0]?.x1).toBe(0);
  });

  test('ekstrapolasi hanya mengubah posisi: ukuran, id, kelas tetap', () => {
    const r = [cat(0, 1.0, [kt(7, 100, 100, 140, 130)]), cat(1, 1.2, [kt(7, 125, 90, 175, 135)])];
    const k = deteksiUntukTampil(r, 1.25)?.kotak[0];
    expect(k?.id).toBe(7);
    expect(k?.kelas).toBe('mobil');
    expect((k?.x2 ?? 0) - (k?.x1 ?? 0)).toBeCloseTo(50, 6);
    expect((k?.y2 ?? 0) - (k?.y1 ?? 0)).toBeCloseTo(45, 6);
  });
});

describe('basis koordinat kotak -> kanvas', () => {
  test('sudut frame jatuh tepat di sudut kanvas pada ukuran tampil berapa pun', () => {
    const frame = { lebar: 1280, tinggi: 574 };
    const sudut = { x1: 0, y1: 0, x2: 1280, y2: 574 };
    for (const kanvas of [frame, { lebar: 640, tinggi: 287 }, { lebar: 2560, tinggi: 1148 }]) {
      expect(skalaKotak(sudut, frame, kanvas)).toEqual({
        x: 0,
        y: 0,
        w: kanvas.lebar,
        h: kanvas.tinggi,
      });
    }
    // kotak di pojok kanan-bawah 10x10 piksel frame
    const r = skalaKotak({ x1: 1270, y1: 564, x2: 1280, y2: 574 }, frame, {
      lebar: 640,
      tinggi: 287,
    });
    expect(r).toEqual({ x: 635, y: 282, w: 5, h: 5 });
  });
});
