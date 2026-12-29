/** Tautan dan hitungan label untuk halaman Latih (murni, diuji). */
import type { InfoFrameKlip } from '~/lib/latih/api';

/** Tujuan editor label untuk satu klip. Tanpa kamera: loader `/app/penanda` mengalihkan ke kamera klip. */
export const urlEditorLabel = (klip: string, kameraId?: string | null, frame?: string) => {
  const q = new URLSearchParams({ tab: 'label', klip });
  if (frame) q.set('frame', frame);
  return `/app/penanda${kameraId ? `/${encodeURIComponent(kameraId)}` : ''}?${q.toString()}`;
};

/** Hitungan label per klip: sudah (berkotak), kosong (tanpa kendaraan), belum. */
export function hitungLabel(k: Pick<InfoFrameKlip, 'jumlah' | 'berlabel' | 'kosong'>) {
  const kosong = Math.min(k.kosong ?? 0, k.berlabel);
  const sudah = Math.max(0, k.berlabel - kosong);
  const belum = Math.max(0, k.jumlah - Math.min(k.berlabel, k.jumlah));
  return { sudah, kosong, belum };
}
