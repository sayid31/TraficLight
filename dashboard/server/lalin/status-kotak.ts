/**
 * Status warna kotak live per track (30 Nov 2026), hanya untuk tampilan (tidak mengubah hitungan/dedup/deteksi):
 *   - 'luar'    = belum masuk antrean (kuning);
 *   - 'antrean' = di dalam antrean (biru): melintasi garis masuk antrean, atau terlihat di dalam zona antrean
 *                 (nilai awal/kotak terkunci di zona). Hanya bila kamera punya garis masuk antrean;
 *   - 'keluar'  = melintasi garis berhenti ke arah keluar (hijau), `pudar` 1 -> 0 selama `lamaPudarMs`, lalu kembali
 *                 'luar' (warnanya hilang).
 * Kamera tanpa garis masuk: hanya 'luar' dan 'keluar'. Status mengikuti ID pelacak: bila ID berganti, status track
 * baru mulai lagi dari 'luar' (hitungan tidak berubah). Modul murni.
 */
import type { PenandaLive } from '../deteksi/kontrak-live';
import { type Kotak, type Titik, titikAcuan, titikDalamPoligon } from './geometri';
import { kalibrasiSah } from './kalibrasi';
import type { KonfigKamera } from './konfig';

/** Geometri penanda untuk klien (ternormalisasi, tanpa privasi/parameter/id/URL). */
export function ringkasPenandaLive(konfig: KonfigKamera): PenandaLive {
  const t = (p: readonly number[]): [number, number] => [p[0] as number, p[1] as number];
  const garis = (g: { a: readonly number[]; b: readonly number[]; dari: readonly number[] }) => ({
    a: t(g.a),
    b: t(g.b),
    dari: t(g.dari),
  });
  return {
    kaki: konfig.kaki.map((k) => ({
      nama: k.nama,
      zonaAntrean: k.zonaAntrean.titik.map(t),
      garisBerhenti: garis(k.garisBerhenti),
      ...(k.garisMasuk ? { garisMasuk: garis(k.garisMasuk) } : {}),
      ...(k.zonaKeluar ? { zonaKeluar: k.zonaKeluar.titik.map(t) } : {}),
      // Hanya angka (T2b): skala pita->meter dan ambang tingkat untuk pita berwarna di video langsung.
      ...(k.skalaMeter
        ? { skalaMeter: k.skalaMeter.map((s) => ({ pita: s.pita, meter: s.meter })) }
        : {}),
      ...(k.ambangTingkatMeter ? { ambangTingkatMeter: k.ambangTingkatMeter.map(Number) } : {}),
    })),
    areaLain: konfig.zonaLain.map((z) => z.titik.map(t)),
    // Hanya kalibrasi yang sah yang diteruskan (angka saja, termasuk ukuran frame acuan untuk uji aspek).
    ...(kalibrasiSah(konfig.kalibrasi)
      ? {
          kalibrasi: {
            titik: konfig.kalibrasi.titik.map(t),
            lebarM: konfig.kalibrasi.lebarM,
            panjangM: konfig.kalibrasi.panjangM,
            ...(konfig.kalibrasi.ukuranAcuan
              ? {
                  ukuranAcuan: {
                    lebar: konfig.kalibrasi.ukuranAcuan.lebar,
                    tinggi: konfig.kalibrasi.ukuranAcuan.tinggi,
                  },
                }
              : {}),
          },
        }
      : {}),
  };
}

export type StatusKotak = 'luar' | 'antrean' | 'keluar';

export const LAMA_PUDAR_KELUAR_MS = 3000;

interface Keadaan {
  antrean: boolean;
  keluarMs: number | null;
  dilihatMs: number;
}

export interface TrackStatus {
  id: number;
  kotak: Kotak;
}

export interface LintasanStatus {
  arah: 'masuk' | 'keluar';
  id: number;
}

export class PelacakStatusKotak {
  private readonly keadaan = new Map<number, Keadaan>();
  private nomor = 0;

  constructor(
    private readonly zona: readonly (readonly Titik[])[],
    private readonly o: {
      adaGarisMasuk: boolean;
      anchor?: 'bottom' | 'center';
      lamaPudarMs?: number;
    },
  ) {}

  /**
   * Perbarui dengan semua track frame ini (termasuk yang terkunci) dan lintasan antrean yang disahkan; kembalikan
   * status per id. `keluarBaru` = jumlah lintasan keluar pada frame ini (untuk kedip garis berhenti).
   */
  perbarui(
    waktuMs: number,
    track: readonly TrackStatus[],
    lintasan: readonly LintasanStatus[],
  ): { status: Map<number, { status: StatusKotak; pudar?: number }>; keluarBaru: number } {
    this.nomor++;
    const lama = this.o.lamaPudarMs ?? LAMA_PUDAR_KELUAR_MS;
    const get = (id: number): Keadaan => {
      let k = this.keadaan.get(id);
      if (!k) {
        k = { antrean: false, keluarMs: null, dilihatMs: waktuMs };
        this.keadaan.set(id, k);
      }
      k.dilihatMs = waktuMs;
      return k;
    };
    let keluarBaru = 0;
    for (const p of lintasan) {
      const k = get(p.id);
      if (p.arah === 'keluar') {
        if (k.keluarMs === null) {
          k.keluarMs = waktuMs;
          k.antrean = false;
        }
        keluarBaru++;
      } else if (this.o.adaGarisMasuk && k.keluarMs === null) k.antrean = true;
    }
    const hasil = new Map<number, { status: StatusKotak; pudar?: number }>();
    const anchor = this.o.anchor ?? 'bottom';
    for (const t of track) {
      const k = get(t.id);
      if (this.o.adaGarisMasuk && k.keluarMs === null && !k.antrean) {
        const p = titikAcuan(t.kotak, anchor);
        if (this.zona.some((z) => titikDalamPoligon(z, p))) k.antrean = true;
      }
      if (k.keluarMs !== null && waktuMs - k.keluarMs < lama) {
        const pudar = Math.max(0, Math.min(1, 1 - (waktuMs - k.keluarMs) / lama));
        hasil.set(t.id, { status: 'keluar', pudar: Math.round(pudar * 100) / 100 });
      } else hasil.set(t.id, { status: k.antrean ? 'antrean' : 'luar' });
    }
    if (this.nomor % 100 === 0) {
      for (const [id, k] of this.keadaan)
        if (waktuMs - k.dilihatMs > 120_000) this.keadaan.delete(id);
    }
    return { status: hasil, keluarBaru };
  }
}
