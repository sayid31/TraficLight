/**
 * Penanda global "ada yang sedang memakai kamera CCTV" (satu kamera aktif untuk seluruh server). Modul kecil
 * tanpa impor supaya `server/cctv/layanan.ts` (snapshot, ditolak 409 selagi kunci dipegang) dan
 * `pengelola.ts` (sesi, ditolak bila snapshot sedang diambil) tidak saling mengimpor.
 *
 * Kunci dicatat per pemilik ('live' untuk sesi live dan latar, 'rekam' untuk perekam klip latih), supaya satu
 * pemilik yang selesai tidak melepas kunci milik pemilik lain. Semua pemegang harus memakai kamera yang sama.
 */
type G = typeof globalThis & { __kunciKamera?: Map<string, string> };
const g = globalThis as G;

const pemegang = (): Map<string, string> => {
  g.__kunciKamera ??= new Map();
  return g.__kunciKamera;
};

/** Pemilik bawaan untuk sesi live dan pembuat latar (pembungkus `setKameraLiveAktif`). */
export const PEMILIK_LIVE = 'live';

/**
 * Pemilik mengambil kunci untuk kamera ini. Berhasil bila kosong, atau semua pemegang LAIN memakai kamera yang
 * sama. Pemilik yang sama boleh mengganti kameranya hanya bila tidak ada pemegang lain di kamera berbeda.
 */
export function ambilKunci(kameraId: string, pemilik: string): boolean {
  const m = pemegang();
  for (const [p, id] of m) if (p !== pemilik && id !== kameraId) return false;
  m.set(pemilik, kameraId);
  return true;
}

/** Seperti `ambilKunci` tetapi hanya memeriksa (tidak mengambil). */
export function bisaAmbilKunci(kameraId: string, pemilik: string): boolean {
  for (const [p, id] of pemegang()) if (p !== pemilik && id !== kameraId) return false;
  return true;
}

/** Melepas kunci milik pemilik ini saja. */
export function lepasKunci(pemilik: string): void {
  pemegang().delete(pemilik);
}

/** id kamera CCTV yang sedang dikunci (pemegang mana pun), atau null. Sesi rekaman (klip uji) tidak memakai CCTV. */
export function kameraLiveAktif(): string | null {
  for (const id of pemegang().values()) return id;
  return null;
}

/** Pembungkus lama untuk pemilik 'live': perilaku sama seperti sebelumnya (menimpa, null melepas). */
export function setKameraLiveAktif(id: string | null): void {
  if (id === null) lepasKunci(PEMILIK_LIVE);
  else pemegang().set(PEMILIK_LIVE, id);
}
