// Adapter umum: ffmpeg sebagai proses anak -> frame rgb24 mentah. Dipakai oleh berkas.ts dan hls.ts.
import { argsHeaderFfmpeg } from '../cctv/header-sumber';
import { klasifikasiGalat } from '../log/format';
import { type KodekVideo, kodekDariStderr } from './fmp4';
import {
  AntreanBingkai,
  bangunArgsFfmpeg,
  type FrameMentah,
  type InfoSumber,
  jedaSambungSebab,
  type KebijakanSambung,
  type OpsiArgs,
  PemecahFrame,
  pacingHlsAktif,
  parseUkuranStderr,
  pilihModePacing,
  SAMBUNG_BAWAAN,
  type StatusSumber,
  type SumberVideo,
  sembunyikanKredensial,
  type UkuranProbe,
} from './sumber';

/** Proses anak minimal yang dibutuhkan adapter (diganti palsu di tes). */
export interface ProsesAnak {
  stdout: ReadableStream<Uint8Array>;
  stderr: ReadableStream<Uint8Array> | null;
  exited: Promise<number>;
  kill(): void;
}
export type Pemijah = (biner: string, args: string[]) => ProsesAnak;

export const pemijahBun: Pemijah = (biner, args) => {
  const p = Bun.spawn([biner, ...args], { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
  return { stdout: p.stdout, stderr: p.stderr, exited: p.exited, kill: () => p.kill() };
};

export function jalurFfmpeg(): string {
  return process.env.FFMPEG_PATH?.trim() || 'ffmpeg';
}

const cacheModePacing = new Map<string, 're' | 'readrate'>();

/** Deteksi sekali per biner lewat `-version` (di-cache); gagal = `-re`. */
export async function modePacingHls(biner: string, pemijah: Pemijah): Promise<'re' | 'readrate'> {
  const ada = cacheModePacing.get(biner);
  if (ada) return ada;
  let teks: string | null = null;
  try {
    const p = pemijah(biner, ['-version']);
    teks = await bacaSemua(p.stdout, 4000);
    await p.exited;
  } catch {
    teks = null;
  }
  const mode = pilihModePacing(teks);
  cacheModePacing.set(biner, mode);
  return mode;
}

async function bacaSemua(s: ReadableStream<Uint8Array> | null, maksByte = 64_000): Promise<string> {
  if (!s) return '';
  const bagian: string[] = [];
  const dec = new TextDecoder();
  let total = 0;
  for await (const c of s) {
    if (total < maksByte) bagian.push(dec.decode(c, { stream: true }));
    total += c.length;
  }
  return bagian.join('');
}

type OpsiProbe = {
  ffmpeg?: string;
  pemijah?: Pemijah;
  timeoutMs?: number;
  hls?: boolean;
  /** Id kamera: header Referer/Origin per sumber (hanya HLS). */
  kameraId?: string;
};

export async function probeStderr(sumber: string, opsi: OpsiProbe): Promise<string> {
  const biner = opsi.ffmpeg ?? jalurFfmpeg();
  const args = ['-hide_banner', '-nostdin'];
  if (opsi.hls) {
    args.push('-protocol_whitelist', 'http,https,tcp,tls,crypto', '-rw_timeout', '10000000');
    args.push(...argsHeaderFfmpeg(opsi.kameraId));
  }
  args.push('-i', sumber);
  const p = (opsi.pemijah ?? pemijahBun)(biner, args);
  const timer = setTimeout(() => p.kill(), opsi.timeoutMs ?? 20_000);
  try {
    const [, err] = await Promise.all([bacaSemua(p.stdout), bacaSemua(p.stderr)]);
    await p.exited;
    return err;
  } finally {
    clearTimeout(timer);
  }
}

/** Ukuran dan fps lewat `ffmpeg -i`. Melempar galat tersamar bila tak terbaca. */
export async function probeUkuran(sumber: string, opsi: OpsiProbe = {}): Promise<UkuranProbe> {
  const err = await probeStderr(sumber, opsi);
  const hasil = parseUkuranStderr(err);
  if (!hasil)
    throw new Error(
      `ukuran video tidak terbaca: ${sembunyikanKredensial(err.slice(-200), [sumber])}`,
    );
  return hasil;
}

/** Ukuran, fps (deklarasi), dan kodek lewat `ffmpeg -i`. Melempar galat tersamar bila tak terbaca. */
export async function probeSumber(
  sumber: string,
  opsi: OpsiProbe = {},
): Promise<UkuranProbe & { kodek: KodekVideo | null }> {
  const err = await probeStderr(sumber, opsi);
  const hasil = parseUkuranStderr(err);
  if (!hasil)
    throw new Error(
      `ukuran video tidak terbaca: ${sembunyikanKredensial(err.slice(-200), [sumber])}`,
    );
  return { ...hasil, kodek: kodekDariStderr(err) };
}

export interface OpsiSumberFfmpeg extends Omit<OpsiArgs, 'sumber'> {
  sumber: string;
  /** Nama untuk log/galat (JANGAN URL). */
  label: string;
  ffmpeg?: string;
  pemijah?: Pemijah;
  /** Isi bila ukuran sudah diketahui (lewati probe). */
  lebar?: number;
  tinggi?: number;
  fps?: number;
  /** 'terbaru' = buang frame lama bila konsumen lambat; 'berurutan' = tahan ffmpeg (berkas). */
  kebijakan?: 'terbaru' | 'berurutan';
  kapasitas?: number;
  sambung?: KebijakanSambung;
  /** Sambung ulang saat ffmpeg selesai/mati (HLS: ya; berkas: tidak). */
  sambungUlang: boolean;
  tidur?: (ms: number) => Promise<void>;
  /** Jam dinding (ms), bisa diganti di tes. */
  sekarang?: () => number;
}

export class SumberFfmpeg implements SumberVideo {
  private readonly o: OpsiSumberFfmpeg;
  private statusSaatIni: StatusSumber = 'baru';
  private lebar = 0;
  private tinggi = 0;
  private fps: number | null = null;
  private sambungUlangKe = 0;
  private tertinggalMs = 0;
  private galat: string | null = null;
  private ditutup = false;
  private antrean: AntreanBingkai;
  private proses: ProsesAnak | null = null;
  private pembaca: Promise<void> | null = null;
  private seq = 0;
  private wakeTidur: (() => void) | null = null;

  constructor(opsi: OpsiSumberFfmpeg) {
    this.o = opsi;
    this.antrean = new AntreanBingkai(opsi.kapasitas ?? 2, opsi.kebijakan ?? 'terbaru');
    if (opsi.lebar && opsi.tinggi) {
      this.lebar = opsi.lebar;
      this.tinggi = opsi.tinggi;
    }
    this.fps = opsi.fps ?? null;
  }

  get info(): InfoSumber {
    return {
      label: this.o.label,
      status: this.statusSaatIni,
      lebar: this.lebar,
      tinggi: this.tinggi,
      fps: this.fps,
      dibuang: this.antrean.dibuang,
      sambungUlang: this.sambungUlangKe,
      tertinggalMs: this.tertinggalMs,
      galatTerakhir: this.galat,
    };
  }

  async buka(): Promise<void> {
    if (this.pembaca) return;
    if (!this.lebar || !this.tinggi) {
      const p = await probeUkuran(this.o.sumber, {
        ffmpeg: this.o.ffmpeg,
        kameraId: this.o.kameraId,
        pemijah: this.o.pemijah,
        hls: this.o.jenis === 'hls',
      });
      this.lebar = p.lebar;
      this.tinggi = p.tinggi;
      this.fps = this.fps ?? p.fps;
    }
    this.statusSaatIni = 'menyambung';
    this.pembaca = this.jalankan();
  }

  pasangPantauMasuk(cb: ((diterimaMs: number) => void) | null): void {
    this.antrean.pantauMasuk = cb;
  }

  async *bingkai(): AsyncIterable<FrameMentah> {
    if (!this.pembaca) await this.buka();
    while (true) {
      const f = await this.antrean.ambil();
      if (!f) return;
      this.tertinggalMs = (this.o.sekarang ?? Date.now)() - f.diterimaMs;
      yield f;
    }
  }

  async tutup(): Promise<void> {
    this.ditutup = true;
    this.statusSaatIni = 'ditutup';
    this.proses?.kill();
    this.wakeTidur?.();
    this.antrean.tutup();
    await this.pembaca?.catch(() => {});
  }

  private async jalankan(): Promise<void> {
    const kebijakan = this.o.sambung ?? SAMBUNG_BAWAAN;
    const tidur =
      this.o.tidur ??
      ((ms) =>
        new Promise<void>((r) => {
          const t = setTimeout(r, ms);
          this.wakeTidur = () => {
            clearTimeout(t);
            r();
          };
        }));
    const sekarang = this.o.sekarang ?? Date.now;
    const ukuranFrame = this.lebar * this.tinggi * 3;
    const biner = this.o.ffmpeg ?? jalurFfmpeg();
    const pemijah = this.o.pemijah ?? pemijahBun;
    const pacingHls =
      this.o.jenis === 'hls' && pacingHlsAktif() ? await modePacingHls(biner, pemijah) : undefined;
    const args = bangunArgsFfmpeg({ ...this.o, pacingHls });
    const stride = this.o.jenis === 'berkas' ? (this.o.stride ?? 1) : 1;
    const t0 = sekarang();
    let gagalBeruntun = 0;
    let beruntun403 = 0;

    while (!this.ditutup) {
      this.statusSaatIni = 'menyambung';
      const pemecah = new PemecahFrame(ukuranFrame);
      let adaFrame = false;
      let kode = -1;
      this.galat = null; // galat putaran lalu tidak boleh dihitung lagi (mis. 403 lama pada putaran tanpa stderr)
      let stderrTxt = '';
      try {
        const p = pemijah(biner, args);
        this.proses = p;
        const errTask = bacaSemua(p.stderr, 4000).then((t) => {
          stderrTxt = t;
        });
        for await (const potongan of p.stdout) {
          if (this.ditutup) break;
          for (const data of pemecah.push(potongan)) {
            if (!adaFrame) {
              adaFrame = true;
              gagalBeruntun = 0;
              this.statusSaatIni = 'berjalan';
            }
            const diterima = sekarang();
            const detikDinding = (diterima - t0) / 1000;
            const seq = this.seq++;
            const pts =
              this.o.jenis === 'berkas' && this.fps ? (seq * stride) / this.fps : detikDinding;
            if (this.o.kebijakan === 'berurutan') await this.antrean.tungguRuang();
            this.antrean.push({
              pts,
              lebar: this.lebar,
              tinggi: this.tinggi,
              data,
              seq,
              diterimaMs: diterima,
            });
          }
        }
        kode = await p.exited;
        await errTask;
      } catch (e) {
        this.galat = sembunyikanKredensial(e instanceof Error ? e.message : String(e), [
          this.o.sumber,
        ]);
      }
      if (this.ditutup) break;
      if (stderrTxt.trim())
        this.galat = sembunyikanKredensial(stderrTxt.trim().slice(-300), [this.o.sumber]);
      if (!this.o.sambungUlang) {
        this.statusSaatIni = kode === 0 ? 'selesai' : 'putus';
        break;
      }
      if (!adaFrame) gagalBeruntun++;
      beruntun403 =
        !adaFrame && klasifikasiGalat(this.galat ?? '').jenis === 'http-403' ? beruntun403 + 1 : 0;
      if (gagalBeruntun >= kebijakan.maksPercobaan) {
        this.statusSaatIni = 'putus';
        break;
      }
      this.sambungUlangKe++;
      await tidur(jedaSambungSebab(Math.max(1, gagalBeruntun), kebijakan, beruntun403));
    }
    this.antrean.tutup();
  }
}
