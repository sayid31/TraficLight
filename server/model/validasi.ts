/**
 * Validasi model ONNX unggahan (bagian H; keputusan 12: ONNX saja, tanpa `.pt`).
 *
 * Pemeriksaan nyata berjalan di SUBPROSES Bun (`server/deteksi/periksa-onnx.ts`) dengan batas waktu, supaya model
 * rusak/berbahaya yang menjatuhkan onnxruntime tidak menjatuhkan server: muat sesi, bentuk masukan/keluaran,
 * metadata (`names`, `imgsz`), dan satu infer uji pada tensor abu-abu. Aturan (murni, `nilaiModel`):
 *   - masukan [1,3,H,W]; H dan W kelipatan 32 (32-1920), dari bentuk tetap atau metadata `imgsz` (IMGSZ);
 *   - keluaran kepala mentah [1, 4+nc, N] (BENTUK_SALAH; kepala e2e [1,300,6] ditolak karena hanya untuk COCO);
 *   - nc 4 atau 7; nc 80 hanya bila env MODEL_IZINKAN_COCO=1 (uji alur) (NC_SALAH);
 *   - nc 4/7: metadata `names` wajib ada, berjumlah nc, semua nama dikenal dashboard (KELAS_TIDAK_DIKENAL);
 *   - sesi gagal dimuat / infer gagal / subproses mati = MUAT_GAGAL.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KELAS_COCO, petakanNama, uraiNamaMetadata } from '../deteksi/kelas-model';
import { kenaliKepala } from '../deteksi/nms';

export type RincianTidakValid =
  | 'NC_SALAH'
  | 'KELAS_TIDAK_DIKENAL'
  | 'BENTUK_SALAH'
  | 'IMGSZ'
  | 'MUAT_GAGAL';

export class GalatModel extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly rincian?: string,
  ) {
    super(message);
    this.name = 'GalatModel';
  }
}

export const tidakValid = (rincian: RincianTidakValid, pesan: string) =>
  new GalatModel(422, 'MODEL_TIDAK_VALID', pesan, rincian);

/** Hasil mentah pemeriksaan subproses. */
export interface InfoOnnx {
  masukan: ReadonlyArray<number | string>;
  keluaran: ReadonlyArray<number>;
  metadata: Record<string, string>;
  inferMs: number;
}

export interface HasilValidasi {
  nc: number;
  kelas: string[];
  tinggi: number;
  lebar: number;
  kepala: 'nms';
  inferMs: number;
}

const kelipatan32 = (n: number) => Number.isInteger(n) && n >= 32 && n <= 1920 && n % 32 === 0;

/** Urai `imgsz` metadata Ultralytics: "[448, 960]" atau "640". */
export function uraiImgsz(v: string | undefined): { tinggi: number; lebar: number } | null {
  if (!v) return null;
  const angka = v.match(/\d+/g)?.map(Number) ?? [];
  if (angka.length === 1) return { tinggi: angka[0] as number, lebar: angka[0] as number };
  if (angka.length === 2) return { tinggi: angka[0] as number, lebar: angka[1] as number };
  return null;
}

/** Ukuran masukan dari bentuk masukan (bila tetap) atau metadata. */
export function ukuranDariInfo(info: Pick<InfoOnnx, 'masukan' | 'metadata'>): {
  tinggi: number;
  lebar: number;
} {
  const m = info.masukan;
  if (m.length !== 4 || (typeof m[1] === 'number' && m[1] !== 3))
    throw tidakValid(
      'BENTUK_SALAH',
      `Bentuk masukan model harus [1,3,H,W], bukan [${m.join(',')}].`,
    );
  const [, , h, w] = m;
  let ukuran =
    typeof h === 'number' && typeof w === 'number' && h > 0 && w > 0
      ? { tinggi: h, lebar: w }
      : null;
  ukuran ??= uraiImgsz(info.metadata.imgsz);
  if (!ukuran)
    throw tidakValid(
      'IMGSZ',
      'Ukuran masukan model tidak diketahui (bentuk dinamis tanpa metadata imgsz).',
    );
  if (!kelipatan32(ukuran.tinggi) || !kelipatan32(ukuran.lebar))
    throw tidakValid(
      'IMGSZ',
      `Ukuran masukan ${ukuran.tinggi}x${ukuran.lebar} harus kelipatan 32 (32 sampai 1920).`,
    );
  return ukuran;
}

/** Aturan validasi (murni). Melempar GalatModel 422 MODEL_TIDAK_VALID dengan rincian. */
export function nilaiModel(info: InfoOnnx, o: { izinkanCoco?: boolean } = {}): HasilValidasi {
  const ukuran = ukuranDariInfo(info);
  let kepala: string;
  try {
    kepala = kenaliKepala(info.keluaran);
  } catch {
    throw tidakValid(
      'BENTUK_SALAH',
      `Bentuk keluaran model tidak dikenal: [${info.keluaran.join(',')}].`,
    );
  }
  if (kepala !== 'nms' || info.keluaran[0] !== 1)
    throw tidakValid(
      'BENTUK_SALAH',
      `Keluaran harus kepala mentah [1, 4+nc, N] (ekspor dengan nms=False), bukan [${info.keluaran.join(',')}].`,
    );
  const nc = (info.keluaran[1] as number) - 4;
  if (nc === 80) {
    if (!o.izinkanCoco)
      throw tidakValid(
        'NC_SALAH',
        'Model COCO 80 kelas hanya boleh untuk uji (MODEL_IZINKAN_COCO=1).',
      );
    return {
      nc,
      kelas: Object.values(KELAS_COCO),
      ...ukuran,
      kepala: 'nms',
      inferMs: info.inferMs,
    };
  }
  if (nc !== 4 && nc !== 7)
    throw tidakValid('NC_SALAH', `Jumlah kelas model ${nc}; yang diterima 4 atau 7.`);
  const nama = info.metadata.names ? uraiNamaMetadata(info.metadata.names) : null;
  if (!nama)
    throw tidakValid(
      'KELAS_TIDAK_DIKENAL',
      'Metadata nama kelas (names) tidak ada di berkas ONNX.',
    );
  if (nama.length !== nc)
    throw tidakValid(
      'KELAS_TIDAK_DIKENAL',
      `Jumlah nama kelas (${nama.length}) tidak sama dengan keluaran model (${nc}).`,
    );
  const { peta, takDikenal } = petakanNama(nama);
  if (takDikenal.length)
    throw tidakValid(
      'KELAS_TIDAK_DIKENAL',
      `Nama kelas tidak dikenal: ${takDikenal.slice(0, 7).join(', ')}.`,
    );
  const ids = new Set(peta.values());
  if (ids.size !== nc) throw tidakValid('KELAS_TIDAK_DIKENAL', 'Ada nama kelas ganda.');
  // Nama internal menurut indeks (alias Inggris dibakukan).
  const NAMA: Record<number, string> = {
    1: 'sepeda',
    2: 'mobil',
    3: 'motor',
    5: 'bus',
    7: 'truk',
    100: 'becak',
    101: 'bentor',
  };
  const kelas = nama.map((_n, i) => NAMA[peta.get(i) as number] as string);
  return { nc, kelas, ...ukuran, kepala: 'nms', inferMs: info.inferMs };
}

/**
 * Samarkan jalur berkas dari pesan galat onnxruntime (jalur sementara di server tidak boleh sampai ke klien):
 * jalur model diganti `<model>`, jalur absolut lain (Windows `C:\...`, UNC, POSIX) diganti `<jalur>`.
 */
export function samarkanJalur(pesan: string, jalur = ''): string {
  let t = pesan;
  if (jalur) {
    t = t.split(jalur).join('<model>');
    t = t.split(jalur.replace(/\\/g, '/')).join('<model>');
  }
  return t
    .replace(/(?:[A-Za-z]:|\\\\[^\\\s'"]+)[\\/][^\s'"<>|]*/g, '<jalur>')
    .replace(/(?<![\w<])\/(?:[^\s'"/<>]+\/)+[^\s'"<>]*/g, '<jalur>');
}

const SKRIP = path.resolve(
  import.meta.dir ?? path.dirname(fileURLToPath(import.meta.url)),
  '../deteksi/periksa-onnx.ts',
);
export const BATAS_PERIKSA_MS = 120_000;

/** Jalankan pemeriksa di subproses Bun (batas waktu, bisa dibatalkan). */
export async function periksaOnnxSubproses(
  jalur: string,
  o: { batasMs?: number; sinyal?: AbortSignal } = {},
): Promise<InfoOnnx> {
  const p = Bun.spawn([process.execPath, SKRIP, jalur], {
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'ignore',
    env: { ...process.env, NODE_ENV: process.env.NODE_ENV ?? 'production' },
  });
  const bunuh = () => {
    try {
      p.kill();
    } catch {
      /* sudah selesai */
    }
  };
  const timer = setTimeout(bunuh, o.batasMs ?? BATAS_PERIKSA_MS);
  o.sinyal?.addEventListener('abort', bunuh);
  try {
    const teks = await new Response(p.stdout as ReadableStream).text();
    const kode = await p.exited;
    if (o.sinyal?.aborted) throw new GalatModel(409, 'DIBATALKAN', 'Validasi dibatalkan.');
    const baris = teks.trim().split('\n').at(-1) ?? '';
    let hasil: { ok: boolean; pesan?: string } & Partial<InfoOnnx>;
    try {
      hasil = JSON.parse(baris);
    } catch {
      throw tidakValid(
        'MUAT_GAGAL',
        `Model tidak bisa dimuat (pemeriksa keluar dengan kode ${kode}).`,
      );
    }
    if (!hasil.ok || !hasil.masukan || !hasil.keluaran)
      throw tidakValid(
        'MUAT_GAGAL',
        `Model tidak bisa dimuat oleh onnxruntime: ${samarkanJalur(hasil.pesan ?? 'galat', jalur).slice(0, 160)}`,
      );
    return {
      masukan: hasil.masukan,
      keluaran: hasil.keluaran,
      metadata: hasil.metadata ?? {},
      inferMs: Number(hasil.inferMs) || 0,
    };
  } finally {
    clearTimeout(timer);
    o.sinyal?.removeEventListener('abort', bunuh);
  }
}
