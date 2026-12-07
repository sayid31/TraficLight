/**
 * Logika murni fMP4 (fragmented MP4) untuk tampilan live mode `mse`: pemisah aliran byte menjadi init segment
 * (ftyp+moov) dan fragmen (moof+mdat), pembaca jumlah sampel/kodek dari kotak, serta pemilihan mode.
 * Tanpa ffmpeg, tanpa Bun/Node API: diuji sendiri (tests/deteksi/fmp4.test.ts).
 */
import type { ModeVideo } from './kontrak-live';

export type KodekVideo = 'h264' | 'hevc' | 'lain';

const dec = new TextDecoder('latin1');

function gabung(bagian: Uint8Array[]): Uint8Array {
  let n = 0;
  for (const b of bagian) n += b.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const b of bagian) {
    out.set(b, o);
    o += b.length;
  }
  return out;
}

function u32(b: Uint8Array, o: number): number {
  return (
    ((b[o] as number) * 0x1000000 +
      ((b[o + 1] as number) << 16) +
      ((b[o + 2] as number) << 8) +
      (b[o + 3] as number)) >>>
    0
  );
}

/** Tipe kotak (4 huruf) di offset `o`. */
function tipeKotak(b: Uint8Array, o: number): string {
  return dec.decode(b.subarray(o, o + 4));
}

export interface HasilPisah {
  /** init segment (ftyp+moov) bila baru lengkap pada dorongan ini. */
  init: Uint8Array | null;
  /** fragmen (moof+mdat) yang baru lengkap, urut. */
  fragmen: Uint8Array[];
}

/** Batas satu kotak (byte); aliran yang melebihi ini dianggap rusak (mencegah alokasi tak terbatas). */
export const BATAS_KOTAK_BYTE = 64 * 1024 * 1024;

/**
 * Pisahkan aliran fMP4 menjadi init segment dan fragmen. Kotak lain (styp, sidx, free, mfra, ...) dibuang.
 * Satu fragmen = `moof` diikuti `mdat`. Melempar Error bila ukuran kotak tidak masuk akal.
 */
export class PemisahFmp4 {
  private buf: Uint8Array = new Uint8Array(0);
  private ftyp: Uint8Array | null = null;
  private moof: Uint8Array | null = null;

  push(potongan: Uint8Array): HasilPisah {
    this.buf = this.buf.length === 0 ? potongan : gabung([this.buf, potongan]);
    const hasil: HasilPisah = { init: null, fragmen: [] };
    while (this.buf.length >= 8) {
      let ukuran = u32(this.buf, 0);
      let kepala = 8;
      if (ukuran === 1) {
        if (this.buf.length < 16) break;
        ukuran = u32(this.buf, 8) * 0x1_0000_0000 + u32(this.buf, 12);
        kepala = 16;
      }
      if (ukuran < kepala || ukuran > BATAS_KOTAK_BYTE) throw new Error('aliran fMP4 rusak');
      if (this.buf.length < ukuran) break;
      const tipe = tipeKotak(this.buf, 4);
      const kotak = this.buf.slice(0, ukuran);
      this.buf = this.buf.subarray(ukuran);
      if (tipe === 'ftyp') this.ftyp = kotak;
      else if (tipe === 'moov') hasil.init = this.ftyp ? gabung([this.ftyp, kotak]) : kotak;
      else if (tipe === 'moof') this.moof = kotak;
      else if (tipe === 'mdat' && this.moof) {
        hasil.fragmen.push(gabung([this.moof, kotak]));
        this.moof = null;
      }
    }
    // salin sisa supaya tidak menahan buffer besar milik pemanggil
    if (this.buf.length > 0 && this.buf.buffer.byteLength > this.buf.length * 4)
      this.buf = this.buf.slice();
    return hasil;
  }

  /** Byte yang tertahan (kotak belum lengkap). */
  get tertahan(): number {
    return this.buf.length;
  }
}

/** Cari kotak bersarang menurut jalur (mis. ['moof','traf','trun']) dan kembalikan semua kecocokan (payload). */
function cariKotak(b: Uint8Array, mulai: number, akhir: number, jalur: string[]): Uint8Array[] {
  const hasil: Uint8Array[] = [];
  let o = mulai;
  while (o + 8 <= akhir) {
    const ukuran = u32(b, o);
    if (ukuran < 8 || o + ukuran > akhir) break;
    if (tipeKotak(b, o + 4) === jalur[0]) {
      if (jalur.length === 1) hasil.push(b.subarray(o + 8, o + ukuran));
      else hasil.push(...cariKotak(b, o + 8, o + ukuran, jalur.slice(1)));
    }
    o += ukuran;
  }
  return hasil;
}

/** Jumlah sampel (paket video) pada satu fragmen: jumlah `sample_count` semua `trun`. 0 bila tidak terbaca. */
export function hitungSampel(fragmen: Uint8Array): number {
  let total = 0;
  for (const trun of cariKotak(fragmen, 0, fragmen.length, ['moof', 'traf', 'trun'])) {
    if (trun.length >= 8) total += u32(trun, 4);
  }
  return total;
}

/**
 * Apakah fragmen diawali keyframe (sampel sinkron)? Dibaca dari `trun` (first_sample_flags / flags sampel pertama)
 * atau `tfhd` (default_sample_flags). null bila tidak terbaca (bawaan dari `trex` di init tidak dibaca).
 * Dipakai untuk penonton yang datang belakangan: video harus dimulai dari keyframe.
 */
export function fragmenKunci(fragmen: Uint8Array): boolean | null {
  const traf = cariKotak(fragmen, 0, fragmen.length, ['moof', 'traf'])[0];
  if (!traf) return null;
  const trun = cariKotak(traf, 0, traf.length, ['trun'])[0];
  const tfhd = cariKotak(traf, 0, traf.length, ['tfhd'])[0];
  const sinkron = (flags: number) => ((flags >>> 16) & 1) === 0;
  if (trun && trun.length >= 8) {
    const f = u32(trun, 0) & 0xffffff;
    let o = 8;
    if (f & 0x1) o += 4;
    if (f & 0x4) return trun.length >= o + 4 ? sinkron(u32(trun, o)) : null;
    if (f & 0x400 && u32(trun, 4) > 0) {
      if (f & 0x100) o += 4;
      if (f & 0x200) o += 4;
      return trun.length >= o + 4 ? sinkron(u32(trun, o)) : null;
    }
  }
  if (tfhd && tfhd.length >= 8) {
    const f = u32(tfhd, 0) & 0xffffff;
    let o = 8;
    if (f & 0x1) o += 8;
    if (f & 0x2) o += 4;
    if (f & 0x8) o += 4;
    if (f & 0x10) o += 4;
    if (f & 0x20) return tfhd.length >= o + 4 ? sinkron(u32(tfhd, o)) : null;
  }
  return null;
}

/**
 * Kodek dari init segment lewat kotak konfigurasi (`avcC` = H.264, `hvcC` = HEVC). Nama entri sampel tidak dipakai:
 * `ftyp` ffmpeg selalu memuat merek "avc1" walau videonya bukan H.264.
 */
export function kodekDariInit(init: Uint8Array): KodekVideo {
  const teks = dec.decode(init);
  if (teks.includes('hvcC')) return 'hevc';
  if (teks.includes('avcC')) return 'h264';
  return 'lain';
}

/** String MIME untuk SourceBuffer, mis. `video/mp4; codecs="avc1.42c01f"`. null bila bukan H.264 / avcC tak ada. */
export function mimeDariInit(init: Uint8Array): string | null {
  const i = dec.decode(init).indexOf('avcC');
  if (i < 0 || i + 8 > init.length) return null;
  const hex = (n: number) => (init[i + n] as number).toString(16).padStart(2, '0');
  return `video/mp4; codecs="avc1.${hex(5)}${hex(6)}${hex(7)}"`;
}

/** Kodek dari baris `Stream #0:0: Video: h264 (High) ...` pada stderr `ffmpeg -i`. null bila tak terbaca. */
export function kodekDariStderr(stderr: string): KodekVideo | null {
  const baris = stderr.split(/\r?\n/).find((b) => /Stream #.*Video:/.test(b));
  if (!baris) return null;
  const m = /Video:\s*([a-z0-9_]+)/i.exec(baris);
  if (!m) return null;
  const k = (m[1] as string).toLowerCase();
  if (k === 'h264') return 'h264';
  if (k === 'hevc' || k === 'h265') return 'hevc';
  return 'lain';
}

/** Perlu encode ulang ke H.264 untuk browser? Ya bila kodek bukan H.264 / tak diketahui, atau ada area privasi. */
export function perluEncodeUlang(kodek: KodekVideo | null, filterPrivasi: string | null): boolean {
  return kodek !== 'h264' || Boolean(filterPrivasi);
}

/** Mode video yang dipakai: `mse` bila klien mendukung dan server tidak memaksa `jpeg`. */
export function pilihModeVideo(klienMse: boolean, paksaServer: ModeVideo | null): ModeVideo {
  if (paksaServer === 'jpeg') return 'jpeg';
  return klienMse ? 'mse' : 'jpeg';
}
