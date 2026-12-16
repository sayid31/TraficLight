/**
 * Klien dan pembantu murni tampilan pola per jam (Tahap 5): panggilan `GET /api/app/simpang/:id/pola`, teks jam,
 * skala batang, warna frekuensi macet. Tipe dari server dipakai sebagai tipe saja (tanpa kode server di browser).
 */
import type { JamKomposisi, JamMacet, JamProfil, PolaSimpang } from '@server/analisis/pola';
import { type Arah, GalatApp, NAMA_ARAH } from './api';

export type { JamKomposisi, JamMacet, JamProfil, PolaSimpang };

export const PILIHAN_HARI = [7, 14, 30] as const;
export type HariPola = (typeof PILIHAN_HARI)[number];

export async function ambilPola(
  simpangId: string,
  hari: HariPola,
  kaki: string | null,
  sinyal?: AbortSignal,
): Promise<PolaSimpang> {
  const q = new URLSearchParams({ hari: String(hari) });
  if (kaki) q.set('kaki', kaki);
  const res = await fetch(`/api/app/simpang/${encodeURIComponent(simpangId)}/pola?${q}`, {
    credentials: 'same-origin',
    cache: 'no-store',
    signal: sinyal,
  });
  if (!res.ok) {
    let kode = 'GALAT';
    try {
      const b = (await res.json()) as { code?: string };
      if (typeof b.code === 'string') kode = b.code;
    } catch {}
    throw new GalatApp(res.status, kode, 'Permintaan gagal.');
  }
  return (await res.json()) as PolaSimpang;
}

export const dua = (n: number) => String(n).padStart(2, '0');
/** "08 sampai 09" untuk jam 8. */
export const rentangJam = (jam: number) => `${dua(jam)} sampai ${dua((jam + 1) % 24)}`;

const fmt = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
export const angka = (n: number | null | undefined) =>
  n === null || n === undefined ? '-' : fmt.format(n);
export const persenTeks = (f: number | null | undefined) =>
  f === null || f === undefined ? '-' : `${fmt.format(Math.round(f * 1000) / 10)}%`;

/** Label kaki di pilihan: arah (Utara...) atau nama kamera. */
export function labelKaki(k: {
  arah: string | null;
  nama: string | null;
  kameraId: string;
}): string {
  if (k.arah && k.arah in NAMA_ARAH) return NAMA_ARAH[k.arah as Arah];
  return k.nama ?? k.kameraId;
}

/** Tinggi batang 0..1 dari nilai terhadap maksimum (maks <= 0 = 0). */
export function skala(nilai: number | null, maks: number): number {
  if (nilai === null || !(maks > 0)) return 0;
  return Math.min(1, Math.max(0, nilai / maks));
}

/** Keburaman sel strip macet: 0.15 (jarang) sampai 1 (selalu). */
export function opasitasFrekuensi(f: number): number {
  return Math.round((0.15 + 0.85 * Math.min(1, Math.max(0, f))) * 100) / 100;
}

export const WARNA_JENIS: Record<string, string> = {
  motor: 'var(--mantine-color-blue-6)',
  mobil: 'var(--mantine-color-teal-6)',
  bus: 'var(--mantine-color-orange-6)',
  truk: 'var(--mantine-color-grape-6)',
  lain: 'var(--mantine-color-gray-6)',
};
export const NAMA_JENIS: Record<string, string> = {
  motor: 'Motor',
  mobil: 'Mobil',
  bus: 'Bus',
  truk: 'Truk',
  lain: 'Lain',
};

/** Teks galat pola yang ramah. */
export function teksGalatPola(e: unknown): string {
  if (e instanceof GalatApp && e.status === 404) return 'Simpang tidak ditemukan.';
  if (e instanceof GalatApp && e.status === 401) return 'Sesi berakhir, masuk lagi.';
  if (e instanceof GalatApp && e.status === 429)
    return 'Terlalu sering. Tunggu sebentar lalu coba lagi.';
  return 'Gagal memuat pola. Coba lagi.';
}

export const URUTAN_JENIS = ['motor', 'mobil', 'bus', 'truk', 'lain'] as const;
