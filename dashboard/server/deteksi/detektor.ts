/**
 * Detektor: antarmuka kecil (diganti palsu di tes) dan implementasi worker thread Bun yang memuat model ONNX
 * sekali. Frame disalin ke worker (frame asli tetap dipakai pengodean JPEG dan antrean piksel di sisi utama).
 *
 * Kepala model dipilih lewat env `DETEKSI_KEPALA` (`nms` bawaan = kepala mentah + NMS TypeScript, setara `.pt`;
 * `e2e` = kepala bebas-NMS lama). Bila `DETEKSI_MODEL` tidak diisi, jalur model bawaan disesuaikan:
 * `<nama>.onnx` (e2e) <-> `<nama>-nms.onnx` (nms). Bila `DETEKSI_MODEL` diisi, jalur dipakai apa adanya dan kepala
 * dikenali dari bentuk keluaran (dicocokkan dengan `DETEKSI_KEPALA` hanya bila env itu juga diisi).
 */
import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import type { OpsiMesin, ProviderOrt } from './mesin-ort';
import { providerDariEnv } from './mesin-ort';
import { jalurModelKepala, kepalaDariEnv } from './nms';
import type { PesanDariPekerja, PesanKePekerja } from './pekerja-ort';
import { ukurAktif } from './ukur';

/** Terapkan pilihan kepala dari env ke opsi mesin (murni; diuji tanpa model). */
export function sesuaikanKepala(
  opsi: OpsiMesin,
  env: Readonly<Record<string, string | undefined>>,
): OpsiMesin {
  const adaKepala = Boolean(env.DETEKSI_KEPALA?.trim());
  // `opsi.jalurTetap` (model versi unggahan): jalur apa adanya, kepala dikenali dari bentuk keluaran.
  const provider = opsi.provider ?? providerDariEnv(env.DETEKSI_PROVIDER).provider;
  if (opsi.jalurTetap) return { ...opsi, provider, kelasEnv: opsi.kelasEnv ?? env.DETEKSI_KELAS };
  const jalurTetap = Boolean(env.DETEKSI_MODEL?.trim());
  const kepala = opsi.kepala ?? kepalaDariEnv(env.DETEKSI_KEPALA);
  return {
    ...opsi,
    provider,
    kelasEnv: opsi.kelasEnv ?? env.DETEKSI_KELAS,
    kepala: opsi.kepala ?? (jalurTetap && !adaKepala ? undefined : kepala),
    model: jalurModelKepala(opsi.model, kepala, jalurTetap),
  };
}

export interface HasilDetektor {
  /** Datar [x1,y1,x2,y2,skor,kelas, ...] dalam piksel frame. */
  dets: number[];
  inferMs: number;
  /** Hanya untuk pengukuran (DETEKSI_UKUR): praolah dan pascaolah (NMS) di Worker, ms. Opsional. */
  praMs?: number;
  pascaMs?: number;
  /** Hanya pengukuran: lama menunggu giliran di kolam bersama (diisi detektor-bersama), ms. */
  antreMs?: number;
  /** Hanya pengukuran: salinan frame + postMessage ke Worker (sinkron di thread utama), ms. */
  kirimMs?: number;
}

export interface Detektor {
  muat(): Promise<void>;
  deteksi(rgb: Uint8Array, lebar: number, tinggi: number): Promise<HasilDetektor>;
  tutup(): Promise<void>;
  /** Penyedia AKTUAL setelah `muat()` (opsional; hanya untuk ditampilkan ke super-admin). */
  readonly provider?: ProviderOrt;
}

export type FabrikDetektor = () => Detektor;

const BATAS_MUAT_MS = 60_000;
const BATAS_FRAME_MS = 30_000;

export class DetektorWorker implements Detektor {
  private worker: Worker | null = null;
  private seq = 0;
  private menunggu: {
    seq: number;
    resolve: (h: HasilDetektor) => void;
    reject: (e: Error) => void;
    timer: ReturnType<typeof setTimeout>;
    kirimMs?: number;
  } | null = null;
  /** Penyedia AKTUAL dari pesan `siap` Worker. */
  provider: ProviderOrt | undefined;
  private siap: { resolve: () => void; reject: (e: Error) => void } | null = null;

  constructor(private readonly opsi: OpsiMesin) {}

  private kirim(m: PesanKePekerja): void {
    this.worker?.postMessage(m);
  }

  async muat(): Promise<void> {
    const opsi = sesuaikanKepala(this.opsi, process.env);
    const { peringatan } = providerDariEnv(process.env.DETEKSI_PROVIDER);
    if (peringatan) console.warn(`[deteksi] ${peringatan}`);
    if (!existsSync(opsi.model))
      throw new Error(
        `model tidak ada: ${basename(opsi.model)} (kepala ${opsi.kepala ?? 'otomatis'}; ekspor dengan tools/python/ekspor_onnx.py --kepala nms, atau DETEKSI_KEPALA=e2e)`,
      );
    const w = new Worker(new URL('./pekerja-ort.ts', import.meta.url).href);
    this.worker = w;
    w.onmessage = (e: MessageEvent<PesanDariPekerja>) => this.terima(e.data);
    w.onerror = (e) => {
      // Worker DML mati saat berjalan: S0 hanya mencatat log (kolam ulang di CPU = S4).
      if (this.provider === 'dml') console.warn('[deteksi] worker dml mati');
      this.putus(new Error(`worker deteksi mati: ${String(e.message ?? e)}`));
    };
    const siap = new Promise<void>((resolve, reject) => {
      this.siap = { resolve, reject };
    });
    const timer = setTimeout(
      () => this.siap?.reject(new Error('model tidak termuat dalam batas waktu')),
      BATAS_MUAT_MS,
    );
    this.kirim({ t: 'init', opsi });
    try {
      await siap;
    } finally {
      clearTimeout(timer);
    }
  }

  private terima(m: PesanDariPekerja): void {
    if (m.t === 'siap') {
      this.provider = m.provider;
      this.siap?.resolve();
      this.siap = null;
    } else if (m.t === 'hasil') {
      const p = this.menunggu;
      if (p && p.seq === m.seq) {
        clearTimeout(p.timer);
        this.menunggu = null;
        const hasil: HasilDetektor = {
          dets: m.dets,
          inferMs: m.infer,
          praMs: m.pra,
          pascaMs: m.pasca,
        };
        if (p.kirimMs !== undefined) hasil.kirimMs = p.kirimMs;
        p.resolve(hasil);
      }
    } else if (m.t === 'galat') {
      const e = new Error(m.pesan);
      if (this.siap) {
        this.siap.reject(e);
        this.siap = null;
      } else if (this.menunggu && (m.seq === undefined || m.seq === this.menunggu.seq)) {
        const p = this.menunggu;
        clearTimeout(p.timer);
        this.menunggu = null;
        p.reject(e);
      }
    }
  }

  private putus(e: Error): void {
    this.siap?.reject(e);
    this.siap = null;
    if (this.menunggu) {
      clearTimeout(this.menunggu.timer);
      this.menunggu.reject(e);
      this.menunggu = null;
    }
  }

  deteksi(rgb: Uint8Array, lebar: number, tinggi: number): Promise<HasilDetektor> {
    if (!this.worker) return Promise.reject(new Error('detektor belum dimuat'));
    if (this.menunggu) return Promise.reject(new Error('deteksi sebelumnya belum selesai'));
    const seq = ++this.seq;
    return new Promise<HasilDetektor>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.menunggu = null;
        reject(new Error('deteksi melewati batas waktu'));
      }, BATAS_FRAME_MS);
      this.menunggu = { seq, resolve, reject, timer };
      const t0 = ukurAktif() ? performance.now() : 0;
      const salinan = rgb.slice().buffer as ArrayBuffer;
      this.worker?.postMessage({ t: 'frame', seq, w: lebar, h: tinggi, data: salinan }, [salinan]);
      if (t0) this.menunggu.kirimMs = performance.now() - t0;
    });
  }

  async tutup(): Promise<void> {
    const w = this.worker;
    this.worker = null;
    this.putus(new Error('detektor ditutup'));
    if (!w) return;
    w.postMessage({ t: 'tutup' } satisfies PesanKePekerja);
    await new Promise((r) => setTimeout(r, 50));
    w.terminate();
  }
}
