/**
 * Pra-label (usulan kotak) untuk satu frame di UI label. Memakai model ONNX yang sama dengan live
 * (`modelAktif`), tetapi detektor sendiri (`DetektorWorker`, satu permintaan sekaligus) yang dimuat saat
 * dipakai dan ditutup setelah 2 menit menganggur. Hasil hanyalah usulan: TIDAK menulis berkas label apa pun.
 * Kelas dataset: motor 0, mobil 1, bus 2, truk 3, sepeda 4, becak 5, bentor 6 (id internal 3/2/5/7/1/100/101 dari
 * `kelas-model.ts`; model COCO hanya menghasilkan 4 kelas pertama); kelas lain dibuang. Model mengikuti model aktif
 * (`server/model/simpan.ts`): detektor ditutup dan dimuat ulang bila model aktif berganti. Ditolak `SERVER_SIBUK`
 * selama validasi/banding model memegang gerbang tugas berat.
 * Dependensi (detektor, dekode JPEG, cek live) disuntik supaya bisa dites tanpa model.
 */
import { readFileSync } from 'node:fs';
import { GalatCctv } from '../cctv/galat';
import { dimensiJpeg } from '../cctv/snapshot';
import type { Detektor } from '../deteksi/detektor';
import { jalurFfmpeg } from '../deteksi/ffmpeg';
import { detektorUntuk } from '../deteksi/pengelola-bawaan';
import { gerbangBerat, pesanGerbang } from '../deteksi/tugas-berat';
import { logger } from '../logger';
import { modelAktif } from '../model/simpan';

export const CONF_MIN = 0.05;
export const CONF_MAKS = 0.9;
export const CONF_BAWAAN = 0.25;
export const MENGANGGUR_MS = 2 * 60_000;
export const PANTAU_LIVE_MS = 5000;
export const BATAS_DEKODE_MS = 15_000;

/** id internal kelas (COCO/fine-tune) -> kelas dataset. */
const KE_DATASET: Readonly<Record<number, number>> = {
  3: 0,
  2: 1,
  5: 2,
  7: 3,
  1: 4,
  100: 5,
  101: 6,
};

export interface KotakUsulan {
  kelas: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
  skor: number;
}

export interface Rgb {
  rgb: Uint8Array;
  lebar: number;
  tinggi: number;
}

export interface DepPralabel {
  fabrikDetektor(): Detektor;
  /** JPEG -> rgb24; melempar GalatCctv(503, 'FFMPEG_TIDAK_ADA') bila ffmpeg tidak bisa jalan. */
  dekode(jalur: string): Promise<Rgb>;
  /** true bila sesi live sedang berjalan. */
  liveAktif(): boolean;
  /** id model aktif; bila berubah, detektor yang dimuat ditutup dan dimuat ulang. Tidak ada = tidak dicek. */
  idModel?(): string;
  /** true bila gerbang tugas berat (validasi/banding model) dipegang. */
  gerbangDipegang?(): boolean;
  menganggurMs?: number;
  /** Selang pemeriksaan live selama detektor hidup (bawaan 5 detik). */
  pantauLiveMs?: number;
  log?(pesan: string, meta?: Record<string, unknown>): void;
}

const jepit = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const bulat6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** Murni: deteksi datar [x1,y1,x2,y2,skor,kelas,...] piksel -> kotak YOLO ternormalisasi (dijepit 0-1, w/h > 0). */
export function petakanDeteksi(
  dets: readonly number[],
  lebar: number,
  tinggi: number,
  conf: number,
): KotakUsulan[] {
  const hasil: KotakUsulan[] = [];
  for (let i = 0; i + 5 < dets.length; i += 6) {
    const [x1, y1, x2, y2, skor, kls] = dets.slice(i, i + 6) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const kelas = KE_DATASET[kls];
    if (kelas === undefined || !(skor >= conf)) continue;
    if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
    const a = jepit(Math.min(x1, x2) / lebar, 0, 1);
    const b = jepit(Math.min(y1, y2) / tinggi, 0, 1);
    const c = jepit(Math.max(x1, x2) / lebar, 0, 1);
    const d = jepit(Math.max(y1, y2) / tinggi, 0, 1);
    const w = c - a;
    const h = d - b;
    if (!(w > 0 && h > 0)) continue;
    hasil.push({
      kelas,
      cx: bulat6(a + w / 2),
      cy: bulat6(b + h / 2),
      w: bulat6(w),
      h: bulat6(h),
      skor: Math.round(skor * 1e4) / 1e4,
    });
  }
  return hasil;
}

export function confSah(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= CONF_MIN && v <= CONF_MAKS;
}

export class Pralabel {
  private detektor: Detektor | null = null;
  private sibuk = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pantau: ReturnType<typeof setInterval> | null = null;
  private tutupSetelahSelesai = false;
  private idDimuat: string | null = null;

  constructor(private readonly dep: DepPralabel) {}

  get berjalan(): boolean {
    return this.sibuk;
  }

  /** Usulan kotak untuk satu gambar (jalur sudah divalidasi pemanggil). */
  async usulkan(jalur: string, conf: number): Promise<{ kotak: KotakUsulan[]; inferMs: number }> {
    if (this.dep.liveAktif())
      throw new GalatCctv(
        409,
        'LIVE_AKTIF',
        'Sesi live sedang berjalan. Hentikan live dulu untuk memakai pra-label.',
      );
    if (this.dep.gerbangDipegang?.()) throw new GalatCctv(409, 'SERVER_SIBUK', pesanGerbang());
    if (this.sibuk)
      throw new GalatCctv(409, 'PRALABEL_SIBUK', 'Pra-label lain sedang berjalan. Coba lagi.');
    this.sibuk = true;
    this.hentikanTimer();
    try {
      const gambar = await this.dep.dekode(jalur);
      const det = await this.siapkan();
      let h: Awaited<ReturnType<Detektor['deteksi']>>;
      try {
        h = await det.deteksi(gambar.rgb, gambar.lebar, gambar.tinggi);
      } catch (e) {
        await this.tutup(); // worker mungkin rusak: muat ulang pada permintaan berikut
        throw new GalatCctv(
          500,
          'PRALABEL_GAGAL',
          `Pra-label gagal (${e instanceof Error ? e.message.slice(0, 80) : 'galat'}).`,
        );
      }
      return {
        kotak: petakanDeteksi(h.dets, gambar.lebar, gambar.tinggi, conf),
        inferMs: Math.round(h.inferMs),
      };
    } finally {
      this.sibuk = false;
      if (this.tutupSetelahSelesai || this.dep.liveAktif()) await this.tutup();
      else this.jadwalkanTutup();
    }
  }

  private async siapkan(): Promise<Detektor> {
    const id = this.dep.idModel?.() ?? null;
    if (this.detektor && id !== this.idDimuat) await this.tutup(); // model aktif berganti
    if (this.detektor) return this.detektor;
    const d = this.dep.fabrikDetektor();
    try {
      await d.muat();
    } catch (e) {
      await d.tutup().catch(() => {});
      const pesan = e instanceof Error ? e.message : '';
      if (/model tidak ada/i.test(pesan))
        throw new GalatCctv(503, 'MODEL_TIDAK_ADA', 'Model deteksi tidak ditemukan di server.');
      this.dep.log?.('latih: pra-label gagal memuat model', { galat: pesan.slice(0, 120) });
      throw new GalatCctv(503, 'MODEL_TIDAK_ADA', 'Model deteksi tidak bisa dimuat di server.');
    }
    this.detektor = d;
    this.idDimuat = id;
    this.mulaiPantau();
    return d;
  }

  /** Selama detektor hidup, tutup bila live menyala (live memakai CPU dan modelnya sendiri). */
  private mulaiPantau() {
    this.hentikanPantau();
    this.pantau = setInterval(() => {
      if (!this.detektor || !this.dep.liveAktif()) return;
      if (this.sibuk) this.tutupSetelahSelesai = true;
      else void this.tutup();
    }, this.dep.pantauLiveMs ?? PANTAU_LIVE_MS);
    (this.pantau as unknown as { unref?: () => void }).unref?.();
  }

  private hentikanPantau() {
    if (this.pantau) clearInterval(this.pantau);
    this.pantau = null;
  }

  private hentikanTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private jadwalkanTutup() {
    this.hentikanTimer();
    if (!this.detektor) return;
    this.timer = setTimeout(() => {
      if (!this.sibuk) void this.tutup();
    }, this.dep.menganggurMs ?? MENGANGGUR_MS);
    (this.timer as unknown as { unref?: () => void }).unref?.();
  }

  async tutup(): Promise<void> {
    this.hentikanTimer();
    this.hentikanPantau();
    this.tutupSetelahSelesai = false;
    const d = this.detektor;
    this.detektor = null;
    if (d) await d.tutup().catch(() => {});
  }
}

export interface ProsesDekode {
  stdout: ReadableStream | null;
  exited: Promise<number>;
  kill(): void;
}

/**
 * JPEG -> rgb24 lewat ffmpeg; ukuran dari header JPEG (`dimensiJpeg`). Proses dibunuh bila lewat batas waktu
 * (bawaan 15 detik), keluaran tak cocok, atau pembacaan gagal, supaya pra-label tidak pernah macet.
 */
export async function dekodeFfmpeg(
  jalur: string,
  o: { batasMs?: number; spawn?: (args: string[]) => ProsesDekode } = {},
): Promise<Rgb> {
  let dim: { lebar: number; tinggi: number } | null = null;
  try {
    dim = dimensiJpeg(readFileSync(jalur));
  } catch {
    dim = null;
  }
  if (!dim) throw new GalatCctv(500, 'PRALABEL_GAGAL', 'Gambar frame tidak terbaca.');
  const args = [
    jalurFfmpeg(),
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-noautorotate',
    '-i',
    jalur,
    '-frames:v',
    '1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    'pipe:1',
  ];
  let proses: ProsesDekode;
  try {
    proses = o.spawn
      ? o.spawn(args)
      : (Bun.spawn(args, {
          stdin: 'ignore',
          stdout: 'pipe',
          stderr: 'ignore',
        }) as unknown as ProsesDekode);
  } catch {
    throw new GalatCctv(503, 'FFMPEG_TIDAK_ADA', 'ffmpeg tidak bisa dijalankan di server.');
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const habis = new Promise<never>((_, tolak) => {
    timer = setTimeout(
      () => tolak(new GalatCctv(500, 'PRALABEL_GAGAL', 'Dekode gambar melewati batas waktu.')),
      o.batasMs ?? BATAS_DEKODE_MS,
    );
  });
  habis.catch(() => {});
  try {
    const data = await Promise.race([
      (async () => {
        const d = new Uint8Array(await new Response(proses.stdout as ReadableStream).arrayBuffer());
        await proses.exited;
        return d;
      })(),
      habis,
    ]);
    if (data.length !== dim.lebar * dim.tinggi * 3)
      throw new GalatCctv(500, 'PRALABEL_GAGAL', 'Gambar frame gagal didekode.');
    return { rgb: data, lebar: dim.lebar, tinggi: dim.tinggi };
  } catch (e) {
    if (e instanceof GalatCctv) throw e;
    throw new GalatCctv(500, 'PRALABEL_GAGAL', 'Gambar frame gagal didekode.');
  } finally {
    clearTimeout(timer);
    try {
      proses.kill(); // aman bila sudah selesai
    } catch {
      // sudah mati
    }
  }
}

function threadPralabel(): number {
  const n = Number(process.env.PRALABEL_THREAD?.trim());
  return Number.isFinite(n) && n >= 1 && n <= 64 ? Math.round(n) : 4;
}

type G = typeof globalThis & { __pralabel?: Pralabel };
const g = globalThis as G;

/** Singleton proses (satu pra-label sekaligus). */
export function pralabelBawaan(): Pralabel {
  g.__pralabel ??= new Pralabel({
    fabrikDetektor: () => detektorUntuk(modelAktif(), threadPralabel(), CONF_MIN),
    idModel: () => modelAktif().id,
    gerbangDipegang: () => gerbangBerat() !== null,
    dekode: dekodeFfmpeg,
    liveAktif: () => {
      const l = (globalThis as { __pengelolaLive?: { aktif: unknown } | null }).__pengelolaLive;
      return Boolean(l?.aktif);
    },
    log: (p, m) => logger.info(m ?? {}, p),
  });
  return g.__pralabel;
}

export function gantiPralabel(p: Pralabel | null): void {
  g.__pralabel = p ?? undefined;
}
