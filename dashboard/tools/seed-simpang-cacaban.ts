/**
 * Seed idempoten simpang "Cacaban Magelang" (4 kaki dari kamera ATCS). Hanya menambah kaki yang kameranya ada di daftar
 * CCTV; tidak membaca atau mencetak alamat. Jalankan dari folder dashboard: `bun tools/seed-simpang-cacaban.ts`
 * (memakai DATABASE_FILE; hentikan server dev dulu bila DB dipakai bersama).
 */
import { layananCctv } from '../server/cctv/layanan';
import { repoSimpang } from '../server/simpang/bawaan';
import { seedSimpangCacaban } from '../server/simpang/seed';

const h = seedSimpangCacaban(repoSimpang(), (id) => layananCctv().daftar.cari(id) !== null);
console.log(
  `simpang dibuat: ${h.simpangDibuat ? 'ya' : 'tidak'}; kaki ditambah: ${h.kakiDitambah.length}; kamera tidak ada di daftar: ${h.kameraTidakAda.length}`,
);
for (const id of h.kameraTidakAda) console.log(`  tidak ada: ${id}`);
