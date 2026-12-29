/**
 * Perakitan nyata `PembuatLatar` (singleton proses): daftar CCTV, sesi live (menumpang frame), kunci satu-kamera,
 * sambungan HLS sementara (ffmpeg, rgb24, laju rendah), privasi, audit `CCTV_LATAR`. Log tanpa alamat kamera.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AUDIT_ACTIONS, audit } from '../audit';
import { Hls } from '../deteksi/hls';
import { adaKunciGrup, kameraLiveAktif, setKameraLiveAktif } from '../deteksi/kunci-kamera';
import { pengelolaLive } from '../deteksi/pengelola-bawaan';
import { catatModul } from '../log/catat';
import { logger } from '../logger';
import { type DepLatar, PembuatLatar } from './latar';
import { layananCctv } from './layanan';
import { turunanRahasia } from './penyamaran';
import { bacaPrivasi } from './snapshot';

// `import.meta.dir` hanya ada di Bun; module runner Vite (SSR dev) hanya punya `import.meta.url`.
const DIR_DASHBOARD = path.resolve(
  import.meta.dir ?? path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const jalurPrivasi = () =>
  process.env.CCTV_PRIVASI?.trim() || path.resolve(DIR_DASHBOARD, 'storage/privasi-cctv.json');

export function buatDepLatar(): DepLatar {
  return {
    adaKamera: (id) => {
      const { daftar } = layananCctv();
      return Boolean(daftar.cari(id) && daftar.urlUntuk(id));
    },
    sesiLive: () => {
      const p = pengelolaLive();
      const a = p.aktif;
      return a ? { ...a, nama: p.namaAktif, tanpaDeteksi: p.tanpaDeteksi } : null;
    },
    dengarFrame: (id, p) => pengelolaLive().dengarFrame(id, p),
    kunciAktif: kameraLiveAktif,
    setKunci: setKameraLiveAktif,
    simpangAktif: adaKunciGrup,
    snapshotAktif: () => layananCctv().snapshot.kameraAktif,
    bukaSumber(id, fpsMaks) {
      const url = layananCctv().daftar.urlUntuk(id);
      if (!url) throw new Error('alamat kamera tidak tersedia');
      return {
        sumber: Hls({
          url,
          label: id,
          fpsMaks,
          kapasitas: 1,
          kebijakan: 'terbaru',
          sambung: { awalMs: 2000, maksMs: 8000, faktor: 2, maksPercobaan: 3 },
        }),
        rahasia: turunanRahasia(url),
      };
    },
    privasi: (id) => bacaPrivasi(jalurPrivasi(), id),
    // SSRF: alamat kamera asal UI divalidasi ulang sebelum ffmpeg (sisa temuan review S2).
    validasiAlamat: (id) => layananCctv().pastikanAlamatAman(id),
    audit(e) {
      void audit({
        actor: e.konteks.actor,
        headers: e.konteks.headers,
        action: AUDIT_ACTIONS.CCTV_LATAR,
        targetType: 'kamera',
        targetId: e.kameraId,
        summary:
          e.hasil === 'selesai'
            ? `Gambar latar kamera ${e.kameraId} dibuat`
            : `Pembuatan gambar latar kamera ${e.kameraId} ${e.hasil}`,
        meta: { ...e.meta, hasil: e.hasil },
      });
    },
    log: catatModul(logger, 'latar'),
  };
}

type G = typeof globalThis & { __pembuatLatar?: PembuatLatar | null };
const g = globalThis as G;

export function pembuatLatar(): PembuatLatar {
  g.__pembuatLatar ??= new PembuatLatar(buatDepLatar());
  return g.__pembuatLatar;
}

/** Untuk tes: ganti (atau kosongkan dengan null) singleton. */
export function gantiPembuatLatar(p: PembuatLatar | null): void {
  g.__pembuatLatar = p;
}
