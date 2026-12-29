/**
 * Tingkat macet EKSPERIMENTAL untuk kartu Lampu dan Drawer kaki (T4 plan tingkat macet). Logika murni (diuji `bun test`).
 * Sumber: pesan `frame` tile (`hitungan.kaki[].tingkatMacet`, T3) lewat WebSocket live saja, tanpa DB. Hasil server
 * dibekukan saat kamera putus, jadi klien menganggap `tidak-dinilai` (data basi) bila frame terakhir terlalu lama.
 */

import type { HitunganLive } from '@server/deteksi/kontrak-live';
import { LABEL_TINGKAT, type TingkatKode, URUT_TINGKAT } from '@server/lalin/tingkat-meter';
import { ALASAN_TIDAK_DINILAI } from '@server/simpang/tingkat';

/**
 * Sumber tingkat satu kamera: frame JPEG tile (`KeadaanTile`) ATAU hitungan pesan `deteksi` tile video MSE. Tile MSE
 * tidak membawa gambar, jadi `frame` KeadaanTile-nya selalu kosong; induk mengisi sumber ini dari `onHitungan`.
 */
export interface SumberTingkat {
  /** `lebar`/`tinggi` hanya ada pada frame JPEG (dipakai Drawer untuk resolusi); sumber MSE tidak punya. */
  frame: { hitungan: Pick<HitunganLive, 'kaki'>; lebar?: number; tinggi?: number } | null;
  terakhirMs: number | null;
  /** Status klien tile JPEG (diabaikan di sini; ada agar `KeadaanTile` langsung cocok). */
  status?: unknown;
}

/**
 * Gabungan sumber tingkat per kamera: tile JPEG apa adanya, ditimpa hitungan MSE HANYA untuk kamera yang masih memakai
 * video langsung (`pakaiMse`). Kamera yang jatuh ke JPEG tetap memakai frame JPEG-nya (juga untuk lebar/tinggi),
 * jadi sisa hitungan MSE lama tidak menimpanya.
 */
export function gabungTileTingkat(
  tile: Readonly<Record<string, SumberTingkat | undefined>>,
  tingkatMse: Readonly<Record<string, SumberTingkat>>,
  pakaiMse: ReadonlySet<string>,
): Record<string, SumberTingkat | undefined> {
  const hasil: Record<string, SumberTingkat | undefined> = { ...tile };
  for (const [kameraId, t] of Object.entries(tingkatMse))
    if (pakaiMse.has(kameraId)) hasil[kameraId] = t;
  return hasil;
}

/** Frame tile terakhir lebih lama dari ini = data basi. Tile menerima ±2 FPS, jadi 10 dtk cukup longgar. */
export const BASI_TILE_MS = 10_000;

/** Warna Mantine per tingkat: lancar hijau, padat kuning, macet oranye, macet parah merah; tidak dinilai abu. */
export const WARNA_LENCANA: Readonly<Record<TingkatKode | 'tidak-dinilai', string>> = {
  lancar: 'green',
  padat: 'yellow',
  macet: 'orange',
  'macet-parah': 'red',
  'tidak-dinilai': 'gray',
};

export interface TingkatTampil {
  kode: TingkatKode | 'tidak-dinilai';
  /** Teks lencana (selalu ada, jadi warna tidak berdiri sendiri). */
  label: string;
  warna: string;
  /** Alasan bahasa Indonesia bila tidak dinilai, selain itu null. */
  alasan: string | null;
}

const tidakDinilai = (kode: keyof typeof ALASAN_TIDAK_DINILAI): TingkatTampil => ({
  kode: 'tidak-dinilai',
  label: 'Tidak dinilai',
  warna: WARNA_LENCANA['tidak-dinilai'],
  alasan: ALASAN_TIDAK_DINILAI[kode],
});

/**
 * Tingkat satu kamera dari tile-nya. Satu kamera bisa punya beberapa kaki (zona): dipakai yang terberat di antara yang
 * dinilai; bila semuanya tidak dinilai, alasan kaki pertama.
 */
export function tingkatKameraDariTile(
  tile: SumberTingkat | undefined,
  sekarangMs: number,
): TingkatTampil {
  if (!tile?.frame || tile.terakhirMs === null || sekarangMs - tile.terakhirMs > BASI_TILE_MS)
    return tidakDinilai('data-basi');
  const hasil = (tile.frame.hitungan.kaki ?? []).flatMap((k) =>
    k.tingkatMacet ? [k.tingkatMacet] : [],
  );
  if (hasil.length === 0) return tidakDinilai('data-kurang');
  let terberat: TingkatKode | null = null;
  for (const h of hasil) {
    if (h.status !== 'dinilai' || !h.tingkat) continue;
    if (terberat === null || URUT_TINGKAT.indexOf(h.tingkat) > URUT_TINGKAT.indexOf(terberat))
      terberat = h.tingkat;
  }
  if (terberat)
    return {
      kode: terberat,
      label: LABEL_TINGKAT[terberat],
      warna: WARNA_LENCANA[terberat],
      alasan: null,
    };
  return tidakDinilai(hasil[0]?.alasan ?? 'data-kurang');
}
