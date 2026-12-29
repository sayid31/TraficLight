/**
 * Tap perekam klip: menerima aliran fMP4 hulu live (`server/deteksi/tap-hulu.ts`) dan menyalurkannya ke stdin ffmpeg
 * rekam. Aturan:
 *  - fragmen dilewati sampai keyframe pertama (klip harus mulai dari keyframe);
 *  - potongan TIDAK dibuang diam-diam: bila penulis tertinggal terlalu jauh, masukan DIAKHIRI dan klip bertanda
 *    `terpotong` (membuang potongan merusak klip);
 *  - init kedua (sambung ulang) atau `selesai` (live berhenti) mengakhiri masukan dan menandai `terpotong`.
 * Tanpa impor ffmpeg/Bun: saluran masukan disuntik lewat `sambung`.
 */
import { fragmenKunci } from '../deteksi/fmp4';
import type { TapHulu } from '../deteksi/tap-hulu';

export type SebabPotong = 'live-berhenti' | 'sambung-ulang' | 'penulis-lambat';

/** Saluran ke stdin ffmpeg rekam. `tulis` boleh mengembalikan Promise (tekanan balik). */
export interface SaluranMasukan {
  tulis(data: Uint8Array): void | Promise<void>;
  /** Tutup masukan (ffmpeg selesai menulis klip dari yang sudah diterima). Tidak boleh melempar. */
  akhiri(): void;
}

export interface OpsiTapRekam {
  /** Penulisan tertunda (belum di-flush) maksimum sebelum rekam diakhiri `terpotong`. */
  batasTertunda?: number;
  /** Potongan yang boleh menunggu sebelum saluran tersambung. */
  batasAntrean?: number;
}

export const BATAS_TERTUNDA_BAWAAN = 128;
export const BATAS_ANTREAN_BAWAAN = 64;

export class TapRekam implements TapHulu {
  private saluran: SaluranMasukan | null = null;
  private antrean: Uint8Array[] = [];
  private adaInit = false;
  private tungguKunci = true;
  private tertunda = 0;
  private ditutup = false;
  private sebab: SebabPotong | null = null;
  private readonly batasTertunda: number;
  private readonly batasAntrean: number;

  constructor(opsi: OpsiTapRekam = {}) {
    this.batasTertunda = opsi.batasTertunda ?? BATAS_TERTUNDA_BAWAAN;
    this.batasAntrean = opsi.batasAntrean ?? BATAS_ANTREAN_BAWAAN;
  }

  /** Sebab klip terpotong, atau null bila aliran utuh sampai rekam selesai. */
  get sebabPotong(): SebabPotong | null {
    return this.sebab;
  }

  get terpotong(): boolean {
    return this.sebab !== null;
  }

  /** Hubungkan stdin ffmpeg; potongan yang sudah datang dikirim lebih dulu (urut). */
  sambung(s: SaluranMasukan): void {
    this.saluran = s;
    const awal = this.antrean;
    this.antrean = [];
    if (this.ditutup) {
      s.akhiri();
      return;
    }
    for (const b of awal) this.kirim(b);
  }

  /** ffmpeg sudah berakhir: berhenti menulis (bukan pemotongan). */
  berhenti(): void {
    this.ditutup = true;
    this.antrean = [];
  }

  init(data: Uint8Array): void {
    if (this.ditutup) return;
    if (this.adaInit) {
      this.potong('sambung-ulang');
      return;
    }
    this.adaInit = true;
    this.kirim(data);
  }

  fragmen(data: Uint8Array): void {
    if (this.ditutup || !this.adaInit) return;
    if (this.tungguKunci) {
      if (fragmenKunci(data) === false) return;
      this.tungguKunci = false;
    }
    this.kirim(data);
  }

  selesai(): void {
    this.potong('live-berhenti');
  }

  private kirim(b: Uint8Array): void {
    const s = this.saluran;
    if (!s) {
      if (this.antrean.length >= this.batasAntrean) this.potong('penulis-lambat');
      else this.antrean.push(b);
      return;
    }
    try {
      const r = s.tulis(b);
      if (r instanceof Promise) {
        this.tertunda++;
        r.then(
          () => {
            this.tertunda--;
          },
          () => {
            this.tertunda--;
            this.putus();
          },
        );
        if (this.tertunda > this.batasTertunda) this.potong('penulis-lambat');
      }
    } catch {
      this.putus();
    }
  }

  /**
   * Tulis ke ffmpeg gagal (pipa putus: ffmpeg sudah berakhir, mis. batas `-t` tercapai). Bukan pemotongan oleh
   * live: keutuhan klip dinilai dari kode keluar dan durasinya.
   */
  private putus(): void {
    this.ditutup = true;
    this.antrean = [];
  }

  private potong(sebab: SebabPotong): void {
    if (this.ditutup) return;
    this.ditutup = true;
    this.sebab = sebab;
    this.antrean = [];
    this.saluran?.akhiri();
  }
}
