# Max Pressure memilih fase dengan tekanan terbesar (bayangan)

Status: kode selesai (`45d1656`, merge ke `main` lokal); uji nyata belum
Tanggal plan: 2026-12-25
Terakhir diperbarui: 2026-12-27

## Tujuan
Lampu bayangan (SIMULASI) memilih fase hijau berikutnya berdasarkan tekanan terbesar, bukan urutan tetap Utara,
Timur, Selatan, Barat. Dengan begitu bayangan sesuai arti Max Pressure, dan kriteria MVP nomor 3 ("kaki yang
mendapat hijau = kaki terpadat") bisa diukur dari log. Tidak mengendalikan lampu sebenarnya.

## Keputusan hasil diskusi
- Keputusan pemilik 25 Des 2026: "b yang sesuai dengan alur dari yang dari sistem trafic ini", lalu "kerjakan B".
- Pilihan yang dibandingkan:
  - A: urutan tetap U, T, S, B (keputusan 10 Des "4 fase bergantian"). Lebih sederhana dan kaki sepi pasti
    kebagian hijau. Tetapi fase yang dipilih tidak bergantung pada tekanan, jadi kriteria 3 tidak terukur dan itu
    bukan Max Pressure.
  - B (dipilih): fase dengan tekanan terbesar. Sesuai arti Max Pressure; kriteria 3 terukur. Risikonya kaki sepi
    menunggu lama (kekhawatiran pemilik), ditangani dengan batas hijau maksimum dan pengaman tunggu.
- Ini MENGGANTI keputusan 10 Des "4 fase bergantian" untuk mode Max Pressure.
- Aturan (angka awal adalah **asumsi**, bisa disetel):
  - Hijau minimum 10 dtk; hijau maksimum 60 dtk.
  - Ganti fase bila: selisih tekanan (kaki terbesar dibanding fase sekarang) >= 2 kendaraan; atau fase sekarang
    tekanan 0 dan ada kaki lain > 0 (jenis `hijau-kosong`); atau hijau mencapai 60 dtk dan ada kaki lain > 0
    (jenis `hijau-maks`).
  - Seri: pertahankan fase sekarang; bila harus pindah, urutan U, T, S, B.
  - Pengaman tunggu: kaki yang belum hijau > 120 dtk dipilih (terlama dulu) apa pun tekanannya (jenis
    `pengaman-tunggu`), karena deteksi baru menangkap sekitar 1/3 kendaraan dan bisa meleset.
  - Kuning dan semua-merah tetap seperti sekarang.
  - Mode timer (kamera putus > 5 dtk) tetap waktu tetap.
  - Mode urutan tetap dipertahankan sebagai opsi internal untuk tes paritas Python, bukan untuk tampilan.
- Tekanan = antrean MODEL per kaki (arus jenuh 5100 kend/jam, asumsi), satuan kendaraan, bukan antrean kamera.
  Bobot PCU masih placeholder.
- Log keputusan mencatat jenis keputusan (`tekanan` | `pengaman-tunggu` | `hijau-maks` | `hijau-kosong`) dan alasan
  dalam bahasa Indonesia.

## Langkah implementasi
1. Mesin bayangan (`dashboard/server/bayangan/mesin.ts`): pilih fase dengan tekanan terbesar sesuai aturan di atas;
   tambah hitung waktu sejak tiap kaki terakhir hijau (pengaman tunggu); pertahankan mode urutan tetap sebagai opsi
   internal.
2. Parameter (`konfig.ts`): hijau min/maks sudah ada (`BAYANGAN_HIJAU_MIN`, `BAYANGAN_HIJAU_MAKS`, ambang
   `BAYANGAN_AMBANG_MP`); tambah batas tunggu 120 dtk bila perlu (nama env ditentukan coder, cek `konfig.ts`).
3. Log keputusan (`log-keputusan.ts`, `log-penyimpanan.ts`): jenis keputusan baru dan alasan Indonesia. Kolom CSV
   `pemicu` sudah ada; migrasi baru hanya bila skema perlu berubah.
4. Kartu Lampu (`PanelLampuBayangan.tsx`): "Dipilih karena ..." menyebut jenis keputusan dan kaki dengan tekanan
   terbesar.
5. Tes sintetis: tekanan terbesar menang; selisih < 2 dipertahankan; fase sekarang kosong lalu pindah; hijau
   maksimum 60 dtk; seri; pengaman tunggu > 120 dtk (terlama dulu); mode timer tidak berubah.
6. Tes paritas lama (`tests/bayangan/paritas.test.ts`) tetap lulus, memakai mode urutan tetap.

## File yang terdampak
- `dashboard/server/bayangan/mesin.ts`: pemilihan fase.
- `dashboard/server/bayangan/konfig.ts`: parameter (bila ada yang baru).
- `dashboard/server/bayangan/koordinator.ts`: meneruskan jenis dan alasan ke log dan potret.
- `dashboard/server/bayangan/kontrak.ts`: tipe jenis keputusan dan field `pilihan`.
- `dashboard/server/bayangan/log-keputusan.ts`, `log-penyimpanan.ts`: jenis dan alasan di log, ringkasan.
- `dashboard/app/components/simpang/PanelLampuBayangan.tsx`: teks alasan di kartu Lampu.
- Tes: `dashboard/tests/bayangan/mesin.test.ts`, `koordinator.test.ts`, `log-keputusan.test.ts`, `paritas.test.ts`,
  `dashboard/tests/simpang-bayangan-keputusan-api.test.ts`, `simpang-bayangan-klien.test.ts`.
- Daftar akhir mengikuti hasil coder; periksa di bagian Hasil.

## Cara verifikasi
- Tes: `bun test --cwd "<jalur>\dashboard" tests` terarah ke berkas `tests/bayangan/` dan dua berkas
  `simpang-bayangan-*` di atas; `tsc --noEmit` nol galat; lint bersih. Tes paritas lama harus tetap lulus.
- Uji manual pemilik, 1 jam, 4 kamera (langkah di `plan/uji.md` bagian C dan D). Ukuran:
  - Persen keputusan di mana kaki yang dipilih = kaki dengan tekanan terbesar di log (target > 80%; uji awal,
    bukan klaim akurasi).
  - Jumlah pemakaian pengaman tunggu (jenis `pengaman-tunggu`).
  - Waktu tunggu maksimum teramati per kaki (selang antar hijau terpanjang di log).
- Sumber ukuran: `GET /api/app/simpang/:id/bayangan/keputusan?format=csv` dan `.../keputusan/ringkasan`.

## Risiko dan batasan
- Angka aturan (10, 60, 2, 120 dtk) adalah asumsi awal, belum disetel dengan data nyata.
- Deteksi baru menangkap sekitar 1/3 kendaraan; tekanan bisa meleset, terutama kaki penuh motor.
- Hasil hanya SIMULASI; bukan lampu nyata dan bukan bukti lebih baik dari waktu tetap.
- Kaki sepi bisa menunggu sampai 120 dtk (batas pengaman) sebelum dipilih; itu perilaku yang dirancang.
- Tekanan memakai antrean model (satuan kendaraan), bukan antrean kamera; bobot PCU placeholder.
- Tidak ada klaim akurasi. Hanya satu simpang. Belum diuji di CCTV nyata.

## Hasil (diisi setelah selesai)
Ringkasan 27 Des 2026: kode selesai dan di-merge ke `main` lokal (`45d1656`). Belum diuji di CCTV nyata.

- Aturan: fase dengan tekanan terbesar dipilih (bawaan `tekanan`), sesuai bagian "Keputusan hasil diskusi" di atas:
  hijau min 10 dtk, maks 60 dtk, selisih >= 2 kendaraan, pengaman tunggu 120 dtk, jenis keputusan `tekanan`,
  `pengaman-tunggu`, `hijau-maks`, `hijau-kosong`.
- Env (dibaca di `dashboard/server/bayangan/konfig.ts`): `BAYANGAN_URUTAN` = `tekanan` (bawaan) atau `tetap` (urutan
  lama U, T, S, B); `BAYANGAN_TUNGGU_MAKS` = 120 (detik, rentang 10-3600).
- Tes: tes mesin dan paritas di `dashboard/tests/bayangan/`; tes terakhir pada `f084d91`: 2326 lulus, 23 dilewati,
  0 gagal (suite penuh, angka dari manajer).
- Alat ukur: tombol Unduh log keputusan (CSV) dan Ringkasan (`4cf8efa`); skrip `dashboard/tools/ringkas-uji-mvp.ts`
  (`f084d91`).

Batasan:
- `perkiraanSisa` (perkiraan sisa antrean di model) belum diverifikasi pada data nyata.
- Efisiensi pada dua kaki padat yang bergantian belum diukur.
- Ambang (10, 60, 2, 120 dtk) adalah asumsi; jangan disetel sebelum ada data nyata.
- Tekanan = antrean model, bukan antrean kamera; deteksi baru menangkap sekitar 1/3 kendaraan.
- Tidak ada klaim akurasi atau klaim lebih baik dari waktu tetap.
