// Antarmuka SumberVideo + logika murni (tanpa ffmpeg, tanpa Bun/Node API) yang bisa diuji sendiri.
import { argsHeaderFfmpeg } from '../cctv/header-sumber';

export type StatusSumber = 'baru' | 'menyambung' | 'berjalan' | 'putus' | 'selesai' | 'ditutup';

/** Satu frame mentah rgb24 (lebar*tinggi*3 byte). */
export interface FrameMentah {
  /** Detik sejak awal sumber (berkas: waktu video asli; HLS: waktu dinding sejak buka). */
  pts: number;
  lebar: number;
  tinggi: number;
  data: Uint8Array;
  /** Nomor urut frame yang DIHASILKAN adapter (mulai 0), termasuk yang kemudian dibuang antrean. */
  seq: number;
  /** Waktu (ms epoch) frame diterima dari ffmpeg; dipakai untuk menghitung `tertinggalMs`. */
  diterimaMs: number;
}

export interface InfoSumber {
  label: string;
  status: StatusSumber;
  lebar: number;
  tinggi: number;
  fps: number | null;
  /** Frame yang dibuang karena konsumen lambat (kebijakan 'terbaru'). */
  dibuang: number;
  sambungUlang: number;
  /** Umur frame terakhir yang diserahkan ke konsumen (ms). */
  tertinggalMs: number;
  /** Galat terakhir, SUDAH disamarkan (tanpa URL/kredensial). */
  galatTerakhir: string | null;
}

export interface SumberVideo {
  readonly info: InfoSumber;
  buka(): Promise<void>;
  bingkai(): AsyncIterable<FrameMentah>;
  tutup(): Promise<void>;
  /** Hanya pengukuran (DETEKSI_UKUR): panggil `cb(diterimaMs)` tiap frame masuk antrean, SEBELUM antrean membuang. */
  pasangPantauMasuk?(cb: ((diterimaMs: number) => void) | null): void;
}

// ---------- logika murni ----------

/** Pecah aliran byte menjadi frame berukuran tetap. */
export class PemecahFrame {
  private sisa: Uint8Array[] = [];
  private panjangSisa = 0;
  constructor(readonly ukuranFrame: number) {
    if (!Number.isInteger(ukuranFrame) || ukuranFrame <= 0)
      throw new Error('ukuranFrame harus bilangan bulat positif');
  }

  push(potongan: Uint8Array): Uint8Array[] {
    const hasil: Uint8Array[] = [];
    let mulai = 0;
    // lengkapi frame yang tertunda dulu
    if (this.panjangSisa > 0) {
      const butuh = this.ukuranFrame - this.panjangSisa;
      if (potongan.length < butuh) {
        this.sisa.push(potongan);
        this.panjangSisa += potongan.length;
        return hasil;
      }
      const frame = new Uint8Array(this.ukuranFrame);
      let o = 0;
      for (const s of this.sisa) {
        frame.set(s, o);
        o += s.length;
      }
      frame.set(potongan.subarray(0, butuh), o);
      hasil.push(frame);
      this.sisa = [];
      this.panjangSisa = 0;
      mulai = butuh;
    }
    while (potongan.length - mulai >= this.ukuranFrame) {
      hasil.push(potongan.slice(mulai, mulai + this.ukuranFrame));
      mulai += this.ukuranFrame;
    }
    if (mulai < potongan.length) {
      this.sisa.push(potongan.slice(mulai));
      this.panjangSisa = potongan.length - mulai;
    }
    return hasil;
  }

  /** Byte yang tertahan (frame belum lengkap). */
  get tertahan(): number {
    return this.panjangSisa;
  }
}

/** Ambil tiap frame ke-`stride` (indeks 0, stride, 2*stride, ...). Meniru `--vid-stride`. */
export function lolosStride(indeksAsli: number, stride: number): boolean {
  if (!Number.isInteger(stride) || stride < 1) throw new Error('stride harus bilangan bulat >= 1');
  return indeksAsli % stride === 0;
}

/**
 * Pembatas FPS berbasis waktu, untuk konsumen/pekerja. Adapter sendiri membatasi FPS lewat filter `fps=` ffmpeg
 * (waktu aliran), jadi tidak memakai kelas ini. Lolos bila selang dari frame lolos sebelumnya >= 1/fpsMaks.
 */
export class PembatasFps {
  private terakhir: number | null = null;
  constructor(readonly fpsMaks: number) {
    if (!(fpsMaks > 0)) throw new Error('fpsMaks harus > 0');
  }

  /** `detik` = waktu monoton apa pun (pts atau jam dinding) dalam detik. */
  lolos(detik: number): boolean {
    // toleransi kecil agar jitter 1 ms tidak menjatuhkan frame yang pas
    if (this.terakhir === null || detik - this.terakhir >= 1 / this.fpsMaks - 0.0005) {
      this.terakhir = detik;
      return true;
    }
    return false;
  }
}

export interface KebijakanSambung {
  awalMs: number;
  maksMs: number;
  faktor: number;
  /** Percobaan beruntun tanpa frame sebelum status 'putus' (menyerah). */
  maksPercobaan: number;
}

export const SAMBUNG_BAWAAN: KebijakanSambung = {
  awalMs: 1000,
  maksMs: 30_000,
  faktor: 2,
  maksPercobaan: 10,
};

/** Jeda sebelum percobaan ke-`percobaan` (mulai 1): bertahap, berbatas `maksMs`. */
export function jedaSambung(percobaan: number, k: KebijakanSambung = SAMBUNG_BAWAAN): number {
  if (percobaan < 1) return 0;
  return Math.min(k.maksMs, k.awalMs * k.faktor ** (percobaan - 1));
}

/** Jeda sambung ulang bila server kamera menolak (403) berturut-turut: 5, 10, lalu 30 menit (tidak naik lagi). */
export const JEDA_403_MS: readonly number[] = [5 * 60_000, 10 * 60_000, 30 * 60_000];

/**
 * Jeda sebelum percobaan berikutnya. `beruntun403` = jumlah galat 403 beruntun terakhir (0 = bukan 403, jeda biasa).
 * 403 berarti ditolak (bukan putus sesaat), jadi mengulang tiap beberapa detik hanya membebani server kamera.
 */
export function jedaSambungSebab(
  percobaan: number,
  k: KebijakanSambung,
  beruntun403: number,
): number {
  if (beruntun403 > 0) return JEDA_403_MS[Math.min(beruntun403, JEDA_403_MS.length) - 1];
  return jedaSambung(percobaan, k);
}

/** Ganti URL (dan kredensial di dalamnya) pada teks dengan penanda; aman untuk log/galat. */
export function sembunyikanKredensial(teks: string, rahasia: readonly string[] = []): string {
  let hasil = teks;
  for (const r of rahasia) if (r) hasil = hasil.split(r).join('[sumber]');
  return hasil.replace(/[a-z][a-z0-9+.-]*:\/\/[^\s'"<>]+/gi, '[url]');
}

export interface UkuranProbe {
  lebar: number;
  tinggi: number;
  fps: number | null;
}

/** Baca ukuran/fps video dari stderr `ffmpeg -i <sumber>`. null bila tidak ada aliran video. */
export function parseUkuranStderr(stderr: string): UkuranProbe | null {
  const baris = stderr.split(/\r?\n/).find((b) => /Stream #.*Video:/.test(b));
  if (!baris) return null;
  // lewati kode seperti 0x31637661; ukuran selalu didahului ", " dan diikuti spasi/koma/kurung
  const u = /,\s(\d{2,5})x(\d{2,5})(?=[\s,[])/.exec(baris);
  if (!u) return null;
  const f = /(\d+(?:\.\d+)?)\s*fps/.exec(baris);
  return { lebar: Number(u[1]), tinggi: Number(u[2]), fps: f ? Number(f[1]) : null };
}

export interface OpsiArgs {
  sumber: string;
  jenis: 'berkas' | 'hls';
  /** Id kamera: memilih header Referer/Origin per sumber (hanya HLS). */
  kameraId?: string;
  stride?: number;
  fpsMaks?: number;
  /** Berkas: baca sesuai laju video asli (-re). */
  realtime?: boolean;
  /** Batas waktu baca jaringan (detik) untuk HLS. */
  timeoutDetik?: number;
  /**
   * Hanya HLS: batasi kecepatan baca sesuai waktu nyata agar frame tidak tiba berombongan per segmen
   * (tahap 0c). undefined/false = argumen lama persis. 're' = `-re`; 'readrate' = `-readrate 1` (ffmpeg >= 5).
   */
  pacingHls?: false | 're' | 'readrate';
}

/**
 * Pacing HLS BAWAAN AKTIF (terbukti di ukur pemilik: deteksi/s 0,6-1,4 -> 4,3-4,5). Hanya
 * `DETEKSI_HLS_PACING=0` (juga false/off/no, tak peka huruf besar) yang mematikan; nilai lain/kosong = aktif.
 */
export function pacingHlsAktif(env: Record<string, string | undefined> = process.env): boolean {
  const v = env.DETEKSI_HLS_PACING?.trim().toLowerCase();
  return !(v === '0' || v === 'false' || v === 'off' || v === 'no');
}

/** Pilih flag dari keluaran `ffmpeg -version`: `-readrate` mulai ffmpeg 5.0; gagal deteksi = `-re`. */
export function pilihModePacing(keluaranVersi: string | null | undefined): 're' | 'readrate' {
  const m = /ffmpeg version n?(\d+)(?:\.\d+)?/i.exec(keluaranVersi ?? '');
  return m && Number(m[1]) >= 5 ? 'readrate' : 're';
}

/** Argumen ffmpeg (tanpa nama biner): keluaran rgb24 mentah ke stdout. */
export function bangunArgsFfmpeg(o: OpsiArgs): string[] {
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin'];
  if (o.jenis === 'hls') {
    // hanya protokol jaringan: daftar putar dari luar tidak boleh menunjuk berkas lokal
    args.push('-protocol_whitelist', 'http,https,tcp,tls,crypto');
    args.push('-rw_timeout', String(Math.round((o.timeoutDetik ?? 15) * 1_000_000)));
    args.push(...argsHeaderFfmpeg(o.kameraId));
    if (o.pacingHls) {
      args.push(...(o.pacingHls === 'readrate' ? ['-readrate', '1'] : ['-re']));
      args.push('-live_start_index', '-1');
    }
  }
  if (o.realtime && o.jenis === 'berkas') args.push('-re');
  args.push('-i', o.sumber, '-an');
  const vf: string[] = [];
  if (o.stride && o.stride > 1) vf.push(`select='not(mod(n,${o.stride}))'`);
  if (o.fpsMaks) vf.push(`fps=${o.fpsMaks}`);
  if (vf.length) args.push('-vf', vf.join(','));
  args.push('-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1');
  return args;
}

/** Antrean frame berkapasitas kecil: 'terbaru' membuang yang paling lama, 'berurutan' menahan produsen. */
export class AntreanBingkai {
  private isi: FrameMentah[] = [];
  private penunggu: ((f: FrameMentah | null) => void) | null = null;
  private penungguRuang: (() => void) | null = null;
  private tertutup = false;
  dibuang = 0;
  /** Hanya pengukuran: dipanggil untuk SETIAP frame yang masuk (termasuk yang nanti dibuang). null = mati. */
  pantauMasuk: ((diterimaMs: number) => void) | null = null;
  constructor(
    private readonly kapasitas: number,
    private readonly kebijakan: 'terbaru' | 'berurutan',
  ) {}

  /** Produsen: untuk 'berurutan' tunggu sampai ada ruang (backpressure). */
  async tungguRuang(): Promise<void> {
    while (this.kebijakan === 'berurutan' && this.isi.length >= this.kapasitas && !this.tertutup) {
      await new Promise<void>((r) => {
        this.penungguRuang = r;
      });
    }
  }

  push(f: FrameMentah): void {
    if (this.tertutup) return;
    this.pantauMasuk?.(f.diterimaMs);
    if (this.penunggu) {
      const p = this.penunggu;
      this.penunggu = null;
      p(f);
      return;
    }
    if (this.isi.length >= this.kapasitas) {
      if (this.kebijakan === 'terbaru') {
        this.isi.shift();
        this.dibuang++;
      }
    }
    this.isi.push(f);
  }

  async ambil(): Promise<FrameMentah | null> {
    const f = this.isi.shift();
    if (f) {
      this.penungguRuang?.();
      this.penungguRuang = null;
      return f;
    }
    if (this.tertutup) return null;
    return new Promise((r) => {
      this.penunggu = r;
    });
  }

  tutup(): void {
    this.tertutup = true;
    this.penunggu?.(null);
    this.penunggu = null;
    this.penungguRuang?.();
    this.penungguRuang = null;
  }
}
