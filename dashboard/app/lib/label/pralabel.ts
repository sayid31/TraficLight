/**
 * Logika murni pra-label (C4): usulan kotak dari model, IoU, penyaringan terhadap kotak yang sudah ada,
 * dan hit-test usulan. Usulan TIDAK pernah ikut disimpan sebelum diterima pengguna.
 */
import { dariYolo, type KotakLabel, luasKotak } from './kotak';

export const CONF_BAWAAN = 0.25;
export const CONF_MIN = 0.05;
export const CONF_MAKS = 0.9;
/** Usulan dengan IoU di atas ambang terhadap kotak yang sudah ada tidak ditampilkan. */
export const AMBANG_IOU = 0.7;
/** Kelas pra-label 0-6 (motor, mobil, bus, truk, sepeda, becak, bentor). Model bawaan hanya menghasilkan 0-3. */
export const KELAS_PRALABEL_MAKS = 6;

export interface Usulan extends KotakLabel {
  skor: number;
}

export interface UsulanApi {
  kelas: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
  skor: number;
}

type Persegi = Pick<KotakLabel, 'x1' | 'y1' | 'x2' | 'y2'>;

export function iou(a: Persegi, b: Persegi): number {
  const w = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
  const h = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
  if (w <= 0 || h <= 0) return 0;
  const irisan = w * h;
  const gabungan = luasKotak(a as KotakLabel) + luasKotak(b as KotakLabel) - irisan;
  return gabungan > 0 ? irisan / gabungan : 0;
}

/** Buang usulan yang tumpang tindih kuat (IoU > ambang) dengan kotak yang ada. */
export function saringUsulan<T extends Persegi>(
  usulan: readonly T[],
  ada: readonly Persegi[],
  ambang = AMBANG_IOU,
): T[] {
  return usulan.filter((u) => !ada.some((k) => iou(u, k) > ambang));
}

/** Respons server -> usulan (kelas di luar 0-6 dan skor/koordinat tak sah dibuang), ID mulai dari `idMulai`. */
export function usulanDariApi(daftar: readonly UsulanApi[], idMulai: number): Usulan[] {
  const out: Usulan[] = [];
  let id = idMulai;
  for (const d of daftar) {
    if (!Number.isInteger(d.kelas) || d.kelas < 0 || d.kelas > KELAS_PRALABEL_MAKS) continue;
    if (![d.cx, d.cy, d.w, d.h, d.skor].every(Number.isFinite) || d.w <= 0 || d.h <= 0) continue;
    out.push({ ...dariYolo(d, id++), skor: d.skor });
  }
  return out;
}

/** Usulan terkecil yang memuat titik norm (nx, ny), atau null. */
export function cariUsulan(usulan: readonly Usulan[], nx: number, ny: number): Usulan | null {
  let terbaik: Usulan | null = null;
  for (const u of usulan) {
    if (nx < u.x1 || nx > u.x2 || ny < u.y1 || ny > u.y2) continue;
    if (!terbaik || luasKotak(u) <= luasKotak(terbaik)) terbaik = u;
  }
  return terbaik;
}

export const jepitConf = (n: number): number =>
  Number.isFinite(n) ? Math.min(CONF_MAKS, Math.max(CONF_MIN, n)) : CONF_BAWAAN;

/** Respons pra-label basi bila klip atau frame aktif sudah berganti sejak permintaan dikirim. */
export const responsBasi = (
  minta: { klip: string; frame: string },
  kini: { klip: string; frame: string | null },
): boolean => minta.klip !== kini.klip || minta.frame !== kini.frame;
