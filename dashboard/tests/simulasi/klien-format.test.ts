import { describe, expect, test } from 'bun:test';
import type { KakiPeta } from '../../app/lib/simulasi/api';
import {
  angkaMutu,
  aturKakiKamera,
  bagiKomposisi,
  formatAngka,
  formatMetrik,
  jumlahRun,
  kakiJenuh,
  kakiKameraDari,
  keBilangan,
  masalahKaki,
  nomorRun,
  perkiraanMenit,
  pesanGalat,
  setelahPolling,
  setengahSelang,
  skenarioBawaan,
  teksPerkiraan,
  totalArus,
  yDariGalat,
} from '../../app/lib/simulasi/format';

describe('bagiKomposisi', () => {
  test.each([100, 500, 600, 1000, 1234, 1, 0])('jumlah = total dibulatkan (%d)', (t) => {
    const b = bagiKomposisi(t);
    expect(b.motor + b.mobil + b.bus + b.truk).toBe(t);
  });
  test('1000 kend/jam mengikuti 84/12/3,6/0,5 (dinormalisasi)', () => {
    const b = bagiKomposisi(1000);
    expect(b.motor).toBeGreaterThan(830);
    expect(b.motor).toBeLessThan(850);
    expect(b.mobil).toBeGreaterThan(115);
    expect(b.mobil).toBeLessThan(125);
    expect(b.truk).toBeGreaterThanOrEqual(35);
    expect(b.bus).toBeLessThanOrEqual(6);
  });
  test('masukan tak sah menjadi nol', () => {
    expect(
      totalArus({
        arus: bagiKomposisi(-5),
        belok: { kiri: 0, lurus: 0, kanan: 0 },
        sumber: 'manual',
      }),
    ).toBe(0);
    expect(bagiKomposisi(Number.NaN).motor).toBe(0);
  });
});

describe('keBilangan', () => {
  test('string, kosong, negatif, koma', () => {
    expect(keBilangan('12')).toBe(12);
    expect(keBilangan('')).toBe(0);
    expect(keBilangan(-3)).toBe(0);
    expect(keBilangan('7,6')).toBe(8);
    expect(keBilangan(null)).toBe(0);
  });
});

describe('skenario dan validasi', () => {
  test('bawaan: satu kaki manual, tiga hipotesis, sah', () => {
    const k = skenarioBawaan('T');
    expect(Object.values(k).filter((x) => x.sumber === 'manual')).toHaveLength(1);
    expect(Object.values(k).filter((x) => x.sumber === 'hipotesis')).toHaveLength(3);
    expect(kakiKameraDari(k)).toBe('T');
    expect(masalahKaki(k)).toEqual([]);
  });
  test('aturKakiKamera memindahkan manual', () => {
    const k = aturKakiKamera(skenarioBawaan('T'), 'U');
    expect(kakiKameraDari(k)).toBe('U');
    expect(k.T.sumber).toBe('hipotesis');
  });
  test('belok tidak 100 dilaporkan', () => {
    const k: KakiPeta = skenarioBawaan('T');
    k.U = { ...k.U, belok: { kiri: 10, lurus: 10, kanan: 10 } };
    const m = masalahKaki(k);
    expect(m.some((x) => x.includes('Utara') && x.includes('30%'))).toBe(true);
  });
  test('arus 0 pada satu kaki boleh (simpang T), semua 0 ditolak', () => {
    const k: KakiPeta = skenarioBawaan('T');
    k.S = { ...k.S, arus: { motor: 0, mobil: 0, bus: 0, truk: 0 } };
    expect(masalahKaki(k)).toEqual([]);
    for (const x of ['U', 'T', 'S', 'B'] as const)
      k[x] = { ...k[x], arus: { motor: 0, mobil: 0, bus: 0, truk: 0 } };
    expect(masalahKaki(k).some((x) => x.includes('minimal satu kaki'))).toBe(true);
  });
});

describe('perkiraan durasi', () => {
  test('run = algoritma x seed', () => {
    expect(jumlahRun(4, 5)).toBe(20);
  });
  test('10 sampai 90 dtk per run untuk ukur 30 menit, 2x untuk 60 menit', () => {
    const p30 = perkiraanMenit(2, 3, 1800);
    expect(p30.min).toBeCloseTo(1);
    expect(p30.maks).toBeCloseTo(9);
    const p60 = perkiraanMenit(2, 3, 3600);
    expect(p60.min).toBeCloseTo(2);
    expect(p60.maks).toBeCloseTo(18);
  });
  test('teks menyebut perkiraan kasar', () => {
    expect(teksPerkiraan({ min: 0, maks: 0 })).toBe('-');
    expect(teksPerkiraan(perkiraanMenit(1, 1, 3600))).toContain('perkiraan kasar');
  });
});

describe('polling tugas', () => {
  const jalan = {
    keadaan: 'berjalan',
    progres: 0.5,
    run: 1,
    totalRun: 2,
    algoritma: null,
    seed: null,
    mulai: 'x',
  } as const;
  test('null saat berjalan = tugas berakhir', () => {
    expect(setelahPolling(jalan, null)).toEqual({ tugas: null, berakhir: true });
  });
  test('null saat tidak ada tugas bukan peristiwa baru', () => {
    expect(setelahPolling(null, null).berakhir).toBe(false);
  });
  test('berjalan ke selesai berakhir; tetap berjalan tidak', () => {
    expect(setelahPolling(jalan, { ...jalan, keadaan: 'selesai' }).berakhir).toBe(true);
    expect(setelahPolling(jalan, jalan).berakhir).toBe(false);
  });
  test('nomor run mulai 1 dan tidak melewati total', () => {
    expect(nomorRun(0, 3)).toBe(1);
    expect(nomorRun(1, 3)).toBe(1);
    expect(nomorRun(3, 3)).toBe(3);
    expect(nomorRun(5, 3)).toBe(3);
  });
});

describe('rincian LEWAT_JENUH', () => {
  test('y per kaki dari objek rincian; string/kosong null', () => {
    const y = yDariGalat({ rincian: { y: { U: 0.4, T: 1.2, S: 0.3, B: 0.5 }, yTotal: 2.4 } });
    expect(y?.T).toBe(1.2);
    expect(kakiJenuh(y as Record<string, number>)).toEqual(['T']);
    expect(yDariGalat({ rincian: 'teks' })).toBeNull();
    expect(yDariGalat(null)).toBeNull();
    expect(yDariGalat({})).toBeNull();
  });
  test('tanpa Y >= 1 ambil yang tertinggi', () => {
    expect(kakiJenuh({ U: 0.2, T: 0.9 })).toEqual(['T']);
  });
});

describe('format metrik', () => {
  test('angka Indonesia', () => {
    expect(formatAngka(1234.5, 1)).toBe('1.234,5');
    expect(formatAngka(Number.NaN)).toBe('-');
  });
  test('rata ± setengah selang dengan satuan', () => {
    expect(formatMetrik({ rata: 61.2, bawah: 58.1, atas: 64.3 }, 'dtk')).toBe('61,2 ± 3,1 dtk');
  });
  test('tanpa selang hanya rata-rata', () => {
    expect(formatMetrik({ rata: 5, bawah: null, atas: null }, 'm', 0)).toBe('5 m');
    expect(setengahSelang({ rata: 5, bawah: null, atas: 6 })).toBeNull();
  });
  test('metrik kosong', () => {
    expect(formatMetrik(undefined, 'dtk')).toBe('-');
  });
  test('angkaMutu menerima angka atau metrik', () => {
    expect(angkaMutu(2)).toBe(2);
    expect(angkaMutu({ rata: 1, bawah: 0, atas: 2 })).toBe(1);
    expect(angkaMutu(undefined)).toBe(0);
  });
});

describe('pesanGalat', () => {
  test('kode dikenal dan tak dikenal', () => {
    expect(pesanGalat('LIVE_AKTIF')).toContain('Live');
    expect(pesanGalat('LEWAT_JENUH')).toContain('kapasitas');
    expect(pesanGalat('BATAS_WAKTU')).toBe('Simulasi melewati batas waktu dan dihentikan.');
    expect(pesanGalat('SERVER_BERHENTI')).toBe(
      'Server berhenti saat simulasi berjalan; jalankan ulang.',
    );
    expect(pesanGalat('BATAS_SKENARIO')).toBe('Skenario sudah 50; hapus yang lama dulu.');
    expect(pesanGalat('NAMA_TIDAK_VALID')).toContain('80');
    expect(pesanGalat('BATAS_HASIL')).toBe('Permintaan gagal. Coba lagi.');
    expect(pesanGalat('XYZ')).toBe('Permintaan gagal. Coba lagi.');
    expect(pesanGalat('SUMO_GALAT', 'kode 3')).toContain('kode 3');
    expect(pesanGalat('XYZ', 'bocor')).not.toContain('bocor');
  });
});
