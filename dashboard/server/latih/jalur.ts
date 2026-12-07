/**
 * Jalur berkas alat latih. `LATIH_DIR` (bawaan `<repo>/latih`): `rekaman/`, `rekaman/.sementara/`, `frame/`, ...
 * Tidak di `dashboard/storage` dan tidak pernah dilayani statis. Nama klip SELALU divalidasi sebelum dipakai
 * membentuk jalur (tanpa traversal).
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { namaKlipSah } from './nama';

// `import.meta.dir` hanya ada di Bun; module runner Vite (SSR dev) hanya punya `import.meta.url`.
export const DIR_DASHBOARD = path.resolve(
  import.meta.dir ?? path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

export function dirLatih(env: Record<string, string | undefined> = process.env): string {
  const v = env.LATIH_DIR?.trim();
  return v ? path.resolve(v) : path.resolve(DIR_DASHBOARD, '..', 'latih');
}

export const dirRekaman = (dir: string) => path.join(dir, 'rekaman');
export const dirSementara = (dir: string) => path.join(dir, 'rekaman', '.sementara');

export const dirFrame = (dir: string) => path.join(dir, 'frame');
export const dirFrameSementara = (dir: string) => path.join(dir, 'frame', '.sementara');
export const dirFrameMeta = (dir: string) => path.join(dir, 'frame', '.meta');
export const dirBerlabel = (dir: string) => path.join(dir, 'berlabel', 'magelang');
export const jalurDatasetZip = (dir: string) => path.join(dir, 'dataset.zip');
export const jalurRingkasanDataset = (dir: string) => path.join(dir, 'dataset', 'ringkasan.json');

export class NamaTidakSah extends Error {
  constructor() {
    super('Nama klip tidak valid.');
    this.name = 'NamaTidakSah';
  }
}

/** Jalur `.mp4` dan `.json` satu klip; melempar `NamaTidakSah` bila nama tidak lolos regex. */
export function jalurKlip(dir: string, nama: string): { mp4: string; json: string } {
  if (!namaKlipSah(nama)) throw new NamaTidakSah();
  const d = dirRekaman(dir);
  return { mp4: path.join(d, `${nama}.mp4`), json: path.join(d, `${nama}.json`) };
}

export function jalurSementara(dir: string, nama: string, ekstensi: 'ts' | 'mp4'): string {
  if (!namaKlipSah(nama)) throw new NamaTidakSah();
  return path.join(dirSementara(dir), `${nama}.${ekstensi}`);
}

const ISI_GITIGNORE =
  '# Ditulis server (alat latih). Data latih tidak boleh masuk repo.\nrekaman/\nframe/\nberlabel/\ndataset/\ndataset.zip\ngt/\n';

/** Buat folder kerja dan tulis `.gitignore` (hanya bila belum ada; folder kode di `latih/` tidak ikut diabaikan). */
export function siapkanFolder(dir: string): void {
  mkdirSync(dirSementara(dir), { recursive: true });
  mkdirSync(dirFrameSementara(dir), { recursive: true });
  mkdirSync(dirFrameMeta(dir), { recursive: true });
  const gi = path.join(dir, '.gitignore');
  if (!existsSync(gi)) writeFileSync(gi, ISI_GITIGNORE);
}
