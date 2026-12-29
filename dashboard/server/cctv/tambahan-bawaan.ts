/**
 * Singleton `LayananTambahan` yang terhubung ke daftar CCTV proses ini. Log hanya id dan kategori.
 * Efek ubah/hapus kamera: cache daftar dibuang (`invalidasi`, yang juga membuat status lupa kamera itu), gambar
 * snapshot kamera dibuang, dan sesi live kamera itu dihentikan atau dimulai ulang (alamat/Referer baru terpakai).
 */
import { hentikanKamera } from '../deteksi/pengelola-bawaan';
import { logger } from '../logger';
import { layananCctv } from './layanan';
import { type JenisUbah, LayananTambahan } from './tambahan';

type G = typeof globalThis & { __cctvTambahan?: LayananTambahan | null };
const g = globalThis as G;

/** Terapkan efek perubahan kamera ke daftar, snapshot, dan sesi live. Galat sesi dicatat tanpa isi (hanya nama). */
export function terapkanEfekKamera(id: string, jenis: JenisUbah): void {
  const l = layananCctv();
  if (jenis === 'metadata') {
    l.daftar.invalidasi(); // nama/lokasi/kamera baru: daftar disegarkan, sesi dan status tidak diganggu
    return;
  }
  l.daftar.invalidasi(id);
  l.snapshot.buang(id);
  // Masih aktif di daftar (alamat/Referer berubah) = sesi dimulai ulang; nonaktif atau dihapus = sesi berhenti.
  const ulang = jenis === 'sumber' && l.daftar.cari(id) !== null;
  hentikanKamera(id, ulang).catch((e) =>
    logger.warn(
      { cctvId: id, galat: e instanceof Error ? e.name : 'galat' },
      'cctv: sesi live kamera gagal diperbarui setelah perubahan',
    ),
  );
}

export function layananTambahan(): LayananTambahan {
  g.__cctvTambahan ??= new LayananTambahan({
    idTerpakai: () =>
      layananCctv()
        .daftar.muat()
        .kamera.map((k) => k.id),
    log: (id, pesan) => logger.info({ cctvId: id }, `cctv: ${pesan}`),
    saatUbah: terapkanEfekKamera,
  });
  return g.__cctvTambahan;
}

/** Untuk tes: ganti (atau kosongkan dengan null) singleton. */
export function gantiLayananTambahan(l: LayananTambahan | null): void {
  g.__cctvTambahan = l;
}
