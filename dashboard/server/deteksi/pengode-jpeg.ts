/**
 * Pengode JPEG untuk tampilan live: SATU proses ffmpeg persisten yang membaca frame rgb24 mentah dari stdin dan
 * mengeluarkan MJPEG ke stdout (tanpa sambungan jaringan kedua ke CCTV, tanpa menulis disk). Area privasi
 * ditutup hitam oleh filter `drawbox` di dalam ffmpeg yang sama, SEBELUM gambar keluar. Permintaan-jawaban
 * serial: satu frame masuk, satu JPEG keluar.
 */
import { jalurFfmpeg } from './ffmpeg';

export interface PengodeJpeg {
  kode(rgb: Uint8Array): Promise<Uint8Array>;
  tutup(): void;
}

export interface OpsiPengode {
  lebar: number;
  tinggi: number;
  /** Filter ffmpeg (mis. dari `filterPrivasi`), atau null. */
  filter: string | null;
  /** Kualitas ffmpeg `-q:v` (2 terbaik ... 31 terburuk). */
  kualitas?: number;
  ffmpeg?: string;
  batasWaktuMs?: number;
}

export type FabrikPengode = (o: OpsiPengode) => PengodeJpeg;

export function argsPengode(o: OpsiPengode): string[] {
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    '-s',
    `${o.lebar}x${o.tinggi}`,
    '-framerate',
    '30',
    '-i',
    'pipe:0',
    ...(o.filter ? ['-vf', o.filter] : []),
    '-fps_mode',
    'passthrough',
    // PENTING: kualitas lewat -qmin/-qmax (setara -q:v, ukuran JPEG sama), BUKAN -q:v atau -pix_fmt:
    // keduanya membuat ffmpeg menahan SATU frame (keluaran baru muncul setelah frame berikutnya masuk),
    // sehingga permintaan-jawaban satu frame menggantung. Konversi ke yuvj420p dilakukan otomatis oleh encoder.
    '-qmin',
    String(o.kualitas ?? 5),
    '-qmax',
    String(o.kualitas ?? 5),
    '-c:v',
    'mjpeg',
    '-f',
    'image2pipe',
    'pipe:1',
  ];
}

/** Pemisah JPEG dari aliran byte: SOI (FFD8) sampai EOI pertama (FFD9). Data entropi JPEG tidak berisi FFD9. */
export class PemecahJpeg {
  private buf = new Uint8Array(0);

  push(potongan: Uint8Array): Uint8Array[] {
    const gabung = new Uint8Array(this.buf.length + potongan.length);
    gabung.set(this.buf, 0);
    gabung.set(potongan, this.buf.length);
    this.buf = gabung;
    const hasil: Uint8Array[] = [];
    while (true) {
      let mulai = -1;
      for (let i = 0; i + 1 < this.buf.length; i++) {
        if (this.buf[i] === 0xff && this.buf[i + 1] === 0xd8) {
          mulai = i;
          break;
        }
      }
      if (mulai < 0) {
        this.buf = this.buf.slice(Math.max(0, this.buf.length - 1));
        break;
      }
      let akhir = -1;
      for (let i = mulai + 2; i + 1 < this.buf.length; i++) {
        if (this.buf[i] === 0xff && this.buf[i + 1] === 0xd9) {
          akhir = i + 2;
          break;
        }
      }
      if (akhir < 0) {
        this.buf = this.buf.slice(mulai);
        break;
      }
      hasil.push(this.buf.slice(mulai, akhir));
      this.buf = this.buf.slice(akhir);
    }
    return hasil;
  }
}

class PengodeFfmpeg implements PengodeJpeg {
  private readonly proses: ReturnType<typeof Bun.spawn>;
  private readonly pemecah = new PemecahJpeg();
  private antrean: Uint8Array[] = [];
  private menunggu: { resolve: (j: Uint8Array) => void; reject: (e: Error) => void } | null = null;
  private mati: Error | null = null;
  private rantai: Promise<unknown> = Promise.resolve();
  private readonly ukuranFrame: number;
  private readonly batasMs: number;

  constructor(o: OpsiPengode) {
    this.ukuranFrame = o.lebar * o.tinggi * 3;
    this.batasMs = o.batasWaktuMs ?? 10_000;
    this.proses = Bun.spawn([o.ffmpeg ?? jalurFfmpeg(), ...argsPengode(o)], {
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'ignore',
    });
    void this.baca();
    void this.proses.exited.then((kode) =>
      this.gagal(new Error(`pengode JPEG berhenti (kode ${kode})`)),
    );
  }

  private async baca(): Promise<void> {
    try {
      const out = this.proses.stdout as ReadableStream<Uint8Array>;
      for await (const c of out) {
        for (const j of this.pemecah.push(c)) {
          if (this.menunggu) {
            const m = this.menunggu;
            this.menunggu = null;
            m.resolve(j);
          } else {
            this.antrean.push(j);
            if (this.antrean.length > 2) this.antrean.shift();
          }
        }
      }
    } catch (e) {
      this.gagal(e instanceof Error ? e : new Error(String(e)));
    }
  }

  private gagal(e: Error): void {
    if (!this.mati) this.mati = e;
    const m = this.menunggu;
    this.menunggu = null;
    m?.reject(this.mati);
  }

  kode(rgb: Uint8Array): Promise<Uint8Array> {
    const kerja = this.rantai.then(() => this.kodeSatu(rgb));
    this.rantai = kerja.catch(() => {});
    return kerja;
  }

  private async kodeSatu(rgb: Uint8Array): Promise<Uint8Array> {
    if (this.mati) throw this.mati;
    if (rgb.length !== this.ukuranFrame) throw new Error('ukuran frame tidak sesuai pengode JPEG');
    this.antrean = [];
    const jawab = new Promise<Uint8Array>((resolve, reject) => {
      this.menunggu = { resolve, reject };
    });
    jawab.catch(() => {}); // galat sebelum `await jawab` tidak boleh menjadi penolakan tak tertangani
    const timer = setTimeout(() => {
      this.gagal(new Error('pengode JPEG melewati batas waktu'));
      this.tutup();
    }, this.batasMs);
    try {
      const stdin = this.proses.stdin as unknown as {
        write(d: Uint8Array): number;
        flush(): number | Promise<number>;
      };
      stdin.write(rgb);
      await stdin.flush();
      return await jawab;
    } finally {
      clearTimeout(timer);
    }
  }

  tutup(): void {
    this.gagal(new Error('pengode JPEG ditutup'));
    try {
      (this.proses.stdin as unknown as { end(): void }).end();
    } catch {
      /* sudah tertutup */
    }
    try {
      this.proses.kill();
    } catch {
      /* sudah mati */
    }
  }
}

export const fabrikPengodeFfmpeg: FabrikPengode = (o) => new PengodeFfmpeg(o);
