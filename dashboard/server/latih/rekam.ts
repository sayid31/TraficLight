/**
 * Perekam klip latih dari CCTV: SATU tugas sekaligus untuk seluruh server. ffmpeg menulis MPEG-TS sementara
 * (`rekaman/.sementara/<nama>.ts`, tetap terbaca bila terputus), lalu di-remux lokal ke MP4, dicek durasinya
 * dengan ffprobe, dan dipindah atomik ke `rekaman/<nama>.mp4` + `<nama>.json`.
 *
 * Alamat CCTV RAHASIA: hanya ada di memori dan argumen ffmpeg. Semua teks yang keluar (log, status, galat)
 * lewat `pesanGalatAman`/`samarkan`; ke browser hanya kode generik. Area privasi ditutup hitam SAAT merekam
 * (`drawbox` + encode ulang), jadi tidak pernah ada klip tanpa penyamaran di disk. Tanpa area privasi: `-c copy`.
 */
import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { GalatCctv } from '../cctv/galat';
import { pesanGalatAman, turunanRahasia } from '../cctv/penyamaran';
import { type AreaPrivasi, filterPrivasi } from '../cctv/snapshot';
import { ambilKunci, lepasKunci } from '../deteksi/kunci-kamera';
import { jalurKlip, jalurSementara, siapkanFolder } from './jalur';
import { namaDasar, namaUnik } from './nama';
import type { RelayHls } from './relay-hls';
import { hitungKuota, type KonfigLatih, type MetaKlip } from './retensi';

export const PEMILIK_REKAM = 'rekam';
export const PROTOKOL_JARINGAN = 'http,https,tcp,tls,crypto';
/** Klip dianggap layak bila durasinya >= bagian ini dari yang diminta. */
export const RASIO_DURASI_MIN = 0.5;
/** Tambahan batas waktu proses di atas durasi (detik). */
export const TAMBAHAN_BATAS_DETIK = 30;

export interface OpsiArgsRekam {
  url: string;
  durasiDetik: number;
  keluar: string;
  /** Filter `drawbox` privasi; null = salin tanpa encode ulang. */
  filter: string | null;
  protokol?: string;
  /** Batas ukuran keluaran (byte), mis. sisa kuota. */
  maksByte?: number;
}

/** Argumen ffmpeg rekam (murni). Tanpa `-nostdin`: perintah batal ("q") dikirim lewat stdin. */
export function argsRekam(o: OpsiArgsRekam): string[] {
  return [
    '-hide_banner',
    '-nostats',
    '-loglevel',
    'error',
    '-protocol_whitelist',
    o.protokol ?? PROTOKOL_JARINGAN,
    '-rw_timeout',
    '15000000',
    '-i',
    o.url,
    '-t',
    String(o.durasiDetik),
    '-an',
    '-map_metadata',
    '-1',
    ...(o.filter
      ? [
          '-vf',
          o.filter,
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '20',
          '-pix_fmt',
          'yuv420p',
        ]
      : ['-c', 'copy']),
    ...(o.maksByte && o.maksByte > 0 ? ['-fs', String(Math.floor(o.maksByte))] : []),
    '-f',
    'mpegts',
    '-y',
    o.keluar,
  ];
}

/** Remux lokal TS -> MP4 (tanpa URL, tanpa metadata). */
export function argsRemux(masuk: string, keluar: string): string[] {
  return [
    '-hide_banner',
    '-nostats',
    '-loglevel',
    'error',
    '-nostdin',
    '-i',
    masuk,
    '-map_metadata',
    '-1',
    '-fflags',
    '+bitexact',
    '-c',
    'copy',
    '-movflags',
    '+faststart',
    '-f',
    'mp4',
    '-y',
    keluar,
  ];
}

export function argsProbe(berkas: string): string[] {
  return ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', berkas];
}

/** Proses anak untuk perekam: seperti `ProsesAnak` plus stdout dan `berhenti()` (kirim "q" ke stdin). */
export interface ProsesRekam {
  stdout: ReadableStream<Uint8Array> | null;
  stderr: ReadableStream<Uint8Array> | null;
  exited: Promise<number>;
  kill(): void;
  berhenti(): void;
}
export type PemijahRekam = (biner: string, args: string[]) => ProsesRekam;

export const pemijahRekamBun: PemijahRekam = (biner, args) => {
  const p = Bun.spawn([biner, ...args], { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' });
  return {
    stdout: p.stdout,
    stderr: p.stderr,
    exited: p.exited,
    kill: () => p.kill(),
    berhenti: () => {
      try {
        p.stdin.write('q');
        p.stdin.flush();
      } catch {
        // proses sudah berakhir
      }
    },
  };
};

async function bacaEkor(s: ReadableStream<Uint8Array> | null, maks: number): Promise<string> {
  if (!s) return '';
  const dec = new TextDecoder();
  let teks = '';
  for await (const c of s) teks = (teks + dec.decode(c, { stream: true })).slice(-maks);
  return teks;
}

export type KeadaanRekam =
  | 'menyambung'
  | 'merekam'
  | 'memproses'
  | 'selesai'
  | 'gagal'
  | 'dibatalkan';

/** Penyebab gagal yang aman (tanpa URL/teks ffmpeg mentah): kode pendek + keterangan untuk UI dan log. */
export interface AlasanGagal {
  alasan: string;
  teks: string;
}

/** Tebak penyebab dari stderr ffmpeg (sebelum disamarkan; hanya kode generik yang keluar). */
export function klasifikasiGalat(stderr: string): AlasanGagal {
  const e = stderr.toLowerCase();
  if (/certificate|ssl|tls @|handshake/.test(e))
    return {
      alasan: 'SERTIFIKAT',
      teks: 'sertifikat TLS server kamera tidak bisa diverifikasi',
    };
  if (/server returned 40[13]|forbidden|unauthori[sz]ed/.test(e))
    return { alasan: 'DITOLAK', teks: 'server kamera menolak akses' };
  if (/server returned 404|not found/.test(e))
    return { alasan: 'TIDAK_DITEMUKAN', teks: 'alamat aliran tidak ditemukan' };
  if (/connection refused|connection reset|no route|unreachable/.test(e))
    return { alasan: 'SAMBUNGAN_DITOLAK', teks: 'sambungan ke kamera ditolak atau terputus' };
  if (/timed out|timeout|resolve hostname|name or service|getaddrinfo/.test(e))
    return { alasan: 'TIDAK_TERJANGKAU', teks: 'kamera tidak terjangkau (habis waktu atau DNS)' };
  if (/unsupported|unknown encoder|decoder|could not find codec|not currently supported/.test(e))
    return { alasan: 'CODEC', teks: 'codec video tidak didukung' };
  if (/invalid data found/.test(e))
    return { alasan: 'DATA_RUSAK', teks: 'data aliran tidak valid' };
  return { alasan: 'TIDAK_ADA_DATA', teks: 'tidak ada data dari kamera' };
}

export type KodeRekam = 'REKAM_GAGAL' | 'FFMPEG_TIDAK_ADA' | 'HOST_DILARANG' | null;

export interface StatusTugas {
  jenis: 'rekam';
  keadaan: KeadaanRekam;
  kameraId: string;
  nama: string;
  durasiDetik: number;
  hitunganManual: boolean;
  mulai: string;
  /** Sisa detik rekam (null setelah selesai). */
  sisaDetik: number | null;
  ukuranByte: number;
  kode: KodeRekam;
  /** Pesan generik (tanpa URL, tanpa teks ffmpeg). */
  pesan: string | null;
  /** Kode penyebab gagal yang aman (mis. SERTIFIKAT, DITOLAK, CODEC, DURASI_PENDEK); null bila tidak gagal. */
  alasan: string | null;
}

export interface KonteksRekam {
  actor: { id: string; email?: string | null } | null;
  headers?: Headers | null;
}

export interface DepRekam {
  dir: string;
  /** RAHASIA: alamat sumber untuk id kamera; null = tidak tersedia. */
  urlUntuk(kameraId: string): string | null;
  /**
   * Opsional: validasi ulang alamat kamera (SSRF, kamera asal UI) sebelum ffmpeg dijalankan. Melempar bila tidak
   * diizinkan; rekaman gagal `HOST_DILARANG` (tanpa alamat).
   */
  validasiAlamat?(kameraId: string): Promise<void>;
  /** Lokasi kamera untuk nama klip; null = kamera tidak ada di daftar. */
  lokasi(kameraId: string): string | null;
  /** Area privasi kamera; melempar `GalatCctv` bila berkas rusak (rekam ditolak, tutup bukan lolos). */
  privasi(kameraId: string): AreaPrivasi | null;
  ffmpeg(): string;
  ffprobe(): string;
  pemijah: PemijahRekam;
  protokol?: string;
  /** Relay lokal untuk sumber dengan rantai TLS tidak lengkap; dipakai sekali bila sambungan langsung gagal sertifikat. */
  relay?(url: string): Promise<RelayHls>;
  konfig(): KonfigLatih;
  /** Total ukuran `rekaman/` sekarang (byte). */
  terpakaiByte(): number;
  /** Kamera yang sedang diambil snapshot-nya, atau null. */
  snapshotAktif(): string | null;
  /** true bila tugas lain yang berbagi kunci tunggal (ambil frame) sedang berjalan. */
  tugasLainAktif?(): boolean;
  log?(pesan: string, meta?: Record<string, unknown>): void;
  sekarang?(): number;
  durasiMin?: number;
  durasiMaks?: number;
  /** Jeda sebelum `kill` setelah perintah batal (ms). */
  jedaBatalMs?: number;
  audit?(e: {
    aksi: 'rekam' | 'rekam_batal';
    konteks: KonteksRekam;
    meta: Record<string, unknown>;
  }): void;
}

interface Aktif {
  status: StatusTugas;
  rahasia: readonly string[];
  mulaiMs: number;
  batal: boolean;
  ts: string;
  proses: ProsesRekam | null;
  selesai: Promise<void>;
}

export class PerekamKlip {
  private aktif: Aktif | null = null;
  private terakhir: StatusTugas | null = null;

  constructor(private readonly dep: DepRekam) {}

  private sekarang(): number {
    return (this.dep.sekarang ?? Date.now)();
  }

  /** Status tugas yang berjalan, atau yang terakhir selesai (null bila belum pernah). */
  status(): StatusTugas | null {
    const a = this.aktif;
    if (!a) return this.terakhir ? { ...this.terakhir } : null;
    const s = { ...a.status };
    let ukuran = 0;
    try {
      ukuran = statSync(a.ts).size;
    } catch {
      ukuran = 0;
    }
    // Setelah selesai/gagal berkas sementara sudah hilang: pertahankan ukuran akhir dari status.
    if (s.keadaan !== 'selesai' && s.keadaan !== 'gagal' && s.keadaan !== 'dibatalkan')
      s.ukuranByte = ukuran;
    if (s.keadaan === 'menyambung' && ukuran > 0) s.keadaan = 'merekam';
    if (s.keadaan === 'menyambung' || s.keadaan === 'merekam')
      s.sisaDetik = Math.max(0, Math.ceil(s.durasiDetik - (this.sekarang() - a.mulaiMs) / 1000));
    return s;
  }

  get berjalan(): boolean {
    return this.aktif !== null;
  }

  /** Nama klip yang sedang direkam (tidak boleh dihapus), atau null. */
  get namaAktif(): string | null {
    return this.aktif?.status.nama ?? null;
  }

  /** Untuk tes dan penutupan: selesai bila tidak ada tugas. */
  menunggu(): Promise<void> {
    return this.aktif?.selesai ?? Promise.resolve();
  }

  mulai(
    kameraId: string,
    durasiDetik: number,
    hitunganManual: boolean,
    konteks: KonteksRekam,
  ): StatusTugas {
    const min = this.dep.durasiMin ?? 60;
    const maks = this.dep.durasiMaks ?? 600;
    if (!Number.isInteger(durasiDetik) || durasiDetik < min || durasiDetik > maks)
      throw new GalatCctv(
        422,
        'DURASI_TIDAK_VALID',
        `Durasi harus bilangan bulat ${min}-${maks} detik.`,
      );
    const lokasi = this.dep.lokasi(kameraId);
    const url = lokasi === null ? null : this.dep.urlUntuk(kameraId);
    if (lokasi === null || !url)
      throw new GalatCctv(404, 'KAMERA_TIDAK_ADA', 'Kamera tidak ada di daftar CCTV.');
    if (this.aktif || this.dep.tugasLainAktif?.())
      throw new GalatCctv(
        409,
        'TUGAS_BERJALAN',
        'Masih ada tugas alat latih yang berjalan. Tunggu atau batalkan.',
      );
    const cfg = this.dep.konfig();
    const kuota = hitungKuota(this.dep.terpakaiByte(), cfg);
    if (kuota.penuh)
      throw new GalatCctv(
        507,
        'KUOTA_PENUH',
        'Kuota penyimpanan klip penuh. Hapus klip lama lebih dulu.',
      );
    if (this.dep.snapshotAktif() !== null)
      throw new GalatCctv(
        409,
        'KAMERA_SIBUK',
        'Satu kamera sedang diambil gambarnya. Coba lagi sebentar lagi.',
      );
    const privasi = this.dep.privasi(kameraId); // melempar bila berkas privasi rusak
    if (!ambilKunci(kameraId, PEMILIK_REKAM))
      throw new GalatCctv(
        409,
        'KAMERA_SIBUK',
        'Kamera lain sedang dipakai. Tunggu sampai selesai, lalu coba lagi.',
      );

    let a: Aktif;
    try {
      siapkanFolder(this.dep.dir);
      const mulaiMs = this.sekarang();
      const nama = namaUnik(namaDasar(lokasi, mulaiMs), (n) => {
        const j = jalurKlip(this.dep.dir, n);
        return (
          existsSync(j.mp4) ||
          existsSync(j.json) ||
          existsSync(jalurSementara(this.dep.dir, n, 'ts'))
        );
      });
      const ts = jalurSementara(this.dep.dir, nama, 'ts');
      // Tanda nama terpakai selama merekam (berkas kosong; ditimpa ffmpeg).
      writeFileSync(ts, '');
      a = {
        status: {
          jenis: 'rekam',
          keadaan: 'menyambung',
          kameraId,
          nama,
          durasiDetik,
          hitunganManual,
          mulai: new Date(mulaiMs).toISOString(),
          sisaDetik: durasiDetik,
          ukuranByte: 0,
          kode: null,
          pesan: null,
          alasan: null,
        },
        rahasia: turunanRahasia(url),
        mulaiMs,
        batal: false,
        ts,
        proses: null,
        selesai: Promise.resolve(),
      };
    } catch (e) {
      lepasKunci(PEMILIK_REKAM);
      throw e;
    }
    this.aktif = a;
    this.dep.log?.('latih: rekam mulai', {
      kameraId,
      nama: a.status.nama,
      durasiDetik,
      gt: hitunganManual,
    });
    // Audit ditulis setelah alamat lolos validasi ulang (tanpa validasi: langsung, sinkron seperti sebelumnya).
    const auditRekam = () =>
      this.dep.audit?.({
        aksi: 'rekam',
        konteks,
        meta: {
          kameraId,
          nama: a.status.nama,
          durasiDetik,
          hitunganManual,
          privasi: privasi !== null,
        },
      });
    const status = { ...a.status };
    a.selesai = this.jalankan(
      a,
      url,
      filterPrivasi(privasi),
      Math.max(0, kuota.sisaByte),
      privasi !== null,
      auditRekam,
    ).finally(() => {
      lepasKunci(PEMILIK_REKAM);
      const akhir = this.status();
      if (this.aktif === a) this.aktif = null;
      this.terakhir = akhir ? { ...akhir, sisaDetik: null } : null;
    });
    return status;
  }

  /** Batalkan tugas yang berjalan. true bila ada yang dibatalkan. */
  batal(konteks: KonteksRekam): boolean {
    const a = this.aktif;
    if (!a || a.batal || a.status.keadaan === 'memproses') return false;
    a.batal = true;
    this.dep.audit?.({
      aksi: 'rekam_batal',
      konteks,
      meta: { kameraId: a.status.kameraId, nama: a.status.nama },
    });
    a.proses?.berhenti();
    const jeda = this.dep.jedaBatalMs ?? 5000;
    const t = setTimeout(() => a.proses?.kill(), jeda);
    (t as { unref?: () => void }).unref?.();
    return true;
  }

  private aman(teks: string, a: Aktif, maks = 300): string {
    return pesanGalatAman(teks, a.rahasia, maks);
  }

  private gagal(
    a: Aktif,
    kode: Exclude<KodeRekam, null>,
    pesan: string,
    alasan: AlasanGagal | null = null,
  ): void {
    a.status.keadaan = 'gagal';
    a.status.kode = kode;
    a.status.pesan = alasan ? `${pesan.replace(/\.$/, '')}: ${alasan.teks}.` : pesan;
    a.status.alasan = alasan?.alasan ?? null;
    this.dep.log?.('latih: rekam gagal', { nama: a.status.nama, kode, alasan: a.status.alasan });
  }

  private async jalankan(
    a: Aktif,
    url: string,
    filter: string | null,
    sisaByte: number,
    adaPrivasi: boolean,
    auditRekam: () => void = () => {},
  ): Promise<void> {
    const { dir } = this.dep;
    const nama = a.status.nama;
    const mp4Sementara = jalurSementara(dir, nama, 'mp4');
    const hapusSementara = () => {
      for (const f of [a.ts, mp4Sementara]) rmSync(f, { force: true });
    };
    try {
      if (this.dep.validasiAlamat) {
        try {
          await this.dep.validasiAlamat(a.status.kameraId);
        } catch {
          this.gagal(a, 'HOST_DILARANG', 'Alamat kamera ini tidak diizinkan.');
          hapusSementara();
          return;
        }
        // Dibatalkan selagi validasi berjalan: jangan jalankan ffmpeg.
        if (a.batal) {
          hapusSementara();
          a.status.keadaan = 'dibatalkan';
          this.dep.log?.('latih: rekam dibatalkan', { nama });
          return;
        }
      }
      auditRekam();
      const biner = this.dep.ffmpeg();
      const ukuranTsSaatIni = (): number => {
        try {
          return statSync(a.ts).size;
        } catch {
          return 0;
        }
      };
      /** Satu putaran ffmpeg rekam; melempar `FFMPEG_TIDAK_ADA` sebagai null. */
      const rekamSekali = async (
        sumber: string,
      ): Promise<{ kode: number; ekor: string; habisWaktu: boolean } | null> => {
        let habisWaktu = false;
        try {
          a.proses = this.dep.pemijah(
            biner,
            argsRekam({
              url: sumber,
              durasiDetik: a.status.durasiDetik,
              keluar: a.ts,
              filter,
              protokol: this.dep.protokol,
              maksByte: sisaByte,
            }),
          );
        } catch (e) {
          this.dep.log?.('latih: ffmpeg tidak bisa dijalankan', {
            galat: this.aman(String(e instanceof Error ? e.message : e), a, 200),
          });
          return null;
        }
        const proses = a.proses;
        const timer = setTimeout(
          () => {
            habisWaktu = true;
            proses.kill();
          },
          (a.status.durasiDetik + TAMBAHAN_BATAS_DETIK) * 1000,
        );
        try {
          void bacaEkor(proses.stdout, 1);
          const [k, e] = await Promise.all([proses.exited, bacaEkor(proses.stderr, 4000)]);
          return { kode: k, ekor: e, habisWaktu };
        } finally {
          clearTimeout(timer);
        }
      };

      let hasilRekam = await rekamSekali(url);
      if (!hasilRekam) {
        this.gagal(
          a,
          'FFMPEG_TIDAK_ADA',
          'ffmpeg tidak bisa dijalankan di server (cek FFMPEG_PATH).',
        );
        hapusSementara();
        return;
      }
      // Rantai sertifikat server tidak lengkap: ffmpeg gagal, tetapi relay lokal (AIA) bisa menyambung.
      if (
        !a.batal &&
        ukuranTsSaatIni() === 0 &&
        this.dep.relay &&
        klasifikasiGalat(hasilRekam.ekor).alasan === 'SERTIFIKAT'
      ) {
        this.dep.log?.('latih: sambungan langsung gagal sertifikat, mencoba lewat relay lokal', {
          nama,
        });
        let relay: RelayHls | null = null;
        try {
          relay = await this.dep.relay(url);
          const ulang = await rekamSekali(relay.url);
          if (ulang) hasilRekam = ulang;
        } catch (e) {
          this.dep.log?.('latih: relay lokal gagal', {
            galat: this.aman(String(e instanceof Error ? e.message : e), a, 200),
          });
        } finally {
          relay?.tutup();
        }
      }
      const { kode, ekor, habisWaktu } = hasilRekam;

      if (a.batal) {
        hapusSementara();
        a.status.keadaan = 'dibatalkan';
        this.dep.log?.('latih: rekam dibatalkan', { nama });
        return;
      }
      if (ekor.trim())
        this.dep.log?.('latih: ffmpeg rekam melapor', {
          kode,
          stderr: this.aman(ekor.trim().slice(-300), a, 200),
        });
      if (habisWaktu) this.dep.log?.('latih: rekam melewati batas waktu', { nama });

      // Selesai atau terputus: bila TS sudah cukup panjang, tetap dipakai.
      a.status.keadaan = 'memproses';
      if (ukuranTsSaatIni() === 0) {
        this.gagal(a, 'REKAM_GAGAL', 'Rekaman gagal', klasifikasiGalat(ekor));
        hapusSementara();
        return;
      }
      const remux = this.dep.pemijah(biner, argsRemux(a.ts, mp4Sementara));
      const [kr, er] = await Promise.all([
        remux.exited,
        bacaEkor(remux.stderr, 2000),
        bacaEkor(remux.stdout, 1),
      ]);
      if (kr !== 0) {
        this.dep.log?.('latih: remux gagal', { stderr: this.aman(er.slice(-200), a, 200) });
        this.gagal(a, 'REKAM_GAGAL', 'Rekaman gagal diproses', {
          alasan: 'REMUX',
          teks:
            klasifikasiGalat(er).alasan === 'CODEC'
              ? 'codec tidak bisa dimasukkan ke MP4'
              : 'berkas rekaman tidak bisa diproses',
        });
        hapusSementara();
        return;
      }
      const durasi = await this.ukurDurasi(mp4Sementara, a);
      if (durasi === null || durasi < a.status.durasiDetik * RASIO_DURASI_MIN) {
        this.dep.log?.('latih: durasi klip terlalu pendek', {
          nama,
          durasi,
          diminta: a.status.durasiDetik,
        });
        this.gagal(a, 'REKAM_GAGAL', 'Rekaman gagal', {
          alasan: 'DURASI_PENDEK',
          teks:
            durasi === null
              ? 'klip tidak terbaca (durasi tidak diketahui)'
              : 'durasi klip terlalu pendek dari yang diminta',
        });
        hapusSementara();
        return;
      }
      const ukuran = statSync(mp4Sementara).size;
      const meta: MetaKlip = {
        kameraId: a.status.kameraId,
        nama,
        mulai: a.status.mulai,
        durasiDetik: Math.round(durasi * 10) / 10,
        ukuranByte: ukuran,
        privasi: adaPrivasi,
        gt: a.status.hitunganManual,
        status: kode === 0 && !habisWaktu ? 'ok' : 'terpotong',
        frameDiambil: null,
      };
      const j = jalurKlip(dir, nama);
      const jsonTmp = `${j.json}.tmp`;
      writeFileSync(jsonTmp, `${JSON.stringify(meta, null, 2)}\n`);
      renameSync(jsonTmp, j.json);
      renameSync(mp4Sementara, j.mp4);
      rmSync(a.ts, { force: true });
      a.status.keadaan = 'selesai';
      a.status.ukuranByte = ukuran;
      this.dep.log?.('latih: rekam selesai', {
        nama,
        durasi: meta.durasiDetik,
        ukuranByte: ukuran,
        status: meta.status,
      });
    } catch (e) {
      this.dep.log?.('latih: rekam galat', {
        galat: this.aman(String(e instanceof Error ? e.message : e), a, 200),
      });
      this.gagal(a, 'REKAM_GAGAL', 'Rekaman gagal. Coba lagi.');
      hapusSementara();
    }
  }

  /** Durasi (detik) lewat ffprobe; fallback `ffmpeg -i` bila ffprobe tak ada. null bila tak terbaca. */
  private async ukurDurasi(berkas: string, a: Aktif): Promise<number | null> {
    try {
      const p = this.dep.pemijah(this.dep.ffprobe(), argsProbe(berkas));
      const [kode, keluar] = await Promise.all([
        p.exited,
        bacaEkor(p.stdout, 200),
        bacaEkor(p.stderr, 1),
      ]);
      const n = Number(keluar.trim().split('\n')[0]);
      if (kode === 0 && Number.isFinite(n) && n > 0) return n;
      return null;
    } catch {
      // ffprobe tidak ada: baca "Duration:" dari stderr ffmpeg
    }
    try {
      const p = this.dep.pemijah(this.dep.ffmpeg(), ['-hide_banner', '-nostdin', '-i', berkas]);
      const [, err] = await Promise.all([
        p.exited,
        bacaEkor(p.stderr, 4000),
        bacaEkor(p.stdout, 1),
      ]);
      const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(err);
      if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    } catch (e) {
      this.dep.log?.('latih: durasi tak terbaca', {
        galat: this.aman(String(e instanceof Error ? e.message : e), a, 100),
      });
    }
    return null;
  }
}

export function bacaMeta(jalurJson: string): MetaKlip | null {
  try {
    const m = JSON.parse(readFileSync(jalurJson, 'utf8')) as Partial<MetaKlip>;
    if (
      typeof m.nama !== 'string' ||
      typeof m.mulai !== 'string' ||
      !Number.isFinite(Date.parse(m.mulai))
    )
      return null;
    return {
      kameraId: String(m.kameraId ?? ''),
      nama: m.nama,
      mulai: m.mulai,
      durasiDetik: Number(m.durasiDetik) || 0,
      ukuranByte: Number(m.ukuranByte) || 0,
      privasi: Boolean(m.privasi),
      gt: Boolean(m.gt),
      status: m.status === 'terpotong' ? 'terpotong' : 'ok',
      frameDiambil: typeof m.frameDiambil === 'string' ? m.frameDiambil : null,
    };
  } catch {
    return null;
  }
}
