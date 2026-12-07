/**
 * Peringatan zona tumpang tindih (murni, tanpa API Node/Bun). BUKAN galat: tidak ikut `validasiKonfig`.
 * Kendaraan di daerah irisan bisa terhitung lebih dari sekali (antrean vs Area lain, atau antar kaki).
 * Luas dalam PIKSEL ACUAN (koordinat norm x `ukuranAcuan`), persen terhadap luas masing-masing zona.
 */
import type { KonfigKamera } from '../konfig';

type P = readonly [number, number];

/** Pasangan dilaporkan bila irisan > ambang luas DAN > ambang persen (terhadap zona antrean), supaya noise kecil diabaikan. */
export const AMBANG_TUMPANG = { luasPx: 200, persen: 1 } as const;

export interface PasanganTumpang {
  jenis: 'antrean-areaLain' | 'antrean-antrean';
  /** Zona antrean (selalu ada). */
  a: { nama: string; kakiId: string };
  /** Area lain, atau zona antrean kaki lain. */
  b: { nama: string; kakiId?: string };
  /** Luas irisan (piksel acuan kuadrat). */
  luasPx: number;
  /** Persen irisan terhadap luas zona `a`. */
  persenA: number;
  /** Persen irisan terhadap luas zona `b`. */
  persenB: number;
  /** Poligon irisan tidak dihitung; sorot kanvas memakai poligon zona. */
  titikA: P[];
  titikB: P[];
}

function luas(poli: readonly P[]): number {
  let s = 0;
  for (let i = 0; i < poli.length; i++) {
    const p = poli[i] as P;
    const q = poli[(i + 1) % poli.length] as P;
    s += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(s) / 2;
}

/** Panjang tumpang tindih penampang vertikal di x kedua poligon (interval y yang berpasangan genap-ganjil). */
function penampang(poli: readonly P[], x: number): number[] {
  const ys: number[] = [];
  for (let i = 0; i < poli.length; i++) {
    const a = poli[i] as P;
    const b = poli[(i + 1) % poli.length] as P;
    if (a[0] === b[0]) continue;
    const lo = Math.min(a[0], b[0]);
    const hi = Math.max(a[0], b[0]);
    if (x >= lo && x < hi) ys.push(a[1] + ((x - a[0]) * (b[1] - a[1])) / (b[0] - a[0]));
  }
  return ys.sort((p, q) => p - q);
}

function panjangIrisan(ya: number[], yb: number[]): number {
  let total = 0;
  for (let i = 0; i + 1 < ya.length; i += 2) {
    for (let j = 0; j + 1 < yb.length; j += 2) {
      const lo = Math.max(ya[i] as number, yb[j] as number);
      const hi = Math.min(ya[i + 1] as number, yb[j + 1] as number);
      if (hi > lo) total += hi - lo;
    }
  }
  return total;
}

/** Luas irisan dua poligon sederhana (boleh cekung) lewat irisan per irisan vertikal (eksak). */
export function luasIrisan(a: readonly P[], b: readonly P[]): number {
  if (a.length < 3 || b.length < 3) return 0;
  const xs: number[] = [];
  for (const p of a) xs.push(p[0]);
  for (const p of b) xs.push(p[0]);
  // x perpotongan sisi a dengan sisi b.
  for (let i = 0; i < a.length; i++) {
    const p1 = a[i] as P;
    const p2 = a[(i + 1) % a.length] as P;
    for (let j = 0; j < b.length; j++) {
      const q1 = b[j] as P;
      const q2 = b[(j + 1) % b.length] as P;
      const d = (p2[0] - p1[0]) * (q2[1] - q1[1]) - (p2[1] - p1[1]) * (q2[0] - q1[0]);
      if (d === 0) continue;
      const t = ((q1[0] - p1[0]) * (q2[1] - q1[1]) - (q1[1] - p1[1]) * (q2[0] - q1[0])) / d;
      const u = ((q1[0] - p1[0]) * (p2[1] - p1[1]) - (q1[1] - p1[1]) * (p2[0] - p1[0])) / d;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) xs.push(p1[0] + t * (p2[0] - p1[0]));
    }
  }
  xs.sort((p, q) => p - q);
  let total = 0;
  for (let i = 0; i + 1 < xs.length; i++) {
    const x0 = xs[i] as number;
    const x1 = xs[i + 1] as number;
    if (x1 - x0 < 1e-9) continue;
    const xm = (x0 + x1) / 2;
    total += (x1 - x0) * panjangIrisan(penampang(a, xm), penampang(b, xm));
  }
  return total;
}

export function zonaTumpangTindih(konfig: KonfigKamera): PasanganTumpang[] {
  const { lebar, tinggi } = konfig.ukuranAcuan;
  const keHasil = (titik: readonly P[]): P[] => titik.map((p) => [p[0] * lebar, p[1] * tinggi]);
  const antrean = konfig.kaki.flatMap((k) =>
    k.zonaAntrean && k.zonaAntrean.titik.length >= 3
      ? [{ kakiId: k.id, nama: k.zonaAntrean.nama, poli: keHasil(k.zonaAntrean.titik) }]
      : [],
  );
  const lain = konfig.zonaLain
    .filter((z) => z.titik.length >= 3)
    .map((z) => ({ nama: z.nama, poli: keHasil(z.titik) }));

  const hasil: PasanganTumpang[] = [];
  const coba = (
    jenis: PasanganTumpang['jenis'],
    a: (typeof antrean)[number],
    b: { nama: string; kakiId?: string; poli: P[] },
  ) => {
    const irisan = luasIrisan(a.poli, b.poli);
    const la = luas(a.poli);
    const lb = luas(b.poli);
    if (la <= 0 || lb <= 0) return;
    const persenA = (irisan / la) * 100;
    if (irisan <= AMBANG_TUMPANG.luasPx || persenA <= AMBANG_TUMPANG.persen) return;
    hasil.push({
      jenis,
      a: { nama: a.nama, kakiId: a.kakiId },
      b: { nama: b.nama, ...(b.kakiId ? { kakiId: b.kakiId } : {}) },
      luasPx: irisan,
      persenA,
      persenB: (irisan / lb) * 100,
      titikA: a.poli,
      titikB: b.poli,
    });
  };
  for (const a of antrean) for (const b of lain) coba('antrean-areaLain', a, b);
  for (let i = 0; i < antrean.length; i++)
    for (let j = i + 1; j < antrean.length; j++) {
      const a = antrean[i] as (typeof antrean)[number];
      const b = antrean[j] as (typeof antrean)[number];
      if (a.kakiId !== b.kakiId) coba('antrean-antrean', a, b);
    }
  return hasil;
}

/** Kalimat peringatan untuk satu pasangan (bahasa Indonesia). */
export function pesanTumpang(p: PasanganTumpang): string {
  const persen = Math.max(1, Math.round(p.persenA));
  return `Zona antrean '${p.a.nama}' tumpang tindih ${persen}% dengan '${p.b.nama}'. Kendaraan di daerah itu bisa terhitung dua kali.`;
}
