/**
 * Penyimpanan versi model deteksi (bagian H) dan resolver model aktif.
 *
 * Folder `LATIH_MODEL_DIR` (bawaan `dashboard/storage/model`):
 *   - `versi/<id>/model.onnx` + `meta.json` (+ `banding/<bid>.json`), id = `mYYYYMMDD-HHMMSS-<sha8>`;
 *   - `aktif.json` ({id, sebelumnya, waktu, oleh}) ditulis atomik (tulis `.tmp` lalu rename);
 *   - `.sementara/` berkas unggahan yang sedang divalidasi;
 *   - `banding-bawaan/` hasil banding untuk versi semu `bawaan`.
 * Versi semu `bawaan` = model ONNX lama (`storage/model/yolo26s-448x960[-nms].onnx`, dipilih DETEKSI_KEPALA), hanya
 * baca. Env `DETEKSI_MODEL` bila diisi MENANG atas `aktif.json` (UI menampilkan "dikunci env").
 * `modelAktif()` dibaca setiap sesi live mulai dan setiap pra-label memuat detektor (bukan sekali per proses).
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { jalurModelKepala, kepalaDariEnv } from '../deteksi/nms';

const DIR_DASHBOARD = path.resolve(
  import.meta.dir ?? path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

export const ID_BAWAAN = 'bawaan';
export const ID_ENV = 'env';
export const RE_ID_MODEL = /^m\d{8}-\d{6}-[0-9a-f]{8}$/;
export const BATAS_VERSI = 10;
export const BATAS_BYTE = 120 * 1024 * 1024;
export const MAKS_CATATAN = 500;

type Env = Readonly<Record<string, string | undefined>>;

export function dirModel(env: Env = process.env): string {
  const v = env.LATIH_MODEL_DIR?.trim();
  return v ? path.resolve(v) : path.resolve(DIR_DASHBOARD, 'storage/model');
}
export const dirVersi = (dir: string) => path.join(dir, 'versi');
export const dirSementaraModel = (dir: string) => path.join(dir, '.sementara');
export const jalurAktif = (dir: string) => path.join(dir, 'aktif.json');

export function idSah(id: unknown): id is string {
  return typeof id === 'string' && (id === ID_BAWAAN || RE_ID_MODEL.test(id));
}

/** Folder satu versi (id sudah divalidasi pola). */
export function folderVersi(dir: string, id: string): string {
  if (!RE_ID_MODEL.test(id)) throw new Error('id model tidak valid');
  return path.join(dirVersi(dir), id);
}

export function dirBanding(dir: string, id: string): string {
  return id === ID_BAWAAN
    ? path.join(dir, 'banding-bawaan')
    : path.join(folderVersi(dir, id), 'banding');
}

export interface MetaModel {
  id: string;
  namaAsli: string;
  /** Nama kelas internal dashboard menurut indeks model (nc 80: 4 kelas kendaraan COCO). */
  kelas: string[];
  nc: number;
  tinggi: number;
  lebar: number;
  kepala: 'nms';
  ukuranByte: number;
  sha256: string;
  dibuat: string;
  oleh: string | null;
  catatan: string;
  validasi: { ok: boolean; inferMs: number | null };
}

export interface AktifJson {
  id: string;
  sebelumnya: string | null;
  waktu: string | null;
  oleh: string | null;
}

export function tulisJsonAtomik(jalur: string, isi: unknown): void {
  mkdirSync(path.dirname(jalur), { recursive: true });
  const tmp = `${jalur}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(isi, null, 2)}\n`);
  renameSync(tmp, jalur);
}

export function bacaMetaModel(dir: string, id: string): MetaModel | null {
  if (!RE_ID_MODEL.test(id)) return null;
  try {
    const m = JSON.parse(
      readFileSync(path.join(folderVersi(dir, id), 'meta.json'), 'utf8'),
    ) as MetaModel;
    if (m.id !== id || !existsSync(path.join(folderVersi(dir, id), 'model.onnx'))) return null;
    return m;
  } catch {
    return null;
  }
}

/** Semua versi tersimpan (tanpa bawaan), terbaru dulu. Folder rusak dilewati. */
export function daftarMetaModel(dir: string): MetaModel[] {
  let isi: string[] = [];
  try {
    isi = readdirSync(dirVersi(dir));
  } catch {
    return [];
  }
  return isi
    .filter((n) => RE_ID_MODEL.test(n))
    .map((n) => bacaMetaModel(dir, n))
    .filter((m): m is MetaModel => m !== null)
    .sort((a, b) => (a.dibuat < b.dibuat ? 1 : a.dibuat > b.dibuat ? -1 : a.id < b.id ? 1 : -1));
}

export function bacaAktif(dir: string): AktifJson {
  try {
    const a = JSON.parse(readFileSync(jalurAktif(dir), 'utf8')) as Partial<AktifJson>;
    if (!idSah(a.id)) throw new Error('aktif.json rusak');
    return {
      id: a.id,
      sebelumnya: idSah(a.sebelumnya) ? a.sebelumnya : null,
      waktu: typeof a.waktu === 'string' ? a.waktu : null,
      oleh: typeof a.oleh === 'string' ? a.oleh : null,
    };
  } catch {
    return { id: ID_BAWAAN, sebelumnya: null, waktu: null, oleh: null };
  }
}

export function tulisAktif(dir: string, a: AktifJson): void {
  tulisJsonAtomik(jalurAktif(dir), a);
}

/** Model yang dipakai detektor (jalur + ukuran masukan). */
export interface ModelTerpilih {
  id: string;
  jalur: string;
  tinggi: number;
  lebar: number;
  /** true = jalur dipakai apa adanya (tanpa penyesuaian nama `-nms`). */
  jalurTetap: boolean;
  dikunciEnv: boolean;
}

/**
 * Ukuran masukan: env DETEKSI_MODEL_TINGGI/DETEKSI_MODEL_LEBAR (bila valid) menang; bila tidak diisi dibaca dari nama
 * berkas `<nama>-<tinggi>x<lebar>[-nms].onnx`; bila tidak ada pola itu: 448 x 960.
 */
export function ukuranMasukan(
  model: string,
  tinggiEnv = '',
  lebarEnv = '',
): { tinggi: number; lebar: number } {
  const dariNama = /-(\d+)x(\d+)(?:-nms)?\.onnx$/i.exec(model);
  const pilih = (nilai: string, nama: number | undefined, bawaan: number) => {
    const n = Number(nilai);
    if (nilai !== '' && Number.isFinite(n) && n >= 32 && n <= 1920) return Math.round(n);
    return nama && nama >= 32 && nama <= 1920 ? nama : bawaan;
  };
  return {
    tinggi: pilih(tinggiEnv, dariNama ? Number(dariNama[1]) : undefined, 448),
    lebar: pilih(lebarEnv, dariNama ? Number(dariNama[2]) : undefined, 960),
  };
}

const e = (env: Env, k: string) => env[k]?.trim() || '';

/** Model bawaan (perilaku lama `konfigDeteksi`): jalur `-nms` disesuaikan di DetektorWorker. */
export function modelBawaan(env: Env = process.env): ModelTerpilih {
  return {
    id: ID_BAWAAN,
    jalur: path.resolve(DIR_DASHBOARD, 'storage/model/yolo26s-448x960.onnx'),
    ...ukuranMasukan('', e(env, 'DETEKSI_MODEL_TINGGI'), e(env, 'DETEKSI_MODEL_LEBAR')),
    jalurTetap: false,
    dikunciEnv: false,
  };
}

/** Jalur berkas bawaan yang benar-benar dipakai (sesuai DETEKSI_KEPALA). */
export function jalurBawaanNyata(env: Env = process.env): string {
  const m = modelBawaan(env);
  try {
    return jalurModelKepala(m.jalur, kepalaDariEnv(env.DETEKSI_KEPALA));
  } catch {
    return jalurModelKepala(m.jalur, 'nms');
  }
}

/** Model versi id (atau bawaan); null bila tidak ada. */
export function modelDenganId(
  dir: string,
  id: string,
  env: Env = process.env,
): ModelTerpilih | null {
  if (id === ID_BAWAAN) return modelBawaan(env);
  const m = bacaMetaModel(dir, id);
  if (!m) return null;
  return {
    id,
    jalur: path.join(folderVersi(dir, id), 'model.onnx'),
    tinggi: m.tinggi,
    lebar: m.lebar,
    jalurTetap: true,
    dikunciEnv: false,
  };
}

/** Resolver model aktif: env DETEKSI_MODEL > aktif.json (versi masih ada) > bawaan. */
export function modelAktif(dir: string = dirModel(), env: Env = process.env): ModelTerpilih {
  const jalurEnv = e(env, 'DETEKSI_MODEL');
  if (jalurEnv)
    return {
      id: ID_ENV,
      jalur: jalurEnv,
      ...ukuranMasukan(jalurEnv, e(env, 'DETEKSI_MODEL_TINGGI'), e(env, 'DETEKSI_MODEL_LEBAR')),
      jalurTetap: false, // DetektorWorker sudah memakai DETEKSI_MODEL apa adanya
      dikunciEnv: true,
    };
  const a = bacaAktif(dir);
  return (a.id !== ID_BAWAAN ? modelDenganId(dir, a.id, env) : null) ?? modelBawaan(env);
}

/** Ukuran berkas bawaan (0 bila tidak ada) dan waktu ubah. */
export function infoBawaan(env: Env = process.env): {
  ada: boolean;
  ukuranByte: number;
  dibuat: string | null;
} {
  try {
    const st = statSync(jalurBawaanNyata(env));
    return { ada: true, ukuranByte: st.size, dibuat: new Date(st.mtimeMs).toISOString() };
  } catch {
    return { ada: false, ukuranByte: 0, dibuat: null };
  }
}

/**
 * Sapu sisa unggahan (`.sementara/`) dan folder versi tanpa meta yang sah (mis. server mati di tengah validasi).
 * Dipanggil sekali saat server mulai (`prod.ts`, `dev.ts`), saat belum ada tugas model. Mengembalikan jumlah yang dihapus.
 */
export function sapuSisaModel(dir: string = dirModel()): number {
  let n = 0;
  try {
    for (const f of readdirSync(dirSementaraModel(dir))) {
      rmSync(path.join(dirSementaraModel(dir), f), { recursive: true, force: true });
      n++;
    }
  } catch {
    // folder belum ada
  }
  try {
    for (const id of readdirSync(dirVersi(dir))) {
      if (!RE_ID_MODEL.test(id) || bacaMetaModel(dir, id)) continue;
      rmSync(path.join(dirVersi(dir), id), { recursive: true, force: true });
      n++;
    }
  } catch {
    // folder belum ada
  }
  return n;
}
