/**
 * Pascaolah kepala mentah YOLO ONNX ([1, 4+nc, N], diekspor tanpa `nms=False`) + NMS rakus per kelas.
 *
 * Perilaku dibuat SETARA dengan prediksi `.pt` Ultralytics 8.4.210 (dibaca dari kode/argumen bawaannya sebagai
 * acuan perilaku; implementasi ini ditulis sendiri):
 *   - keluaran per anchor: cx, cy, w, h (piksel masukan model) lalu skor tiap kelas (sudah sigmoid);
 *   - kandidat = anchor dengan skor kelas TERTINGGI (dari semua kelas) > conf (tegas, bukan >=; conf dibulatkan
 *     ke float32 seperti perbandingan tensor torch); kelasnya = argmax;
 *   - filter kelas (`classes=[2,3,5,7]`) SETELAH argmax: kotak yang kelas terbaiknya bukan kendaraan dibuang, tidak
 *     dialihkan ke kelas kendaraan;
 *   - bila kandidat > 30000, ambil 30000 berskor tertinggi;
 *   - NMS per kelas (bawaan `agnostic_nms=False`), IoU > 0,5 ditekan (bawaan predict `iou` = 0,5), urut skor
 *     menurun; maksimum 300 kotak (`max_det`) setelah NMS.
 * Koordinat dikembalikan ke frame asli dengan letterbox yang sama dengan kepala end-to-end (kurangi pad, bagi skala
 * per sumbu nw/w dan nh/h seperti `scale_boxes`, potong ke tepi frame).
 */
import type { Letterbox } from './mesin-ort';

export type Kepala = 'nms' | 'e2e';

export const IOU_NMS_BAWAAN = 0.5;
export const MAKS_DET_BAWAAN = 300;
export const MAKS_KANDIDAT_NMS = 30_000;

/** Kelas COCO yang dipakai: 2 mobil, 3 motor, 5 bus, 7 truk. */
export const KELAS_KENDARAAN: ReadonlySet<number> = new Set([2, 3, 5, 7]);

export interface Kandidat {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  skor: number;
  kelas: number;
}

export interface OpsiNms {
  conf: number;
  iou?: number;
  maksDet?: number;
  /** Kelas yang dipertahankan (setelah argmax). Tanpa isi = semua kelas. */
  kelas?: ReadonlySet<number>;
  /** NMS lintas kelas (bawaan false, seperti Ultralytics). */
  agnostik?: boolean;
}

/** IoU dua kotak xyxy (luas tanpa +1, seperti torchvision). */
export function iouKotak(a: Kandidat, b: Kandidat): number {
  const lx = Math.max(a.x1, b.x1);
  const ly = Math.max(a.y1, b.y1);
  const rx = Math.min(a.x2, b.x2);
  const ry = Math.min(a.y2, b.y2);
  const iw = rx - lx;
  const ih = ry - ly;
  if (iw <= 0 || ih <= 0) return 0;
  const irisan = iw * ih;
  const gabung = (a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - irisan;
  return gabung > 0 ? irisan / gabung : 0;
}

/**
 * Dekode keluaran mentah berbentuk [1, saluran, N] (saluran = 4 + jumlah kelas), tata letak saluran-utama:
 * nilai saluran c untuk anchor i ada di `out[c * N + i]`.
 */
export function dekodeMentah(
  out: Float32Array,
  saluran: number,
  n: number,
  conf: number,
  kelas?: ReadonlySet<number>,
): Kandidat[] {
  if (saluran < 5) throw new Error(`keluaran mentah butuh >= 5 saluran, dapat ${saluran}`);
  if (out.length < saluran * n) throw new Error('panjang keluaran tidak sesuai bentuk');
  const nc = saluran - 4;
  // torch membandingkan tensor float32 dengan ambang yang dibulatkan ke float32.
  const ambang = Math.fround(conf);
  const hasil: Kandidat[] = [];
  for (let i = 0; i < n; i++) {
    let skor = out[4 * n + i] as number;
    let kls = 0;
    for (let c = 1; c < nc; c++) {
      const v = out[(4 + c) * n + i] as number;
      if (v > skor) {
        skor = v;
        kls = c;
      }
    }
    if (!(skor > ambang)) continue;
    if (kelas && !kelas.has(kls)) continue;
    const cx = out[i] as number;
    const cy = out[n + i] as number;
    const w2 = (out[2 * n + i] as number) / 2;
    const h2 = (out[3 * n + i] as number) / 2;
    hasil.push({ x1: cx - w2, y1: cy - h2, x2: cx + w2, y2: cy + h2, skor, kelas: kls });
  }
  return hasil;
}

/** NMS rakus: urut skor menurun (stabil), tekan kotak berkelas sama (kecuali agnostik) dengan IoU > ambang. */
export function nms(
  kandidat: readonly Kandidat[],
  iou = IOU_NMS_BAWAAN,
  maksDet = MAKS_DET_BAWAAN,
  agnostik = false,
): Kandidat[] {
  const urut = kandidat
    .map((k, i) => ({ k, i }))
    .sort((a, b) => b.k.skor - a.k.skor || a.i - b.i)
    .slice(0, MAKS_KANDIDAT_NMS)
    .map((x) => x.k);
  const tekan = new Uint8Array(urut.length);
  const simpan: Kandidat[] = [];
  for (let i = 0; i < urut.length && simpan.length < maksDet; i++) {
    if (tekan[i]) continue;
    const a = urut[i] as Kandidat;
    simpan.push(a);
    for (let j = i + 1; j < urut.length; j++) {
      if (tekan[j]) continue;
      const b = urut[j] as Kandidat;
      if (!agnostik && b.kelas !== a.kelas) continue;
      if (iouKotak(a, b) > iou) tekan[j] = 1;
    }
  }
  return simpan;
}

/**
 * Kepala mentah -> daftar datar [x1,y1,x2,y2,skor,kelas, ...] dalam piksel frame asli (dipotong ke tepi frame),
 * urut skor menurun.
 */
export function pascaolahMentah(
  out: Float32Array,
  saluran: number,
  n: number,
  lb: Letterbox,
  w: number,
  h: number,
  o: OpsiNms,
): number[] {
  const kandidat = dekodeMentah(out, saluran, n, o.conf, o.kelas);
  const simpan = nms(kandidat, o.iou ?? IOU_NMS_BAWAAN, o.maksDet ?? MAKS_DET_BAWAAN, o.agnostik);
  const kl = (v: number, mx: number) => (v < 0 ? 0 : v > mx ? mx : v);
  const hasil: number[] = [];
  for (const k of simpan)
    hasil.push(
      kl((k.x1 - lb.kiri) / lb.rx, w),
      kl((k.y1 - lb.atas) / lb.ry, h),
      kl((k.x2 - lb.kiri) / lb.rx, w),
      kl((k.y2 - lb.atas) / lb.ry, h),
      k.skor,
      k.kelas,
    );
  return hasil;
}

/** Kenali kepala dari bentuk keluaran ONNX: [1,K,6] = end-to-end, [1,4+nc,N] = mentah. */
export function kenaliKepala(dims: readonly number[]): Kepala {
  if (dims.length === 3 && dims[2] === 6) return 'e2e';
  if (dims.length === 3 && (dims[1] as number) >= 5 && (dims[2] as number) > 6) return 'nms';
  throw new Error(`bentuk keluaran model tidak dikenal: [${dims.join(',')}]`);
}

/** Baca `DETEKSI_KEPALA` (bawaan `nms`). Nilai lain = galat (supaya salah ketik tidak diam-diam diabaikan). */
export function kepalaDariEnv(nilai: string | undefined): Kepala {
  const v = (nilai ?? '').trim().toLowerCase();
  if (!v) return 'nms';
  if (v === 'nms' || v === 'e2e') return v;
  throw new Error(`DETEKSI_KEPALA tidak dikenal: "${v.slice(0, 20)}" (pakai nms atau e2e)`);
}

/**
 * Jalur model untuk kepala yang dipilih: `<nama>.onnx` (e2e) <-> `<nama>-nms.onnx` (nms). Bila `jalurTetap`
 * (mis. DETEKSI_MODEL diisi pengguna), jalur dipakai apa adanya.
 */
export function jalurModelKepala(model: string, kepala: Kepala, jalurTetap = false): string {
  if (jalurTetap || !/\.onnx$/i.test(model)) return model;
  const dasar = model.replace(/(-nms)?\.onnx$/i, '');
  return kepala === 'nms' ? `${dasar}-nms.onnx` : `${dasar}.onnx`;
}
