/**
 * Operasi citra murni TypeScript (tanpa OpenCV, tanpa API Node/Bun) untuk pengukur antrean piksel.
 * Port dari fungsi OpenCV yang dipakai `riset/asset/yolo_traffic.py`:
 *   - `cv2.fillPoly` (LINE_8, shift 0)               -> `maskPoligon`
 *   - `cv2.GaussianBlur(img, (5, 5), 0)` (uint8)     -> `buramGauss5x5`
 *   - `cv2.morphologyEx(MORPH_OPEN, ones(3,3))`      -> `bukaMorfologi3x3`
 *
 * Citra = piksel interleaved 3 kanal (urutan kanal bebas: BGR/RGB tidak berpengaruh pada algoritma antrean
 * karena semua operasi per kanal dan selisih diambil maksimum antar kanal).
 *
 * KEBIJAKAN TEPI (penting untuk kesetaraan dengan OpenCV):
 *   - Blur: `BORDER_REFLECT_101` (gfedcb|abcdefgh|gfedcba). Python mem-blur POTONGAN (tampilan numpy) dari frame
 *     penuh. HASIL PENGUKURAN (opencv 5.0.0, 20 frame + latar, potongan zona 171x202): memantul pada tepi
 *     POTONGAN (perilaku "terisolasi"), bukan memakai tetangga asli di luar potongan; dengan `terisolasi: true`
 *     (BAWAAN) hasil sama persis piksel demi piksel dengan OpenCV (0 selisih dari 2.176.146 nilai), sedangkan
 *     `terisolasi: false` menyimpang di 2 piksel terluar (~3% nilai, selisih maks 43).
 *   - Morfologi: piksel di luar citra diabaikan (erosi = nilai luar +tak hingga, dilasi = -tak hingga), sama
 *     dengan nilai batas bawaan OpenCV.
 *
 * ARITMETIKA 8-BIT: kernel Gauss 5 titik dengan sigma 0 pada OpenCV adalah tabel tetap [1 4 6 4 1] / 16.
 * Di sini jumlah dihitung eksak dalam bilangan bulat (bobot total 256) lalu dibulatkan setengah-ke-atas
 * `(jumlah + 128) >> 8`. Pada pengukuran di atas, hasilnya identik dengan OpenCV (uint8 titik-tetap) pada semua
 * piksel yang diuji; tes fixture mengukur ulang dan gagal bila ada selisih.
 */

export const KANAL = 3;

export interface Citra {
  lebar: number;
  tinggi: number;
  /** Interleaved `lebar * tinggi * 3` byte, baris demi baris. */
  data: Uint8Array | Uint8ClampedArray;
}

export function buatCitra(lebar: number, tinggi: number, isi = 0): Citra {
  const data = new Uint8Array(lebar * tinggi * KANAL);
  if (isi !== 0) data.fill(isi);
  return { lebar, tinggi, data };
}

/** Bungkus byte mentah (mis. rgb24 dari ffmpeg) sebagai citra; memeriksa panjang. */
export function citraDariBytes(
  data: Uint8Array | Uint8ClampedArray,
  lebar: number,
  tinggi: number,
): Citra {
  if (data.length !== lebar * tinggi * KANAL) {
    throw new Error(
      `Ukuran data citra ${data.length} byte tidak sama dengan ${lebar}x${tinggi}x${KANAL}`,
    );
  }
  return { lebar, tinggi, data };
}

// ---------------------------------------------------------------------------------------------------------
// fillPoly
// ---------------------------------------------------------------------------------------------------------

const XY_SHIFT = 16;
const XY_ONE = 1 << XY_SHIFT;

interface TepiPoly {
  y0: number;
  y1: number;
  x: number; // titik-tetap 16.16
  dx: number;
  next: TepiPoly | null;
}

/** `cv::clipLine` untuk bilangan bulat (Cohen-Sutherland ala OpenCV). Mengembalikan false bila di luar. */
function potongGaris(lebar: number, tinggi: number, p: number[]): boolean {
  const kanan = lebar - 1;
  const bawah = tinggi - 1;
  if (lebar <= 0 || tinggi <= 0) return false;
  let x1 = p[0] as number;
  let y1 = p[1] as number;
  let x2 = p[2] as number;
  let y2 = p[3] as number;
  const kode = (x: number, y: number) =>
    (x < 0 ? 1 : 0) + (x > kanan ? 2 : 0) + (y < 0 ? 4 : 0) + (y > bawah ? 8 : 0);
  let c1 = kode(x1, y1);
  let c2 = kode(x2, y2);
  if ((c1 & c2) === 0 && (c1 | c2) !== 0) {
    let a: number;
    if (c1 & 12) {
      a = c1 < 8 ? 0 : bawah;
      x1 += Math.trunc(((a - y1) * (x2 - x1)) / (y2 - y1));
      y1 = a;
      c1 = (x1 < 0 ? 1 : 0) + (x1 > kanan ? 2 : 0);
    }
    if (c2 & 12) {
      a = c2 < 8 ? 0 : bawah;
      x2 += Math.trunc(((a - y2) * (x2 - x1)) / (y2 - y1));
      y2 = a;
      c2 = (x2 < 0 ? 1 : 0) + (x2 > kanan ? 2 : 0);
    }
    if ((c1 & c2) === 0 && (c1 | c2) !== 0) {
      if (c1) {
        a = c1 === 1 ? 0 : kanan;
        y1 += Math.trunc(((a - x1) * (y2 - y1)) / (x2 - x1));
        x1 = a;
        c1 = 0;
      }
      if (c2) {
        a = c2 === 1 ? 0 : kanan;
        y2 += Math.trunc(((a - x2) * (y2 - y1)) / (x2 - x1));
        x2 = a;
        c2 = 0;
      }
    }
  }
  p[0] = x1;
  p[1] = y1;
  p[2] = x2;
  p[3] = y2;
  return (c1 | c2) === 0;
}

/** Garis Bresenham 8-hubung seperti `cv::LineIterator(..., 8, leftToRight=true)` + `Line()` (nilai 255). */
function gambarGaris(
  mask: Uint8Array,
  lebar: number,
  tinggi: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
) {
  let x1 = ax;
  let y1 = ay;
  let x2 = bx;
  let y2 = by;
  if (
    x1 < 0 ||
    x1 >= lebar ||
    x2 < 0 ||
    x2 >= lebar ||
    y1 < 0 ||
    y1 >= tinggi ||
    y2 < 0 ||
    y2 >= tinggi
  ) {
    const p = [x1, y1, x2, y2];
    if (!potongGaris(lebar, tinggi, p)) return;
    [x1, y1, x2, y2] = p as [number, number, number, number];
  }
  let dx = x2 - x1;
  let dy = y2 - y1;
  if (dx < 0) {
    // leftToRight: mulai dari titik kiri
    dx = -dx;
    dy = -dy;
    [x1, x2] = [x2, x1];
    [y1, y2] = [y2, y1];
  }
  const arahY = dy < 0 ? -1 : 1;
  dy = Math.abs(dy);
  const yMayor = dy > dx;
  const mayor = yMayor ? dy : dx;
  const minor = yMayor ? dx : dy;
  let err = mayor - 2 * minor;
  const plusDelta = 2 * mayor;
  const minusDelta = -2 * minor;
  const jumlah = mayor + 1;
  let x = x1;
  let y = y1;
  for (let i = 0; i < jumlah; i++) {
    mask[y * lebar + x] = 255;
    const geserMinor = err < 0;
    err += minusDelta + (geserMinor ? plusDelta : 0);
    if (yMayor) {
      y += arahY;
      if (geserMinor) x += 1;
    } else {
      x += 1;
      if (geserMinor) y += arahY;
    }
  }
}

function urutTepi(a: TepiPoly, b: TepiPoly): number {
  if (a.y0 !== b.y0) return a.y0 - b.y0;
  if (a.x !== b.x) return a.x - b.x;
  return a.dx - b.dx;
}

/**
 * Isi poligon seperti `cv2.fillPoly(mask, [poligon], 255)` (LINE_8, shift 0): tepi digambar sebagai garis
 * Bresenham 1 piksel, interior diisi per baris (scanline) dengan titik-tetap 16.16. Titik berkoordinat bulat
 * (desimal dipotong ke nol seperti `np.int32`). Hasil: `lebar * tinggi` byte, 255 = di dalam, 0 = di luar.
 */
export function maskPoligon(
  lebar: number,
  tinggi: number,
  titik: readonly (readonly [number, number])[],
): Uint8Array {
  const mask = new Uint8Array(lebar * tinggi);
  const n = titik.length;
  if (n === 0) return mask;
  const edges: TepiPoly[] = [];
  const v = titik.map(([x, y]) => [Math.trunc(x), Math.trunc(y)] as const);
  let [p0x, p0y] = v[n - 1] as readonly [number, number];
  for (let i = 0; i < n; i++) {
    const [p1x, p1y] = v[i] as readonly [number, number];
    gambarGaris(mask, lebar, tinggi, p0x, p0y, p1x, p1y);
    if (p0y !== p1y) {
      const tetap0 = p0x * XY_ONE;
      const tetap1 = p1x * XY_ONE;
      const dx = Math.trunc((tetap1 - tetap0) / (p1y - p0y));
      if (p0y < p1y) edges.push({ y0: p0y, y1: p1y, x: tetap0, dx, next: null });
      else edges.push({ y0: p1y, y1: p0y, x: tetap1, dx, next: null });
    }
    p0x = p1x;
    p0y = p1y;
  }
  isiTepi(mask, lebar, tinggi, edges);
  return mask;
}

function isiTepi(mask: Uint8Array, lebar: number, tinggi: number, edges: TepiPoly[]) {
  const total = edges.length;
  if (total < 2) return;
  let yMax = Number.NEGATIVE_INFINITY;
  for (const e1 of edges) yMax = Math.max(yMax, e1.y1);
  edges.sort(urutTepi);
  const sentinel: TepiPoly = { y0: Number.POSITIVE_INFINITY, y1: 0, x: 0, dx: 0, next: null };
  edges.push(sentinel);
  const tmp: TepiPoly = { y0: 0, y1: 0, x: 0, dx: 0, next: null };
  let i = 0;
  let e = edges[0] as TepiPoly;
  yMax = Math.min(yMax, tinggi);

  for (let y = e.y0; y < yMax; y++) {
    let draw = 0;
    const clipline = y < 0;
    let prelast: TepiPoly = tmp;
    let last: TepiPoly | null = tmp.next;
    while (last || e.y0 === y) {
      if (last && last.y1 === y) {
        // buang tepi bila y mencapai titik bawahnya
        prelast.next = last.next;
        last = last.next;
        continue;
      }
      const keepPrelast: TepiPoly = prelast;
      if (last && (e.y0 > y || last.x < e.x)) {
        prelast = last;
        last = last.next;
      } else if (i < total) {
        // sisipkan tepi baru ke daftar aktif
        prelast.next = e;
        e.next = last;
        prelast = e;
        e = edges[++i] as TepiPoly;
      } else {
        break;
      }

      if (draw) {
        if (!clipline) {
          let x1: number;
          let x2: number;
          if (keepPrelast.x > prelast.x) {
            x1 = Math.floor((prelast.x + XY_ONE - 1) / XY_ONE);
            x2 = Math.floor(keepPrelast.x / XY_ONE);
          } else {
            x1 = Math.floor((keepPrelast.x + XY_ONE - 1) / XY_ONE);
            x2 = Math.floor(prelast.x / XY_ONE);
          }
          if (x1 < lebar && x2 >= 0) {
            if (x1 < 0) x1 = 0;
            if (x2 >= lebar) x2 = lebar - 1;
            if (x1 <= x2) mask.fill(255, y * lebar + x1, y * lebar + x2 + 1);
          }
        }
        keepPrelast.x += keepPrelast.dx;
        prelast.x += prelast.dx;
      }
      draw ^= 1;
    }

    // urutkan daftar aktif berdasarkan x (bubble sort seperti OpenCV)
    let keepPrelast: TepiPoly | null = null;
    do {
      prelast = tmp;
      last = tmp.next;
      let lastExchange: TepiPoly | null = null;
      while (last !== keepPrelast && last !== null && last.next !== null) {
        const te: TepiPoly = last.next;
        if (last.x > te.x) {
          prelast.next = te;
          last.next = te.next;
          te.next = last;
          prelast = te;
          lastExchange = prelast;
        } else {
          prelast = last;
          last = te;
        }
      }
      if (lastExchange === null) break;
      keepPrelast = lastExchange;
    } while (keepPrelast !== tmp.next && keepPrelast !== tmp);
  }
}

// ---------------------------------------------------------------------------------------------------------
// Blur Gaussian 5x5
// ---------------------------------------------------------------------------------------------------------

/** Indeks `BORDER_REFLECT_101` untuk panjang `n`. */
export function refleksi101(p: number, n: number): number {
  if (n === 1) return 0;
  let q = p;
  while (q < 0 || q >= n) q = q < 0 ? -q : 2 * n - 2 - q;
  return q;
}

const KERNEL_GAUSS5 = [1, 4, 6, 4, 1] as const;

/**
 * Blur Gaussian 5x5 (sigma 0 -> kernel [1 4 6 4 1]/16) pada potongan persegi [x0,x1) x [y0,y1) dari `citra`.
 * Mengembalikan potongan ber-blur (`(x1-x0) * (y1-y0) * 3` byte). Tepi: lihat kebijakan di kepala berkas.
 *
 * @param terisolasi true (bawaan; cocok dengan OpenCV hasil ukur) = memantul pada tepi potongan; false =
 *   tetangga di luar potongan dibaca dari citra penuh dan memantul hanya pada tepi citra.
 */
export function buramGauss5x5(
  citra: Citra,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  terisolasi = true,
): Uint8Array {
  const w = x1 - x0;
  const h = y1 - y0;
  // Domain pemantulan: citra penuh atau potongan saja
  const dx0 = terisolasi ? x0 : 0;
  const dy0 = terisolasi ? y0 : 0;
  const dw = terisolasi ? w : citra.lebar;
  const dh = terisolasi ? h : citra.tinggi;
  const src = citra.data;
  const lebarCitra = citra.lebar;
  // Tahap 1: horizontal pada baris y0-2 .. y1+1 -> jumlah berbobot (maks 255*16)
  const barisPerlu = h + 4;
  const antara = new Uint16Array(barisPerlu * w * KANAL);
  const kolom = new Int32Array(w + 4);
  for (let k = 0; k < w + 4; k++) kolom[k] = dx0 + refleksi101(x0 - dx0 + k - 2, dw);
  for (let r = 0; r < barisPerlu; r++) {
    const yy = dy0 + refleksi101(y0 - dy0 + r - 2, dh);
    const dasar = yy * lebarCitra * KANAL;
    let o = r * w * KANAL;
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < KANAL; c++) {
        const s =
          (src[dasar + (kolom[x] as number) * KANAL + c] as number) +
          4 * (src[dasar + (kolom[x + 1] as number) * KANAL + c] as number) +
          6 * (src[dasar + (kolom[x + 2] as number) * KANAL + c] as number) +
          4 * (src[dasar + (kolom[x + 3] as number) * KANAL + c] as number) +
          (src[dasar + (kolom[x + 4] as number) * KANAL + c] as number);
        antara[o++] = s;
      }
    }
  }
  // Tahap 2: vertikal, bulatkan setengah-ke-atas dari bobot total 256
  const keluar = new Uint8Array(w * h * KANAL);
  const stride = w * KANAL;
  for (let y = 0; y < h; y++) {
    for (let i = 0; i < stride; i++) {
      const s =
        (antara[y * stride + i] as number) * KERNEL_GAUSS5[0] +
        (antara[(y + 1) * stride + i] as number) * KERNEL_GAUSS5[1] +
        (antara[(y + 2) * stride + i] as number) * KERNEL_GAUSS5[2] +
        (antara[(y + 3) * stride + i] as number) * KERNEL_GAUSS5[3] +
        (antara[(y + 4) * stride + i] as number) * KERNEL_GAUSS5[4];
      keluar[y * stride + i] = (s + 128) >> 8;
    }
  }
  return keluar;
}

// ---------------------------------------------------------------------------------------------------------
// Morfologi
// ---------------------------------------------------------------------------------------------------------

function geser3(sumber: Uint8Array, w: number, h: number, pakaiMin: boolean): Uint8Array {
  // 3 horizontal lalu 3 vertikal; piksel di luar citra diabaikan.
  const sela = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const b = y * w;
    for (let x = 0; x < w; x++) {
      let v = sumber[b + x] as number;
      if (x > 0) {
        const a = sumber[b + x - 1] as number;
        v = pakaiMin ? Math.min(v, a) : Math.max(v, a);
      }
      if (x < w - 1) {
        const a = sumber[b + x + 1] as number;
        v = pakaiMin ? Math.min(v, a) : Math.max(v, a);
      }
      sela[b + x] = v;
    }
  }
  const hasil = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = sela[y * w + x] as number;
      if (y > 0) {
        const a = sela[(y - 1) * w + x] as number;
        v = pakaiMin ? Math.min(v, a) : Math.max(v, a);
      }
      if (y < h - 1) {
        const a = sela[(y + 1) * w + x] as number;
        v = pakaiMin ? Math.min(v, a) : Math.max(v, a);
      }
      hasil[y * w + x] = v;
    }
  }
  return hasil;
}

/** Buka morfologi (erosi lalu dilasi) kernel persegi 3x3 pada mask 1 kanal `w * h`. */
export function bukaMorfologi3x3(mask: Uint8Array, w: number, h: number): Uint8Array {
  return geser3(geser3(mask, w, h, true), w, h, false);
}
