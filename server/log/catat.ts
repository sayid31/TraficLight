/**
 * Pembungkus log modul: modul-modul server mencatat lewat `(pesan, meta) => ...` tanpa level. `catatModul`
 * memilih level pino dari `meta.level` (bila ada) atau dari kata kunci pesan, supaya kegagalan tampil sebagai
 * warn/error di Server log, bukan tenggelam sebagai info.
 */
import type { Logger } from 'pino';
import type { ModulLog } from './format';

export type LevelCatat = 'info' | 'warn' | 'error';

const POLA_ERROR = /\b(fatal|crash|tak terduga|tidak terduga)\b/i;
const POLA_WARN =
  /gagal|galat|ditolak|terputus|menyerah|dibatalkan|kapasitas penuh|batas waktu|timeout|tidak (?:bisa|dapat)|\bmati\b/i;

/** Level untuk satu baris log: `meta.level` menang; selain itu dari kata kunci pesan. */
export function levelUntuk(pesan: string, meta?: Record<string, unknown>): LevelCatat {
  const l = meta?.level;
  if (l === 'info' || l === 'warn' || l === 'error') return l;
  if (POLA_ERROR.test(pesan)) return 'error';
  if (POLA_WARN.test(pesan)) return 'warn';
  return 'info';
}

export type CatatModul = (pesan: string, meta?: Record<string, unknown>) => void;

export function catatModul(
  logger: Pick<Logger, 'info' | 'warn' | 'error'>,
  modul?: ModulLog,
): CatatModul {
  return (pesan, meta) => {
    const level = levelUntuk(pesan, meta);
    // `level` di meta bentrok dengan field level pino: jangan diteruskan.
    const { level: _l, ...sisa } = meta ?? {};
    logger[level](modul ? { modul, ...sisa } : sisa, pesan);
  };
}
