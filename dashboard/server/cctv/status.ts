/**
 * Status hidup/mati kamera CCTV: satu GET kecil daftar putar `.m3u8` (teks, timeout 8 detik), paling banyak
 * 2 pemeriksaan paralel. Kamera mati diperiksa ulang dengan backoff 30 dtk -> 60 -> 120 -> ... maks 10 menit
 * (hanya saat daftar diminta; tanpa pemeriksa yang berjalan sendiri). Hasil disimpan di memori.
 */
import { type AlasanMati, type HasilPeriksa, periksaDaftarPutar } from '../../tools/pilih-cctv';
import { pesanGalatAman, turunanRahasia } from './penyamaran';

export const JEDA_AWAL_MS = 30_000;
export const JEDA_MAKS_MS = 600_000;
/** Kamera hidup diperiksa ulang bila hasilnya lebih tua dari ini (saat daftar diminta). */
export const MASA_BASI_HIDUP_MS = 5 * 60_000;
/** Pemeriksaan ulang manual pada kamera yang sama ditolak (hasil lama dipakai) bila lebih cepat dari ini. */
export const JEDA_MIN_MANUAL_MS = 5_000;
export const MAKS_PARALEL = 2;
export const TIMEOUT_PERIKSA_MS = 8_000;

/** Jeda sebelum pemeriksaan ulang setelah `gagal` kegagalan beruntun: 30 dtk, 60, 120, 240, 480, lalu 600 (10 menit). */
export function jedaBackoff(gagal: number): number {
  if (gagal < 1) return 0;
  return Math.min(JEDA_MAKS_MS, JEDA_AWAL_MS * 2 ** (gagal - 1));
}

export type AlasanStatus = AlasanMati | 'tidak-ada-url';

export interface KeadaanStatus {
  status: 'hidup' | 'mati' | 'belum';
  memeriksa: boolean;
  alasan: AlasanStatus | null;
  /** Kode HTTP jawaban terakhir bila ada (mis. 403), selain itu null. */
  kodeHttp: number | null;
  /** epoch ms pemeriksaan selesai terakhir. */
  diperiksaMs: number | null;
  /** epoch ms pemeriksaan otomatis berikutnya (hanya untuk kamera mati). */
  berikutnyaMs: number | null;
}

interface Rekam extends KeadaanStatus {
  gagalBeruntun: number;
}

export interface OpsiStatus {
  urlUntuk: (id: string) => string | null;
  /** `id` dikirim sebagai argumen kedua (untuk memilih pemeriksa menurut asal kamera). */
  periksa?: (url: string, id: string) => Promise<HasilPeriksa>;
  sekarang?: () => number;
  maksParalel?: number;
  /** Log tanpa URL: hanya id dan kategori; `meta` memuat `{ cctvId, alasan, kodeHttp }` untuk status. */
  log?: (id: string, pesan: string, meta?: Record<string, unknown>) => void;
}

export class PemantauStatus {
  private readonly o: OpsiStatus;
  private readonly rekam = new Map<string, Rekam>();
  private readonly berjalan = new Map<string, Promise<KeadaanStatus>>();
  private aktif = 0;
  private antre: Array<() => void> = [];

  constructor(opsi: OpsiStatus) {
    this.o = opsi;
  }

  private sekarang(): number {
    return (this.o.sekarang ?? Date.now)();
  }

  keadaan(id: string): KeadaanStatus {
    const r = this.rekam.get(id);
    if (!r)
      return {
        status: 'belum',
        memeriksa: false,
        alasan: null,
        kodeHttp: null,
        diperiksaMs: null,
        berikutnyaMs: null,
      };
    const { gagalBeruntun: _g, ...publik } = r;
    return { ...publik };
  }

  private perlu(id: string): boolean {
    const r = this.rekam.get(id);
    if (!r) return true;
    if (r.memeriksa) return false;
    const now = this.sekarang();
    if (r.status === 'mati') return r.berikutnyaMs !== null && now >= r.berikutnyaMs;
    return r.diperiksaMs === null || now - r.diperiksaMs >= MASA_BASI_HIDUP_MS;
  }

  /** Jadwalkan (tanpa menunggu) pemeriksaan untuk id yang belum pernah diperiksa atau sudah waktunya. */
  jadwalkan(ids: readonly string[]): void {
    for (const id of ids) if (this.perlu(id)) void this.periksaSekarang(id, false);
  }

  /** Periksa satu kamera sekarang. `manual`: tolak (pakai hasil lama) bila pemeriksaan terakhir < 5 dtk lalu. */
  periksaSekarang(id: string, manual = true): Promise<KeadaanStatus> {
    const sedang = this.berjalan.get(id);
    if (sedang) return sedang;
    const r = this.rekam.get(id);
    if (manual && r?.diperiksaMs != null && this.sekarang() - r.diperiksaMs < JEDA_MIN_MANUAL_MS)
      return Promise.resolve(this.keadaan(id));
    const p = this.jalankan(id).finally(() => this.berjalan.delete(id));
    this.berjalan.set(id, p);
    return p;
  }

  private async ambilSlot(): Promise<void> {
    const maks = this.o.maksParalel ?? MAKS_PARALEL;
    if (this.aktif < maks) {
      this.aktif++;
      return;
    }
    await new Promise<void>((lanjut) => this.antre.push(lanjut));
  }

  private lepasSlot(): void {
    const berikut = this.antre.shift();
    if (berikut) berikut();
    else this.aktif--;
  }

  private async jalankan(id: string): Promise<KeadaanStatus> {
    const r: Rekam = this.rekam.get(id) ?? {
      status: 'belum',
      memeriksa: false,
      alasan: null,
      kodeHttp: null,
      diperiksaMs: null,
      berikutnyaMs: null,
      gagalBeruntun: 0,
    };
    r.memeriksa = true;
    this.rekam.set(id, r);
    await this.ambilSlot();
    let url: string | null = null;
    try {
      url = this.o.urlUntuk(id);
      let hasil: HasilPeriksa;
      if (!url) {
        hasil = { hidup: false, alasan: null, kodeHttp: null, fakta: null };
      } else {
        try {
          hasil = await (
            this.o.periksa ??
            ((u, kid) => periksaDaftarPutar(u, { timeoutMs: TIMEOUT_PERIKSA_MS, kameraId: kid }))
          )(url, id);
        } catch (e) {
          this.o.log?.(id, `pemeriksaan gagal: ${pesanGalatAman(e, turunanRahasia(url))}`, {
            cctvId: id,
            alasan: 'jaringan',
            kodeHttp: null,
          });
          hasil = { hidup: false, alasan: 'jaringan', kodeHttp: null, fakta: null };
        }
      }
      const now = this.sekarang();
      r.diperiksaMs = now;
      if (hasil.hidup) {
        r.status = 'hidup';
        r.alasan = null;
        r.kodeHttp = null;
        r.gagalBeruntun = 0;
        r.berikutnyaMs = null;
      } else {
        r.status = 'mati';
        r.alasan = url ? hasil.alasan : 'tidak-ada-url';
        r.kodeHttp = url ? hasil.kodeHttp : null;
        r.gagalBeruntun++;
        r.berikutnyaMs = now + jedaBackoff(r.gagalBeruntun);
      }
      this.o.log?.(id, `status ${r.status}${r.alasan ? ` (${r.alasan})` : ''}`, {
        cctvId: id,
        alasan: r.alasan,
        kodeHttp: r.kodeHttp,
      });
    } finally {
      r.memeriksa = false;
      this.lepasSlot();
    }
    return this.keadaan(id);
  }
}
