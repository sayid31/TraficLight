/**
 * Aliran video langsung (mode `mse`) + frame untuk deteksi dari SATU sambungan ke sumber.
 *
 *   sumber (HLS CCTV / klip uji) --ffmpeg A (salin aliran, fMP4)--> server --+--> klien (pesan biner, tanpa encode)
 *                                                                           +--> ffmpeg B (dekode -> rgb24 + showinfo)
 *   Bila perlu encode ulang (kodek bukan H.264 atau ada area privasi):
 *   A --> ffmpeg C (dekode, tutup privasi, libx264 ultrafast, fMP4) --> klien. Sumber TETAP hanya dibuka oleh A.
 *
 * Aturan keras: hanya memori/pipe (tanpa disk); alamat sumber hanya sebagai argumen A (tidak masuk log/galat: teks
 * stderr disamarkan); B dan C membaca dari stdin sehingga tidak ada sambungan kedua ke CCTV.
 * Stempel waktu: B memakai `-copyts` dan `select` (bukan `fps`) sehingga `pts_time` dari `showinfo` = waktu pada
 * garis waktu fMP4 yang dikirim ke klien (= `video.currentTime` pada mode `segments`).
 */
import { argsHeaderFfmpeg } from '../cctv/header-sumber';
import { klasifikasiGalat } from '../log/format';
import { jalurFfmpeg, probeSumber } from './ffmpeg';
import {
  fragmenKunci,
  type HasilPisah,
  hitungSampel,
  type KodekVideo,
  kodekDariInit,
  mimeDariInit,
  PemisahFmp4,
  perluEncodeUlang,
} from './fmp4';
import {
  AntreanBingkai,
  type FrameMentah,
  type InfoSumber,
  jedaSambungSebab,
  type KebijakanSambung,
  PemecahFrame,
  pacingHlsAktif,
  SAMBUNG_BAWAAN,
  type StatusSumber,
  type SumberVideo,
  sembunyikanKredensial,
} from './sumber';
import type { TapHulu } from './tap-hulu';

export interface InfoVideo {
  mime: string;
  lebar: number;
  tinggi: number;
  kodek: KodekVideo | null;
  encodeUlang: boolean;
}

export interface PenerimaMse {
  /** Aliran video (re)mulai: kirim pesan `video` lalu `init` sebagai biner. */
  video(info: InfoVideo, init: Uint8Array): void;
  /** Potongan fMP4 berikutnya (moof+mdat). */
  fragmen(data: Uint8Array): void;
}

export interface StatistikAliran {
  /** Paket video sumber per detik (dari jumlah sampel fMP4 hulu; jendela ~10 dtk). */
  fpsSumber: number;
  /** Kilobit per detik yang dikirim ke klien (jendela ~10 dtk). */
  kbpsKlien: number;
  kodek: KodekVideo | null;
  encodeUlang: boolean;
  /** ffmpeg C (encode ulang) sedang berjalan (mode malas: hanya bila ada penonton video). */
  encodeAktif?: boolean;
  fragmenKlien: number;
}

export interface SumberMse extends SumberVideo {
  pasangPenerima(p: PenerimaMse): void;
  statistik(): StatistikAliran;
  /**
   * Ada penonton yang butuh video? Hanya berarti untuk sumber `enkodeMalas`: ffmpeg C dinyalakan saat true dan
   * dimatikan saat false (deteksi tetap jalan). Tanpa `enkodeMalas` tidak berpengaruh.
   */
  perluVideo?(b: boolean): void;
  /**
   * Pasang tap pada aliran fMP4 hulu (tanpa sambungan baru ke sumber). Mengembalikan pelepas, atau null bila aliran
   * belum siap (init belum diterima). Tap menerima init saat ini lebih dulu.
   */
  pasangTapHulu?(t: TapHulu): (() => void) | null;
}

// ------------------------------------------------------------------------------------------------ argumen ffmpeg

const MOVFLAGS = 'frag_keyframe+empty_moov+default_base_moof';
/** Fragmen dipotong paling lama tiap 100 ms agar video tidak menunggu keyframe berikutnya. */
const FRAG_DURASI_US = '100000';

export interface OpsiArgsMse {
  sumber: string;
  jenis: 'berkas' | 'hls';
  /** Id kamera: memilih header Referer/Origin per sumber (hanya HLS). */
  kameraId?: string;
  /** Laju frame untuk deteksi (maksimum). */
  fpsMaks: number;
  filterPrivasi: string | null;
  timeoutDetik?: number;
  /** Ukuran asli; bila ganjil, encode ulang menggenapkan ukuran (libx264 yuv420p). */
  lebar?: number;
  tinggi?: number;
  /** Hanya HLS (tahap 0c): mulai dari tepi live (`-live_start_index -1`). Bawaan mati; `-re` sudah selalu ada. */
  hlsTepiLive?: boolean;
}

/** ffmpeg A: baca sumber (sesuai laju asli), SALIN video ke fMP4 di stdout. Klip diulang tanpa henti. */
export function argsHulu(o: OpsiArgsMse): string[] {
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin'];
  if (o.jenis === 'hls') {
    // hanya protokol jaringan: daftar putar dari luar tidak boleh menunjuk berkas lokal
    args.push('-protocol_whitelist', 'http,https,tcp,tls,crypto');
    args.push('-rw_timeout', String(Math.round((o.timeoutDetik ?? 15) * 1_000_000)));
    args.push(...argsHeaderFfmpeg(o.kameraId));
  }
  args.push('-re');
  if (o.jenis === 'hls' && o.hlsTepiLive) args.push('-live_start_index', '-1');
  if (o.jenis === 'berkas') args.push('-stream_loop', '-1');
  args.push(
    '-i',
    o.sumber,
    '-an',
    '-c:v',
    'copy',
    '-f',
    'mp4',
    '-movflags',
    MOVFLAGS,
    '-frag_duration',
    FRAG_DURASI_US,
    'pipe:1',
  );
  return args;
}

/** ffmpeg B: fMP4 dari stdin -> frame rgb24 (maks `fpsMaks`) + `showinfo` (pts asli) di stderr. */
export function argsDeteksi(o: Pick<OpsiArgsMse, 'fpsMaks'>): string[] {
  const jeda = (1 / o.fpsMaks).toFixed(4);
  return [
    '-hide_banner',
    '-loglevel',
    'info',
    '-nostats',
    '-nostdin',
    '-copyts',
    // Dekoder satu thread + tanpa buffer: dekoder berthread-frame menunda ~1 frame per thread (di CPU 16 inti
    // ~0,5 dtk), sehingga hasil deteksi tiba terlambat dari video yang sedang diputar.
    '-fflags',
    'nobuffer',
    '-flags',
    'low_delay',
    '-threads',
    '1',
    '-f',
    'mp4',
    '-i',
    'pipe:0',
    '-an',
    '-vf',
    `select='isnan(prev_selected_t)+gte(t-prev_selected_t,${jeda})',showinfo`,
    '-fps_mode',
    'passthrough',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    'pipe:1',
  ];
}

/** ffmpeg C: fMP4 dari stdin -> H.264 ultrafast (area privasi ditutup SEBELUM keluar) -> fMP4 di stdout. */
export function argsEncode(o: Pick<OpsiArgsMse, 'filterPrivasi' | 'lebar' | 'tinggi'>): string[] {
  const vf: string[] = [];
  if (o.filterPrivasi) vf.push(o.filterPrivasi);
  if ((o.lebar ?? 0) % 2 === 1 || (o.tinggi ?? 0) % 2 === 1)
    vf.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-copyts',
    '-f',
    'mp4',
    '-i',
    'pipe:0',
    '-an',
    ...(vf.length ? ['-vf', vf.join(',')] : []),
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-tune',
    'zerolatency',
    '-crf',
    '26',
    '-pix_fmt',
    'yuv420p',
    '-force_key_frames',
    'expr:gte(t,n_forced*1)',
    '-f',
    'mp4',
    '-movflags',
    MOVFLAGS,
    '-frag_duration',
    FRAG_DURASI_US,
    'pipe:1',
  ];
}

/** Baris `showinfo`: nomor urut frame keluaran dan `pts_time` (detik). null bila bukan baris showinfo. */
export function parseShowinfo(baris: string): { n: number; pts: number } | null {
  const m = /showinfo.*?\bn:\s*(\d+)\s+pts:\s*-?\d+\s+pts_time:\s*(-?\d+(?:\.\d+)?)/.exec(baris);
  if (!m) return null;
  return { n: Number(m[1]), pts: Number(m[2]) };
}

// -------------------------------------------------------------------------------------------------- proses anak

interface SinkMini {
  write(d: Uint8Array): number;
  flush(): number | Promise<number>;
  end(): unknown;
}

export interface ProsesMse {
  stdin: SinkMini;
  stdout: ReadableStream<Uint8Array>;
  stderr: ReadableStream<Uint8Array>;
  exited: Promise<number>;
  kill(): void;
}

function spawnPipa(biner: string, args: string[], denganStdin: boolean): ProsesMse {
  const p = Bun.spawn([biner, ...args], {
    stdin: denganStdin ? 'pipe' : 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return {
    stdin: p.stdin as unknown as SinkMini,
    stdout: p.stdout as ReadableStream<Uint8Array>,
    stderr: p.stderr as ReadableStream<Uint8Array>,
    exited: p.exited,
    kill: () => {
      try {
        p.kill();
      } catch {
        /* sudah mati */
      }
    },
  };
}

/** Penulis ke stdin dengan batas tulisan tertunda: bila proses hilir lambat, potongan dibuang (bukan menumpuk). */
class Penulis {
  private tertunda = 0;
  private mati = false;
  dibuang = 0;
  constructor(
    private readonly sink: SinkMini,
    private readonly batas = 64,
  ) {}

  tulis(b: Uint8Array): void {
    if (this.mati) return;
    if (this.tertunda > this.batas) {
      this.dibuang++;
      return;
    }
    try {
      this.sink.write(b);
      const f = this.sink.flush();
      if (f instanceof Promise) {
        this.tertunda++;
        f.then(
          () => {
            this.tertunda--;
          },
          () => {
            this.tertunda--;
            this.mati = true;
          },
        );
      }
    } catch {
      this.mati = true;
    }
  }

  tutup(): void {
    this.mati = true;
    try {
      this.sink.end();
    } catch {
      /* sudah tertutup */
    }
  }
}

async function bacaBaris(
  s: ReadableStream<Uint8Array>,
  perBaris: (baris: string) => void,
): Promise<void> {
  const dec = new TextDecoder();
  let sisa = '';
  try {
    for await (const c of s) {
      sisa += dec.decode(c, { stream: true });
      let i = sisa.search(/[\r\n]/);
      while (i >= 0) {
        const baris = sisa.slice(0, i);
        sisa = sisa.slice(i + 1);
        if (baris) perBaris(baris);
        i = sisa.search(/[\r\n]/);
      }
      if (sisa.length > 20_000) sisa = sisa.slice(-2000);
    }
  } catch {
    /* proses dibunuh */
  }
  if (sisa) perBaris(sisa);
}

// ------------------------------------------------------------------------------------------------------- sumber

export interface OpsiSumberMse {
  sumber: string;
  jenis: 'berkas' | 'hls';
  /** Nama untuk log/galat (JANGAN URL). */
  label: string;
  /** Id kamera untuk header per sumber (bukan URL). */
  kameraId?: string;
  fpsMaks: number;
  filterPrivasi: string | null;
  ffmpeg?: string;
  sambung?: KebijakanSambung;
  /** HLS: sambung ulang saat ffmpeg selesai/mati. Berkas: tidak (klip diulang oleh ffmpeg). */
  sambungUlang: boolean;
  timeoutDetik?: number;
  sekarang?: () => number;
  /** Hanya uji: pengganti `Bun.spawn` (juga dipakai probe) dan tidur sambung ulang. Bawaan: proses dan jeda nyata. */
  pemijah?: (biner: string, args: string[], denganStdin: boolean) => ProsesMse;
  tidur?: (ms: number) => Promise<void>;
  /**
   * Encode ulang (privasi/kodek) malas: ffmpeg C hanya jalan selagi `perluVideo(true)`. Selama mati, video TIDAK
   * dikirim ke klien (tidak pernah mengirim aliran asli tanpa penutup privasi). Bawaan mati (C jalan terus).
   */
  enkodeMalas?: boolean;
  /**
   * Video saja: tanpa ffmpeg B (frame RGB deteksi). Hanya hulu (+ encode privasi bila perlu); `bingkai()` tidak
   * pernah menghasilkan frame dan selesai saat sumber berakhir. Status 'berjalan' = init video diterima.
   */
  tanpaFrame?: boolean;
}

export class SumberFfmpegMse implements SumberMse {
  private readonly o: OpsiSumberMse;
  private status: StatusSumber = 'baru';
  private lebar = 0;
  private tinggi = 0;
  private fps: number | null = null;
  private kodek: KodekVideo | null = null;
  private encodeUlang = false;
  private encodeJalan = false;
  private perluVideoFlag = false;
  private kendaliEnkode: ((nyala: boolean) => void) | null = null;
  private sambungUlangKe = 0;
  private tertinggalMs = 0;
  private galat: string | null = null;
  private ditutup = false;
  private readonly antrean = new AntreanBingkai(1, 'terbaru');
  private penerima: PenerimaMse | null = null;
  private proses: ProsesMse[] = [];
  private pembaca: Promise<void> | null = null;
  private seq = 0;
  private wakeTidur: (() => void) | null = null;
  // statistik (jendela ~10 dtk)
  private jendelaSampel: { t: number; n: number }[] = [];
  private jendelaByte: { t: number; n: number }[] = [];
  private fragmenKlien = 0;
  /** Tap hulu (perekam klip, dll.) dan init putaran ini (null = belum ada init / putaran berakhir). */
  private readonly tap = new Set<TapHulu>();
  private initTap: Uint8Array | null = null;
  /** Tap yang melempar dilepas; hanya hitungannya yang dicatat (tanpa alamat). */
  private tapGalat = 0;

  constructor(opsi: OpsiSumberMse) {
    this.o = opsi;
  }

  pasangTapHulu(t: TapHulu): (() => void) | null {
    const init = this.initTap;
    if (!init || this.ditutup) return null;
    this.tap.add(t);
    this.panggilTap(t, (x) => x.init(init));
    return () => {
      this.tap.delete(t);
    };
  }

  /** Jumlah tap yang dilepas karena melempar (untuk diagnosa). */
  get jumlahTapGalat(): number {
    return this.tapGalat;
  }

  /** Panggil tap tanpa pernah mengganggu alur: tap yang melempar dilepas dan dihitung. */
  private panggilTap(t: TapHulu, f: (t: TapHulu) => void): void {
    try {
      f(t);
    } catch {
      this.tapGalat++;
      this.tap.delete(t);
    }
  }

  private untukSemuaTap(f: (t: TapHulu) => void): void {
    for (const t of [...this.tap]) this.panggilTap(t, f);
  }

  get info(): InfoSumber {
    return {
      label: this.o.label,
      status: this.status,
      lebar: this.lebar,
      tinggi: this.tinggi,
      fps: this.fps,
      dibuang: this.antrean.dibuang,
      sambungUlang: this.sambungUlangKe,
      tertinggalMs: this.tertinggalMs,
      galatTerakhir: this.galat,
    };
  }

  pasangPenerima(p: PenerimaMse): void {
    this.penerima = p;
  }

  perluVideo(b: boolean): void {
    if (this.perluVideoFlag === b) return;
    this.perluVideoFlag = b;
    this.kendaliEnkode?.(b);
  }

  statistik(): StatistikAliran {
    const now = (this.o.sekarang ?? Date.now)();
    const laju = (j: { t: number; n: number }[]) => {
      while (j.length && now - (j[0] as { t: number }).t > 10_000) j.shift();
      if (j.length < 2) return 0;
      const span = ((j[j.length - 1] as { t: number }).t - (j[0] as { t: number }).t) / 1000;
      if (span <= 0) return 0;
      let n = 0;
      for (let i = 1; i < j.length; i++) n += (j[i] as { n: number }).n;
      return n / span;
    };
    return {
      fpsSumber: Math.round(laju(this.jendelaSampel) * 10) / 10,
      kbpsKlien: Math.round((laju(this.jendelaByte) * 8) / 1000),
      kodek: this.kodek,
      encodeUlang: this.encodeUlang,
      encodeAktif: this.encodeJalan,
      fragmenKlien: this.fragmenKlien,
    };
  }

  async buka(): Promise<void> {
    if (this.pembaca) return;
    const p = await probeSumber(this.o.sumber, {
      ffmpeg: this.o.ffmpeg,
      kameraId: this.o.kameraId,
      hls: this.o.jenis === 'hls',
      ...(this.o.pemijah ? { pemijah: (b, a) => this.o.pemijah?.(b, a, false) as ProsesMse } : {}),
    });
    this.lebar = p.lebar;
    this.tinggi = p.tinggi;
    this.fps = p.fps;
    this.kodek = p.kodek;
    this.encodeUlang = perluEncodeUlang(p.kodek, this.o.filterPrivasi);
    this.status = 'menyambung';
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
    this.status = 'ditutup';
    this.bunuhSemua();
    this.wakeTidur?.();
    this.antrean.tutup();
    await this.pembaca?.catch(() => {});
  }

  private bunuhSemua(): void {
    for (const p of this.proses) p.kill();
  }

  private catat(j: { t: number; n: number }[], n: number): void {
    const now = (this.o.sekarang ?? Date.now)();
    j.push({ t: now, n });
    while (j.length && now - (j[0] as { t: number }).t > 10_000) j.shift();
  }

  private alirKeKlien(h: HasilPisah, status: { siap: boolean }): void {
    if (h.init) {
      const mime = mimeDariInit(h.init);
      if (!mime) throw new Error('kodek keluaran bukan H.264 (mime tidak terbaca)');
      this.penerima?.video(
        {
          mime,
          lebar: this.lebar,
          tinggi: this.tinggi,
          kodek: kodekDariInit(h.init),
          encodeUlang: this.encodeUlang,
        },
        h.init,
      );
      status.siap = true;
    }
    for (const f of h.fragmen) {
      if (!status.siap) continue;
      this.fragmenKlien++;
      this.catat(this.jendelaByte, f.length);
      this.penerima?.fragmen(f);
    }
  }

  private async jalankan(): Promise<void> {
    const kebijakan = this.o.sambung ?? SAMBUNG_BAWAAN;
    const sekarang = this.o.sekarang ?? Date.now;
    const biner = this.o.ffmpeg ?? jalurFfmpeg();
    const opsiArgs: OpsiArgsMse = {
      sumber: this.o.sumber,
      jenis: this.o.jenis,
      kameraId: this.o.kameraId,
      fpsMaks: this.o.fpsMaks,
      filterPrivasi: this.o.filterPrivasi,
      timeoutDetik: this.o.timeoutDetik,
      lebar: this.lebar,
      tinggi: this.tinggi,
      hlsTepiLive: pacingHlsAktif(),
    };
    const ukuranFrame = this.lebar * this.tinggi * 3;
    let gagalBeruntun = 0;
    let beruntun403 = 0;

    while (!this.ditutup) {
      this.status = 'menyambung';
      let adaFrame = false;
      let kode = -1;
      this.galat = null; // galat putaran lalu tidak boleh dihitung lagi (mis. 403 lama pada putaran tanpa stderr)
      const stderrTail: string[] = [];
      try {
        const spawn = this.o.pemijah ?? spawnPipa;
        const hulu = spawn(biner, argsHulu(opsiArgs), false);
        const deteksi = this.o.tanpaFrame ? null : spawn(biner, argsDeteksi(opsiArgs), true);
        const malas = this.encodeUlang && this.o.enkodeMalas === true;
        const enkode = this.encodeUlang && !malas ? spawn(biner, argsEncode(opsiArgs), true) : null;
        const proses = [hulu, ...(deteksi ? [deteksi] : []), ...(enkode ? [enkode] : [])];
        this.proses = proses;
        // hanya proses PUTARAN INI (pewaktu lama tidak boleh membunuh putaran berikutnya)
        const bunuh = () => {
          for (const p of [...proses]) p.kill();
        };
        const penulis = [
          ...(deteksi ? [new Penulis(deteksi.stdin)] : []),
          ...(enkode ? [new Penulis(enkode.stdin)] : []),
        ];
        if (enkode) this.encodeJalan = true;
        // Mode malas: ffmpeg C dinyalakan/dimatikan sesuai `perluVideo`; dimulai dari init + keyframe berikutnya.
        let initHulu: Uint8Array | null = null;
        let enkodeMalas: ProsesMse | null = null;
        let penulisMalas: Penulis | null = null;
        let tungguKunci = false;
        const sengaja = new Set<ProsesMse>();
        const matikanMalas = () => {
          const e = enkodeMalas;
          if (!e) return;
          sengaja.add(e);
          enkodeMalas = null;
          penulisMalas?.tutup();
          penulisMalas = null;
          this.encodeJalan = false;
          e.kill();
          const i = proses.indexOf(e);
          if (i >= 0) proses.splice(i, 1);
        };
        const nyalakanMalas = () => {
          if (!malas || enkodeMalas || !initHulu || this.ditutup) return;
          let e: ProsesMse;
          try {
            e = spawn(biner, argsEncode(opsiArgs), true);
          } catch (err) {
            // gagal-nyala: dicatat tanpa URL; deteksi dan penonton lain tidak terganggu (dicoba lagi saat diminta).
            this.galat = sembunyikanKredensial(
              `encode video gagal dinyalakan: ${err instanceof Error ? err.message : String(err)}`.slice(
                0,
                300,
              ),
              [this.o.sumber],
            );
            this.encodeJalan = false;
            return;
          }
          enkodeMalas = e;
          proses.push(e);
          const w = new Penulis(e.stdin);
          penulisMalas = w;
          w.tulis(initHulu);
          tungguKunci = true;
          this.encodeJalan = true;
          void e.exited.then(() => {
            if (enkodeMalas === e) {
              enkodeMalas = null;
              penulisMalas = null;
              this.encodeJalan = false;
            }
            // C mati sendiri (bukan dimatikan karena tanpa penonton) = putaran gagal, seperti mode biasa.
            if (!this.ditutup && !sengaja.has(e)) bunuh();
          });
          const pisah = new PemisahFmp4();
          const status = { siap: false };
          void (async () => {
            try {
              for await (const c of e.stdout) {
                if (this.ditutup || enkodeMalas !== e) break;
                this.alirKeKlien(pisah.push(c), status);
              }
            } catch {
              /* proses dibunuh */
            }
          })();
          void bacaBaris(e.stderr, (b) => stderrTail.push(b));
        };
        if (malas) {
          this.kendaliEnkode = (nyala) => (nyala ? nyalakanMalas() : matikanMalas());
        }
        const siapKlien = { siap: false };
        let nFrame = 0;
        const ptsTunggu = new Map<number, number>();
        const frameTunggu = new Map<number, FrameMentah>();
        const seqAwal = this.seq;

        // salah satu proses hilir mati lebih dulu = putaran gagal (hentikan semua)
        for (const p of [deteksi, enkode]) {
          void p?.exited.then(() => {
            if (!this.ditutup) bunuh();
          });
        }

        const tugas: Promise<unknown>[] = [];
        // hulu: bagi ke B (+C) dan, bila tanpa encode, ke klien
        const pisahHulu = new PemisahFmp4();
        tugas.push(
          (async () => {
            try {
              for await (const c of hulu.stdout) {
                if (this.ditutup) break;
                for (const w of penulis) w.tulis(c);
                const h = pisahHulu.push(c);
                for (const f of h.fragmen) this.catat(this.jendelaSampel, hitungSampel(f));
                if (h.init) {
                  const init = h.init;
                  if (this.o.tanpaFrame && !adaFrame) {
                    adaFrame = true; // tanpa frame deteksi: init hulu = sumber hidup
                    gagalBeruntun = 0;
                    this.status = 'berjalan';
                  }
                  this.initTap = init;
                  this.untukSemuaTap((t) => t.init(init));
                }
                for (const f of h.fragmen) this.untukSemuaTap((t) => t.fragmen(f));
                // Mode malas: aliran asli (tanpa penutup privasi) TIDAK PERNAH diteruskan ke klien.
                if (malas) {
                  if (h.init) {
                    initHulu = h.init;
                    if (this.perluVideoFlag) nyalakanMalas();
                  }
                  if (penulisMalas) {
                    for (const f of h.fragmen) {
                      if (tungguKunci) {
                        if (fragmenKunci(f) === false) continue;
                        tungguKunci = false;
                      }
                      penulisMalas.tulis(f);
                    }
                  }
                } else if (!enkode) this.alirKeKlien(h, siapKlien);
              }
            } finally {
              this.initTap = null;
              this.untukSemuaTap((t) => t.selesai());
              for (const w of penulis) w.tutup();
              (penulisMalas as Penulis | null)?.tutup();
              // hilir diberi waktu menyelesaikan sisa data, lalu dihentikan
              setTimeout(bunuh, 3000).unref?.();
            }
          })(),
        );
        if (enkode) {
          const pisahKlien = new PemisahFmp4();
          tugas.push(
            (async () => {
              for await (const c of enkode.stdout) {
                if (this.ditutup) break;
                this.alirKeKlien(pisahKlien.push(c), siapKlien);
              }
            })(),
          );
          tugas.push(bacaBaris(enkode.stderr, (b) => stderrTail.push(b)));
        }
        tugas.push(bacaBaris(hulu.stderr, (b) => stderrTail.push(b)));
        // B: frame mentah + pts dari showinfo (urutan stdout dan stderr dicocokkan lewat nomor n)
        if (deteksi) {
          tugas.push(
            bacaBaris(deteksi.stderr, (b) => {
              const s = parseShowinfo(b);
              if (!s) {
                if (/error|invalid|fail|unable/i.test(b)) stderrTail.push(b);
                return;
              }
              const f = frameTunggu.get(s.n);
              if (f) {
                f.pts = s.pts;
                frameTunggu.delete(s.n);
              } else {
                ptsTunggu.set(s.n, s.pts);
                if (ptsTunggu.size > 200) ptsTunggu.delete(ptsTunggu.keys().next().value as number);
              }
            }),
          );
          tugas.push(
            (async () => {
              const pemecah = new PemecahFrame(ukuranFrame);
              for await (const c of deteksi.stdout) {
                if (this.ditutup) break;
                for (const data of pemecah.push(c)) {
                  if (!adaFrame) {
                    adaFrame = true;
                    gagalBeruntun = 0;
                    this.status = 'berjalan';
                  }
                  const n = nFrame++;
                  const diterima = sekarang();
                  const pts = ptsTunggu.get(n);
                  ptsTunggu.delete(n);
                  const frame: FrameMentah = {
                    pts: pts ?? Number.NaN,
                    lebar: this.lebar,
                    tinggi: this.tinggi,
                    data,
                    seq: seqAwal + n,
                    diterimaMs: diterima,
                  };
                  if (pts === undefined) {
                    frameTunggu.set(n, frame);
                    if (frameTunggu.size > 50)
                      frameTunggu.delete(frameTunggu.keys().next().value as number);
                  }
                  this.seq = seqAwal + n + 1;
                  this.antrean.push(frame);
                }
              }
            })(),
          );
        }
        await Promise.all(tugas);
        kode = await hulu.exited;
      } catch (e) {
        this.galat = sembunyikanKredensial(e instanceof Error ? e.message : String(e), [
          this.o.sumber,
        ]);
      } finally {
        this.kendaliEnkode = null;
        this.encodeJalan = false;
        this.bunuhSemua(); // this.proses = proses putaran ini
      }
      if (this.ditutup) break;
      const sisa = stderrTail.join('\n').trim();
      if (sisa) this.galat = sembunyikanKredensial(sisa.slice(-300), [this.o.sumber]);
      if (!this.o.sambungUlang) {
        this.status = kode === 0 ? 'selesai' : 'putus';
        break;
      }
      if (!adaFrame) gagalBeruntun++;
      beruntun403 =
        !adaFrame && klasifikasiGalat(this.galat ?? '').jenis === 'http-403' ? beruntun403 + 1 : 0;
      if (gagalBeruntun >= kebijakan.maksPercobaan) {
        this.status = 'putus';
        break;
      }
      this.sambungUlangKe++;
      if (this.o.tidur) {
        await this.o.tidur(jedaSambungSebab(Math.max(1, gagalBeruntun), kebijakan, beruntun403));
        continue;
      }
      await new Promise<void>((r) => {
        const t = setTimeout(
          r,
          jedaSambungSebab(Math.max(1, gagalBeruntun), kebijakan, beruntun403),
        );
        this.wakeTidur = () => {
          clearTimeout(t);
          r();
        };
      });
    }
    this.antrean.tutup();
  }
}
