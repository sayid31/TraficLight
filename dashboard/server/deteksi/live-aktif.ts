/**
 * "Ada live berjalan?" untuk modul lain (pra-label, banding hitung, model, simulasi, Layar pantau) TANPA mengimpor
 * pengelola/koleksi (hindari impor melingkar dan memuat ONNX). Membaca singleton di `globalThis`:
 *  - `__pengelolaLive`: live satu kamera (halaman kamera).
 *  - `__koleksiLive`: live simpang (S4; beberapa kamera satu simpang).
 */
import type { HasilPasangTap, TapHulu } from './tap-hulu';

interface PengelolaG {
  aktif: { kameraId: string } | null;
}
interface KoleksiG {
  aktif: { simpangId: string; nama: string; kameraIds: string[] } | null;
  pengelolaKamera?(kameraId: string): {
    pasangTapHulu(kameraId: string, t: TapHulu): (() => void) | 'belum-siap' | null;
  } | null;
}
type G = typeof globalThis & {
  __pengelolaLive?: PengelolaG | null;
  __koleksiLive?: KoleksiG | null;
};
const g = globalThis as G;

/** Sesi live satu kamera (kamera atau rekaman uji), atau null. */
export function liveSatuAktif(): { kameraId: string } | null {
  return g.__pengelolaLive?.aktif ?? null;
}

/** Live simpang yang berjalan, atau null. */
export function liveSimpangAktif(): {
  simpangId: string;
  nama: string;
  kameraIds: string[];
} | null {
  return g.__koleksiLive?.aktif ?? null;
}

/** true bila live satu kamera ATAU live simpang berjalan (tugas berat lain menolak). */
export function adaLiveAktif(): boolean {
  return Boolean(liveSatuAktif() || liveSimpangAktif());
}

/**
 * Pasang tap pada aliran fMP4 hulu kamera `kameraId` milik live SIMPANG yang berjalan (rekam Latih menumpang).
 * Live satu kamera tidak ditumpangi (jalur lama: kunci satu kamera yang sama sudah boleh).
 */
export function pasangTapHuluLive(kameraId: string, tap: TapHulu): HasilPasangTap {
  const k = liveSimpangAktif();
  if (!k) return { ok: false, sebab: 'tidak-live' };
  if (!k.kameraIds.includes(kameraId)) return { ok: false, sebab: 'kamera-lain' };
  const hasil = g.__koleksiLive?.pengelolaKamera?.(kameraId)?.pasangTapHulu(kameraId, tap) ?? null;
  if (typeof hasil === 'function') return { ok: true, lepas: hasil };
  return { ok: false, sebab: hasil === 'belum-siap' ? 'belum-siap' : 'tanpa-video' };
}

/** Semua id kamera yang sedang live (satu kamera + kamera simpang), tanpa duplikat. */
export function kameraSesiAktif(): string[] {
  const ids = new Set<string>();
  const satu = liveSatuAktif();
  if (satu) ids.add(satu.kameraId);
  for (const id of liveSimpangAktif()?.kameraIds ?? []) ids.add(id);
  return [...ids];
}
