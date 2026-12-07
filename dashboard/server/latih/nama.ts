/**
 * Penamaan klip latih: `<lokasi>_YYYYMMDD-HHMM` (WIB, jam mulai rekam), akhiran `-2`, `-3` bila bentrok.
 * Bentuk ini cocok dengan `RE_GRUP` dan `RE_KLIP` di `latih/siapkan_dataset.py`. Fungsi murni (tanpa berkas).
 */

/** Nama klip yang sah: tanpa `/`, `\`, `..`, atau titik. Dipakai memvalidasi `:nama` di API. */
export const RE_NAMA_KLIP = /^[a-z0-9]+(?:-[a-z0-9]+)*_\d{8}-\d{4}(?:-\d{1,3})?$/;

export const namaKlipSah = (s: string): boolean => s.length <= 80 && RE_NAMA_KLIP.test(s);

/** "Kota Magelang" -> "kota-magelang"; kosong -> "kamera". Maks 40 karakter. */
export function slugLokasi(lokasi: string): string {
  const s = lokasi
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return s || 'kamera';
}

const dua = (n: number) => String(n).padStart(2, '0');

/** `YYYYMMDD-HHMM` menurut WIB (UTC+7, tanpa DST). */
export function stempelWib(ms: number): string {
  const d = new Date(ms + 7 * 3600_000);
  return `${d.getUTCFullYear()}${dua(d.getUTCMonth() + 1)}${dua(d.getUTCDate())}-${dua(d.getUTCHours())}${dua(d.getUTCMinutes())}`;
}

/** Nama dasar tanpa akhiran. */
export function namaDasar(lokasi: string, ms: number): string {
  return `${slugLokasi(lokasi)}_${stempelWib(ms)}`;
}

/** Nama dasar, atau dengan akhiran `-2`, `-3`, ... sampai `dipakai` mengembalikan false. */
export function namaUnik(dasar: string, dipakai: (nama: string) => boolean): string {
  if (!dipakai(dasar)) return dasar;
  for (let i = 2; i < 1000; i++) if (!dipakai(`${dasar}-${i}`)) return `${dasar}-${i}`;
  throw new Error('Terlalu banyak klip dengan nama yang sama.');
}
