/**
 * Logika murni label kotak (tanpa React/Konva, diuji `bun test`): kelas, konversi kotak norm <-> YOLO (pusat +
 * lebar), jepit 0-1, ukuran minimum, hit-test (8 pegangan + badan), geser, ubah ukuran, dan matematika zoom/geser.
 *
 * Koordinat: "norm" = 0..1 terhadap gambar penuh; "layar" = piksel di wadah kanvas (lebar W, tinggi H, gambar
 * muat penuh pada zoom 1). Pandangan (`Pandang`) disimpan sebagai pecahan wadah supaya tidak basi saat wadah
 * berubah ukuran: layar = (f + norm * skala) * ukuranWadah.
 */

export const KELAS = [
  { id: 0, nama: 'Motor', warna: '#fab005' },
  { id: 1, nama: 'Mobil', warna: '#339af0' },
  { id: 2, nama: 'Bus', warna: '#be4bdb' },
  { id: 3, nama: 'Truk', warna: '#f76707' },
  { id: 4, nama: 'Sepeda', warna: '#40c057' },
  { id: 5, nama: 'Becak', warna: '#f06595' },
  { id: 6, nama: 'Bentor', warna: '#22b8cf' },
] as const;

export const JUMLAH_KELAS = KELAS.length;
export const MAKS_KOTAK = 500;
/** Ukuran minimum kotak dalam piksel gambar asli. */
export const UKURAN_MIN_PX = 4;
export const SKALA_MIN = 1;
export const SKALA_MAKS = 8;

export const warnaKelas = (k: number): string => KELAS[k]?.warna ?? '#868e96';
export const namaKelas = (k: number): string => KELAS[k]?.nama ?? `Kelas ${k}`;

/** Kotak format server (YOLO): pusat + lebar/tinggi ternormalisasi. */
export interface KotakYolo {
  kelas: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
}

/** Kotak di editor: sudut kiri-atas (x1,y1) dan kanan-bawah (x2,y2), norm 0..1, plus ID unik di sesi. */
export interface KotakLabel {
  id: number;
  kelas: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export type TitikN = readonly [number, number];
export type UkuranPx = { lebar: number; tinggi: number };

export const jepit01 = (n: number): number => (n < 0 ? 0 : n > 1 ? 1 : n);
export const jepit = (n: number, min: number, maks: number): number =>
  n < min ? min : n > maks ? maks : n;
const bulat6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** Ukuran minimum kotak dalam norm (lebar, tinggi) untuk ukuran gambar asli `gambar`. */
export function ukuranMinNorm(gambar: UkuranPx, px = UKURAN_MIN_PX): { w: number; h: number } {
  return {
    w: Math.min(1, px / Math.max(1, gambar.lebar)),
    h: Math.min(1, px / Math.max(1, gambar.tinggi)),
  };
}

export function dariYolo(k: KotakYolo, id: number): KotakLabel {
  return {
    id,
    kelas: k.kelas,
    x1: jepit01(k.cx - k.w / 2),
    y1: jepit01(k.cy - k.h / 2),
    x2: jepit01(k.cx + k.w / 2),
    y2: jepit01(k.cy + k.h / 2),
  };
}

/** Ke format server, dibulatkan 6 desimal dan dijamin di dalam 0..1 (toleransi server 1e-6). */
export function keYolo(k: KotakLabel): KotakYolo {
  const aman = (n: number) => (Number.isFinite(n) ? jepit01(n) : 0);
  let x1 = bulat6(aman(Math.min(k.x1, k.x2)));
  let x2 = bulat6(aman(Math.max(k.x1, k.x2)));
  let y1 = bulat6(aman(Math.min(k.y1, k.y2)));
  let y2 = bulat6(aman(Math.max(k.y1, k.y2)));
  // Server menolak lebar/tinggi <= 0: paksa minimal 1e-6 ke arah yang masih ada ruang.
  if (x2 - x1 < 1e-6) {
    if (x1 < 1) x2 = bulat6(x1 + 1e-6);
    else x1 = bulat6(x2 - 1e-6);
  }
  if (y2 - y1 < 1e-6) {
    if (y1 < 1) y2 = bulat6(y1 + 1e-6);
    else y1 = bulat6(y2 - 1e-6);
  }
  return {
    kelas: k.kelas,
    cx: bulat6((x1 + x2) / 2),
    cy: bulat6((y1 + y2) / 2),
    w: bulat6(x2 - x1),
    h: bulat6(y2 - y1),
  };
}

/** Urutkan sudut, jepit ke 0..1, dan paksa ukuran minimum (memperbesar ke arah yang masih ada ruang). */
export function rapikan(k: KotakLabel, min: { w: number; h: number }): KotakLabel {
  let x1 = jepit01(Math.min(k.x1, k.x2));
  let x2 = jepit01(Math.max(k.x1, k.x2));
  let y1 = jepit01(Math.min(k.y1, k.y2));
  let y2 = jepit01(Math.max(k.y1, k.y2));
  if (x2 - x1 < min.w) {
    x2 = Math.min(1, x1 + min.w);
    x1 = Math.max(0, x2 - min.w);
  }
  if (y2 - y1 < min.h) {
    y2 = Math.min(1, y1 + min.h);
    y1 = Math.max(0, y2 - min.h);
  }
  return { ...k, x1, y1, x2, y2 };
}

export const lebarKotak = (k: KotakLabel) => k.x2 - k.x1;
export const tinggiKotak = (k: KotakLabel) => k.y2 - k.y1;
export const luasKotak = (k: KotakLabel) => lebarKotak(k) * tinggiKotak(k);

// --- kotak baru, geser, ubah ukuran ----------------------------------------------------------------------

/** Kotak dari seretan `a` -> `b` (norm). null bila lebih kecil dari ukuran minimum (klik tidak sengaja). */
export function kotakBaruDariSeret(
  id: number,
  kelas: number,
  a: TitikN,
  b: TitikN,
  min: { w: number; h: number },
): KotakLabel | null {
  const k: KotakLabel = {
    id,
    kelas,
    x1: jepit01(Math.min(a[0], b[0])),
    y1: jepit01(Math.min(a[1], b[1])),
    x2: jepit01(Math.max(a[0], b[0])),
    y2: jepit01(Math.max(a[1], b[1])),
  };
  if (lebarKotak(k) < min.w || tinggiKotak(k) < min.h) return null;
  return k;
}

/** Geser kotak sebesar (dx, dy) norm; ukuran tetap dan kotak tidak keluar dari gambar. */
export function geserKotak(k: KotakLabel, dx: number, dy: number): KotakLabel {
  const w = lebarKotak(k);
  const h = tinggiKotak(k);
  const x1 = jepit(k.x1 + dx, 0, 1 - w);
  const y1 = jepit(k.y1 + dy, 0, 1 - h);
  return { ...k, x1, y1, x2: x1 + w, y2: y1 + h };
}

export type Pegangan = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
/** Urutan hit-test: sudut lebih dulu supaya menang atas sisi pada kotak kecil. */
export const URUTAN_PEGANGAN: readonly Pegangan[] = ['nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w'];

/** Posisi pegangan pada kotak (norm). */
export function titikPegangan(k: KotakLabel, p: Pegangan): TitikN {
  const mx = (k.x1 + k.x2) / 2;
  const my = (k.y1 + k.y2) / 2;
  switch (p) {
    case 'nw':
      return [k.x1, k.y1];
    case 'n':
      return [mx, k.y1];
    case 'ne':
      return [k.x2, k.y1];
    case 'e':
      return [k.x2, my];
    case 'se':
      return [k.x2, k.y2];
    case 's':
      return [mx, k.y2];
    case 'sw':
      return [k.x1, k.y2];
    case 'w':
      return [k.x1, my];
  }
}

/** Ubah ukuran: sisi/sudut yang dipegang mengikuti titik `ke` (norm), tidak melewati sisi seberang. */
export function ubahUkuran(
  k: KotakLabel,
  p: Pegangan,
  ke: TitikN,
  min: { w: number; h: number },
): KotakLabel {
  let { x1, y1, x2, y2 } = k;
  const tx = jepit01(ke[0]);
  const ty = jepit01(ke[1]);
  if (p.includes('w')) x1 = Math.min(tx, x2 - min.w);
  if (p.includes('e')) x2 = Math.max(tx, x1 + min.w);
  if (p.includes('n')) y1 = Math.min(ty, y2 - min.h);
  if (p.includes('s')) y2 = Math.max(ty, y1 + min.h);
  return rapikan({ ...k, x1, y1, x2, y2 }, min);
}

// --- hit-test -----------------------------------------------------------------------------------------------

export type Sasaran =
  | { tipe: 'pegangan'; id: number; pegangan: Pegangan }
  | { tipe: 'badan'; id: number };

export const TOLERANSI_MOUSE = 8;
export const TOLERANSI_SENTUH = 16;

/**
 * Sasaran di titik layar (sx, sy). Pegangan hanya ada pada kotak terpilih (toleransi dalam piksel layar);
 * badan = kotak terkecil yang memuat titik (supaya kotak kecil di dalam kotak besar tetap bisa dipilih).
 */
export function cariSasaran(
  kotak: readonly KotakLabel[],
  terpilih: number | null,
  sx: number,
  sy: number,
  pandang: Pandang,
  wadah: UkuranPx,
  toleransi: number,
): Sasaran | null {
  const sel = terpilih === null ? undefined : kotak.find((k) => k.id === terpilih);
  if (sel) {
    for (const p of URUTAN_PEGANGAN) {
      const [px, py] = keLayarP(pandang, titikPegangan(sel, p), wadah);
      if (Math.abs(px - sx) <= toleransi && Math.abs(py - sy) <= toleransi)
        return { tipe: 'pegangan', id: sel.id, pegangan: p };
    }
  }
  const [nx, ny] = dariLayarP(pandang, sx, sy, wadah);
  let terbaik: KotakLabel | null = null;
  for (const k of kotak) {
    if (nx < k.x1 || nx > k.x2 || ny < k.y1 || ny > k.y2) continue;
    if (!terbaik || luasKotak(k) <= luasKotak(terbaik)) terbaik = k;
  }
  return terbaik ? { tipe: 'badan', id: terbaik.id } : null;
}

/** Jumlah kotak per kelas (indeks = id kelas). */
export function hitungPerKelas(kotak: readonly { kelas: number }[]): number[] {
  const out = new Array<number>(JUMLAH_KELAS).fill(0);
  for (const k of kotak)
    if (k.kelas >= 0 && k.kelas < JUMLAH_KELAS) out[k.kelas] = (out[k.kelas] ?? 0) + 1;
  return out;
}

// --- zoom dan geser pandangan -----------------------------------------------------------------------------

export interface Pandang {
  skala: number;
  /** Offset sebagai pecahan ukuran wadah; selalu di [1 - skala, 0]. */
  fx: number;
  fy: number;
}

export const PANDANG_AWAL: Pandang = { skala: 1, fx: 0, fy: 0 };

export function jepitPandang(p: Pandang): Pandang {
  const skala = jepit(p.skala, SKALA_MIN, SKALA_MAKS);
  return {
    skala,
    fx: jepit(p.fx, 1 - skala, 0),
    fy: jepit(p.fy, 1 - skala, 0),
  };
}

export function keLayarP(p: Pandang, n: TitikN, wadah: UkuranPx): [number, number] {
  return [(p.fx + n[0] * p.skala) * wadah.lebar, (p.fy + n[1] * p.skala) * wadah.tinggi];
}

export function dariLayarP(p: Pandang, sx: number, sy: number, wadah: UkuranPx): [number, number] {
  return [
    (sx / Math.max(1, wadah.lebar) - p.fx) / p.skala,
    (sy / Math.max(1, wadah.tinggi) - p.fy) / p.skala,
  ];
}

/** Zoom dengan faktor `faktor` di sekitar titik layar (sx, sy): titik gambar di bawahnya tetap diam. */
export function zoomKe(
  p: Pandang,
  faktor: number,
  sx: number,
  sy: number,
  wadah: UkuranPx,
): Pandang {
  const [nx, ny] = dariLayarP(p, sx, sy, wadah);
  const skala = jepit(p.skala * faktor, SKALA_MIN, SKALA_MAKS);
  return jepitPandang({
    skala,
    fx: sx / Math.max(1, wadah.lebar) - nx * skala,
    fy: sy / Math.max(1, wadah.tinggi) - ny * skala,
  });
}

/** Geser pandangan sebesar (dsx, dsy) piksel layar. */
export function geserPandang(p: Pandang, dsx: number, dsy: number, wadah: UkuranPx): Pandang {
  return jepitPandang({
    skala: p.skala,
    fx: p.fx + dsx / Math.max(1, wadah.lebar),
    fy: p.fy + dsy / Math.max(1, wadah.tinggi),
  });
}

/** Rasio dua ukuran berbeda lebih dari `ambang` (pecahan)? Dipakai menyembunyikan penanda bila rasio frame beda. */
export function rasioBeda(a: UkuranPx, b: UkuranPx, ambang = 0.01): boolean {
  const ra = a.lebar / Math.max(1, a.tinggi);
  const rb = b.lebar / Math.max(1, b.tinggi);
  return Math.abs(ra - rb) / rb > ambang;
}
