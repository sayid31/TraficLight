/**
 * Aturan validasi ONNX unggahan (murni, tanpa model): nc 4/7 (80 hanya bila diizinkan), nama kelas dikenal dari
 * metadata `names`, kepala mentah [1,4+nc,N], imgsz kelipatan 32 (bentuk tetap atau metadata), dan resolver model
 * aktif (env mengunci, aktif.json rusak = bawaan).
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { persentil, strideUntuk } from '../../server/model/banding';
import { durasiDariStderr } from '../../server/model/nyata';
import { bacaAktif, modelAktif, tulisAktif } from '../../server/model/simpan';
import { GalatModel, type InfoOnnx, nilaiModel, uraiImgsz } from '../../server/model/validasi';

const NAMA4 = "{0: 'motor', 1: 'mobil', 2: 'bus', 3: 'truk'}";
const NAMA7 = "{0: 'motor', 1: 'mobil', 2: 'bus', 3: 'truk', 4: 'sepeda', 5: 'becak', 6: 'bentor'}";
const info = (o: Partial<InfoOnnx> = {}): InfoOnnx => ({
  masukan: [1, 3, 448, 960],
  keluaran: [1, 8, 8820],
  metadata: { names: NAMA4, imgsz: '[448, 960]' },
  inferMs: 12.3,
  ...o,
});
function rincian(f: () => unknown): string | undefined {
  try {
    f();
  } catch (e) {
    expect(e).toBeInstanceOf(GalatModel);
    expect((e as GalatModel).status).toBe(422);
    expect((e as GalatModel).code).toBe('MODEL_TIDAK_VALID');
    return (e as GalatModel).rincian;
  }
  throw new Error('tidak melempar');
}

describe('nilaiModel', () => {
  test('nc 4 dan 7 dengan names dikenal: kelas internal menurut indeks', () => {
    expect(nilaiModel(info())).toEqual({
      nc: 4,
      kelas: ['motor', 'mobil', 'bus', 'truk'],
      tinggi: 448,
      lebar: 960,
      kepala: 'nms',
      inferMs: 12.3,
    });
    const v7 = nilaiModel(info({ keluaran: [1, 11, 8820], metadata: { names: NAMA7 } }));
    expect(v7.kelas).toEqual(['motor', 'mobil', 'bus', 'truk', 'sepeda', 'becak', 'bentor']);
    // alias Inggris dibakukan
    const en = nilaiModel(
      info({ metadata: { names: "{0: 'motorcycle', 1: 'car', 2: 'bus', 3: 'truck'}" } }),
    );
    expect(en.kelas).toEqual(['motor', 'mobil', 'bus', 'truk']);
  });

  test('nc salah dan COCO 80 hanya bila diizinkan', () => {
    expect(rincian(() => nilaiModel(info({ keluaran: [1, 9, 8820] })))).toBe('NC_SALAH');
    expect(rincian(() => nilaiModel(info({ keluaran: [1, 84, 8820] })))).toBe('NC_SALAH');
    expect(nilaiModel(info({ keluaran: [1, 84, 8820] }), { izinkanCoco: true }).kelas).toEqual([
      'mobil',
      'motor',
      'bus',
      'truk',
    ]);
  });

  test('nama kelas: tidak ada, jumlah beda, tidak dikenal, ganda', () => {
    expect(rincian(() => nilaiModel(info({ metadata: {} })))).toBe('KELAS_TIDAK_DIKENAL');
    expect(rincian(() => nilaiModel(info({ metadata: { names: "{0: 'motor'}" } })))).toBe(
      'KELAS_TIDAK_DIKENAL',
    );
    expect(
      rincian(() =>
        nilaiModel(info({ metadata: { names: "{0: 'motor', 1: 'mobil', 2: 'bus', 3: 'kuda'}" } })),
      ),
    ).toBe('KELAS_TIDAK_DIKENAL');
    expect(
      rincian(() =>
        nilaiModel(info({ metadata: { names: "{0: 'motor', 1: 'motor', 2: 'bus', 3: 'truk'}" } })),
      ),
    ).toBe('KELAS_TIDAK_DIKENAL');
  });

  test('bentuk keluaran/masukan salah', () => {
    expect(rincian(() => nilaiModel(info({ keluaran: [1, 300, 6] })))).toBe('BENTUK_SALAH');
    expect(rincian(() => nilaiModel(info({ keluaran: [1, 8] })))).toBe('BENTUK_SALAH');
    expect(rincian(() => nilaiModel(info({ masukan: [1, 448, 960] })))).toBe('BENTUK_SALAH');
    expect(rincian(() => nilaiModel(info({ masukan: [1, 1, 448, 960] })))).toBe('BENTUK_SALAH');
  });

  test('imgsz: kelipatan 32, bentuk dinamis memakai metadata', () => {
    expect(rincian(() => nilaiModel(info({ masukan: [1, 3, 450, 960] })))).toBe('IMGSZ');
    expect(
      rincian(() => nilaiModel(info({ masukan: [1, 3, 'h', 'w'], metadata: { names: NAMA4 } }))),
    ).toBe('IMGSZ');
    const d = nilaiModel(
      info({ masukan: [1, 3, 'h', 'w'], metadata: { names: NAMA4, imgsz: '[576, 960]' } }),
    );
    expect([d.tinggi, d.lebar]).toEqual([576, 960]);
    expect(uraiImgsz('640')).toEqual({ tinggi: 640, lebar: 640 });
    expect(uraiImgsz('x')).toBeNull();
  });
});

describe('resolver model aktif', () => {
  const dir = mkdtempSync(join(tmpdir(), 'model-resolver-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test('tanpa aktif.json = bawaan; versi hilang = bawaan; versi ada = jalur tetap', () => {
    expect(modelAktif(dir, {}).id).toBe('bawaan');
    expect(modelAktif(dir, {}).jalurTetap).toBe(false);
    tulisAktif(dir, {
      id: 'm20261203-101010-abcdef12',
      sebelumnya: 'bawaan',
      waktu: null,
      oleh: null,
    });
    expect(modelAktif(dir, {}).id).toBe('bawaan');
    const v = join(dir, 'versi', 'm20261203-101010-abcdef12');
    mkdirSync(v, { recursive: true });
    writeFileSync(join(v, 'model.onnx'), 'x');
    writeFileSync(
      join(v, 'meta.json'),
      JSON.stringify({ id: 'm20261203-101010-abcdef12', tinggi: 576, lebar: 960 }),
    );
    const m = modelAktif(dir, {});
    expect(m).toMatchObject({
      id: 'm20261203-101010-abcdef12',
      tinggi: 576,
      lebar: 960,
      jalurTetap: true,
    });
  });

  test('env DETEKSI_MODEL mengunci; aktif.json rusak dibaca sebagai bawaan', () => {
    const m = modelAktif(dir, { DETEKSI_MODEL: 'C:/m/x-320x640-nms.onnx' });
    expect(m).toMatchObject({ id: 'env', dikunciEnv: true, tinggi: 320, lebar: 640 });
    writeFileSync(join(dir, 'aktif.json'), '{rusak');
    expect(bacaAktif(dir).id).toBe('bawaan');
  });
});

describe('pembantu banding', () => {
  test('stride ±10 fps, persentil, durasi ffmpeg', () => {
    expect(strideUntuk(30)).toBe(3);
    expect(strideUntuk(25)).toBe(3);
    expect(strideUntuk(5)).toBe(1);
    expect(strideUntuk(null)).toBe(3);
    expect(persentil([5, 1, 3, 2, 4], 50)).toBe(3);
    expect(persentil([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    expect(persentil([], 50)).toBe(0);
    expect(durasiDariStderr('  Duration: 00:01:00.04, start: 0')).toBeCloseTo(60.04);
    expect(durasiDariStderr('tidak ada')).toBeNull();
  });
});
