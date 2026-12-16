# Analisis pola lalu lintas dari kamera live

Status: dikerjakan (A1 selesai 14 Des 2026; A2-A5 belum)
Tanggal plan: 2026-12-09
Terakhir diperbarui: 2026-12-14

## Tujuan
Menganalisis pola lalu lintas dari kamera live (pola per jam dan per hari, komposisi kendaraan, indeks kemacetan,
lamanya macet), lalu menjadikannya skenario simulasi. Usulan pemilik 9 Des 2026: "dengan keterbatasan sekarang ...
MVP itu dulu saja". Plan ini adalah MVP. Mode bayangan ditunda ke plan lanjutan
`plan/2026-12-09-mode-bayangan-lampu.md`.

## Keputusan hasil diskusi
- Kamera live hanya satu yang aktif pada satu waktu (`KAMERA_LAIN_AKTIF`) dan CPU hanya ±3-4 FPS, jadi perekaman
  dilakukan bergilir antar kamera.
- Cakupan dibatasi pada MVP (tiga bagian di bawah). Mode bayangan ditunda.
- Rekaman hanya terjadi saat live menyala.
- Fakta kode yang sudah ada:
  - Tabel `sampel_detik` (retensi 7 hari): masuk, keluar total, antrean_io, antrean_kotak, perKelas (komposisi sesaat
    di zona), fps.
  - Tabel `sampel_menit` (retensi 1 tahun): antreanRata/Maks, antreanIoRata/Maks, antreanKotakRata/Maks, masuk,
    keluar, menungguRata.
  - Skema di `dashboard/server/db/schema.app.ts` (±119-175). Penulisan di `dashboard/server/sampel/` (`penulis.ts`,
    `penyimpanan.ts`, `ringkasan.ts`).
- Belum ada: masuk/keluar per jenis, masuk sisi terpisah, halaman analisis, penjadwal perekaman, tombol skenario.
- Definisi di bawah masih **usulan, belum disepakati**. Angka disepakati setelah melihat data nyata:
  - Indeks kemacetan 0-100 dari persentase pita zona terisi (tidak bergantung hitungan per kendaraan) dan rasio keluar
    terhadap masuk per menit.
  - "Macet" = skor di atas ambang selama minimal N menit berturut-turut. Macet parah = ambang lebih tinggi atau durasi
    lebih lama.
  - Tingkat: lancar, padat, macet, macet parah.

## Revisi 9 Des (Simpang)
Rujukan: `plan/2026-12-09-simpang-layar-pantau.md`. Isi lama di bawah tidak dihapus. Yang berubah ditandai
"(direvisi)". Semua poin di bagian ini masih usulan, belum disepakati.
- Unit perekaman = simpang, bukan kamera (direvisi, mengubah keputusan "bergilir antar kamera" di atas).
  - Bila DML jadi dipakai (belum diuji paritasnya): profil per kaki direkam sinkron waktu dalam satu simpang.
  - Bila tetap CPU: perekaman tetap bergilir per kamera.
- A2 (direvisi): penjadwal memutar simpang, bukan kamera.
- A3 (direvisi): agregasi per simpang (indeks kemacetan, macet parah per simpang, jumlah kaki yang punya data).
- A5 (direvisi): mengisi arus semua kaki simpang sebagai sumber "kamera"; arah kaki dipetakan ke U/T/S/B.
- Risiko "dua kaki beda lokasi bukan satu simpang nyata" (bagian Risiko) hanya berlaku untuk Denpasar. Simpang
  Cacaban Magelang adalah satu simpang nyata.
- Pertanyaan 1, jawaban usulan: Cacaban dulu (diasumsikan, belum dikonfirmasi).

## Langkah implementasi
Cakupan MVP:
1. Rekam lebih lengkap.
   - A1: kolom masuk/keluar per jenis (dan masuk sisi) di `sampel_detik` dan `sampel_menit`. Migrasi drizzle lewat
     `bun run db:generate`; kolom lama tetap, data lama bernilai null. Pengisian dari mesin live (`antrean-io.ts` dan
     kait `dep.sampel` di `pengelola.ts`). Penulis dan tes diperbarui.
   - A2: penjadwal perekaman bergilir otomatis (mis. N jam per kamera; hanya super-admin yang mengatur), dengan
     penanda data hilang: stream putus adalah celah, bukan nol. Plus tampilan status.
2. Halaman analisis `/app/analisis` (super-admin dulu).
   - A3: agregasi server di `server/analisis/`, endpoint `/api/app/analisis/*`, indeks dan episode macet, tes
     sintetis.
   - A4: halaman dan komponen SVG. Rute di `app/routes.ts` dan NAV, `meta()`, guard `requireAnyRole`. Isi: peta panas
     jam x hari, komposisi per jam, indeks kemacetan, daftar kejadian macet (mulai, selesai, puncak, durasi). Ada
     pemilih kamera dan rentang tanggal. SVG sendiri tanpa dependensi baru, ponsel satu kolom, label "hitungan mesin,
     belum dikoreksi".
3. Tombol "Jadikan skenario".
   - A5: pilih jam/hari, lalu isi arus per jenis (kend/jam) kaki kamera di skenario halaman Simulasi dengan sumber
     "kamera". Skenario ada di `storage/simulasi/skenario/`, kode `sumo/simulasi_ui.py` (±92-168). PCU masih
     placeholder.
4. A6: integrasi, uji nyata (port 3077, `DATABASE_FILE` sementara, tanpa membuka frame CCTV), CHANGELOG.

Perkiraan kasar: A1-A2 1-2 hari, A3-A4 2-3 hari, A5 1 hari. Data nyata menunggu 1-2 minggu.

Titik berhenti: setelah A2 (pemilik menyalakan perekaman) dan setelah A4 (uji tampilan).

## File yang terdampak
- `dashboard/server/db/schema.app.ts`: kolom per jenis dan masuk sisi; migrasi drizzle baru.
- `dashboard/server/sampel/` (`penulis.ts`, `penyimpanan.ts`, `ringkasan.ts`): penulisan dan ringkasan kolom baru.
- `antrean-io.ts` dan `pengelola.ts` (kait `dep.sampel`): sumber hitungan per jenis.
- Baru: penjadwal perekaman bergilir, `server/analisis/`, endpoint `/api/app/analisis/*`.
- `app/routes.ts`, NAV, halaman `/app/analisis` dan komponen SVG.
- Halaman Simulasi dan `sumo/simulasi_ui.py`: sumber skenario "kamera".
- `CHANGELOG` dan tes baru (sintetis).

## Cara verifikasi
- Tes bun untuk penulis kolom baru, agregasi, indeks, dan episode macet (data sintetis).
- Migrasi: `bun run db:generate`, lalu cek pada `DATABASE_FILE` sementara.
- Uji nyata (A6): server port 3077 dengan `DATABASE_FILE` sementara, perekaman bergilir singkat, baca angka dari
  endpoint tanpa membuka frame CCTV.
- Tampilan browser/ponsel tidak bisa diuji agent; diuji pemilik pada titik berhenti setelah A4.
- Status "belum diuji" ditulis jujur di bagian Hasil.

## Risiko dan batasan
- Bias deteksi: di antrean padat hanya ±1/3 kendaraan terdeteksi dan motor paling terlewat, jadi makin macet makin
  kecil angka tercatat. Mitigasi: indeks memakai pita terisi, jumlah kendaraan berlabel "hitungan mesin". Faktor
  koreksi dari banding E (`dashboard/tools/ukur-masuk-sisi.ts`, tab Hitung manual) belum ada.
- Butuh data 1-2 minggu agar pola hari kerja dan akhir pekan terlihat. Ini menunggu waktu, bukan kode.
- Kamera Denpasar PTZ (Puputan, Surabi, Kenyeri, Gemitir, Sidakarya-Bedugul) sudah ada di daftar kamera lokal.
  Dua kaki dari lokasi berbeda bukan satu persimpangan nyata dan profil per jam bukan sinkron waktu, jadi label
  wajib. Kamera Denpasar belum punya penanda, GT, atau model khusus (model dilatih dari Magelang). Kenyeri punya
  selisih antar-frame besar (indikasi mungkin bergeser, belum dipastikan); Surabi dan Puputan tampak stabil.
- Aturan CCTV: hanya angka yang tersimpan, tanpa video, URL tidak sampai ke browser.
- Gerbang tugas berat: perekaman terjadwal berada di dalam live dan tidak mengambil gerbang.
- Bobot PCU masih placeholder.

## Pertanyaan terbuka
Diasumsikan mengikuti usulan, belum dikonfirmasi.

| No | Pertanyaan | Usulan (diasumsikan) | Jawaban |
|----|------------|----------------------|---------|
| 1 | Kamera mana dulu? | Magelang dulu; Denpasar (Puputan, Surabi) menyusul setelah penanda digambar | |
| 2 | Definisi indeks dan ambang? | Disepakati setelah melihat data nyata | |
| 3 | Penjadwal otomatis atau live dibiarkan menyala terus? | Penjadwal otomatis, diatur super-admin | |
| 4 | Siapa yang boleh melihat analisis? | Super-admin dulu; semua peran belakangan bila disetujui | |

## Hasil (diisi setelah selesai)
- Belum dikerjakan: A2-A6.

### A1 (14 Des 2026, cabang `fitur/rekam-per-jenis`; belum di-commit)
- Keputusan pemilik: kolom JSON per arah; bobot PCU tetap placeholder; lampu bayangan tidak diubah.
- Skema (migrasi `0006_brave_gauntlet.sql`, hanya `ADD COLUMN`): `sampel_detik` dan `sampel_menit` mendapat
  `masuk_jenis`, `keluar_jenis` (JSON jenis -> jumlah selisih; di menit = jumlah dari baris detik) dan `masuk_sisi`
  (integer; selisih masuk lewat sisi zona = jumlah `masukSisi` semua kaki bergaris masuk, terpisah dari `masuk`). Null =
  data lama / tanpa penanda / tanpa garis masuk; `{}` = direkam tetapi tidak ada yang lewat.
- Mesin live: tidak ada perubahan cara menghitung. `PenulisSampel` menghitung selisih per jenis dari
  `hitungan.masukPerKelas`/`keluarPerKelas` (kumulatif per kelas yang sudah ada; jumlahnya = `masuk`/`keluar`). Reset
  (kumulatif total turun) = selisih per jenis ikut nilai baru; selain itu max(0, selisih). Pemetaan di
  `server/sampel/jenis.ts`: jenis = nama kelas bila ada di `PCU_PLACEHOLDER` (mobil, motor, bus, truk, sepeda, becak,
  bentor), selain itu bucket `lain` (bobot PCU 1). Tidak ada kelas yang dibuang, jadi jumlah per jenis = total.
- Penulis `penyimpanan.ts`: kolom baru ditulis ke detik; menit = `SUM(masuk_sisi)` di SQL + penggabungan JSON per jenis
  di JS dalam transaksi yang sama. Retensi/celah/basi tidak berubah.
- Ringkasan pantau (`server/simpang/ringkasan.ts`): `komposisi.masukPerJenis` = {jumlah, keluar, bagian, perJam,
  masukSisi, cakupan penuh|sebagian} dari jendela arus 15 menit; `arus.pcuPerJam` = kend/jam x bobot rata-rata komposisi
  masuk per jenis (`arus.sumberPcu` `per-jenis`; bobot placeholder). Tanpa data per jenis: `null` + alasan dan PCU tetap
  perkiraan komposisi zona (`perkiraan-zona`). Jendela sebagian berdata: bobot dari baris berdata diterapkan ke kend/jam
  total (cakupan `sebagian`). Klien: tipe `RingkasanPantau`, `barisKaki` (detail), Popover TabelKaki menampilkan
  komposisi arus masuk dan masuk lewat sisi bila ada; tata letak tidak diubah.
- Tes: `tests/sampel/per-jenis.test.ts` (pemetaan, selisih/reset, kesetaraan acak 300 detik dengan rumus lama, agregat
  menit, data lama null, migrasi 0006 pada DB berisi data), `tests/simpang/ringkasan.test.ts`,
  `tests/simpang-pantau-api.test.ts` (DB), `tests/simpang-layar.test.ts`.
- Verifikasi (14 Des 2026): `bun run tsc --noEmit -p .` 0 galat; Biome berkas yang disentuh bersih; `bun test tests`
  penuh sekali sendirian 1839 lulus, 23 dilewati, 0 gagal. Migrasi diuji pada salinan DB pemilik (3887 baris detik,
  hanya `ADD COLUMN`): baris dan jumlah `masuk` utuh, kolom baru null. Uji nyata tanpa CCTV: klip lokal
  `latih/rekaman/magelang_20261204-1505.mp4`, 450 frame (stride 3, model aktif, penanda kamera Cacaban timur dari DB),
  DB sementara: 45 baris detik, masuk 11 = jumlah per jenis (motor 8, mobil 3) = kumulatif mesin, keluar 22 = 22, masuk
  sisi 9 = kumulatif sisi; 0 baris detik/menit yang jumlah jenisnya beda dari total. Angka hitungan mesin, bukan akurasi.
- Belum diuji: live CCTV nyata, browser/ponsel. Data per jenis baru terkumpul setelah `bun run dev` dijalankan ulang.

### Catatan 16 Des 2026 (Tahap 5 plan video-mse/pola)
- `dashboard/server/analisis/pola.ts` adalah awal A3 (profil arus per jam, jam/episode macet, komposisi per jam, kalimat otomatis, kecukupan data) dan komponen SVG di `dashboard/app/components/analisis/` adalah awal A4. Endpoint versi mini: `GET /api/app/simpang/:id/pola` (semua peran). Versi penuh `/app/analisis` menambah peta panas jam x hari dan daftar episode tanpa menggandakan agregasi; versi mini hanya marginal per jam. Zona waktu: `simpang.zona_waktu` (migrasi 0007). Status: kode siap, menunggu uji pemilik.
