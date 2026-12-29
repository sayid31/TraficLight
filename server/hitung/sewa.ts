/**
 * Sewa kunci retensi sesi hitung manual: klip GT yang sedang dihitung tidak boleh dihapus (manual maupun retensi)
 * selama sewa hidup. Sewa berlaku 2 menit sejak dipasang/diperpanjang (PUT sesi memperpanjang); `selesai`, hapus
 * sesi, atau habis waktu melepasnya. Tidak tahan restart server (sewa hilang; log di disk tetap ada).
 */
import { kunciKlip } from '../deteksi/tugas-berat';

export const UMUR_SEWA_MS = 2 * 60_000;

interface Sewa {
  klip: string;
  lepas: () => void;
  timer: ReturnType<typeof setTimeout>;
}

export class PengelolaSewa {
  private readonly peta = new Map<string, Sewa>();
  constructor(private readonly umurMs = UMUR_SEWA_MS) {}

  /** Pasang sewa untuk `sid`, atau perpanjang bila sudah ada. */
  pasang(klip: string, sid: string): void {
    const ada = this.peta.get(sid);
    if (ada) clearTimeout(ada.timer);
    const lepas = ada?.lepas ?? kunciKlip(klip);
    const timer = setTimeout(() => this.lepas(sid), this.umurMs);
    (timer as { unref?: () => void }).unref?.();
    this.peta.set(sid, { klip, lepas, timer });
  }

  /** Perpanjang semua sewa hidup milik klip ini (mis. video sedang diputar). */
  perpanjangKlip(klip: string): void {
    for (const [sid, s] of [...this.peta]) if (s.klip === klip) this.pasang(klip, sid);
  }

  lepas(sid: string): void {
    const s = this.peta.get(sid);
    if (!s) return;
    clearTimeout(s.timer);
    this.peta.delete(sid);
    s.lepas();
  }

  /** true bila ada sewa hidup untuk klip ini. */
  ada(klip: string): boolean {
    for (const s of this.peta.values()) if (s.klip === klip) return true;
    return false;
  }

  lepasSemua(): void {
    for (const sid of [...this.peta.keys()]) this.lepas(sid);
  }
}
