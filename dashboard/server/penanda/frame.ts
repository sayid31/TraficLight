/**
 * Gambar acuan penanda: satu berkas JPEG per kamera di `storage/frame/<kameraId>/acuan.jpg` (folder ini
 * diabaikan git; gambar bisa memuat wajah/plat, jadi hanya dilayani ke super-admin lewat endpoint).
 * Jalur dibentuk hanya dari ID kamera yang lolos `KAMERA_ID_RE` (huruf kecil, angka, "-" dan "_"), jadi
 * tidak ada celah path traversal; pemeriksaan jalur akhir dilakukan sekali lagi sebagai lapisan kedua.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { GalatPenanda, pastikanKameraId } from './layanan';

export const NAMA_BERKAS_ACUAN = 'acuan.jpg';

/** Folder dasar (relatif ke folder kerja, sama seperti DATABASE_FILE bawaan `storage/app.db`). `FRAME_DIR` menimpa (tes). */
export function folderFrame(): string {
  const env = process.env.FRAME_DIR?.trim();
  return env ? path.resolve(env) : path.resolve('storage', 'frame');
}

/** Jalur berkas acuan untuk satu kamera; melempar GalatPenanda 400 bila ID tidak valid. */
export function jalurFrame(kameraId: string, dasar: string = folderFrame()): string {
  pastikanKameraId(kameraId);
  const akar = path.resolve(dasar);
  const jalur = path.resolve(akar, kameraId, NAMA_BERKAS_ACUAN);
  if (!jalur.startsWith(akar + path.sep))
    throw new GalatPenanda(400, 'KAMERA_ID_TIDAK_VALID', 'ID kamera tidak valid.');
  return jalur;
}

/** Apakah gambar acuan sudah ada? (sinkron; dipakai loader halaman) */
export function adaFrame(kameraId: string, dasar?: string): boolean {
  return existsSync(jalurFrame(kameraId, dasar));
}

/** Berkas gambar acuan, atau null bila belum dibuat. */
export async function ambilFrame(kameraId: string, dasar?: string): Promise<Blob | null> {
  const berkas = Bun.file(jalurFrame(kameraId, dasar));
  return (await berkas.exists()) ? berkas : null;
}
