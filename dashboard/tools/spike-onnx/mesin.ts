// SPIKE 2c: letterbox + inferensi onnxruntime-node + pascaolah. Dipakai SAMA oleh worker Bun dan proses Node.
// Hanya sintaks yang aman untuk "type stripping" Node (tanpa enum / parameter property).
import { resolve } from 'node:path';

export const KELAS_NAMA: Record<number, string> = { 2: 'mobil', 3: 'motor', 5: 'bus', 7: 'truk' };
const PAD = 114 / 255;
const INV255 = 1 / 255;

/** Pembulatan ala Python round() (setengah ke genap), supaya sama dengan letterbox Ultralytics. */
export function bulatGenap(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

export interface Letterbox {
  r: number;
  nw: number;
  nh: number;
  kiri: number;
  atas: number;
}

export function hitungLetterbox(w: number, h: number, H: number, W: number): Letterbox {
  const r = Math.min(H / h, W / w);
  const nw = bulatGenap(w * r);
  const nh = bulatGenap(h * r);
  const dw = (W - nw) / 2;
  const dh = (H - nh) / 2;
  return { r, nw, nh, kiri: bulatGenap(dw - 0.1), atas: bulatGenap(dh - 0.1) };
}

interface Tabel {
  xi0: Int32Array;
  xi1: Int32Array;
  xw: Float32Array;
  yi0: Int32Array;
  yi1: Int32Array;
  yw: Float32Array;
}

function bangunTabel(w: number, h: number, lb: Letterbox): Tabel {
  const sk = (n: number, dst: number, src: number) => {
    const i0 = new Int32Array(n);
    const i1 = new Int32Array(n);
    const wt = new Float32Array(n);
    const skala = src / dst; // cv2.resize: skala dari ukuran, pusat piksel setengah
    for (let d = 0; d < n; d++) {
      let s = (d + 0.5) * skala - 0.5;
      if (s < 0) s = 0;
      let a = Math.floor(s);
      if (a > src - 1) a = src - 1;
      i0[d] = a;
      i1[d] = Math.min(a + 1, src - 1);
      wt[d] = s - a;
    }
    return { i0, i1, wt };
  };
  const x = sk(lb.nw, lb.nw, w);
  const y = sk(lb.nh, lb.nh, h);
  return { xi0: x.i0, xi1: x.i1, xw: x.wt, yi0: y.i0, yi1: y.i1, yw: y.wt };
}

/** rgb24 (w*h*3) -> tensor float32 NCHW [3,H,W], 0..1, pad 114, resize bilinear (seperti cv2.INTER_LINEAR). */
export function praolah(
  rgb: Uint8Array,
  w: number,
  h: number,
  lb: Letterbox,
  tb: Tabel,
  H: number,
  W: number,
  out: Float32Array,
): void {
  out.fill(PAD);
  const plane = H * W;
  const { xi0, xi1, xw, yi0, yi1, yw } = tb;
  for (let y = 0; y < lb.nh; y++) {
    const r0 = yi0[y] * w * 3;
    const r1 = yi1[y] * w * 3;
    const wy = yw[y];
    const baris = (lb.atas + y) * W + lb.kiri;
    for (let x = 0; x < lb.nw; x++) {
      const a = r0 + xi0[x] * 3;
      const b = r0 + xi1[x] * 3;
      const c = r1 + xi0[x] * 3;
      const d = r1 + xi1[x] * 3;
      const wx = xw[x];
      const o = baris + x;
      for (let k = 0; k < 3; k++) {
        const t = rgb[a + k] + (rgb[b + k] - rgb[a + k]) * wx;
        const u = rgb[c + k] + (rgb[d + k] - rgb[c + k]) * wx;
        const v = t + (u - t) * wy;
        out[k * plane + o] = ((v + 0.5) | 0) * INV255;
      }
    }
  }
}

/** Keluaran [300,6] (x1,y1,x2,y2,skor,kelas) -> daftar datar [x1,y1,x2,y2,skor,kelas,...] koordinat asli. */
export function pascaolah(
  out: Float32Array,
  lb: Letterbox,
  w: number,
  h: number,
  conf: number,
): number[] {
  const hasil: number[] = [];
  const n = out.length / 6;
  for (let i = 0; i < n; i++) {
    const o = i * 6;
    const skor = out[o + 4];
    if (skor < conf) continue;
    const kelas = Math.round(out[o + 5]);
    if (!KELAS_NAMA[kelas]) continue;
    const kl = (v: number, mx: number) => (v < 0 ? 0 : v > mx ? mx : v);
    hasil.push(
      kl((out[o] - lb.kiri) / lb.r, w),
      kl((out[o + 1] - lb.atas) / lb.r, h),
      kl((out[o + 2] - lb.kiri) / lb.r, w),
      kl((out[o + 3] - lb.atas) / lb.r, h),
      skor,
      kelas,
    );
  }
  return hasil;
}

export interface OpsiMesin {
  model: string;
  H: number;
  W?: number;
  /** 0 / undefined = bawaan ORT. */
  intra?: number;
  inter?: number;
  mode?: 'sequential' | 'parallel';
  opt?: 'all' | 'extended' | 'basic' | 'disabled';
  conf?: number;
}

export interface HasilMesin {
  dets: number[];
  pra: number;
  infer: number;
  pasca: number;
}

export class Mesin {
  private ort: any;
  private sesi: any;
  private masukan!: Float32Array;
  private tensor: any;
  private tabel: Tabel | null = null;
  private tabelKunci = '';
  private lb: Letterbox | null = null;
  private readonly H: number;
  private readonly W: number;
  private readonly conf: number;
  private readonly o: OpsiMesin;

  constructor(o: OpsiMesin) {
    this.o = o;
    this.H = o.H;
    this.W = o.W ?? 960;
    this.conf = o.conf ?? 0.1;
  }

  async muat(): Promise<{ msMuat: number; masukan: string; keluaran: string }> {
    const t0 = performance.now();
    const m: any = await import('onnxruntime-node');
    this.ort = m.InferenceSession ? m : m.default;
    const opsi: any = { executionProviders: ['cpu'], graphOptimizationLevel: this.o.opt ?? 'all' };
    if (this.o.intra) opsi.intraOpNumThreads = this.o.intra;
    if (this.o.inter) opsi.interOpNumThreads = this.o.inter;
    if (this.o.mode) opsi.executionMode = this.o.mode;
    this.sesi = await this.ort.InferenceSession.create(resolve(this.o.model), opsi);
    this.masukan = new Float32Array(3 * this.H * this.W);
    this.tensor = new this.ort.Tensor('float32', this.masukan, [1, 3, this.H, this.W]);
    return {
      msMuat: performance.now() - t0,
      masukan: this.sesi.inputNames.join(','),
      keluaran: this.sesi.outputNames.join(','),
    };
  }

  async deteksi(rgb: Uint8Array, w: number, h: number): Promise<HasilMesin> {
    const t0 = performance.now();
    const kunci = `${w}x${h}`;
    if (this.tabelKunci !== kunci || !this.tabel || !this.lb) {
      this.lb = hitungLetterbox(w, h, this.H, this.W);
      this.tabel = bangunTabel(w, h, this.lb);
      this.tabelKunci = kunci;
    }
    praolah(rgb, w, h, this.lb, this.tabel, this.H, this.W, this.masukan);
    const t1 = performance.now();
    const hasil = await this.sesi.run({ [this.sesi.inputNames[0]]: this.tensor });
    const t2 = performance.now();
    const keluar = hasil[this.sesi.outputNames[0]].data as Float32Array;
    const dets = pascaolah(keluar, this.lb, w, h, this.conf);
    const t3 = performance.now();
    return { dets, pra: t1 - t0, infer: t2 - t1, pasca: t3 - t2 };
  }

  async lepas(): Promise<void> {
    try {
      await this.sesi?.release?.();
    } catch {
      /* abaikan */
    }
    this.sesi = null;
  }
}
