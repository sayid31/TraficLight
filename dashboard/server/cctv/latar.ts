/**
 * Gambar latar per kamera CCTV untuk pengukur antrean piksel (`server/lalin/antrean.ts`).
 * Catatan 28 Des 2026: panel "Gambar latar antrean" dihapus dari halaman Kamera (fitur latar antrean dibekukan);
 * endpoint tetap ada tetapi belum dipakai UI.
 *
 * Cara kerja (keputusan pengguna 25 Nov 2026: boleh menyimpan SATU gambar latar per kamera, area privasi ditutup
 * hitam; pembaruan manual, tanda "basi" setelah 6 jam):
 *  - N frame rgb24 diambil merata selama D detik dari aliran live, HANYA di memori (tidak ada video/segmen ke disk).
 *  - Median per piksel per kanal, setara `np.median(np.stack(frames), axis=0).astype(np.uint8)` pada
 *    `build_background` (`riset/asset/yolo_traffic.py`): N ganjil = nilai tengah; N genap = rata-rata dua nilai tengah
 *    lalu DIPOTONG ke bawah (astype uint8 memotong, bukan membulatkan): `(a + b) >> 1`.
 *  - Area privasi (`storage/privasi-cctv.json`) ditutup hitam pada hasil median SEBELUM ditulis.
 *  - Disimpan atomik: `storage/frame/<id>/latar.png` (PNG RGB 8-bit) + `latar.json` (angka saja).
 *  - Kunci satu-kamera: bila sesi live sedang menayangkan kamera YANG SAMA, frame diambil dari sesi itu (tanpa
 *    sambungan kedua ke CCTV); kamera lain tayang = 409; tanpa sesi = sambungan sendiri sementara yang memegang
 *    kunci satu-kamera selama pengambilan (dibatasi waktu, ditutup setelah selesai/batal/gagal).
 *  - Memori: tumpukan N x lebar x tinggi x 3 byte (urutan piksel-mayor) dibatasi `LATAR_MAKS_MB`; bila tidak muat,
 *    N dikurangi. Median dihitung per piksel dengan quickselect di tempat (tanpa salinan kedua), dicicil supaya
 *    event loop tidak macet.
 * Env (opsional): LATAR_FRAME (bawaan 60), LATAR_DURASI_DETIK (bawaan 600), LATAR_MAKS_MB (bawaan 200).
 * Alamat kamera tidak pernah masuk status, log, atau galat (pesan generik; teks sumber disamarkan).
 */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import type { FrameMentah, SumberVideo } from '../deteksi/sumber';
import type { Citra } from '../lalin/citra';
import { jalurFrame } from '../penanda/frame';
import { GalatPenanda } from '../penanda/layanan';
import { GalatCctv } from './galat';
import { pesanGalatAman } from './penyamaran';
import type { AreaPrivasi } from './snapshot';

export const BATAS_BASI_MS = 6 * 3600_000;
export const FRAME_BAWAAN = 60;
export const DURASI_BAWAAN_DETIK = 600;
export const MAKS_MB_BAWAAN = 200;
/** Paling sedikit frame agar median bermakna. */
export const FRAME_MIN = 3;
export const DIMENSI_MAKS_LATAR = 4096;
export const PESAN_TIDAK_COCOK = 'Gambar latar tidak cocok, buat ulang.';

// ------------------------------------------------------------------------------------------- median

/**
 * Tumpukan frame urutan piksel-mayor: nilai frame k untuk byte p ada di `data[p * kapasitas + k]`, sehingga median
 * satu piksel dihitung pada potongan bersebelahan.
 */
export class TumpukanFrame {
  readonly data: Uint8Array;
  n = 0;
  constructor(
    readonly byteFrame: number,
    readonly kapasitas: number,
  ) {
    this.data = new Uint8Array(byteFrame * kapasitas);
  }

  tambah(f: Uint8Array): void {
    if (f.length !== this.byteFrame) throw new Error('ukuran frame berubah');
    if (this.n >= this.kapasitas) throw new Error('tumpukan penuh');
    const { data, kapasitas } = this;
    const k = this.n;
    for (let p = 0, o = k; p < f.length; p++, o += kapasitas) data[o] = f[p] as number;
    this.n++;
  }
}

/** Elemen ke-k (0-based, urut naik) dari a[lo..hi] di tempat (quickselect Hoare). */
function pilihKe(a: Uint8Array, lo0: number, hi0: number, k: number): number {
  let lo = lo0;
  let hi = hi0;
  while (lo < hi) {
    const pivot = a[(lo + hi) >> 1] as number;
    let i = lo;
    let j = hi;
    while (i <= j) {
      while ((a[i] as number) < pivot) i++;
      while ((a[j] as number) > pivot) j--;
      if (i <= j) {
        const t = a[i] as number;
        a[i] = a[j] as number;
        a[j] = t;
        i++;
        j--;
      }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else break;
  }
  return a[k] as number;
}

/**
 * Median per byte (piksel x kanal) dari tumpukan, setara `np.median(...).astype(np.uint8)`. Merusak urutan isi
 * tumpukan (di tempat). `cicil` dipanggil tiap `blok` byte (mis. untuk memberi giliran event loop / cek batal).
 */
export async function medianTumpukan(
  t: TumpukanFrame,
  cicil?: () => Promise<void> | void,
  blok = 131_072,
): Promise<Uint8Array> {
  const n = t.n;
  if (n < 1) throw new Error('tumpukan kosong');
  const hasil = new Uint8Array(t.byteFrame);
  const { data, kapasitas } = t;
  const atas = n >> 1;
  const genap = n % 2 === 0;
  for (let p = 0; p < t.byteFrame; p++) {
    const lo = p * kapasitas;
    const hi = lo + n - 1;
    const b = pilihKe(data, lo, hi, lo + atas);
    if (genap) {
      // nilai tengah bawah = maksimum bagian kiri (semua <= b setelah quickselect)
      let a = data[lo] as number;
      for (let i = lo + 1; i < lo + atas; i++) if ((data[i] as number) > a) a = data[i] as number;
      hasil[p] = (a + b) >> 1;
    } else hasil[p] = b;
    if (cicil && (p + 1) % blok === 0) await cicil();
  }
  return hasil;
}

/** Median langsung dari daftar frame (tes/alat bantu). */
export function medianFrame(frames: readonly Uint8Array[]): Promise<Uint8Array> {
  const t = new TumpukanFrame(frames[0]?.length ?? 0, frames.length);
  for (const f of frames) t.tambah(f);
  return medianTumpukan(t);
}

// ------------------------------------------------------------------------------------------- privasi

/**
 * Tutup hitam area privasi pada citra rgb24 di tempat, mengikuti `filterPrivasi` (ffmpeg drawbox): kotak
 * x = iw*x, y = ih*y, w = iw*lebar, h = ih*tinggi; lingkaran ditutup sebagai kotak pembatasnya (jari-jari terhadap
 * LEBAR). Koordinat dipotong ke bilangan bulat lalu dijepit ke batas citra.
 */
export function tutupPrivasi(
  data: Uint8Array,
  lebar: number,
  tinggi: number,
  p: AreaPrivasi | null,
): void {
  if (!p) return;
  const isi = (x: number, y: number, w: number, h: number) => {
    const x0 = Math.max(0, Math.trunc(x));
    const y0 = Math.max(0, Math.trunc(y));
    const x1 = Math.min(lebar, Math.trunc(x) + Math.trunc(w));
    const y1 = Math.min(tinggi, Math.trunc(y) + Math.trunc(h));
    for (let yy = y0; yy < y1; yy++)
      if (x1 > x0) data.fill(0, (yy * lebar + x0) * 3, (yy * lebar + x1) * 3);
  };
  for (const k of p.kotak) isi(lebar * k.x, tinggi * k.y, lebar * k.lebar, tinggi * k.tinggi);
  for (const l of p.lingkaran)
    isi(lebar * l.x - lebar * l.r, tinggi * l.y - lebar * l.r, 2 * lebar * l.r, 2 * lebar * l.r);
}

// ------------------------------------------------------------------------------------------- PNG

const TABEL_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(b: Uint8Array, awal = 0xffffffff): number {
  let c = awal;
  for (let i = 0; i < b.length; i++)
    c = (TABEL_CRC[(c ^ (b[i] as number)) & 0xff] as number) ^ (c >>> 8);
  return c;
}

function potongan(jenis: string, isi: Uint8Array): Uint8Array {
  const b = new Uint8Array(12 + isi.length);
  const v = new DataView(b.buffer);
  v.setUint32(0, isi.length);
  for (let i = 0; i < 4; i++) b[4 + i] = jenis.charCodeAt(i);
  b.set(isi, 8);
  v.setUint32(8 + isi.length, (crc32(b.subarray(4, 8 + isi.length)) ^ 0xffffffff) >>> 0);
  return b;
}

const TANDA_PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

/** PNG RGB 8-bit tanpa interlace (filter 0 per baris). Deterministik: byte sama untuk piksel sama. */
export function kodePng(rgb: Uint8Array, lebar: number, tinggi: number): Uint8Array {
  if (rgb.length !== lebar * tinggi * 3) throw new Error('ukuran data PNG salah');
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, lebar);
  v.setUint32(4, tinggi);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const baris = lebar * 3;
  const mentah = new Uint8Array((baris + 1) * tinggi);
  for (let y = 0; y < tinggi; y++)
    mentah.set(rgb.subarray(y * baris, (y + 1) * baris), y * (baris + 1) + 1);
  const idat = new Uint8Array(deflateSync(mentah, { level: 6 }));
  const bagian = [
    TANDA_PNG,
    potongan('IHDR', ihdr),
    potongan('IDAT', idat),
    potongan('IEND', new Uint8Array(0)),
  ];
  const hasil = new Uint8Array(bagian.reduce((s, x) => s + x.length, 0));
  let o = 0;
  for (const x of bagian) {
    hasil.set(x, o);
    o += x.length;
  }
  return hasil;
}

/** Dimensi PNG dari IHDR (tanpa dekode). */
export function dimensiPng(b: Uint8Array): { lebar: number; tinggi: number } | null {
  if (b.length < 33) return null;
  for (let i = 0; i < 8; i++) if (b[i] !== TANDA_PNG[i]) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { lebar: v.getUint32(16), tinggi: v.getUint32(20) };
}

/** Dekode PNG RGB 8-bit tanpa interlace (semua 5 filter baris). null bila format lain/rusak. */
export function dekodePng(b: Uint8Array): Citra | null {
  try {
    const dim = dimensiPng(b);
    if (!dim) return null;
    const { lebar, tinggi } = dim;
    if (lebar < 1 || tinggi < 1 || lebar > DIMENSI_MAKS_LATAR || tinggi > DIMENSI_MAKS_LATAR)
      return null;
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (b[24] !== 8 || b[25] !== 2 || b[28] !== 0) return null;
    const idat: Uint8Array[] = [];
    let o = 8;
    while (o + 8 <= b.length) {
      const pj = v.getUint32(o);
      const jenis = String.fromCharCode(
        b[o + 4] as number,
        b[o + 5] as number,
        b[o + 6] as number,
        b[o + 7] as number,
      );
      if (o + 12 + pj > b.length) return null;
      if (jenis === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + pj));
      if (jenis === 'IEND') break;
      o += 12 + pj;
    }
    const gabung = new Uint8Array(idat.reduce((s, x) => s + x.length, 0));
    let p = 0;
    for (const x of idat) {
      gabung.set(x, p);
      p += x.length;
    }
    const mentah = new Uint8Array(inflateSync(gabung));
    const baris = lebar * 3;
    if (mentah.length < (baris + 1) * tinggi) return null;
    const data = new Uint8Array(baris * tinggi);
    for (let y = 0; y < tinggi; y++) {
      const f = mentah[y * (baris + 1)] as number;
      const src = y * (baris + 1) + 1;
      const dst = y * baris;
      for (let x = 0; x < baris; x++) {
        const r = mentah[src + x] as number;
        const a = x >= 3 ? (data[dst + x - 3] as number) : 0;
        const u = y > 0 ? (data[dst - baris + x] as number) : 0;
        const c = x >= 3 && y > 0 ? (data[dst - baris + x - 3] as number) : 0;
        let nilai: number;
        if (f === 0) nilai = r;
        else if (f === 1) nilai = r + a;
        else if (f === 2) nilai = r + u;
        else if (f === 3) nilai = r + ((a + u) >> 1);
        else if (f === 4) {
          const pp = a + u - c;
          const pa = Math.abs(pp - a);
          const pb = Math.abs(pp - u);
          const pc = Math.abs(pp - c);
          nilai = r + (pa <= pb && pa <= pc ? a : pb <= pc ? u : c);
        } else return null;
        data[dst + x] = nilai & 0xff;
      }
    }
    return { lebar, tinggi, data };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------------------------------- berkas

export interface MetadataLatar {
  lebar: number;
  tinggi: number;
  jumlahFrame: number;
  /** ISO: frame pertama dan terakhir diambil. */
  mulai: string;
  selesai: string;
  /** ISO: kapan ditulis ke disk. */
  ditulis: string;
  sha256: string;
  /** Asal frame: menumpang sesi live yang sama, atau sambungan sendiri sementara. */
  mode: ModeLatar;
  privasiDitutup: boolean;
  penulis: { id: string; nama: string };
}

export interface StatusLatar {
  ada: boolean;
  lebar: number | null;
  tinggi: number | null;
  jumlahFrame: number | null;
  mulai: string | null;
  selesai: string | null;
  ditulis: string | null;
  sha256: string | null;
  byte: number | null;
  umurMs: number | null;
  basi: boolean;
}

const KOSONG: StatusLatar = {
  ada: false,
  lebar: null,
  tinggi: null,
  jumlahFrame: null,
  mulai: null,
  selesai: null,
  ditulis: null,
  sha256: null,
  byte: null,
  umurMs: null,
  basi: false,
};

/** Jalur `latar.png`/`latar.json` (id divalidasi lewat `jalurFrame`; GalatCctv 400 bila tidak valid). */
export function jalurLatar(kameraId: string): { png: string; json: string } {
  let acuan: string;
  try {
    acuan = jalurFrame(kameraId);
  } catch (e) {
    if (e instanceof GalatPenanda) throw new GalatCctv(e.status, e.code, e.message);
    throw e;
  }
  const dir = path.dirname(acuan);
  return { png: path.join(dir, 'latar.png'), json: path.join(dir, 'latar.json') };
}

function tulisAtomik(tujuan: string, isi: Uint8Array | string): void {
  const sementara = `${tujuan}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    writeFileSync(sementara, isi);
    renameSync(sementara, tujuan);
  } catch (e) {
    rmSync(sementara, { force: true });
    throw e;
  }
}

/** Tulis gambar latar (sudah ditutup privasi) + metadata secara atomik. */
export function simpanLatar(o: {
  kameraId: string;
  rgb: Uint8Array;
  lebar: number;
  tinggi: number;
  jumlahFrame: number;
  mulaiMs: number;
  selesaiMs: number;
  mode: ModeLatar;
  privasiDitutup: boolean;
  penulis: { id: string; nama: string };
  sekarang?: () => number;
}): MetadataLatar {
  const { png, json } = jalurLatar(o.kameraId);
  const isi = kodePng(o.rgb, o.lebar, o.tinggi);
  const meta: MetadataLatar = {
    lebar: o.lebar,
    tinggi: o.tinggi,
    jumlahFrame: o.jumlahFrame,
    mulai: new Date(o.mulaiMs).toISOString(),
    selesai: new Date(o.selesaiMs).toISOString(),
    ditulis: new Date((o.sekarang ?? Date.now)()).toISOString(),
    sha256: createHash('sha256').update(isi).digest('hex'),
    mode: o.mode,
    privasiDitutup: o.privasiDitutup,
    penulis: o.penulis,
  };
  try {
    mkdirSync(path.dirname(png), { recursive: true });
    tulisAtomik(png, isi);
    tulisAtomik(json, JSON.stringify(meta));
  } catch {
    throw new GalatCctv(
      500,
      'LATAR_GAGAL_TULIS',
      'Gambar latar gagal disimpan di server. Coba lagi.',
    );
  }
  return meta;
}

function bacaMeta(json: string): Partial<MetadataLatar> | null {
  try {
    const m = JSON.parse(readFileSync(json, 'utf8')) as Partial<MetadataLatar>;
    return typeof m === 'object' && m ? m : null;
  } catch {
    return null;
  }
}

/** Keadaan gambar latar satu kamera (tanpa gambar). Umur dihitung dari `ditulis`; basi bila > 6 jam. */
export function statusLatar(kameraId: string, sekarang: number = Date.now()): StatusLatar {
  const { png, json } = jalurLatar(kameraId);
  if (!existsSync(png)) return KOSONG;
  let byte: number | null = null;
  let dim: { lebar: number; tinggi: number } | null = null;
  try {
    const b = new Uint8Array(readFileSync(png));
    byte = b.length;
    dim = dimensiPng(b);
  } catch {
    return KOSONG;
  }
  if (!dim) return KOSONG;
  const m = bacaMeta(json) ?? {};
  const ditulisMs = typeof m.ditulis === 'string' ? Date.parse(m.ditulis) : Number.NaN;
  const umurMs = Number.isFinite(ditulisMs) ? Math.max(0, sekarang - ditulisMs) : null;
  return {
    ada: true,
    lebar: dim.lebar,
    tinggi: dim.tinggi,
    jumlahFrame: typeof m.jumlahFrame === 'number' ? m.jumlahFrame : null,
    mulai: typeof m.mulai === 'string' ? m.mulai : null,
    selesai: typeof m.selesai === 'string' ? m.selesai : null,
    ditulis: typeof m.ditulis === 'string' ? m.ditulis : null,
    sha256: typeof m.sha256 === 'string' ? m.sha256 : null,
    byte,
    umurMs,
    // tanpa waktu tulis yang sah: anggap basi (tidak tahu umurnya)
    basi: umurMs === null || umurMs > BATAS_BASI_MS,
  };
}

/** Keterangan latar untuk sesi live (dikirim ke klien dalam `hitungan.latar`). */
export interface InfoLatarSesi {
  ada: boolean;
  cocok: boolean;
  ditulis: string | null;
  pesan: string | null;
}

const cacheCitra = new Map<string, { sha: string; citra: Citra }>();

/**
 * Muat latar kamera CCTV untuk sesi live berukuran `lebar` x `tinggi`. `citra` null bila tidak ada / rusak /
 * ukuran beda (dengan `info.pesan`). Cache per kamera berdasar sha256 berkas (latar baru langsung terpakai).
 */
export function muatLatarCctv(
  kameraId: string,
  lebar: number,
  tinggi: number,
): { citra: Citra | null; info: InfoLatarSesi } {
  let jalur: { png: string; json: string };
  try {
    jalur = jalurLatar(kameraId);
  } catch {
    return { citra: null, info: { ada: false, cocok: false, ditulis: null, pesan: null } };
  }
  if (!existsSync(jalur.png))
    return { citra: null, info: { ada: false, cocok: false, ditulis: null, pesan: null } };
  const m = bacaMeta(jalur.json) ?? {};
  const ditulis = typeof m.ditulis === 'string' ? m.ditulis : null;
  const gagal = (pesan: string) => ({
    citra: null,
    info: { ada: true, cocok: false, ditulis, pesan },
  });
  let b: Uint8Array;
  try {
    b = new Uint8Array(readFileSync(jalur.png));
  } catch {
    return gagal('Gambar latar tidak bisa dibaca, buat ulang.');
  }
  const dim = dimensiPng(b);
  if (!dim || dim.lebar !== lebar || dim.tinggi !== tinggi) return gagal(PESAN_TIDAK_COCOK);
  const sha = createHash('sha256').update(b).digest('hex');
  const c = cacheCitra.get(kameraId);
  if (c && c.sha === sha)
    return { citra: c.citra, info: { ada: true, cocok: true, ditulis, pesan: null } };
  const citra = dekodePng(b);
  if (!citra || citra.lebar !== lebar || citra.tinggi !== tinggi)
    return gagal('Gambar latar rusak, buat ulang.');
  cacheCitra.set(kameraId, { sha, citra });
  return { citra, info: { ada: true, cocok: true, ditulis, pesan: null } };
}

// ------------------------------------------------------------------------------------------- proses

export type ModeLatar = 'menumpang-live' | 'sambungan-sendiri';
export type KeadaanProsesLatar =
  | 'menyambung'
  | 'mengambil'
  | 'menghitung'
  | 'selesai'
  | 'gagal'
  | 'dibatalkan';

export interface StatusProsesLatar {
  kameraId: string;
  keadaan: KeadaanProsesLatar;
  mode: ModeLatar;
  n: number;
  total: number;
  mulai: string;
  /** Perkiraan sisa waktu (detik) sampai selesai; null bila belum bisa diperkirakan. */
  sisaDetik: number | null;
  pesan: string | null;
  /** Puncak memori proses (MB, RSS) selama pembuatan; angka diagnosis. */
  memoriPuncakMb: number | null;
  /** Ada pada `selesai`. */
  sha256: string | null;
}

export interface KonteksLatar {
  actor: { id: string; email?: string | null } | null;
  headers: Headers | null;
}

export interface PendengarFrameLatar {
  frame(f: FrameMentah): void;
  selesai(): void;
}

export interface DepLatar {
  /** Kamera ada di daftar dan alamatnya tersedia di server. */
  adaKamera(kameraId: string): boolean;
  /** Sesi live CCTV yang sedang berjalan (kamera), atau null. */
  sesiLive(): {
    kameraId: string;
    sumber: 'cctv' | 'rekaman';
    nama: string | null;
    /** Sesi "video saja": tanpa frame deteksi, tidak bisa ditumpangi. */
    tanpaDeteksi?: boolean;
  } | null;
  /** Dengarkan frame sesi live kamera ini. null = tidak ada sesi untuk kamera itu. */
  dengarFrame(kameraId: string, p: PendengarFrameLatar): (() => void) | null;
  /** Kunci satu-kamera global (`kunci-kamera.ts`). */
  kunciAktif(): string | null;
  /** false = kunci tidak diambil (mis. live simpang memegang kamera); pembuatan latar ditolak. */
  setKunci(id: string | null): boolean | undefined;
  /** Opsional: ada kamera yang dipegang live simpang (kunci bergrup). true = pembuatan latar ditolak. */
  simpangAktif?(): boolean;
  /** Kamera yang sedang diambil snapshot-nya, atau null. */
  snapshotAktif(): string | null;
  /** Sambungan sendiri sementara (rgb24, laju rendah). `rahasia` = turunan alamat untuk penyamaran. */
  bukaSumber(
    kameraId: string,
    fpsMaks: number,
  ): { sumber: SumberVideo; rahasia: readonly string[] };
  /** Area privasi; melempar bila berkas rusak (pembuatan ditolak). */
  privasi(kameraId: string): AreaPrivasi | null;
  /**
   * Opsional: validasi ulang alamat kamera (SSRF, kamera asal UI) SEBELUM sambungan sendiri dibuka (ffmpeg).
   * Melempar bila tidak diizinkan; pembuatan latar gagal `HOST_DILARANG` tanpa alamat.
   */
  validasiAlamat?(kameraId: string): Promise<void>;
  audit?(e: {
    kameraId: string;
    hasil: 'selesai' | 'gagal' | 'dibatalkan';
    konteks: KonteksLatar;
    meta: Record<string, unknown>;
  }): void;
  log?(pesan: string, meta?: Record<string, unknown>): void;
  memori?(): number;
  sekarang?(): number;
}

export interface OpsiLatar {
  frame?: number;
  durasiMs?: number;
  maksByte?: number;
  /** Lama tanpa frame baru sebelum gagal (ms). */
  batasTanpaFrameMs?: number;
  /** Jeda periksa (ms) saat menunggu frame/jadwal. */
  jedaCekMs?: number;
}

export function opsiLatarDariEnv(
  env: Record<string, string | undefined> = process.env,
): Required<Pick<OpsiLatar, 'frame' | 'durasiMs' | 'maksByte'>> {
  const angka = (k: string, bawaan: number, min: number, maks: number) => {
    const t = env[k]?.trim() ?? '';
    const n = Number(t);
    return t !== '' && Number.isFinite(n) && n >= min && n <= maks ? n : bawaan;
  };
  return {
    frame: Math.round(angka('LATAR_FRAME', FRAME_BAWAAN, FRAME_MIN, 255)),
    durasiMs: Math.round(angka('LATAR_DURASI_DETIK', DURASI_BAWAAN_DETIK, 5, 3600) * 1000),
    maksByte: Math.round(angka('LATAR_MAKS_MB', MAKS_MB_BAWAAN, 16, 4096) * 1024 * 1024),
  };
}

interface Tugas {
  status: StatusProsesLatar;
  batal: boolean;
  mulaiMs: number;
  selesai: Promise<void>;
}

const mb = (b: number) => Math.round((b / 1024 / 1024) * 10) / 10;

/** Pengelola pembuatan latar: SATU proses untuk seluruh server. */
export class PembuatLatar {
  private tugas: Tugas | null = null;
  private readonly terakhir = new Map<string, StatusProsesLatar>();
  private readonly o: Required<OpsiLatar>;

  constructor(
    private readonly dep: DepLatar,
    o: OpsiLatar = {},
  ) {
    const e = opsiLatarDariEnv();
    this.o = {
      frame: o.frame ?? e.frame,
      durasiMs: o.durasiMs ?? e.durasiMs,
      maksByte: o.maksByte ?? e.maksByte,
      // HLS nyata bisa diam > 30 dtk (rw_timeout 15 dtk + sambung ulang ffmpeg); uji nyata 25 Nov 2026 gagal di 30 dtk.
      batasTanpaFrameMs: o.batasTanpaFrameMs ?? 90_000,
      jedaCekMs: o.jedaCekMs ?? 200,
    };
  }

  private sekarang(): number {
    return (this.dep.sekarang ?? Date.now)();
  }

  /** Proses berjalan (kamera mana pun) atau hasil terakhir kamera ini. */
  status(kameraId: string): StatusProsesLatar | null {
    const t = this.tugas;
    if (t && t.status.kameraId === kameraId) return { ...t.status };
    const s = this.terakhir.get(kameraId);
    return s ? { ...s } : null;
  }

  get aktif(): string | null {
    return this.tugas?.status.kameraId ?? null;
  }

  /** Untuk tes. */
  tunggu(): Promise<void> {
    return this.tugas?.selesai ?? Promise.resolve();
  }

  batal(kameraId: string): boolean {
    const t = this.tugas;
    if (!t || t.status.kameraId !== kameraId) return false;
    t.batal = true;
    return true;
  }

  /** Mulai pembuatan latar. Melempar GalatCctv (409/404/500) bila ditolak. Sinkron sampai proses dijadwalkan. */
  mulai(
    kameraId: string,
    penulis: { id: string; nama: string },
    konteks: KonteksLatar,
  ): StatusProsesLatar {
    jalurLatar(kameraId); // validasi id (400)
    if (!this.dep.adaKamera(kameraId))
      throw new GalatCctv(404, 'KAMERA_TIDAK_ADA', 'Kamera tidak ada di daftar CCTV.');
    if (this.tugas)
      throw new GalatCctv(
        409,
        'LATAR_SEDANG_DIBUAT',
        this.tugas.status.kameraId === kameraId
          ? 'Gambar latar kamera ini sedang dibuat.'
          : `Gambar latar kamera "${this.tugas.status.kameraId}" sedang dibuat. Tunggu sampai selesai.`,
      );
    let privasi: AreaPrivasi | null;
    try {
      privasi = this.dep.privasi(kameraId);
    } catch {
      throw new GalatCctv(
        500,
        'PRIVASI_TIDAK_VALID',
        'Konfigurasi area privasi kamera ini tidak valid, sehingga gambar latar tidak dibuat.',
      );
    }
    // Live simpang memegang kamera (kunci bergrup): latar ditolak untuk kamera mana pun (tanpa sambungan tambahan).
    if (this.dep.simpangAktif?.())
      throw new GalatCctv(
        409,
        'KAMERA_SIBUK',
        'Live simpang sedang berjalan. Hentikan live simpang dulu, lalu buat gambar latar.',
      );
    const sesi = this.dep.sesiLive();
    let mode: ModeLatar;
    if (sesi && sesi.sumber === 'cctv') {
      // Sesi "video saja" tidak pernah menghasilkan frame deteksi: tidak bisa ditumpangi, dan kunci kamera dipegang.
      if (sesi.tanpaDeteksi)
        throw new GalatCctv(
          409,
          'KAMERA_SIBUK',
          `Kamera ${sesi.kameraId === kameraId ? 'ini' : `"${sesi.kameraId}"`} sedang tayang dalam mode video saja (tanpa deteksi). ` +
            'Hentikan live itu dulu, lalu buat gambar latar.',
        );
      if (sesi.kameraId !== kameraId)
        throw new GalatCctv(
          409,
          'KAMERA_LAIN_AKTIF',
          `Kamera lain sedang ditayangkan live (${sesi.nama ? `"${sesi.nama}" (${sesi.kameraId})` : `"${sesi.kameraId}"`}). ` +
            'Hanya satu kamera yang boleh dipakai; hentikan sesi itu atau buat latar untuk kamera yang sedang tayang.',
        );
      mode = 'menumpang-live';
    } else {
      const kunci = this.dep.kunciAktif();
      if (kunci !== null)
        throw new GalatCctv(
          409,
          'KAMERA_SIBUK',
          `Kamera "${kunci}" sedang dipakai. Tunggu sampai selesai, lalu coba lagi.`,
        );
      if (this.dep.snapshotAktif() !== null)
        throw new GalatCctv(
          409,
          'KAMERA_SIBUK',
          'Satu kamera sedang diambil gambarnya. Tunggu beberapa detik, lalu coba lagi.',
        );
      mode = 'sambungan-sendiri';
      // dipegang selama sambungan sendiri
      if (this.dep.setKunci(kameraId) === false)
        throw new GalatCctv(
          409,
          'KAMERA_SIBUK',
          'Kamera sedang dipakai live simpang. Tunggu sampai selesai, lalu coba lagi.',
        );
    }
    const mulaiMs = this.sekarang();
    const t: Tugas = {
      status: {
        kameraId,
        keadaan: mode === 'menumpang-live' ? 'mengambil' : 'menyambung',
        mode,
        n: 0,
        total: this.o.frame,
        mulai: new Date(mulaiMs).toISOString(),
        sisaDetik: Math.round(this.o.durasiMs / 1000),
        pesan: null,
        memoriPuncakMb: null,
        sha256: null,
      },
      batal: false,
      mulaiMs,
      selesai: Promise.resolve(),
    };
    this.tugas = t;
    this.terakhir.delete(kameraId);
    this.dep.log?.('latar: mulai', {
      kameraId,
      mode,
      frame: this.o.frame,
      durasiMs: this.o.durasiMs,
    });
    t.selesai = this.jalankan(t, privasi, penulis, konteks).finally(() => {
      if (mode === 'sambungan-sendiri' && this.dep.kunciAktif() === kameraId)
        this.dep.setKunci(null);
      this.terakhir.set(kameraId, { ...t.status, sisaDetik: null });
      if (this.tugas === t) this.tugas = null;
    });
    return { ...t.status };
  }

  private async jalankan(
    t: Tugas,
    privasi: AreaPrivasi | null,
    penulis: { id: string; nama: string },
    konteks: KonteksLatar,
  ): Promise<void> {
    const st = t.status;
    const id = st.kameraId;
    // diisi dari callback/pembaca (objek supaya analisis alur TypeScript tidak menyempitkan ke null)
    const kini: { f: FrameMentah | null; ms: number; habis: boolean } = {
      f: null,
      ms: this.sekarang(),
      habis: false,
    };
    let lepas: (() => void) | null = null;
    let sumber: SumberVideo | null = null;
    let rahasia: readonly string[] = [];
    let pembaca: Promise<void> | null = null;
    let puncak = 0;
    const ukurMemori = () => {
      const m = this.dep.memori?.() ?? process.memoryUsage().rss;
      if (m > puncak) puncak = m;
    };
    const tidur = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    const terima = (f: FrameMentah) => {
      kini.f = f;
      kini.ms = this.sekarang();
    };
    try {
      ukurMemori();
      if (st.mode === 'menumpang-live') {
        lepas = this.dep.dengarFrame(id, {
          frame: terima,
          selesai: () => {
            kini.habis = true;
          },
        });
        if (!lepas)
          throw new GalatCctv(
            409,
            'SESI_BERHENTI',
            'Sesi live kamera ini sudah berhenti. Coba lagi.',
          );
      } else {
        // laju ambil: cukup untuk jadwal sampel, tidak kurang dari 1 fps (supaya frame selalu segar)
        const fps = Math.max(1, Math.min(5, Math.ceil(this.o.frame / (this.o.durasiMs / 1000))));
        if (this.dep.validasiAlamat) {
          try {
            await this.dep.validasiAlamat(id);
          } catch {
            throw new GalatCctv(403, 'HOST_DILARANG', 'Alamat kamera ini tidak diizinkan.');
          }
          if (t.batal) return;
        }
        const b = this.dep.bukaSumber(id, fps);
        sumber = b.sumber;
        rahasia = b.rahasia;
        await sumber.buka();
        if (t.batal) return;
        const s = sumber;
        pembaca = (async () => {
          try {
            for await (const f of s.bingkai()) terima(f);
          } catch (e) {
            this.dep.log?.('latar: sumber galat', {
              kameraId: id,
              galat: pesanGalatAman(e, rahasia),
            });
          } finally {
            kini.habis = true;
          }
        })();
        st.keadaan = 'mengambil';
      }

      let total = this.o.frame;
      let jarak = this.o.durasiMs / Math.max(1, total - 1);
      let tumpukan: TumpukanFrame | null = null;
      let dim: { lebar: number; tinggi: number } | null = null;
      let dipakai: FrameMentah | null = null;
      let awalMs = 0;
      let akhirMs = 0;
      let t0 = this.sekarang();
      while (st.n < total) {
        if (t.batal) return;
        const now = this.sekarang();
        const f = kini.f;
        const jadwal = t0 + st.n * jarak;
        if (f && f !== dipakai && now >= jadwal) {
          if (!tumpukan) {
            dim = { lebar: f.lebar, tinggi: f.tinggi };
            const byte = f.lebar * f.tinggi * 3;
            if (
              f.lebar > DIMENSI_MAKS_LATAR ||
              f.tinggi > DIMENSI_MAKS_LATAR ||
              byte !== f.data.length
            )
              throw new GalatCctv(
                422,
                'LATAR_UKURAN_TIDAK_VALID',
                'Ukuran frame kamera di luar batas.',
              );
            const muat = Math.floor(this.o.maksByte / byte);
            if (muat < FRAME_MIN)
              throw new GalatCctv(
                422,
                'LATAR_TERLALU_BESAR',
                'Resolusi kamera terlalu besar untuk batas memori gambar latar (LATAR_MAKS_MB).',
              );
            if (muat < total) {
              total = muat;
              st.total = total;
              jarak = this.o.durasiMs / Math.max(1, total - 1);
              st.pesan = `Jumlah frame dikurangi menjadi ${total} karena batas memori.`;
            }
            tumpukan = new TumpukanFrame(byte, total);
            t0 = now;
            awalMs = now;
            ukurMemori();
          } else if (dim && (f.lebar !== dim.lebar || f.tinggi !== dim.tinggi)) {
            throw new GalatCctv(
              409,
              'LATAR_UKURAN_BERUBAH',
              'Resolusi kamera berubah selama pengambilan. Coba lagi.',
            );
          }
          tumpukan.tambah(f.data);
          dipakai = f;
          akhirMs = now;
          st.n++;
          st.sisaDetik = Math.max(0, Math.round((t0 + (total - 1) * jarak - now) / 1000));
          ukurMemori();
          continue;
        }
        if (kini.habis)
          throw new GalatCctv(
            502,
            st.mode === 'menumpang-live' ? 'SESI_BERHENTI' : 'LATAR_SUMBER_PUTUS',
            st.mode === 'menumpang-live'
              ? 'Sesi live berhenti sebelum sampel frame selesai. Coba lagi.'
              : 'Aliran kamera terputus sebelum sampel frame selesai. Coba lagi.',
          );
        if (now - kini.ms > this.o.batasTanpaFrameMs)
          throw new GalatCctv(
            504,
            'LATAR_BATAS_WAKTU',
            'Kamera tidak mengirim frame baru dalam batas waktu. Coba lagi nanti.',
          );
        await tidur(Math.max(1, Math.min(this.o.jedaCekMs, jadwal - now)));
      }
      // sumber tidak dibutuhkan lagi: lepas/tutup sebelum menghitung median
      lepas?.();
      lepas = null;
      if (sumber) {
        await sumber.tutup().catch(() => {});
        await pembaca;
        sumber = null;
      }
      kini.f = null;
      dipakai = null;
      if (!tumpukan || !dim) throw new Error('tumpukan kosong');
      st.keadaan = 'menghitung';
      st.sisaDetik = null;
      const tumpukanAkhir = tumpukan;
      const rgb = await medianTumpukan(tumpukanAkhir, async () => {
        if (t.batal) throw new GalatCctv(499, 'LATAR_DIBATALKAN', 'Dibatalkan.');
        await tidur(0);
      });
      ukurMemori();
      tumpukan = null;
      if (t.batal) return;
      tutupPrivasi(rgb, dim.lebar, dim.tinggi, privasi);
      const meta = simpanLatar({
        kameraId: id,
        rgb,
        lebar: dim.lebar,
        tinggi: dim.tinggi,
        jumlahFrame: tumpukanAkhir.n,
        mulaiMs: awalMs,
        selesaiMs: akhirMs,
        mode: st.mode,
        privasiDitutup: privasi !== null,
        penulis,
        sekarang: () => this.sekarang(),
      });
      st.keadaan = 'selesai';
      st.sha256 = meta.sha256;
      st.memoriPuncakMb = mb(puncak);
      st.pesan = `Gambar latar ${meta.lebar}x${meta.tinggi} dari ${meta.jumlahFrame} frame tersimpan.`;
      const durasiMs = this.sekarang() - t.mulaiMs;
      this.dep.log?.('latar: selesai', {
        kameraId: id,
        lebar: meta.lebar,
        tinggi: meta.tinggi,
        frame: meta.jumlahFrame,
        durasiMs,
        memoriPuncakMb: st.memoriPuncakMb,
      });
      this.dep.audit?.({
        kameraId: id,
        hasil: 'selesai',
        konteks,
        meta: {
          kameraId: id,
          lebar: meta.lebar,
          tinggi: meta.tinggi,
          frame: meta.jumlahFrame,
          sha256: meta.sha256,
          mode: st.mode,
          durasiMs,
          privasiDitutup: meta.privasiDitutup,
        },
      });
    } catch (e) {
      if (t.batal || (e instanceof GalatCctv && e.code === 'LATAR_DIBATALKAN')) return;
      st.keadaan = 'gagal';
      st.pesan = e instanceof GalatCctv ? e.message : 'Gambar latar gagal dibuat. Coba lagi nanti.';
      this.dep.log?.('latar: gagal', {
        kameraId: id,
        kode: e instanceof GalatCctv ? e.code : 'GALAT',
        galat: pesanGalatAman(e, rahasia),
      });
      this.dep.audit?.({
        kameraId: id,
        hasil: 'gagal',
        konteks,
        meta: {
          kameraId: id,
          mode: st.mode,
          frame: st.n,
          kode: e instanceof GalatCctv ? e.code : 'GALAT',
        },
      });
    } finally {
      lepas?.();
      if (sumber) {
        await sumber.tutup().catch(() => {});
        await pembaca;
      }
      st.memoriPuncakMb ??= puncak ? mb(puncak) : null;
      if (t.batal && st.keadaan !== 'selesai') {
        st.keadaan = 'dibatalkan';
        st.pesan = 'Pembuatan gambar latar dibatalkan. Gambar latar lama (bila ada) tidak diubah.';
        this.dep.log?.('latar: dibatalkan', { kameraId: id, frame: st.n });
        this.dep.audit?.({
          kameraId: id,
          hasil: 'dibatalkan',
          konteks,
          meta: { kameraId: id, mode: st.mode, frame: st.n },
        });
      }
    }
  }
}
