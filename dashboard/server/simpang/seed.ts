/**
 * Seed simpang "Cacaban Magelang" (idempoten). Kaki hanya ditambahkan bila kameranya ada di daftar CCTV dan belum
 * tertaut ke simpang mana pun; simpang hanya dibuat bila minimal satu kamera ada. Edit manual tidak ditimpa.
 * Arah mengikuti nama kamera (usulan plan: arah datang ke simpang); PTZ tanpa arah. Tanpa membaca alamat CCTV.
 */
import type { RepoSimpang } from './repo';
import type { Arah } from './validasi';

export const ID_SIMPANG_CACABAN = 'cacaban-magelang';
export const KAKI_CACABAN: ReadonlyArray<{ kameraId: string; arah: Arah | null; urutan: number }> =
  [
    { kameraId: 'magelang-atcs-cctv-simpang-cacaban-timur', arah: 'T', urutan: 0 },
    { kameraId: 'magelang-atcs-cctv-simpang-cacaban-selatan', arah: 'S', urutan: 1 },
    { kameraId: 'magelang-atcs-cctv-simpang-cacaban-barat', arah: 'B', urutan: 2 },
    { kameraId: 'magelang-atcs-cctv-simpang-cacaban-ptz', arah: null, urutan: 3 },
  ];

export interface HasilSeed {
  simpangDibuat: boolean;
  kakiDitambah: string[];
  kameraTidakAda: string[];
}

export function seedSimpangCacaban(
  repo: RepoSimpang,
  kameraAda: (id: string) => boolean,
): HasilSeed {
  const hasil: HasilSeed = { simpangDibuat: false, kakiDitambah: [], kameraTidakAda: [] };
  const ada = KAKI_CACABAN.filter((k) => kameraAda(k.kameraId));
  hasil.kameraTidakAda = KAKI_CACABAN.filter((k) => !kameraAda(k.kameraId)).map((k) => k.kameraId);
  if (ada.length === 0) return hasil;
  if (repo.ambil(ID_SIMPANG_CACABAN) === null) {
    repo.buat(
      { id: ID_SIMPANG_CACABAN, nama: 'Simpang Cacaban Magelang', daerah: 'Magelang', kaki: [] },
      'seed',
    );
    hasil.simpangDibuat = true;
  }
  const sekarang = repo.ambil(ID_SIMPANG_CACABAN);
  for (const k of ada) {
    if (repo.simpangDariKamera(k.kameraId) !== null) continue;
    if (k.arah !== null && sekarang?.kaki.some((x) => x.arah === k.arah)) continue;
    repo.tambahKaki(ID_SIMPANG_CACABAN, {
      kameraId: k.kameraId,
      arah: k.arah,
      urutan: k.urutan,
      zona: null,
    });
    hasil.kakiDitambah.push(k.kameraId);
  }
  return hasil;
}
