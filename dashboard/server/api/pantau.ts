/**
 * Ringkasan Layar pantau: GET /api/app/pantau (semua peran yang login). Per kamera dari daftar CCTV + `klip-uji`:
 * status hidup/mati, ada penanda, angka terakhir dari tabel sampel, dan usia data. Tanpa alamat kamera, tanpa video,
 * dan TIDAK membuka sesi live (hanya membaca SQLite + status CCTV yang sudah di-cache server).
 */
import { Elysia } from 'elysia';
import { layananCctv } from '../cctv/layanan';
import { pesanGalatAman } from '../cctv/penyamaran';
import { resolveActor } from '../guard';
import { logger } from '../logger';
import { versiAktif } from '../penanda/layanan';
import {
  AMBANG_TERKINI_MS,
  JENDELA_ARUS_MS,
  type KameraPantau,
  type MasukanKamera,
  susunRingkasan,
} from '../sampel/ringkasan';

/** Sama dengan `ID_REKAMAN` di server/deteksi/pengelola.ts (tidak diimpor supaya modul deteksi tidak ikut dimuat). */
const ID_KLIP_UJI = 'klip-uji';

export interface RingkasanPantau {
  dibuat: string;
  ambangTerkiniDetik: number;
  jendelaArusMenit: number;
  /** Daftar CCTV gagal dibaca (kamera CCTV tidak tampil). */
  daftarGagal: boolean;
  kamera: KameraPantau[];
}

type G = typeof globalThis & {
  __pengelolaLive?: { aktif: { kameraId: string } | null } | null;
};

function adaPenanda(id: string): boolean {
  try {
    return versiAktif(id) !== null;
  } catch {
    return false; // id di luar pola penanda: dianggap tanpa penanda
  }
}

export function bacaRingkasanPantau(sekarang = Date.now()): RingkasanPantau {
  const masukan: MasukanKamera[] = [];
  let daftarGagal = false;
  try {
    const { daftar, status } = layananCctv();
    const isi = daftar.muat();
    status.jadwalkan(isi.kamera.map((k) => k.id));
    for (const k of isi.kamera)
      masukan.push({
        id: k.id,
        nama: k.nama,
        lokasi: k.lokasi,
        jenis: 'cctv',
        status: status.keadaan(k.id).status,
      });
  } catch (e) {
    daftarGagal = true;
    logger.error({ galat: pesanGalatAman(e) }, 'pantau: daftar CCTV gagal dibaca');
  }
  if (!masukan.some((k) => k.id === ID_KLIP_UJI))
    masukan.push({
      id: ID_KLIP_UJI,
      nama: 'Klip uji (rekaman)',
      lokasi: 'Rekaman',
      jenis: 'rekaman',
      status: null,
    });
  const sesi = (globalThis as G).__pengelolaLive?.aktif?.kameraId ?? null;
  return {
    dibuat: new Date(sekarang).toISOString(),
    ambangTerkiniDetik: AMBANG_TERKINI_MS / 1000,
    jendelaArusMenit: JENDELA_ARUS_MS / 60_000,
    daftarGagal,
    kamera: susunRingkasan(masukan, { sesiAktif: sesi, adaPenanda, sekarang }),
  };
}

export const pantauApi = new Elysia()
  .derive(async ({ request }) => ({ actor: await resolveActor(request) }))
  .onBeforeHandle(({ actor, status }) => {
    if (!actor)
      return status(401, { error: 'Silakan masuk terlebih dahulu.', code: 'UNAUTHORIZED' });
  })
  .get('/pantau', ({ set }) => {
    set.headers['cache-control'] = 'no-store';
    return bacaRingkasanPantau();
  });
