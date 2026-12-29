/**
 * Perakitan nyata `PengelolaLive` (singleton proses): sumber CCTV/klip uji, model ONNX, penanda dari SQLite,
 * privasi, latar rekaman, audit. Env (semua opsional): DETEKSI_FPS_MAKS (bawaan 8), DETEKSI_THREAD (bawaan 8),
 * DETEKSI_VIDEO (`jpeg` = paksa mode JPEG; bawaan video langsung `mse`),
 * DETEKSI_MODEL (bawaan `storage/model/yolo26s-448x960.onnx`), DETEKSI_MODEL_TINGGI/DETEKSI_MODEL_LEBAR (bawaan dibaca
 * dari nama berkas `-<tinggi>x<lebar>`, lalu 448 x 960), DETEKSI_KLIP
 * (bawaan `../riset/asset/clip_60s.mp4`), DETEKSI_LATAR (bawaan `../riset/asset/latar.png`), CCTV_PRIVASI, FFMPEG_PATH,
 * DETEKSI_DEDUP (bawaan 1 = anti-kotak-ganda nyala; 0 = mati, setara Python), ANTREAN_IO_* dan ANTREAN_KUNCI*
 * (ambang antrean input-output dan kotak terkunci, lihat `server/lalin/antrean-io.ts`).
 * Log hanya memuat id kamera dan kategori, TIDAK pernah alamat.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AUDIT_ACTIONS, audit } from '../audit';
import { muatLatarCctv } from '../cctv/latar';
import { layananCctv } from '../cctv/layanan';
import { turunanRahasia } from '../cctv/penyamaran';
import { bacaPrivasi } from '../cctv/snapshot';
import { opsiAntreanIoDariEnv } from '../lalin/antrean-io';
import { type Citra, citraDariBytes } from '../lalin/citra';
import { dedupDariEnv } from '../lalin/dedup';
import { catatModul } from '../log/catat';
import { logger } from '../logger';
import { type ModelTerpilih, modelAktif, ukuranMasukan } from '../model/simpan';
import { versiAktif } from '../penanda/layanan';
import { penulisSampelBawaan } from '../sampel';
import { SumberFfmpegMse } from './aliran-mse';
import { BerkasVideo } from './berkas';
import { DetektorWorker, sesuaikanKepala } from './detektor';
import { jalurFfmpeg } from './ffmpeg';
import { Hls } from './hls';
import { liveSatuBersamaAktif } from './kunci-kamera';
import { liveSimpangAktif } from './live-aktif';
import type { ProviderOrt } from './mesin-ort';
import {
  type DepPengelola,
  GalatLive,
  ID_REKAMAN,
  PengelolaLive,
  type PeristiwaAuditLive,
  SAMBUNG_LIVE,
} from './pengelola';
import { fabrikPengodeFfmpeg } from './pengode-jpeg';
import { gerbangBerat, pesanGerbang } from './tugas-berat';

// `import.meta.dir` hanya ada di Bun; module runner Vite (SSR dev) hanya punya `import.meta.url`.
const DIR_DASHBOARD = path.resolve(
  import.meta.dir ?? path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const env = (k: string) => process.env[k]?.trim() || '';
const angka = (k: string, bawaan: number, min: number, maks: number) => {
  const n = Number(env(k));
  return Number.isFinite(n) && n >= min && n <= maks && env(k) !== '' ? n : bawaan;
};

export const STRIDE_REKAMAN = 3;

// Ukuran masukan dipindah ke `server/model/simpan.ts` (dipakai juga resolver model aktif); diekspor ulang di sini.
export { ukuranMasukan };

export function konfigDeteksi() {
  return {
    fpsMaks: angka('DETEKSI_FPS_MAKS', 8, 0.5, 30),
    thread: Math.round(angka('DETEKSI_THREAD', 8, 1, 64)),
    model:
      env('DETEKSI_MODEL') || path.resolve(DIR_DASHBOARD, 'storage/model/yolo26s-448x960.onnx'),
    ...ukuranMasukan(env('DETEKSI_MODEL'), env('DETEKSI_MODEL_TINGGI'), env('DETEKSI_MODEL_LEBAR')),
    klip: env('DETEKSI_KLIP') || path.resolve(DIR_DASHBOARD, '../riset/asset/clip_60s.mp4'),
    latar: env('DETEKSI_LATAR') || path.resolve(DIR_DASHBOARD, '../riset/asset/latar.png'),
    privasi: () => env('CCTV_PRIVASI') || path.resolve(DIR_DASHBOARD, 'storage/privasi-cctv.json'),
    dedup: dedupAman(process.env.DETEKSI_DEDUP),
    antreanIo: opsiAntreanIoDariEnv(process.env),
  };
}

/** DETEKSI_DEDUP tidak dikenal = nyala (bawaan) + peringatan log, supaya salah ketik tidak menjatuhkan server. */
function dedupAman(nilai: string | undefined): boolean {
  try {
    return dedupDariEnv(nilai);
  } catch (e) {
    logger.warn({ galat: e instanceof Error ? e.message : String(e) }, 'DETEKSI_DEDUP diabaikan');
    return true;
  }
}

const cacheLatar = new Map<string, Promise<Citra | null>>();

/** Gambar latar dari berkas lokal (PNG) lewat ffmpeg -> rgb24 di memori. null bila tidak ada/ukuran beda. */
export function muatLatarBerkas(
  jalur: string,
  lebar: number,
  tinggi: number,
): Promise<Citra | null> {
  const kunci = `${jalur}|${lebar}x${tinggi}`;
  let p = cacheLatar.get(kunci);
  if (!p) {
    p = (async () => {
      if (!existsSync(jalur)) return null;
      const proses = Bun.spawn(
        [
          jalurFfmpeg(),
          '-hide_banner',
          '-loglevel',
          'error',
          '-nostdin',
          '-i',
          jalur,
          '-frames:v',
          '1',
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgb24',
          'pipe:1',
        ],
        { stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' },
      );
      const data = new Uint8Array(
        await new Response(proses.stdout as ReadableStream).arrayBuffer(),
      );
      await proses.exited;
      return data.length === lebar * tinggi * 3 ? citraDariBytes(data, lebar, tinggi) : null;
    })().catch(() => null);
    cacheLatar.set(kunci, p);
  }
  return p;
}

/** Jalur berkas model yang benar-benar dimuat (bawaan: disesuaikan kepala seperti DetektorWorker). */
export function jalurModelNyata(m: ModelTerpilih): string {
  if (m.jalurTetap) return m.jalur;
  try {
    return sesuaikanKepala({ model: m.jalur, H: m.tinggi }, process.env).model;
  } catch {
    return m.jalur; // DETEKSI_KEPALA salah ketik: galat jelas muncul saat model dimuat
  }
}

/** Detektor worker untuk satu model terpilih. `provider` diisi = paksa penyedia itu (kolam bersama, S4). */
export function detektorUntuk(
  m: ModelTerpilih,
  intra: number,
  conf: number,
  provider?: ProviderOrt,
): DetektorWorker {
  return new DetektorWorker({
    model: m.jalur,
    H: m.tinggi,
    W: m.lebar,
    intra,
    conf,
    ...(m.jalurTetap ? { jalurTetap: true } : {}),
    ...(provider ? { provider } : {}),
  });
}

export function buatDepBawaan(): DepPengelola {
  const k = konfigDeteksi();
  // Model aktif dibaca SEKALI per sesi (di `periksa`, sinkron sebelum sesi dibuat) lalu dipakai untuk detektor
  // (termasuk detektor pengganti dalam sesi yang sama) dan audit. Hanya satu sesi live per proses.
  let modelSesi: ModelTerpilih | null = null;
  return {
    // Selagi live simpang berjalan: kamera bagian simpang dan sumber rekaman ditolak (kode jelas, sebelum kunci
    // kamera diperiksa); kamera di luar simpang boleh sebagai sesi "video saja" (tanpa detektor; wajib mse, dicek
    // pengelola). `DETEKSI_LIVE_SATU_BERSAMA=0` = perilaku lama (semua ditolak).
    periksaAwal(kameraId, sumber) {
      const s = liveSimpangAktif();
      if (!s) return;
      if (!liveSatuBersamaAktif() || sumber === 'rekaman' || s.kameraIds.includes(kameraId))
        throw new GalatLive(
          'SIMPANG_AKTIF',
          `Live simpang "${s.nama}" sedang berjalan. Hentikan live simpang itu dulu, atau tonton lewat Layar pantau.`,
        );
      return { tanpaDeteksi: true };
    },
    periksa(kameraId, sumber, opsi) {
      // Validasi/banding model memegang CPU penuh: sesi live baru ditolak sampai tugas itu selesai.
      if (gerbangBerat()) throw new GalatLive('SERVER_SIBUK', pesanGerbang());
      // Model aktif dibaca setiap sesi mulai (versi unggahan bisa berganti tanpa restart server). Sesi video saja
      // tidak memakai model, jadi tidak memeriksanya.
      const m = modelAktif();
      if (!opsi?.tanpaDeteksi && !existsSync(jalurModelNyata(m)))
        throw new GalatLive('MODEL_TIDAK_ADA', 'Berkas model deteksi belum ada di server.');
      if (sumber === 'rekaman') {
        if (!existsSync(k.klip))
          throw new GalatLive('REKAMAN_TIDAK_ADA', 'Berkas rekaman uji tidak ada di server.');
        modelSesi = m;
        return;
      }
      const { daftar, snapshot } = layananCctv();
      if (!daftar.cari(kameraId))
        throw new GalatLive('KAMERA_TIDAK_ADA', 'Kamera tidak ada di daftar CCTV.');
      if (!daftar.urlUntuk(kameraId))
        throw new GalatLive('KAMERA_TIDAK_ADA', 'Alamat kamera belum tersedia di server.');
      if (snapshot.kameraAktif !== null)
        throw new GalatLive(
          'KAMERA_SIBUK',
          'Satu kamera sedang diambil gambarnya. Tunggu beberapa detik, lalu coba lagi.',
        );
      modelSesi = m;
    },
    async validasiAlamat(kameraId, sumber) {
      if (sumber === 'rekaman') return;
      try {
        await layananCctv().pastikanAlamatAman(kameraId);
      } catch {
        throw new GalatLive('HOST_DILARANG', 'Alamat kamera ini tidak diizinkan.');
      }
    },
    buatSumber(kameraId, sumber, fpsMaks) {
      if (sumber === 'rekaman') {
        return {
          sumber: BerkasVideo({ jalur: k.klip, stride: STRIDE_REKAMAN, label: ID_REKAMAN }),
          fpsEfektif: (info) => (info.fps ?? 30) / STRIDE_REKAMAN,
          rahasia: [],
        };
      }
      const url = layananCctv().daftar.urlUntuk(kameraId);
      if (!url) throw new GalatLive('KAMERA_TIDAK_ADA', 'Alamat kamera belum tersedia di server.');
      return {
        sumber: Hls({
          url,
          label: kameraId,
          kameraId,
          fpsMaks,
          kapasitas: 1,
          kebijakan: 'terbaru',
          sambung: SAMBUNG_LIVE,
        }),
        fpsEfektif: () => fpsMaks,
        rahasia: turunanRahasia(url),
      };
    },
    // DETEKSI_VIDEO=jpeg memaksa mode JPEG (cadangan); selain itu video langsung `mse` bila klien mendukung.
    buatSumberMse:
      env('DETEKSI_VIDEO').toLowerCase() === 'jpeg'
        ? undefined
        : (kameraId, sumber, fpsMaks, filterPrivasi, opsi) => {
            if (sumber === 'rekaman') {
              return {
                sumber: new SumberFfmpegMse({
                  sumber: k.klip,
                  jenis: 'berkas',
                  label: ID_REKAMAN,
                  fpsMaks,
                  filterPrivasi,
                  sambungUlang: false,
                  enkodeMalas: opsi?.enkodeMalas === true,
                }),
                fpsEfektif: () => fpsMaks,
                rahasia: [],
              };
            }
            const url = layananCctv().daftar.urlUntuk(kameraId);
            if (!url)
              throw new GalatLive('KAMERA_TIDAK_ADA', 'Alamat kamera belum tersedia di server.');
            return {
              sumber: new SumberFfmpegMse({
                sumber: url,
                jenis: 'hls',
                label: kameraId,
                kameraId,
                fpsMaks,
                filterPrivasi,
                sambung: SAMBUNG_LIVE,
                sambungUlang: true,
                enkodeMalas: opsi?.enkodeMalas === true,
                tanpaFrame: opsi?.tanpaFrame === true,
              }),
              fpsEfektif: () => fpsMaks,
              rahasia: turunanRahasia(url),
            };
          },
    fabrikDetektor: () => detektorUntuk(modelSesi ?? modelAktif(), k.thread, 0.1),
    fabrikPengode: fabrikPengodeFfmpeg,
    muatPenanda(kameraId) {
      try {
        return versiAktif(kameraId)?.konfig ?? null;
      } catch {
        return null; // id yang tidak memenuhi aturan id penanda (mis. huruf besar) = tanpa penanda
      }
    },
    muatPrivasi: (kameraId) => bacaPrivasi(k.privasi(), kameraId),
    // CCTV: `storage/frame/<id>/latar.png` (dibuat tombol "Buat gambar latar"); ukuran beda = null.
    muatLatar: async (kameraId, sumber, lebar, tinggi) =>
      sumber === 'rekaman'
        ? muatLatarBerkas(k.latar, lebar, tinggi)
        : muatLatarCctv(kameraId, lebar, tinggi).citra,
    infoLatar: (kameraId, sumber, lebar, tinggi) =>
      sumber === 'cctv' ? muatLatarCctv(kameraId, lebar, tinggi).info : null,
    namaKamera: (kameraId, sumber) =>
      sumber === 'rekaman' ? 'Rekaman uji' : layananCctv().daftar.cari(kameraId)?.nama || null,
    audit(e: PeristiwaAuditLive) {
      const mulai = e.aksi === 'mulai';
      void audit({
        actor: e.konteks.actor,
        headers: e.konteks.headers,
        action: mulai ? AUDIT_ACTIONS.LIVE_MULAI : AUDIT_ACTIONS.LIVE_HENTI,
        targetType: 'kamera',
        targetId: e.kameraId,
        summary: mulai
          ? `Sesi live dimulai (${e.sumber}) pada ${e.kameraId}`
          : `Sesi live dihentikan (${e.alasan ?? '-'}) pada ${e.kameraId}`,
        meta: {
          kameraId: e.kameraId,
          sumber: e.sumber,
          ...(mulai ? { model: (modelSesi ?? modelAktif()).id } : {}),
          ...(e.alasan ? { alasan: e.alasan } : {}),
          ...(e.durasiMs !== undefined ? { durasiMs: Math.round(e.durasiMs) } : {}),
          ...(e.frame !== undefined ? { frame: e.frame } : {}),
          ...(e.penontonMaks !== undefined ? { penontonMaks: e.penontonMaks } : {}),
        },
      });
    },
    log: catatModul(logger, 'live'),
    sampel: penulisSampelBawaan(),
  };
}

type G = typeof globalThis & { __pengelolaLive?: PengelolaLive | null };
const g = globalThis as G;

/** Singleton proses: hanya SATU sesi live untuk seluruh server (banyak penonton boleh menontonnya). */
export function pengelolaLive(): PengelolaLive {
  const k = konfigDeteksi();
  g.__pengelolaLive ??= new PengelolaLive(buatDepBawaan(), {
    fpsMaks: k.fpsMaks,
    dedup: k.dedup,
    antreanIo: k.antreanIo,
  });
  return g.__pengelolaLive;
}

/** Untuk tes: ganti (atau kosongkan dengan null) singleton. */
export function gantiPengelolaLive(p: PengelolaLive | null): void {
  g.__pengelolaLive = p;
}

/**
 * Kamera CCTV diubah/dihapus: hentikan (atau mulai ulang bila `ulang`) sesi live kamera itu, baik live satu kamera
 * maupun simpang. Hanya membaca singleton yang sudah ada di `globalThis` (tidak membuat atau menyalakan apa pun).
 * true bila ada sesi yang terkena.
 */
export async function hentikanKamera(kameraId: string, ulang: boolean): Promise<boolean> {
  const koleksi = (
    globalThis as {
      __koleksiLive?: { hentikanKamera(id: string, ulang: boolean): Promise<boolean> } | null;
    }
  ).__koleksiLive;
  const a = (await g.__pengelolaLive?.hentikanKamera(kameraId, ulang)) ?? false;
  const b = (await koleksi?.hentikanKamera(kameraId, ulang)) ?? false;
  return a || b;
}
