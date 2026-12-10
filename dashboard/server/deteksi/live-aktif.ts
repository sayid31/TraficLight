/**
 * "Ada live berjalan?" untuk modul lain (pra-label, banding hitung, model, simulasi, Layar pantau) TANPA mengimpor
 * pengelola/koleksi (hindari impor melingkar dan memuat ONNX). Membaca singleton di `globalThis`:
 *  - `__pengelolaLive`: live satu kamera (halaman kamera).
 *  - `__koleksiLive`: live simpang (S4; beberapa kamera satu simpang).
 */
interface PengelolaG {
  aktif: { kameraId: string } | null;
}
interface KoleksiG {
  aktif: { simpangId: string; nama: string; kameraIds: string[] } | null;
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

/** Semua id kamera yang sedang live (satu kamera + kamera simpang), tanpa duplikat. */
export function kameraSesiAktif(): string[] {
  const ids = new Set<string>();
  const satu = liveSatuAktif();
  if (satu) ids.add(satu.kameraId);
  for (const id of liveSimpangAktif()?.kameraIds ?? []) ids.add(id);
  return [...ids];
}
