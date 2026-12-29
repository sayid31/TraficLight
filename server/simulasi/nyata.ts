/**
 * Perakitan nyata `LayananSimulasi` (singleton proses di `globalThis`): Python dari `jalurPython()` (LATIH_PYTHON atau
 * `.venv`), `SIMULASI_SUMO_HOME` diteruskan sebagai `SUMO_HOME`; live/pra-label/latih dibaca lewat `globalThis`
 * tanpa membuat singleton baru.
 */

import { adaLiveAktif } from '../deteksi/live-aktif';
import { jalurPython } from '../latih/python';
import { logger } from '../logger';
import { dirSimulasi } from './jalur';
import { LayananSimulasi } from './layanan';

type G = typeof globalThis & {
  __layananSimulasi?: LayananSimulasi | null;
  __pengelolaLive?: { aktif: unknown } | null;
  __pralabel?: { berjalan: boolean };
  __layananLatih?: { alatSibuk: boolean } | null;
};
const g = globalThis as G;

export function buatLayananSimulasiNyata(): LayananSimulasi {
  const sumoHome = process.env.SIMULASI_SUMO_HOME?.trim();
  return new LayananSimulasi({
    dir: dirSimulasi(),
    python: () => jalurPython(),
    ...(sumoHome ? { sumoHome } : {}),
    liveAktif: adaLiveAktif, // live satu kamera ATAU live simpang
    pralabelSibuk: () => Boolean(g.__pralabel?.berjalan),
    latihSibuk: () => Boolean(g.__layananLatih?.alatSibuk),
    log: (pesan, meta) => logger.info(meta ?? {}, pesan),
  });
}

export function layananSimulasi(): LayananSimulasi {
  g.__layananSimulasi ??= buatLayananSimulasiNyata();
  return g.__layananSimulasi;
}

/** Untuk tes: ganti (atau kosongkan) singleton. */
export function gantiLayananSimulasi(l: LayananSimulasi | null): void {
  g.__layananSimulasi = l;
}
