/**
 * Pemuat + cache analisis pola per simpang (Tahap 5). Hanya BACA `sampel_menit`; tanpa alamat CCTV, tanpa frame.
 * Cache memori 5 menit per (simpang, hari, kaki). Logika ada di `pola.ts`.
 */
import { and, asc, eq, gt, lte } from 'drizzle-orm';
import { db } from '../db';
import { sampelMenit } from '../db/schema';
import type { SimpangLengkap } from '../simpang/repo';
import { bacaAmbang } from '../simpang/ringkasan';
import { hitungPola, type KakiPola, type PolaSimpang } from './pola';

export const CACHE_POLA_MS = 5 * 60_000;
export const HARI_POLA_SAH: readonly number[] = [7, 14, 30];

export function muatMenitPola(kameraId: string, dari: number, sampai: number): KakiPola['menit'] {
  return db
    .select({
      waktu: sampelMenit.waktu,
      antreanKotakRata: sampelMenit.antreanKotakRata,
      antreanRata: sampelMenit.antreanRata,
      masuk: sampelMenit.masuk,
      masukJenis: sampelMenit.masukJenis,
    })
    .from(sampelMenit)
    .where(
      and(
        eq(sampelMenit.kameraId, kameraId),
        gt(sampelMenit.waktu, dari),
        lte(sampelMenit.waktu, sampai),
      ),
    )
    .orderBy(asc(sampelMenit.waktu))
    .all();
}

export interface DepPola {
  sekarang?: number;
  namaKamera?: (id: string) => string | null;
}

export function muatPola(
  s: SimpangLengkap,
  hari: number,
  kameraId: string | null,
  dep: DepPola = {},
): PolaSimpang {
  const sekarang = dep.sekarang ?? Date.now();
  const dari = sekarang - hari * 86_400_000;
  const kaki: KakiPola[] = s.kaki.map((k) => ({
    kameraId: k.kameraId,
    arah: k.arah,
    nama: dep.namaKamera?.(k.kameraId) ?? null,
    menit: muatMenitPola(k.kameraId, dari, sekarang),
  }));
  return hitungPola(kaki, {
    zonaWaktu: s.zonaWaktu,
    hari,
    sekarang,
    ambang: bacaAmbang(),
    kameraId,
  });
}

const cache = new Map<string, { sampai: number; nilai: PolaSimpang }>();
export function bersihkanCachePola(): void {
  cache.clear();
}
export function polaCache(
  s: SimpangLengkap,
  hari: number,
  kameraId: string | null,
  dep: DepPola = {},
): PolaSimpang {
  const t = dep.sekarang ?? Date.now();
  // Tanda tangan konfigurasi: ambang PANTAU_*, zona, dan daftar kaki; berubah = cache lama tidak dipakai.
  const tandaTangan = JSON.stringify([
    bacaAmbang(),
    s.zonaWaktu,
    s.kaki.map((k) => `${k.kameraId}:${k.arah ?? ''}`),
  ]);
  const kunci = `${s.id}|${hari}|${kameraId ?? ''}|${tandaTangan}`;
  const c = cache.get(kunci);
  if (c && c.sampai > t) return c.nilai;
  const nilai = muatPola(s, hari, kameraId, { ...dep, sekarang: t });
  if (cache.size > 200) cache.clear();
  cache.set(kunci, { sampai: t + CACHE_POLA_MS, nilai });
  return nilai;
}
