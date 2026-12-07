/**
 * Pencocokan kejadian GT (hitungan manual) dengan kejadian mesin (plan 2026-12-01 bagian D). Murni, tanpa berkas.
 * Serakah per (jenis, tipe): pasangan terdekat dalam toleransi dipasangkan lebih dulu (selisih waktu terkecil).
 * Sisa GT dan sisa mesin bertipe sama dalam toleransi dipasangkan sebagai `salah_jenis`; yang tak berpasangan
 * menjadi `hilang` (GT tanpa mesin) atau `lebih` (mesin tanpa GT). Indikatif: jeda klik manual 0,3-1 dtk membuat
 * selisih waktu bias, dan hasil TIDAK mengklaim penyebab.
 */
import type { Jenis, KejadianBanding, TipeKejadian } from './tipe';

export const TOLERANSI_DETIK = 2;

export interface KejadianCocok {
  t: number;
  jenis: Jenis;
  tipe: TipeKejadian;
}

export interface HasilCocok {
  kejadian: KejadianBanding[];
  /** Median (mesin - GT) detik pasangan `cocok`; null bila tak ada. */
  medianSelisih: number | null;
  jumlah: { cocok: number; hilang: number; lebih: number; salah_jenis: number };
}

const r2 = (v: number) => Math.round(v * 100) / 100;

function median(a: readonly number[]): number | null {
  if (!a.length) return null;
  const u = [...a].sort((x, y) => x - y);
  const m = u.length >> 1;
  return u.length % 2 ? (u[m] as number) : ((u[m - 1] as number) + (u[m] as number)) / 2;
}

/** Pasangkan indeks dua daftar (terurut waktu) secara serakah menurut selisih terkecil dalam toleransi. */
function pasangkan(
  g: readonly { t: number }[],
  m: readonly { t: number }[],
  tol: number,
): Array<[number, number]> {
  const kandidat: Array<[number, number, number]> = [];
  let awal = 0;
  for (let i = 0; i < g.length; i++) {
    const t = (g[i] as { t: number }).t;
    while (awal < m.length && (m[awal] as { t: number }).t < t - tol - 1e-9) awal++;
    for (let j = awal; j < m.length && (m[j] as { t: number }).t <= t + tol + 1e-9; j++)
      kandidat.push([Math.abs((m[j] as { t: number }).t - t), i, j]);
  }
  kandidat.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const pakaiG = new Set<number>();
  const pakaiM = new Set<number>();
  const hasil: Array<[number, number]> = [];
  for (const [, i, j] of kandidat) {
    if (pakaiG.has(i) || pakaiM.has(j)) continue;
    pakaiG.add(i);
    pakaiM.add(j);
    hasil.push([i, j]);
  }
  return hasil;
}

export function cocokkanKejadian(
  gt: readonly KejadianCocok[],
  mesin: readonly KejadianCocok[],
  toleransiDetik = TOLERANSI_DETIK,
): HasilCocok {
  const tol = toleransiDetik;
  const kunci = (e: KejadianCocok) => `${e.jenis}|${e.tipe}`;
  const kelompok = (daftar: readonly KejadianCocok[]) => {
    const p = new Map<string, KejadianCocok[]>();
    for (const e of daftar) {
      const l = p.get(kunci(e)) ?? [];
      l.push(e);
      p.set(kunci(e), l);
    }
    for (const l of p.values()) l.sort((a, b) => a.t - b.t);
    return p;
  };
  const pg = kelompok(gt);
  const pm = kelompok(mesin);
  const keluar: KejadianBanding[] = [];
  const selisih: number[] = [];
  const sisaG: KejadianCocok[] = [];
  const sisaM: KejadianCocok[] = [];
  const semuaKunci = new Set([...pg.keys(), ...pm.keys()]);
  for (const k of semuaKunci) {
    const g = pg.get(k) ?? [];
    const m = pm.get(k) ?? [];
    const pas = pasangkan(g, m, tol);
    const gPakai = new Set(pas.map((p) => p[0]));
    const mPakai = new Set(pas.map((p) => p[1]));
    for (const [i, j] of pas) {
      const a = g[i] as KejadianCocok;
      const b = m[j] as KejadianCocok;
      const d = r2(b.t - a.t);
      selisih.push(b.t - a.t);
      keluar.push({
        kategori: 'cocok',
        t: a.t,
        jenis: a.jenis,
        tipe: a.tipe,
        tMesin: b.t,
        selisih: d,
      });
    }
    g.forEach((e, i) => {
      if (!gPakai.has(i)) sisaG.push(e);
    });
    m.forEach((e, j) => {
      if (!mPakai.has(j)) sisaM.push(e);
    });
  }
  // Sisa: pasangkan per tipe lintas jenis -> salah_jenis.
  const tipeKe = (daftar: readonly KejadianCocok[]) => {
    const p = new Map<TipeKejadian, KejadianCocok[]>();
    for (const e of daftar) {
      const l = p.get(e.tipe) ?? [];
      l.push(e);
      p.set(e.tipe, l);
    }
    for (const l of p.values()) l.sort((a, b) => a.t - b.t);
    return p;
  };
  const tg = tipeKe(sisaG);
  const tm = tipeKe(sisaM);
  for (const tipe of new Set([...tg.keys(), ...tm.keys()])) {
    const g = tg.get(tipe) ?? [];
    const m = tm.get(tipe) ?? [];
    const pas = pasangkan(g, m, tol);
    const gPakai = new Set(pas.map((p) => p[0]));
    const mPakai = new Set(pas.map((p) => p[1]));
    for (const [i, j] of pas) {
      const a = g[i] as KejadianCocok;
      const b = m[j] as KejadianCocok;
      keluar.push({
        kategori: 'salah_jenis',
        t: a.t,
        jenis: a.jenis,
        tipe,
        tMesin: b.t,
        selisih: r2(b.t - a.t),
        jenisMesin: b.jenis,
        alasan: `Mesin mencatat ${b.jenis} pada waktu yang berdekatan (penyebab tidak ditentukan).`,
      });
    }
    g.forEach((e, i) => {
      if (!gPakai.has(i))
        keluar.push({
          kategori: 'hilang',
          t: e.t,
          jenis: e.jenis,
          tipe,
          alasan: `Tidak ada kejadian mesin sejenis dalam ±${tol} dtk (penyebab tidak ditentukan).`,
        });
    });
    m.forEach((e, j) => {
      if (!mPakai.has(j))
        keluar.push({
          kategori: 'lebih',
          t: e.t,
          jenis: e.jenis,
          tipe,
          alasan: `Mesin mencatat kejadian tanpa pasangan GT dalam ±${tol} dtk (penyebab tidak ditentukan).`,
        });
    });
  }
  keluar.sort((a, b) => a.t - b.t || (a.kategori < b.kategori ? -1 : 1));
  const jumlah = { cocok: 0, hilang: 0, lebih: 0, salah_jenis: 0 };
  for (const e of keluar) jumlah[e.kategori]++;
  const med = median(selisih);
  return { kejadian: keluar, medianSelisih: med === null ? null : r2(med), jumlah };
}
