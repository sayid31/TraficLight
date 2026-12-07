/**
 * Gambar acuan editor penanda dari snapshot CCTV. Satu JPEG per kamera di `storage/frame/<id>/acuan.jpg`
 * (+ `acuan.json`: lebar, tinggi, sha256, waktu, penulis). Penulisan ATOMIK (berkas sementara lalu rename).
 * Hanya gambar, angka, dan konfigurasi yang ditulis ke disk; tidak ada video, segmen, atau alamat kamera.
 */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { jalurFrame } from '../penanda/frame';
import { GalatPenanda } from '../penanda/layanan';
import { GalatCctv } from './galat';
import { dimensiJpeg, jpegUtuh } from './snapshot';

export const MAKS_BYTE_ACUAN = 2 * 1024 * 1024;
export const DIMENSI_MIN_ACUAN = 64;
export const DIMENSI_MAKS_ACUAN = 4096;
/** Snapshot di cache yang lebih muda dari ini dipakai sebagai acuan (yang baru dilihat pengguna). */
export const UMUR_MAKS_CACHE_ACUAN_MS = 60_000;

export interface MetadataAcuan {
  lebar: number;
  tinggi: number;
  sha256: string;
  /** ISO: kapan gambar diambil dari kamera. */
  diambil: string;
  /** ISO: kapan ditulis ke disk. */
  ditulis: string;
  penulis: { id: string; nama: string };
}

export interface StatusAcuan {
  ada: boolean;
  lebar: number | null;
  tinggi: number | null;
  sha256: string | null;
  diambil: string | null;
  ditulis: string | null;
}

const KOSONG: StatusAcuan = {
  ada: false,
  lebar: null,
  tinggi: null,
  sha256: null,
  diambil: null,
  ditulis: null,
};

/** Jalur dibentuk lewat `jalurFrame` (id divalidasi; GalatPenanda 400 bila tidak valid). */
function jalur(kameraId: string) {
  let jpg: string;
  try {
    jpg = jalurFrame(kameraId);
  } catch (e) {
    if (e instanceof GalatPenanda) throw new GalatCctv(e.status, e.code, e.message);
    throw e;
  }
  return { jpg, json: path.join(path.dirname(jpg), 'acuan.json') };
}

/** Periksa JPEG; melempar GalatCctv 422 bila tidak layak jadi gambar acuan. */
export function periksaJpegAcuan(jpeg: Uint8Array): { lebar: number; tinggi: number } {
  if (jpeg.length > MAKS_BYTE_ACUAN)
    throw new GalatCctv(
      422,
      'ACUAN_TERLALU_BESAR',
      `Gambar terlalu besar untuk gambar acuan (maksimal ${MAKS_BYTE_ACUAN / 1024 / 1024} MB).`,
    );
  const dim = dimensiJpeg(jpeg);
  if (!dim || !jpegUtuh(jpeg))
    throw new GalatCctv(422, 'ACUAN_TIDAK_VALID', 'Gambar bukan JPEG yang valid.');
  if (
    dim.lebar < DIMENSI_MIN_ACUAN ||
    dim.tinggi < DIMENSI_MIN_ACUAN ||
    dim.lebar > DIMENSI_MAKS_ACUAN ||
    dim.tinggi > DIMENSI_MAKS_ACUAN
  )
    throw new GalatCctv(
      422,
      'ACUAN_DIMENSI_TIDAK_VALID',
      `Ukuran gambar di luar batas (${DIMENSI_MIN_ACUAN} sampai ${DIMENSI_MAKS_ACUAN} piksel per sisi).`,
    );
  return dim;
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

/** Tulis gambar acuan + metadata secara atomik. Mengembalikan metadata. */
export function simpanAcuan(o: {
  kameraId: string;
  jpeg: Uint8Array;
  diambilMs: number;
  penulis: { id: string; nama: string };
  sekarang?: () => number;
}): MetadataAcuan {
  const { jpg, json } = jalur(o.kameraId);
  const dim = periksaJpegAcuan(o.jpeg);
  const meta: MetadataAcuan = {
    lebar: dim.lebar,
    tinggi: dim.tinggi,
    sha256: createHash('sha256').update(o.jpeg).digest('hex'),
    diambil: new Date(o.diambilMs).toISOString(),
    ditulis: new Date((o.sekarang ?? Date.now)()).toISOString(),
    penulis: o.penulis,
  };
  try {
    mkdirSync(path.dirname(jpg), { recursive: true });
    tulisAtomik(jpg, o.jpeg);
    tulisAtomik(json, JSON.stringify(meta));
  } catch {
    throw new GalatCctv(
      500,
      'ACUAN_GAGAL_TULIS',
      'Gambar acuan gagal disimpan di server. Coba lagi.',
    );
  }
  return meta;
}

/** Status gambar acuan satu kamera (tanpa gambar). Bila metadata hilang tetapi gambar ada, dihitung dari gambar. */
export function statusAcuan(kameraId: string): StatusAcuan {
  const { jpg, json } = jalur(kameraId);
  if (!existsSync(jpg)) return KOSONG;
  try {
    const m = JSON.parse(readFileSync(json, 'utf8')) as Partial<MetadataAcuan>;
    if (typeof m.lebar === 'number' && typeof m.tinggi === 'number' && typeof m.sha256 === 'string')
      return {
        ada: true,
        lebar: m.lebar,
        tinggi: m.tinggi,
        sha256: m.sha256,
        diambil: m.diambil ?? null,
        ditulis: m.ditulis ?? null,
      };
  } catch {
    // jatuh ke penghitungan dari gambar
  }
  try {
    const b = new Uint8Array(readFileSync(jpg));
    const dim = dimensiJpeg(b);
    if (!dim) return KOSONG;
    return {
      ada: true,
      lebar: dim.lebar,
      tinggi: dim.tinggi,
      sha256: createHash('sha256').update(b).digest('hex'),
      diambil: null,
      ditulis: null,
    };
  } catch {
    return KOSONG;
  }
}
