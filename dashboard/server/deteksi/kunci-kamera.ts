/**
 * Penanda global "ada yang sedang memakai kamera CCTV". Modul kecil tanpa impor supaya `server/cctv/layanan.ts`
 * (snapshot, ditolak 409 selagi kunci dipegang) dan `pengelola.ts` (sesi, ditolak bila snapshot sedang diambil)
 * tidak saling mengimpor.
 *
 * Kunci dicatat per pemilik ('live' untuk sesi live satu kamera dan latar, 'rekam' untuk perekam klip latih,
 * `simpang:<kameraId>` untuk kamera live simpang), supaya satu pemilik yang selesai tidak melepas kunci milik
 * pemilik lain. Aturan (S4 plan simpang):
 *  - Pemegang TANPA grup (mode satu kamera): semua pemegang lain harus tanpa grup dan memakai kamera yang sama.
 *  - Pemegang DENGAN grup (mode simpang, `simpang:<simpangId>`): semua pemegang lain harus satu grup (kamera boleh
 *    berbeda). Dengan begitu satu simpang aktif = beberapa kamera, dan mode satu kamera tidak bisa menyela simpang
 *    (atau sebaliknya), walau kameranya sama.
 *  - Peminta RINGAN (sesi "video saja" satu kamera, tanpa detektor): terhadap pemegang bergrup, cocok bila kameranya
 *    LAIN. Kamera yang sama dengan kamera simpang tidak cocok (ditonton lewat sesi simpang). Terhadap pemegang tanpa
 *    grup berlaku aturan mode satu kamera. Sebaliknya pemegang ringan tidak menghalangi peminta bergrup (simpang)
 *    pada kamera LAIN; pada kamera yang sama tetap ditolak (sesi video-saja dialihkan dulu oleh koleksi).
 */

/** Sakelar `DETEKSI_LIVE_SATU_BERSAMA` (bawaan hidup; `0` = perilaku lama: satu kamera ditolak selagi simpang aktif). */
export function liveSatuBersamaAktif(): boolean {
  return (process.env.DETEKSI_LIVE_SATU_BERSAMA ?? '').trim() !== '0';
}

interface Pegangan {
  kameraId: string;
  grup: string | null;
  /** Pemegang adalah sesi video-saja (info saja; aturan cocok hanya menilai peminta). */
  ringan?: boolean;
}

type G = typeof globalThis & { __kunciKamera?: Map<string, Pegangan> };
const g = globalThis as G;

const pemegang = (): Map<string, Pegangan> => {
  // Bentuk lama (Map<string,string>) dari modul versi sebelumnya di proses yang sama (dev --hot): ubah sekali.
  const m = g.__kunciKamera as Map<string, Pegangan | string> | undefined;
  if (m) {
    for (const [p, v] of m) if (typeof v === 'string') m.set(p, { kameraId: v, grup: null });
  }
  g.__kunciKamera ??= new Map();
  return g.__kunciKamera;
};

/** Pemilik bawaan untuk sesi live dan pembuat latar (pembungkus `setKameraLiveAktif`). */
export const PEMILIK_LIVE = 'live';

function cocok(lain: Pegangan, kameraId: string, grup: string | null, ringan = false): boolean {
  if (ringan && lain.grup !== null) return lain.kameraId !== kameraId;
  // Pemegang ringan (video saja) tidak menghalangi simpang pada kamera LAIN.
  if (grup && lain.ringan) return lain.kameraId !== kameraId;
  if (grup) return lain.grup === grup;
  return lain.grup === null && lain.kameraId === kameraId;
}

/**
 * Pemilik mengambil kunci untuk kamera ini. Berhasil bila kosong, atau semua pemegang LAIN cocok (lihat aturan di
 * atas). Pemilik yang sama boleh mengganti kameranya hanya bila tidak ada pemegang lain yang tidak cocok.
 */
export function ambilKunci(
  kameraId: string,
  pemilik: string,
  grup: string | null = null,
  ringan = false,
): boolean {
  const m = pemegang();
  for (const [p, v] of m) if (p !== pemilik && !cocok(v, kameraId, grup, ringan)) return false;
  m.set(pemilik, { kameraId, grup, ...(ringan ? { ringan: true } : {}) });
  return true;
}

/** Seperti `ambilKunci` tetapi hanya memeriksa (tidak mengambil). */
export function bisaAmbilKunci(
  kameraId: string,
  pemilik: string,
  grup: string | null = null,
  ringan = false,
): boolean {
  for (const [p, v] of pemegang())
    if (p !== pemilik && !cocok(v, kameraId, grup, ringan)) return false;
  return true;
}

/** Melepas kunci milik pemilik ini saja. */
export function lepasKunci(pemilik: string): void {
  pemegang().delete(pemilik);
}

/** Lepas semua kunci satu grup (pembersihan paksa live simpang yang macet). */
export function lepasKunciGrup(grup: string): void {
  const m = pemegang();
  for (const [p, v] of m) if (v.grup === grup) m.delete(p);
}

/** Kamera yang dipegang pemilik ini, atau null. */
export function kameraDipegang(pemilik: string): string | null {
  return pemegang().get(pemilik)?.kameraId ?? null;
}

/** id kamera CCTV yang sedang dikunci (pemegang mana pun), atau null. Sesi rekaman (klip uji) tidak memakai CCTV. */
export function kameraLiveAktif(): string | null {
  for (const v of pemegang().values()) return v.kameraId;
  return null;
}

/** Semua id kamera yang sedang dikunci (tanpa duplikat). */
export function kameraTerkunci(): string[] {
  return [...new Set([...pemegang().values()].map((v) => v.kameraId))];
}

/** Ada pemegang bergrup (live simpang) — kamera mana pun. */
export function adaKunciGrup(): boolean {
  for (const v of pemegang().values()) if (v.grup !== null) return true;
  return false;
}

/** true bila kamera ini dipegang pemegang bergrup (live simpang). */
export function dipegangGrup(kameraId: string): boolean {
  for (const v of pemegang().values()) if (v.grup !== null && v.kameraId === kameraId) return true;
  return false;
}

/**
 * Pembungkus lama untuk pemilik 'live': menimpa, null melepas (perilaku lama), KECUALI selagi ada pemegang bergrup
 * (live simpang): tidak menimpa dan mengembalikan false.
 */
export function setKameraLiveAktif(id: string | null): boolean {
  if (id === null) {
    lepasKunci(PEMILIK_LIVE);
    return true;
  }
  if (adaKunciGrup()) return false;
  pemegang().set(PEMILIK_LIVE, { kameraId: id, grup: null });
  return true;
}
