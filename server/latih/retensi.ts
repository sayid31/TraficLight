/**
 * Retensi dan kuota klip latih. Murni: keputusan hapus dihitung dari metadata + jam yang disuntik.
 * Hanya klip yang dibuat server (punya `<nama>.json`) yang dihapus otomatis; klip manual (tanpa json,
 * mis. dari PANDUAN) tidak pernah disentuh, tetapi ikut dihitung di kuota.
 */
export interface KonfigLatih {
  /** Batas total ukuran `rekaman/` (byte). */
  kuotaByte: number;
  /** Klip tanpa frame dihapus setelah sekian jam sejak mulai rekam. */
  umurJam: number;
  /** Klip hitungan manual (GT) dihapus setelah sekian hari. */
  umurGtHari: number;
  /** Hapus klip non-GT segera setelah frame sukses diambil. */
  hapusSetelahFrame: boolean;
}

const angka = (t: string | undefined, bawaan: number, min: number, maks: number): number => {
  const s = t?.trim() ?? '';
  const n = Number(s);
  return s !== '' && Number.isFinite(n) && n >= min && n <= maks ? n : bawaan;
};

export function konfigLatihDariEnv(
  env: Record<string, string | undefined> = process.env,
): KonfigLatih {
  const v = env.LATIH_HAPUS_SETELAH_FRAME?.trim().toLowerCase() ?? '';
  return {
    kuotaByte: Math.round(angka(env.LATIH_KUOTA_MB, 3072, 50, 1_000_000) * 1024 * 1024),
    umurJam: angka(env.LATIH_UMUR_JAM, 48, 1, 24 * 365),
    umurGtHari: angka(env.LATIH_UMUR_GT_HARI, 14, 1, 3650),
    hapusSetelahFrame: !['0', 'false', 'tidak', 'off'].includes(v),
  };
}

export interface MetaKlip {
  kameraId: string;
  nama: string;
  /** ISO waktu mulai rekam. */
  mulai: string;
  durasiDetik: number;
  ukuranByte: number;
  privasi: boolean;
  gt: boolean;
  status: 'ok' | 'terpotong';
  /** ISO waktu frame sukses diambil (langkah 4); null = belum. */
  frameDiambil: string | null;
}

export type AlasanHapus = 'setelah_frame' | 'umur_tanpa_frame' | 'umur_gt';

/** null = simpan. `mulaiMs` = waktu mulai rekam (epoch ms). */
export function alasanHapus(
  meta: Pick<MetaKlip, 'gt' | 'frameDiambil'>,
  mulaiMs: number,
  sekarangMs: number,
  k: KonfigLatih,
): AlasanHapus | null {
  const umurMs = sekarangMs - mulaiMs;
  if (meta.gt) return umurMs > k.umurGtHari * 86_400_000 ? 'umur_gt' : null;
  if (meta.frameDiambil !== null && k.hapusSetelahFrame) return 'setelah_frame';
  return umurMs > k.umurJam * 3_600_000 ? 'umur_tanpa_frame' : null;
}

/** Sisa umur (jam) sebelum dihapus otomatis; null bila tidak ada batas (klip manual) atau sudah lewat. */
export function sisaUmurJam(
  meta: Pick<MetaKlip, 'gt'>,
  mulaiMs: number,
  sekarangMs: number,
  k: KonfigLatih,
): number | null {
  const batas = meta.gt ? k.umurGtHari * 24 : k.umurJam;
  const sisa = batas - (sekarangMs - mulaiMs) / 3_600_000;
  return sisa > 0 ? Math.round(sisa * 10) / 10 : 0;
}

export interface Kuota {
  kuotaByte: number;
  terpakaiByte: number;
  sisaByte: number;
  penuh: boolean;
}

export function hitungKuota(terpakaiByte: number, k: KonfigLatih): Kuota {
  const sisaByte = Math.max(0, k.kuotaByte - terpakaiByte);
  return { kuotaByte: k.kuotaByte, terpakaiByte, sisaByte, penuh: sisaByte <= 0 };
}
