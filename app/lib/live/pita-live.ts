import type { PenandaLive } from '@server/deteksi/kontrak-live';
import {
  BATAS_KALIBRASI,
  type DataKalibrasi,
  kalibrasiAspekBasi,
  kalibrasiSah,
} from '@server/lalin/kalibrasi';
import {
  AMBANG_BAWAAN,
  ambangEfektif,
  keteranganAmbang,
  LABEL_TINGKAT,
  URUT_TINGKAT,
  WARNA_TINGKAT,
  warnaTingkatRgba,
} from '@server/lalin/tingkat-meter';
import {
  FONT_LABEL_MAKS_PX,
  FONT_LABEL_MIN_PX,
  JARAK_LABEL_MIN_PX,
  type RencanaMistar,
  rencanaLabelPita,
  rencanaMistar,
  type UkuranFrame,
} from '~/lib/penanda/mistar';
import { rencanaKalibrasi } from '~/lib/penanda/pita-kalibrasi';

/**
 * Pita 10 m berwarna tingkat macet di video langsung (T2b, di bawah saklar "Marker zona dan garis"). Logika murni +
 * satu fungsi gambar kanvas 2D (diuji dengan kanvas palsu). Dipakai di dalam `translate/scale` contain (T1), jadi
 * satuan gambar = piksel video dan `skalaGaris` mengembalikan tebal/huruf ke ukuran layar. EKSPERIMENTAL: ambang awal
 * hipotesis, belum dikalibrasi.
 */

/** Isian pita yang terisi antrean (T4, keputusan pemilik 22 Des: ±35% supaya kendaraan tetap terlihat). */
export const ALFA_PITA = 0.35;
export const TEKS_SKALA_BELUM = 'Skala belum diisi';

type KakiPenanda = PenandaLive['kaki'][number];

/** Kalibrasi kamera sah pada pesan penanda (T2c)? Bila ya, SEMUA kaki memakainya dan skala per kaki diabaikan. */
export function kalibrasiLive(p: PenandaLive | null | undefined): DataKalibrasi | null {
  return p?.kalibrasi && kalibrasiSah(p.kalibrasi) ? p.kalibrasi : null;
}

export const TEKS_KALIBRASI_BASI =
  'Kalibrasi basi: rasio gambar video berbeda dari gambar saat kalibrasi. Kalibrasi ulang di editor penanda.';

/**
 * Penanda yang dipakai tile: kalibrasi kamera yang rasio aspek acuannya beda > 2% dari frame video (`ukuran`) basi.
 * Hasilnya TANPA kalibrasi dan TANPA skala kaki (server juga mengosongkan `antreanMeter`), sehingga pita tidak
 * digambar; `basi` true supaya tile menampilkan `TEKS_KALIBRASI_BASI`, bukan "Skala belum diisi".
 */
export function penandaEfektif(
  p: PenandaLive | null | undefined,
  ukuran: UkuranFrame | null | undefined,
): { penanda: PenandaLive | null; basi: boolean } {
  if (!p) return { penanda: null, basi: false };
  const kal = kalibrasiLive(p);
  if (!kal || !ukuran || !kalibrasiAspekBasi(kal, ukuran)) return { penanda: p, basi: false };
  const { kalibrasi: _k, ...sisa } = p;
  return {
    penanda: { ...sisa, kaki: p.kaki.map(({ skalaMeter: _s, ...k }) => k) },
    basi: true,
  };
}

/** Kaki yang punya skala: semua kaki bila ada kalibrasi kamera, selain itu kaki dengan `skalaMeter` >= 2 titik. */
export function kakiBerSkala(p: PenandaLive | null | undefined): KakiPenanda[] {
  if (kalibrasiLive(p)) return p?.kaki ?? [];
  return (p?.kaki ?? []).filter((k) => (k.skalaMeter?.length ?? 0) >= 2);
}

/** Ada skala (kalibrasi kamera ATAU skala kaki) di setidaknya satu kaki? Tanpa itu tile menampilkan "Skala belum diisi". */
export function adaSkalaLive(p: PenandaLive | null | undefined): boolean {
  return kakiBerSkala(p).length > 0;
}

/**
 * Rencana pita per kaki. Dengan kalibrasi kamera: pita berperspektif di bidang jalan untuk semua kaki
 * (`rencanaKalibrasi`); tanpa itu: pita T2b sejajar garis berhenti untuk kaki bersekala sah. Dihitung sekali per
 * penanda/ukuran, bukan per frame.
 */
export function rencanaPitaLive(
  p: PenandaLive | null | undefined,
  ukuran: UkuranFrame,
): RencanaPitaLive[] {
  const hasil: RencanaPitaLive[] = [];
  const kal = kalibrasiLive(p);
  for (const k of kakiBerSkala(p)) {
    const geom = {
      zona: k.zonaAntrean,
      garis: { a: k.garisBerhenti.a, b: k.garisBerhenti.b, dari: k.garisBerhenti.dari },
    };
    const r = kal
      ? rencanaKalibrasi(kal, geom, ambangEfektif(k), ukuran)
      : rencanaMistar(geom, k.skalaMeter, ambangEfektif(k), ukuran);
    if (r) hasil.push({ ...r, nama: k.nama });
  }
  return hasil;
}

/** Rencana pita satu kaki, bernama kaki supaya isiannya bisa dicocokkan dengan `antreanMeter` live. */
export type RencanaPitaLive = RencanaMistar & { nama: string };

/** Panjang antrean (m) yang mengisi pita satu kaki: nama kaki -> meter; null/tanpa entri = tidak ada isian. */
export type IsiPitaLive = ReadonlyMap<string, number | null>;

/**
 * Meter isian pita tiap kaki dari hitungan live. `antreanMeter` bila ada; bila null tetapi antrean memenuhi seluruh zona
 * (`penuhTanpaMeter`, meter di luar batas andal) isian sampai batas andal kalibrasi (batas bawah, bukan taksiran).
 */
export function isiPitaDariKaki(
  kaki: readonly {
    nama: string;
    antreanMeter?: number | null;
    tingkatMacet?: { penuhTanpaMeter: boolean };
  }[],
): IsiPitaLive {
  return new Map(
    kaki.map((k) => [
      k.nama,
      k.antreanMeter ?? (k.tingkatMacet?.penuhTanpaMeter ? BATAS_KALIBRASI.andalM : null),
    ]),
  );
}

/** Nama kaki yang belum punya skala (petunjuk "Skala belum diisi" per kaki). Kosong bila semua terisi. */
export function kakiTanpaSkala(p: PenandaLive | null | undefined): string[] {
  const ada = new Set(kakiBerSkala(p));
  return (p?.kaki ?? []).filter((k) => !ada.has(k)).map((k) => k.nama);
}

export const PERBAIKI_SKALA = 'Isi kalibrasi kamera atau skala kaki di editor penanda.';

/** Teks petunjuk di tile: menyebut kaki yang belum bersekala dan cara memperbaikinya. Kosong bila semua terisi. */
export function teksSkalaBelum(namaKaki: readonly string[]): string {
  return namaKaki.length === 0
    ? ''
    : `${TEKS_SKALA_BELUM}: ${namaKaki.join(', ')}. ${PERBAIKI_SKALA}`;
}

export const KETERANGAN_AMBANG_BEDA = 'Rentang meter berbeda tiap kaki (ambang per kaki)';

/**
 * Legenda empat tingkat (nama + warna + rentang). Bila ambang kaki-kaki bersekala tidak sama, rentang dikosongkan
 * (`seragam` false) dan tile menampilkan `KETERANGAN_AMBANG_BEDA`.
 */
export function legendaTingkat(p: PenandaLive | null | undefined): {
  seragam: boolean;
  butir: { kode: string; label: string; warna: string; rentang: string }[];
} {
  const ambang = kakiBerSkala(p).map((k) => ambangEfektif(k));
  const seragam = ambang.every((a) => a.join('|') === (ambang[0] ?? AMBANG_BAWAAN).join('|'));
  const rentang = keteranganAmbang(ambang[0] ?? AMBANG_BAWAAN);
  return {
    seragam,
    butir: URUT_TINGKAT.map((kode) => ({
      kode,
      label: LABEL_TINGKAT[kode],
      warna: WARNA_TINGKAT[kode].hex,
      rentang: seragam ? rentang[kode] : '',
    })),
  };
}

/**
 * Gambar garis pembagi tiap pita, label meter jarang, dan isian pita. Hanya pita yang TERISI antrean (dari garis
 * berhenti sampai ujung antrean, `isi` per kaki) diberi warna, sesuai tingkat JARAK pita itu; pita kosong hanya garis.
 * `skalaGaris` = pengali tebal/huruf (1 / skala contain).
 */
export function gambarPitaLive(
  g: CanvasRenderingContext2D,
  rencana: readonly RencanaPitaLive[],
  ukuran: UkuranFrame,
  skalaGaris = 1,
  isi?: IsiPitaLive,
): void {
  const L = (p: readonly [number, number]): [number, number] => [
    p[0] * ukuran.lebar,
    p[1] * ukuran.tinggi,
  ];
  g.save();
  g.lineJoin = 'round';
  for (const r of rencana) {
    const meterIsi = isi?.get(r.nama) ?? null;
    const label = rencanaLabelPita(
      r.garis,
      ukuran,
      JARAK_LABEL_MIN_PX * skalaGaris,
      FONT_LABEL_MIN_PX * skalaGaris,
      FONT_LABEL_MAKS_PX * skalaGaris,
    );
    const labelDi = new Map(label.map((l) => [l.meter, l]));
    for (const b of r.bagian) {
      if (meterIsi === null || !(b.dariM < meterIsi)) continue;
      g.beginPath();
      b.sudut.forEach((s, i) => {
        const [x, y] = L(s);
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      });
      g.closePath();
      g.fillStyle = warnaTingkatRgba(b.tingkat, b.perkiraan ? ALFA_PITA * 0.6 : ALFA_PITA);
      g.fill();
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const j of r.garis) {
      const [ax, ay] = L(j.a);
      const [bx, by] = L(j.b);
      g.beginPath();
      g.moveTo(ax, ay);
      g.lineTo(bx, by);
      g.setLineDash(j.perkiraan ? [4 * skalaGaris, 3 * skalaGaris] : []);
      g.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      g.lineWidth = 1 * skalaGaris;
      g.stroke();
      g.setLineDash([]);
      const l = labelDi.get(j.meter);
      if (!l) continue;
      // Label transparan di tengah garis: teks putih bertepi gelap tipis (tanpa kotak), huruf mengikuti perspektif.
      const teks = j.perkiraan ? `${j.label}*` : j.label;
      g.font = `600 ${l.font}px sans-serif`;
      g.lineWidth = 2 * skalaGaris;
      g.strokeStyle = 'rgba(0, 0, 0, 0.55)';
      g.strokeText(teks, l.x, l.y);
      g.fillStyle = 'rgba(255, 255, 255, 0.95)';
      g.fillText(teks, l.x, l.y);
    }
  }
  g.restore();
}
