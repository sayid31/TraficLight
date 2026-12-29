/**
 * Banding model (bagian H): putar ulang SATU klip, frame didekode sekali, tiap model dijalankan berurutan pada frame
 * yang sama, stride tetap ±10 fps (BUKAN live ±5 fps). Per model: rantai live (dedup -> ByteTrack -> penyambung ->
 * lapis antrean input-output -> MesinLalin + penanda versi aktif kamera klip). Angka pembanding, BUKAN akurasi
 * (tanpa hitungan manual).
 *
 * Keluaran per model: deteksi per kelas (total, rata per frame), track unik per kelas, masuk/keluar per kelas per
 * menit (waktu video), rata antrean (kendaraan, antrean input-output; null tanpa penanda), infer ms median/p95,
 * durasi. Kelas yang tidak dimiliki model TIDAK ada di record.
 */

import { buatLapis, buatMesin, hitungDari, type Kumulatif } from '../deteksi/pengelola';
import { type FungsiDeteksi, keDeteksi, putarUlang, RantaiLacak } from '../deteksi/putar-ulang';
import type { SumberVideo } from '../deteksi/sumber';
import type { OpsiAntreanIo, OpsiKunci } from '../lalin/antrean-io';
import type { Citra } from '../lalin/citra';
import type { KonfigKamera } from '../lalin/konfig';

export const CATATAN_BANDING = 'Angka pembanding, bukan akurasi';
export const FPS_BANDING = 10;

export interface ModelBanding {
  id: string;
  /** Nama kelas internal yang dimiliki model. */
  kelas: readonly string[];
  deteksi: FungsiDeteksi;
}

export interface HasilModelBanding {
  id: string;
  frame: number;
  deteksiPerKelas: Record<string, { total: number; rataPerFrame: number }>;
  trackUnikPerKelas: Record<string, number>;
  masukKeluarPerMenit: { menit: number; kelas: string; masuk: number; keluar: number }[];
  rataAntrean: number | null;
  inferMsMedian: number;
  inferMsP95: number;
  durasiDetik: number;
}

export interface OpsiBanding {
  model: readonly ModelBanding[];
  sumber: SumberVideo;
  stride: number;
  /** fps video asli (sebelum stride). */
  fpsVideo: number;
  penanda: KonfigKamera | null;
  latar(lebar: number, tinggi: number): Promise<Citra | null>;
  dedup: boolean;
  antreanIo?: { io?: Partial<OpsiAntreanIo>; kunci?: Partial<OpsiKunci> };
  batal?(): boolean;
  /** Dipanggil per frame dengan jumlah frame yang sudah diproses. */
  progres?(frame: number): void;
}

/** Stride agar laju ±10 fps (minimal 1). */
export function strideUntuk(fps: number | null | undefined): number {
  const f = fps && Number.isFinite(fps) && fps > 0 ? fps : 30;
  return Math.max(1, Math.round(f / FPS_BANDING));
}

export function persentil(nilai: readonly number[], p: number): number {
  if (!nilai.length) return 0;
  const urut = [...nilai].sort((a, b) => a - b);
  const i = Math.min(urut.length - 1, Math.max(0, Math.ceil((p / 100) * urut.length) - 1));
  return urut[i] as number;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

interface Keadaan {
  m: ModelBanding;
  rantai: RantaiLacak;
  mesin: ReturnType<typeof buatMesin> | null;
  lapis: ReturnType<typeof buatLapis> | null;
  hitung: { dasarHitung: Kumulatif; hitungMesin: Kumulatif };
  deteksi: Map<string, number>;
  track: Map<string, Set<number>>;
  /** kumulatif terakhir per kelas (untuk selisih per menit). */
  akhir: Kumulatif;
  menit: Map<string, { menit: number; kelas: string; masuk: number; keluar: number }>;
  antrean: number[];
  infer: number[];
  ms: number;
}

export async function jalankanBanding(o: OpsiBanding): Promise<HasilModelBanding[]> {
  const fpsEfektif = o.fpsVideo / o.stride;
  const keadaan: Keadaan[] = o.model.map((m) => ({
    m,
    rantai: new RantaiLacak(o.dedup),
    mesin: null,
    lapis: null,
    hitung: { dasarHitung: { masuk: {}, keluar: {} }, hitungMesin: { masuk: {}, keluar: {} } },
    deteksi: new Map(m.kelas.map((k) => [k, 0])),
    track: new Map(m.kelas.map((k) => [k, new Set<number>()])),
    akhir: { masuk: {}, keluar: {} },
    menit: new Map(),
    antrean: [],
    infer: [],
    ms: 0,
  }));
  const hasil = await putarUlang({
    sumber: o.sumber,
    detektor: keadaan.map((k) => k.m.deteksi),
    batal: o.batal,
    async siap(info) {
      if (!o.penanda) return;
      const latar = await o.latar(info.lebar, info.tinggi);
      for (const k of keadaan) {
        k.mesin = buatMesin(o.penanda, info.lebar, info.tinggi, fpsEfektif, latar);
        k.lapis = buatLapis(
          o.penanda,
          info.lebar,
          info.tinggi,
          fpsEfektif,
          o.dedup,
          o.antreanIo ?? {},
        );
      }
    },
    perFrame(i, f, keluaran) {
      const detik = (i * o.stride) / o.fpsVideo;
      const menit = Math.floor(detik / 60);
      keluaran.forEach((r, j) => {
        const k = keadaan[j] as Keadaan;
        const t0 = performance.now();
        k.infer.push(r.inferMs);
        const dets = keDeteksi(r.dets).filter((d) => k.deteksi.has(d.kelas));
        for (const d of dets) k.deteksi.set(d.kelas, (k.deteksi.get(d.kelas) ?? 0) + 1);
        const lacak = k.rantai.perbarui(dets, i);
        for (const t of lacak) k.track.get(t.kelas)?.add(t.id);
        if (k.mesin) {
          const pisah = k.lapis ? k.lapis.sebelumMesin(lacak) : { tampil: lacak, tersembunyi: [] };
          const h = hitungDari(pisah.tampil, k.mesin, true, f, k.hitung, k.lapis, detik * 1000);
          if (h.antreanIo) k.antrean.push(h.antreanIo.total);
          for (const arah of ['masuk', 'keluar'] as const) {
            const kini = (arah === 'masuk' ? h.masukPerKelas : h.keluarPerKelas) ?? {};
            for (const [kelas, n] of Object.entries(kini)) {
              const beda = n - (k.akhir[arah][kelas] ?? 0);
              if (beda <= 0) continue;
              const kunci = `${menit}|${kelas}`;
              const b = k.menit.get(kunci) ?? { menit, kelas, masuk: 0, keluar: 0 };
              b[arah] += beda;
              k.menit.set(kunci, b);
              k.akhir[arah][kelas] = n;
            }
          }
        }
        k.ms += r.ms + (performance.now() - t0);
      });
      o.progres?.(i + 1);
    },
  });
  return keadaan.map((k) => {
    const n = hasil.frame;
    const deteksiPerKelas: HasilModelBanding['deteksiPerKelas'] = {};
    for (const [kelas, total] of k.deteksi)
      deteksiPerKelas[kelas] = { total, rataPerFrame: n ? r3(total / n) : 0 };
    const trackUnikPerKelas: Record<string, number> = {};
    for (const [kelas, s] of k.track) trackUnikPerKelas[kelas] = s.size;
    return {
      id: k.m.id,
      frame: n,
      deteksiPerKelas,
      trackUnikPerKelas,
      masukKeluarPerMenit: [...k.menit.values()].sort(
        (a, b) => a.menit - b.menit || (a.kelas < b.kelas ? -1 : 1),
      ),
      rataAntrean: k.antrean.length
        ? r3(k.antrean.reduce((a, b) => a + b, 0) / k.antrean.length)
        : null,
      inferMsMedian: r1(persentil(k.infer, 50)),
      inferMsP95: r1(persentil(k.infer, 95)),
      durasiDetik: r1(k.ms / 1000),
    };
  });
}
