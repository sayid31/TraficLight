/**
 * Pemanggil `latih/alat_ui.py` (zip paket label, impor label, dataset). Python dari `LATIH_PYTHON` (bawaan
 * `<repo>/.venv/Scripts/python.exe`; di non-Windows `<repo>/.venv/bin/python`). Bila tidak ada, fitur ini dimatikan
 * dengan pesan jelas (`PYTHON_TIDAK_ADA`, 503), fitur rekam/frame tetap jalan. Keluaran skrip = satu baris JSON.
 * Pesan galat dari skrip hanya memuat nama frame/grup dan angka (tanpa jalur), jadi aman dikirim ke browser.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { GalatCctv } from '../cctv/galat';
import { DIR_DASHBOARD } from './jalur';

const DIR_REPO = path.resolve(DIR_DASHBOARD, '..');
export const SKRIP_ALAT = path.resolve(DIR_REPO, 'latih', 'alat_ui.py');
export const BATAS_WAKTU_PYTHON_MS = 10 * 60_000;
const MAKS_KELUARAN = 2 * 1024 * 1024;

/** Galat dengan rincian tambahan dari skrip Python (aman: tanpa jalur). */
export class GalatAlat extends GalatCctv {
  readonly rincian: string | null;
  constructor(status: number, code: string, message: string, rincian: string | null = null) {
    super(status, code, message);
    this.rincian = rincian;
    this.name = 'GalatAlat';
  }
}

export function jalurPython(env: Record<string, string | undefined> = process.env): string {
  const v = env.LATIH_PYTHON?.trim();
  if (v) return path.resolve(v);
  return process.platform === 'win32'
    ? path.resolve(DIR_REPO, '.venv', 'Scripts', 'python.exe')
    : path.resolve(DIR_REPO, '.venv', 'bin', 'python');
}

/** Folder Indonesia Vehicle v1 dari `LATIH_INDONESIA` (dipisah `;`). */
export function foldersIndonesia(env: Record<string, string | undefined> = process.env): string[] {
  return (env.LATIH_INDONESIA ?? '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => path.resolve(s));
}

export type HasilPython =
  | { ok: true; [k: string]: unknown }
  | { ok: false; kode: string; pesan: string };

export interface KeluaranProses {
  kode: number;
  stdout: string;
  stderr: string;
}
export type PemijahPython = (
  biner: string,
  args: string[],
  batasMs: number,
) => Promise<KeluaranProses>;

async function bacaBatas(s: ReadableStream<Uint8Array> | null, maks: number): Promise<string> {
  if (!s) return '';
  const dec = new TextDecoder();
  let teks = '';
  for await (const c of s) if (teks.length < maks) teks += dec.decode(c, { stream: true });
  return teks;
}

export const pemijahPythonBun: PemijahPython = async (biner, args, batasMs) => {
  const p = Bun.spawn([biner, '-X', 'utf8', ...args], {
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  const timer = setTimeout(() => p.kill(), batasMs);
  try {
    const [stdout, stderr, kode] = await Promise.all([
      bacaBatas(p.stdout, MAKS_KELUARAN),
      bacaBatas(p.stderr, 4000),
      p.exited,
    ]);
    return { kode, stdout, stderr };
  } finally {
    clearTimeout(timer);
  }
};

export interface DepPython {
  python(): string;
  skrip?: string;
  pemijah?: PemijahPython;
  batasMs?: number;
  log?(pesan: string, meta?: Record<string, unknown>): void;
}

export class AlatPython {
  constructor(private readonly dep: DepPython) {}

  /** null = siap; selain itu pesan alasan (tanpa jalur). */
  masalah(): string | null {
    if (!existsSync(this.dep.python()))
      return 'Python untuk alat dataset tidak ditemukan. Pasang .venv (python -m venv .venv lalu pip install pyyaml) atau isi LATIH_PYTHON.';
    if (!existsSync(this.dep.skrip ?? SKRIP_ALAT)) return 'Skrip latih/alat_ui.py tidak ditemukan.';
    return null;
  }

  siap(): boolean {
    return this.masalah() === null;
  }

  /** Jalankan subperintah; melempar `GalatAlat` bila Python tidak ada atau skrip menolak. */
  async jalankan(sub: string, args: string[]): Promise<{ [k: string]: unknown }> {
    const m = this.masalah();
    if (m) throw new GalatAlat(503, 'PYTHON_TIDAK_ADA', m);
    const pemijah = this.dep.pemijah ?? pemijahPythonBun;
    let o: KeluaranProses;
    try {
      o = await pemijah(
        this.dep.python(),
        [this.dep.skrip ?? SKRIP_ALAT, sub, ...args],
        this.dep.batasMs ?? BATAS_WAKTU_PYTHON_MS,
      );
    } catch {
      throw new GalatAlat(500, 'PYTHON_GALAT', 'Python tidak bisa dijalankan di server.');
    }
    const baris = o.stdout.trim().split('\n').filter(Boolean).pop() ?? '';
    let h: HasilPython | null = null;
    try {
      const j = JSON.parse(baris) as HasilPython;
      if (j && typeof j === 'object' && typeof (j as { ok?: unknown }).ok === 'boolean') h = j;
    } catch {
      h = null;
    }
    if (!h) {
      this.dep.log?.('latih: keluaran python tidak terbaca', {
        sub,
        kode: o.kode,
        stderr: o.stderr.slice(-300),
      });
      throw new GalatAlat(
        500,
        'PYTHON_GALAT',
        'Alat dataset gagal tanpa keterangan. Cek log server.',
      );
    }
    if (h.ok) return h;
    if (h.kode === 'PYTHON_GALAT')
      this.dep.log?.('latih: python galat', { sub, stderr: o.stderr.slice(-400) });
    throw new GalatAlat(
      statusKodePython(h.kode),
      h.kode,
      'Alat dataset menolak permintaan.',
      String(h.pesan ?? '').slice(0, 400),
    );
  }
}

const KODE_413 = new Set(['ZIP_TERLALU_BESAR', 'ZIP_TERLALU_BANYAK', 'BERKAS_TERLALU_BESAR']);
export function statusKodePython(kode: string): number {
  if (kode === 'PYTHON_GALAT') return 500;
  if (KODE_413.has(kode)) return 413;
  return 422;
}
