/**
 * Gerbang tugas berat (bagian H, G): validasi model, banding model, dan simulasi lampu (SUMO) memakai CPU penuh, jadi saling meniadakan dengan
 * sesi live, pra-label, dan tugas alat latih Python. Modul kecil TANPA impor (dipakai pengelola live, pra-label,
 * layanan latih, dan layanan model tanpa saling mengimpor). State di `globalThis` (satu proses, dua salinan bundel).
 *
 * - `ambilGerbangBerat(jenis)`: berhasil bila kosong; pemanggil WAJIB memeriksa live/pra-label/latih sebelumnya.
 * - Selama gerbang dipegang: live baru ditolak `SERVER_SIBUK`, pra-label ditolak, alat latih Python ditolak.
 * - Kunci klip: klip yang sedang diputar ulang (banding) tidak boleh dihapus manual maupun oleh retensi.
 */
export type JenisTugasBerat = 'validasi' | 'banding' | 'simulasi' | 'hitung';

type G = typeof globalThis & {
  __gerbangBerat?: { jenis: JenisTugasBerat; sejak: number } | null;
  __klipTerkunci?: Map<string, number>;
};
const g = globalThis as G;

/** Tugas berat yang sedang memegang gerbang, atau null. */
export function gerbangBerat(): { jenis: JenisTugasBerat; sejak: number } | null {
  return g.__gerbangBerat ?? null;
}

/** Ambil gerbang; false bila sudah dipegang tugas lain. */
export function ambilGerbangBerat(jenis: JenisTugasBerat): boolean {
  if (g.__gerbangBerat) return false;
  g.__gerbangBerat = { jenis, sejak: Date.now() };
  return true;
}

/** Lepas gerbang (idempoten). */
export function lepasGerbangBerat(): void {
  g.__gerbangBerat = null;
}

/** Pesan seragam untuk penolakan karena gerbang dipegang. */
export function pesanGerbang(): string {
  const j = g.__gerbangBerat?.jenis;
  if (j === 'simulasi')
    return 'Server sedang menjalankan simulasi lampu. Tunggu tugas itu selesai atau batalkan.';
  if (j === 'hitung')
    return 'Server sedang membandingkan hitungan manual dengan mesin. Tunggu tugas itu selesai atau batalkan.';
  return `Server sedang menjalankan ${j === 'banding' ? 'banding' : 'validasi'} model. Tunggu tugas itu selesai atau batalkan.`;
}

const klip = (): Map<string, number> => {
  g.__klipTerkunci ??= new Map();
  return g.__klipTerkunci;
};

/** Kunci klip (boleh bertumpuk); mengembalikan pelepas (idempoten). */
export function kunciKlip(nama: string): () => void {
  const m = klip();
  m.set(nama, (m.get(nama) ?? 0) + 1);
  let dilepas = false;
  return () => {
    if (dilepas) return;
    dilepas = true;
    const n = (m.get(nama) ?? 1) - 1;
    if (n <= 0) m.delete(nama);
    else m.set(nama, n);
  };
}

export function klipTerkunci(nama: string): boolean {
  return (klip().get(nama) ?? 0) > 0;
}
