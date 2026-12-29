/**
 * Ambil frame dari klip LOKAL (tanpa URL CCTV) untuk dilabel. Tugas tunggal bersama perekam: progres lewat
 * `GET /tugas`, bisa dibatalkan. ffmpeg menulis ke `frame/.sementara/` lalu dipindah ke `frame/` bila sukses,
 * jadi `frame/` tidak pernah berisi hasil setengah jalan. Nama hasil `<klip>_f%06d.jpg` (dikenali
 * `siapkan_dataset.py`). Metadata per klip di `frame/.meta/<klip>.json` (termasuk tanda GT, dipakai langkah dataset
 * agar grupnya dipaksa ke test).
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { GalatCctv } from '../cctv/galat';
import { dirFrame, dirFrameMeta, dirFrameSementara, jalurKlip, siapkanFolder } from './jalur';
import { RE_NAMA_KLIP } from './nama';
import { bacaMeta, type KonteksRekam, type PemijahRekam } from './rekam';
import type { MetaKlip } from './retensi';

export const INTERVAL_MIN_DETIK = 0.5;
export const INTERVAL_MAKS_DETIK = 30;
export const INTERVAL_BAWAAN_DETIK = 2.5;
export const MAKS_FRAME_PER_KLIP = 400;
/** Filter `mpdecimate` yang sama dengan latih/PANDUAN.md bagian C. */
export const FILTER_MPDECIMATE = 'mpdecimate=hi=64*12:lo=64*5:frac=0.33,setpts=N/FRAME_RATE/TB';
export const BATAS_WAKTU_FRAME_MS = 10 * 60_000;

/** `<klip>_f<6 digit>.jpg`; grup 1 = nama klip. */
export const RE_BERKAS_FRAME = new RegExp(
  `^(${RE_NAMA_KLIP.source.slice(1, -1)})_f(\\d{6})\\.jpg$`,
);

export interface OpsiArgsFrame {
  masuk: string;
  /** Pola keluaran, mis. `<dir>/<klip>_f%06d.jpg`. */
  pola: string;
  intervalDetik: number;
  buangMirip: boolean;
  maksFrame?: number;
}

/** Argumen ffmpeg ambil frame (murni; tanpa URL, tanpa metadata). */
export function argsFrame(o: OpsiArgsFrame): string[] {
  const vf = `fps=1/${o.intervalDetik}${o.buangMirip ? `,${FILTER_MPDECIMATE}` : ''}`;
  return [
    '-hide_banner',
    '-nostats',
    '-loglevel',
    'error',
    '-i',
    o.masuk,
    '-vf',
    vf,
    '-fps_mode',
    'vfr',
    '-q:v',
    '2',
    '-frames:v',
    String(o.maksFrame ?? MAKS_FRAME_PER_KLIP),
    '-y',
    o.pola,
  ];
}

export function perkiraanFrame(
  durasiDetik: number | null,
  intervalDetik: number,
  maks = MAKS_FRAME_PER_KLIP,
): number {
  if (!durasiDetik || durasiDetik <= 0) return maks;
  return Math.max(1, Math.min(maks, Math.ceil(durasiDetik / intervalDetik)));
}

export function intervalSah(n: unknown): n is number {
  return (
    typeof n === 'number' &&
    Number.isFinite(n) &&
    n >= INTERVAL_MIN_DETIK &&
    n <= INTERVAL_MAKS_DETIK
  );
}

export type KeadaanFrame = 'berjalan' | 'selesai' | 'gagal' | 'dibatalkan';

export interface StatusFrame {
  jenis: 'frame';
  keadaan: KeadaanFrame;
  /** Nama klip sumber. */
  nama: string;
  intervalDetik: number;
  buangMirip: boolean;
  gt: boolean;
  mulai: string;
  jumlahFrame: number;
  perkiraanFrame: number;
  kode: 'FRAME_GAGAL' | 'FFMPEG_TIDAK_ADA' | null;
  pesan: string | null;
  /** true bila klip sumber dihapus otomatis setelah sukses. */
  klipDihapus: boolean;
}

export interface MetaFrame {
  klip: string;
  kameraId: string | null;
  gt: boolean;
  intervalDetik: number;
  buangMirip: boolean;
  jumlah: number;
  diambil: string;
}

export function bacaMetaFrame(dir: string, klip: string): MetaFrame | null {
  if (!RE_NAMA_KLIP.test(klip)) return null;
  try {
    const m = JSON.parse(
      readFileSync(path.join(dirFrameMeta(dir), `${klip}.json`), 'utf8'),
    ) as Partial<MetaFrame>;
    return {
      klip,
      kameraId: typeof m.kameraId === 'string' ? m.kameraId : null,
      gt: Boolean(m.gt),
      intervalDetik: Number(m.intervalDetik) || 0,
      buangMirip: Boolean(m.buangMirip),
      jumlah: Number(m.jumlah) || 0,
      diambil: typeof m.diambil === 'string' ? m.diambil : '',
    };
  } catch {
    return null;
  }
}

export interface DepFrame {
  dir: string;
  ffmpeg(): string;
  pemijah: PemijahRekam;
  /** true bila tugas lain (rekam, python) sedang berjalan. */
  lainAktif(): boolean;
  /** Dipanggil setelah sukses; mengembalikan true bila klip sumber dihapus otomatis. */
  setelahSukses(e: { nama: string; gt: boolean; jumlah: number; meta: MetaKlip | null }): boolean;
  log?(pesan: string, meta?: Record<string, unknown>): void;
  sekarang?(): number;
  jedaBatalMs?: number;
  batasWaktuMs?: number;
  audit?(e: {
    aksi: 'frame' | 'batal';
    konteks: KonteksRekam;
    meta: Record<string, unknown>;
  }): void;
}

interface Aktif {
  status: StatusFrame;
  batal: boolean;
  proses: ReturnType<PemijahRekam> | null;
  selesai: Promise<void>;
}

async function bacaEkor(s: ReadableStream<Uint8Array> | null, maks: number): Promise<string> {
  if (!s) return '';
  const dec = new TextDecoder();
  let teks = '';
  for await (const c of s) teks = (teks + dec.decode(c, { stream: true })).slice(-maks);
  return teks;
}

export class PengambilFrame {
  private aktif: Aktif | null = null;
  private terakhir: StatusFrame | null = null;

  constructor(private readonly dep: DepFrame) {}

  get berjalan(): boolean {
    return this.aktif !== null;
  }

  get namaAktif(): string | null {
    return this.aktif?.status.nama ?? null;
  }

  private sementara(klip: string): string[] {
    try {
      return readdirSync(dirFrameSementara(this.dep.dir)).filter((f) => f.startsWith(`${klip}_f`));
    } catch {
      return [];
    }
  }

  status(): StatusFrame | null {
    const a = this.aktif;
    if (!a) return this.terakhir ? { ...this.terakhir } : null;
    const s = { ...a.status };
    if (s.keadaan === 'berjalan') s.jumlahFrame = this.sementara(s.nama).length;
    return s;
  }

  menunggu(): Promise<void> {
    return this.aktif?.selesai ?? Promise.resolve();
  }

  /** Mulai (validasi klip/GT/frame-sudah-ada dilakukan pemanggil). Tugas berjalan di latar belakang. */
  mulai(
    nama: string,
    o: { intervalDetik: number; buangMirip: boolean; gt: boolean },
    meta: MetaKlip | null,
    konteks: KonteksRekam,
  ): StatusFrame {
    if (this.aktif || this.dep.lainAktif())
      throw new GalatCctv(
        409,
        'TUGAS_BERJALAN',
        'Masih ada tugas alat latih yang berjalan. Tunggu atau batalkan.',
      );
    const j = jalurKlip(this.dep.dir, nama);
    if (!existsSync(j.mp4)) throw new GalatCctv(404, 'KLIP_TIDAK_ADA', 'Klip tidak ditemukan.');
    siapkanFolder(this.dep.dir);
    for (const f of this.sementara(nama))
      rmSync(path.join(dirFrameSementara(this.dep.dir), f), { force: true });
    const a: Aktif = {
      status: {
        jenis: 'frame',
        keadaan: 'berjalan',
        nama,
        intervalDetik: o.intervalDetik,
        buangMirip: o.buangMirip,
        gt: o.gt,
        mulai: new Date((this.dep.sekarang ?? Date.now)()).toISOString(),
        jumlahFrame: 0,
        perkiraanFrame: perkiraanFrame(meta?.durasiDetik ?? null, o.intervalDetik),
        kode: null,
        pesan: null,
        klipDihapus: false,
      },
      batal: false,
      proses: null,
      selesai: Promise.resolve(),
    };
    this.aktif = a;
    this.dep.log?.('latih: ambil frame mulai', {
      nama,
      intervalDetik: o.intervalDetik,
      buangMirip: o.buangMirip,
      gt: o.gt,
    });
    this.dep.audit?.({
      aksi: 'frame',
      konteks,
      meta: {
        klip: nama,
        kameraId: meta?.kameraId ?? null,
        intervalDetik: o.intervalDetik,
        buangMirip: o.buangMirip,
        gt: o.gt,
      },
    });
    const awal = { ...a.status };
    a.selesai = this.jalankan(a, j.mp4, meta).finally(() => {
      const akhir = this.status();
      if (this.aktif === a) this.aktif = null;
      this.terakhir = akhir;
    });
    return awal;
  }

  batal(konteks: KonteksRekam): boolean {
    const a = this.aktif;
    if (!a || a.batal || a.status.keadaan !== 'berjalan') return false;
    a.batal = true;
    this.dep.audit?.({
      aksi: 'batal',
      konteks,
      meta: { klip: a.status.nama, jenis: 'frame' },
    });
    a.proses?.berhenti();
    const t = setTimeout(() => a.proses?.kill(), this.dep.jedaBatalMs ?? 5000);
    (t as { unref?: () => void }).unref?.();
    return true;
  }

  private buangSementara(nama: string): void {
    for (const f of this.sementara(nama))
      rmSync(path.join(dirFrameSementara(this.dep.dir), f), { force: true });
  }

  private gagal(a: Aktif, kode: 'FRAME_GAGAL' | 'FFMPEG_TIDAK_ADA', pesan: string): void {
    a.status.keadaan = 'gagal';
    a.status.kode = kode;
    a.status.pesan = pesan;
    this.dep.log?.('latih: ambil frame gagal', { nama: a.status.nama, kode });
  }

  private async jalankan(a: Aktif, mp4: string, meta: MetaKlip | null): Promise<void> {
    const { dir } = this.dep;
    const nama = a.status.nama;
    const tmp = dirFrameSementara(dir);
    try {
      let proses: ReturnType<PemijahRekam>;
      try {
        proses = this.dep.pemijah(
          this.dep.ffmpeg(),
          argsFrame({
            masuk: mp4,
            pola: path.join(tmp, `${nama}_f%06d.jpg`),
            intervalDetik: a.status.intervalDetik,
            buangMirip: a.status.buangMirip,
          }),
        );
      } catch {
        this.gagal(
          a,
          'FFMPEG_TIDAK_ADA',
          'ffmpeg tidak bisa dijalankan di server (cek FFMPEG_PATH).',
        );
        return;
      }
      a.proses = proses;
      let habisWaktu = false;
      const timer = setTimeout(() => {
        habisWaktu = true;
        proses.kill();
      }, this.dep.batasWaktuMs ?? BATAS_WAKTU_FRAME_MS);
      let kode = 1;
      let ekor = '';
      try {
        void bacaEkor(proses.stdout, 1);
        [kode, ekor] = await Promise.all([proses.exited, bacaEkor(proses.stderr, 2000)]);
      } finally {
        clearTimeout(timer);
      }
      if (a.batal) {
        this.buangSementara(nama);
        a.status.keadaan = 'dibatalkan';
        this.dep.log?.('latih: ambil frame dibatalkan', { nama });
        return;
      }
      if (ekor.trim())
        this.dep.log?.('latih: ffmpeg frame melapor', { kode, stderr: ekor.trim().slice(-200) });
      const berkas = this.sementara(nama)
        .filter((f) => RE_BERKAS_FRAME.test(f))
        .sort();
      if (kode !== 0 || habisWaktu || berkas.length === 0) {
        this.buangSementara(nama);
        this.gagal(
          a,
          'FRAME_GAGAL',
          berkas.length === 0 && kode === 0
            ? 'Tidak ada frame yang dihasilkan (klip terlalu pendek atau semua frame mirip).'
            : habisWaktu
              ? 'Ambil frame melewati batas waktu.'
              : 'Ambil frame gagal. Klip mungkin rusak.',
        );
        return;
      }
      mkdirSync(dirFrame(dir), { recursive: true });
      for (const f of berkas) renameSync(path.join(tmp, f), path.join(dirFrame(dir), f));
      const metaFrame: MetaFrame = {
        klip: nama,
        kameraId: meta?.kameraId ?? null,
        gt: a.status.gt,
        intervalDetik: a.status.intervalDetik,
        buangMirip: a.status.buangMirip,
        jumlah: berkas.length,
        diambil: new Date((this.dep.sekarang ?? Date.now)()).toISOString(),
      };
      mkdirSync(dirFrameMeta(dir), { recursive: true });
      const mj = path.join(dirFrameMeta(dir), `${nama}.json`);
      writeFileSync(`${mj}.tmp`, `${JSON.stringify(metaFrame, null, 2)}\n`);
      renameSync(`${mj}.tmp`, mj);
      a.status.jumlahFrame = berkas.length;
      a.status.klipDihapus = this.dep.setelahSukses({
        nama,
        gt: a.status.gt,
        jumlah: berkas.length,
        meta,
      });
      a.status.keadaan = 'selesai';
      this.dep.log?.('latih: ambil frame selesai', {
        nama,
        jumlah: berkas.length,
        klipDihapus: a.status.klipDihapus,
      });
    } catch (e) {
      this.buangSementara(nama);
      this.dep.log?.('latih: ambil frame galat', {
        galat: String(e instanceof Error ? e.message : e).slice(0, 200),
      });
      this.gagal(a, 'FRAME_GAGAL', 'Ambil frame gagal. Coba lagi.');
    }
  }
}

export { bacaMeta };
