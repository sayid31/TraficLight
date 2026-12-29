/**
 * Penjadwal pemantauan otomatis adaptif (plan `plan/2026-12-23-pantau-otomatis-adaptif.md`): LOGIKA MURNI, tanpa
 * ONNX/ffmpeg/basis data/jam. Memutuskan simpang mana yang dijalankan dari anggaran FPS nyata.
 *
 * Aturan (keputusan pemilik 24 Des 2026):
 *  - Simpang UTUH atau tidak sama sekali: butuh `kamera` (kaki berarah) x `lantaiFps` deteksi/dtk, dan `kamera` tidak
 *    melebihi `kameraMaks`. Tidak ada simpang yang jalan sebagian.
 *  - Prioritas tetap: simpang yang sedang dibuka/berjalan (`dibuka`) lebih dulu, sisanya menurut `urutan`
 *    (paling awal terdaftar). Hasil hanya bergantung pada masukan, jadi tidak ada menyala-mati bergantian.
 *  - Terukur di bawah lantai terus-menerus selama `BATAS_RENDAH_MS` (180 dtk; hitungan baru mulai setelah masa
 *    tenggang warm-up, lihat `pantau-otomatis.ts`): simpang berprioritas terendah yang berjalan dihentikan dan tidak
 *    dicoba lagi selama `JEDA_ULANG_MS` (5 menit). Sebelum itu hanya status "lambat" di UI.
 */
import { LANTAI_FPS_KAMERA } from './koleksi-live';

export const BATAS_RENDAH_MS = 180_000;
export const JEDA_ULANG_MS = 300_000;

export interface SimpangPantau {
  id: string;
  /** Jumlah kaki berarah (kamera) simpang ini. */
  kamera: number;
  /** Urutan tetap (kecil = lebih dulu; mis. urutan terdaftar). */
  urutan: number;
}

/** Ukuran nyata simpang yang berjalan: FPS per kamera terukur dan sejak kapan di bawah lantai (null = tidak rendah). */
export interface TerukurSimpang {
  fpsPerKamera: number | null;
  rendahSejakMs: number | null;
}

export type StatusPantau = 'berjalan' | 'kapasitas-penuh' | 'tunda' | 'tanpa-kamera';

export interface MasukanRencana {
  simpang: SimpangPantau[];
  /** Anggaran total deteksi/dtk (dari penyedia: DML ±20, CPU ±4). */
  anggaranFps: number;
  kameraMaks: number;
  /** Simpang yang sedang dibuka/berjalan (diutamakan) atau null. */
  dibuka: string | null;
  terukur: ReadonlyMap<string, TerukurSimpang>;
  /** simpangId -> waktu (ms) tunda berakhir. */
  tunda: ReadonlyMap<string, number>;
  sekarang: number;
  /** Batas simpang berjalan bersamaan (runtime sekarang: satu grup sesi). */
  maksSimpang?: number;
  lantaiFps?: number;
}

export interface HasilRencana {
  /** Simpang yang harus berjalan, urut prioritas. */
  jalan: string[];
  status: Map<string, StatusPantau>;
  /** Simpang yang HARUS dihentikan sekarang (terukur terlalu rendah); sudah masuk `tundaBaru`. */
  hentikan: string[];
  /** simpangId -> waktu tunda berakhir yang baru. */
  tundaBaru: Map<string, number>;
}

export function urutPrioritas(simpang: SimpangPantau[], dibuka: string | null): SimpangPantau[] {
  return [...simpang].sort((a, b) => {
    if (a.id === dibuka) return b.id === dibuka ? 0 : -1;
    if (b.id === dibuka) return 1;
    return a.urutan - b.urutan || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
}

export function rencanaPantau(m: MasukanRencana): HasilRencana {
  const lantai = m.lantaiFps ?? LANTAI_FPS_KAMERA;
  const maksSimpang = m.maksSimpang ?? Number.POSITIVE_INFINITY;
  const status = new Map<string, StatusPantau>();
  const tundaBaru = new Map<string, number>();
  for (const [id, sampai] of m.tunda) if (sampai > m.sekarang) tundaBaru.set(id, sampai);
  let jalan: string[] = [];
  let sisa = m.anggaranFps;
  for (const s of urutPrioritas(m.simpang, m.dibuka)) {
    if (s.kamera < 1) {
      status.set(s.id, 'tanpa-kamera');
      continue;
    }
    if (tundaBaru.has(s.id)) {
      status.set(s.id, 'tunda');
      continue;
    }
    const butuh = s.kamera * lantai;
    if (s.kamera > m.kameraMaks || butuh > sisa + 1e-9 || jalan.length >= maksSimpang) {
      status.set(s.id, 'kapasitas-penuh');
      continue;
    }
    sisa -= butuh;
    jalan.push(s.id);
    status.set(s.id, 'berjalan');
  }
  // Terukur rendah >= 180 dtk: hentikan simpang berprioritas TERENDAH yang berjalan, tunda 5 menit.
  const hentikan: string[] = [];
  const rendah = jalan.some((id) => {
    const t = m.terukur.get(id);
    return t?.rendahSejakMs != null && m.sekarang - t.rendahSejakMs >= BATAS_RENDAH_MS;
  });
  if (rendah && jalan.length > 0) {
    const korban = jalan[jalan.length - 1] as string;
    hentikan.push(korban);
    tundaBaru.set(korban, m.sekarang + JEDA_ULANG_MS);
    status.set(korban, 'tunda');
    jalan = jalan.slice(0, -1);
  }
  return { jalan, status, hentikan, tundaBaru };
}
