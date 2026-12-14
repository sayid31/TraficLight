/**
 * Pemetaan kelas -> jenis dan hitung selisih per jenis untuk perekaman masuk/keluar per jenis (A1, 14 Des 2026).
 * Logika murni (tanpa DB). Tidak mengubah cara mesin menghitung: hanya membaca `masukPerKelas`/`keluarPerKelas`
 * kumulatif yang sudah ada di `HitunganLive`.
 *
 * Keputusan:
 *  - Jenis = nama kelas model apa adanya selama ada di daftar bobot PCU (`PCU_PLACEHOLDER`: mobil, motor, bus, truk,
 *    sepeda, becak, bentor), sama dengan kunci `perKelas` yang dipakai komposisi. Kelas lain = bucket `lain`
 *    (bobot PCU 1, seperti perilaku komposisi untuk jenis tak dikenal). Tidak ada kelas yang dibuang, jadi jumlah
 *    per jenis selalu sama dengan total masuk/keluar.
 *  - Selisih per jenis mengikuti aturan selisih total: kumulatif total turun = reset (mesin/sesi dibuat ulang),
 *    selisih = nilai baru; selain itu selisih per jenis tidak pernah negatif.
 */
import { PCU_PLACEHOLDER } from '../lalin/mesin';

export const JENIS_LAIN = 'lain';

export const JENIS_DIKENAL: ReadonlySet<string> = new Set(Object.keys(PCU_PLACEHOLDER));

export function jenisDariKelas(kelas: string): string {
  return JENIS_DIKENAL.has(kelas) ? kelas : JENIS_LAIN;
}

/** Kelompokkan hitungan per kelas ke per jenis (nilai tak sah/negatif diabaikan, nol dibuang). */
export function petaKeJenis(
  perKelas: Readonly<Record<string, number>> | undefined,
): Record<string, number> {
  const h: Record<string, number> = {};
  if (!perKelas) return h;
  for (const [k, v] of Object.entries(perKelas)) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) continue;
    const j = jenisDariKelas(k);
    h[j] = (h[j] ?? 0) + v;
  }
  return h;
}

/** Selisih kumulatif per jenis. `reset` = kumulatif total turun (semua nilai baru dihitung dari nol). */
export function selisihPerJenis(
  kini: Readonly<Record<string, number>>,
  lalu: Readonly<Record<string, number>>,
  reset: boolean,
): Record<string, number> {
  const h: Record<string, number> = {};
  for (const [j, v] of Object.entries(kini)) {
    const d = reset ? v : Math.max(0, v - (lalu[j] ?? 0));
    if (d > 0) h[j] = d;
  }
  return h;
}

export function tambahJenis(ke: Record<string, number>, d: Readonly<Record<string, number>>): void {
  for (const [j, v] of Object.entries(d)) ke[j] = (ke[j] ?? 0) + v;
}

/** JSON dari kolom (objek, teks JSON, atau null) -> peta aman; null bila bukan objek (data lama). */
export function bacaJenis(mentah: unknown): Record<string, number> | null {
  let o = mentah;
  if (typeof o === 'string') {
    try {
      o = JSON.parse(o);
    } catch {
      return null;
    }
  }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const h: Record<string, number> = {};
  for (const [k, v] of Object.entries(o as Record<string, unknown>))
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) h[k] = v;
  return h;
}

/** Gabung (jumlahkan) banyak peta jenis; null bila semua null (tidak ada data jenis). */
export function gabungJenis(daftar: ReadonlyArray<unknown>): Record<string, number> | null {
  let ada = false;
  const h: Record<string, number> = {};
  for (const d of daftar) {
    const p = bacaJenis(d);
    if (!p) continue;
    ada = true;
    tambahJenis(h, p);
  }
  return ada ? h : null;
}
