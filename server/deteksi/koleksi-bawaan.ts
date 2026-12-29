/**
 * Perakitan nyata `KoleksiLive` (singleton proses, S4 plan simpang): simpang dari SQLite (`repoSimpang`), satu
 * `PengelolaLive` per kamera dengan dep bawaan live (sumber HLS, penanda, privasi, latar, sampel, audit per kamera),
 * video langsung (`mse`) untuk semua kamera sesi hingga DETEKSI_SIMPANG_MSE_MAKS (bawaan `mse`; DETEKSI_SIMPANG_VIDEO=rgb = hanya JPEG), kunci kamera bergrup `simpang:<simpangId>`, detektor dari kolam bersama
 * (`KolamDetektor`), anggaran FPS dinamis, dan kait sampel yang juga meneruskan kedatangan ke lampu bayangan (S7).
 *
 * Env (opsional): DETEKSI_KAMERA_MAKS (bawaan dml 4, cpu 1), DETEKSI_FPS_TOTAL (bawaan dml 20, cpu 4),
 * DETEKSI_SIMPANG_VIDEO (`mse` bawaan | `rgb`), DETEKSI_SIMPANG_MSE_MAKS (bawaan 4; dibaca
 * `mseMaksEfektif`), DETEKSI_SIMPANG_MSE_PENONTON (penonton mse per kamera, bawaan 3), ditambah env
 * live yang sudah ada (DETEKSI_FPS_MAKS, DETEKSI_THREAD, DETEKSI_PROVIDER, ...). Log tanpa alamat kamera.
 */
import { koordinatorBayangan } from '../bayangan';
import { teeSampel } from '../bayangan/koordinator';
import { layananCctv } from '../cctv/layanan';
import { catatModul } from '../log/catat';
import { logger } from '../logger';
import { modelAktif } from '../model/simpan';
import { repoSimpang } from '../simpang/bawaan';
import { BATAS_FRAME_BERSAMA_MS, KolamDetektor } from './detektor-bersama';
import { type DepKoleksi, KoleksiLive, type KonfigKoleksi, MSE_MAKS_BAWAAN } from './koleksi-live';
import { lepasKunciGrup } from './kunci-kamera';
import { liveSatuAktif } from './live-aktif';
import { providerDariEnv } from './mesin-ort';
import { PantauOtomatis, pantauOtomatisAktif } from './pantau-otomatis';
import { PengelolaLive } from './pengelola';
import { buatDepBawaan, detektorUntuk, konfigDeteksi } from './pengelola-bawaan';

const env = (k: string) => process.env[k]?.trim() || '';

/** Angka env dalam rentang, atau null (kosong/tidak sah = bawaan menurut penyedia). */
function angkaAtauNull(k: string, min: number, maks: number): number | null {
  if (env(k) === '') return null;
  const n = Number(env(k));
  return Number.isFinite(n) && n >= min && n <= maks ? n : null;
}

export function konfigKoleksi(): KonfigKoleksi {
  const kam = angkaAtauNull('DETEKSI_KAMERA_MAKS', 1, 16);
  return {
    kameraMaks: kam === null ? null : Math.floor(kam),
    fpsTotal: angkaAtauNull('DETEKSI_FPS_TOTAL', 0.5, 240),
    fpsMaks: konfigDeteksi().fpsMaks,
    // DETEKSI_VIDEO=jpeg (cadangan global) mematikan sumber mse: simpang pun tetap rgb/jpeg.
    videoSimpang:
      env('DETEKSI_SIMPANG_VIDEO').toLowerCase() !== 'rgb' &&
      env('DETEKSI_VIDEO').toLowerCase() !== 'jpeg'
        ? 'mse'
        : 'rgb',
    mseMaks: angkaAtauNull('DETEKSI_SIMPANG_MSE_MAKS', 1, 16) ?? MSE_MAKS_BAWAAN,
  };
}

type G = typeof globalThis & {
  __koleksiLive?: KoleksiLive | null;
  __kolamDetektor?: KolamDetektor | null;
  __pantauOtomatis?: PantauOtomatis | null;
  __pengelolaLive?: {
    aktif: { kameraId: string } | null;
    namaAktif: string | null;
    tanpaDeteksi?: boolean;
  } | null;
};
const g = globalThis as G;

/** Kolam detektor bersama (singleton proses). Model aktif dibaca saat worker dibuat. */
export function kolamDetektor(): KolamDetektor {
  g.__kolamDetektor ??= new KolamDetektor({
    buatWorker: (p) => detektorUntuk(modelAktif(), konfigDeteksi().thread, 0.1, p),
    batasFrameMs: angkaAtauNull('DETEKSI_BATAS_FRAME_MS', 1000, 120_000) ?? BATAS_FRAME_BERSAMA_MS,
    provider: () => providerDariEnv(process.env.DETEKSI_PROVIDER).provider,
    log: catatModul(logger, 'deteksi'),
  });
  return g.__kolamDetektor;
}

let urutSesi = 0;

export function buatDepKoleksi(): DepKoleksi {
  const kolam = kolamDetektor();
  return {
    ambilSimpang(id) {
      const s = repoSimpang().ambil(id);
      return s ? { id: s.id, nama: s.nama, kaki: s.kaki } : null;
    },
    buatPengelola(kameraId, simpangId, fpsMaksDinamis, opsi) {
      const k = konfigDeteksi();
      const dep = buatDepBawaan();
      // Video langsung hanya untuk kamera yang ditetapkan koleksi (sampai batas MSE_MAKS); sisanya tanpa sumber mse.
      // `dep.buatSumberMse` tetap undefined bila DETEKSI_VIDEO=jpeg (cadangan global). Filter privasi per kamera
      // dipasang pengelola (encode ulang x264 menutup area privasi; malas: hanya selagi ada penonton video).
      const mse = opsi?.mse === true && Boolean(dep.buatSumberMse);
      return new PengelolaLive(
        {
          ...dep,
          periksaAwal: undefined, // penjaga "simpang aktif" hanya untuk mode satu kamera
          buatSumberMse: mse ? dep.buatSumberMse : undefined,
          // S7: kedatangan per frame juga ke koordinator lampu bayangan (galat bayangan ditelan).
          sampel: teeSampel(dep.sampel, koordinatorBayangan),
          fabrikDetektor: () => kolam.pegang(kameraId),
        },
        {
          fpsMaks: k.fpsMaks,
          dedup: k.dedup,
          antreanIo: k.antreanIo,
          // Pemilik unik per sesi: sesi lama yang macet (dibersihkan paksa) tidak melepas kunci sesi baru.
          kunci: { pemilik: `simpang:${kameraId}:${++urutSesi}`, grup: `simpang:${simpangId}` },
          fpsMaksDinamis,
          ...(mse
            ? {
                sesiMse: true,
                enkodeMalas: true,
                batasPenontonMse: angkaAtauNull('DETEKSI_SIMPANG_MSE_PENONTON', 1, 20) ?? 3,
              }
            : {}),
        },
      );
    },
    validasiAlamat: (kameraId) => layananCctv().pastikanAlamatAman(kameraId),
    provider: () => kolam.provider ?? providerDariEnv(process.env.DETEKSI_PROVIDER).provider,
    liveSatuAktif() {
      const a = liveSatuAktif();
      if (!a) return null;
      return {
        kameraId: a.kameraId,
        nama: g.__pengelolaLive?.namaAktif ?? null,
        tanpaDeteksi: g.__pengelolaLive?.tanpaDeteksi === true,
      };
    },
    pengelolaSatu: () => (g.__pengelolaLive as unknown as PengelolaLive | null | undefined) ?? null,
    konfig: konfigKoleksi,
    async paksaBersihkan(simpangId) {
      await kolam.tutupPaksa();
      lepasKunciGrup(`simpang:${simpangId}`);
    },
    log: catatModul(logger, 'live'),
  };
}

/** Singleton proses: satu koleksi live simpang untuk seluruh server. */
export function koleksiLive(): KoleksiLive {
  g.__koleksiLive ??= new KoleksiLive(buatDepKoleksi());
  return g.__koleksiLive;
}

/** Singleton supervisor pemantauan otomatis (`pantau-otomatis.ts`); mati bila `DETEKSI_PANTAU_OTOMATIS=0`. */
export function pantauOtomatis(): PantauOtomatis {
  g.__pantauOtomatis ??= new PantauOtomatis({
    aktif: () => pantauOtomatisAktif() && process.env.NODE_ENV !== 'test',
    daftarSimpang: () => repoSimpang().daftar(),
    koleksi: koleksiLive,
    log: catatModul(logger, 'pantau-otomatis'),
  });
  return g.__pantauOtomatis;
}

/** Dipanggil saat server menyala: mulai tick berkala (tidak melakukan apa pun bila dimatikan env / mode test). */
export function mulaiPantauOtomatis(): boolean {
  const p = pantauOtomatis();
  if (!p.ringkasan().aktif) return false;
  p.mulaiBerkala();
  return true;
}

/** Untuk tes: ganti (atau kosongkan dengan null) singleton. */
export function gantiKoleksiLive(k: KoleksiLive | null): void {
  g.__koleksiLive = k;
}
