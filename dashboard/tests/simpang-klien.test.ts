/** Logika klien simpang/CCTV tambahan: peta galat, pengelompokan, dan jaminan alamat tidak bocor. */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { KameraCctv } from '../app/lib/cctv/api';
import {
  badanTambah,
  badanUbah,
  daerahSah,
  formTambahKosong,
  GalatApp,
  kameraBebas,
  kelompokkanKamera,
  type Simpang,
  teksGalat,
  teksHasilUji,
  urutanBaru,
} from '../app/lib/simpang/api';

const kam = (id: string, asal: 'berkas' | 'ui' = 'berkas'): KameraCctv => ({
  id,
  lokasi: 'L',
  nama: id,
  status: 'hidup',
  memeriksa: false,
  alasan: null,
  diperiksaPada: null,
  periksaBerikutnya: null,
  asal,
});

const simpang = (
  id: string,
  daerah: string,
  kaki: Array<[string, 'U' | 'T' | null, number]>,
): Simpang => ({
  id,
  nama: `S ${id}`,
  daerah,
  dibuatPada: '',
  kaki: kaki.map(([kameraId, arah, urutan]) => ({
    kameraId,
    arah,
    urutan,
    zona: null,
    kamera: { ada: true, nama: kameraId, asal: 'berkas', status: 'hidup' },
  })),
});

describe('teksGalat', () => {
  test.each([
    'SIMPANG_TIDAK_ADA',
    'SIMPANG_SUDAH_ADA',
    'KAKI_TIDAK_ADA',
    'KAMERA_TIDAK_ADA',
    'KAMERA_SUDAH_TERTAUT',
    'ARAH_SUDAH_ADA',
    'DATA_TIDAK_VALID',
    'URL_TIDAK_VALID',
    'HOST_DILARANG',
    'TIDAK_HIDUP',
    'ID_SUDAH_ADA',
    'BATAS_KAMERA',
    'KAMERA_TERTAUT',
    'TERLALU_SERING',
  ])('kode %s punya teks Indonesia', (kode) => {
    const t = teksGalat(new GalatApp(400, kode, 'x'));
    expect(t.length).toBeGreaterThan(10);
    expect(t).not.toBe('Permintaan gagal. Coba lagi.');
  });
  test('kode asing dan non-galat memakai pesan umum, 429 dan 403 dikenali', () => {
    expect(teksGalat(new GalatApp(500, 'ANEH', 'rahasia.example'))).toBe(
      'Permintaan gagal. Coba lagi.',
    );
    expect(teksGalat(new Error('http://x'))).toBe('Permintaan gagal. Coba lagi.');
    expect(teksGalat(new GalatApp(429, 'GALAT', ''))).toContain('Terlalu sering');
    expect(teksGalat(new GalatApp(403, 'GALAT', ''))).toContain('super-admin');
  });
});

describe('kelompokkanKamera', () => {
  const kamera = [kam('a'), kam('b'), kam('c', 'ui'), kam('d')];
  const daftar = [
    simpang('s1', 'Magelang', [
      ['b', 'T', 1],
      ['a', 'U', 0],
    ]),
    simpang('s2', 'Solo', [['c', null, 0]]),
  ];

  test('per simpang urut kaki, lalu belum masuk simpang', () => {
    const g = kelompokkanKamera(kamera, daftar);
    expect(g.map((x) => x.kunci)).toEqual(['s1', 's2', '_belum']);
    expect(g[0].butir.map((b) => [b.kamera.id, b.arah])).toEqual([
      ['a', 'U'],
      ['b', 'T'],
    ]);
    expect(g[2].simpang).toBeNull();
    expect(g[2].butir.map((b) => b.kamera.id)).toEqual(['d']);
  });
  test('filter daerah menyaring simpang dan menyembunyikan kelompok belum masuk', () => {
    const g = kelompokkanKamera(kamera, daftar, 'Solo');
    expect(g.map((x) => x.kunci)).toEqual(['s2']);
  });
  test('tanpa simpang semua kamera tampil sebagai satu daftar', () => {
    expect(kelompokkanKamera(kamera, []).map((x) => x.kunci)).toEqual(['_semua']);
  });
});

describe('alamat CCTV tidak bocor', () => {
  test('form kosong kembali tanpa alamat; badan memangkas dan lokasi kosong dibuang', () => {
    expect(formTambahKosong().url).toBe('');
    expect(badanTambah({ nama: ' N ', url: ' https://h/x.m3u8 ', lokasi: ' ' })).toEqual({
      nama: 'N',
      url: 'https://h/x.m3u8',
    });
  });
  test('teksHasilUji hanya angka/status, tanpa alamat', () => {
    const t = teksHasilUji({
      hidup: true,
      kode: null,
      kodeHttp: 200,
      jenis: 'media',
      jumlahSegmen: 5,
      targetDurasiDetik: 6,
      resolusi: '1280x720',
    });
    expect(t).toBe('Hidup, HTTP 200, jenis media, resolusi 1280x720, 5 segmen, target 6 dtk');
  });
  test('sumber komponen tidak mencatat/menyimpan alamat', () => {
    for (const f of [
      '../app/components/simpang/KelolaCctvTambahan.tsx',
      '../app/lib/simpang/api.ts',
    ]) {
      const src = readFileSync(new URL(f, import.meta.url), 'utf8');
      expect(src, f).not.toMatch(
        /console\.|localStorage|sessionStorage|indexedDB|URLSearchParams|setSearchParams/,
      );
    }
    const form = readFileSync(
      new URL('../app/components/simpang/KelolaCctvTambahan.tsx', import.meta.url),
      'utf8',
    );
    expect(form).toContain('<PasswordInput');
    expect(form).toContain('setForm(formTambahKosong())');
    expect(form).not.toMatch(/notifications\.show\([^)]*form\.url/s);
  });
});

describe('kelola CCTV semua kamera', () => {
  const k = { nama: 'A', lokasi: 'L', aktif: true };
  const f = { ...k, url: '', referer: '', hapusReferer: false };
  test('badanUbah: tanpa perubahan kosong; alamat/Referer kosong tidak dikirim', () => {
    expect(badanUbah(k, f)).toEqual({});
    expect(
      badanUbah(k, { ...f, nama: ' B ', url: ' https://h/x.m3u8 ', referer: 'https://s' }),
    ).toEqual({
      nama: 'B',
      url: 'https://h/x.m3u8',
      referer: 'https://s',
    });
  });
  test('badanUbah: hapusReferer hanya bila Referer kosong', () => {
    expect(badanUbah(k, { ...f, hapusReferer: true })).toEqual({ hapusReferer: true });
    expect(badanUbah(k, { ...f, hapusReferer: true, referer: 'https://s' })).toEqual({
      referer: 'https://s',
    });
  });
  test('badanTambah: Referer isian, atau penanda otomatis bila Referer kosong', () => {
    const dasar = { nama: 'N', url: 'https://h/x.m3u8', lokasi: '' };
    expect(badanTambah({ ...dasar, referer: ' https://s ' }, true)).toEqual({
      nama: 'N',
      url: 'https://h/x.m3u8',
      referer: 'https://s',
    });
    expect(badanTambah({ ...dasar, referer: '' }, true).refererOtomatis).toBe(true);
    expect('refererOtomatis' in badanTambah(dasar)).toBe(false);
  });
  test('teksHasilUji 403 memberi petunjuk Referer; galat 409 simpang memakai pesan server', () => {
    const h = {
      hidup: false,
      kode: 'TIDAK_HIDUP',
      kodeHttp: 403,
      jenis: null,
      jumlahSegmen: null,
      targetDurasiDetik: null,
      resolusi: null,
    };
    expect(teksHasilUji(h)).toContain('Ditolak (403)');
    const pesan = 'Dipakai simpang "X". Lepaskan dulu di Kelola simpang.';
    expect(teksGalat(new GalatApp(409, 'KAMERA_TERTAUT', pesan))).toBe(pesan);
    expect(teksGalat(new GalatApp(409, 'KAMERA_TERTAUT', 'lain'))).toBe(
      'Kamera masih menjadi kaki simpang. Lepaskan dari simpang dulu.',
    );
  });
  test('komponen tidak memuat nilai Referer otomatis dan hapus lewat konfirmasi', () => {
    const src = readFileSync(
      new URL('../app/components/simpang/KelolaCctvTambahan.tsx', import.meta.url),
      'utf8',
    );
    expect(src).toContain('Referer otomatis aktif');
    expect(src).toContain('openConfirmModal');
    expect(src).not.toMatch(/\b(kamera|k)\.(referer|origin)\b/);
  });
});

describe('perbaikan review S3', () => {
  const kamera = [kam('a'), kam('b'), kam('c')];
  test('tanpa simpang: satu daftar tanpa judul; kelompok kosong dilewati; kamera belum termuat = kosong', () => {
    const g = kelompokkanKamera(kamera, []);
    expect(g).toHaveLength(1);
    expect(g[0].tanpaJudul).toBe(true);
    expect(kelompokkanKamera([], [simpang('s', 'X', [['a', 'U', 0]])])).toEqual([]);
    expect(
      kelompokkanKamera(kamera, [simpang('s', 'X', [['hilang', 'U', 0]])]).map((x) => x.kunci),
    ).toEqual(['_belum']);
  });
  test('kameraBebas menyaring kamera yang sudah tertaut ke simpang mana pun; urutanBaru = max+1', () => {
    const semua = [simpang('s1', 'X', [['a', 'U', 0]]), simpang('s2', 'Y', [['b', null, 3]])];
    expect(kameraBebas(kamera, semua).map((k) => k.id)).toEqual(['c']);
    expect(urutanBaru([])).toBe(0);
    expect(urutanBaru([{ urutan: 0 }, { urutan: 5 }, { urutan: 2 }])).toBe(6);
  });
  test('daerah: tanpa beda huruf besar/kecil; tidak ada di daftar = null; filter case-insensitive', () => {
    expect(daerahSah('magelang', ['Magelang', 'Solo'])).toBe('Magelang');
    expect(daerahSah('Jogja', ['Magelang'])).toBeNull();
    expect(daerahSah(null, ['Magelang'])).toBeNull();
    const g = kelompokkanKamera(kamera, [simpang('s', 'Magelang', [['a', 'U', 0]])], 'MAGELANG');
    expect(g.map((x) => x.kunci)).toEqual(['s']);
  });
  test('401 = sesi berakhir', () => {
    expect(teksGalat(new GalatApp(401, 'GALAT', ''))).toBe('Sesi berakhir, masuk lagi.');
  });
});
