/**
 * Status pemantauan otomatis adaptif di klien (`GET /api/app/live-simpang/pantau-otomatis`): berjalan / kapasitas penuh /
 * dijeda / dimatikan lewat env. Hanya status per simpang (tanpa alamat kamera).
 */
import { useEffect, useState } from 'react';

export type StatusPantauKlien = 'berjalan' | 'kapasitas-penuh' | 'tunda' | 'tanpa-kamera';

export interface RingkasanPantauOtomatis {
  /** false = dimatikan lewat env. */
  aktif: boolean;
  simpang: Record<string, StatusPantauKlien>;
  /** Simpang berjalan yang FPS-nya di bawah lantai (hanya peringatan). */
  lambat?: string[];
  /** Simpang yang dijeda: alasan dan sisa detik. */
  jeda?: Record<string, { alasan: 'manual' | 'fps-rendah'; sisaDetik: number }>;
}

export const JEDA_POLL_PANTAU_MS = 15_000;

/** Sisa jeda untuk teks: "5 menit" / "40 detik". */
export function teksSisaJeda(detik: number): string {
  return detik >= 60 ? `${Math.ceil(detik / 60)} menit` : `${Math.max(1, Math.ceil(detik))} detik`;
}

/** Teks status jujur untuk UI (bukan "BASI"); null = tidak ada yang perlu ditampilkan. */
export function teksStatusPantau(
  r: RingkasanPantauOtomatis | null,
  simpangId: string,
): string | null {
  if (!r) return null;
  if (!r.aktif) return 'Pemantauan otomatis dimatikan';
  const s = r.simpang[simpangId];
  if (s === 'berjalan')
    return r.lambat?.includes(simpangId)
      ? 'Dipantau otomatis (lambat: FPS di bawah 3)'
      : 'Dipantau otomatis';
  if (s === 'kapasitas-penuh') return 'Tidak berjalan: kapasitas penuh';
  if (s === 'tunda') {
    const j = r.jeda?.[simpangId];
    if (!j) return 'Dijeda sementara';
    const alasan = j.alasan === 'manual' ? 'dihentikan manual' : 'FPS rendah';
    return `Dijeda (${alasan}), sisa ${teksSisaJeda(j.sisaDetik)}`;
  }
  return null;
}

/** true = simpang ini dijalankan otomatis (tombol "Mulai live simpang" tidak perlu). */
export const berjalanOtomatis = (r: RingkasanPantauOtomatis | null, simpangId: string): boolean =>
  Boolean(r?.aktif && r.simpang[simpangId] === 'berjalan');

/** Tombol "Mulai live simpang" hanya jalur manual: tampil HANYA bila pemantauan otomatis diketahui mati. */
export const tampilkanTombolMulai = (r: RingkasanPantauOtomatis | null): boolean =>
  r !== null && !r.aktif;

/** Tombol "Lanjutkan": pemantauan otomatis hidup dan simpang ini sedang dijeda. */
export const tampilkanTombolLanjutkan = (
  r: RingkasanPantauOtomatis | null,
  simpangId: string,
): boolean => Boolean(r?.aktif && r.simpang[simpangId] === 'tunda');

/** Poll ringan (hanya saat tab terlihat). Gagal = tetap nilai terakhir. */
export function usePantauOtomatis(pemicu = 0): RingkasanPantauOtomatis | null {
  const [r, setR] = useState<RingkasanPantauOtomatis | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `pemicu` sengaja memicu ambil ulang segera
  useEffect(() => {
    let batal = false;
    const ambil = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const res = await fetch('/api/app/live-simpang/pantau-otomatis');
        if (res.ok && !batal) setR((await res.json()) as RingkasanPantauOtomatis);
      } catch {
        /* status pantau gagal dimuat: tampilan tanpa status, dicoba lagi putaran berikutnya */
      }
    };
    void ambil();
    const t = setInterval(() => void ambil(), JEDA_POLL_PANTAU_MS);
    return () => {
      batal = true;
      clearInterval(t);
    };
  }, [pemicu]); // pemicu berubah = ambil ulang segera (mis. setelah Lanjutkan)
  return r;
}
