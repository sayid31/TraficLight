# Langkah uji MVP Max Pressure (untuk pemilik)

Dibuat: 25 Des 2026, atas perintah pemilik ("berikan langkah uji lagi di plan/uji.md catat, berikan langkah dengan
jelas per bagiannya").
Acuan: `plan/2026-12-23-mvp-max-pressure-kamera.md` (kriteria 1-5) dan `plan/2026-12-23-pantau-otomatis-adaptif.md`.

## Ringkasan langkah (checklist, 27 Des 2026)

Rincian ada di bagian yang ditunjuk. Urutan dan langkah manajer ada di
`plan/2026-12-23-mvp-max-pressure-kamera.md` ("Langkah konkret berikutnya").

- [ ] P1 (5 mnt): salin `storage/app.db` sebagai cadangan. Bagian A langkah 6.
- [ ] P2 (10 mnt): `$env:DETEKSI_PROVIDER="dml"`, lalu `bun run dev` dengan DB biasa. Bagian A.
- [ ] P3 (60-70 mnt): uji 1 jam pemantauan otomatis; catat FPS tiap 10-15 mnt. Bagian B.
- [ ] P4 (10 mnt): periksa mode bayangan lewat tombol Ringkasan (target Max Pressure >=90%). Bagian C.
- [ ] P5 (40-60 mnt): unduh CSV, pilih 20 titik, isi tabel penilaian. Bagian D.
- [ ] P6 (5 mnt): simpan CSV di `dashboard/storage/uji-mvp/` (diabaikan git), lalu jalankan
  `bun tools/ringkas-uji-mvp.ts kriteria3 ...` dan `kriteria4 ...`. Bagian F.
- [ ] P7: kirim hasil ke manajer sebagai angka atau teks saja, tanpa gambar kamera. Bagian F.

Cara pakai: kerjakan bagian A dulu, lalu B, C, D. Isi tabel "Catatan hasil" di tiap bagian. Semua perintah
dijalankan di PowerShell, dari folder `dashboard`.

## Perkiraan waktu Anda

| Bagian | Isi | Waktu aktif Anda |
| --- | --- | --- |
| A | Persiapan | 10 menit |
| B | Pantau otomatis, 60 menit | 15 menit mengisi tabel (sisanya menunggu) |
| C | Bayangan Max Pressure aktif | 10 menit (jalan bersamaan dengan B) |
| D | Periksa 20 titik keputusan | 40-60 menit |
| E | Marka/kalibrasi (opsional) | 15 menit |
| F-G | Kirim bahan, bersihkan | 10 menit |

Total sekitar 2-3 jam, termasuk menunggu 60 menit di B dan C.

## Peringatan keamanan

- Jangan menempel URL CCTV, token, atau isi `.env` ke pesan apa pun.
- Jangan membuka atau mengirim gambar kamera. Kirim hanya teks dan angka.
- Log server sudah tanpa URL kamera. Tetap baca sekilas sebelum menempel; bila ada alamat `http://...` yang tidak
  dikenal, hapus barisnya.

---

## A. Persiapan (sekali)

**Tujuan:** server baru menyala dengan pengaturan yang benar, memakai database sehari-hari.

**Persiapan:** Windows 11, Bun Windows, simpang Denpasar (4 kamera) sudah terdaftar, Anda bisa login Google di
`http://localhost:3005`.

**Langkah:**

1. Hentikan server lama. Di jendela PowerShell tempat `bun run dev` berjalan, tekan `Ctrl+C`. Tutup jendela itu.
2. Pastikan tidak ada instance lain di port 3005. Buka jendela PowerShell baru dan jalankan:

   ```powershell
   Get-NetTCPConnection -LocalPort 3005 -State Listen -ErrorAction SilentlyContinue
   ```

   Hasilnya harus kosong. Bila ada baris, server lama masih hidup; hentikan dulu.
3. Pindah ke folder `dashboard` (ganti `<jalur>` dengan jalur repo Anda):

   ```powershell
   cd "<jalur>\dashboard"
   ```

4. Pakai pengaturan DML (kartu grafis Windows). Hanya berlaku di jendela ini:

   ```powershell
   $env:DETEKSI_PROVIDER="dml"
   ```

5. Pastikan pemantauan otomatis tidak dimatikan. Perintah ini harus mencetak baris kosong atau tidak ada nilai:

   ```powershell
   $env:DETEKSI_PANTAU_OTOMATIS
   ```

   Bila tercetak `0`, `false`, `off`, atau `no`, hapus dengan `Remove-Item Env:DETEKSI_PANTAU_OTOMATIS`.
6. **Salin database dulu.** Server baru menjalankan migrasi 0008 (tabel log keputusan) otomatis saat mulai, dan
   itu mengubah `storage/app.db`. Server harus sudah mati (langkah 1). Salin, misalnya:

   ```powershell
   Copy-Item storage\app.db storage\app.db.sebelum-0008
   ```

   Lalu jalankan server. Ini memakai database sehari-hari (`storage/app.db`, bawaan `DATABASE_FILE`). Jangan mengisi
   `DATABASE_FILE` dan jangan mengubah `PORT`:

   ```powershell
   bun run dev
   ```

7. Biarkan jendela ini terbuka sampai uji selesai. Jangan menutupnya.

**Yang seharusnya terlihat:** log server berjalan tanpa galat merah. Bila server baru dinyalakan, baris
`pantau otomatis: simpang dinyalakan` muncul (bisa beberapa saat setelah menyala).

**Jika tidak sesuai:**

- Port dipakai: ulangi langkah 2.
- Tidak ada baris "pantau otomatis" setelah 2 menit: periksa langkah 5, lalu kirim 20 baris log terakhir.
- Tulis bila `DETEKSI_PROVIDER` salah ketik: server memakai CPU dan simpang 4 kaki tidak muat (hanya 1 kamera). Ini
  harus dihindari.

**Aturan CCTV (ingat):** sistem hanya membaca kamera; tidak menyimpan video; URL kamera tidak tampil di mana pun.
Bila Anda melihat URL di layar atau log, hentikan uji dan beri tahu saya.

| Catatan hasil A | Isi |
| --- | --- |
| Waktu mulai server | |
| Port 3005 kosong sebelum mulai (ya/tidak) | |
| `DETEKSI_PROVIDER` = dml (ya/tidak) | |
| Masalah | |

---

## B. Uji 1: pemantauan otomatis jalan sendiri (kriteria 1)

**Tujuan:** simpang menyala sendiri tanpa tombol Mulai, tetap jalan 60 menit, dan tetap jalan walau halaman ditutup.

**Persiapan:** bagian A selesai. Jam tangan atau pengatur waktu. Siapkan tabel di bawah.

**Langkah:**

1. Setelah server menyala, tunggu 3 sampai 6 menit. Ini masa warm-up (model dimuat dan tenggang 180 detik; FPS belum
   dinilai selama tenggang).
2. Buka `http://localhost:3005` (bukan `127.0.0.1`), login, lalu buka menu Layar pantau, pilih simpang Denpasar.
3. Perhatikan layar (lihat "Yang seharusnya terlihat").
4. Catat waktu mulai uji (jam). Biarkan berjalan 60 menit.
5. Isi tabel FPS tiap 10-15 menit: baca angka FPS di pojok kanan atas tiap tile kamera (misalnya `4.5 FPS`).
   Catat juga apakah ada tulisan "Dijeda", "lambat", atau "Tidak berjalan: kapasitas penuh".
6. Di tengah uji (misalnya menit 20), tutup tab Layar pantau selama 10 menit. Jangan matikan server. Lalu buka lagi.
   Harapannya simpang tetap berjalan dan bayangan tidak mulai dari nol.
7. Setelah 60 menit, catat hasil akhir.

**Yang seharusnya terlihat:**

- Lencana "Dipantau otomatis" di kepala halaman. Tidak ada tombol biru "Mulai live simpang".
- Tombol merah "Hentikan live simpang" boleh ada (untuk admin).
- Tiap tile kamera berisi video dengan kotak deteksi, bukan tulisan "Live belum dimulai".
- FPS tiap kamera di atas 3. DML sekitar 4-5 FPS per kamera pada ukur sebelumnya (dari README; bisa berbeda).
- Setelah halaman dibuka lagi (langkah 6), video muncul lagi dan lencana tetap "Dipantau otomatis".

**Jika tidak sesuai:**

| Yang terlihat | Arti | Yang dilakukan |
| --- | --- | --- |
| "Dipantau otomatis (lambat: FPS di bawah 3)" | Hanya peringatan; simpang tetap jalan | Catat di tabel. Bila lebih dari 3 menit terus-menerus, server menghentikannya sendiri |
| "Dijeda (FPS rendah), sisa N menit" | Dihentikan karena lambat; jeda 5 menit | Tunggu atau klik "Lanjutkan" |
| "Dijeda (dihentikan manual)" | Ada yang menekan Hentikan; jeda 60 menit | Klik "Lanjutkan" |
| "Tidak berjalan: kapasitas penuh" | Komputer tidak muat | Cek `DETEKSI_PROVIDER` (harus dml) |
| Tombol kecil "Coba nyalakan" | Gagal menyala; server mencoba lagi tiap 30 detik | Klik sekali, tunggu 1 menit |
| "Pemantauan otomatis dimatikan" | Env mematikan | Lihat A langkah 5 |

Bila klik Mulai atau Lanjutkan menjawab "Server sedang menyalakan", tunggu satu menit; jangan klik berulang.

**Bila gagal, kirim ke saya (teks saja, tanpa gambar kamera):**

1. Semua baris log server yang mengandung `pantau otomatis:` dan `live simpang:` (salin dari jendela PowerShell).
2. Nilai `DETEKSI_PROVIDER` (jalankan `$env:DETEKSI_PROVIDER`).
3. Isi JSON dari alamat ini (buka di tab browser saat login, lalu salin teksnya):
   `http://localhost:3005/api/app/live-simpang/pantau-otomatis`
   Isinya hanya status per simpang (`aktif`, `simpang`, `lambat`, `jeda`); tanpa alamat kamera.

**Pemulihan:**

- Klik "Lanjutkan" bila status Dijeda.
- Bila tetap gagal dan Anda ingin mematikan pantau otomatis: hentikan server (`Ctrl+C`), lalu:

  ```powershell
  $env:DETEKSI_PANTAU_OTOMATIS="0"
  bun run dev
  ```

  Dengan itu tombol "Mulai live simpang" muncul lagi (jalur manual) dan Anda harus menekannya sendiri.

**Catatan hasil B**

| Jam | Menit ke | FPS kamera 1 | FPS kamera 2 | FPS kamera 3 | FPS kamera 4 | Ada "Dijeda"/"lambat"/"kapasitas penuh"? |
| --- | --- | --- | --- | --- | --- | --- |
| | 0 | | | | | |
| | 10-15 | | | | | |
| | 20-30 | | | | | |
| | 30-45 | | | | | |
| | 45-60 | | | | | |
| | 60 | | | | | |

| Pertanyaan | Jawaban |
| --- | --- |
| Lencana "Dipantau otomatis" terlihat? | |
| Tombol biru "Mulai" tidak ada? | |
| Setelah halaman ditutup 10 menit lalu dibuka: masih jalan? | |
| Total waktu berjalan tanpa putus (menit) | |

---

## C. Uji 2: bayangan Max Pressure aktif (kriteria 1)

**Tujuan:** selama 60 menit, bayangan lampu memakai Max Pressure, bukan Timer, minimal 90% waktu (54 dari 60 menit).

**Persiapan:** bagian B berjalan. Bagian C dikerjakan bersamaan dengan B, pada jam pengecekan yang sama.

**Langkah:**

1. Di Layar pantau simpang, lihat kartu Lampu (diagram salib, dengan tulisan "SIMULASI" di tengah).
2. Baca tulisan di tengah diagram. Isinya `Max Pressure` atau `Timer`.
3. Tiap 10-15 menit (bersamaan dengan tabel B), catat modenya. Bila `Timer`, catat juga teks penjelas di kartu
   (baris "Mode timer: ...").
4. Bila Anda sedang menjauh, cukup catat saat kembali; tulis kondisi saat itu saja.
5. Hitung persen: jumlah pengecekan bertulisan Max Pressure dibagi jumlah pengecekan, dikali 100.

**Yang seharusnya terlihat:** `Max Pressure` hampir selalu. Arti `Timer`: salah satu kamera putus lebih dari 5 detik
(`BAYANGAN_PUTUS_S`, bawaan 5), atau ada kaki yang tidak ikut live. Bayangan memakai waktu tetap sampai semua kamera
sehat 30 detik berturut-turut (`BAYANGAN_PULIH_S`, bawaan 30), lalu kembali ke Max Pressure di pergantian fase
berikut. Sumber: `dashboard/server/bayangan/konfig.ts:22-23`.

**Jika tidak sesuai:** bila Timer muncul lebih dari 10% pengecekan, salin teks "Mode timer: ..." dan kirim ke saya.
Teks itu menyebut kaki mana yang bermasalah.

**Catatan penting:** pengecekan tiap 10-15 menit hanya contoh, bukan pengukuran penuh. Persen yang Anda hitung
kira-kira. Pengukuran penuh menunggu log keputusan (di bawah).

**Log keputusan dan alasan pilihan:** sudah ada. Kartu Lampu menampilkan "Dipilih karena ..." dan batang tekanan per
kaki (angka kendaraan). Server mencatat satu baris tiap hijau berakhir (pindah fase), disimpan 30 hari.

`<id>` = id simpang Denpasar. Lihat di alamat halaman: `http://localhost:3005/app/pantau/<id>`.

Setelah uji 60 menit, tanpa PowerShell, lewat browser yang sudah login. Di kartu Lampu (halaman
`/app/pantau/<id>`), di bawah ada pilihan rentang ("1 jam terakhir", "24 jam terakhir", "Semua (maks 5000 baris)"),
tombol "Unduh log keputusan (CSV)", dan tombol "Ringkasan":

1. Klik "Ringkasan" di kartu Lampu (jumlah keputusan, persen waktu per mode, distribusi fase, jumlah per pemicu;
   tampil di jendela kecil berlabel SIMULASI). Cadangan bila tombol bermasalah: buka alamat ini di tab baru, lalu
   salin teksnya:

   ```text
   http://localhost:3005/api/app/simpang/<id>/bayangan/keputusan/ringkasan
   ```

2. Klik tombol "Unduh log keputusan (CSV)" di kartu Lampu; berkas `keputusan-bayangan-<id>.csv` terunduh. Cadangan
   (manual): membuka alamat ini di tab baru juga mengunduh berkas yang sama:

   ```text
   http://localhost:3005/api/app/simpang/<id>/bayangan/keputusan?format=csv&batas=5000
   ```

3. Anda boleh menyalin isi CSV ke spreadsheet (Excel atau Google Sheets) untuk mengurutkan dan menghitung. Kolom:
   `waktu_iso, waktu_ms, simpang, detik_simulasi, mode, pemicu, fase_sebelumnya, fase_dipilih, lama_hijau_dtk,
   tekanan_per_kaki_kend, masukan_per_kaki, alasan`. Kolom `pemicu` memuat jenis keputusan.

Catatan: tanpa `dari` dan `sampai`, yang diambil 24 jam terakhir. Tanpa `batas`, hanya 500 baris terbaru; maksimum
5000. Bila ingin rentang tertentu: `&dari=<epoch ms atau tanggal ISO>&sampai=<...>`. Alamat salah akan dijawab galat
`DATA_TIDAK_VALID`. Tekanan di log adalah antrean MODEL (kendaraan), bukan antrean kamera, dan di mode timer hanya
info.

Sumber: `dashboard/server/api/simpang.ts:162-213`, `dashboard/server/bayangan/log-keputusan.ts:82-95`.

**Aturan pemilihan fase (berlaku sejak plan `plan/2026-12-25-max-pressure-pilih-fase.md`):** fase dengan tekanan
terbesar dipilih, bukan urutan tetap. Jenis keputusan di log: `tekanan`, `pengaman-tunggu` (kaki belum hijau lebih
dari 120 dtk), `hijau-maks` (hijau mencapai 60 dtk), `hijau-kosong` (fase sekarang tekanan 0). Angka-angkanya asumsi.
Bagian ini bergantung pada kode di cabang `fitur/max-pressure-pilih-fase`; sebelum cabang itu digabung, kolom
`pemicu` bisa berisi nilai lama.

**Catatan hasil C**

| Jam | Mode di kartu Lampu (Max Pressure/Timer) | Bila Timer: teks "Mode timer: ..." |
| --- | --- | --- |
| | | |
| | | |
| | | |
| | | |
| | | |
| | | |

| Perhitungan | Isi |
| --- | --- |
| Jumlah pengecekan Max Pressure | |
| Jumlah pengecekan total | |
| Persen Max Pressure (target 90% atau lebih) | |

---

## D. Uji 3: periksa 20 titik keputusan (kriteria 3)

**Tujuan:** menilai apakah kaki yang mendapat hijau adalah kaki dengan tekanan (kendaraan menunggu menurut model)
terbanyak. Target lebih dari 80% cocok (17 dari 20 atau lebih). Ini uji awal, bukan klaim akurasi.

**Persiapan:** simpang berjalan dalam mode Max Pressure, minimal 60 menit. Siapkan 20 baris di tabel. Ada dua
sumber untuk tiap titik: log keputusan (kolom "kaki terpadat menurut tekanan di log") dan pengamatan Anda atas
video.

**Langkah:**

1. Setelah uji 60 menit, klik tombol "Unduh log keputusan (CSV)" di kartu Lampu, lalu klik "Ringkasan" (lihat
   bagian C, "Log keputusan dan alasan pilihan"; alamat manual tetap boleh sebagai cadangan).
2. Pilih 20 baris CSV. Aturannya tetap dari awal, misalnya tiap baris ke-N sehingga tersebar rata, dan jangan
   memilih baris yang "bagus saja". Bila baris kurang dari 20, pakai semuanya dan tulis jumlahnya.
3. Tiap baris: catat `waktu_iso`, kaki di `fase_dipilih` (kaki hijau), nilai `pemicu` (tekanan, pengaman tunggu,
   hijau maks, atau hijau kosong), dan kaki dengan angka terbesar di `tekanan_per_kaki_kend` (kaki terpadat menurut
   tekanan di log).
4. Cocok (log) = kaki hijau sama dengan kaki terpadat menurut tekanan di log. Baris berjenis `pengaman-tunggu`,
   `hijau-maks`, atau `hijau-kosong` sengaja memilih bukan karena tekanan terbesar. Hitung dan catat jenisnya; jangan
   disembunyikan.
5. Pengamatan video (opsional, bila Anda menonton): pada jam yang sama lihat empat tile kamera, tulis kaki yang
   menurut Anda paling padat. Ini penilaian Anda, bukan hitungan manual.
6. Bila tidak cocok, tulis alasan singkat (mis. "kaki utara sepi tapi hijau", "motor di kaki timur tidak
   terdeteksi").
7. Hitung persen cocok (log): jumlah cocok dibagi 20, dikali 100. Dari seluruh CSV, hitung juga: jumlah baris
   `pengaman-tunggu`, dan waktu tunggu terpanjang tiap kaki (selisih terbesar antar hijau berurutan kaki itu).

**Yang seharusnya terlihat:** kaki hijau umumnya kaki bertekanan terbesar, kecuali pada jenis `pengaman-tunggu`,
`hijau-maks`, dan `hijau-kosong`. Selisih tekanan di bawah 2 kendaraan dipertahankan di fase sekarang, jadi kaki
hijau bisa bukan yang terbesar dengan selisih kecil. Catat saja apa adanya.

**Jika tidak sesuai:** tulis di kolom catatan. Jangan mengubah pengaturan untuk "memperbaiki" hasil.

**Peringatan jujur:**

- Ini uji awal dengan sampel kecil (20 titik) dan satu simpang. Hasilnya bukan klaim akurasi umum.
- Deteksi baru menangkap sekitar sepertiga motor di antrean padat (belum fine-tune). Kaki yang penuh motor bisa
  terlihat sepi oleh sistem. Bila itu penyebab tidak cocok, tulis "motor tidak terdeteksi".
- "Kaki terpadat menurut tekanan di log" adalah antrean model, bukan hitungan nyata. "Kaki terpadat menurut Anda"
  adalah penilaian dari video, bukan hitungan manual.
- Angka aturan (hijau 10 dan 60 dtk, selisih 2, tunggu 120 dtk) asumsi awal.

**Catatan hasil D**

| No | Jam | Kaki hijau (sistem) | Jenis keputusan (tekanan/pengaman/hijau maks) | Kaki terpadat menurut tekanan di log | Kaki terpadat (menurut Anda) | Cocok? (ya/tidak) | Catatan |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | | | | | | | |
| 2 | | | | | | | |
| 3 | | | | | | | |
| 4 | | | | | | | |
| 5 | | | | | | | |
| 6 | | | | | | | |
| 7 | | | | | | | |
| 8 | | | | | | | |
| 9 | | | | | | | |
| 10 | | | | | | | |
| 11 | | | | | | | |
| 12 | | | | | | | |
| 13 | | | | | | | |
| 14 | | | | | | | |
| 15 | | | | | | | |
| 16 | | | | | | | |
| 17 | | | | | | | |
| 18 | | | | | | | |
| 19 | | | | | | | |
| 20 | | | | | | | |

| Hasil | Isi |
| --- | --- |
| Jumlah cocok (kaki hijau = terpadat menurut tekanan di log) | |
| Persen cocok (jumlah / 20 x 100) | |
| Target lebih dari 80% tercapai? | |
| Jumlah baris jenis pengaman tunggu (dari seluruh CSV) | |
| Waktu tunggu terpanjang per kaki (detik; U / T / S / B) | |

---

## E. Uji 4 (opsional): marka dan kalibrasi

Fitur ini dibekukan (sudah jadi, tidak dikembangkan, bukan syarat MVP). Kerjakan hanya bila ada waktu.

**Tujuan:** mencatat apakah marka/zona Surabi di live masih meleset (isu terbuka di plan MVP).

**Langkah:**

1. Di Layar pantau, buka tile kamera Surabi.
2. Lihat apakah garis dan zona jatuh pada jalan yang benar.
3. Catat meleset atau tidak, kaki mana. Jangan menempel gambar; tulis dengan kata-kata.

**Jika meleset:** kemungkinan sesi live memakai penanda lama, atau lebar dan panjang kalibrasi tertukar (analisis 23
Des, belum terbukti). Kirim catatan saja; jangan mengubah penanda sendiri.

| Catatan hasil E | Isi |
| --- | --- |
| Surabi: marka/zona pas? | |
| Kaki yang meleset | |
| Keterangan | |

---

## F. Bahan laporan (kriteria 5)

Setelah uji, kirim ke saya (teks saja):

1. Tabel B (FPS dan status), lengkap dengan jawaban pertanyaan di bawahnya.
2. Tabel C (mode per pengecekan dan persen Max Pressure).
3. Tabel D (20 titik, jumlah dan persen cocok).
4. Tabel E bila dikerjakan.
5. Tangkapan layar hanya bila isinya teks UI saja (lencana, tulisan mode, status). Tanpa gambar kamera.
6. Bila ada masalah: bahan di B "Bila gagal, kirim ke saya".
7. Jawaban dua pertanyaan terbuka: apakah masukan "kendaraan di zona" boleh dipakai selain `masuk`; dan apakah syarat
   layanan pengelola CCTV Denpasar mengizinkan pemantauan terus-menerus.

Yang akan saya buat:

- Kriteria 4: skrip ringkasan yang membandingkan kendaraan menunggu rata-rata Max Pressure dan waktu tetap di model
  bayangan (berlabel asumsi). Menunggu L2/L5; belum ada.
- Kriteria 5: laporan 2-3 halaman di `laporan/` yang memisahkan "terbukti" dan "asumsi". Belum ada.

Skrip ringkasan L5 sudah ada (27 Des 2026; belum dijalankan pada log CCTV nyata). Perintah PowerShell dari folder
`dashboard`; isian tabel D disimpan sebagai CSV dengan kolom `waktu,kaki_dipilih,kaki_terpadat_menurut_pemilik,cocok,catatan`
(`waktu` = `waktu_iso` dari log, `cocok` = ya atau tidak):

```powershell
bun tools/ringkas-uji-mvp.ts kriteria3 --log "C:\unduhan\log.csv" --penilaian "C:\unduhan\penilaian.csv"
bun tools/ringkas-uji-mvp.ts kriteria4 --log "C:\unduhan\log.csv" --format json
```

Kriteria 4 hanya perkiraan kasar di model buatan sendiri (arus jenuh 5100 kend/jam asumsi), bukan lalu lintas nyata.

---

## G. Mematikan dan membersihkan setelah uji

1. Di jendela PowerShell server, tekan `Ctrl+C`. Tunggu sampai prompt kembali.
2. Hapus pengaturan di jendela itu:

   ```powershell
   Remove-Item Env:DETEKSI_PROVIDER
   Remove-Item Env:DETEKSI_PANTAU_OTOMATIS -ErrorAction SilentlyContinue
   ```

   Setelan `$env:` hanya berlaku di jendela tersebut; menutup jendela juga menghapusnya.
3. Cek tidak ada server tersisa (hasil harus kosong):

   ```powershell
   Get-NetTCPConnection -LocalPort 3005 -State Listen -ErrorAction SilentlyContinue
   ```

4. Data uji ada di database sehari-hari (`storage/app.db`); tidak perlu dihapus. Tidak ada video yang disimpan ke
   disk oleh uji ini.

---

## Yang belum diverifikasi saat dokumen ini ditulis

- Semua langkah belum dijalankan di CCTV dan DML nyata; tampilan belum diuji di browser (plan pantau otomatis,
  "Belum diuji").
- Endpoint log keputusan (L2) dan alasan pilihan (L3) ada di kode (dibaca di `simpang.ts`), tetapi belum diuji di
  browser atau CCTV. Aturan pilih fase tekanan terbesar sedang dikerjakan (cabang `fitur/max-pressure-pilih-fase`);
  nilai kolom `pemicu` dan teks alasan belum diverifikasi.
- Cara unduh CSV lewat tab browser berdasarkan header `content-disposition: attachment` di kode; belum dicoba.
- Nama berkas salinan database `app.db.sebelum-0008` hanya contoh; `Copy-Item` tidak dijalankan di sini.
- Angka FPS yang "seharusnya" (4-5 per kamera) diambil dari ukur lama di README, bukan jaminan.
- `Get-NetTCPConnection` dan `Remove-Item Env:` adalah perintah standar PowerShell; tidak dijalankan di sini.
