import type { PenandaLive } from '@server/deteksi/kontrak-live';
import {
  type Homografi,
  homografiKalibrasi,
  meterKePiksel,
  pikselKeMeter,
} from '@server/lalin/kalibrasi';
import { kalibrasiLive } from '~/lib/live/pita-live';

/**
 * Gaya "cat jalan" fase 1 (22 Des 2026): marka (garis berhenti, garis masuk antrean, tepi zona) digambar seperti cat di
 * aspal. Lebar nyata dalam METER diproyeksikan lewat homografi kalibrasi, jadi foreshortening benar (dekat tebal, jauh
 * tipis). Logika murni (rencana poligon, dash dalam meter, grain) + satu fungsi gambar lapisan statis yang di-cache
 * pemanggil. Hanya tampilan: hitungan antrean/tingkat tidak berubah. Oklusi kendaraan = fase 2 (belum ada).
 * Tanpa kalibrasi sah atau ada titik yang tak punya meter (cakrawala/di luar batas andal): `rencanaCat` null dan
 * pemanggil memakai gaya lama (`gambarPenanda`).
 *
 * ASUMSI (belum dinilai pemilik; semua angka di bawah bisa disetel):
 * garis berhenti putih 0,30 m; garis masuk antrean putih putus-putus 0,20 m, segmen 1,0 m celah 1,0 m;
 * tepi zona kuning 0,12 m; keburaman cat 0,7.
 */

export const KUNCI_CAT = 'makuro:pantau-cat';

export const LEBAR_CAT_M = { garisBerhenti: 0.3, garisMasuk: 0.2, tepiZona: 0.12 } as const;
export const DASH_CAT_M = { segmen: 1, celah: 1 } as const;
export const WARNA_CAT = { putih: '#ffffff', kuning: '#ffd43b' } as const;
/** Keburaman cat saat ditempel ke video (tidak jenuh: aspal terlihat tembus). */
export const ALFA_CAT = 0.7;
/** Batas segmen putus-putus per garis (garis sangat panjang tidak membekukan UI). */
export const MAKS_SEGMEN_DASH = 300;
/** Sisi petak noise grain (px) dan peluang piksel menjadi lubang. */
export const SISI_GRAIN = 128;
export const KEPADATAN_GRAIN = 0.18;
export const BLUR_CAT_PX = 0.6;

export type JenisCat = 'garisBerhenti' | 'garisMasuk' | 'tepiZona';
export type Titik = [number, number];
/** Satu poligon cat: 4 titik (piksel video) hasil proyeksi persegi panjang meter. */
export type PoligonCat = { jenis: JenisCat; warna: string; titik: Titik[] };

type Meter = readonly [number, number];

/**
 * Persegi panjang di bidang jalan sepanjang a..b selebar `lebarM` (diperpanjang `lebihM` di kedua ujung), diproyeksikan
 * ke piksel video. Null bila a-b berimpit atau salah satu sudut tak punya posisi piksel.
 */
export function persegiKePiksel(
  h: Homografi,
  a: Meter,
  b: Meter,
  lebarM: number,
  lebihM = 0,
): Titik[] | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const p = Math.hypot(dx, dy);
  if (!(p > 1e-9)) return null;
  const ux = dx / p;
  const uy = dy / p;
  const nx = (-uy * lebarM) / 2;
  const ny = (ux * lebarM) / 2;
  const a2: Meter = [a[0] - ux * lebihM, a[1] - uy * lebihM];
  const b2: Meter = [b[0] + ux * lebihM, b[1] + uy * lebihM];
  const sudut: Meter[] = [
    [a2[0] + nx, a2[1] + ny],
    [b2[0] + nx, b2[1] + ny],
    [b2[0] - nx, b2[1] - ny],
    [a2[0] - nx, a2[1] - ny],
  ];
  const hasil: Titik[] = [];
  for (const s of sudut) {
    const px = meterKePiksel(h, s);
    if (!px || !Number.isFinite(px[0]) || !Number.isFinite(px[1])) return null;
    hasil.push([px[0], px[1]]);
  }
  return hasil;
}

/** Potongan putus-putus sepanjang `panjangM`: pasangan [dari, ke] (m), segmen terakhir dipotong di ujung. */
export function potongDash(
  panjangM: number,
  segmenM: number = DASH_CAT_M.segmen,
  celahM: number = DASH_CAT_M.celah,
): [number, number][] {
  const hasil: [number, number][] = [];
  if (!(panjangM > 0) || !(segmenM > 0) || !(celahM >= 0)) return hasil;
  for (let t = 0; t < panjangM - 1e-9 && hasil.length < MAKS_SEGMEN_DASH; t += segmenM + celahM)
    hasil.push([t, Math.min(t + segmenM, panjangM)]);
  return hasil;
}

/**
 * Poligon cat semua kaki. Null (pakai gaya lama) bila kalibrasi tak sah, atau ada titik penanda tanpa posisi meter
 * (di luar batas andal) atau tanpa posisi piksel (cakrawala). Semua-atau-tidak supaya satu video tak bercampur gaya.
 */
export function rencanaCat(
  p: PenandaLive | null | undefined,
  ukuran: { lebar: number; tinggi: number },
): PoligonCat[] | null {
  const kal = kalibrasiLive(p);
  if (!p || !kal) return null;
  const h = homografiKalibrasi(kal, ukuran);
  if (!h) return null;
  const meter = (t: readonly number[]): Meter | null =>
    pikselKeMeter(h, [(t[0] as number) * ukuran.lebar, (t[1] as number) * ukuran.tinggi]);
  const hasil: PoligonCat[] = [];
  const tambah = (jenis: JenisCat, warna: string, titik: Titik[] | null): boolean => {
    if (!titik) return false;
    hasil.push({ jenis, warna, titik });
    return true;
  };
  for (const k of p.kaki) {
    const gb = [meter(k.garisBerhenti.a), meter(k.garisBerhenti.b)];
    if (!gb[0] || !gb[1]) return null;
    if (
      !tambah(
        'garisBerhenti',
        WARNA_CAT.putih,
        persegiKePiksel(h, gb[0], gb[1], LEBAR_CAT_M.garisBerhenti),
      )
    )
      return null;
    if (k.garisMasuk) {
      const a = meter(k.garisMasuk.a);
      const b = meter(k.garisMasuk.b);
      if (!a || !b) return null;
      const panjang = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!(panjang > 1e-9)) return null;
      for (const [d0, d1] of potongDash(panjang)) {
        const f0 = d0 / panjang;
        const f1 = d1 / panjang;
        const s0: Meter = [a[0] + (b[0] - a[0]) * f0, a[1] + (b[1] - a[1]) * f0];
        const s1: Meter = [a[0] + (b[0] - a[0]) * f1, a[1] + (b[1] - a[1]) * f1];
        if (
          !tambah('garisMasuk', WARNA_CAT.putih, persegiKePiksel(h, s0, s1, LEBAR_CAT_M.garisMasuk))
        )
          return null;
      }
    }
    const z = k.zonaAntrean.map(meter);
    if (z.length < 3) continue;
    for (let i = 0; i < z.length; i++) {
      const a = z[i];
      const b = z[(i + 1) % z.length];
      if (!a || !b) return null;
      // diperpanjang setengah lebar supaya sudut zona tertutup tanpa celah
      if (
        !tambah(
          'tepiZona',
          WARNA_CAT.kuning,
          persegiKePiksel(h, a, b, LEBAR_CAT_M.tepiZona, LEBAR_CAT_M.tepiZona / 2),
        )
      )
        return null;
    }
  }
  return hasil;
}

/** Pembangkit acak deterministik (mulberry32) supaya grain sama tiap build dan bisa diuji. */
export function acakDeterministik(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Piksel RGBA petak grain (sisi x sisi): sebagian kecil piksel menjadi "lubang" (alfa 50..255, hitam), sisanya alfa 0.
 * Dipakai dengan `destination-out` untuk mengikis cat sehingga aspal terlihat.
 */
export function bangkitkanGrain(
  sisi: number = SISI_GRAIN,
  kepadatan: number = KEPADATAN_GRAIN,
  seed = 20261222,
): Uint8ClampedArray {
  const acak = acakDeterministik(seed);
  const d = new Uint8ClampedArray(sisi * sisi * 4);
  for (let i = 0; i < sisi * sisi; i++) {
    if (acak() < kepadatan) d[i * 4 + 3] = Math.round(50 + acak() * 205);
  }
  return d;
}

type KanvasLapis = HTMLCanvasElement | OffscreenCanvas;
type KonteksLapis = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function buatKanvas(w: number, h: number): KanvasLapis | null {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return null;
}

let petakGrain: KanvasLapis | null = null;
function ambilPetakGrain(): KanvasLapis | null {
  if (petakGrain) return petakGrain;
  const c = buatKanvas(SISI_GRAIN, SISI_GRAIN);
  const g = c?.getContext('2d') as KonteksLapis | null | undefined;
  if (!c || !g) return null;
  g.putImageData(new ImageData(bangkitkanGrain() as never, SISI_GRAIN, SISI_GRAIN), 0, 0);
  petakGrain = c;
  return c;
}

export type GeometriLapis = {
  /** Ukuran kanvas tujuan dalam piksel perangkat. */
  pw: number;
  ph: number;
  dpr: number;
  /** Transformasi contain video -> piksel CSS (`adaptorPenanda`). */
  dx: number;
  dy: number;
  skala: number;
};

/**
 * Bangun bitmap lapisan cat (piksel perangkat) dari rencana: isi opak, tepi lembut (blur kecil bila didukung),
 * lalu grain sebagai lubang. Keburaman akhir (`ALFA_CAT`) diberikan saat bitmap ditempel. Null bila tak ada kanvas.
 */
export function bangunLapisanCat(
  rencana: readonly PoligonCat[],
  geo: GeometriLapis,
): KanvasLapis | null {
  if (geo.pw <= 0 || geo.ph <= 0) return null;
  const c = buatKanvas(geo.pw, geo.ph);
  const g = c?.getContext('2d') as KonteksLapis | null | undefined;
  if (!c || !g) return null;
  const k = geo.dpr * geo.skala;
  g.setTransform(k, 0, 0, k, geo.dx * geo.dpr, geo.dy * geo.dpr);
  if ('filter' in g) g.filter = `blur(${BLUR_CAT_PX * geo.dpr}px)`;
  for (const pg of rencana) {
    g.fillStyle = pg.warna;
    g.beginPath();
    pg.titik.forEach((t, i) => {
      if (i === 0) g.moveTo(t[0], t[1]);
      else g.lineTo(t[0], t[1]);
    });
    g.closePath();
    g.fill();
  }
  if ('filter' in g) g.filter = 'none';
  const grain = ambilPetakGrain();
  if (grain) {
    const pola = g.createPattern(grain as CanvasImageSource, 'repeat');
    if (pola) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = pola;
      g.fillRect(0, 0, geo.pw, geo.ph);
      g.globalCompositeOperation = 'source-over';
    }
  }
  return c;
}

/** Kunci cache lapisan statis: berubah bila penanda, ukuran video/kanvas, dpr, atau transformasi contain berubah. */
export function kunciLapisan(p: PenandaLive, geo: GeometriLapis, vw: number, vh: number): string {
  return `${[vw, vh, geo.pw, geo.ph, geo.dpr, geo.dx, geo.dy, geo.skala].join('|')}|${idPenanda(p)}`;
}

const idPenandaMap = new WeakMap<object, number>();
let idBerikut = 1;
/** Identitas objek penanda (referensi baru = penanda/kalibrasi berubah). */
function idPenanda(p: object): number {
  let id = idPenandaMap.get(p);
  if (!id) {
    id = idBerikut++;
    idPenandaMap.set(p, id);
  }
  return id;
}
