/**
 * Tingkat macet EKSPERIMENTAL untuk kartu Lampu dan Drawer kaki (T4 plan tingkat macet). Logika murni (diuji `bun test`).
 * Sumber: pesan `frame` tile (`hitungan.kaki[].tingkatMacet`, T3) lewat WebSocket live saja, tanpa DB. Hasil server
 * dibekukan saat kamera putus, jadi klien menganggap `tidak-dinilai` (data basi) bila frame terakhir terlalu lama.
 */
import { LABEL_TINGKAT, type TingkatKode, URUT_TINGKAT } from '@server/lalin/tingkat-meter';
import { ALASAN_TIDAK_DINILAI } from '@server/simpang/tingkat';
import type { KeadaanTile } from '~/lib/live/pakai-simpang';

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
  tile: Pick<KeadaanTile, 'frame' | 'terakhirMs'> | undefined,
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
