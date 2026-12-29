/**
 * Pembantu tes: memuat fixture Python dari `dashboard/storage/fixture/` (dibuat `tools/python/buat_fixture.py`,
 * di-ignore git). Bila folder/berkas tidak ada, `fixtureTersedia` = false dan tes tingkat 1 dilewati.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const FOLDER_FIXTURE = path.join(import.meta.dir, '..', '..', 'storage', 'fixture');

export const fixtureTersedia =
  existsSync(path.join(FOLDER_FIXTURE, 'meta.json')) &&
  existsSync(path.join(FOLDER_FIXTURE, 'deteksi.jsonl')) &&
  existsSync(path.join(FOLDER_FIXTURE, 'keluaran_python.jsonl'));

export function bacaBytes(nama: string): Uint8Array {
  const b = readFileSync(path.join(FOLDER_FIXTURE, nama));
  return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
}

export function bacaJson<T>(nama: string): T {
  return JSON.parse(readFileSync(path.join(FOLDER_FIXTURE, nama), 'utf-8')) as T;
}

export function bacaJsonl<T>(nama: string): T[] {
  return readFileSync(path.join(FOLDER_FIXTURE, nama), 'utf-8')
    .split('\n')
    .filter((s) => s.trim() !== '')
    .map((s) => JSON.parse(s) as T);
}
