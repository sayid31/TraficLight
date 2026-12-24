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
}

export const JEDA_POLL_PANTAU_MS = 15_000;

/** Teks status jujur untuk UI (bukan "BASI"); null = tidak ada yang perlu ditampilkan. */
export function teksStatusPantau(
  r: RingkasanPantauOtomatis | null,
  simpangId: string,
): string | null {
  if (!r) return null;
  if (!r.aktif) return 'Pemantauan otomatis dimatikan';
  const s = r.simpang[simpangId];
  if (s === 'berjalan') return 'Dipantau otomatis';
  if (s === 'kapasitas-penuh') return 'Tidak berjalan: kapasitas penuh';
  if (s === 'tunda') return 'Dijeda sementara';
  return null;
}

/** true = simpang ini dijalankan otomatis (tombol "Mulai live simpang" tidak perlu). */
export const berjalanOtomatis = (r: RingkasanPantauOtomatis | null, simpangId: string): boolean =>
  Boolean(r?.aktif && r.simpang[simpangId] === 'berjalan');

/** Poll ringan (hanya saat tab terlihat). Gagal = tetap nilai terakhir. */
export function usePantauOtomatis(): RingkasanPantauOtomatis | null {
  const [r, setR] = useState<RingkasanPantauOtomatis | null>(null);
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
  }, []);
  return r;
}
