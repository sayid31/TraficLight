/**
 * Kunci satu-kamera multi-pemilik (`server/deteksi/kunci-kamera.ts`): kamera lain ditolak selama kunci dipegang,
 * pemilik yang selesai tidak melepas kunci pemilik lain, snapshot ditolak selama kunci dipegang siapa pun, dan
 * pembungkus lama `setKameraLiveAktif` berperilaku seperti dulu.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { buatLayananCctv } from '../../server/cctv/layanan';
import {
  ambilKunci,
  kameraLiveAktif,
  lepasKunci,
  PEMILIK_LIVE,
  setKameraLiveAktif,
} from '../../server/deteksi/kunci-kamera';

afterEach(() => {
  lepasKunci('rekam');
  lepasKunci(PEMILIK_LIVE);
  lepasKunci('lain');
});

describe('kunci multi-pemilik', () => {
  test('kosong: ambil berhasil; kamera lain ditolak; kamera sama boleh', () => {
    expect(kameraLiveAktif()).toBeNull();
    expect(ambilKunci('cam-a', 'rekam')).toBe(true);
    expect(kameraLiveAktif()).toBe('cam-a');
    expect(ambilKunci('cam-b', 'lain')).toBe(false);
    expect(ambilKunci('cam-a', 'lain')).toBe(true);
    expect(kameraLiveAktif()).toBe('cam-a');
  });

  test('live yang selesai tidak melepas kunci rekaman (dan sebaliknya)', () => {
    setKameraLiveAktif('cam-a');
    expect(ambilKunci('cam-a', 'rekam')).toBe(true);
    setKameraLiveAktif(null); // sesi live berakhir
    expect(kameraLiveAktif()).toBe('cam-a'); // kunci rekaman masih ada
    expect(ambilKunci('cam-b', PEMILIK_LIVE)).toBe(false);
    lepasKunci('rekam');
    expect(kameraLiveAktif()).toBeNull();
    ambilKunci('cam-a', 'rekam');
    setKameraLiveAktif('cam-a');
    lepasKunci('rekam');
    expect(kameraLiveAktif()).toBe('cam-a'); // kunci live tidak ikut lepas
  });

  test('setKameraLiveAktif tetap menimpa dan null melepas pemilik live', () => {
    setKameraLiveAktif('cam-a');
    setKameraLiveAktif('cam-b');
    expect(kameraLiveAktif()).toBe('cam-b');
    setKameraLiveAktif(null);
    expect(kameraLiveAktif()).toBeNull();
  });

  test('lepasKunci tanpa pemegang tidak melempar', () => {
    lepasKunci('tidak-ada');
    expect(kameraLiveAktif()).toBeNull();
  });

  test('snapshot ditolak (409 KAMERA_SIBUK) selama kunci dipegang siapa pun, termasuk rekaman', async () => {
    const l = buatLayananCctv({
      jalurCsv: () => '/tidak/ada.csv',
      jalurPilihan: () => '/tidak/ada.json',
    });
    expect(ambilKunci('cam-a', 'rekam')).toBe(true);
    await expect(l.snapshot.ambil('cam-a')).rejects.toMatchObject({
      status: 409,
      code: 'KAMERA_SIBUK',
    });
    lepasKunci('rekam');
    // kunci lepas: tidak lagi 409 karena kamera (404: tidak ada di daftar)
    await expect(l.snapshot.ambil('cam-a')).rejects.toMatchObject({ status: 404 });
  });
});
