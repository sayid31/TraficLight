/**
 * Galeri frame (bagian A plan frame-ui): daftar frame satu klip, jalur berkas yang divalidasi, dan thumbnail.
 * Frame ada di `frame/<klip>_fNNNNNN.jpg`; salinan berlabel di `berlabel/magelang/images` (+ `labels`). Nomor frame
 * BUKAN waktu video (vfr + mpdecimate), jadi tidak ada "detik" di sini. Nama klip dan nama berkas selalu divalidasi
 * (`namaKlipSah`, `RE_BERKAS_FRAME`) sebelum dipakai membentuk jalur.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import { GalatCctv } from '../cctv/galat';
import { RE_BERKAS_FRAME } from './frame';
import { dirBerlabel, dirFrame, dirFrameSementara, NamaTidakSah } from './jalur';
import { namaKlipSah } from './nama';
import type { PemijahRekam } from './rekam';

export const LEBAR_MINI = 320;
export const dirMini = (dir: string) => path.join(dir, 'frame', '.mini');

export interface ItemFrame {
  nama: string;
  nomor: number;
  ukuranByte: number;
  berlabel: boolean;
  /** true bila berkas masih ada di `frame/` (bukan hanya salinan berlabel). */
  diFrame: boolean;
  /** Status label: tidak ada `labels/<stem>.txt` = belum; hanya spasi = kosong; selain itu sudah. */
  status: StatusLabel;
  /** Jumlah kotak (baris tak kosong) di label. */
  kotak: number;
}

export type StatusLabel = 'belum' | 'sudah' | 'kosong';

export interface KotakLabel {
  kelas: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
}

/** Nama berkas frame sah milik klip; melempar NamaTidakSah bila tidak. */
export function pastikanNamaFrame(klip: string, nama: string): void {
  if (!namaKlipSah(klip)) throw new NamaTidakSah();
  const m = RE_BERKAS_FRAME.exec(nama);
  if (!m || m[1] !== klip || nama.length > 100) throw new NamaTidakSah();
}

const dirGambarBerlabel = (dir: string) => path.join(dirBerlabel(dir), 'images');
const dirLabelBerlabel = (dir: string) => path.join(dirBerlabel(dir), 'labels');
export const jalurGambarBerlabel = (dir: string, nama: string) =>
  path.join(dirGambarBerlabel(dir), nama);
export const jalurLabelBerlabel = (dir: string, nama: string) =>
  path.join(dirLabelBerlabel(dir), `${nama.replace(/\.jpg$/, '')}.txt`);

/** Isi label (null bila berkas tidak ada). */
function bacaTeksLabel(dir: string, nama: string): string | null {
  try {
    return readFileSync(jalurLabelBerlabel(dir, nama), 'utf8');
  } catch {
    return null;
  }
}

/** Status dan jumlah kotak satu frame dari berkas label (hanya baca). `nama` boleh dengan atau tanpa `.jpg`. */
export function statusLabelFrame(
  dir: string,
  nama: string,
): { status: StatusLabel; kotak: number } {
  const teks = bacaTeksLabel(dir, nama);
  if (teks === null) return { status: 'belum', kotak: 0 };
  const kotak = teks.split('\n').filter((b) => b.trim() !== '').length;
  return { status: kotak === 0 ? 'kosong' : 'sudah', kotak };
}

/** Kotak YOLO satu frame (baris yang tak terbaca dilewati). */
export function bacaKotakLabel(dir: string, nama: string): KotakLabel[] {
  const teks = bacaTeksLabel(dir, nama);
  if (!teks) return [];
  const hasil: KotakLabel[] = [];
  for (const b of teks.split('\n')) {
    const t = b.trim().split(/\s+/);
    if (t.length !== 5) continue;
    const [kelas, cx, cy, w, h] = t.map(Number);
    if ([kelas, cx, cy, w, h].every(Number.isFinite)) hasil.push({ kelas, cx, cy, w, h });
  }
  return hasil;
}

export function jalurFrameAda(dir: string, klip: string, nama: string): string | null {
  pastikanNamaFrame(klip, nama);
  const a = path.join(dirFrame(dir), nama);
  if (existsSync(a)) return a;
  const b = path.join(dirGambarBerlabel(dir), nama);
  return existsSync(b) ? b : null;
}

function daftarNama(d: string, klip: string): string[] {
  try {
    return readdirSync(d).filter((f) => RE_BERKAS_FRAME.exec(f)?.[1] === klip);
  } catch {
    return [];
  }
}

/** Frame satu klip (gabungan `frame/` dan berlabel), urut nomor. */
export function daftarFrameKlip(dir: string, klip: string): ItemFrame[] {
  if (!namaKlipSah(klip)) throw new NamaTidakSah();
  const diFrame = new Set(daftarNama(dirFrame(dir), klip));
  const berlabel = new Set(daftarNama(dirGambarBerlabel(dir), klip));
  const hasil: ItemFrame[] = [];
  for (const nama of [...new Set([...diFrame, ...berlabel])].sort()) {
    let ukuran = 0;
    try {
      ukuran = statSync(
        path.join(diFrame.has(nama) ? dirFrame(dir) : dirGambarBerlabel(dir), nama),
      ).size;
    } catch {
      continue;
    }
    hasil.push({
      nama,
      nomor: Number(RE_BERKAS_FRAME.exec(nama)?.[2] ?? 0),
      ukuranByte: ukuran,
      berlabel: berlabel.has(nama),
      diFrame: diFrame.has(nama),
      ...statusLabelFrame(dir, nama),
    });
  }
  return hasil;
}

/** Hapus satu frame beserta pasangan berlabel dan thumbnail. Mengembalikan true bila ada yang terhapus. */
export function hapusSatuFrame(dir: string, klip: string, nama: string): boolean {
  pastikanNamaFrame(klip, nama);
  const stem = nama.slice(0, -4);
  const sasaran = [
    path.join(dirFrame(dir), nama),
    path.join(dirGambarBerlabel(dir), nama),
    path.join(dirLabelBerlabel(dir), `${stem}.txt`),
    path.join(dirMini(dir), nama),
  ];
  const ada = sasaran.slice(0, 3).some((p) => existsSync(p));
  for (const p of sasaran) rmSync(p, { force: true });
  return ada;
}

/** Buang semua thumbnail satu klip (dipakai hapus frame per klip). */
export function hapusMiniKlip(dir: string, klip: string): void {
  for (const f of daftarNama(dirMini(dir), klip))
    rmSync(path.join(dirMini(dir), f), { force: true });
}

export const MAKS_MINI_SERENTAK = 2;

type StatusMini = {
  jalan: Map<string, Promise<string>>;
  aktif: number;
  antre: Array<() => void>;
};
const gm = globalThis as typeof globalThis & { __miniLatih?: StatusMini };
const statusMini = (): StatusMini => {
  gm.__miniLatih ??= { jalan: new Map(), aktif: 0, antre: [] };
  return gm.__miniLatih;
};

async function denganSlot<T>(fn: () => Promise<T>): Promise<T> {
  const st = statusMini();
  if (st.aktif >= MAKS_MINI_SERENTAK) await new Promise<void>((ok) => st.antre.push(ok));
  else st.aktif++;
  try {
    return await fn();
  } finally {
    const berikut = st.antre.shift();
    if (berikut) berikut();
    else st.aktif--;
  }
}

/**
 * Jalur thumbnail (dibuat bila belum ada atau lebih tua dari sumber). Dikecilkan ffmpeg ke lebar 320; hasil
 * ditulis ke berkas sementara lalu rename (tidak pernah setengah jadi). Maksimal 2 ffmpeg serentak (antrean di
 * globalThis) dan permintaan bersamaan untuk frame yang sama digabung (satu proses).
 */
export function pastikanMini(
  dir: string,
  klip: string,
  nama: string,
  o: { ffmpeg: string; pemijah: PemijahRekam },
): Promise<string> {
  const sumber = jalurFrameAda(dir, klip, nama);
  if (!sumber)
    return Promise.reject(new GalatCctv(404, 'FRAME_TIDAK_ADA', 'Frame tidak ditemukan.'));
  const tujuan = path.join(dirMini(dir), nama);
  try {
    if (statSync(tujuan).mtimeMs >= statSync(sumber).mtimeMs) return Promise.resolve(tujuan);
  } catch {
    // belum ada
  }
  const st = statusMini();
  const ada = st.jalan.get(tujuan);
  if (ada) return ada;
  const p = denganSlot(() => buatMini(dir, klip, nama, tujuan, o)).finally(() => {
    st.jalan.delete(tujuan);
  });
  st.jalan.set(tujuan, p);
  return p;
}

async function buatMini(
  dir: string,
  klip: string,
  nama: string,
  tujuan: string,
  o: { ffmpeg: string; pemijah: PemijahRekam },
): Promise<string> {
  const sumber = jalurFrameAda(dir, klip, nama);
  if (!sumber) throw new GalatCctv(404, 'FRAME_TIDAK_ADA', 'Frame tidak ditemukan.');
  mkdirSync(dirMini(dir), { recursive: true });
  const sementara = path.join(
    dirFrameSementara(dir),
    `mini-${Math.random().toString(36).slice(2, 10)}.jpg`,
  );
  mkdirSync(dirFrameSementara(dir), { recursive: true });
  try {
    let kode = 1;
    try {
      const p = o.pemijah(o.ffmpeg, [
        '-hide_banner',
        '-nostats',
        '-loglevel',
        'error',
        '-i',
        sumber,
        '-vf',
        `scale=${LEBAR_MINI}:-2`,
        '-frames:v',
        '1',
        '-update',
        '1',
        '-q:v',
        '5',
        '-y',
        sementara,
      ]);
      for (const s of [p.stdout, p.stderr]) if (s) void new Response(s).text().catch(() => {});
      kode = await p.exited;
    } catch {
      throw new GalatCctv(
        503,
        'FFMPEG_TIDAK_ADA',
        'ffmpeg tidak bisa dijalankan di server (cek FFMPEG_PATH).',
      );
    }
    if (kode !== 0 || !existsSync(sementara))
      throw new GalatCctv(502, 'MINI_GAGAL', 'Thumbnail frame gagal dibuat.');
    // Frame bisa dihapus selagi ffmpeg bekerja: jangan taruh .mini yatim.
    if (!jalurFrameAda(dir, klip, nama))
      throw new GalatCctv(404, 'FRAME_TIDAK_ADA', 'Frame tidak ditemukan.');
    renameSync(sementara, tujuan);
    if (!jalurFrameAda(dir, klip, nama)) {
      rmSync(tujuan, { force: true });
      throw new GalatCctv(404, 'FRAME_TIDAK_ADA', 'Frame tidak ditemukan.');
    }
    return tujuan;
  } finally {
    rmSync(sementara, { force: true });
  }
}
