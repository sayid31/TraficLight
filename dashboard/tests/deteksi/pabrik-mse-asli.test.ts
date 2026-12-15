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
  test('mse hanya bila DETEKSI_SIMPANG_VIDEO=mse dan DETEKSI_VIDEO bukan jpeg', async () => {
    const { konfigKoleksi } = await import('../../server/deteksi/koleksi-bawaan');
    const asal = { a: process.env.DETEKSI_SIMPANG_VIDEO, b: process.env.DETEKSI_VIDEO };
    try {
      process.env.DETEKSI_SIMPANG_VIDEO = 'mse';
      process.env.DETEKSI_VIDEO = '';
      expect(konfigKoleksi().videoSimpang).toBe('mse');
      process.env.DETEKSI_VIDEO = 'jpeg';
      expect(konfigKoleksi().videoSimpang).toBe('rgb');
      process.env.DETEKSI_VIDEO = '';
      process.env.DETEKSI_SIMPANG_VIDEO = '';
      expect(konfigKoleksi().videoSimpang).toBe('rgb');
    } finally {
      for (const [k, v] of [
        ['DETEKSI_SIMPANG_VIDEO', asal.a],
        ['DETEKSI_VIDEO', asal.b],
      ] as const) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});
