/**
 * Pemeriksa model ONNX (dijalankan sebagai SUBPROSES oleh `server/model/validasi.ts`, bukan diimpor server):
 *   bun server/deteksi/periksa-onnx.ts <jalur.onnx>
 * Keluaran: SATU baris JSON di stdout: {ok, masukan, keluaran, metadata, inferMs} atau {ok:false, pesan}.
 * Hanya angka/metadata model; tidak membaca berkas lain. Satu infer uji pada tensor abu-abu (114/255).
 */
import { readFileSync } from 'node:fs';
import { bacaMetadataOnnx } from './kelas-model';

interface Meta {
  isTensor?: boolean;
  shape?: ReadonlyArray<number | string>;
}
interface Sesi {
  inputNames: string[];
  outputNames: string[];
  inputMetadata?: readonly Meta[];
  run(m: Record<string, unknown>): Promise<Record<string, { dims: readonly number[] }>>;
  release?(): Promise<void>;
}
interface Ort {
  InferenceSession: { create(j: string, o: Record<string, unknown>): Promise<Sesi> };
  Tensor: new (t: string, d: Float32Array, dims: number[]) => unknown;
}

function tulis(o: unknown): void {
  process.stdout.write(`${JSON.stringify(o)}\n`);
}

async function utama(jalur: string): Promise<void> {
  const metadata = bacaMetadataOnnx(readFileSync(jalur));
  const m = (await import('onnxruntime-node')) as unknown as Ort & { default?: Ort };
  const ort: Ort = m.InferenceSession ? m : (m.default as Ort);
  const sesi = await ort.InferenceSession.create(jalur, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
    intraOpNumThreads: 2,
  });
  const meta = sesi.inputMetadata?.[0];
  const bentuk: Array<number | string> = meta?.shape ? [...meta.shape] : [];
  const angkaImgsz = metadata.imgsz?.match(/\d+/g)?.map(Number) ?? [];
  const hImg = angkaImgsz[0] ?? 640;
  const wImg = angkaImgsz[1] ?? hImg;
  const ukur = (v: number | string | undefined, cadangan: number) =>
    typeof v === 'number' && v > 0 ? v : cadangan;
  const dims = [1, 3, ukur(bentuk[2], hImg), ukur(bentuk[3], wImg)];
  if ((dims[2] as number) > 4096 || (dims[3] as number) > 4096)
    throw new Error('ukuran masukan terlalu besar');
  const data = new Float32Array(3 * (dims[2] as number) * (dims[3] as number)).fill(114 / 255);
  const t0 = performance.now();
  const hasil = await sesi.run({
    [sesi.inputNames[0] as string]: new ort.Tensor('float32', data, dims),
  });
  const inferMs = Math.round((performance.now() - t0) * 10) / 10;
  const keluaran = [...(hasil[sesi.outputNames[0] as string]?.dims ?? [])];
  await sesi.release?.().catch(() => {});
  const metaPilih: Record<string, string> = {};
  for (const k of ['names', 'imgsz', 'task', 'stride', 'version', 'description'])
    if (metadata[k] !== undefined) metaPilih[k] = String(metadata[k]).slice(0, 4000);
  tulis({
    ok: true,
    masukan: bentuk.length ? bentuk : dims,
    keluaran,
    metadata: metaPilih,
    inferMs,
  });
}

if (import.meta.main) {
  const jalur = process.argv[2];
  if (!jalur) {
    tulis({ ok: false, pesan: 'jalur model tidak diberikan' });
    process.exit(2);
  }
  utama(jalur)
    .then(() => process.exit(0))
    .catch((e) => {
      tulis({ ok: false, pesan: (e instanceof Error ? e.message : String(e)).slice(0, 300) });
      process.exit(1);
    });
}
