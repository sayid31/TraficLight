/**
 * Perakitan layanan CCTV (daftar + status + snapshot) sebagai singleton proses. Jalur dibaca dari env saat
 * layanan dibuat: CCTV_CSV (alamat; bawaan `../urlcctv.csv` dari folder dashboard), CCTV_PILIHAN (bawaan
 * `storage/cctv-pilihan.json`), CCTV_PRIVASI (bawaan `storage/privasi-cctv.json`), FFMPEG_PATH.
 * Log hanya memuat id kamera dan kategori, TIDAK pernah alamat.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kameraLiveAktif } from '../deteksi/kunci-kamera';
import { logger } from '../logger';
import { DaftarCctv } from './daftar';
import { GalatCctv } from './galat';
import { bacaPrivasi, PengambilSnapshot } from './snapshot';
import { PemantauStatus } from './status';

export { GalatCctv } from './galat';

// `import.meta.dir` hanya ada di Bun; module runner Vite (SSR dev) hanya punya `import.meta.url`.
const DIR_DASHBOARD = path.resolve(
  import.meta.dir ?? path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const env = (k: string) => process.env[k]?.trim() || '';

export interface LayananCctv {
  daftar: DaftarCctv;
  status: PemantauStatus;
  snapshot: PengambilSnapshot;
}

export interface OpsiLayananCctv {
  jalurCsv?: () => string;
  jalurPilihan?: () => string;
  jalurPrivasi?: () => string;
  status?: Partial<ConstructorParameters<typeof PemantauStatus>[0]>;
  snapshot?: Partial<ConstructorParameters<typeof PengambilSnapshot>[0]>;
}

const catat = (id: string, pesan: string) => logger.info({ cctvId: id }, `cctv: ${pesan}`);

export function buatLayananCctv(o: OpsiLayananCctv = {}): LayananCctv {
  const daftar = new DaftarCctv({
    jalurCsv:
      o.jalurCsv ?? (() => env('CCTV_CSV') || path.resolve(DIR_DASHBOARD, '../urlcctv.csv')),
    jalurPilihan:
      o.jalurPilihan ??
      (() => env('CCTV_PILIHAN') || path.resolve(DIR_DASHBOARD, 'storage/cctv-pilihan.json')),
  });
  const jalurPrivasi =
    o.jalurPrivasi ??
    (() => env('CCTV_PRIVASI') || path.resolve(DIR_DASHBOARD, 'storage/privasi-cctv.json'));
  const urlUntuk = (id: string) => daftar.urlUntuk(id);
  const snapshot = new PengambilSnapshot({
    urlUntuk,
    privasi: (id) => bacaPrivasi(jalurPrivasi(), id),
    log: catat,
    ...o.snapshot,
  });
  // Satu kamera aktif untuk seluruh server: selagi sesi live memakai kamera CCTV, snapshot ditolak (409).
  const ambilAsli = snapshot.ambil.bind(snapshot);
  snapshot.ambil = (...a: Parameters<typeof ambilAsli>) => {
    if (kameraLiveAktif() !== null)
      return Promise.reject(
        new GalatCctv(
          409,
          'KAMERA_SIBUK',
          'Sesi live sedang memakai kamera. Hentikan sesi live lebih dulu.',
        ),
      );
    return ambilAsli(...a);
  };
  return {
    daftar,
    status: new PemantauStatus({ urlUntuk, log: catat, ...o.status }),
    snapshot,
  };
}

type G = typeof globalThis & { __cctvLayanan?: LayananCctv | null };
const g = globalThis as G;

/** Singleton proses (status dan mutex snapshot harus satu per proses). */
export function layananCctv(): LayananCctv {
  g.__cctvLayanan ??= buatLayananCctv();
  return g.__cctvLayanan;
}

/** Untuk tes: ganti (atau kosongkan dengan null) singleton. */
export function gantiLayananCctv(l: LayananCctv | null): void {
  g.__cctvLayanan = l;
}
