/**
 * Banding kepala detektor ONNX: e2e lama (`yolo26s-448x960.onnx`, [1,300,6]) vs mentah + NMS TS
 * (`yolo26s-448x960-nms.onnx`, [1,84,N]) (plan 2026-11-25 pertanyaan 8).
 *
 *   1. Kesetaraan kotak vs Python `.pt` (Ultralytics, NMS bawaan) pada 20 frame mentah fixture
 *      (`storage/fixture/frame_XXXX.rgb`). Acuan dibuat dulu:
 *        .venv\Scripts\python.exe -I -B dashboard\tools\python\kesetaraan_3e.py bingkai --keluar dashboard\storage\kesetaraan\bingkai_pt.json
 *      Ukuran: % kotak Python yang punya pasangan TS berkelas sama dengan IoU >= 0,9 (dan >= 0,5).
 *   2. Kecepatan di worker thread (`pekerja-ort.ts`, sama dengan dashboard): kedua model diukur BERURUTAN pada
 *      frame fixture yang sama (pemanasan lalu N frame), waktu pra/infer/pasca dari worker + pulang-pergi.
 * Ini kesetaraan TS vs Python dan kecepatan, BUKAN akurasi. Angka kecepatan berderau bila proses lain berjalan.
 *
 * Pemakaian: bun run --cwd "<jalur>\dashboard" tools/banding-kepala.ts [--intra 8] [--ulangan 3] [--H 448]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MesinOrt } from '../server/deteksi/mesin-ort';
import type { PesanDariPekerja, PesanKePekerja } from '../server/deteksi/pekerja-ort';

const DIR = path.resolve(import.meta.dir, '..');
const FX = path.join(DIR, 'storage', 'fixture');
const OUT = path.join(DIR, 'storage', 'kesetaraan');

type Kotak = [number, number, number, number, number, number];

export function iou4(a: readonly number[], b: readonly number[]): number {
  const iw = Math.min(a[2] as number, b[2] as number) - Math.max(a[0] as number, b[0] as number);
  const ih = Math.min(a[3] as number, b[3] as number) - Math.max(a[1] as number, b[1] as number);
  if (iw <= 0 || ih <= 0) return 0;
  const i = iw * ih;
  const u =
    ((a[2] as number) - (a[0] as number)) * ((a[3] as number) - (a[1] as number)) +
    ((b[2] as number) - (b[0] as number)) * ((b[3] as number) - (b[1] as number)) -
    i;
  return u > 0 ? i / u : 0;
}

/** Untuk tiap kotak acuan: IoU terbaik dengan kotak uji berkelas sama (pencocokan satu-satu rakus). */
export function cocokSatuSatu(acuan: readonly Kotak[], uji: readonly Kotak[]): number[] {
  const pasangan: [number, number, number][] = [];
  for (let i = 0; i < acuan.length; i++)
    for (let j = 0; j < uji.length; j++) {
      if ((acuan[i] as Kotak)[5] !== (uji[j] as Kotak)[5]) continue;
      const v = iou4(acuan[i] as Kotak, uji[j] as Kotak);
      if (v > 0) pasangan.push([v, i, j]);
    }
  pasangan.sort((x, y) => y[0] - x[0]);
  const terbaik = new Array<number>(acuan.length).fill(0);
  const pakaiA = new Set<number>();
  const pakaiB = new Set<number>();
  for (const [v, i, j] of pasangan) {
    if (pakaiA.has(i) || pakaiB.has(j)) continue;
    pakaiA.add(i);
    pakaiB.add(j);
    terbaik[i] = v;
  }
  return terbaik;
}

const med = (x: number[]) => {
  const s = [...x].sort((a, b) => a - b);
  return s.length ? (s[Math.floor(s.length / 2)] as number) : 0;
};
const rata = (x: number[]) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : 0);
const r1 = (v: number) => Math.round(v * 10) / 10;

interface Bingkai {
  indeks: number;
  rgb: Uint8Array;
}

async function kesetaraan(
  model: string,
  H: number,
  intra: number,
  frame: Bingkai[],
  w: number,
  h: number,
  berkasAcuan: string,
) {
  const acuan = JSON.parse(readFileSync(path.join(OUT, berkasAcuan), 'utf8')) as Record<
    string,
    Kotak[]
  >;
  const m = new MesinOrt({ model, H, W: 960, intra, conf: 0.1 });
  await m.muat();
  let nPy = 0;
  let nTs = 0;
  let c90 = 0;
  let c50 = 0;
  try {
    for (const b of frame) {
      const r = await m.deteksi(b.rgb, w, h);
      const ts: Kotak[] = [];
      for (let k = 0; k + 5 < r.dets.length; k += 6) ts.push(r.dets.slice(k, k + 6) as Kotak);
      const py = acuan[String(b.indeks)] ?? [];
      nPy += py.length;
      nTs += ts.length;
      for (const v of cocokSatuSatu(py, ts)) {
        if (v >= 0.9) c90++;
        if (v >= 0.5) c50++;
      }
    }
  } finally {
    await m.lepas();
  }
  return {
    kotakPython: nPy,
    kotakTs: nTs,
    persenPythonIoU90: r1((100 * c90) / Math.max(1, nPy)),
    persenPythonIoU50: r1((100 * c50) / Math.max(1, nPy)),
  };
}

async function kecepatan(
  model: string,
  H: number,
  intra: number,
  frame: Bingkai[],
  w: number,
  h: number,
  ulangan: number,
) {
  const worker = new Worker(new URL('../server/deteksi/pekerja-ort.ts', import.meta.url).href);
  let tunggu: ((m: PesanDariPekerja) => void) | null = null;
  worker.onmessage = (e: MessageEvent<PesanDariPekerja>) => tunggu?.(e.data);
  const minta = (m: PesanKePekerja, transfer?: ArrayBuffer[]) =>
    new Promise<PesanDariPekerja>((resolve) => {
      tunggu = resolve;
      worker.postMessage(m, transfer ?? []);
    });
  const siap = await minta({ t: 'init', opsi: { model, H, W: 960, intra, conf: 0.1 } });
  if (siap.t !== 'siap') throw new Error(`worker gagal muat: ${JSON.stringify(siap)}`);
  const pra: number[] = [];
  const infer: number[] = [];
  const pasca: number[] = [];
  const pp: number[] = [];
  let seq = 0;
  const total = 3 + frame.length * ulangan;
  for (let k = 0; k < total; k++) {
    const b = frame[k % frame.length] as Bingkai;
    const data = b.rgb.slice().buffer as ArrayBuffer;
    const t0 = performance.now();
    const r = await minta({ t: 'frame', seq: ++seq, w, h, data }, [data]);
    const t1 = performance.now();
    if (r.t !== 'hasil') throw new Error(`worker galat: ${JSON.stringify(r)}`);
    if (k < 3) continue; // pemanasan
    pra.push(r.pra);
    infer.push(r.infer);
    pasca.push(r.pasca);
    pp.push(t1 - t0);
  }
  await minta({ t: 'tutup' });
  worker.terminate();
  return {
    frameDiukur: pp.length,
    praMedMs: r1(med(pra)),
    inferMedMs: r1(med(infer)),
    pascaMedMs: r1(med(pasca)),
    pascaMaksMs: r1(Math.max(...pasca)),
    pulangPergiMedMs: r1(med(pp)),
    pulangPergiRataMs: r1(rata(pp)),
    fpsRata: r1(1000 / rata(pp)),
  };
}

async function utama(args: string[]) {
  const ambil = (n: string, b: number) => {
    const i = args.indexOf(n);
    return i >= 0 ? Number(args[i + 1]) : b;
  };
  const intra = ambil('--intra', 8);
  const ulangan = ambil('--ulangan', 3);
  const H = ambil('--H', 448);
  const meta = JSON.parse(readFileSync(path.join(FX, 'meta.json'), 'utf8')) as {
    lebar: number;
    tinggi: number;
    bingkai_mentah: { indeks: number; berkas: string }[];
  };
  const frame: Bingkai[] = meta.bingkai_mentah.map((b) => {
    const buf = readFileSync(path.join(FX, b.berkas));
    return { indeks: b.indeks, rgb: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) };
  });
  const model = {
    e2e: path.join(DIR, 'storage', 'model', `yolo26s-${H}x960.onnx`),
    nms: path.join(DIR, 'storage', 'model', `yolo26s-${H}x960-nms.onnx`),
  };
  for (const m of Object.values(model))
    if (!existsSync(m)) throw new Error(`model tidak ada: ${path.basename(m)}`);
  const hasil: Record<string, unknown> = { H, intra, ulangan, frame: frame.length };
  // Acuan utama: `.pt` bawaan (NMS). Bila ada, juga `.pt` bebas-NMS (kepala sama dengan model e2e).
  const acuan: [string, string, string][] = [
    ['e2e vs pt', model.e2e, 'bingkai_pt.json'],
    ['nms vs pt', model.nms, 'bingkai_pt.json'],
  ];
  if (existsSync(path.join(OUT, 'bingkai_pt_e2e.json')))
    acuan.push(['e2e vs pt-bebasNMS', model.e2e, 'bingkai_pt_e2e.json']);
  // Diagnostik: Ultralytics sendiri menjalankan ONNX mentah (praolah + NMS Python, backend ORT sama dengan TS).
  if (existsSync(path.join(OUT, 'bingkai_onnx_nms_py.json')))
    acuan.push(['nms vs py-onnx-nms', model.nms, 'bingkai_onnx_nms_py.json']);
  for (const [k, m, berkas] of acuan) {
    hasil[`kesetaraan ${k}`] = await kesetaraan(
      m,
      H,
      intra,
      frame,
      meta.lebar,
      meta.tinggi,
      berkas,
    );
    console.log(`kesetaraan ${k}: ${JSON.stringify(hasil[`kesetaraan ${k}`])}`);
  }
  if (args.includes('--tanpa-kecepatan')) return;
  for (const [k, m] of Object.entries(model)) {
    hasil[`kecepatan ${k}`] = await kecepatan(m, H, intra, frame, meta.lebar, meta.tinggi, ulangan);
    console.log(`kecepatan ${k}: ${JSON.stringify(hasil[`kecepatan ${k}`])}`);
  }
  hasil.dibuat = new Date().toISOString();
  writeFileSync(path.join(OUT, `banding-kepala-${H}.json`), JSON.stringify(hasil, null, 2));
}

if (import.meta.main) {
  utama(process.argv.slice(2)).catch((e) => {
    console.error(`banding-kepala gagal: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
