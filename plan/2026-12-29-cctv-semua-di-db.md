# Semua kamera CCTV di database, edit/hapus di UI, Referer per kamera

Status: rencana (mulai kerja menunggu perintah pemilik)
Tanggal plan: 2026-12-29
Terakhir diperbarui: 2026-12-29

Catatan: semua fakta di bawah berasal dari rancangan arsitek dan **perlu dicek saat implementasi**. Semua jalur
relatif `dashboard/` kecuali dinyatakan lain; nomor baris bisa bergeser. Isi `.env*` dan `urlcctv.csv` tidak dibaca.
Yang belum dibaca arsitek dan **perlu dicek**: cache snapshot per id (`server/cctv/snapshot.ts`), penghentian sesi
per kamera (`server/deteksi/pengelola.ts:756-830`, `koleksi-live.ts`), dan halaman `kamera.tsx`.

## Tujuan
Semua kamera ada di satu tempat (database), dan pemilik bisa mengubah atau menghapus kamera mana pun lewat UI,
termasuk mengatur Referer per kamera. Kamera yang ditolak 403 dicoba lagi otomatis dengan Referer yang cocok, jadi
pemilik tidak perlu menebak.

Alasan: kamera kini di tiga sumber: `urlcctv.csv` (alamat), `storage/cctv-pilihan.json` (daftar tampil), dan tabel
`cctv_tambahan` (dari UI). Hanya yang dari UI bisa diubah atau dihapus. Referer hanya dipasang untuk id berawalan
`denpasar-atcs-` (`server/cctv/header-sumber.ts:17,104-127`), sehingga kamera kota lain atau kamera baru dari form
mendapat 403 (`server/cctv/validasi-url.ts:332`, `tools/pilih-cctv.ts:301`).

## Keputusan hasil diskusi
- Pemilik (29 Des 2026) menyetujui rancangan arsitek di bawah. Mulai kerja menunggu perintah pemilik.
- Keputusan pemilik (29 Des 2026): tombol/fitur "Impor dari katalog" **tidak dibuat** dan tidak masuk plan.
  `urlcctv.csv` tidak perlu masuk semua. Kamera baru ditambahkan lewat UI dengan menempel alamat. Impor otomatis
  satu kali dari berkas lama (csv, pilihan, tambahan) tetap seperti rancangan di bawah.
- **Tabel baru `cctv`**, bukan memperluas `cctv_tambahan` (di `server/db/schema.app.ts` setelah `cctvTambahan`, `:269`).
  Kolom: `id` (pk), `nama`, `lokasi`, `kelompok`, `format`, `keterangan`, `url` (rahasia), `referer`, `origin`,
  `user_agent` (nullable), `referer_otomatis`, `aktif`, `asal_impor` (`'csv'|'pilihan'|'ui'`), `dijaga`, `dibuat_oleh`,
  `dibuat_pada`, `diubah_pada`.
  - `dijaga` = 1 untuk asal `ui` dan kamera yang alamatnya diubah lewat UI. Kamera `dijaga` memakai
    `pastikanAlamatAman` dan probe berpagar SSRF (kini dipilih lewat `asal==='ui'` di `server/cctv/layanan.ts:74,112`).
  - Tabel kecil `cctv_meta(kunci pk, nilai)` untuk penanda `impor_selesai`.
  - `kameraId` di tabel lain hanya rujukan teks tanpa FK (`schema.app.ts:89,98,123,167,221`), jadi id tetap sudah cukup.
- **Migrasi 0009** (`drizzle-kit generate` + SQL manual): `INSERT OR IGNORE INTO cctv ... SELECT ... FROM
  cctv_tambahan` (asal `ui`, `dijaga` 1), lalu `UPDATE cctv SET referer=origin='https://atcs.denpasarkota.go.id' WHERE
  id LIKE 'denpasar-atcs-%' AND referer IS NULL`. `cctv_tambahan` dibiarkan untuk rollback. Migrasi hanya menambah tabel.
- **Impor** `server/cctv/impor.ts` (baru), dipanggil di `layananCctv()` (`layanan.ts:125`) sebelum `mulaiPantauOtomatis`:
  - Membaca `cctv-pilihan.json` (urutan, lokasi; nama di sini menang) dan `urlcctv.csv` (`parseCsv`/`keBaris`,
    `tools/pilih-cctv.ts:40,77`) dalam satu transaksi `INSERT OR IGNORE` per id, ditutup dengan penanda.
  - Id yang sudah ada dipertahankan dan dicatat di log sebagai "bentrok dilewati".
  - CSV tidak ada: kamera diimpor dengan `url=''` tanpa penanda; tiap boot `UPDATE ... WHERE url='' AND
    asal_impor!='ui'` sampai terisi.
  - Berkas lama tidak dihapus. Log hanya jumlah dan id, tanpa alamat.
  - `tools/pilih-cctv.ts` tetap menjadi pratinjau/pemeriksa katalog; CLI tidak boleh menulis ke `app.db`.
- **DaftarCctv** (`server/cctv/daftar.ts`): opsi `db?`. Bila ada, DB jadi sumber tunggal dengan cache `Map` dan
  `invalidasi()`, urutan `ORDER BY (asal_impor='ui'), dibuat_pada, rowid`. Tanpa `db`, perilaku lama. `asal` publik
  tetap `'berkas'|'ui'`. Env `CCTV_SUMBER=berkas` = jalan mundur.
- **Header per kamera**: `headerSumber(id)` memakai urutan env awalan, lalu kolom kamera (cache), lalu `{}`. Tabel
  `BAWAAN` menjadi `AWALAN_AWAL`, hanya untuk importer. `pasangPembacaHeader` dipakai agar `header-sumber.ts` tidak
  mengimpor DB. `OpsiProbe` (`validasi-url.ts:257`) dan `OpsiPeriksa` (`tools/pilih-cctv.ts:238`) dapat opsi `header?`
  untuk menguji alamat yang belum tersimpan dengan Referer dari form.
- **Coba otomatis saat 403** (di `probeDaftarPutar` hop 0, `validasi-url.ts:326`, dan `periksaDaftarPutar`,
  `tools/pilih-cctv.ts:291`):
  - Bila 403 dan belum ada Referer, ulangi **sekali** dengan Referer/Origin = origin alamat itu sendiri (maksimal 2
    GET per probe).
  - `status.ts` mencoba otomatis paling banyak sekali per 30 menit per kamera (`terakhirCoba403`).
  - Berhasil pada kamera tersimpan: server mengisi `referer`, `origin`, `referer_otomatis=1`, mencatat audit
    `cctv.ubah`, log tanpa nilai, lalu `invalidasi`.
  - Berhasil pada form belum tersimpan: respons uji memuat `refererOtomatis:true`, dan `tambah` dikirim dengan flag itu.
  - Nilai Referer otomatis (host aliran, rahasia) **tidak pernah** dikembalikan API; hanya boolean `adaReferer` dan
    `refererOtomatis`.
  - Tetap 403: UI menampilkan "Ditolak (403). Isi 'Situs asal (Referer)' dengan alamat situs resmi kamera."
    (`teksHasilUji` di `app/lib/simpang/api.ts`).
- **API** (khusus super-admin; rute `/cctv/tambahan` dipertahankan; `server/cctv/tambahan.ts` menargetkan tabel `cctv`):
  - `GET`: semua kamera dengan `id, nama, lokasi, aktif, asal, adaAlamat, adaReferer, refererOtomatis,
    simpang:{id,nama}|null`, tanpa alamat.
  - `PATCH`: `nama, lokasi, aktif, url?, referer?, hapusReferer?`. Alamat baru wajib lolos `periksaHost`, sehingga
    `dijaga=1`.
  - `DELETE`: ditolak 409 bila tertaut simpang, pesan: 'Dipakai simpang "X". Lepaskan dulu di Kelola simpang.'
  - Batas `KAMERA_TAMBAHAN_MAKS=50` hanya untuk asal `ui`. Audit memakai aksi yang ada (`audit.ts:46-48`).
  - `GET /cctv` publik tidak berubah.
- **Efek ubah/hapus**: `daftar.saatBerubah(fn)` memberi tahu `status.ts` (hapus rekam dan cooldown, `jadwalkan`),
  snapshot, dan sesi live. Metode publik `hentikanKamera(id)` ditambah di `server/deteksi/pengelola.ts` (`berhenti`
  kini privat `:997`, `AlasanHenti :295`) dan `koleksi-live.ts`. `privasi-cctv.json` per id dan data `sampel`/`penanda`
  dibiarkan. **Perlu dicek**: apakah pantau otomatis menyalakan ulang sesi sendiri, dan cache snapshot per id.
- **UI**: tab "Tambah CCTV" di `app/routes/home.tsx:172` menjadi "Kelola CCTV".
  - `KelolaCctvTambahan.tsx` menampilkan semua kamera dengan: Edit (modal: nama, lokasi, alamat baru opsional dengan
    teks "Tersimpan; isi untuk mengganti", "Situs asal (Referer)" opsional + penjelasan + Switch "Hapus Referer",
    Aktif); Uji alamat (hanya status); Hapus (konfirmasi, dengan penjelasan bila tertaut simpang).
  - Form tambah dapat kolom Referer. Semua keadaan: kosong, memuat, galat, ponsel.
  - Banner berkas di `home.tsx:96-104` diganti "Belum ada kamera" (bila kosong).
  - Berkas: `KameraBerkelompok.tsx:15`, `app/lib/simpang/api.ts`, `app/lib/cctv/api.ts`.

## Dikerjakan pemilik
Pekerja tidak mematikan proses bun dan tidak menyentuh `storage/app.db` asli.
1. Sebelum tahap 1 dijalankan di dev: cadangkan `dashboard/storage/app.db` (catat ukuran dan hash) dan hentikan server
   dev bun.
2. Setelah migrasi: restart dev. Bandingkan jumlah dan id kamera (harus sama) dan tautan simpang (harus utuh).
3. Uji tangan (bagian Cara verifikasi, "Uji pemilik").
4. Cadangan `app.db` setelah ini berisi alamat kamera polos: perlakukan sebagai rahasia.

## Perubahan aturan yang perlu persetujuan
Tidak diubah sebelum pemilik setuju dan memberi perintah.
- `dashboard/CLAUDE.md`: tambah aturan "header (Referer/Origin) per kamera di database, bukan per awalan id" dan
  "sumber kamera tunggal = database; berkas CSV dan JSON hanya bahan impor". Aturan CCTV yang ada (live satu kamera,
  privasi, SSRF) tidak boleh melonggar. Bentrok dicatat dan ditanyakan ke pemilik.

## Langkah implementasi
Satu cabang `fitur/cctv-semua-di-db`, satu pekerja per tempat kerja. Berurutan: T1, T2, lalu T3 dan T4.
1. **T1 skema + impor** (S-M, ±250 baris): `server/db/schema.app.ts`, migrasi 0009, `server/cctv/impor.ts`,
   `tests/cctv/impor.test.ts` (idempoten, tanpa CSV, id bentrok, penanda).
2. **T2 DaftarCctv, header, probe 403** (M, ±300 baris): `daftar.ts`, `layanan.ts`, `header-sumber.ts`,
   `validasi-url.ts`, `status.ts`, `tools/pilih-cctv.ts`, `sumber-db.ts` (baru), tes header-sumber, daftar, probe.
3. **T3 layanan + API** (M-L, ±350 baris): `tambahan.ts`, `tambahan-bawaan.ts`, `api/cctv-tambahan.ts`,
   `api/cctv.ts`, `pengelola.ts`, `koleksi-live.ts`, `pengelola-bawaan.ts`, `tests/cctv-tambahan.test.ts`.
4. **T4 UI** (M, ±350 baris): berkas di bagian UI di atas.
5. **T5 dokumen**: `dashboard/CLAUDE.md` (setelah persetujuan), README, CHANGELOG, `.env.example` (`CCTV_SUMBER`).

## File yang terdampak
- `server/db/schema.app.ts`, `drizzle/0009_*.sql` (+ metadata drizzle), `server/cctv/impor.ts` (baru),
  `server/cctv/sumber-db.ts` (baru).
- `server/cctv/`: `daftar.ts`, `layanan.ts`, `header-sumber.ts`, `validasi-url.ts`, `status.ts`, `tambahan.ts`,
  `tambahan-bawaan.ts`.
- `server/api/cctv-tambahan.ts`, `server/api/cctv.ts`, `server/deteksi/pengelola.ts`, `koleksi-live.ts`,
  `pengelola-bawaan.ts`, `tools/pilih-cctv.ts`.
- UI: `app/routes/home.tsx`, `KelolaCctvTambahan.tsx`, `KameraBerkelompok.tsx`, `app/lib/simpang/api.ts`,
  `app/lib/cctv/api.ts`.
- Tes: `tests/cctv/impor.test.ts` (baru), tes header-sumber, daftar, probe, `tests/cctv-tambahan.test.ts`.
- Dokumen: `dashboard/CLAUDE.md`, README, CHANGELOG, `.env.example`.
- Tidak disentuh: `.env*` (isi), `urlcctv.csv`, `storage/app.db`, `cctv-pilihan.json`, `privasi-cctv.json`.

## Cara verifikasi
- Tes terarah per tahap dengan DB sementara lewat `DATABASE_FILE` (jangan menyentuh `storage/app.db`); perintah
  `bun test <jalur>` dicek di `package.json`. Seluruh suite hanya atas perintah pemilik.
- `bunx tsc --noEmit` dan `bunx biome check` pada berkas yang berubah (perintah persis dicek di `package.json`).
- Tes baru: impor (idempoten, tanpa CSV, id bentrok, penanda); header per kamera; probe 403 coba ulang sekali dan
  hanya sekali; cooldown 30 menit; Referer otomatis tidak bocor di API; DELETE 409 bila tertaut simpang; efek ubah/hapus
  pada sesi live.
- Uji pemilik:
  1. Cadangkan `storage/app.db`, restart dev: jumlah dan id kamera sama, tautan simpang utuh.
  2. Edit Referer kamera Denpasar: live tetap jalan.
  3. Tambah kamera kota lain yang 403: Referer terisi otomatis.
  4. Hapus kamera tertaut simpang: baca pesan penolakan.
  5. Ganti alamat kamera yang sedang live: sesi mulai ulang.
- Tampilan UI (T4): periksa lebar sempit dan lebar, teks panjang, daftar kosong; tulis "belum dilihat di layar" bila
  tidak dibuka.

## Risiko dan batasan
- Alamat kamera disimpan polos di `app.db` (`/storage/` ada di `.gitignore`); cadangan `app.db` = rahasia.
- Id harus tetap sama, karena tabel lain merujuk id teks tanpa FK.
- `periksaDaftarPutarAman` untuk semua kamera belum diuji pada kamera CSV nyata; mungkin lolos filter IP privat. Karena
  itu ada kolom `dijaga`.
- Impor dalam satu transaksi: bila server mati di tengah, impor diulang saat boot.
- Migrasi hanya menambah tabel; `cctv_tambahan` tetap ada.
- Efek penghentian sesi, pantau otomatis, dan cache snapshot belum diperiksa (lihat catatan atas).
- **Rollback**: `CCTV_SUMBER=berkas` (kamera yang dibuat/diubah setelah migrasi tidak ikut), atau revert cabang.
- **Urutan dengan `2026-12-29-satu-root.md`**: kerjakan plan ini lebih dulu. Sesudahnya jalur CSV hanya berubah di
  `layanan.ts:58`. Jangan paralel dengan T2 dan T3 (langkah satu-root menyentuh `tools/*` dan `layanan.ts`).
- Estimasi: sedang, ±1250 baris kode + tes, ±3-4 hari kerja (dari rancangan arsitek).

## Pertanyaan terbuka
1. ~~Kamera baru dari katalog CSV~~ **Terjawab (pemilik, 29 Des 2026)**: lihat keputusan di atas; tidak ada tombol
   "Impor dari katalog".
2. Nilai Referer tidak pernah ditampilkan ulang (hanya "tersimpan")? Rekomendasi: ya.
3. Ubah `dashboard/CLAUDE.md` (aturan header per sumber dan sumber kamera tunggal)? Perlu persetujuan. Rekomendasi: ya.

## Hasil (diisi setelah selesai)
- Belum dikerjakan.
