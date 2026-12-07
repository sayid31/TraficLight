/**
 * Perakitan bawaan penulis sampel (singleton proses) untuk pengelola sesi live: batch 10 baris (±10 detik) ke
 * SQLite + jadwal retensi tiap jam. Env opsional: SAMPEL_REKAMAN=0 = sampel mode rekaman (`klip-uji`) tidak disimpan
 * (bawaan: disimpan dengan sumber 'rekaman').
 */
import { logger } from '../logger';
import { PenulisSampel } from './penulis';
import { mulaiJadwalRetensi, simpanBatch } from './penyimpanan';

type G = typeof globalThis & { __penulisSampel?: PenulisSampel };

export function rekamanDisimpan(): boolean {
  const v = process.env.SAMPEL_REKAMAN?.trim().toLowerCase() ?? '';
  return !['0', 'false', 'tidak', 'off'].includes(v);
}

export function penulisSampelBawaan(): PenulisSampel {
  const g = globalThis as G;
  if (!g.__penulisSampel) {
    const log = (pesan: string, meta?: Record<string, unknown>) => logger.info(meta ?? {}, pesan);
    g.__penulisSampel = new PenulisSampel({
      simpan: simpanBatch,
      ukuranBatch: 10,
      rekaman: rekamanDisimpan(),
      log,
    });
    mulaiJadwalRetensi(log);
  }
  return g.__penulisSampel;
}
