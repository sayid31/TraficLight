/**
 * Ringkasan pantau per simpang dan per kaki (S5 plan simpang). LOGIKA MURNI: tanpa DB, jaringan, atau jam global
 * (waktu disuntik lewat `sekarang`). Pemuat data ada di `muat-pantau.ts`.
 *
 * Semua angka adalah "hitungan mesin" (YOLO, belum dikoreksi). Definisi di bawah EKSPERIMENTAL (belum disepakati
 * pemilik, plan analisis pertanyaan 2) dan bisa diganti lewat env `PANTAU_AMBANG_*` / `PANTAU_MENIT_*`:
 *  - Indeks kemacetan 0-100 per kaki = persen pita antrean (dari kotak; cadangan: dari latar), rata-rata 30 detik
 *    terakhir. Rasio keluar/masuk dilaporkan terpisah, TIDAK masuk indeks (hitungan garis rawan bias).
 *  - Tingkat sesaat: lancar < padat < macet < macet parah menurut ambang indeks.
 *  - "Macet" hanya bila indeks >= ambang macet berturut-turut >= `menitMacet` menit (dari `sampel_menit`); bila
 *    belum selama itu tingkatnya "padat". "Macet parah" = indeks >= ambang parah, atau macet >= `menitParah`.
 *  - Bobot PCU = PLACEHOLDER (mobil 1, motor 0,25, bus 1,2, truk 1,3), bukan nilai resmi.
 */
import { PCU_PLACEHOLDER } from '../lalin/mesin';
import { bacaJenis } from '../sampel/jenis';
import type { HasilTingkat } from './tingkat';

export type Tingkat = 'lancar' | 'padat' | 'macet' | 'macet-parah';

export interface Ambang {
  padat: number;
  macet: number;
  parah: number;
  menitMacet: number;
  menitParah: number;
}
export const AMBANG_BAWAAN: Readonly<Ambang> = {
  padat: 30,
  macet: 50,
  parah: 75,
  menitMacet: 3,
  menitParah: 10,
};

/** Baca env; nilai tak sah atau urutan tak naik (padat < macet < parah) = seluruhnya kembali ke bawaan. */
export function bacaAmbang(env: Record<string, string | undefined> = process.env): Ambang {
  const angka = (k: string, d: number, min: number, maks: number) => {
    const v = env[k];
    if (v === undefined || v.trim() === '') return d;
    const n = Number(v);
    return Number.isFinite(n) && n >= min && n <= maks ? n : Number.NaN;
  };
  const a: Ambang = {
    padat: angka('PANTAU_AMBANG_PADAT', AMBANG_BAWAAN.padat, 0, 100),
    macet: angka('PANTAU_AMBANG_MACET', AMBANG_BAWAAN.macet, 0, 100),
    parah: angka('PANTAU_AMBANG_PARAH', AMBANG_BAWAAN.parah, 0, 100),
    menitMacet: angka('PANTAU_MENIT_MACET', AMBANG_BAWAAN.menitMacet, 1, 120),
    menitParah: angka('PANTAU_MENIT_PARAH', AMBANG_BAWAAN.menitParah, 1, 240),
  };
  const sah =
    Object.values(a).every(Number.isFinite) &&
    a.padat < a.macet &&
    a.macet < a.parah &&
    a.menitMacet <= a.menitParah;
  return sah ? a : { ...AMBANG_BAWAAN };
}

/** Jendela dan batas (ms). */
export const JENDELA_ARUS_MS = 15 * 60_000;
export const JENDELA_KOMPOSISI_MS = 5 * 60_000;
export const JENDELA_INDEKS_MS = 30_000;
export const JENDELA_MENIT_MS = 60 * 60_000;
/** Minimal rentang data (ms) sebelum arus diproyeksikan ke per jam. */
export const RENTANG_ARUS_MIN_MS = 60_000;
/** Sampel terakhir lebih tua dari ini = data basi. */
export const AMBANG_BASI_MS = 30_000;
/** Celah antar menit berurutan yang memutus episode macet. */
export const CELAH_MENIT_MS = 2 * 60_000;
/** Selang sampel `sampel_detik` yang diharapkan, dan selang terbesar yang masih dianggap tanpa celah. */
export const INTERVAL_SAMPEL_MS = 1000;
export const CELAH_DETIK_MS = 5000;

export interface SampelDetikMin {
  waktu: number;
  antreanPersen: number | null;
  antreanKotak: number | null;
  totalDiZona: number;
  perKelas: Record<string, number>;
  masuk: number;
  keluar: number;
  antreanIo: number | null;
  /** Masuk/keluar per jenis (selisih per detik) dan masuk lewat sisi (A1); null/tidak ada = data lama. */
  masukJenis?: Record<string, number> | null;
  keluarJenis?: Record<string, number> | null;
  masukSisi?: number | null;
}
export interface SampelMenitMin {
  waktu: number;
  antreanRata: number | null;
  antreanKotakRata: number | null;
}
export interface TotalJamIni {
  masuk: number;
  keluar: number;
  /** waktu sampel pertama dan terakhir sejak awal jam. */
  pertama: number;
  terakhir: number;
}
export interface LiveKaki {
  /** Simpang ini sedang live dan kamera ini ada di sesi. */
  disesi: boolean;
  /** Sesi kamera berjalan (tidak berhenti/gagal). */
  hidup: boolean;
  keadaan: string | null;
  fps: number | null;
  galatKode: string | null;
}
export interface MasukanKaki {
  arah: string | null;
  kameraId: string;
  nama: string | null;
  live: LiveKaki;
  /** Urut waktu naik, jendela JENDELA_ARUS_MS terakhir sebelum `sekarang`. */
  detik: readonly SampelDetikMin[];
  /** Urut waktu naik, JENDELA_MENIT_MS terakhir. */
  menit: readonly SampelMenitMin[];
  jamIni: TotalJamIni | null;
  /** Hasil tingkat macet terakhir dari live (T3), bila ada. Belum disimpan ke DB (migrasi ditunda). */
  tingkatMacet?: HasilTingkat | null;
}

/** Kaki basi (live mati atau sampel lama) tidak boleh menampilkan tingkat: `tidak-dinilai` (data-basi), bukan `lancar`. */
export function tingkatUntukRingkasan(h: HasilTingkat, basi: boolean): HasilTingkat {
  return basi && h.status === 'dinilai'
    ? { ...h, status: 'tidak-dinilai', tingkat: null, alasan: 'data-basi' }
    : h;
}

const bulat1 = (n: number) => Math.round(n * 10) / 10;
const jepit = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
const rata = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** Persen antrean utama sebuah sampel: kotak, cadangan latar. */
function persenSampel(s: { antreanKotak: number | null; antreanPersen: number | null }): {
  persen: number;
  sumber: 'kotak' | 'latar';
} | null {
  if (s.antreanKotak !== null && Number.isFinite(s.antreanKotak))
    return { persen: s.antreanKotak, sumber: 'kotak' };
  if (s.antreanPersen !== null && Number.isFinite(s.antreanPersen))
    return { persen: s.antreanPersen, sumber: 'latar' };
  return null;
}

/**
 * Indeks (persen pita) sebuah baris menit: rata-rata kotak, cadangan latar; null bila tidak ada angka sah.
 * Dipakai bersama oleh ringkasan pantau (`lamaMacetMenit`) dan analisis pola (`server/analisis/pola.ts`).
 */
export function indeksMenit(m: {
  antreanKotakRata: number | null;
  antreanRata: number | null;
}): number | null {
  const p = m.antreanKotakRata ?? m.antreanRata;
  return p !== null && Number.isFinite(p) ? p : null;
}

export function tingkatSesaat(indeks: number, a: Ambang): Tingkat {
  if (indeks >= a.macet) return indeks >= a.parah ? 'macet-parah' : 'macet';
  return indeks >= a.padat ? 'padat' : 'lancar';
}

/**
 * Menit berturut-turut (sampai data menit terakhir) dengan indeks >= ambang macet. Celah > 2 menit memutus.
 * 0 bila menit terakhir di bawah ambang atau tidak ada data.
 */
export function lamaMacetMenit(
  menit: readonly SampelMenitMin[],
  ambangMacet: number,
  sekarang?: number,
): number {
  let n = 0;
  let sebelum: number | null = null;
  // Baris menit terakhir terlalu tua (mis. live baru menyala lagi) = episode lama tidak ikut.
  const akhir = menit[menit.length - 1];
  if (sekarang !== undefined && akhir && sekarang - akhir.waktu > CELAH_MENIT_MS + 60_000) return 0;
  for (let i = menit.length - 1; i >= 0; i--) {
    const m = menit[i] as SampelMenitMin;
    const p = indeksMenit(m);
    if (p === null || p < ambangMacet) break;
    if (sebelum !== null && sebelum - m.waktu > CELAH_MENIT_MS) break;
    n++;
    sebelum = m.waktu;
  }
  return n;
}

/** Tingkat akhir dengan aturan durasi (lihat kepala berkas). */
export function tingkatAkhir(indeks: number, lamaMenit: number, a: Ambang): Tingkat {
  const sesaat = tingkatSesaat(indeks, a);
  if (sesaat === 'lancar' || sesaat === 'padat') return sesaat;
  if (lamaMenit < a.menitMacet) return 'padat';
  return sesaat === 'macet-parah' || lamaMenit >= a.menitParah ? 'macet-parah' : 'macet';
}

export interface Komposisi {
  /** Rata-rata kendaraan sesaat di zona per jenis (bukan jumlah melintas). */
  rataDiZona: Record<string, number>;
  /** Bagian per jenis, jumlah = 1. */
  bagian: Record<string, number>;
  jumlahSampel: number;
}

/** perKelas aman: string JSON rusak, null, array, atau nilai bukan angka positif diabaikan. */
export function petaKelas(mentah: unknown): Record<string, number> {
  let o = mentah;
  if (typeof o === 'string') {
    try {
      o = JSON.parse(o);
    } catch {
      return {};
    }
  }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
  const h: Record<string, number> = {};
  for (const [k, v] of Object.entries(o as Record<string, unknown>))
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) h[k] = v;
  return h;
}

export function hitungKomposisi(detik: readonly SampelDetikMin[]): Komposisi | null {
  const jumlah: Record<string, number> = {};
  for (const s of detik)
    for (const [k, v] of Object.entries(petaKelas(s.perKelas))) jumlah[k] = (jumlah[k] ?? 0) + v;
  const total = Object.values(jumlah).reduce((a, b) => a + b, 0);
  if (!detik.length || total <= 0) return null;
  const rataDiZona: Record<string, number> = {};
  const bagian: Record<string, number> = {};
  for (const [k, v] of Object.entries(jumlah)) {
    rataDiZona[k] = Math.round((v / detik.length) * 100) / 100;
    bagian[k] = Math.round((v / total) * 1000) / 1000;
  }
  return { rataDiZona, bagian, jumlahSampel: detik.length };
}

/** Bobot PCU rata-rata per kendaraan menurut komposisi; jenis tak dikenal = 1. PLACEHOLDER. */
export function bobotPcuRata(bagian: Record<string, number>): number {
  let s = 0;
  for (const [k, f] of Object.entries(bagian)) s += f * (PCU_PLACEHOLDER[k] ?? 1);
  return s;
}

export const ALASAN = {
  tanpaData: 'Belum ada data terekam untuk kamera ini.',
  basi: 'Data basi (live tidak berjalan atau sampel terakhir sudah lama).',
  celah:
    'Rekaman sempat putus di jendela ini; arus dihitung hanya dari bagian yang berdata (perkiraan kasar).',
  rentangPendek: 'Data baru terkumpul kurang dari 1 menit; belum cukup untuk diproyeksikan.',
  tanpaAntrean: 'Kamera ini belum punya zona antrean/penanda, jadi indeks tidak bisa dihitung.',
  tanpaKomposisi: 'Belum ada kendaraan terdeteksi di zona pada 5 menit terakhir.',
  masukPerJenis:
    'Belum ada data masuk per jenis di jendela ini (data lama sebelum A1, atau kamera tanpa penanda); komposisi di atas hanya kendaraan sesaat di zona.',
} as const;

export interface ArusPerJenis {
  /** Jumlah masuk/keluar per jenis di jendela (hanya baris yang berdata jenis). */
  jumlah: Record<string, number>;
  keluar: Record<string, number>;
  /** Bagian masuk per jenis, jumlah = 1. */
  bagian: Record<string, number>;
  /** Kendaraan/jam per jenis, diproyeksikan dari rentang jendela yang sama dengan arus. */
  perJam: Record<string, number>;
  /** Masuk lewat sisi zona di jendela (terpisah dari masuk garis); null = tidak direkam. */
  masukSisi: number | null;
  /** 'penuh' = semua baris jendela berdata jenis; 'sebagian' = sebagian baris data lama (null). */
  cakupan: 'penuh' | 'sebagian';
}

/** Jumlahkan masuk/keluar per jenis dari baris detik yang berdata jenis; null bila tidak ada satu pun. */
export function hitungArusPerJenis(
  detik: readonly SampelDetikMin[],
  rentangMs: number,
): ArusPerJenis | null {
  const jumlah: Record<string, number> = {};
  const keluar: Record<string, number> = {};
  let ada = 0;
  let sisi: number | null = null;
  for (const s of detik) {
    const m = bacaJenis(s.masukJenis);
    const k = bacaJenis(s.keluarJenis);
    if (m || k) ada++;
    for (const [j, v] of Object.entries(m ?? {})) jumlah[j] = (jumlah[j] ?? 0) + v;
    for (const [j, v] of Object.entries(k ?? {})) keluar[j] = (keluar[j] ?? 0) + v;
    if (typeof s.masukSisi === 'number' && Number.isFinite(s.masukSisi))
      sisi = (sisi ?? 0) + s.masukSisi;
  }
  if (!ada) return null;
  const total = Object.values(jumlah).reduce((a, b) => a + b, 0);
  const bagian: Record<string, number> = {};
  const perJam: Record<string, number> = {};
  for (const [j, v] of Object.entries(jumlah)) {
    bagian[j] = total > 0 ? Math.round((v / total) * 1000) / 1000 : 0;
    perJam[j] = Math.round((v * 3_600_000) / rentangMs);
  }
  return {
    jumlah,
    keluar,
    bagian,
    perJam,
    masukSisi: sisi,
    cakupan: ada === detik.length ? 'penuh' : 'sebagian',
  };
}

export interface RingkasanKaki {
  arah: string | null;
  kameraId: string;
  nama: string | null;
  live: LiveKaki & { basi: boolean };
  /** epoch ms sampel terakhir; null = tidak ada data. */
  waktuData: number | null;
  usiaDetik: number | null;
  /** Data basi = live kaki ini tidak hidup ATAU sampel terakhir lebih tua dari AMBANG_BASI_MS ATAU tanpa data. */
  basi: boolean;
  /** Tingkat macet EKSPERIMENTAL (T3); ada bila `MasukanKaki.tingkatMacet` diberikan. Kaki basi = `tidak-dinilai`. */
  tingkatMacet?: HasilTingkat;
  arus: {
    /** Kendaraan masuk per jam, diproyeksikan dari jendela terakhir (hitungan mesin). */
    kendaraanPerJam: number | null;
    /**
     * PCU/jam = kendaraan/jam x bobot PCU rata-rata menurut komposisi MASUK per jenis (A1) bila ada
     * (`sumberPcu` 'per-jenis'); selain itu perkiraan dari komposisi kendaraan di zona ('perkiraan-zona').
     * Bobot PLACEHOLDER.
     */
    pcuPerJam: number | null;
    sumberPcu: 'per-jenis' | 'perkiraan-zona' | null;
    keluarPerJam: number | null;
    /** keluar/masuk pada jendela yang sama; null bila masuk terlalu sedikit (< 5). */
    rasioKeluarMasuk: number | null;
    jendelaDetik: number | null;
    /** Masuk sejak awal jam ini (hitungan mesin, hanya selagi live merekam). */
    totalJamIni: number | null;
    /** Rentang rekaman jam ini dalam menit; < menit yang berlalu bila live baru menyala atau sempat putus. */
    cakupanJamIniMenit: number | null;
    /** Ada putus rekaman (> 5 detik) di jendela; durasi dihitung hanya dari bagian berdata. */
    adaCelah: boolean;
    celahDetik: number;
    alasan: string | null;
  };
  komposisi: {
    dasar: 'kendaraan-sesaat-di-zona';
    jendelaDetik: number;
    data: Komposisi | null;
    alasan: string | null;
    /** Masuk per jenis (melintas garis, jendela arus); null + alasan bila belum ada data jenis. */
    masukPerJenis: ArusPerJenis | null;
    alasanMasukPerJenis: string | null;
  };
  antrean: {
    /** Persen pita (bukan meter), dari kotak; cadangan dari latar. */
    persen: number | null;
    sumber: 'kotak' | 'latar' | null;
    persenLatar: number | null;
    antreanIo: number | null;
    totalDiZona: number | null;
  };
  indeks: {
    nilai: number | null;
    tingkat: Tingkat | null;
    tingkatSesaat: Tingkat | null;
    lamaMacetMenit: number | null;
    alasan: string | null;
  };
}

export function ringkasKaki(m: MasukanKaki, sekarang: number, a: Ambang): RingkasanKaki {
  const detik = m.detik.filter((s) => s.waktu <= sekarang && s.waktu > sekarang - JENDELA_ARUS_MS);
  const terakhir = detik.length ? (detik[detik.length - 1] as SampelDetikMin) : null;
  const menitTerakhir = m.menit.length ? (m.menit[m.menit.length - 1] as SampelMenitMin) : null;
  const waktuData = terakhir?.waktu ?? menitTerakhir?.waktu ?? null;
  const usia = waktuData === null ? null : Math.max(0, sekarang - waktuData);
  const basi = !m.live.hidup || usia === null || usia > AMBANG_BASI_MS;

  // Komposisi (5 menit).
  const dKomp = detik.filter((s) => s.waktu > sekarang - JENDELA_KOMPOSISI_MS);
  const komp = hitungKomposisi(dKomp);

  // Arus.
  let kendaraanPerJam: number | null = null;
  let keluarPerJam: number | null = null;
  let rasio: number | null = null;
  let pcuPerJam: number | null = null;
  let sumberPcu: 'per-jenis' | 'perkiraan-zona' | null = null;
  let perJenis: ArusPerJenis | null = null;
  let jendela: number | null = null;
  let alasanArus: string | null = null;
  let adaCelah = false;
  let celahMs = 0;
  if (!terakhir) alasanArus = ALASAN.tanpaData;
  else if (basi) alasanArus = ALASAN.basi;
  else {
    // Durasi = waktu yang BENAR-BERDATA: tiap sampel mewakili satu selang; selang antar sampel > CELAH_DETIK_MS
    // (rekaman putus) tidak dihitung.
    let rentang = INTERVAL_SAMPEL_MS;
    for (let i = 1; i < detik.length; i++) {
      const d = (detik[i] as SampelDetikMin).waktu - (detik[i - 1] as SampelDetikMin).waktu;
      if (d > CELAH_DETIK_MS) {
        adaCelah = true;
        celahMs += d;
        rentang += INTERVAL_SAMPEL_MS; // potongan baru mewakili satu selang sendiri
      } else rentang += d;
    }
    if (rentang < RENTANG_ARUS_MIN_MS) alasanArus = ALASAN.rentangPendek;
    else {
      jendela = Math.round(rentang / 1000);
      const masuk = detik.reduce((s, x) => s + x.masuk, 0);
      const keluar = detik.reduce((s, x) => s + x.keluar, 0);
      kendaraanPerJam = Math.round((masuk * 3_600_000) / rentang);
      keluarPerJam = Math.round((keluar * 3_600_000) / rentang);
      rasio = masuk >= 5 ? Math.round((keluar / masuk) * 100) / 100 : null;
      perJenis = hitungArusPerJenis(detik, rentang);
      if (perJenis?.cakupan === 'sebagian') {
        // Data lama + baru: kend/jam per jenis = bagian x kend/jam total (bukan jumlah / rentang penuh).
        for (const j of Object.keys(perJenis.jumlah))
          perJenis.perJam[j] = Math.round((perJenis.bagian[j] ?? 0) * kendaraanPerJam);
      }
      const dariJenis =
        perJenis && perJenis.cakupan === 'penuh' && Object.keys(perJenis.jumlah).length > 0;
      if (perJenis && dariJenis) {
        pcuPerJam = Math.round(kendaraanPerJam * bobotPcuRata(perJenis.bagian));
        sumberPcu = 'per-jenis';
      } else if (perJenis && perJenis.cakupan === 'penuh' && kendaraanPerJam === 0) {
        pcuPerJam = 0; // direkam, tidak ada yang masuk
        sumberPcu = 'per-jenis';
      } else if (komp) {
        pcuPerJam = Math.round(kendaraanPerJam * bobotPcuRata(komp.bagian));
        sumberPcu = 'perkiraan-zona';
      }
    }
  }

  // Antrean dan indeks.
  const akhir = terakhir ? persenSampel(terakhir) : null;
  const dIndeks = detik
    .filter((s) => s.waktu > sekarang - JENDELA_INDEKS_MS)
    .map((s) => persenSampel(s)?.persen)
    .filter((x): x is number => x !== undefined);
  const nilaiMenit = menitTerakhir?.antreanKotakRata ?? menitTerakhir?.antreanRata ?? null;
  let indeksNilai: number | null = null;
  if (!basi) {
    const r = rata(dIndeks);
    if (r !== null) indeksNilai = r;
    else if (akhir) indeksNilai = akhir.persen;
  } else if (akhir)
    indeksNilai = akhir.persen; // basi: nilai terakhir tetap ditampilkan, ditandai basi
  else if (nilaiMenit !== null) indeksNilai = nilaiMenit;
  if (indeksNilai !== null) indeksNilai = bulat1(jepit(indeksNilai, 0, 100));

  let lama: number | null = null;
  let tingkat: Tingkat | null = null;
  let sesaat: Tingkat | null = null;
  let alasanIdx: string | null = null;
  if (indeksNilai === null)
    alasanIdx = terakhir || menitTerakhir ? ALASAN.tanpaAntrean : ALASAN.tanpaData;
  else {
    sesaat = tingkatSesaat(indeksNilai, a);
    // Episode macet berjalan hanya bermakna bila data masih terkini dan indeks sekarang memang macet.
    lama =
      basi || indeksNilai < a.macet ? 0 : Math.max(1, lamaMacetMenit(m.menit, a.macet, sekarang));
    tingkat = tingkatAkhir(indeksNilai, lama, a);
    if (basi) alasanIdx = ALASAN.basi;
  }

  return {
    arah: m.arah,
    kameraId: m.kameraId,
    nama: m.nama,
    live: { ...m.live, basi },
    waktuData,
    usiaDetik: usia === null ? null : Math.round(usia / 1000),
    basi,
    ...(m.tingkatMacet ? { tingkatMacet: tingkatUntukRingkasan(m.tingkatMacet, basi) } : {}),
    arus: {
      kendaraanPerJam,
      pcuPerJam,
      sumberPcu,
      keluarPerJam,
      rasioKeluarMasuk: rasio,
      jendelaDetik: jendela,
      totalJamIni: m.jamIni ? m.jamIni.masuk : null,
      cakupanJamIniMenit: m.jamIni
        ? Math.round((m.jamIni.terakhir - m.jamIni.pertama) / 60_000)
        : null,
      adaCelah,
      celahDetik: Math.round(celahMs / 1000),
      alasan: alasanArus ?? (adaCelah ? ALASAN.celah : null),
    },
    komposisi: {
      dasar: 'kendaraan-sesaat-di-zona',
      jendelaDetik: JENDELA_KOMPOSISI_MS / 1000,
      data: komp,
      alasan: komp ? null : ALASAN.tanpaKomposisi,
      masukPerJenis: perJenis,
      alasanMasukPerJenis: perJenis ? null : ALASAN.masukPerJenis,
    },
    antrean: {
      persen: akhir ? bulat1(akhir.persen) : null,
      sumber: akhir?.sumber ?? null,
      persenLatar: terakhir?.antreanPersen != null ? bulat1(terakhir.antreanPersen) : null,
      antreanIo: terakhir?.antreanIo ?? null,
      totalDiZona: terakhir ? terakhir.totalDiZona : null,
    },
    indeks: {
      nilai: indeksNilai,
      tingkat,
      tingkatSesaat: sesaat,
      lamaMacetMenit: lama,
      alasan: alasanIdx,
    },
  };
}

const URUT_TINGKAT: Tingkat[] = ['lancar', 'padat', 'macet', 'macet-parah'];

export interface StatusLiveSimpang {
  /** Simpang INI sedang live (sesi berjalan). */
  aktif: boolean;
  /** Ada simpang lain yang live (id tidak dikirim bila bukan simpang ini). */
  simpangLainAktif: boolean;
  sewaSampai: string | null;
  fpsPerKamera: number | null;
  peringatanAnggaran: boolean;
}

export interface RingkasanSimpang {
  simpangId: string;
  nama: string;
  /** Jam server (ms) saat dihitung, untuk sinkron hitung mundur di klien. */
  waktuServer: number;
  live: StatusLiveSimpang;
  /** Ambang yang dipakai; EKSPERIMENTAL (belum disepakati pemilik). */
  ambang: Ambang & { eksperimental: true };
  catatan: string[];
  jumlahKaki: number;
  kakiBerdata: number;
  /** Semua kaki basi atau tanpa data. */
  basi: boolean;
  arus: {
    kendaraanPerJam: number | null;
    pcuPerJam: number | null;
    totalJamIni: number | null;
  };
  indeks: {
    /** Maksimum indeks antar kaki berdata (kaki terburuk menentukan). */
    nilai: number | null;
    tingkat: Tingkat | null;
    kakiMacetParah: number;
    lamaMacetMenit: number | null;
  };
  kaki: RingkasanKaki[];
}

export const CATATAN_RINGKASAN = [
  'Semua angka adalah hitungan mesin (YOLO), belum dikoreksi; di antrean padat hanya sebagian kendaraan terdeteksi.',
  'Bobot PCU placeholder (mobil 1, motor 0,25, bus 1,2, truk 1,3), bukan nilai resmi.',
  'Indeks kemacetan dan ambangnya eksperimental, belum disepakati.',
];

export function susunRingkasanSimpang(
  simpang: { id: string; nama: string },
  kaki: readonly MasukanKaki[],
  live: StatusLiveSimpang,
  o: { sekarang: number; ambang?: Ambang },
): RingkasanSimpang {
  const a = o.ambang ?? AMBANG_BAWAAN;
  const rk = kaki.map((k) => ringkasKaki(k, o.sekarang, a));
  const berdata = rk.filter((k) => k.waktuData !== null);
  const jumlah = (xs: Array<number | null>) => {
    const ada = xs.filter((x): x is number => x !== null);
    return ada.length ? ada.reduce((s, x) => s + x, 0) : null;
  };
  const adaIndeks = rk.filter((k) => k.indeks.nilai !== null && k.indeks.tingkat !== null);
  // Hanya kaki yang tidak basi menentukan indeks simpang; bila semua basi, pakai nilai basi (simpang.basi = true).
  const segar = adaIndeks.filter((k) => !k.basi);
  const dgnIndeks = segar.length ? segar : adaIndeks;
  const nilai = dgnIndeks.length
    ? Math.max(...dgnIndeks.map((k) => k.indeks.nilai as number))
    : null;
  const tingkat = dgnIndeks.length
    ? (URUT_TINGKAT[
        Math.max(...dgnIndeks.map((k) => URUT_TINGKAT.indexOf(k.indeks.tingkat as Tingkat)))
      ] as Tingkat)
    : null;
  const lamaAda = dgnIndeks
    .map((k) => k.indeks.lamaMacetMenit)
    .filter((x): x is number => x !== null);
  return {
    simpangId: simpang.id,
    nama: simpang.nama,
    waktuServer: o.sekarang,
    live,
    ambang: { ...a, eksperimental: true },
    catatan: [...CATATAN_RINGKASAN],
    jumlahKaki: rk.length,
    kakiBerdata: berdata.length,
    basi: rk.length === 0 || rk.every((k) => k.basi),
    arus: {
      kendaraanPerJam: jumlah(rk.map((k) => k.arus.kendaraanPerJam)),
      pcuPerJam: jumlah(rk.map((k) => k.arus.pcuPerJam)),
      totalJamIni: jumlah(rk.map((k) => k.arus.totalJamIni)),
    },
    indeks: {
      nilai,
      tingkat,
      kakiMacetParah: dgnIndeks.filter((k) => k.indeks.tingkat === 'macet-parah').length,
      lamaMacetMenit: lamaAda.length ? Math.max(...lamaAda) : null,
    },
    kaki: rk,
  };
}
