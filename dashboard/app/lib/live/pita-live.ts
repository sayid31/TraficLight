import type { PenandaLive } from '@server/deteksi/kontrak-live';
import {
  AMBANG_BAWAAN,
  ambangEfektif,
  keteranganAmbang,
  LABEL_TINGKAT,
  URUT_TINGKAT,
  WARNA_TINGKAT,
  warnaTingkatRgba,
} from '@server/lalin/tingkat-meter';
import { type RencanaMistar, rencanaMistar, type UkuranFrame } from '~/lib/penanda/mistar';

/**
 * Pita 10 m berwarna tingkat macet di video langsung (T2b, di bawah saklar "Marker zona dan garis"). Logika murni +
 * satu fungsi gambar kanvas 2D (diuji dengan kanvas palsu). Dipakai di dalam `translate/scale` contain (T1), jadi
 * satuan gambar = piksel video dan `skalaGaris` mengembalikan tebal/huruf ke ukuran layar. EKSPERIMENTAL: ambang awal
 * hipotesis, belum dikalibrasi.
 */

export const ALFA_PITA = 0.3;
export const FONT_LABEL_PITA_PX = 10;
export const TEKS_SKALA_BELUM = 'Skala belum diisi';

type KakiPenanda = PenandaLive['kaki'][number];

export function kakiBerSkala(p: PenandaLive | null | undefined): KakiPenanda[] {
  return (p?.kaki ?? []).filter((k) => (k.skalaMeter?.length ?? 0) >= 2);
}

/** Ada skala di setidaknya satu kaki? Tanpa skala di semua kaki tile menampilkan "Skala belum diisi". */
export function adaSkalaLive(p: PenandaLive | null | undefined): boolean {
  return kakiBerSkala(p).length > 0;
}

/** Rencana pita per kaki (hanya kaki dengan skala sah). Dihitung sekali per penanda/ukuran, bukan per frame. */
export function rencanaPitaLive(
  p: PenandaLive | null | undefined,
  ukuran: UkuranFrame,
): RencanaMistar[] {
  const hasil: RencanaMistar[] = [];
  for (const k of kakiBerSkala(p)) {
    const r = rencanaMistar(
      {
        zona: k.zonaAntrean,
        garis: { a: k.garisBerhenti.a, b: k.garisBerhenti.b, dari: k.garisBerhenti.dari },
      },
      k.skalaMeter,
      ambangEfektif(k),
      ukuran,
    );
    if (r) hasil.push(r);
  }
  return hasil;
}

/** Nama kaki yang belum punya skala (petunjuk "Skala belum diisi" per kaki). Kosong bila semua terisi. */
export function kakiTanpaSkala(p: PenandaLive | null | undefined): string[] {
  return (p?.kaki ?? []).filter((k) => (k.skalaMeter?.length ?? 0) < 2).map((k) => k.nama);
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

/** Gambar pita, garis jarak, dan label meter. `skalaGaris` = pengali tebal/huruf (1 / skala contain). */
export function gambarPitaLive(
  g: CanvasRenderingContext2D,
  rencana: readonly RencanaMistar[],
  ukuran: UkuranFrame,
  skalaGaris = 1,
): void {
  const L = (p: readonly [number, number]): [number, number] => [
    p[0] * ukuran.lebar,
    p[1] * ukuran.tinggi,
  ];
  g.save();
  g.lineJoin = 'round';
  for (const r of rencana) {
    for (const b of r.bagian) {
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
    g.font = `600 ${FONT_LABEL_PITA_PX * skalaGaris}px sans-serif`;
    g.textBaseline = 'bottom';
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
      const kiri = ax <= bx ? [ax, ay] : [bx, by];
      g.fillStyle = 'rgba(255, 255, 255, 0.95)';
      g.fillText(
        j.perkiraan ? `${j.label}*` : j.label,
        (kiri[0] as number) + 2 * skalaGaris,
        kiri[1] as number,
      );
    }
  }
  g.restore();
}
