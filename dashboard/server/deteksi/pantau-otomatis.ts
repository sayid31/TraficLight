/**
 * Supervisor pemantauan otomatis (plan `plan/2026-12-23-pantau-otomatis-adaptif.md`): tiap `JEDA_TICK_MS` menimbang
 * semua simpang lewat `rencanaPantau` (murni), lalu menyalakan simpang yang muat kapasitas, menjaga sewa/jangkar sesinya
 * tetap hidup (`perpanjang`, jadi live tidak berhenti 2,5 menit setelah halaman ditutup), dan menghentikan yang
 * terukur terlalu lambat. Tanpa ONNX/ffmpeg/basis data: semuanya lewat `DepPantau` (palsu di tes).
 *
 * Batasan: `KoleksiLive` hanya mendukung SATU simpang aktif, jadi `maksSimpang` = 1; simpang lain tampil
 * "Tidak berjalan: kapasitas penuh". Kamera putus: sesi kamera mencoba sambung ulang sendiri (pengelola); bila seluruh
 * sesi berhenti, tick berikutnya menyalakan simpang itu lagi. Tidak menulis video/frame ke disk.
 */

import type { KoleksiLive } from './koleksi-live';
import { LANTAI_FPS_KAMERA } from './koleksi-live';
import { GalatLive } from './pengelola';
import {
  rencanaPantau,
  type SimpangPantau,
  type StatusPantau,
  type TerukurSimpang,
} from './penjadwal-pantau';

export const JEDA_TICK_MS = 30_000;
/** Setelah dihentikan manual (tombol Hentikan), simpang tidak dinyalakan otomatis lagi selama ini (60 menit). */
export const JEDA_HENTI_MANUAL_MS = 3_600_000;
/** Masa tenggang awal sesi: kamera berfps 0 baru dihitung lambat setelah sesi hidup selama ini. */
export const TENGGANG_AWAL_MS = 30_000;
/** Runtime koleksi sekarang hanya mendukung satu simpang aktif. */
export const MAKS_SIMPANG_BERJALAN = 1;

/** DETEKSI_PANTAU_OTOMATIS: bawaan AKTIF; hanya 0/false/off/no (tak peka huruf besar) yang mematikan. */
export function pantauOtomatisAktif(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const v = env.DETEKSI_PANTAU_OTOMATIS?.trim().toLowerCase();
  return !(v === '0' || v === 'false' || v === 'off' || v === 'no');
}

export interface SimpangDaftar {
  id: string;
  /** ISO waktu terdaftar (urutan tetap: paling awal lebih dulu). */
  dibuatPada: string;
  kaki: Array<{ arah: string | null }>;
}

export type KoleksiPantau = Pick<
  KoleksiLive,
  'aktif' | 'status' | 'perpanjang' | 'mulai' | 'henti' | 'fpsTotal' | 'kameraMaks'
>;

export interface DepPantau {
  /** false = dimatikan lewat env (dibaca tiap tick). */
  aktif(): boolean;
  daftarSimpang(): SimpangDaftar[];
  koleksi(): KoleksiPantau;
  sekarang?(): number;
  log?(pesan: string, meta?: Record<string, unknown>): void;
}

export interface RingkasanPantauOtomatis {
  /** false = dimatikan lewat env. */
  aktif: boolean;
  simpang: Record<string, StatusPantau>;
}

export class PantauOtomatis {
  private status = new Map<string, StatusPantau>();
  private tunda = new Map<string, number>();
  private rendahSejak: { simpangId: string; ms: number } | null = null;
  private gagalTerakhir = new Map<string, string>();
  private pewaktu: ReturnType<typeof setInterval> | null = null;
  private sibuk = false;
  private readonly sekarang: () => number;

  constructor(private readonly dep: DepPantau) {
    this.sekarang = dep.sekarang ?? Date.now;
  }

  ringkasan(): RingkasanPantauOtomatis {
    const aktif = this.dep.aktif();
    return { aktif, simpang: aktif ? Object.fromEntries(this.status) : {} };
  }

  /** Henti manual (admin): jangan dinyalakan lagi otomatis selama `JEDA_HENTI_MANUAL_MS`. */
  tundaManual(simpangId: string): void {
    this.tunda.set(simpangId, this.sekarang() + JEDA_HENTI_MANUAL_MS);
    this.status.set(simpangId, 'tunda');
  }

  /** Batalkan jeda henti manual (henti gagal). */
  batalTundaManual(simpangId: string): void {
    this.tunda.delete(simpangId);
    this.status.delete(simpangId);
  }

  /** Mulai tick berkala (idempoten). Tick pertama langsung. Tidak menahan proses keluar. */
  mulaiBerkala(jedaMs = JEDA_TICK_MS): void {
    if (this.pewaktu) return;
    this.pewaktu = setInterval(() => void this.tick(), jedaMs);
    (this.pewaktu as { unref?: () => void }).unref?.();
    void this.tick();
  }

  hentiBerkala(): void {
    if (this.pewaktu) clearInterval(this.pewaktu);
    this.pewaktu = null;
  }

  /** Satu putaran penimbangan. Tidak melempar; tick yang tumpang tindih dilewati. */
  async tick(): Promise<void> {
    if (this.sibuk) return;
    this.sibuk = true;
    try {
      await this.putaran();
    } catch (e) {
      this.dep.log?.('pantau otomatis: putaran gagal', {
        galat: e instanceof Error ? e.name : 'galat',
      });
    } finally {
      this.sibuk = false;
    }
  }

  private async putaran(): Promise<void> {
    if (!this.dep.aktif()) {
      this.status.clear();
      this.rendahSejak = null;
      return;
    }
    const koleksi = this.dep.koleksi();
    const sekarang = this.sekarang();
    const urut = [...this.dep.daftarSimpang()].sort(
      (a, b) => a.dibuatPada.localeCompare(b.dibuatPada) || a.id.localeCompare(b.id),
    );
    const simpang: SimpangPantau[] = urut.map((s, i) => ({
      id: s.id,
      kamera: s.kaki.filter((k) => k.arah !== null).length,
      urutan: i,
    }));
    const aktif = koleksi.aktif;
    const terukur = new Map<string, TerukurSimpang>();
    if (aktif) terukur.set(aktif.simpangId, this.ukur(koleksi, aktif.simpangId, sekarang));
    else this.rendahSejak = null;

    const hasil = rencanaPantau({
      simpang,
      anggaranFps: koleksi.fpsTotal(),
      kameraMaks: koleksi.kameraMaks(),
      dibuka: aktif?.simpangId ?? null,
      terukur,
      tunda: this.tunda,
      sekarang,
      maksSimpang: MAKS_SIMPANG_BERJALAN,
    });
    this.tunda = hasil.tundaBaru;
    this.status = hasil.status;
    // Status mengikuti kenyataan: simpang yang live-nya aktif (mis. dimulai manual) tidak ditandai "kapasitas penuh".
    if (aktif && this.status.get(aktif.simpangId) === 'kapasitas-penuh')
      this.status.set(aktif.simpangId, 'berjalan');

    for (const id of hasil.hentikan) {
      if (aktif?.simpangId !== id) continue;
      this.dep.log?.('pantau otomatis: dihentikan, kecepatan deteksi kurang', { simpangId: id });
      this.rendahSejak = null;
      await koleksi.henti(id);
    }
    const sisaAktif = koleksi.aktif;
    if (sisaAktif) {
      // Jangkar: hanya simpang yang memang boleh berjalan yang dijaga; sisanya berhenti sendiri bila tak ditonton.
      if (hasil.jalan.includes(sisaAktif.simpangId)) koleksi.perpanjang(sisaAktif.simpangId);
      return;
    }
    const mulai = hasil.jalan[0];
    if (mulai) await this.nyalakan(koleksi, mulai);
  }

  /**
   * FPS per kamera terukur = MINIMUM kamera yang berjalan (aturan >= 3 per kamera). Kamera berfps 0 dihitung lambat
   * hanya setelah sesi hidup lebih dari `TENGGANG_AWAL_MS`. "Rendah" dihitung sejak pertama kali < lantai.
   */
  private ukur(koleksi: KoleksiPantau, simpangId: string, sekarang: number): TerukurSimpang {
    const st = koleksi.status();
    const mulaiMs = st.mulai ? Date.parse(st.mulai) : Number.NaN;
    const lewatTenggang = Number.isFinite(mulaiMs) && sekarang - mulaiMs > TENGGANG_AWAL_MS;
    const nilai = st.kamera
      .filter((k) => !k.berhenti && k.keadaan === 'berjalan' && (k.fps > 0 || lewatTenggang))
      .map((k) => k.fps);
    if (!st.aktif || st.simpangId !== simpangId || nilai.length === 0) {
      this.rendahSejak = null;
      return { fpsPerKamera: null, rendahSejakMs: null };
    }
    const terendah = Math.min(...nilai);
    if (terendah >= LANTAI_FPS_KAMERA) this.rendahSejak = null;
    else if (this.rendahSejak?.simpangId !== simpangId)
      this.rendahSejak = { simpangId, ms: sekarang };
    return { fpsPerKamera: terendah, rendahSejakMs: this.rendahSejak?.ms ?? null };
  }

  private async nyalakan(koleksi: KoleksiPantau, simpangId: string): Promise<void> {
    try {
      await koleksi.mulai(simpangId, { actor: null, headers: null }, {});
      this.gagalTerakhir.delete(simpangId);
      this.dep.log?.('pantau otomatis: simpang dinyalakan', { simpangId });
    } catch (e) {
      // Pesan galat GalatLive aman (tanpa alamat); log hanya saat kode berubah supaya tidak membanjir tiap tick.
      const kode = e instanceof GalatLive ? e.kode : 'galat';
      if (this.gagalTerakhir.get(simpangId) !== kode) {
        this.gagalTerakhir.set(simpangId, kode);
        this.dep.log?.('pantau otomatis: simpang belum bisa dinyalakan, dicoba lagi', {
          simpangId,
          kode,
        });
      }
    }
  }
}
