/**
 * Geometri murni untuk logika lalu lintas (port `side`, `seg_t`, `sign` dari `riset/asset/yolo_traffic.py`).
 * Tanpa API khusus Node atau Bun (aman dibundel ke browser). Koordinat dalam piksel kecuali disebut lain.
 */

export type Titik = readonly [number, number];
/** Kotak [x1, y1, x2, y2] dalam piksel. */
export type Kotak = readonly [number, number, number, number];

/**
 * Bulatkan seperti `round()` Python 3: setengah ke genap (banker's rounding), bukan `Math.round`
 * (yang membulatkan .5 ke atas). Contoh: 0.5 -> 0, 1.5 -> 2, 2.5 -> 2, -0.5 -> 0, -1.5 -> -2.
 * Nilai tak hingga/NaN dikembalikan apa adanya. Hasil tidak pernah -0.
 */
export function bulatGenap(x: number): number {
  if (!Number.isFinite(x)) return x;
  const lantai = Math.floor(x);
  const sisa = x - lantai;
  let hasil: number;
  if (sisa < 0.5) hasil = lantai;
  else if (sisa > 0.5) hasil = lantai + 1;
  else hasil = lantai % 2 === 0 ? lantai : lantai + 1;
  return hasil === 0 ? 0 : hasil;
}

/** Tanda: -1, 0, atau 1 (`sign` Python). */
export function tanda(v: number): -1 | 0 | 1 {
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

/**
 * Produk silang (b - a) x (p - a). Tanda menentukan sisi garis a->b tempat titik p berada;
 * 0 berarti tepat di garis (perpanjangannya).
 */
export function sisi(a: Titik, b: Titik, p: Titik): number {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
}

/** Parameter proyeksi p pada segmen a->b: 0 di a, 1 di b (di luar 0..1 = di luar segmen). */
export function tSegmen(a: Titik, b: Titik, p: Titik): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy);
}

export function jarak(p: Titik, q: Titik): number {
  return Math.hypot(p[0] - q[0], p[1] - q[1]);
}

/** Titik acuan kendaraan dari kotaknya: tengah-bawah (`bottom`) atau tengah (`center`). */
export function titikAcuan(kotak: Kotak, anchor: 'bottom' | 'center'): Titik {
  const [x1, y1, x2, y2] = kotak;
  return [(x1 + x2) / 2, anchor === 'bottom' ? y2 : (y1 + y2) / 2];
}

/**
 * Titik di dalam poligon, tepi dan titik sudut TERMASUK (setara `cv2.pointPolygonTest(..., False) >= 0`).
 * Titik di tepi dideteksi dengan produk silang eksak nol dan berada dalam kotak segmen; selebihnya
 * memakai aturan bilangan persilangan (ray casting) setengah-terbuka. Selisih dengan OpenCV hanya mungkin
 * pada kasus degenerat (sinar tepat melewati titik sudut dengan koordinat desimal); diuji di fixture.
 */
export function titikDalamPoligon(poligon: readonly Titik[], p: Titik): boolean {
  const n = poligon.length;
  if (n === 0) return false;
  const [px, py] = p;
  let dalam = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = poligon[j] as Titik;
    const b = poligon[i] as Titik;
    const [ax, ay] = a;
    const [bx, by] = b;
    // Tepi: kolinear dan di dalam kotak segmen.
    const silang = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
    if (
      silang === 0 &&
      px >= Math.min(ax, bx) &&
      px <= Math.max(ax, bx) &&
      py >= Math.min(ay, by) &&
      py <= Math.max(ay, by)
    ) {
      return true;
    }
    if (ay > py !== by > py) {
      const xPotong = ax + ((py - ay) * (bx - ax)) / (by - ay);
      if (px < xPotong) dalam = !dalam;
    }
  }
  return dalam;
}
