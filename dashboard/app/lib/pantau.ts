/** Logika murni Layar pantau (urutan bergilir, teks usia data) + pengambil ringkasan dari server. */
import type { RingkasanPantau } from '@server/api/pantau';
import type { KameraPantau } from '@server/sampel/ringkasan';

export type { KameraPantau, RingkasanPantau };

/** Hanya kamera yang punya data sampel yang ikut bergilir (urutan daftar dipertahankan). */
export function kameraBergilir(kamera: readonly KameraPantau[]): KameraPantau[] {
  return kamera.filter((k) => k.terakhir !== null);
}

/**
 * id kamera berikutnya dalam giliran. Bila id sekarang tidak ada di giliran, yang sedang tampil adalah kamera
 * pertama (lihat `kameraTampil`), jadi berikutnya kamera kedua.
 */
export function idBerikutnya(
  giliran: readonly KameraPantau[],
  idSekarang: string | null,
): string | null {
  if (!giliran.length) return null;
  const i = Math.max(
    0,
    giliran.findIndex((k) => k.id === idSekarang),
  );
  return (giliran[(i + 1) % giliran.length] as KameraPantau).id;
}

/** Kamera yang ditampilkan: id terpilih bila masih ada, kalau tidak yang pertama. */
export function kameraTampil(
  giliran: readonly KameraPantau[],
  idTerpilih: string | null,
): KameraPantau | null {
  return giliran.find((k) => k.id === idTerpilih) ?? giliran[0] ?? null;
}

/** "diperbarui 12 detik lalu" / "3 menit lalu" / "2 jam lalu" / "5 hari lalu". */
export function teksUsia(detik: number | null): string {
  if (detik === null) return 'Belum ada data';
  if (detik < 60) return `diperbarui ${detik} detik lalu`;
  if (detik < 3600) return `diperbarui ${Math.floor(detik / 60)} menit lalu`;
  if (detik < 86_400) return `diperbarui ${Math.floor(detik / 3600)} jam lalu`;
  return `diperbarui ${Math.floor(detik / 86_400)} hari lalu`;
}

export async function ambilRingkasanPantau(): Promise<RingkasanPantau> {
  const r = await fetch('/api/app/pantau', { credentials: 'same-origin' });
  if (!r.ok)
    throw new Error(
      r.status === 401 ? 'Sesi berakhir. Silakan masuk lagi.' : 'Ringkasan gagal dimuat.',
    );
  return (await r.json()) as RingkasanPantau;
}
