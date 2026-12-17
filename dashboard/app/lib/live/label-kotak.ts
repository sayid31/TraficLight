/**
 * Saklar Layar pantau "Marker zona dan garis" dan "Label jenis" (17 Des 2026, T1 plan tingkat macet): logika murni
 * (diuji `bun test`, tanpa DOM): preferensi localStorage, adaptor transformasi penanda ke tile (object-fit contain),
 * singkatan jenis, serta pemilihan dan penempatan chip label tanpa tabrakan. Gambar kanvas ada di komponen tile.
 */

export const KUNCI_MARKER = 'makuro:pantau-marker';
export const KUNCI_LABEL = 'makuro:pantau-label';

/** Baca nilai tersimpan: hanya "1"/"true" = nyala; kosong/null/rusak = mati (bawaan MATI). */
export function uraiSaklar(mentah: string | null | undefined): boolean {
  const v = (mentah ?? '').trim().toLowerCase();
  return v === '1' || v === 'true';
}

export function tulisSaklar(nilai: boolean): string {
  return nilai ? '1' : '0';
}

/** Transformasi contain (lihat `skalaContain`): skala + offset tampilan video di dalam elemen. */
export interface TransformContain {
  skala: number;
  dx: number;
  dy: number;
}

/** Titik penanda ternormalisasi (0..1) -> piksel elemen (kanvas overlay), memakai transformasi contain. */
export function titikPenandaKeLayar(
  p: readonly number[],
  ukuran: { lebar: number; tinggi: number },
  s: TransformContain,
): [number, number] {
  return [
    s.dx + (p[0] as number) * ukuran.lebar * s.skala,
    s.dy + (p[1] as number) * ukuran.tinggi * s.skala,
  ];
}

/**
 * Adaptor untuk `gambarPenanda` (mengasumsikan kanvas = ukuran video): terapkan `translate(dx, dy)` lalu
 * `scale(skala, skala)`, dan beri `skalaGaris` sebagai pengali tebal supaya tebal garis di layar tetap sama
 * seperti di editor (tidak ikut membesar/mengecil bersama video).
 */
export function adaptorPenanda(s: TransformContain): {
  dx: number;
  dy: number;
  skala: number;
  skalaGaris: number;
} {
  return { dx: s.dx, dy: s.dy, skala: s.skala, skalaGaris: s.skala > 0 ? 1 / s.skala : 1 };
}

const SINGKATAN: Readonly<Record<string, string>> = {
  motor: 'mtr',
  mobil: 'mbl',
  bus: 'bus',
  truk: 'trk',
  sepeda: 'spd',
  becak: 'bck',
  bentor: 'btr',
};

/** Singkatan jenis untuk chip; kelas tak dikenal = 4 huruf pertama (huruf kecil). */
export function singkatJenis(kelas: string): string {
  const k = (kelas ?? '').trim().toLowerCase();
  if (!k) return '?';
  return SINGKATAN[k] ?? k.slice(0, 4);
}

export const LABEL_LEBAR_MIN_PX = 20;
export const LABEL_MAKS = 40;
export const LABEL_FONT_PX = 10;
const LABEL_PAD_X = 3;
const LABEL_TINGGI = 13;
/** Perkiraan lebar satu huruf pada font 10 px (untuk pemeriksaan tabrakan dan lebar chip). */
const LEBAR_HURUF = 5.6;

export interface ChipLabel {
  teks: string;
  x: number;
  y: number;
  w: number;
  h: number;
  warna: string;
  /** Keburaman chip (mengikuti kotaknya yang memudar). */
  alpha: number;
}

type Rect = { x: number; y: number; w: number; h: number };

const beririsan = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function ukuranChip(teks: string): { w: number; h: number } {
  return { w: Math.ceil(teks.length * LEBAR_HURUF + LABEL_PAD_X * 2), h: LABEL_TINGGI };
}

/**
 * Pilih dan tempatkan chip label. `kotak` sudah dalam piksel layar (x, y, w, h). Aturan: lewati kotak
 * `tersembunyi` (terkunci) dan yang lebarnya < `LABEL_LEBAR_MIN_PX`; kotak lebih lebar didahulukan; chip di atas
 * kotak (bila tidak muat, di dalam sudut kiri atas) dan dijepit ke area; lewati chip yang bertumpuk dengan chip
 * yang sudah ditempatkan; paling banyak `maks` chip.
 */
export function susunLabel(
  kotak: ReadonlyArray<{
    r: Rect;
    kelas: string;
    warna: string;
    tersembunyi?: boolean;
    /** Pemecah seri urutan (id pelacak) supaya pilihan stabil antarframe. */
    id?: number;
    alpha?: number;
  }>,
  area: { w: number; h: number },
  maks = LABEL_MAKS,
): ChipLabel[] {
  const urut = kotak
    .filter((k) => !k.tersembunyi && k.r.w >= LABEL_LEBAR_MIN_PX)
    .sort((a, b) => b.r.w - a.r.w || (a.id ?? 0) - (b.id ?? 0));
  const hasil: ChipLabel[] = [];
  for (const k of urut) {
    if (hasil.length >= maks) break;
    const teks = singkatJenis(k.kelas);
    const { w, h } = ukuranChip(teks);
    const y = Math.max(0, k.r.y - h); // kotak sebagian keluar tepi atas: jepit ke y=0
    const x = Math.max(0, Math.min(k.r.x, area.w - w));
    if (y + h > area.h) continue;
    const chip = { teks, x, y, w, h, warna: k.warna, alpha: k.alpha ?? 1 };
    if (hasil.some((c) => beririsan(c, chip))) continue;
    hasil.push(chip);
  }
  return hasil;
}
