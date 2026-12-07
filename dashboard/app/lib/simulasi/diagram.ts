/**
 * Logika murni diagram ringkas simulasi (tanpa React): tahap lampu pada waktu t, warna lampu per kaki, polyline
 * grafik antrean, ringkasan kartu banding, label sumber kaki. Diuji di tests/simulasi/diagram.test.ts.
 */
import {
  type DeretHasil,
  type HasilAlgoritma,
  type KakiPeta,
  KODE_KAKI,
  type KodeKaki,
  type SumberKaki,
} from './api';
import { angkaMutu, NAMA_KAKI } from './format';

export type TahapFase = DeretHasil['fase'][number];
export type WarnaLampu = 'hijau' | 'kuning' | 'merah';

export const TEKS_LAMPU: Record<WarnaLampu, string> = {
  hijau: 'Hijau',
  kuning: 'Kuning',
  merah: 'Merah',
};

/** Entri fase yang berlaku pada waktu t (entri terakhir dengan `t` <= t; sebelum entri pertama: entri pertama). */
export function tahapPada(fase: TahapFase[], t: number): TahapFase | null {
  if (fase.length === 0) return null;
  let hasil = fase[0];
  for (const e of fase) {
    if (e.t <= t) hasil = e;
    else break;
  }
  return hasil;
}

/** Warna lampu kaki ke-`indeksKaki` (0-3 = U,T,S,B). `semua_merah` dan kaki lain: merah. Tanpa data: merah. */
export function warnaLampu(indeksKaki: number, tahap: TahapFase | null): WarnaLampu {
  if (!tahap || tahap.fase !== indeksKaki) return 'merah';
  if (tahap.tahap === 'hijau') return 'hijau';
  if (tahap.tahap === 'kuning') return 'kuning';
  return 'merah';
}

/** Waktu awal entri fase berikut setelah t (atau null). */
export function waktuFaseBerikut(fase: TahapFase[], t: number): number | null {
  return fase.find((e) => e.t > t)?.t ?? null;
}

/** Waktu awal entri fase sebelum yang berlaku di t (atau null). */
export function waktuFaseSebelum(fase: TahapFase[], t: number): number | null {
  let hasil: number | null = null;
  for (const e of fase) {
    if (e.t < t) hasil = e.t;
    else break;
  }
  return hasil;
}

/**
 * Durasi deret (detik) = n x langkah (n = panjang seri antrean terpanjang): sampel pertama diambil pada t = langkahS,
 * jadi sampel terakhir jatuh tepat di akhir masa ukur. Bila kosong, waktu fase terakhir + 1.
 */
export function durasiDeret(d: DeretHasil): number {
  const n = Math.max(0, ...KODE_KAKI.map((k) => d.antreanM[k]?.length ?? 0));
  const akhirFase = d.fase.length ? d.fase[d.fase.length - 1].t : null;
  if (n > 0) {
    const antrean = n * d.langkahS;
    // Terpotong: fase hanya terjamin sampai entri terakhirnya, jadi batasi ke cakupan terpendek.
    return d.terpotong && akhirFase != null ? Math.min(antrean, akhirFase) : antrean;
  }
  return akhirFase != null ? akhirFase + 1 : 0;
}

/** Potong seri antrean ke sampel yang jatuh dalam durasi (sampel ke-i di (i+1) x langkahS). */
export function potongSeri(nilai: (number | null)[], langkahS: number, durasiS: number) {
  return langkahS > 0 ? nilai.slice(0, Math.floor(durasiS / langkahS + 1e-9)) : nilai;
}

export interface Kotak {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Polyline grafik: satu string `points` per segmen tanpa celah. Nilai null/non-finite memutus garis (celah).
 * Sampel ke-i diambil pada t = (i+1) x langkahS (sampel pertama pada akhir langkah pertama, sesuai Python).
 * x = kotak.x + t/durasi * w (maks. di tepi kanan); y terbalik (0 di bawah), nilai di atas `maksY` dipotong.
 */
export function titikPolyline(
  nilai: (number | null)[],
  langkahS: number,
  durasiS: number,
  maksY: number,
  kotak: Kotak,
): string[] {
  const segmen: string[][] = [];
  let sekarang: string[] | null = null;
  const bagiX = durasiS > 0 ? durasiS : 1;
  const bagiY = maksY > 0 ? maksY : 1;
  const r = (v: number) => Math.round(v * 10) / 10;
  nilai.forEach((v, i) => {
    if (v == null || !Number.isFinite(v)) {
      sekarang = null;
      return;
    }
    const x = kotak.x + Math.min(((i + 1) * langkahS) / bagiX, 1) * kotak.w;
    const y = kotak.y + kotak.h - Math.min(Math.max(v, 0) / bagiY, 1) * kotak.h;
    if (!sekarang) {
      sekarang = [];
      segmen.push(sekarang);
    }
    sekarang.push(`${r(x)},${r(y)}`);
  });
  return segmen.map((s) => s.join(' '));
}

/** Nilai maksimum sumbu y yang rapi (kelipatan 5, minimal 5) untuk semua kaki. */
export function maksSumbuY(d: DeretHasil): number {
  let m = 0;
  for (const k of KODE_KAKI)
    for (const v of potongSeri(d.antreanM[k] ?? [], d.langkahS, durasiDeret(d)))
      if (v != null && Number.isFinite(v) && v > m) m = v;
  return Math.max(5, Math.ceil(m / 5) * 5);
}

/** Ringkasan per kaki untuk teks grafik: rata-rata dan puncak (null bila tak ada data). */
export function ringkasAntrean(
  d: DeretHasil,
): Record<KodeKaki, { rata: number; puncak: number } | null> {
  const hasil = {} as Record<KodeKaki, { rata: number; puncak: number } | null>;
  for (const k of KODE_KAKI) {
    const v = potongSeri(d.antreanM[k] ?? [], d.langkahS, durasiDeret(d)).filter(
      (x): x is number => x != null && Number.isFinite(x),
    );
    hasil[k] = v.length
      ? { rata: v.reduce((a, b) => a + b, 0) / v.length, puncak: Math.max(...v) }
      : null;
  }
  return hasil;
}

export interface KakiBerlabel {
  kode: KodeKaki;
  nama: string;
  sumber: SumberKaki | null;
  /** Teks lencana: "data kamera", "manual", "hipotesis"; kosong bila sumber tak diketahui. */
  label: string;
  hipotesis: boolean;
}

const LABEL_SUMBER: Record<SumberKaki, string> = {
  kamera: 'data kamera',
  manual: 'manual',
  hipotesis: 'hipotesis',
};

export function kakiBerlabel(kaki: KakiPeta | undefined | null): KakiBerlabel[] {
  return KODE_KAKI.map((kode) => {
    const sumber = kaki?.[kode]?.sumber ?? null;
    return {
      kode,
      nama: NAMA_KAKI[kode],
      sumber,
      label: sumber ? LABEL_SUMBER[sumber] : '',
      hipotesis: sumber === 'hipotesis',
    };
  });
}

/** Kaki kamera: sumber `kamera`, atau `manual` pertama (kaki yang nilainya diisi dari hitungan nyata). */
export function kakiKameraBerlabel(kaki: KakiPeta | undefined | null): KodeKaki | null {
  if (!kaki) return null;
  return (
    KODE_KAKI.find((k) => kaki[k]?.sumber === 'kamera') ??
    KODE_KAKI.find((k) => kaki[k]?.sumber === 'manual') ??
    null
  );
}

export interface RingkasKartu {
  /** Rata-rata tundaan antarkaki yang punya data (dtk); null bila tak ada. */
  tundaanRataS: number | null;
  /** Antrean terpanjang di antara kaki (m). */
  antreanTerpanjangM: number | null;
  /** Jumlah lolos semua kaki (kend/jam). */
  lolosPerJam: number | null;
  teleport: number;
  tabrakan: number;
  mutuBaik: boolean;
  kamera: {
    kode: KodeKaki;
    tundaanRataS: number | null;
    antreanTerpanjangM: number | null;
    lolosPerJam: number | null;
  } | null;
}

const angka = (v: number | undefined | null) => (v != null && Number.isFinite(v) ? v : null);

/** Ringkasan satu algoritma untuk kartu banding; tetap jalan dari agregat (tanpa `deret`). */
export function ringkasKartu(a: HasilAlgoritma, kakiKamera: KodeKaki | null = null): RingkasKartu {
  const daftar = KODE_KAKI.flatMap((k) => (a.perKaki?.[k] ? [{ k, m: a.perKaki[k] }] : []));
  const tund = daftar.flatMap((d) => angka(d.m.tundaanRataS?.rata) ?? []);
  const antr = daftar.flatMap((d) => angka(d.m.antreanTerpanjangM?.rata) ?? []);
  const lolos = daftar.flatMap((d) => angka(d.m.lolosPerJam?.rata) ?? []);
  const teleport = angkaMutu(a.mutu?.teleport);
  const tabrakan = angkaMutu(a.mutu?.tabrakan);
  const mk = kakiKamera ? a.perKaki?.[kakiKamera] : undefined;
  return {
    tundaanRataS: tund.length ? tund.reduce((x, y) => x + y, 0) / tund.length : null,
    antreanTerpanjangM: antr.length ? Math.max(...antr) : null,
    lolosPerJam: lolos.length ? lolos.reduce((x, y) => x + y, 0) : null,
    teleport,
    tabrakan,
    mutuBaik: teleport <= 0 && tabrakan <= 0,
    kamera:
      kakiKamera && mk
        ? {
            kode: kakiKamera,
            tundaanRataS: angka(mk.tundaanRataS?.rata),
            antreanTerpanjangM: angka(mk.antreanTerpanjangM?.rata),
            lolosPerJam: angka(mk.lolosPerJam?.rata),
          }
        : null,
  };
}

/** Selisih relatif minimal (terhadap yang terbaik) agar algoritma terbaik ditandai. */
export const AMBANG_TERBAIK = 0.05;

/**
 * Nama algoritma dengan tundaan gabungan terendah, hanya bila >= 2 algoritma punya angka DAN selisih ke yang kedua
 * minimal 5% dari yang terbaik; selain itu null (selisih kecil bukan bukti).
 */
export function algoritmaTerbaik(ringkas: Record<string, RingkasKartu>): string | null {
  const ada = Object.entries(ringkas).flatMap(([n, r]) =>
    r.tundaanRataS != null ? [{ n, v: r.tundaanRataS }] : [],
  );
  if (ada.length < 2) return null;
  const urut = [...ada].sort((a, b) => a.v - b.v);
  if (urut[1].v - urut[0].v < AMBANG_TERBAIK * urut[0].v) return null;
  return urut[0].n;
}

/** Detik -> "m:ss". */
export function formatWaktu(s: number): string {
  const total = Number.isFinite(s) && s > 0 ? Math.round(s) : 0;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
