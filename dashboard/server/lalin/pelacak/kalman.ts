/**
 * Filter Kalman kecepatan-konstan 8 keadaan untuk kotak: [cx, cy, a, h, vcx, vcy, va, vh]
 * (pusat, rasio aspek lebar/tinggi, tinggi, dan laju perubahannya). Pengukuran: [cx, cy, a, h].
 * Derau berskala dengan tinggi kotak. Murni TypeScript.
 */

export type Kotak = [number, number, number, number]; // x1, y1, x2, y2

export interface KeadaanKalman {
  /** 8 nilai keadaan. */
  rerata: Float64Array;
  /** Kovarians 8x8 (baris-utama). */
  kov: Float64Array;
}

const N = 8;
const M = 4;
const BOBOT_POSISI = 1 / 20;
const BOBOT_KECEPATAN = 1 / 160;
const TINGGI_MIN = 1e-3;

export function kotakKeUkur(k: Kotak): [number, number, number, number] {
  const w = Math.max(k[2] - k[0], TINGGI_MIN);
  const h = Math.max(k[3] - k[1], TINGGI_MIN);
  return [k[0] + w / 2, k[1] + h / 2, w / h, h];
}

export function ukurKeKotak(cx: number, cy: number, a: number, h: number): Kotak {
  const hh = Math.max(h, TINGGI_MIN);
  const w = a * hh;
  return [cx - w / 2, cy - hh / 2, cx + w / 2, cy + hh / 2];
}

export function keadaanKotak(s: KeadaanKalman): Kotak {
  const r = s.rerata;
  return ukurKeKotak(r[0] as number, r[1] as number, r[2] as number, r[3] as number);
}

export function mulai(kotak: Kotak): KeadaanKalman {
  const z = kotakKeUkur(kotak);
  const rerata = new Float64Array(N);
  for (let i = 0; i < M; i++) rerata[i] = z[i] as number;
  const h = z[3];
  const std = [
    2 * BOBOT_POSISI * h,
    2 * BOBOT_POSISI * h,
    1e-2,
    2 * BOBOT_POSISI * h,
    10 * BOBOT_KECEPATAN * h,
    10 * BOBOT_KECEPATAN * h,
    1e-5,
    10 * BOBOT_KECEPATAN * h,
  ];
  const kov = new Float64Array(N * N);
  for (let i = 0; i < N; i++) kov[i * N + i] = (std[i] as number) ** 2;
  return { rerata, kov };
}

/** Langkah prediksi (baru, tanpa mengubah masukan). `bekukanTinggi` menolkan laju tinggi (untuk track hilang). */
export function prediksi(s: KeadaanKalman, bekukanTinggi = false): KeadaanKalman {
  const r = Float64Array.from(s.rerata);
  if (bekukanTinggi) r[7] = 0;
  const h = r[3] as number;
  // x' = F x : posisi += kecepatan
  for (let i = 0; i < M; i++) r[i] = (r[i] as number) + (r[i + M] as number);

  // P' = F P F^T + Q, dengan F = [[I, I], [0, I]]
  const p = s.kov;
  const fp = new Float64Array(N * N);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      let t = p[i * N + j] as number;
      if (i < M) t += p[(i + M) * N + j] as number;
      fp[i * N + j] = t;
    }
  }
  const kov = new Float64Array(N * N);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      let t = fp[i * N + j] as number;
      if (j < M) t += fp[i * N + j + M] as number;
      kov[i * N + j] = t;
    }
  }
  const sp = BOBOT_POSISI * Math.max(h, TINGGI_MIN);
  const sv = BOBOT_KECEPATAN * Math.max(h, TINGGI_MIN);
  const q = [sp, sp, 1e-2, sp, sv, sv, 1e-5, sv];
  for (let i = 0; i < N; i++) kov[i * N + i] = (kov[i * N + i] as number) + (q[i] as number) ** 2;
  return { rerata: r, kov };
}

/** Invers matriks MxM (Gauss-Jordan, pivot parsial). Mengembalikan null bila singular. */
function inversM(a: Float64Array): Float64Array | null {
  const w = 2 * M;
  const aug = new Float64Array(M * w);
  for (let i = 0; i < M; i++) {
    for (let j = 0; j < M; j++) aug[i * w + j] = a[i * M + j] as number;
    aug[i * w + M + i] = 1;
  }
  for (let col = 0; col < M; col++) {
    let piv = col;
    for (let r = col + 1; r < M; r++) {
      if (Math.abs(aug[r * w + col] as number) > Math.abs(aug[piv * w + col] as number)) piv = r;
    }
    if (Math.abs(aug[piv * w + col] as number) < 1e-12) return null;
    if (piv !== col) {
      for (let j = 0; j < w; j++) {
        const t = aug[col * w + j] as number;
        aug[col * w + j] = aug[piv * w + j] as number;
        aug[piv * w + j] = t;
      }
    }
    const d = aug[col * w + col] as number;
    for (let j = 0; j < w; j++) aug[col * w + j] = (aug[col * w + j] as number) / d;
    for (let r = 0; r < M; r++) {
      if (r === col) continue;
      const f = aug[r * w + col] as number;
      if (f === 0) continue;
      for (let j = 0; j < w; j++) {
        aug[r * w + j] = (aug[r * w + j] as number) - f * (aug[col * w + j] as number);
      }
    }
  }
  const inv = new Float64Array(M * M);
  for (let i = 0; i < M; i++)
    for (let j = 0; j < M; j++) inv[i * M + j] = aug[i * w + M + j] as number;
  return inv;
}

/** Langkah koreksi dengan pengukuran kotak. Mengembalikan keadaan baru. */
export function koreksi(s: KeadaanKalman, kotak: Kotak): KeadaanKalman {
  const z = kotakKeUkur(kotak);
  const p = s.kov;
  const h = s.rerata[3] as number;
  const sd = BOBOT_POSISI * Math.max(h, TINGGI_MIN);
  const rd = [sd, sd, 1e-1, sd];

  // S = H P H^T + R  (blok kiri-atas 4x4)
  const sm = new Float64Array(M * M);
  for (let i = 0; i < M; i++) {
    for (let j = 0; j < M; j++) sm[i * M + j] = p[i * N + j] as number;
    sm[i * M + i] = (sm[i * M + i] as number) + (rd[i] as number) ** 2;
  }
  const sInv = inversM(sm);
  if (!sInv) return s;

  // K = P H^T S^-1  (8x4)
  const k = new Float64Array(N * M);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < M; j++) {
      let t = 0;
      for (let l = 0; l < M; l++) t += (p[i * N + l] as number) * (sInv[l * M + j] as number);
      k[i * M + j] = t;
    }
  }
  const rerata = Float64Array.from(s.rerata);
  const inovasi = [0, 1, 2, 3].map((i) => (z[i] as number) - (s.rerata[i] as number));
  for (let i = 0; i < N; i++) {
    let t = 0;
    for (let j = 0; j < M; j++) t += (k[i * M + j] as number) * (inovasi[j] as number);
    rerata[i] = (rerata[i] as number) + t;
  }
  // P = (I - K H) P = P - K * P[0:4, :]
  const kov = new Float64Array(N * N);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      let t = p[i * N + j] as number;
      for (let l = 0; l < M; l++) t -= (k[i * M + l] as number) * (p[l * N + j] as number);
      kov[i * N + j] = t;
    }
  }
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      const avg = ((kov[i * N + j] as number) + (kov[j * N + i] as number)) / 2;
      kov[i * N + j] = avg;
      kov[j * N + i] = avg;
    }
  }
  return { rerata, kov };
}
