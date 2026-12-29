/**
 * Snapshot CCTV: ffmpeg membaca HLS dan mengeluarkan SATU frame JPEG ke stdout (`-frames:v 1`, `pipe:1`),
 * batas waktu 15 detik (proses dibunuh). Hanya baca; tidak ada tulis disk (gambar hanya di memori, cache
 * singkat). Satu kamera aktif pada satu waktu (mutex global; yang kedua ditolak 409 KAMERA_SIBUK) dan jeda
 * minimum 5 detik per kamera (dalam jeda itu gambar cache dikembalikan tanpa membuka ffmpeg lagi).
 * Area privasi (lingkaran/kotak ternormalisasi) ditutup hitam oleh filter ffmpeg SEBELUM gambar keluar.
 * Catatan 28 Des 2026: tombol Snapshot dihapus dari halaman Kamera (penggantinya: rekam klip lalu pilih frame di
 * Latih); endpoint tetap ada tetapi belum dipakai UI.
 */
import { existsSync, readFileSync } from 'node:fs';
import { jalurFfmpeg, type Pemijah, pemijahBun } from '../deteksi/ffmpeg';
import { GalatCctv } from './galat';
import { argsHeaderFfmpeg } from './header-sumber';
import { pesanGalatAman, turunanRahasia } from './penyamaran';

export const BATAS_WAKTU_SNAPSHOT_MS = 15_000;
export const JEDA_MIN_SNAPSHOT_MS = 5_000;
export const TTL_CACHE_MS = 60_000;
export const MAKS_BYTE_JPEG = 4 * 1024 * 1024;

export interface AreaPrivasi {
  /** pusat (x,y) dan jari-jari r, semua ternormalisasi 0..1 (r terhadap LEBAR gambar). Ditutup sebagai kotak pembatasnya. */
  lingkaran: Array<{ x: number; y: number; r: number }>;
  /** pojok kiri-atas (x,y) dan ukuran, ternormalisasi 0..1. */
  kotak: Array<{ x: number; y: number; lebar: number; tinggi: number }>;
}

const dalam01 = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1;

function tidakValid(): never {
  throw new GalatCctv(
    500,
    'PRIVASI_TIDAK_VALID',
    'Konfigurasi area privasi kamera ini tidak valid, sehingga snapshot ditahan. Perbaiki berkas privasi di server.',
  );
}

/** Baca area privasi satu id dari berkas konfigurasi. Tanpa berkas/entri = null. Rusak = galat (tutup, bukan lolos). */
export function bacaPrivasi(jalur: string, id: string): AreaPrivasi | null {
  if (!existsSync(jalur)) return null;
  let mentah: unknown;
  try {
    mentah = JSON.parse(readFileSync(jalur, 'utf8'));
  } catch {
    return tidakValid();
  }
  if (typeof mentah !== 'object' || mentah === null || Array.isArray(mentah)) return tidakValid();
  const entri = Object.hasOwn(mentah, id) ? (mentah as Record<string, unknown>)[id] : undefined;
  if (entri === undefined) return null;
  if (typeof entri !== 'object' || entri === null) return tidakValid();
  const e = entri as { lingkaran?: unknown; kotak?: unknown };
  const lingkaran = e.lingkaran ?? [];
  const kotak = e.kotak ?? [];
  if (!Array.isArray(lingkaran) || !Array.isArray(kotak)) return tidakValid();
  const hasil: AreaPrivasi = { lingkaran: [], kotak: [] };
  for (const l of lingkaran) {
    const { x, y, r } = (l ?? {}) as Record<string, unknown>;
    if (!dalam01(x) || !dalam01(y) || !dalam01(r) || r <= 0) return tidakValid();
    hasil.lingkaran.push({ x, y, r });
  }
  for (const k of kotak) {
    const { x, y, lebar, tinggi } = (k ?? {}) as Record<string, unknown>;
    if (
      !dalam01(x) ||
      !dalam01(y) ||
      !dalam01(lebar) ||
      !dalam01(tinggi) ||
      lebar <= 0 ||
      tinggi <= 0
    )
      return tidakValid();
    hasil.kotak.push({ x, y, lebar, tinggi });
  }
  return hasil.lingkaran.length || hasil.kotak.length ? hasil : null;
}

const n = (v: number) => v.toFixed(5);

/** Filter ffmpeg `drawbox` (hanya angka terklamp, tanpa teks dari berkas) yang menutup hitam semua area privasi. */
export function filterPrivasi(p: AreaPrivasi | null): string | null {
  if (!p) return null;
  const bagian: string[] = [];
  for (const k of p.kotak)
    bagian.push(
      `drawbox=x='iw*${n(k.x)}':y='ih*${n(k.y)}':w='iw*${n(k.lebar)}':h='ih*${n(k.tinggi)}':color=black:t=fill`,
    );
  for (const l of p.lingkaran)
    bagian.push(
      `drawbox=x='iw*${n(l.x)}-iw*${n(l.r)}':y='ih*${n(l.y)}-iw*${n(l.r)}':w='2*iw*${n(l.r)}':h='2*iw*${n(l.r)}':color=black:t=fill`,
    );
  return bagian.length ? bagian.join(',') : null;
}

export function argsSnapshot(url: string, filter: string | null, kameraId?: string): string[] {
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    // hanya protokol jaringan: daftar putar tidak boleh menunjuk berkas lokal
    '-protocol_whitelist',
    'http,https,tcp,tls,crypto',
    '-rw_timeout',
    '10000000',
    ...argsHeaderFfmpeg(kameraId),
    '-i',
    url,
    '-an',
    '-frames:v',
    '1',
    ...(filter ? ['-vf', filter] : []),
    '-pix_fmt',
    'yuvj420p',
    '-q:v',
    '3',
    '-f',
    'mjpeg',
    'pipe:1',
  ];
}

/** Dimensi dari penanda SOFn JPEG; null bila bukan JPEG utuh. */
export function dimensiJpeg(b: Uint8Array): { lebar: number; tinggi: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const m = b[i + 1];
    if (m === 0xff) {
      i++;
      continue;
    }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      i += 2;
      continue;
    }
    const panjang = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      const tinggi = (b[i + 5] << 8) | b[i + 6];
      const lebar = (b[i + 7] << 8) | b[i + 8];
      return lebar > 0 && tinggi > 0 ? { lebar, tinggi } : null;
    }
    i += 2 + panjang;
  }
  return null;
}

export function jpegUtuh(b: Uint8Array): boolean {
  return (
    b.length > 200 &&
    b[0] === 0xff &&
    b[1] === 0xd8 &&
    b[b.length - 2] === 0xff &&
    b[b.length - 1] === 0xd9
  );
}

export interface HasilSnapshot {
  jpeg: Uint8Array;
  lebar: number;
  tinggi: number;
  /** epoch ms gambar diambil. */
  diambilMs: number;
  /** true bila gambar berasal dari cache (jeda minimum 5 detik per kamera). */
  dariCache: boolean;
}

export interface OpsiSnapshot {
  urlUntuk: (id: string) => string | null;
  /** Area privasi untuk id (null = tanpa). Melempar GalatCctv bila konfigurasi rusak. */
  privasi: (id: string) => AreaPrivasi | null;
  /** Validasi ulang alamat sebelum ffmpeg dijalankan (kamera asal 'ui'); melempar GalatCctv bila terlarang. */
  validasiUrl?: (id: string, url: string) => Promise<void>;
  ffmpeg?: () => string;
  pemijah?: Pemijah;
  sekarang?: () => number;
  batasWaktuMs?: number;
  jedaMinMs?: number;
  ttlMs?: number;
  /** Log tanpa URL: hanya id dan kategori. */
  log?: (id: string, pesan: string) => void;
}

async function bacaTerbatas(
  s: ReadableStream<Uint8Array> | null,
  maks: number,
  saatLebih: () => void,
): Promise<Uint8Array> {
  if (!s) return new Uint8Array(0);
  const bagian: Uint8Array[] = [];
  let total = 0;
  for await (const c of s) {
    total += c.length;
    if (total > maks) {
      saatLebih();
      break;
    }
    bagian.push(c);
  }
  const hasil = new Uint8Array(total > maks ? 0 : total);
  let p = 0;
  for (const b of bagian) {
    if (total > maks) break;
    hasil.set(b, p);
    p += b.length;
  }
  return hasil;
}

/** Baca habis aliran teks, simpan hanya `maks` karakter terakhir (supaya pipa tidak penuh dan memori terbatas). */
async function bacaEkor(s: ReadableStream<Uint8Array> | null, maks: number): Promise<string> {
  if (!s) return '';
  const dec = new TextDecoder();
  let teks = '';
  for await (const c of s) teks = (teks + dec.decode(c, { stream: true })).slice(-maks);
  return teks;
}

export class PengambilSnapshot {
  private readonly o: OpsiSnapshot;
  private aktif: string | null = null;
  private readonly cache = new Map<string, HasilSnapshot>();
  /** Versi cache per kamera; naik di `buang()` agar hasil yang selesai sesudahnya tidak ditulis. */
  private readonly versi = new Map<string, number>();

  constructor(opsi: OpsiSnapshot) {
    this.o = opsi;
  }

  private sekarang(): number {
    return (this.o.sekarang ?? Date.now)();
  }

  /** id kamera yang sedang diambil gambarnya (atau null). */
  get kameraAktif(): string | null {
    return this.aktif;
  }

  /**
   * `maksUmurMs` (opsional) = pakai gambar cache bila lebih muda dari itu (bawaan: jeda minimum 5 dtk).
   * Dipakai gambar acuan: snapshot yang baru dilihat pengguna (<60 dtk) dipakai apa adanya.
   */
  async ambil(id: string, maksUmurMs?: number): Promise<HasilSnapshot> {
    const url = this.o.urlUntuk(id);
    if (!url)
      throw new GalatCctv(
        404,
        'KAMERA_TIDAK_ADA',
        'Kamera tidak ditemukan atau alamatnya belum tersedia di server.',
      );
    const now = this.sekarang();
    this.pangkas(now);
    const c = this.cache.get(id);
    if (c && now - c.diambilMs < (maksUmurMs ?? this.o.jedaMinMs ?? JEDA_MIN_SNAPSHOT_MS))
      return { ...c, dariCache: true };
    await this.o.validasiUrl?.(id, url);
    if (this.aktif !== null)
      throw new GalatCctv(
        409,
        'KAMERA_SIBUK',
        'Satu kamera sedang diambil gambarnya. Tunggu beberapa detik, lalu coba lagi.',
      );
    const privasi = this.o.privasi(id);
    const versiAwal = this.versi.get(id) ?? 0;
    this.aktif = id;
    try {
      const jpeg = await this.jalankan(id, url, filterPrivasi(privasi));
      const dim = dimensiJpeg(jpeg);
      if (!dim || !jpegUtuh(jpeg))
        throw new GalatCctv(
          502,
          'SNAPSHOT_GAGAL',
          'Gambar dari kamera tidak bisa diambil (bukan gambar yang valid).',
        );
      const hasil: HasilSnapshot = { jpeg, ...dim, diambilMs: this.sekarang(), dariCache: false };
      // Kamera diubah/dihapus (`buang`) selagi mengambil: gambar dari alamat lama tidak boleh masuk cache.
      if ((this.versi.get(id) ?? 0) === versiAwal) this.cache.set(id, hasil);
      return hasil;
    } finally {
      this.aktif = null;
    }
  }

  /** Buang gambar cache kamera (setelah alamat/Referer kamera diubah atau kamera dihapus). */
  buang(id: string): void {
    this.cache.delete(id);
    this.versi.set(id, (this.versi.get(id) ?? 0) + 1);
  }

  private pangkas(now: number): void {
    const ttl = this.o.ttlMs ?? TTL_CACHE_MS;
    for (const [k, v] of this.cache) if (now - v.diambilMs >= ttl) this.cache.delete(k);
  }

  private async jalankan(id: string, url: string, filter: string | null): Promise<Uint8Array> {
    const rahasia = turunanRahasia(url);
    const biner = (this.o.ffmpeg ?? jalurFfmpeg)();
    let proses: ReturnType<Pemijah>;
    try {
      proses = (this.o.pemijah ?? pemijahBun)(biner, argsSnapshot(url, filter, id));
    } catch (e) {
      this.o.log?.(id, `ffmpeg tidak bisa dijalankan: ${pesanGalatAman(e, rahasia)}`);
      throw new GalatCctv(
        502,
        'FFMPEG_TIDAK_ADA',
        'ffmpeg tidak bisa dijalankan di server (cek FFMPEG_PATH).',
      );
    }
    let habisWaktu = false;
    let kebesaran = false;
    const timer = setTimeout(() => {
      habisWaktu = true;
      proses.kill();
    }, this.o.batasWaktuMs ?? BATAS_WAKTU_SNAPSHOT_MS);
    try {
      const errTask = bacaEkor(proses.stderr, 4000);
      const data = await bacaTerbatas(proses.stdout, MAKS_BYTE_JPEG, () => {
        kebesaran = true;
        proses.kill();
      });
      const kode = await proses.exited;
      const err = await errTask;
      if (habisWaktu)
        throw new GalatCctv(
          504,
          'SNAPSHOT_BATAS_WAKTU',
          'Kamera tidak mengirim gambar dalam 15 detik. Coba lagi nanti.',
        );
      if (kebesaran)
        throw new GalatCctv(502, 'SNAPSHOT_GAGAL', 'Gambar dari kamera terlalu besar dan ditolak.');
      if (kode !== 0 || data.length === 0) {
        if (err.trim())
          this.o.log?.(
            id,
            `ffmpeg selesai kode ${kode}: ${pesanGalatAman(err.trim().slice(-300), rahasia, 200)}`,
          );
        else this.o.log?.(id, `ffmpeg selesai kode ${kode} tanpa gambar`);
        throw new GalatCctv(
          502,
          'SNAPSHOT_GAGAL',
          'Gambar dari kamera tidak bisa diambil. Periksa status kamera lalu coba lagi.',
        );
      }
      return data;
    } catch (e) {
      if (e instanceof GalatCctv) throw e;
      this.o.log?.(id, `snapshot gagal: ${pesanGalatAman(e, rahasia)}`);
      throw new GalatCctv(
        502,
        'SNAPSHOT_GAGAL',
        'Gambar dari kamera tidak bisa diambil. Periksa status kamera lalu coba lagi.',
      );
    } finally {
      clearTimeout(timer);
      proses.kill();
    }
  }
}
