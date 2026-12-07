/** Halaman /app/latih: guard loader (super-admin OK; admin/user/anonim dialihkan) dan pembantu klien (teks, galat generik). */
import { afterAll, describe, expect, spyOn, test } from 'bun:test';
import { auth } from '../../server/auth';
import * as izinMod from '../../server/izin';
import * as rolesMod from '../../server/roles';

const ctx: { user: { id: string; email: string } | null; role: string } = {
  user: null,
  role: 'user',
};
const sessionSpy = spyOn(auth.api, 'getSession').mockImplementation((async () =>
  ctx.user ? { user: ctx.user } : null) as unknown as typeof auth.api.getSession);
const izinSpy = spyOn(izinMod, 'emailDiizinkan').mockImplementation(async () => true);
const roleSpy = spyOn(rolesMod, 'resolveUserRole').mockImplementation(
  async () => ctx.role as 'user',
);
afterAll(() => {
  sessionSpy.mockRestore();
  izinSpy.mockRestore();
  roleSpy.mockRestore();
});

import {
  perkiraanUkuranMb,
  pesanGalat,
  teksDurasi,
  teksSisaUmur,
  teksUkuran,
  tugasAktif,
} from '../../app/lib/latih/api';
import { loader, meta } from '../../app/routes/app/latih';

async function hasilLoader(): Promise<{ ok: boolean; lokasi: string | null }> {
  try {
    await loader({ request: new Request('http://localhost/app/latih') });
    return { ok: true, lokasi: null };
  } catch (t) {
    if (t instanceof Response) return { ok: false, lokasi: t.headers.get('location') };
    throw t;
  }
}

describe('guard loader /app/latih', () => {
  test('anonim dialihkan ke /login', async () => {
    ctx.user = null;
    const r = await hasilLoader();
    expect(r.ok).toBe(false);
    expect(r.lokasi).toContain('/login');
  });
  test('user dan admin dialihkan keluar dari /app/latih', async () => {
    ctx.user = { id: 'u1', email: 'u@example.com' };
    for (const role of ['user', 'admin']) {
      ctx.role = role;
      const r = await hasilLoader();
      expect(r.ok).toBe(false);
      expect(r.lokasi).not.toBeNull();
      expect(r.lokasi).not.toContain('/app/latih');
    }
  });
  test('super-admin lolos', async () => {
    ctx.user = { id: 's1', email: 's@example.com' };
    ctx.role = 'super-admin';
    expect((await hasilLoader()).ok).toBe(true);
  });
  test('judul tab "Latih — Traffic Light"', () => {
    expect(meta()[0]?.title).toBe('Latih — Traffic Light');
  });
});

describe('pembantu klien alat latih', () => {
  test('teks ukuran, durasi, sisa umur', () => {
    expect(teksUkuran(512 * 1024)).toBe('512 KB');
    expect(teksUkuran(12.34 * 1024 * 1024)).toBe('12,3 MB');
    expect(teksUkuran(3 * 1024 * 1024 * 1024)).toBe('3,0 GB');
    expect(teksDurasi(60)).toBe('1 mnt 00 dtk');
    expect(teksDurasi(45)).toBe('45 dtk');
    expect(teksDurasi(null)).toBe('-');
    expect(teksSisaUmur(null)).toBe('tidak dihapus otomatis');
    expect(teksSisaUmur(0)).toBe('kurang dari 1 jam');
    expect(teksSisaUmur(47.9)).toBe('47 jam');
    expect(teksSisaUmur(24 * 13)).toBe('13 hari');
  });
  test('perkiraan ukuran per durasi', () => {
    expect(perkiraanUkuranMb(60)).toEqual({ min: 8, maks: 30 });
    expect(perkiraanUkuranMb(300)).toEqual({ min: 40, maks: 150 });
  });
  test('galat memakai kode generik, tidak pernah teks server', () => {
    expect(pesanGalat('KUOTA_PENUH')).toContain('Kuota');
    expect(pesanGalat('KAMERA_SIBUK')).toContain('Kamera lain');
    expect(pesanGalat('KODE_ASING')).toBe('Permintaan gagal. Coba lagi.');
    expect(pesanGalat('REKAM_GAGAL')).not.toMatch(/https?:/);
  });
  test('tugasAktif hanya untuk keadaan berjalan', () => {
    const t = (keadaan: string) => ({ keadaan }) as never;
    expect(tugasAktif(null)).toBe(false);
    for (const k of ['menyambung', 'merekam', 'memproses']) expect(tugasAktif(t(k))).toBe(true);
    for (const k of ['selesai', 'gagal', 'dibatalkan']) expect(tugasAktif(t(k))).toBe(false);
  });
});

import { GalatLatihApi, type TugasFrame, URL_UNDUH_DATASET } from '../../app/lib/latih/api';

describe('pembantu klien langkah 4-5', () => {
  const frame = (keadaan: TugasFrame['keadaan']): TugasFrame => ({
    jenis: 'frame',
    keadaan,
    nama: 'magelang_20261201-0715',
    intervalDetik: 2.5,
    buangMirip: true,
    gt: false,
    mulai: '2026-12-01T00:00:00Z',
    jumlahFrame: 3,
    perkiraanFrame: 24,
    kode: null,
    pesan: null,
    klipDihapus: false,
  });
  test('tugasAktif mengenali tugas frame yang berjalan', () => {
    expect(tugasAktif(frame('berjalan'))).toBe(true);
    for (const k of ['selesai', 'gagal', 'dibatalkan'] as const)
      expect(tugasAktif(frame(k))).toBe(false);
  });
  test('galat label menampilkan rincian aman; kode lain tidak', () => {
    const a = new GalatLatihApi(422, 'LABEL_TIDAK_VALID', '2 label tidak cocok, mis. x_f000001.');
    expect(a.message).toContain('Isi label tidak valid');
    expect(a.message).toContain('2 label tidak cocok');
    const b = new GalatLatihApi(500, 'LATIH_GALAT', 'rahasia internal');
    expect(b.message).not.toContain('rahasia');
    expect(pesanGalat('KLIP_GT_DITOLAK')).toContain('hitungan manual');
    expect(pesanGalat('PYTHON_TIDAK_ADA')).toContain('Python');
  });
  test('alamat unduh dataset tetap di prefix latih', () => {
    expect(URL_UNDUH_DATASET).toBe('/api/app/latih/dataset/unduh');
  });
});
