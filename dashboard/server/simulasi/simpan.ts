/** Penyimpanan berkas skenario dan hasil simulasi (JSON, tulis atomik). Id divalidasi regex sebelum jadi jalur. */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { dirHasil, dirKerja, dirSkenario, idHasilSah, idSkenarioSah } from './jalur';
import type { KakiSemua } from './validasi';

export const MAKS_SKENARIO = 50;
export const MAKS_HASIL = 100;

export interface Skenario {
  id: string;
  nama: string;
  catatan: string;
  kaki: KakiSemua;
  dibuat: string;
  diubah: string;
  oleh: string | null;
}

export type KeadaanHasil = 'berjalan' | 'selesai' | 'gagal' | 'batal';

export interface Metrik {
  rata: number;
  bawah: number | null;
  atas: number | null;
}
export interface HasilKaki {
  tundaanRataS: Metrik;
  tungguP95S: Metrik;
  antreanRataM: Metrik;
  antreanTerpanjangM: Metrik;
  lolosPerJam: Metrik;
  berhentiRata: Metrik;
}
export type TahapDeret = 'hijau' | 'kuning' | 'semua_merah';
/** Deret waktu ringkas satu algoritma (untuk diagram). `fase[i].fase` 0-3 = indeks kaki U,T,S,B; antrean per langkah (null = tak ada data). */
export interface DeretHasil {
  langkahS: number;
  t0: number;
  /** true bila fase atau antrean dipotong ke 2000 titik (data awal saja yang dipertahankan). */
  terpotong?: boolean;
  fase: { t: number; fase: number; tahap: TahapDeret }[];
  antreanM: {
    U: (number | null)[];
    T: (number | null)[];
    S: (number | null)[];
    B: (number | null)[];
  };
}
export interface HasilAlgoritma {
  deret?: DeretHasil;
  perKaki: Record<string, HasilKaki>;
  mutu: { teleport: unknown; tabrakan: unknown; kekekalanSelisih: unknown };
  hijauRataPerKakiS: Record<string, number>;
}
export interface BerkasHasil {
  hid: string;
  nama: string;
  dibuat: string;
  keadaan: KeadaanHasil;
  skenario: { nama: string; catatan: string; kaki: KakiSemua; skenarioId: string | null };
  param: { algoritma: string[]; jumlahSeed: number; ukurS: number; pemanasanS: number };
  algoritma: Record<string, HasilAlgoritma> | null;
  oleh?: string | null;
  rincian?: { y: Record<string, number>; yTotal: number };
  kode?: string;
  pesan?: string;
}

/** Tulis atomik: berkas sementara di folder yang sama lalu rename. */
export function tulisAtomik(jalur: string, data: unknown): void {
  mkdirSync(path.dirname(jalur), { recursive: true });
  const tmp = `${jalur}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(data), 'utf8');
    renameSync(tmp, jalur);
  } finally {
    rmSync(tmp, { force: true });
  }
}

function baca<T>(jalur: string): T | null {
  try {
    return JSON.parse(readFileSync(jalur, 'utf8')) as T;
  } catch {
    return null;
  }
}

function daftarId(dir: string, sah: (v: string) => boolean): string[] {
  try {
    return readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -5))
      .filter(sah);
  } catch {
    return [];
  }
}

// -------------------------------------------------------------------------------- skenario

export const jalurSkenario = (dir: string, id: string) => path.join(dirSkenario(dir), `${id}.json`);

export function bacaSkenario(dir: string, id: string): Skenario | null {
  if (!idSkenarioSah(id)) return null;
  const s = baca<Skenario>(jalurSkenario(dir, id));
  return s && s.id === id ? s : null;
}

export function daftarSkenario(dir: string): Skenario[] {
  return daftarId(dirSkenario(dir), idSkenarioSah)
    .map((id) => bacaSkenario(dir, id))
    .filter((s): s is Skenario => s !== null)
    .sort((a, b) => b.diubah.localeCompare(a.diubah));
}

export function simpanSkenario(dir: string, s: Skenario): void {
  tulisAtomik(jalurSkenario(dir, s.id), s);
}

export function hapusSkenario(dir: string, id: string): boolean {
  if (!idSkenarioSah(id) || !existsSync(jalurSkenario(dir, id))) return false;
  rmSync(jalurSkenario(dir, id), { force: true });
  return true;
}

// -------------------------------------------------------------------------------- hasil

export const jalurHasil = (dir: string, hid: string) => path.join(dirHasil(dir), `${hid}.json`);
export const dirKerjaHasil = (dir: string, hid: string) => path.join(dirKerja(dir), hid);

export function bacaHasil(dir: string, hid: string): BerkasHasil | null {
  if (!idHasilSah(hid)) return null;
  const h = baca<BerkasHasil>(jalurHasil(dir, hid));
  return h && h.hid === hid ? h : null;
}

export function daftarHasil(dir: string): BerkasHasil[] {
  return daftarId(dirHasil(dir), idHasilSah)
    .map((id) => bacaHasil(dir, id))
    .filter((h): h is BerkasHasil => h !== null)
    .sort((a, b) => b.dibuat.localeCompare(a.dibuat));
}

export function simpanHasil(dir: string, h: BerkasHasil): void {
  tulisAtomik(jalurHasil(dir, h.hid), h);
}

export function hapusHasil(dir: string, hid: string): boolean {
  if (!idHasilSah(hid) || !existsSync(jalurHasil(dir, hid))) return false;
  rmSync(jalurHasil(dir, hid), { force: true });
  return true;
}

/** Hapus hasil terlama (selain `berjalan`) sampai tersisa paling banyak `sisa`. */
export function pangkasHasil(dir: string, sisa: number): number {
  const semua = daftarHasil(dir);
  let n = 0;
  for (let i = semua.length - 1; i >= 0 && semua.length - n > sisa; i--) {
    const h = semua[i] as BerkasHasil;
    if (h.keadaan === 'berjalan') continue;
    if (hapusHasil(dir, h.hid)) n++;
  }
  return n;
}

/**
 * Sapu sisa proses sebelumnya (dipanggil sekali saat server mulai, `dev.ts`/`prod.ts`): `kerja/` dikosongkan, hasil
 * `berjalan` yatim ditandai `gagal` (SERVER_BERHENTI), berkas `.tmp` dibuang. Mengembalikan jumlah yang dibereskan.
 */
export function sapuSisaSimulasi(dir: string): number {
  let n = 0;
  try {
    for (const f of readdirSync(dirKerja(dir))) {
      rmSync(path.join(dirKerja(dir), f), { recursive: true, force: true });
      n++;
    }
  } catch {
    // folder belum ada
  }
  for (const d of [dirHasil(dir), dirSkenario(dir)]) {
    try {
      for (const f of readdirSync(d))
        if (f.endsWith('.tmp')) {
          rmSync(path.join(d, f), { force: true });
          n++;
        }
    } catch {
      // folder belum ada
    }
  }
  for (const h of daftarHasil(dir))
    if (h.keadaan === 'berjalan') {
      simpanHasil(dir, {
        ...h,
        keadaan: 'gagal',
        kode: 'SERVER_BERHENTI',
        pesan: 'Server berhenti saat simulasi berjalan.',
      });
      n++;
    }
  return n;
}

// -------------------------------------------------------------------------------- pemetaan hasil Python

const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function metrik(v: unknown): Metrik {
  const bare = num(v);
  if (bare !== null) return { rata: bare, bawah: null, atas: null };
  const o = rec(v);
  return { rata: num(o.rata) ?? 0, bawah: num(o.bawah), atas: num(o.atas) };
}

const MAKS_TITIK_DERET = 2000;
const TAHAP_DERET: readonly string[] = ['hijau', 'kuning', 'semua_merah'];

/** `deret` Python -> camelCase. Bentuk salah (fase di luar 0-3, tahap tak dikenal, kaki hilang) -> undefined. */
function petakanDeret(mentah: unknown): DeretHasil | undefined {
  const o = rec(mentah);
  const langkahS = num(o.langkah_s);
  const t0 = num(o.t0);
  if (langkahS === null || t0 === null || !Array.isArray(o.fase)) return undefined;
  const fase: DeretHasil['fase'] = [];
  let terpotong = o.fase.length > MAKS_TITIK_DERET;
  let tSebelum = Number.NEGATIVE_INFINITY;
  for (const e of o.fase.slice(0, MAKS_TITIK_DERET)) {
    if (!Array.isArray(e) || e.length < 3) return undefined;
    const t = num(e[0]);
    const f = num(e[1]);
    if (t === null || f === null || !Number.isInteger(f) || f < 0 || f > 3) return undefined;
    if (t <= tSebelum) return undefined;
    tSebelum = t;
    if (typeof e[2] !== 'string' || !TAHAP_DERET.includes(e[2])) return undefined;
    fase.push({ t, fase: f, tahap: e[2] as TahapDeret });
  }
  const a = rec(o.antrean_m);
  const antreanM = { U: [], T: [], S: [], B: [] } as DeretHasil['antreanM'];
  const panjang = new Set<number>();
  for (const k of ['U', 'T', 'S', 'B'] as const) {
    if (!Array.isArray(a[k])) return undefined;
    panjang.add((a[k] as unknown[]).length);
    if ((a[k] as unknown[]).length > MAKS_TITIK_DERET) terpotong = true;
    antreanM[k] = (a[k] as unknown[]).slice(0, MAKS_TITIK_DERET).map(num);
  }
  if (panjang.size !== 1) return undefined;
  return { langkahS, t0, ...(terpotong ? { terpotong: true } : {}), fase, antreanM };
}

/** Berkas hasil Python (snake_case) -> `algoritma` camelCase untuk klien. Mengembalikan null bila bentuknya salah. */
export function petakanHasilPython(mentah: unknown): Record<string, HasilAlgoritma> | null {
  const al = rec(rec(mentah).algoritma);
  const nama = Object.keys(al);
  if (nama.length === 0) return null;
  const keluar: Record<string, HasilAlgoritma> = {};
  for (const n of nama) {
    const a = rec(al[n]);
    const perKaki: Record<string, HasilKaki> = {};
    for (const [k, v] of Object.entries(rec(a.per_kaki))) {
      const o = rec(v);
      perKaki[k] = {
        tundaanRataS: metrik(o.tundaan_rata_s),
        tungguP95S: metrik(o.tunggu_p95_s),
        antreanRataM: metrik(o.antrean_rata_m),
        antreanTerpanjangM: metrik(o.antrean_terpanjang_m),
        lolosPerJam: metrik(o.lolos_per_jam),
        berhentiRata: metrik(o.berhenti_rata),
      };
    }
    const mutu = rec(a.mutu);
    const hijau: Record<string, number> = {};
    for (const [k, v] of Object.entries(rec(a.hijau_rata_per_kaki_s))) hijau[k] = num(v) ?? 0;
    const deret = a.deret === undefined ? undefined : petakanDeret(a.deret);
    keluar[n] = {
      ...(deret ? { deret } : {}),
      perKaki,
      mutu: {
        teleport: mutu.teleport ?? null,
        tabrakan: mutu.tabrakan ?? null,
        kekekalanSelisih: mutu.kekekalan_selisih ?? null,
      },
      hijauRataPerKakiS: hijau,
    };
  }
  return keluar;
}
