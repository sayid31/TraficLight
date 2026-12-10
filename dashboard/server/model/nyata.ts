/**
 * Perakitan nyata `LayananModel` (singleton proses di `globalThis`): pemeriksa ONNX subproses, detektor worker,
 * klip (`klip-uji` = DETEKSI_KLIP, atau klip latih di `latih/rekaman`), live (`pengelolaLive().mulaiUlang`),
 * pra-label, alat latih, audit. Live/pra-label/latih dibaca lewat `globalThis` tanpa membuat singleton baru.
 */
import { existsSync } from 'node:fs';
import { AUDIT_ACTIONS, type AuditAction, audit } from '../audit';
import { muatLatarCctv } from '../cctv/latar';
import { BerkasVideo } from '../deteksi/berkas';
import { probeStderr } from '../deteksi/ffmpeg';
import { koleksiLive } from '../deteksi/koleksi-bawaan';
import { adaLiveAktif, liveSimpangAktif } from '../deteksi/live-aktif';
import { ID_REKAMAN } from '../deteksi/pengelola';
import {
  detektorUntuk,
  konfigDeteksi,
  muatLatarBerkas,
  pengelolaLive,
} from '../deteksi/pengelola-bawaan';
import { parseUkuranStderr } from '../deteksi/sumber';
import { dirLatih, jalurKlip } from '../latih/jalur';
import { namaKlipSah } from '../latih/nama';
import { bacaMeta } from '../latih/rekam';
import { logger } from '../logger';
import { versiAktif } from '../penanda/layanan';
import { strideUntuk } from './banding';
import { type AksiAuditModel, type KlipBanding, LayananModel } from './layanan';
import { dirModel } from './simpan';
import { GalatModel, periksaOnnxSubproses } from './validasi';

/** Durasi (detik) dari stderr `ffmpeg -i` ("Duration: 00:01:00.00"); null bila tidak ada. */
export function durasiDariStderr(teks: string): number | null {
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(teks);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

async function bukaKlipNyata(klip: string): Promise<KlipBanding> {
  const k = konfigDeteksi();
  let jalur: string;
  let kameraId: string | null;
  let latar: KlipBanding['latar'];
  if (klip === ID_REKAMAN) {
    jalur = k.klip;
    kameraId = ID_REKAMAN;
    latar = (l, t) => muatLatarBerkas(k.latar, l, t);
  } else {
    if (!namaKlipSah(klip)) throw new GalatModel(400, 'NAMA_TIDAK_VALID', 'Nama klip tidak valid.');
    if (g.__layananLatih?.perekam?.namaAktif === klip)
      throw new GalatModel(
        409,
        'KLIP_SEDANG_DIREKAM',
        'Klip ini sedang direkam. Tunggu sampai selesai.',
      );
    const j = jalurKlip(dirLatih(), klip);
    jalur = j.mp4;
    kameraId = bacaMeta(j.json)?.kameraId ?? null;
    const id = kameraId;
    latar = async (l, t) => (id ? muatLatarCctv(id, l, t).citra : null);
  }
  if (!existsSync(jalur)) throw new GalatModel(404, 'KLIP_TIDAK_ADA', 'Klip tidak ditemukan.');
  let penanda: KlipBanding['penanda'] = null;
  let versiPenanda: number | null = null;
  if (kameraId) {
    try {
      const v = versiAktif(kameraId);
      penanda = v?.konfig ?? null;
      versiPenanda = v?.nomor ?? null;
    } catch {
      penanda = null;
    }
  }
  const stderr = await probeStderr(jalur, {});
  const ukuran = parseUkuranStderr(stderr);
  if (!ukuran) throw new GalatModel(422, 'KLIP_TIDAK_VALID', 'Klip tidak bisa dibaca.');
  const fpsVideo = ukuran.fps ?? 30;
  const stride = strideUntuk(fpsVideo);
  const durasi = durasiDariStderr(stderr);
  return {
    sumber: BerkasVideo({
      jalur,
      stride,
      label: klip === ID_REKAMAN ? ID_REKAMAN : 'klip-latih',
      lebar: ukuran.lebar,
      tinggi: ukuran.tinggi,
      fps: fpsVideo,
    }),
    fpsVideo,
    stride,
    perkiraanFrame: durasi ? Math.max(1, Math.ceil((durasi * fpsVideo) / stride)) : null,
    penanda,
    versiPenanda,
    latar,
  };
}

type G = typeof globalThis & {
  __layananModel?: LayananModel | null;
  __pengelolaLive?: { aktif: unknown } | null;
  __pralabel?: { berjalan: boolean; tutup(): Promise<void> };
  __layananLatih?: { alatSibuk: boolean; perekam?: { namaAktif: string | null } } | null;
};
const g = globalThis as G;

const PETA_AUDIT: Record<AksiAuditModel, AuditAction> = {
  unggah: AUDIT_ACTIONS.LATIH_MODEL_UNGGAH,
  aktifkan: AUDIT_ACTIONS.LATIH_MODEL_AKTIFKAN,
  kembalikan: AUDIT_ACTIONS.LATIH_MODEL_KEMBALIKAN,
  hapus: AUDIT_ACTIONS.LATIH_MODEL_HAPUS,
  banding: AUDIT_ACTIONS.LATIH_MODEL_BANDING,
};

export function buatLayananModelNyata(): LayananModel {
  const k = konfigDeteksi();
  return new LayananModel({
    dir: dirModel(),
    pemeriksa: (jalur, sinyal) => periksaOnnxSubproses(jalur, { sinyal }),
    fabrikDetektor: (m) => detektorUntuk(m, k.thread, 0.1),
    bukaKlip: bukaKlipNyata,
    liveAktif: adaLiveAktif, // live satu kamera ATAU live simpang
    // Live simpang aktif: semua kameranya dimulai ulang dengan model baru; selain itu live satu kamera.
    mulaiUlangLive: (antara) =>
      liveSimpangAktif() ? koleksiLive().mulaiUlang(antara) : pengelolaLive().mulaiUlang(antara),
    pralabelSibuk: () => Boolean(g.__pralabel?.berjalan),
    tutupPralabel: async () => {
      const p = g.__pralabel;
      if (p && !p.berjalan) await p.tutup();
    },
    latihSibuk: () => Boolean(g.__layananLatih?.alatSibuk),
    latarBerjalan: () => pengelolaLive().adaPendengarFrame,
    dedup: k.dedup,
    antreanIo: k.antreanIo,
    audit(e) {
      void audit({
        actor: e.konteks.actor,
        headers: e.konteks.headers,
        action: PETA_AUDIT[e.aksi],
        targetType: 'model',
        targetId: e.targetId,
        summary: e.ringkas,
        meta: e.meta,
      });
    },
    log: (pesan, meta) => logger.info(meta ?? {}, pesan),
  });
}

export function layananModel(): LayananModel {
  g.__layananModel ??= buatLayananModelNyata();
  return g.__layananModel;
}

/** Untuk tes: ganti (atau kosongkan) singleton. */
export function gantiLayananModel(l: LayananModel | null): void {
  g.__layananModel = l;
}
