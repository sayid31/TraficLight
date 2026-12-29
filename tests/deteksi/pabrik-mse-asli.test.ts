/** Pabrik `buatSumberMse` ASLI (pengelola-bawaan): opsi `enkodeMalas` harus sampai ke SumberFfmpegMse. Tanpa ffmpeg/CCTV. */
import { describe, expect, test } from 'bun:test';
import { buatDepBawaan } from '../../server/deteksi/pengelola-bawaan';

const opsiDari = (s: unknown) => (s as { o: { enkodeMalas?: boolean } }).o;

describe('buatDepBawaan().buatSumberMse', () => {
  const dep = buatDepBawaan();
  test('rekaman: enkodeMalas diteruskan; tanpa opsi = false', () => {
    const f = dep.buatSumberMse;
    if (!f) throw new Error('buatSumberMse tidak ada (DETEKSI_VIDEO=jpeg?)');
    expect(
      opsiDari(f.call(dep, 'klip-uji', 'rekaman', 5, null, { enkodeMalas: true }).sumber)
        .enkodeMalas,
    ).toBe(true);
    expect(opsiDari(f.call(dep, 'klip-uji', 'rekaman', 5, null).sumber).enkodeMalas).toBe(false);
    expect(opsiDari(f.call(dep, 'klip-uji', 'rekaman', 5, null, {}).sumber).enkodeMalas).toBe(
      false,
    );
  });
});

describe('konfigKoleksi: DETEKSI_VIDEO=jpeg mematikan mse simpang', () => {
  test('bawaan mse; rgb mematikan; DETEKSI_VIDEO=jpeg mematikan; MSE_MAKS tak valid = 4', async () => {
    const { konfigKoleksi } = await import('../../server/deteksi/koleksi-bawaan');
    const nama = ['DETEKSI_SIMPANG_VIDEO', 'DETEKSI_VIDEO', 'DETEKSI_SIMPANG_MSE_MAKS'] as const;
    const asal = nama.map((k) => process.env[k]);
    try {
      for (const k of nama) delete process.env[k];
      expect(konfigKoleksi().videoSimpang).toBe('mse');
      expect(konfigKoleksi().mseMaks).toBe(4);
      process.env.DETEKSI_SIMPANG_VIDEO = 'mse';
      expect(konfigKoleksi().videoSimpang).toBe('mse');
      process.env.DETEKSI_SIMPANG_VIDEO = 'rgb';
      expect(konfigKoleksi().videoSimpang).toBe('rgb');
      process.env.DETEKSI_SIMPANG_VIDEO = '';
      process.env.DETEKSI_VIDEO = 'jpeg';
      expect(konfigKoleksi().videoSimpang).toBe('rgb');
      process.env.DETEKSI_VIDEO = '';
      for (const [v, harap] of [
        ['2', 2],
        ['0', 4],
        ['-1', 4],
        ['abc', 4],
        ['', 4],
      ] as const) {
        process.env.DETEKSI_SIMPANG_MSE_MAKS = v;
        expect(konfigKoleksi().mseMaks).toBe(harap);
      }
    } finally {
      nama.forEach((k, i) => {
        const v = asal[i];
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      });
    }
  });
});
