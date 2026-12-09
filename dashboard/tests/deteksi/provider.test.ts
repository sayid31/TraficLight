/** Pemilihan provider ORT dari env dan fallback dml -> cpu, dengan sesi/modul palsu (tanpa GPU). */
import { describe, expect, test } from 'bun:test';
import { sesuaikanKepala } from '../../server/deteksi/detektor';
import {
  buatSesiDenganFallback,
  MesinOrt,
  type ModulOrt,
  providerDariEnv,
  type SesiOrt,
} from '../../server/deteksi/mesin-ort';

const sesiPalsu = (): SesiOrt => ({
  inputNames: ['x'],
  outputNames: ['y'],
  run: async () => ({}),
});

function ortPalsu(gagalDml: boolean) {
  const panggilan: Record<string, unknown>[] = [];
  const ort: ModulOrt = {
    InferenceSession: {
      create: async (_j, opsi) => {
        panggilan.push(opsi);
        const ep = opsi.executionProviders as string[];
        if (gagalDml && ep.includes('dml')) throw new Error('gagal C:\\rahasia\\model.onnx dml');
        return sesiPalsu();
      },
    },
    Tensor: class {} as unknown as ModulOrt['Tensor'],
  };
  return { ort, panggilan };
}

describe('providerDariEnv', () => {
  test('bawaan cpu; cpu/dml sah (tak peka huruf)', () => {
    expect(providerDariEnv(undefined)).toEqual({ provider: 'cpu' });
    expect(providerDariEnv('')).toEqual({ provider: 'cpu' });
    expect(providerDariEnv('DML')).toEqual({ provider: 'dml' });
    expect(providerDariEnv(' cpu ')).toEqual({ provider: 'cpu' });
  });
  test('nilai tak sah -> cpu + peringatan', () => {
    const h = providerDariEnv('cuda');
    expect(h.provider).toBe('cpu');
    expect(h.peringatan).toContain('DETEKSI_PROVIDER');
  });
  test('sesuaikanKepala membawa provider dari env; opsi eksplisit menang', () => {
    const o = { model: 'm.onnx', H: 448 };
    expect(sesuaikanKepala(o, { DETEKSI_PROVIDER: 'dml' }).provider).toBe('dml');
    expect(sesuaikanKepala(o, {}).provider).toBe('cpu');
    expect(sesuaikanKepala({ ...o, provider: 'cpu' }, { DETEKSI_PROVIDER: 'dml' }).provider).toBe(
      'cpu',
    );
    expect(sesuaikanKepala({ ...o, jalurTetap: true }, { DETEKSI_PROVIDER: 'dml' }).provider).toBe(
      'dml',
    );
  });
});

describe('buatSesiDenganFallback', () => {
  test('cpu: hanya sesi cpu', async () => {
    const { ort, panggilan } = ortPalsu(false);
    const h = await buatSesiDenganFallback(ort, 'm.onnx', {}, 'cpu', () => {}, 'win32');
    expect(h.provider).toBe('cpu');
    expect(panggilan.map((p) => p.executionProviders)).toEqual([['cpu']]);
  });
  test('dml berhasil: ["dml","cpu"] dan provider aktual dml', async () => {
    const { ort, panggilan } = ortPalsu(false);
    const h = await buatSesiDenganFallback(
      ort,
      'm.onnx',
      { a: 1 },
      'dml',
      () => {},
      'win32',
      () => true,
    );
    expect(h.provider).toBe('dml');
    expect(panggilan).toHaveLength(1);
    expect(panggilan[0]?.executionProviders).toEqual(['dml', 'cpu']);
    expect(panggilan[0]?.a).toBe(1);
  });
  test('dml gagal: dibuat ulang cpu, log tanpa jalur', async () => {
    const { ort, panggilan } = ortPalsu(true);
    const log: string[] = [];
    const h = await buatSesiDenganFallback(
      ort,
      'C:\\rahasia\\model.onnx',
      {},
      'dml',
      (p) => log.push(p),
      'win32',
    );
    expect(h.provider).toBe('cpu');
    expect(panggilan.map((p) => p.executionProviders)).toEqual([['dml', 'cpu'], ['cpu']]);
    expect(log).toHaveLength(1);
    expect(log[0]).not.toContain('rahasia');
  });
  test('DirectML.dll tidak ada: cpu dengan log, tanpa mencoba dml', async () => {
    const { ort, panggilan } = ortPalsu(false);
    const log: string[] = [];
    const h = await buatSesiDenganFallback(
      ort,
      'm.onnx',
      {},
      'dml',
      (p) => log.push(p),
      'win32',
      () => false,
    );
    expect(h.provider).toBe('cpu');
    expect(panggilan.map((p) => p.executionProviders)).toEqual([['cpu']]);
    expect(log[0]).toContain('DirectML.dll');
  });
  test('bukan Windows: dml langsung cpu dengan log, tanpa mencoba dml', async () => {
    const { ort, panggilan } = ortPalsu(false);
    const log: string[] = [];
    const h = await buatSesiDenganFallback(ort, 'm.onnx', {}, 'dml', (p) => log.push(p), 'linux');
    expect(h.provider).toBe('cpu');
    expect(panggilan.map((p) => p.executionProviders)).toEqual([['cpu']]);
    expect(log[0]).toContain('Windows');
  });
});

describe('MesinOrt', () => {
  test('muat() mencatat provider aktual dan meneruskan intraOpNumThreads', async () => {
    const { ort, panggilan } = ortPalsu(false);
    const mesin = new MesinOrt(
      { model: 'm.onnx', H: 32, W: 32, intra: 3, provider: 'cpu' },
      async () => ort,
    );
    await mesin.muat().catch(() => {}); // metadata model palsu boleh gagal setelah sesi dibuat
    expect(mesin.provider).toBe('cpu');
    expect(panggilan[0]?.intraOpNumThreads).toBe(3);
  });
});
