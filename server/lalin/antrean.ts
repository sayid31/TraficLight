/**
 * Pengukur antrean piksel (port `QueueMeter` dari `riset/asset/yolo_traffic.py`), tanpa YOLO dan tanpa OpenCV.
 *
 * Zona dibagi menjadi `nPita` pita sejajar garis henti dengan tebal sama dalam piksel (jarak tegak lurus dari
 * garis henti ke arah sisi datang kendaraan). Frame dan latar (jalan kosong) di-blur Gaussian 5x5, selisih
 * absolut maksimum antar kanal > `diffThresh` menjadi piksel depan, dibuka morfologi 3x3. Pita "terisi" bila
 * fraksi piksel depan >= `stripThresh`. Antrean = pita terisi berturut-turut mulai dari garis henti; celah
 * sampai `gapStrips` pita kosong masih dianggap bagian antrean.
 *
 * BATASAN (sama dengan Python, jangan dibaca sebagai akurasi):
 *   - Keluaran antrean % = 100 x pita / nPita: persen PITA, BUKAN meter. Karena perspektif, pita jauh mewakili
 *     jalan lebih panjang daripada pita dekat.
 *   - Tidak membedakan kendaraan diam dan bergerak (apa pun yang berbeda dari latar dihitung).
 *   - Bayangan, perubahan cahaya, dan latar usang menimbulkan piksel depan palsu.
 *
 * KESETARAAN DENGAN OPENCV: blur memakai aritmetika bilangan bulat eksak dan tepi REFLECT_101 pada tepi potongan
 * (lihat `citra.ts`). Selisih terhadap OpenCV DIUKUR di tes fixture (blur, mask depan, antrean), tidak diasumsikan.
 */
import { bukaMorfologi3x3, buramGauss5x5, type Citra, KANAL } from './citra';
import { sisi, type Titik } from './geometri';

export interface OpsiAntrean {
  diffThresh: number;
  stripThresh: number;
  nStrips: number;
  gapStrips: number;
  /** Blur memantul pada tepi potongan zona (bawaan true; terukur sama persis dengan OpenCV, lihat `citra.ts`). */
  blurTerisolasi: boolean;
}

export const OPSI_ANTREAN_BAWAAN: OpsiAntrean = {
  diffThresh: 30,
  stripThresh: 0.3,
  nStrips: 20,
  gapStrips: 2,
  blurTerisolasi: true,
};

export interface HasilAntrean {
  /** 100 x pita / nPita (persen pita, bukan meter). */
  persen: number;
  /** Persen piksel zona yang berbeda dari latar (setelah morfologi). */
  okupansiLatar: number;
  /** Jumlah pita antrean dari garis henti. */
  pita: number;
  /** Fraksi piksel depan per pita (indeks 0 = terdekat garis henti). */
  fraksi: Float64Array;
}

export class PengukurAntrean {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly opsi: OpsiAntrean;
  /** Indeks piksel zona di dalam potongan (baris-mayor, lebar x1-x0). */
  private readonly dalam: Int32Array;
  private readonly label: Uint8Array;
  private readonly pikselPita: Float64Array;
  private readonly blurLatar: Uint8Array;
  private readonly lebarPotong: number;
  private readonly tinggiPotong: number;

  /**
   * @param maskZona mask zona `lebar x tinggi` (0 / bukan 0), mis. dari `maskPoligon`.
   * @param garisA titik garis henti
   * @param garisB titik garis henti
   * @param tandaDari tanda `sisi(a, b, dari)`: sisi tempat kendaraan datang (antrean)
   * @param latar gambar latar ukuran sama dengan frame
   */
  constructor(
    maskZona: Uint8Array,
    private readonly lebar: number,
    private readonly tinggi: number,
    garisA: Titik,
    garisB: Titik,
    tandaDari: number,
    latar: Citra,
    opsi: Partial<OpsiAntrean> = {},
  ) {
    this.opsi = { ...OPSI_ANTREAN_BAWAAN, ...opsi };
    const n = this.opsi.nStrips;
    if (latar.lebar !== lebar || latar.tinggi !== tinggi) {
      throw new Error(
        `Ukuran gambar latar ${latar.lebar}x${latar.tinggi} tidak sama dengan frame ${lebar}x${tinggi}`,
      );
    }
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < tinggi; y++) {
      for (let x = 0; x < lebar; x++) {
        if (maskZona[y * lebar + x]) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) throw new Error('Zona antrean kosong (tidak ada piksel di dalam mask)');
    this.x0 = minX;
    this.y0 = minY;
    this.x1 = maxX + 1;
    this.y1 = maxY + 1;
    this.lebarPotong = this.x1 - this.x0;
    this.tinggiPotong = this.y1 - this.y0;

    const panjang = Math.hypot(garisB[0] - garisA[0], garisB[1] - garisA[1]);
    const idx: number[] = [];
    const jarak: number[] = [];
    let span = 0;
    for (let y = this.y0; y < this.y1; y++) {
      for (let x = this.x0; x < this.x1; x++) {
        if (!maskZona[y * lebar + x]) continue;
        idx.push((y - this.y0) * this.lebarPotong + (x - this.x0));
        // Jarak ke garis henti, positif ke arah sisi datang; urutan operasi sama dengan numpy
        let d = (sisi(garisA, garisB, [x, y]) * tandaDari) / panjang;
        if (d < 0) d = 0;
        jarak.push(d);
        if (d > span) span = d;
      }
    }
    span = Math.max(span, 1e-9);
    this.dalam = Int32Array.from(idx);
    this.label = new Uint8Array(idx.length);
    this.pikselPita = new Float64Array(n);
    for (let i = 0; i < idx.length; i++) {
      const l = Math.min(n - 1, Math.trunc(((jarak[i] as number) / span) * n));
      this.label[i] = l;
      this.pikselPita[l] = (this.pikselPita[l] as number) + 1;
    }
    for (let i = 0; i < n; i++) this.pikselPita[i] = Math.max(1, this.pikselPita[i] as number);
    this.blurLatar = this.buram(latar);
  }

  /** Blur potongan zona dari frame penuh. */
  buram(frame: Citra): Uint8Array {
    return buramGauss5x5(frame, this.x0, this.y0, this.x1, this.y1, this.opsi.blurTerisolasi);
  }

  /** Mask depan (0/255) potongan zona setelah selisih, ambang, dan buka morfologi (untuk diagnosis/tes). */
  maskDepan(frame: Citra): Uint8Array {
    if (frame.lebar !== this.lebar || frame.tinggi !== this.tinggi) {
      throw new Error(
        `Ukuran frame ${frame.lebar}x${frame.tinggi} tidak sama dengan ${this.lebar}x${this.tinggi}`,
      );
    }
    const cur = this.buram(frame);
    const bg = this.blurLatar;
    const jumlahPiksel = this.lebarPotong * this.tinggiPotong;
    const fg = new Uint8Array(jumlahPiksel);
    const ambang = this.opsi.diffThresh;
    for (let p = 0; p < jumlahPiksel; p++) {
      const o = p * KANAL;
      let maks = 0;
      for (let c = 0; c < KANAL; c++) {
        const d = Math.abs((cur[o + c] as number) - (bg[o + c] as number));
        if (d > maks) maks = d;
      }
      if (maks > ambang) fg[p] = 255;
    }
    return bukaMorfologi3x3(fg, this.lebarPotong, this.tinggiPotong);
  }

  ukur(frame: Citra): HasilAntrean {
    const fg = this.maskDepan(frame);
    const n = this.opsi.nStrips;
    const jumlah = new Float64Array(n);
    let depanTotal = 0;
    for (let i = 0; i < this.dalam.length; i++) {
      if (fg[this.dalam[i] as number]) {
        jumlah[this.label[i] as number] = (jumlah[this.label[i] as number] as number) + 1;
        depanTotal++;
      }
    }
    const fraksi = new Float64Array(n);
    for (let i = 0; i < n; i++) fraksi[i] = (jumlah[i] as number) / (this.pikselPita[i] as number);
    let k = 0;
    let gap = 0;
    for (let i = 0; i < n; i++) {
      if ((fraksi[i] as number) >= this.opsi.stripThresh) {
        k = i + 1;
        gap = 0;
      } else {
        gap++;
        if (gap > this.opsi.gapStrips) break;
      }
    }
    return {
      persen: (100 * k) / n,
      okupansiLatar: 100 * (depanTotal / this.dalam.length),
      pita: k,
      fraksi,
    };
  }
}
