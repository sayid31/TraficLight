/**
 * Perakitan bawaan koordinator lampu bayangan (singleton proses). Simpang aktif dibaca dari `live-aktif.ts` dan status
 * koleksi lewat `globalThis.__koleksiLive` (tanpa mengimpor koleksi/ONNX; cap mulai + kaki dilewati batas kamera), kaki dari repo simpang, nama kamera dari daftar CCTV (tanpa alamat), parameter dari env
 * (`konfig.ts`, dibaca saat instans dibuat).
 */
import { layananCctv } from '../cctv/layanan';
import type { StatusKoleksi } from '../deteksi/koleksi-live';
import { liveSimpangAktif } from '../deteksi/live-aktif';
import { catatModul } from '../log/catat';
import { logger } from '../logger';
import { repoSimpang } from '../simpang/bawaan';
import { paramBayangan } from './konfig';
import { type DepKoordinator, KoordinatorBayangan } from './koordinator';
import { mulaiJadwalRetensiKeputusan, simpanKeputusan } from './log-penyimpanan';

type G = typeof globalThis & {
  __koordinatorBayangan?: KoordinatorBayangan | null;
  /** Singleton koleksi live (dibaca lewat globalThis agar tidak mengimpor koleksi/ONNX). */
  __koleksiLive?: { status?: (superAdmin?: boolean) => StatusKoleksi } | null;
};
const g = globalThis as G;

export function depKoordinatorBawaan(): DepKoordinator {
  return {
    aktif: () => {
      const a = liveSimpangAktif();
      if (!a) return null;
      // Status koleksi (tanpa provider, tanpa alamat) untuk cap mulai dan kaki yang dilewati batas kamera.
      try {
        const st = g.__koleksiLive?.status?.(false);
        if (st?.aktif && st.simpangId === a.simpangId)
          return {
            simpangId: a.simpangId,
            mulai: st.mulai,
            kameraMaks: st.kameraMaks,
            dilewati: st.dilewati.map((d) => ({ kameraId: d.kameraId, alasan: d.alasan })),
          };
      } catch {
        /* status tidak tersedia: tanpa info dilewati */
      }
      return { simpangId: a.simpangId };
    },
    ambilKaki: (id) => repoSimpang().ambil(id)?.kaki ?? null,
    namaKamera: (id) => {
      try {
        return layananCctv().daftar.cari(id)?.nama ?? null;
      } catch {
        return null;
      }
    },
    param: () => paramBayangan(),
    sekarang: () => Date.now(),
    jadwal: (fn, ms) => {
      const t = setInterval(fn, ms);
      (t as { unref?: () => void }).unref?.();
      return () => clearInterval(t);
    },
    log: catatModul(logger, 'bayangan'),
    simpanKeputusan,
  };
}

export function koordinatorBayangan(): KoordinatorBayangan {
  if (!g.__koordinatorBayangan)
    mulaiJadwalRetensiKeputusan((pesan, meta) => logger.info(meta ?? {}, pesan));
  g.__koordinatorBayangan ??= new KoordinatorBayangan(depKoordinatorBawaan());
  return g.__koordinatorBayangan;
}

/** Untuk tes: ganti (atau kosongkan dengan null) singleton. */
export function gantiKoordinatorBayangan(k: KoordinatorBayangan | null): void {
  g.__koordinatorBayangan?.hentikan();
  g.__koordinatorBayangan = k;
}
