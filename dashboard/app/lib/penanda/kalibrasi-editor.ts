/**
 * Logika murni editor "Kalibrasi kamera" (T2c): bukan React/Konva, diuji `bun test`. Dipakai `PanelKalibrasi`,
 * `KanvasPenanda`, dan hook `pakai-kalibrasi`.
 */
import {
  type DataKalibrasi,
  galatKalibrasi,
  homografiKalibrasi,
  jarakMeter,
  kalibrasiMungkinBasi,
} from '@server/lalin/kalibrasi';
import type { KonfigKamera } from '@server/lalin/konfig';

export type P = readonly [number, number];

/** 'klik' = mengklik 4 sudut; 'geser' = titik bisa diseret; 'penggaris' = klik dua titik untuk jarak; 'tidak' = diam. */
export type AlatKalibrasi = 'tidak' | 'klik' | 'geser' | 'penggaris';
export type LangkahKisi = 0 | 1 | 10;

export const JUMLAH_TITIK_KALIBRASI = 4;

export const NAMA_SUDUT: readonly string[] = [
  'kiri-dekat',
  'kanan-dekat',
  'kanan-jauh',
  'kiri-jauh',
];

/** Petunjuk urutan sudut (teks UI). */
export const TEKS_URUTAN =
  'Klik empat sudut sebuah persegi panjang di jalan (jalan harus datar), urut: 1 kiri-dekat, 2 kanan-dekat, 3 kanan-jauh, 4 kiri-jauh. Sisi 1-2 = lebar (melintang jalan), sisi 2-3 = panjang (searah jalan). "Dekat" = bagian bawah gambar.';

export const SKEMA_URUTAN = ['4 ------ 3   (jauh)', '|        |', '1 ------ 2   (dekat)'] as const;

export const PERINGATAN_KALIBRASI: readonly string[] = [
  'Jalan harus datar (bukan tanjakan, turunan, atau tikungan tajam di area empat titik).',
  'Hasil bergantung pada empat klik: klik tepat di sudut marka atau benda yang ukurannya Anda tahu.',
  'Kamera bergeser, diputar, atau di-zoom membuat semua angka meter salah tanpa pemberitahuan; kalibrasi ulang.',
  'Batas andal: titik lebih dari 150 m dari persegi acuan atau di atas garis cakrawala tidak diberi meter (antrean sampai sejauh itu saja yang dihitung); makin jauh dari persegi acuan makin besar galatnya.',
  'Gambar video yang rasionya berbeda lebih dari 2% dari gambar acuan membuat kalibrasi dianggap basi (antrean meter kosong).',
  'Kisi dan penggaris hanya memperlihatkan hasil perhitungan, TIDAK membuktikan skala benar: cocokkan dengan benda berukuran diketahui (marka, lebar lajur, mobil).',
];

export interface PilihanPanjang {
  id: string;
  label: string;
  meter: number;
  sumber: string;
}

/**
 * Pilihan cepat panjang (sisi 2-3). Sumber dicatat di label; selalu "asumsi, periksa di lokasi". Lebar lajur SENGAJA
 * tidak diberi angka bawaan (tidak terverifikasi): isi manual.
 */
export const PILIHAN_PANJANG: readonly PilihanPanjang[] = [
  {
    id: 'marka-8',
    label: '1 pasang marka putus-putus = 8 m',
    meter: 8,
    sumber: 'jalan kota < 60 km/jam: 3 m garis + 5 m celah (PM 34/2014)',
  },
  {
    id: 'marka-13',
    label: '1 pasang marka putus-putus = 13 m',
    meter: 13,
    sumber: 'jalan >= 60 km/jam: 5 m garis + 8 m celah (PM 34/2014)',
  },
];

export const CATATAN_ASUMSI = 'asumsi, periksa di lokasi';

/** Baca isian meter (angka atau teks, koma atau titik desimal). Null bila kosong atau bukan angka positif. */
export function bacaMeter(masukan: number | string): number | null {
  if (typeof masukan === 'number') return Number.isFinite(masukan) && masukan > 0 ? masukan : null;
  const t = masukan.trim();
  // Hanya desimal polos (koma atau titik): tolak notasi ilmiah ("1e2"), heksadesimal ("0x10"), tanda, dan spasi.
  if (!/^(\d+([.,]\d+)?|[.,]\d+)$/.test(t)) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export type HasilKalibrasi =
  | { kalibrasi: NonNullable<KonfigKamera['kalibrasi']> }
  | { galat: string };

/** Susun kalibrasi dari titik klik + ukuran, divalidasi dengan pesan Indonesia (belum dikirim ke reducer). */
export function susunKalibrasi(
  titik: readonly P[],
  lebarM: number | null,
  panjangM: number | null,
  ukuranAcuan: { lebar: number; tinggi: number },
): HasilKalibrasi {
  if (lebarM === null || panjangM === null)
    return { galat: 'Isi Lebar (m) dan Panjang (m) dengan angka lebih dari 0 dulu.' };
  const kal: DataKalibrasi = {
    titik: titik.map((p) => [p[0], p[1]] as [number, number]),
    lebarM,
    panjangM,
    ukuranAcuan: { ...ukuranAcuan },
  };
  const g = galatKalibrasi(kal, ukuranAcuan)[0];
  if (g) return { galat: g.pesan };
  return {
    kalibrasi: {
      titik: kal.titik.map((p) => [p[0], p[1]] as [number, number]),
      lebarM,
      panjangM,
      ukuranAcuan: { ...ukuranAcuan },
    },
  };
}

/** Kalibrasi baru dengan titik ke-`indeks` dipindah ke `ke` (norm, dijepit 0..1). */
export function geserTitikKalibrasi(
  kal: NonNullable<KonfigKamera['kalibrasi']>,
  indeks: number,
  ke: P,
): NonNullable<KonfigKamera['kalibrasi']> {
  const j = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
  return {
    ...kal,
    titik: kal.titik.map((p, i) => (i === indeks ? [j(ke[0]), j(ke[1])] : [p[0], p[1]])),
  };
}

/** Indeks titik kalibrasi terdekat (piksel layar) dalam `toleransi`, atau -1. `keLayar` mengubah norm -> layar. */
export function titikKalibrasiTerdekat(
  titik: readonly P[],
  keLayar: (p: P) => [number, number],
  layar: [number, number],
  toleransi: number,
): number {
  let terbaik = -1;
  let jarakTerbaik = toleransi;
  titik.forEach((p, i) => {
    const [x, y] = keLayar(p);
    const d = Math.hypot(x - layar[0], y - layar[1]);
    if (d <= jarakTerbaik) {
      jarakTerbaik = d;
      terbaik = i;
    }
  });
  return terbaik;
}

/** Jarak tanah (m) antara dua klik penggaris (norm), atau null bila tak ada kalibrasi atau titik tak punya meter. */
export function jarakPenggaris(
  kal: DataKalibrasi | null | undefined,
  ukuran: { lebar: number; tinggi: number },
  p: P,
  q: P,
): number | null {
  const h = homografiKalibrasi(kal, ukuran);
  if (!h) return null;
  return jarakMeter(
    h,
    [p[0] * ukuran.lebar, p[1] * ukuran.tinggi],
    [q[0] * ukuran.lebar, q[1] * ukuran.tinggi],
  );
}

export function teksJarak(m: number | null): string {
  return m === null
    ? 'tidak ada meter (di atas cakrawala)'
    : `${m.toLocaleString('id-ID', { maximumFractionDigits: m < 10 ? 2 : 1 })} m`;
}

export function kalibrasiBasi(konfig: KonfigKamera): boolean {
  return !!konfig.kalibrasi && kalibrasiMungkinBasi(konfig.kalibrasi, konfig.ukuranAcuan);
}

/** Petunjuk status untuk alat aktif (aria-live dan teks di atas kanvas). */
export function petunjukKalibrasi(
  alat: AlatKalibrasi,
  jumlahTitik: number,
  penggaris: number,
): string {
  if (alat === 'klik')
    return jumlahTitik < JUMLAH_TITIK_KALIBRASI
      ? `Kalibrasi: klik sudut ${jumlahTitik + 1} dari 4 (${NAMA_SUDUT[jumlahTitik]}). Esc membatalkan.`
      : 'Kalibrasi: empat titik sudah diklik.';
  if (alat === 'geser')
    return 'Kalibrasi: seret titik bernomor untuk menyesuaikan. Tombol "Selesai" menutup alat.';
  if (alat === 'penggaris')
    return penggaris === 0
      ? 'Penggaris: klik titik pertama di jalan.'
      : penggaris === 1
        ? 'Penggaris: klik titik kedua.'
        : 'Penggaris: klik lagi untuk mengukur ulang.';
  return '';
}
