/**
 * Jalur penyimpanan simulasi lampu: `SIMULASI_DIR` (bawaan `dashboard/storage/simulasi`) berisi `skenario/<id>.json`,
 * `hasil/<hid>.json`, dan `kerja/<hid>/` (sementara). Id selalu divalidasi dengan regex ketat sebelum jadi jalur.
 */
import path from 'node:path';
import { DIR_DASHBOARD } from '../latih/jalur';

export function dirSimulasi(env: Record<string, string | undefined> = process.env): string {
  const v = env.SIMULASI_DIR?.trim();
  return v ? path.resolve(v) : path.resolve(DIR_DASHBOARD, 'storage', 'simulasi');
}
export const dirSkenario = (dir: string) => path.join(dir, 'skenario');
export const dirHasil = (dir: string) => path.join(dir, 'hasil');
export const dirKerja = (dir: string) => path.join(dir, 'kerja');

export const RE_ID_SKENARIO = /^s[0-9a-f]{12}$/;
export const RE_ID_HASIL = /^h[0-9a-f]{12}$/;
export const idSkenarioSah = (v: unknown): v is string =>
  typeof v === 'string' && RE_ID_SKENARIO.test(v);
export const idHasilSah = (v: unknown): v is string => typeof v === 'string' && RE_ID_HASIL.test(v);

const acak = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);
export const idSkenarioBaru = () => `s${acak()}`;
export const idHasilBaru = () => `h${acak()}`;
