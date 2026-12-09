/** Singleton `LayananTambahan` yang terhubung ke daftar CCTV proses ini. Log hanya id dan kategori. */
import { logger } from '../logger';
import { layananCctv } from './layanan';
import { LayananTambahan } from './tambahan';

type G = typeof globalThis & { __cctvTambahan?: LayananTambahan | null };
const g = globalThis as G;

export function layananTambahan(): LayananTambahan {
  g.__cctvTambahan ??= new LayananTambahan({
    idTerpakai: () =>
      layananCctv()
        .daftar.muat()
        .kamera.map((k) => k.id),
    log: (id, pesan) => logger.info({ cctvId: id }, `cctv: ${pesan}`),
  });
  return g.__cctvTambahan;
}

/** Untuk tes: ganti (atau kosongkan dengan null) singleton. */
export function gantiLayananTambahan(l: LayananTambahan | null): void {
  g.__cctvTambahan = l;
}
