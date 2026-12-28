/**
 * Klien dan pembantu murni tampilan pola per jam (Tahap 5): panggilan `GET /api/app/simpang/:id/pola`, teks jam,
 * skala batang, warna frekuensi macet. Tipe dari server dipakai sebagai tipe saja (tanpa kode server di browser).
 */
import type { JamKomposisi, JamMacet, JamProfil, PolaSimpang } from '@server/analisis/pola';
import { type Arah, GalatApp, NAMA_ARAH } from './api';

export type { JamKomposisi, JamMacet, JamProfil, PolaSimpang };

export const PILIHAN_HARI = [7, 14, 30] as const;
export type HariPola = (typeof PILIHAN_HARI)[number];

export async function ambilPola(
  simpangId: string,
  hari: HariPola,
  kaki: string | null,
  sinyal?: AbortSignal,
): Promise<PolaSimpang> {
  const q = new URLSearchParams({ hari: String(hari) });
  if (kaki) q.set('kaki', kaki);
  const res = await fetch(`/api/app/simpang/${encodeURIComponent(simpangId)}/pola?${q}`, {
    credentials: 'same-origin',
    cache: 'no-store',
    signal: sinyal,
  });
  if (!res.ok) {
    let kode = 'GALAT';
    try {
      const b = (await res.json()) as { code?: string };
      if (typeof b.code === 'string') kode = b.code;
    } catch {}
    throw new GalatApp(res.status, kode, 'Permintaan gagal.');
  }
  return (await res.json()) as PolaSimpang;
}

export const dua = (n: number) => String(n).padStart(2, '0');
/** "08 sampai 09" untuk jam 8. */
export const rentangJam = (jam: number) => `${dua(jam)} sampai ${dua((jam + 1) % 24)}`;

const fmt = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
export const angka = (n: number | null | undefined) =>
  n === null || n === undefined ? '-' : fmt.format(n);
export const persenTeks = (f: number | null | undefined) =>
  f === null || f === undefined ? '-' : `${fmt.format(Math.round(f * 1000) / 10)}%`;

/** Label kaki di pilihan: arah (Utara...) atau nama kamera. */
export function labelKaki(k: {
  arah: string | null;
  nama: string | null;
  kameraId: string;
}): string {
  if (k.arah && k.arah in NAMA_ARAH) return NAMA_ARAH[k.arah as Arah];
  return k.nama ?? k.kameraId;
}

/** Tinggi batang 0..1 dari nilai terhadap maksimum (maks <= 0 = 0). */
export function skala(nilai: number | null, maks: number): number {
  if (nilai === null || !(maks > 0)) return 0;
  return Math.min(1, Math.max(0, nilai / maks));
}

/** Keburaman sel strip macet: 0.15 (jarang) sampai 1 (selalu). */
export function opasitasFrekuensi(f: number): number {
  return Math.round((0.15 + 0.85 * Math.min(1, Math.max(0, f))) * 100) / 100;
}

export const WARNA_JENIS: Record<string, string> = {
  motor: 'var(--mantine-color-blue-6)',
  mobil: 'var(--mantine-color-teal-6)',
  bus: 'var(--mantine-color-orange-6)',
  truk: 'var(--mantine-color-grape-6)',
  lain: 'var(--mantine-color-gray-6)',
};
export const NAMA_JENIS: Record<string, string> = {
  motor: 'Motor',
  mobil: 'Mobil',
  bus: 'Bus',
  truk: 'Truk',
  lain: 'Lain',
};

/** Teks galat pola yang ramah. */
export function teksGalatPola(e: unknown): string {
  if (e instanceof GalatApp && e.status === 404) return 'Simpang tidak ditemukan.';
  if (e instanceof GalatApp && e.status === 401) return 'Sesi berakhir, masuk lagi.';
  if (e instanceof GalatApp && e.status === 429)
    return 'Terlalu sering. Tunggu sebentar lalu coba lagi.';
  return 'Gagal memuat pola. Coba lagi.';
}

export const URUTAN_JENIS = ['motor', 'mobil', 'bus', 'truk', 'lain'] as const;

/** Jam padat = arus di atas 75% dari jam tersibuk (di antara jam yang datanya lengkap). */
export const AMBANG_PADAT = 0.75;
/** Pola per jam baru ditampilkan bila minimal sekian jam berdata lengkap dan sekian hari (sama dengan server). */
export const JAM_LENGKAP_MIN = 6;
export const HARI_POLA_MIN = 2;
/** Bila sekian jam atau lebih "padat" (atau semua jam lengkap), arus dianggap merata. */
export const JAM_PADAT_MERATA = 20;

/**
 * Batas atas sumbu Y yang "bagus" >= maks (setengahnya juga bulat); 0 bila maks <= 0. Di bawah 20 = bilangan genap
 * terdekat; selebihnya 1, 1,2, 1,6, 2, 3, 4, 5, 6, 8 x pangkat 10.
 */
export function batasSumbu(maks: number): number {
  if (!(maks > 0)) return 0;
  if (maks <= 20) return Math.max(2, Math.ceil(maks / 2) * 2);
  const pangkat = 10 ** Math.floor(Math.log10(maks));
  const r = maks / pangkat;
  const langkah = [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10].find((l) => r <= l + 1e-9) ?? 10;
  return Math.round(langkah * pangkat * 100) / 100;
}

export interface AnalisisPola {
  /** Cukup data untuk grafik dan kalimat ringkasan. */
  cukup: boolean;
  /** Per jam 0-23: true bila jam padat (hanya jam berdata lengkap). */
  padat: boolean[];
  /** Jam yang datanya lengkap dari semua kaki. */
  jamLengkap: number;
  /** Jam berdata tetapi hanya dari sebagian kaki (tidak digambar sebagai batang). */
  jamSebagian: number;
  kalimat: string | null;
  alasan: string | null;
}

/** "07–08" untuk jam awal 7 dan akhir 8 (eksklusif, modulo 24). */
const teksJendelaJam = (dari: number, sampai: number) => `${dua(dari)}–${dua(sampai % 24)}`;

/**
 * Ringkasan murni dari profil: jam padat (ambang relatif), kalimat satu baris, atau alasan data belum cukup.
 * Jam sebagian kaki (mode gabungan) tidak ikut dihitung karena angkanya lebih rendah dari arus sebenarnya.
 */
export function analisisPola(
  profil: readonly JamProfil[],
  hariBerdata: number,
  zona = '',
): AnalisisPola {
  const padat: boolean[] = Array.from({ length: 24 }, () => false);
  const lengkap = profil.filter((p) => p.arus !== null && p.penuh);
  const jamSebagian = profil.filter((p) => p.arus !== null && !p.penuh).length;
  const dasar = { padat, jamLengkap: lengkap.length, jamSebagian };
  if (lengkap.length < JAM_LENGKAP_MIN || hariBerdata < HARI_POLA_MIN) {
    const alasan =
      lengkap.length === 0 && hariBerdata === 0
        ? 'Belum ada data. Pola per jam muncul setelah live menyala beberapa hari.'
        : `Data belum cukup untuk pola per jam: baru ${lengkap.length} jam berdata lengkap dari ${hariBerdata} hari (butuh minimal ${JAM_LENGKAP_MIN} jam dan ${HARI_POLA_MIN} hari).`;
    return { ...dasar, cukup: false, kalimat: null, alasan };
  }
  const nilai = lengkap.map((p) => p.arus as number);
  const maks = Math.max(...nilai);
  if (!(maks > 0))
    return {
      ...dasar,
      cukup: false,
      kalimat: null,
      alasan: 'Belum ada kendaraan tercatat pada jam-jam ini.',
    };
  const rata = nilai.reduce((s, x) => s + x, 0) / nilai.length;
  const rataTeks = angka(Math.round(rata));
  for (const p of lengkap) padat[p.jam] = (p.arus as number) > maks * AMBANG_PADAT;
  const jumlahPadat = padat.filter(Boolean).length;
  // Hampir semua jam "padat" = arus merata: tidak ada puncak yang berarti, jangan beri warna padat.
  if (jumlahPadat >= JAM_PADAT_MERATA || jumlahPadat === lengkap.length) {
    padat.fill(false);
    return {
      ...dasar,
      cukup: true,
      kalimat: `Arus merata sepanjang hari (sekitar ${rataTeks} kend/jam).`,
      alasan: null,
    };
  }
  const jendela: Array<{ dari: number; sampai: number; puncak: number }> = [];
  for (const p of lengkap) {
    if (!padat[p.jam]) continue;
    const arus = p.arus as number;
    const akhir = jendela[jendela.length - 1];
    if (akhir && akhir.sampai === p.jam) {
      akhir.sampai = p.jam + 1;
      akhir.puncak = Math.max(akhir.puncak, arus);
    } else jendela.push({ dari: p.jam, sampai: p.jam + 1, puncak: arus });
  }
  // Jendela yang melewati tengah malam (jam 23 dan 00) digabung jadi satu.
  const awal = jendela[0];
  const akhirJ = jendela[jendela.length - 1];
  if (jendela.length > 1 && awal && akhirJ && awal.dari === 0 && akhirJ.sampai === 24) {
    akhirJ.sampai = awal.sampai;
    akhirJ.puncak = Math.max(akhirJ.puncak, awal.puncak);
    jendela.shift();
  }
  const dipilih = [...jendela]
    .sort((a, b) => b.puncak - a.puncak)
    .slice(0, 2)
    .sort((a, b) => a.dari - b.dari)
    .map((w) => teksJendelaJam(w.dari, w.sampai));
  const zonaTeks = zona ? ` ${zona}` : '';
  return {
    ...dasar,
    cukup: true,
    kalimat: `Paling padat jam ${dipilih.join(' dan ')}${zonaTeks}, rata-rata ${rataTeks} kend/jam.`,
    alasan: null,
  };
}
