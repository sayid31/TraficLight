/**
 * Unduh dan ringkasan log keputusan lampu bayangan (SIMULASI) di kartu Lampu. Fungsi murni pembentuk URL dan teks;
 * endpoint: `GET /api/app/simpang/:id/bayangan/keputusan[/ringkasan]` (server/api/simpang.ts). Tanpa URL kamera.
 */

export type RentangLog = '1j' | '24j' | 'semua';

export const PILIHAN_RENTANG: { value: RentangLog; label: string }[] = [
  { value: '1j', label: '1 jam terakhir' },
  { value: '24j', label: '24 jam terakhir' },
  { value: 'semua', label: 'Semua (maks 5000 baris)' },
];

/** Batas baris unduhan (sama dengan batas baca server). */
export const BATAS_UNDUH = 5000;

/** Awal rentang (epoch ms) untuk parameter `dari`. "Semua" = 0 (server membatasi ke baris terbaru). */
export function dariRentang(rentang: RentangLog, sekarang: number): number {
  if (rentang === '1j') return sekarang - 3600_000;
  if (rentang === '24j') return sekarang - 24 * 3600_000;
  return 0;
}

function dasar(simpangId: string): string {
  return `/api/app/simpang/${encodeURIComponent(simpangId)}/bayangan/keputusan`;
}

/** Alamat unduhan CSV (sesi lewat cookie sama-asal). */
export function urlUnduhCsv(simpangId: string, rentang: RentangLog, sekarang: number): string {
  const q = new URLSearchParams({
    format: 'csv',
    dari: String(dariRentang(rentang, sekarang)),
    sampai: String(sekarang),
    batas: String(BATAS_UNDUH),
  });
  return `${dasar(simpangId)}?${q.toString()}`;
}

/** Alamat ringkasan (JSON). */
export function urlRingkasan(simpangId: string, rentang: RentangLog, sekarang: number): string {
  const q = new URLSearchParams({
    dari: String(dariRentang(rentang, sekarang)),
    sampai: String(sekarang),
  });
  return `${dasar(simpangId)}/ringkasan?${q.toString()}`;
}

/** Bentuk jawaban ringkasan yang dipakai UI (subset dari `RingkasanKeputusan` server). */
export interface RingkasanLog {
  jumlah: number;
  persenMode: { maxPressure: number | null; timer: number | null };
  distribusiFase: Record<string, { jumlah: number; persen: number }>;
  pemicu: Record<string, number>;
}

export const NAMA_PEMICU: Record<string, string> = {
  algoritma: 'Algoritma memilih',
  hijau_maks: 'Hijau mencapai maksimum',
  merah_maks: 'Merah (tunggu) mencapai batas',
  tekanan: 'Tekanan terbesar',
  'pengaman-tunggu': 'Pengaman tunggu',
  'hijau-maks': 'Hijau mencapai maksimum',
  'hijau-kosong': 'Hijau dipotong (tanpa antrean)',
};

export const teksPersen = (v: number | null): string =>
  v === null ? '-' : `${v.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`;

/** Pesan galat sederhana untuk unduh/ringkasan berdasarkan status HTTP. */
export function pesanGalatLog(status: number | null): string {
  if (status === 401) return 'Sesi habis. Silakan masuk lagi.';
  if (status === 404) return 'Simpang tidak ditemukan.';
  return 'Gagal memuat ringkasan. Coba lagi.';
}
