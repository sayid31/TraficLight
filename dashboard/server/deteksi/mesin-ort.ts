/**
 * Praolah letterbox + inferensi onnxruntime-node + pascaolah untuk model YOLO26 ONNX: kepala end-to-end
 * ([1,300,6], tanpa NMS) atau kepala mentah ([1,84,N], NMS di `nms.ts`), dikenali dari bentuk keluaran.
 * Dipindah dari spike 2c (`tools/spike-onnx/mesin.ts`): letterbox pad 114 seperti Ultralytics, resize bilinear
 * titik-tetap setara cv2.INTER_LINEAR (uint8). Dipakai di worker thread (`pekerja-ort.ts`); fungsi murninya diuji
 * tanpa model.
 */
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import {
  KELAS_COCO,
  KELAS_NAMA,
  kelasDariEnv,
  namaDariBerkasOnnx,
  PETA_COCO,
  type PetaKelas,
  tentukanPeta,
} from './kelas-model';
import { IOU_NMS_BAWAAN, type Kepala, kenaliKepala, pascaolahMentah } from './nms';

export { KELAS_NAMA };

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
  /**
   * Skala balik per sumbu = ukuran hasil resize / ukuran asli (nw/w, nh/h), seperti `scale_boxes` Ultralytics.
   * Berbeda tipis dari `r` karena pembulatan (mis. 430/574 = 0,74913 vs 0,75): memakai `r` menggeser y hingga
   * ~0,5 piksel di bawah frame.
   */
  rx: number;
  ry: number;
}

export function hitungLetterbox(w: number, h: number, H: number, W: number): Letterbox {
  const r = Math.min(H / h, W / w);
  const nw = Math.max(bulatGenap(w * r), 1);
  const nh = Math.max(bulatGenap(h * r), 1);
  const dw = (W - nw) / 2;
  const dh = (H - nh) / 2;
  return {
    r,
    nw,
    nh,
    kiri: bulatGenap(dw - 0.1),
    atas: bulatGenap(dh - 0.1),
    rx: nw / w,
    ry: nh / h,
  };
}

/**
 * Tabel resize bilinear titik-tetap (setara cv2.resize INTER_LINEAR untuk uint8): indeks sumber dan bobot
 * bilangan bulat berskala 2048 (11 bit). Posisi sumber dihitung dalam float32 seperti OpenCV; di tepi bobot
 * kedua = 0. Diverifikasi bit-sama dengan tensor praolah Ultralytics (LetterBox + cv2) pada 20 frame fixture.
 */
export interface Tabel {
  xi0: Int32Array;
  xi1: Int32Array;
  xa0: Int32Array;
  xa1: Int32Array;
  yi0: Int32Array;
  yi1: Int32Array;
  ya0: Int32Array;
  ya1: Int32Array;
}

const SKALA_KOEF = 2048;

function koefisien(n: number, src: number) {
  const i0 = new Int32Array(n);
  const i1 = new Int32Array(n);
  const a0 = new Int32Array(n);
  const a1 = new Int32Array(n);
  const skala = src / n; // pusat piksel setengah
  const f32 = Math.fround;
  for (let d = 0; d < n; d++) {
    let f = f32((d + 0.5) * skala - 0.5);
    let s = Math.floor(f);
    f = f32(f - s);
    if (s < 0) {
      s = 0;
      f = 0;
    }
    if (s >= src - 1) {
      s = src - 1;
      f = 0;
    }
    i0[d] = s;
    i1[d] = Math.min(s + 1, src - 1);
    a0[d] = bulatGenap(f32(f32(1 - f) * SKALA_KOEF));
    a1[d] = bulatGenap(f32(f * SKALA_KOEF));
  }
  return { i0, i1, a0, a1 };
}

export function bangunTabel(w: number, h: number, lb: Letterbox): Tabel {
  const x = koefisien(lb.nw, w);
  const y = koefisien(lb.nh, h);
  return {
    xi0: x.i0,
    xi1: x.i1,
    xa0: x.a0,
    xa1: x.a1,
    yi0: y.i0,
    yi1: y.i1,
    ya0: y.a0,
    ya1: y.a1,
  };
}

/** Satu baris sumber -> baris horizontal bilangan bulat (nw*3, berskala 2048). */
function barisHorizontal(rgb: Uint8Array, w: number, y: number, tb: Tabel, out: Int32Array): void {
  const r = y * w * 3;
  const { xi0, xi1, xa0, xa1 } = tb;
  for (let x = 0, n = xi0.length; x < n; x++) {
    const a = r + (xi0[x] as number) * 3;
    const b = r + (xi1[x] as number) * 3;
    const p = xa0[x] as number;
    const q = xa1[x] as number;
    const o = x * 3;
    out[o] = (rgb[a] as number) * p + (rgb[b] as number) * q;
    out[o + 1] = (rgb[a + 1] as number) * p + (rgb[b + 1] as number) * q;
    out[o + 2] = (rgb[a + 2] as number) * p + (rgb[b + 2] as number) * q;
  }
}

/**
 * rgb24 (w*h*3) -> tensor float32 NCHW [3,H,W], 0..1, pad 114, resize bilinear titik-tetap. Tahap vertikal
 * meniru jalur SIMD OpenCV: ((S0>>4)*b0>>16) + ((S1>>4)*b1>>16), lalu (+2)>>2 dan dipotong ke 0..255.
 */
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
  void h;
  out.fill(PAD);
  const plane = H * W;
  const lebarBaris = lb.nw * 3;
  // Dua penyangga baris horizontal dipakai ulang (baris output berurutan berbagi baris sumber).
  let bufA = new Int32Array(lebarBaris);
  let bufB = new Int32Array(lebarBaris);
  let barisA = -1;
  let barisB = -1;
  const { yi0, yi1, ya0, ya1 } = tb;
  for (let y = 0; y < lb.nh; y++) {
    const s0 = yi0[y] as number;
    const s1 = yi1[y] as number;
    if (barisA !== s0) {
      if (barisB === s0) {
        [bufA, bufB] = [bufB, bufA];
        [barisA, barisB] = [barisB, barisA];
      } else {
        barisHorizontal(rgb, w, s0, tb, bufA);
        barisA = s0;
      }
    }
    if (barisB !== s1) {
      barisHorizontal(rgb, w, s1, tb, bufB);
      barisB = s1;
    }
    const b0 = ya0[y] as number;
    const b1 = ya1[y] as number;
    const baris = (lb.atas + y) * W + lb.kiri;
    for (let x = 0; x < lb.nw; x++) {
      const o = baris + x;
      for (let k = 0; k < 3; k++) {
        const i = x * 3 + k;
        let v =
          ((((bufA[i] as number) >> 4) * b0) >> 16) + ((((bufB[i] as number) >> 4) * b1) >> 16);
        v = (v + 2) >> 2;
        out[k * plane + o] = (v < 0 ? 0 : v > 255 ? 255 : v) * INV255;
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
  const kl = (v: number, mx: number) => (v < 0 ? 0 : v > mx ? mx : v);
  const ambang = Math.fround(conf); // seperti Ultralytics: skor > conf (tensor float32)
  for (let i = 0; i < n; i++) {
    const o = i * 6;
    const skor = out[o + 4] as number;
    if (!(skor > ambang)) continue;
    const kelas = Math.round(out[o + 5] as number);
    if (!KELAS_COCO[kelas]) continue; // kepala e2e hanya untuk COCO
    hasil.push(
      kl(((out[o] as number) - lb.kiri) / lb.rx, w),
      kl(((out[o + 1] as number) - lb.atas) / lb.ry, h),
      kl(((out[o + 2] as number) - lb.kiri) / lb.rx, w),
      kl(((out[o + 3] as number) - lb.atas) / lb.ry, h),
      skor,
      kelas,
    );
  }
  return hasil;
}

/** Pilih pascaolah sesuai bentuk keluaran: e2e [1,K,6] atau mentah [1,4+nc,N] (+ NMS di `nms.ts`). */
export function pascaolahKeluaran(
  out: Float32Array,
  dims: readonly number[],
  lb: Letterbox,
  w: number,
  h: number,
  o: { conf: number; iou?: number; kepala?: Kepala; peta?: PetaKelas },
): number[] {
  const kepala = kenaliKepala(dims);
  if (o.kepala && o.kepala !== kepala)
    throw new Error(
      `model berkepala ${kepala} ([${dims.join(',')}]) tetapi yang diminta ${o.kepala}; periksa DETEKSI_KEPALA/DETEKSI_MODEL`,
    );
  if (kepala === 'e2e') return pascaolah(out, lb, w, h, o.conf);
  const peta = o.peta ?? PETA_COCO;
  const hasil = pascaolahMentah(out, dims[1] as number, dims[2] as number, lb, w, h, {
    conf: o.conf,
    iou: o.iou ?? IOU_NMS_BAWAAN,
    kelas: new Set(peta.keys()),
  });
  // Indeks kelas model -> id internal (identitas untuk COCO).
  for (let i = 5; i < hasil.length; i += 6) hasil[i] = peta.get(hasil[i] as number) as number;
  return hasil;
}

export interface OpsiMesin {
  model: string;
  /** Tinggi masukan model (mis. 448). */
  H: number;
  /** Lebar masukan model (bawaan 960). */
  W?: number;
  /** Jumlah thread intra-op ORT; 0/undefined = bawaan ORT. */
  intra?: number;
  conf?: number;
  /**
   * Kepala yang diharapkan. Kepala sebenarnya dikenali dari bentuk keluaran ([1,300,6] = e2e, [1,4+nc,N] = nms);
   * bila diisi dan berbeda, deteksi gagal dengan pesan jelas (salah pasang model/env).
   */
  kepala?: Kepala;
  /** Ambang IoU NMS untuk kepala mentah (bawaan 0,5 seperti predict Ultralytics). */
  iou?: number;
  /** Nama kelas dari env DETEKSI_KELAS (dipakai bila metadata ONNX tidak punya `names`). */
  kelasEnv?: string;
  /** Jalur model dipakai apa adanya (versi model unggahan); kepala dikenali dari bentuk keluaran. */
  jalurTetap?: boolean;
  /** Penyedia eksekusi diminta: 'cpu' (bawaan) atau 'dml' (DirectML, hanya Windows; jatuh ke cpu bila gagal). */
  provider?: ProviderOrt;
}

export type ProviderOrt = 'cpu' | 'dml';

/**
 * Baca env DETEKSI_PROVIDER (cpu|dml, bawaan cpu). Nilai tak sah -> cpu + `peringatan` (pemanggil yang mencatat log).
 */
export function providerDariEnv(nilai: string | undefined): {
  provider: ProviderOrt;
  peringatan?: string;
} {
  const v = nilai?.trim().toLowerCase();
  if (!v) return { provider: 'cpu' };
  if (v === 'cpu' || v === 'dml') return { provider: v };
  return {
    provider: 'cpu',
    peringatan: 'DETEKSI_PROVIDER tidak sah (harus cpu atau dml); dipakai cpu',
  };
}

/** Pesan galat ringkas tanpa jalur berkas (aturan galat aman proyek: tanpa jalur/URL di log). */
function galatAman(e: unknown, jalur: string): string {
  const m = e instanceof Error ? e.message : String(e);
  return m
    .split(jalur)
    .join('<model>')
    .replace(/[A-Za-z]:[\\/][^\s'"]*/g, '<jalur>')
    .slice(0, 200);
}

export interface HasilMesin {
  /** Datar: [x1,y1,x2,y2,skor,kelas, ...] dalam piksel frame asli. */
  dets: number[];
  pra: number;
  infer: number;
  pasca: number;
}

export interface TensorOrt {
  data: Float32Array;
  dims: readonly number[];
}
export interface SesiOrt {
  inputNames: string[];
  outputNames: string[];
  run(masukan: Record<string, unknown>): Promise<Record<string, TensorOrt>>;
  release?(): Promise<void>;
}
export interface ModulOrt {
  InferenceSession: { create(jalur: string, opsi: Record<string, unknown>): Promise<SesiOrt> };
  Tensor: new (tipe: string, data: Float32Array, dims: number[]) => unknown;
}

/**
 * ORT TIDAK melempar galat bila penyedia tak tersedia (ia diam-diam membuangnya dan memakai cpu), jadi 'dml' dianggap
 * aktif hanya bila Windows dan `DirectML.dll` ada di folder biner onnxruntime-node.
 */
export function dmlTersedia(platform: string = process.platform): boolean {
  if (platform !== 'win32') return false;
  try {
    const akar = dirname(createRequire(import.meta.url).resolve('onnxruntime-node/package.json'));
    const bin = join(akar, 'bin');
    for (const napi of readdirSync(bin)) {
      if (existsSync(join(bin, napi, 'win32', process.arch, 'DirectML.dll'))) return true;
    }
  } catch {
    /* anggap tak tersedia */
  }
  return false;
}

/**
 * Buat sesi ORT sesuai penyedia diminta. 'dml' dicoba dengan ['dml','cpu']; bila pembuatan sesi gagal, dibuat ulang
 * dengan ['cpu'] (log lewat `log`, tanpa jalur). Mengembalikan penyedia AKTUAL yang dipakai.
 */
export async function buatSesiDenganFallback(
  ort: ModulOrt,
  jalur: string,
  dasar: Record<string, unknown>,
  provider: ProviderOrt,
  log: (pesan: string) => void = (p) => console.warn(p),
  platform: string = process.platform,
  dmlAda: () => boolean = () => dmlTersedia(platform),
): Promise<{ sesi: SesiOrt; provider: ProviderOrt }> {
  if (provider === 'dml') {
    if (platform !== 'win32') {
      log(`[deteksi] provider dml hanya untuk Windows (platform ${platform}); dipakai cpu`);
    } else if (!dmlAda()) {
      log('[deteksi] DirectML.dll tidak ditemukan di onnxruntime-node; dipakai cpu');
    } else {
      try {
        const sesi = await ort.InferenceSession.create(jalur, {
          ...dasar,
          executionProviders: ['dml', 'cpu'],
          // Syarat DirectML: tanpa pola memori dan eksekusi berurutan.
          enableMemPattern: false,
          executionMode: 'sequential',
        });
        return { sesi, provider: 'dml' };
      } catch (e) {
        log(`[deteksi] sesi dml gagal dibuat, dipakai cpu: ${galatAman(e, jalur)}`);
      }
    }
  }
  const sesi = await ort.InferenceSession.create(jalur, { ...dasar, executionProviders: ['cpu'] });
  return { sesi, provider: 'cpu' };
}

export class MesinOrt {
  /** Penyedia AKTUAL setelah `muat()` (bisa 'cpu' walau 'dml' diminta). */
  provider: ProviderOrt = 'cpu';
  private sesi: SesiOrt | null = null;
  private masukan = new Float32Array(0);
  private tensor: unknown = null;
  private tabel: Tabel | null = null;
  private tabelKunci = '';
  private lb: Letterbox | null = null;
  private peta: PetaKelas | null = null;
  private namaMetadata: string[] | null = null;
  private readonly H: number;
  private readonly W: number;
  private readonly conf: number;

  constructor(
    private readonly o: OpsiMesin,
    private readonly muatOrt?: () => Promise<ModulOrt>,
  ) {
    this.H = o.H;
    this.W = o.W ?? 960;
    this.conf = o.conf ?? 0.1;
  }

  async muat(): Promise<{ msMuat: number }> {
    const t0 = performance.now();
    const ort: ModulOrt = this.muatOrt
      ? await this.muatOrt()
      : await (async () => {
          const m = (await import('onnxruntime-node')) as unknown as ModulOrt & {
            default?: ModulOrt;
          };
          return m.InferenceSession ? m : (m.default as ModulOrt);
        })();
    const opsi: Record<string, unknown> = { graphOptimizationLevel: 'all' };
    if (this.o.intra) opsi.intraOpNumThreads = this.o.intra;
    const dibuat = await buatSesiDenganFallback(
      ort,
      resolve(this.o.model),
      opsi,
      this.o.provider ?? 'cpu',
    );
    this.sesi = dibuat.sesi;
    this.provider = dibuat.provider;
    this.namaMetadata = namaDariBerkasOnnx(resolve(this.o.model));
    this.masukan = new Float32Array(3 * this.H * this.W);
    this.tensor = new ort.Tensor('float32', this.masukan, [1, 3, this.H, this.W]);
    return { msMuat: performance.now() - t0 };
  }

  async deteksi(rgb: Uint8Array, w: number, h: number): Promise<HasilMesin> {
    const sesi = this.sesi;
    if (!sesi) throw new Error('model belum dimuat');
    const t0 = performance.now();
    const kunci = `${w}x${h}`;
    if (this.tabelKunci !== kunci || !this.tabel || !this.lb) {
      this.lb = hitungLetterbox(w, h, this.H, this.W);
      this.tabel = bangunTabel(w, h, this.lb);
      this.tabelKunci = kunci;
    }
    praolah(rgb, w, h, this.lb, this.tabel, this.H, this.W, this.masukan);
    const t1 = performance.now();
    const hasil = await sesi.run({ [sesi.inputNames[0] as string]: this.tensor });
    const t2 = performance.now();
    const tensor = hasil[sesi.outputNames[0] as string] as TensorOrt;
    if (!this.peta && kenaliKepala(tensor.dims) === 'nms') {
      const hp = tentukanPeta((tensor.dims[1] as number) - 4, {
        metadata: this.namaMetadata,
        env: kelasDariEnv(this.o.kelasEnv),
      });
      this.peta = hp.peta;
      // Di worker thread: console (bukan logger pino proses utama). Sekali saja, hanya nama kelas model.
      if (hp.takDikenal.length)
        console.warn(`[deteksi] kelas model tak dikenal diabaikan: ${hp.takDikenal.join(', ')}`);
      if (hp.sumber !== 'coco')
        console.info(`[deteksi] kelas model dipetakan dari ${hp.sumber} (${hp.peta.size} kelas)`);
    }
    const dets = pascaolahKeluaran(tensor.data, tensor.dims, this.lb, w, h, {
      conf: this.conf,
      iou: this.o.iou,
      kepala: this.o.kepala,
      peta: this.peta ?? undefined,
    });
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
