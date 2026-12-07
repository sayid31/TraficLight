/**
 * Inti pengukuran satu klip (diangkat dari `main()` di `tools/ukur-masuk-sisi.ts`, plan 2026-12-01 bagian D/E):
 * putar ulang SATU klip (stride tetap, BUKAN live), ambil deteksi SEKALI, lalu jalankan mesin pada deteksi yang sama
 * untuk beberapa varian `masukSisi`. Semua kejadian masuk/keluar dicatat LENGKAP (termasuk masuk lewat garis).
 * Sumber video, detektor, penanda, dan latar disuntik pemanggil, jadi bisa diuji tanpa ffmpeg/ONNX. Perilaku mesin
 * hitung/live tidak diubah (hanya pencatat opsional `AntreanIo.catat`).
 */
import { buatLapis, buatMesin, hitungDari, type Kumulatif } from '../deteksi/pengelola';
import { type FungsiDeteksi, keDeteksi, putarUlang, RantaiLacak } from '../deteksi/putar-ulang';
import type { InfoSumber, SumberVideo } from '../deteksi/sumber';
import type { OpsiAntreanIo, OpsiKunci } from '../lalin/antrean-io';
import type { Citra } from '../lalin/citra';
import type { KonfigKamera } from '../lalin/konfig';
import { DETIK_SAMPEL_ANTRE, type Kejadian, ringkasMenit, type TabelUkur } from './ukur-logika';

export interface OpsiUkurKlip {
  sumber: SumberVideo;
  /** Stride yang dipakai `sumber` (frame video per frame diproses). */
  stride: number;
  /** fps video asli (sebelum stride). */
  fpsVideo: number;
  deteksi: FungsiDeteksi;
  konfig: KonfigKamera;
  latar(lebar: number, tinggi: number): Promise<Citra | null>;
  dedup: boolean;
  antreanIo?: { io?: Partial<OpsiAntreanIo>; kunci?: Partial<OpsiKunci> };
  /** Nilai `masukSisi` yang dijalankan; bawaan `[true, false]` (varian `sisi-nyala`, `sisi-mati`). */
  varian?: readonly boolean[];
  batal?(): boolean;
  /** Dipanggil per frame dengan jumlah frame yang sudah diproses. */
  progres?(frame: number): void;
}

export interface HasilVarian {
  nama: string;
  masukSisi: boolean;
  tabel: TabelUkur;
  /** SEMUA kejadian (masuk lewat garis/sisi/tepi dan keluar), urut waktu. */
  kejadian: Kejadian[];
  /** Total per via/arah sejak nilai awal (semua jenis). */
  total: { masukGaris: number; masukSisi: number; masukTepi: number; keluar: number };
  antreAkhir: Record<string, number>;
}

export interface HasilUkurKlip {
  frame: number;
  info: InfoSumber;
  stride: number;
  fpsVideo: number;
  fpsEfektif: number;
  durasiKlipDetik: number;
  durasiProsesDetik: number;
  dibatalkan: boolean;
  varian: HasilVarian[];
}

interface Varian {
  nama: string;
  masukSisi: boolean;
  mesin: ReturnType<typeof buatMesin>;
  lapis: ReturnType<typeof buatLapis>;
  hitung: { dasarHitung: Kumulatif; hitungMesin: Kumulatif };
  kejadian: Kejadian[];
  sampel: Map<number, Record<string, number>>;
  antreAkhir: Record<string, number>;
}

export async function ukurKlip(o: OpsiUkurKlip): Promise<HasilUkurKlip> {
  const { stride, fpsVideo } = o;
  const fpsEfektif = fpsVideo / stride;
  const t0 = performance.now();
  const rantai = new RantaiLacak(o.dedup);
  let varian: Varian[] = [];
  const detikAkhir = { v: 0 };
  const hasil = await putarUlang({
    sumber: o.sumber,
    detektor: [o.deteksi],
    batal: o.batal,
    async siap(info) {
      const latar = await o.latar(info.lebar, info.tinggi);
      varian = (o.varian ?? [true, false]).map((masukSisi) => {
        const v: Varian = {
          nama: masukSisi ? 'sisi-nyala' : 'sisi-mati',
          masukSisi,
          mesin: buatMesin(o.konfig, info.lebar, info.tinggi, fpsEfektif, latar),
          lapis: buatLapis(o.konfig, info.lebar, info.tinggi, fpsEfektif, o.dedup, {
            io: { ...o.antreanIo?.io, masukSisi },
            kunci: o.antreanIo?.kunci,
          }),
          hitung: {
            dasarHitung: { masuk: {}, keluar: {} },
            hitungMesin: { masuk: {}, keluar: {} },
          },
          kejadian: [],
          sampel: new Map(),
          antreAkhir: {},
        };
        v.lapis.io.catat = (e) =>
          v.kejadian.push({
            detik: e.waktuMs / 1000,
            menit: Math.floor(e.waktuMs / 60000),
            arah: e.arah,
            via: e.via,
            jenis: e.kelas,
            id: e.id,
            zona: e.zona,
          });
        return v;
      });
    },
    perFrame(i, f, keluaran) {
      const detik = (i * stride) / fpsVideo;
      detikAkhir.v = detik;
      const menit = Math.floor(detik / 60);
      const lacak = rantai.perbarui(keDeteksi(keluaran[0]?.dets ?? []), i);
      for (const v of varian) {
        const pisah = v.lapis.sebelumMesin(lacak);
        const h = hitungDari(pisah.tampil, v.mesin, true, f, v.hitung, v.lapis, detik * 1000);
        if (h.antreanIo) {
          v.antreAkhir = h.antreanIo.perKelas;
          if (detik >= menit * 60 + DETIK_SAMPEL_ANTRE && !v.sampel.has(menit))
            v.sampel.set(menit, { ...h.antreanIo.perKelas });
        }
      }
      o.progres?.(i + 1);
    },
  });
  const durasiProsesDetik = Math.round((performance.now() - t0) / 100) / 10;
  const durasiKlip = detikAkhir.v + stride / fpsVideo;

  const hv: HasilVarian[] = varian.map((v) => {
    const tabel = ringkasMenit(v.kejadian, v.sampel, durasiKlip);
    const hitungVia = (via: string) =>
      v.kejadian.filter((e) => e.arah === 'masuk' && e.via === via).length;
    return {
      nama: v.nama,
      masukSisi: v.masukSisi,
      tabel,
      kejadian: v.kejadian,
      total: {
        masukGaris: hitungVia('garis'),
        masukSisi: hitungVia('sisi'),
        masukTepi: hitungVia('tepi'),
        keluar: v.kejadian.filter((e) => e.arah === 'keluar').length,
      },
      antreAkhir: v.antreAkhir,
    };
  });
  return {
    frame: hasil.frame,
    info: hasil.info,
    stride,
    fpsVideo,
    fpsEfektif: Math.round(fpsEfektif * 10) / 10,
    durasiKlipDetik: Math.round(durasiKlip * 10) / 10,
    durasiProsesDetik,
    dibatalkan: o.batal?.() === true,
    varian: hv,
  };
}
