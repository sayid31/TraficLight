/**
 * Antrean % dari KOTAK terdeteksi (1 Des 2026), tanpa gambar latar. Zona antrean dibagi `nPita` pita sejajar garis
 * berhenti dengan tebal sama (jarak tegak lurus dari garis berhenti ke arah sisi datang, kira-kira ke arah garis
 * masuk), cara yang sama dengan `PengukurAntrean` (`antrean.ts`). Pita "terisi" bila ada titik acuan (bawah-tengah)
 * kotak kendaraan di dalamnya; SEMUA kotak di zona ikut (diam atau bergerak). Antrean = pita terisi berturut-turut
 * dari garis berhenti; celah sampai `celah` pita kosong masih dianggap bagian antrean.
 *
 * BATASAN: keluaran = persen PITA (100 x pita / nPita), BUKAN meter, dan perspektif membuat pita jauh mewakili jalan
 * lebih panjang. Kendaraan yang tidak terdeteksi tidak mengisi pita; kendaraan bergerak ikut dihitung. Angka ini
 * pembanding kasar, bukan akurasi. Modul murni (tanpa YOLO/OpenCV); tidak ikut jalur kesetaraan Python.
 */
import { type Kotak, sisi, type Titik, titikAcuan, titikDalamPoligon } from './geometri';

export interface OpsiAntreanKotak {
  nPita: number;
  /** Celah pita kosong yang masih dianggap bagian antrean. */
  celah: number;
  anchor: 'bottom' | 'center';
}

export const OPSI_ANTREAN_KOTAK_BAWAAN: Readonly<OpsiAntreanKotak> = {
  nPita: 20,
  celah: 1,
  anchor: 'bottom',
};

export interface HasilAntreanKotak {
  /** 100 x pita / nPita (persen pita, bukan meter). */
  persen: number;
  /** Jumlah pita antrean dari garis berhenti (termasuk celah di tengahnya). */
  pita: number;
  /** Pita terisi (indeks 0 = terdekat garis berhenti). */
  terisi: boolean[];
  /** Jumlah kotak yang titik acuannya di dalam zona. */
  kotakDiZona: number;
}

/** Panjang antrean (pita) dari pita terisi: berturut-turut dari garis berhenti, toleransi `celah` pita kosong. */
export function pitaAntrean(terisi: readonly boolean[], celah: number): number {
  let k = 0;
  let kosong = 0;
  for (let i = 0; i < terisi.length; i++) {
    if (terisi[i]) {
      k = i + 1;
      kosong = 0;
    } else {
      kosong++;
      if (kosong > celah) break;
    }
  }
  return k;
}

export class PengukurAntreanKotak {
  readonly opsi: OpsiAntreanKotak;
  private readonly panjang: number;
  private readonly span: number;

  /**
   * @param poligon zona antrean (piksel)
   * @param garisA titik garis berhenti
   * @param garisB titik garis berhenti
   * @param tandaDari tanda `sisi(a, b, dari)`: sisi tempat kendaraan datang (antrean)
   */
  constructor(
    private readonly poligon: readonly Titik[],
    private readonly garisA: Titik,
    private readonly garisB: Titik,
    private readonly tandaDari: number,
    opsi: Partial<OpsiAntreanKotak> = {},
  ) {
    this.opsi = { ...OPSI_ANTREAN_KOTAK_BAWAAN, ...opsi };
    this.panjang = Math.hypot(garisB[0] - garisA[0], garisB[1] - garisA[1]) || 1;
    // Jarak ke garis berhenti linear terhadap posisi, jadi maksimum di poligon ada di salah satu titik sudutnya.
    let span = 0;
    for (const p of poligon) span = Math.max(span, this.jarakKeGaris(p));
    this.span = Math.max(span, 1e-9);
  }

  /** Jarak ke garis berhenti, positif ke sisi datang (sisi lain = 0). */
  private jarakKeGaris(p: Titik): number {
    const d = (sisi(this.garisA, this.garisB, p) * this.tandaDari) / this.panjang;
    return d < 0 ? 0 : d;
  }

  /** Indeks pita (0 = terdekat garis berhenti) untuk titik di dalam zona. */
  indeksPita(p: Titik): number {
    const n = this.opsi.nPita;
    return Math.min(n - 1, Math.trunc((this.jarakKeGaris(p) / this.span) * n));
  }

  ukur(kotak: readonly Kotak[]): HasilAntreanKotak {
    const n = this.opsi.nPita;
    const terisi = new Array<boolean>(n).fill(false);
    let dalam = 0;
    for (const k of kotak) {
      const p = titikAcuan(k, this.opsi.anchor);
      if (!titikDalamPoligon(this.poligon, p)) continue;
      dalam++;
      terisi[this.indeksPita(p)] = true;
    }
    const pita = pitaAntrean(terisi, this.opsi.celah);
    return { persen: (100 * pita) / n, pita, terisi, kotakDiZona: dalam };
  }
}
