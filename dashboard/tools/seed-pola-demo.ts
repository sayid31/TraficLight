/**
 * Mengisi DB SEMENTARA dengan data SINTETIS 7 hari untuk mencoba UI pola per jam (kartu "Pola per jam" di Layar pantau).
 * BUKAN data nyata. Menolak jalur `storage/app.db` (basis data aplikasi). Contoh, dari folder dashboard:
 *   bun tools/seed-pola-demo.ts --db "%TEMP%\pola-demo.db"
 * lalu jalankan server dengan DATABASE_FILE yang sama dan port lain (mis. PORT=3077). Lihat README.md.
 * Membuat simpang `demo-pola` (zona Asia/Jakarta) dengan dua kaki kamera Cacaban (id harus ada di daftar CCTV agar
 * halaman bisa dibuka; data tidak menyentuh CCTV). Idempoten: data demo lama dihapus lalu dibuat ulang.
 */
import {
  buatMenitDemo,
  ID_SIMPANG_DEMO,
  PENANDA_DEMO,
  periksaIsiDbDemo,
  periksaJalurDbDemo,
} from '../server/analisis/demo-pola';

const i = process.argv.indexOf('--db');
let jalur: string;
try {
  jalur = periksaJalurDbDemo(i >= 0 ? process.argv[i + 1] : process.env.DATABASE_FILE);
} catch (e) {
  console.error(e instanceof Error ? e.message : 'Jalur DB tidak sah.');
  process.exit(1);
}
process.env.DATABASE_FILE = jalur;

// Impor setelah jalur diperiksa: modul db membuka dan memigrasi berkas saat dimuat.
const { db } = await import('../server/db');
const { sampelMenit, simpang, simpangKaki } = await import('../server/db/schema');
const { eq, inArray } = await import('drizzle-orm');

const ID = ID_SIMPANG_DEMO;
const KAMERA = [
  { kameraId: 'magelang-atcs-cctv-simpang-cacaban-timur', arah: 'T', urutan: 0 },
  { kameraId: 'magelang-atcs-cctv-simpang-cacaban-selatan', arah: 'S', urutan: 1 },
];
// Hanya DB kosong atau DB yang hanya berisi data demo yang boleh ditulis (jangan menghapus data kamera nyata).
try {
  periksaIsiDbDemo(
    {
      simpang: db.select({ id: simpang.id, dibuatOleh: simpang.dibuatOleh }).from(simpang).all(),
      kameraSampel: db
        .selectDistinct({ k: sampelMenit.kameraId })
        .from(sampelMenit)
        .all()
        .map((r) => r.k),
    },
    KAMERA.map((k) => k.kameraId),
  );
} catch (e) {
  console.error(e instanceof Error ? e.message : 'DB tidak layak untuk seed demo.');
  process.exit(1);
}
const sekarang = Date.now();
db.delete(sampelMenit)
  .where(
    inArray(
      sampelMenit.kameraId,
      KAMERA.map((k) => k.kameraId),
    ),
  )
  .run();
db.delete(simpang).where(eq(simpang.id, ID)).run();
db.insert(simpang)
  .values({
    id: ID,
    nama: 'Simpang Demo Pola (data sintetis)',
    daerah: 'Magelang',
    zonaWaktu: 'Asia/Jakarta',
    dibuatOleh: PENANDA_DEMO,
  })
  .run();
db.insert(simpangKaki)
  .values(KAMERA.map((k) => ({ simpangId: ID, ...k, zona: null })))
  .run();
let total = 0;
KAMERA.forEach((k, idx) => {
  const baris = buatMenitDemo(sekarang, idx).map((b) => ({
    kameraId: k.kameraId,
    waktu: b.waktu,
    sumber: 'cctv',
    antreanRata: null,
    antreanMaks: null,
    totalRata: 3,
    masuk: b.masuk,
    keluar: b.keluar,
    menungguRata: 0,
    jumlahSampel: 60,
    antreanKotakRata: b.antreanKotakRata,
    masukJenis: b.masukJenis,
  }));
  for (let a = 0; a < baris.length; a += 500)
    db.insert(sampelMenit)
      .values(baris.slice(a, a + 500))
      .run();
  total += baris.length;
});
console.log(
  `Selesai: simpang "${ID}" dengan ${KAMERA.length} kaki, ${total} baris sampel_menit sintetis di ${jalur}`,
);
