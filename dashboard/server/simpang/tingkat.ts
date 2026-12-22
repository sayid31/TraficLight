/**
 * Tingkat macet per kaki dari panjang antrean (meter) (T3 plan tingkat macet). LOGIKA MURNI: tanpa DB, jaringan, atau
 * jam global (waktu disuntik). EKSPERIMENTAL: ambang awal hipotesis, belum dikalibrasi terhadap kenyataan.
 *
 * Alur per sampel (tiap detik): meter -> EMA 5 dtk -> jendela W (120 dtk): `puncak` = persentil 90, `lantai` = minimum
 * -> tingkat mentah -> histeresis. Rasio diam = menunggu / totalDiZona (EMA 10 dtk, hanya bila >= 3 kendaraan).
 *
 * Aturan tingkat mentah (ambang kaki a0 < a1 < a2, bawaan 50/150/200 m):
 *  - dasar = `tingkatDariMeter(puncak)`: antrean siklik (turun ke 0 tiap hijau) tetap `lancar`/`padat` bila puncaknya kecil.
 *  - "Tak habis": lantai >= a0 DAN rasio diam >= 0,6 -> `macet-parah` (antrean tidak pernah habis dalam W).
 *  - Kalibrasi hanya andal sampai `BATAS_KALIBRASI.andalM` (150 m), di atasnya `antreanMeter` null. Bila ada pita
 *    terisi tetapi meter null, nilai meter dipakai = batas andal (batas bawah, bukan taksiran). Bila pita terisi
 *    SAMPAI UJUNG zona (antrean memenuhi seluruh zona, meter tak terukur): minimal `macet`, dan `macet-parah` bila
 *    rasio diam >= 0,6. Jadi tingkat atas tidak bergantung pada angka meter yang tidak andal.
 *
 * Histeresis: naik satu tingkat bila syarat terpenuhi terus-menerus >= 10 dtk (langsung ke `macet-parah` bila tak habis);
 * turun satu tingkat bila syarat tingkat bawah (ambang x 0,8) terpenuhi >= 30 dtk. Penilaian pertama tanpa menunggu.
 *
 * `tidak-dinilai` (bukan tingkat; tidak pernah dipaksa jadi `lancar`): skala/kalibrasi kosong atau basi, kamera putus
 * lebih dari 10 dtk (sebelumnya beku di hasil terakhir), data jendela belum cukup. Skala ada tetapi tidak ada antrean
 * = 0 m = `lancar`; skala kosong = `tidak-dinilai`.
 */
import { BATAS_KALIBRASI } from '../lalin/kalibrasi';
import {
  AMBANG_BAWAAN,
  type AmbangTingkat,
  type TingkatKode,
  tingkatDariMeter,
  URUT_TINGKAT,
} from '../lalin/tingkat-meter';

export const JENDELA_TINGKAT_MS = 120_000;
export const EMA_METER_MS = 5_000;
export const EMA_RASIO_MS = 10_000;
export const NAIK_MS = 10_000;
export const TURUN_MS = 30_000;
/** Kamera putus: hasil terakhir dibekukan selama ini, lalu `tidak-dinilai` (data-basi). */
export const BEKU_MS = 10_000;
/** Jendela harus terisi minimal bagian ini (rentang sampel / W) sebelum dinilai. */
export const ISI_JENDELA_MIN = 0.8;
export const PERSENTIL_PUNCAK = 0.9;
export const RASIO_DIAM_TINGGI = 0.6;
export const DIAM_MIN_KENDARAAN = 3;
/** Ambang turun = ambang naik x faktor ini. */
export const FAKTOR_TURUN = 0.8;

export type AlasanTidakDinilai =
  | 'skala-kosong'
  | 'kalibrasi-basi'
  | 'data-basi'
  | 'data-kurang'
  | 'tidak-terukur';

export const ALASAN_TIDAK_DINILAI: Readonly<Record<AlasanTidakDinilai, string>> = {
  'skala-kosong': 'Skala meter atau kalibrasi kamera belum diisi.',
  'kalibrasi-basi': 'Kalibrasi basi (ukuran gambar berubah), isi ulang.',
  'data-basi': 'Data basi (kamera putus atau tidak ada frame).',
  'data-kurang': 'Data belum cukup untuk satu jendela penilaian.',
  'tidak-terukur': 'Zona antrean tidak punya pengukur (tanpa garis berhenti).',
};

export interface MasukanTingkat {
  waktuMs: number;
  /** Kamera sehat: frame baru diterima. false = putus/basi. */
  sehat: boolean;
  /** false = zona tanpa pengukur kotak (tidak ada hasil pita): tidak-dinilai, bukan 0 m. Bawaan true. */
  terukur?: boolean;
  /** Keadaan skala: `ada` (skala kaki sah atau kalibrasi aktif untuk kaki ini), `kosong`, `kalibrasi-basi`. */
  skala: 'ada' | 'kosong' | 'kalibrasi-basi';
  /** `antreanMeter` apa adanya: null = tak terukur (skala kosong, atau di luar batas andal). */
  meter: number | null;
  /** Pita terisi berturut-turut dari garis berhenti dan jumlah pita. */
  pita: number;
  nPita: number;
  menunggu: number;
  totalDiZona: number;
}

export interface HasilTingkat {
  status: 'dinilai' | 'tidak-dinilai';
  tingkat: TingkatKode | null;
  alasan: AlasanTidakDinilai | null;
  /** Rincian (meter dibulatkan 1 desimal); null bila tidak dinilai. */
  meterEma: number | null;
  puncakM: number | null;
  lantaiM: number | null;
  rasioDiam: number | null;
  /** Antrean memenuhi seluruh zona sementara meter tak terukur (di luar batas andal kalibrasi). */
  penuhTanpaMeter: boolean;
  /** Hasil dibekukan dari sebelum kamera putus (<= BEKU_MS). */
  beku: boolean;
  eksperimental: true;
}

export interface StatusTingkat {
  ema: number | null;
  emaMs: number;
  rasio: number | null;
  rasioMs: number;
  jendela: readonly { t: number; v: number }[];
  tingkat: TingkatKode | null;
  naikSejak: number | null;
  turunSejak: number | null;
  sehatMs: number | null;
  terakhir: HasilTingkat | null;
}

export function statusAwalTingkat(): StatusTingkat {
  return {
    ema: null,
    emaMs: 0,
    rasio: null,
    rasioMs: 0,
    jendela: [],
    tingkat: null,
    naikSejak: null,
    turunSejak: null,
    sehatMs: null,
    terakhir: null,
  };
}

const bulat1 = (n: number) => Math.round(n * 10) / 10;
const idx = (k: TingkatKode) => URUT_TINGKAT.indexOf(k);

function tidakDinilai(alasan: AlasanTidakDinilai, beku = false): HasilTingkat {
  return {
    status: 'tidak-dinilai',
    tingkat: null,
    alasan,
    meterEma: null,
    puncakM: null,
    lantaiM: null,
    rasioDiam: null,
    penuhTanpaMeter: false,
    beku,
    eksperimental: true,
  };
}

/** Rata-rata bergerak eksponensial dengan selang tak seragam. */
export function langkahEma(lama: number | null, baru: number, dtMs: number, tauMs: number): number {
  if (lama === null) return baru;
  const a = 1 - Math.exp(-Math.max(0, dtMs) / tauMs);
  return lama + a * (baru - lama);
}

/** Persentil nearest-rank (p dalam 0..1) dari daftar tak kosong. */
export function persentil(nilai: readonly number[], p: number): number {
  const s = [...nilai].sort((a, b) => a - b);
  const i = Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1));
  return s[i] as number;
}

/** Tingkat mentah untuk faktor ambang `f` (1 = naik, FAKTOR_TURUN = turun). `takHabis` hanya dihitung pada f = 1. */
function nilaiMentah(
  puncak: number,
  lantai: number,
  rasio: number | null,
  penuhTanpaMeter: boolean,
  ambang: AmbangTingkat,
  f: number,
): { i: number; takHabis: boolean } {
  const a = ambang.map((x) => x * f) as unknown as AmbangTingkat;
  let i = idx(tingkatDariMeter(puncak, a));
  const diamTinggi = rasio !== null && rasio >= RASIO_DIAM_TINGGI;
  const takHabis = (lantai >= a[0] && diamTinggi) || (penuhTanpaMeter && diamTinggi);
  if (penuhTanpaMeter) i = Math.max(i, idx('macet'));
  if (takHabis) i = idx('macet-parah');
  return { i, takHabis };
}

/**
 * Satu langkah (satu sampel). Mengembalikan status baru (status lama tidak diubah) dan hasil. `ambang` = ambang kaki
 * (`ambangEfektif`).
 */
export function langkahTingkat(
  st: StatusTingkat,
  m: MasukanTingkat,
  ambang: AmbangTingkat = AMBANG_BAWAAN,
): { status: StatusTingkat; hasil: HasilTingkat } {
  const t = m.waktuMs;

  if (!m.sehat) {
    const beku =
      st.sehatMs !== null && t - st.sehatMs <= BEKU_MS && st.terakhir?.status === 'dinilai';
    if (beku && st.terakhir) return { status: st, hasil: { ...st.terakhir, beku: true } };
    return { status: statusAwalTingkat(), hasil: tidakDinilai('data-basi') };
  }

  // Putus lebih lama dari BEKU_MS lalu pulih: mulai dari awal (jendela lama tidak dipakai).
  const s: StatusTingkat =
    st.sehatMs !== null && t - st.sehatMs > BEKU_MS ? statusAwalTingkat() : st;

  if (m.terukur === false) {
    return {
      status: { ...statusAwalTingkat(), sehatMs: t },
      hasil: tidakDinilai('tidak-terukur'),
    };
  }

  if (m.skala !== 'ada') {
    const alasan = m.skala === 'kalibrasi-basi' ? 'kalibrasi-basi' : 'skala-kosong';
    return {
      status: { ...statusAwalTingkat(), sehatMs: t },
      hasil: tidakDinilai(alasan),
    };
  }

  // Null vs 0: skala ada dan tidak ada pita terisi = 0 m. Pita terisi tetapi meter null = di luar batas andal.
  const adaPita = m.pita > 0;
  const penuh = m.nPita > 0 && m.pita >= m.nPita;
  const luarBatas = m.meter === null && adaPita;
  const penuhTanpaMeter = luarBatas && penuh;
  const meter = m.meter ?? (adaPita ? BATAS_KALIBRASI.andalM : 0);

  const ema = langkahEma(s.ema, meter, t - s.emaMs, EMA_METER_MS);
  let rasio = s.rasio;
  let rasioMs = s.rasioMs;
  if (m.totalDiZona >= DIAM_MIN_KENDARAAN) {
    const r = Math.min(1, Math.max(0, m.menunggu / m.totalDiZona));
    rasio = langkahEma(
      rasio !== null && t - rasioMs <= EMA_RASIO_MS ? rasio : null,
      r,
      t - rasioMs,
      EMA_RASIO_MS,
    );
    rasioMs = t;
  }
  const rasioPakai = rasio !== null && t - rasioMs <= EMA_RASIO_MS ? rasio : null;

  const jendela = [...s.jendela.filter((x) => x.t > t - JENDELA_TINGKAT_MS), { t, v: ema }];
  const dasar: StatusTingkat = {
    ...s,
    ema,
    emaMs: t,
    rasio,
    rasioMs,
    jendela,
    sehatMs: t,
  };

  const rentang = t - (jendela[0] as { t: number }).t;
  if (rentang < ISI_JENDELA_MIN * JENDELA_TINGKAT_MS) {
    return { status: dasar, hasil: tidakDinilai('data-kurang') };
  }

  const nilai = jendela.map((x) => x.v);
  const puncak = persentil(nilai, PERSENTIL_PUNCAK);
  const lantai = Math.min(...nilai);
  const naik = nilaiMentah(puncak, lantai, rasioPakai, penuhTanpaMeter, ambang, 1);
  const turun = nilaiMentah(puncak, lantai, rasioPakai, penuhTanpaMeter, ambang, FAKTOR_TURUN);

  let tingkat = s.tingkat === null ? naik.i : idx(s.tingkat);
  let naikSejak = s.naikSejak;
  let turunSejak = s.turunSejak;
  if (s.tingkat !== null) {
    if (naik.i > tingkat) {
      turunSejak = null;
      naikSejak ??= t;
      if (t - naikSejak >= NAIK_MS) {
        tingkat = naik.takHabis ? naik.i : tingkat + 1;
        naikSejak = null;
      }
    } else if (turun.i < tingkat) {
      naikSejak = null;
      turunSejak ??= t;
      if (t - turunSejak >= TURUN_MS) {
        tingkat -= 1;
        turunSejak = null;
      }
    } else {
      naikSejak = null;
      turunSejak = null;
    }
  }

  const kode = URUT_TINGKAT[tingkat] as TingkatKode;
  const hasil: HasilTingkat = {
    status: 'dinilai',
    tingkat: kode,
    alasan: null,
    meterEma: bulat1(ema),
    puncakM: bulat1(puncak),
    lantaiM: bulat1(lantai),
    rasioDiam: rasioPakai === null ? null : Math.round(rasioPakai * 100) / 100,
    penuhTanpaMeter,
    beku: false,
    eksperimental: true,
  };
  return {
    status: { ...dasar, tingkat: kode, naikSejak, turunSejak, terakhir: hasil },
    hasil,
  };
}
