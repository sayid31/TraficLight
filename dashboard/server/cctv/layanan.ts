/**
 * Perakitan layanan CCTV (daftar + status + snapshot) sebagai singleton proses. Jalur dibaca dari env saat
 * layanan dibuat: CCTV_CSV (alamat; bawaan `../urlcctv.csv` dari folder dashboard), CCTV_PILIHAN (bawaan
 * `storage/cctv-pilihan.json`), CCTV_PRIVASI (bawaan `storage/privasi-cctv.json`), FFMPEG_PATH.
 * Log hanya memuat id kamera dan kategori, TIDAK pernah alamat.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { periksaDaftarPutar } from '../../tools/pilih-cctv';
import { kameraLiveAktif } from '../deteksi/kunci-kamera';
import { catatModul } from '../log/catat';
import { logger } from '../logger';
import { DaftarCctv, type SumberTambahan } from './daftar';
import { GalatCctv } from './galat';
import { daftarkanRahasia } from './penyamaran';
import { bacaPrivasi, PengambilSnapshot } from './snapshot';
import { PemantauStatus, TIMEOUT_PERIKSA_MS } from './status';
import { sumberTambahanDb } from './tambahan';
import { GalatUrl, periksaDaftarPutarAman, periksaHost } from './validasi-url';

export { GalatCctv } from './galat';

// `import.meta.dir` hanya ada di Bun; module runner Vite (SSR dev) hanya punya `import.meta.url`.
const DIR_DASHBOARD = path.resolve(
  import.meta.dir ?? path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const env = (k: string) => process.env[k]?.trim() || '';

export interface LayananCctv {
  /**
   * Validasi ulang alamat tersimpan kamera asal 'ui' (sintaks + DNS + cek ulang IP). Kamera berkas: tidak melakukan
   * apa pun. Melempar GalatCctv (kode `HOST_DILARANG`) tanpa membawa alamat. Dipanggil sebelum alamat diberikan ke ffmpeg.
   */
  pastikanAlamatAman(id: string): Promise<void>;
  daftar: DaftarCctv;
  status: PemantauStatus;
  snapshot: PengambilSnapshot;
}

export interface OpsiLayananCctv {
  jalurCsv?: () => string;
  jalurPilihan?: () => string;
  jalurPrivasi?: () => string;
  /** Sumber CCTV tambahan (bawaan: tabel cctv_tambahan). */
  tambahan?: SumberTambahan;
  status?: Partial<ConstructorParameters<typeof PemantauStatus>[0]>;
  snapshot?: Partial<ConstructorParameters<typeof PengambilSnapshot>[0]>;
}

const catatCctv = catatModul(logger, 'cctv');
const catat = (id: string, pesan: string, meta?: Record<string, unknown>) =>
  catatCctv(`cctv: ${pesan}`, { cctvId: id, ...meta });

export function buatLayananCctv(o: OpsiLayananCctv = {}): LayananCctv {
  const daftar = new DaftarCctv({
    jalurCsv:
      o.jalurCsv ?? (() => env('CCTV_CSV') || path.resolve(DIR_DASHBOARD, '../urlcctv.csv')),
    jalurPilihan:
      o.jalurPilihan ??
      (() => env('CCTV_PILIHAN') || path.resolve(DIR_DASHBOARD, 'storage/cctv-pilihan.json')),
    tambahan: o.tambahan ?? sumberTambahanDb,
  });
  const jalurPrivasi =
    o.jalurPrivasi ??
    (() => env('CCTV_PRIVASI') || path.resolve(DIR_DASHBOARD, 'storage/privasi-cctv.json'));
  const urlUntuk = (id: string) => {
    const url = daftar.urlUntuk(id);
    // Setiap alamat yang dibaca didaftarkan agar potongannya (host, jalur, kunci) tersamar di semua log.
    if (url) daftarkanRahasia(url);
    return url;
  };
  const pastikanAlamatAman = async (id: string): Promise<void> => {
    if (daftar.cari(id)?.asal !== 'ui') return;
    const url = daftar.urlUntuk(id);
    if (!url) return;
    try {
      await periksaHost(url);
    } catch (e) {
      if (e instanceof GalatUrl && e.kode === 'TIDAK_HIDUP') return; // DNS gagal: biarkan ffmpeg gagal sendiri
      throw new GalatCctv(403, 'HOST_DILARANG', 'Alamat kamera ini tidak diizinkan.');
    }
  };
  const snapshot = new PengambilSnapshot({
    urlUntuk,
    validasiUrl: (id) => pastikanAlamatAman(id),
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
    pastikanAlamatAman,
    status: new PemantauStatus({
      urlUntuk,
      log: catat,
      // Kamera asal 'ui': probe berpagar SSRF (redirect manual, host divalidasi ulang). Kamera berkas: perilaku lama.
      periksa: (url, id) =>
        daftar.cari(id)?.asal === 'ui'
          ? periksaDaftarPutarAman(url, { kameraId: id })
          : periksaDaftarPutar(url, { timeoutMs: TIMEOUT_PERIKSA_MS, kameraId: id }),
      ...o.status,
    }),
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
