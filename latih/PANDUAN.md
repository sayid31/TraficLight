# Panduan melatih detektor untuk satu kaki simpang (CCTV Magelang)

Status: **belum diuji sampai akhir**. Skrip `siapkan_dataset.py` lulus tes dengan data buatan. Colab, rekam, dan
pelabelan belum dijalankan. Semua angka target di sini adalah perkiraan, bukan hasil ukur.

Tujuan: model yang lebih baik dari yolo26s bawaan untuk satu kamera. Kendaraan yang berdempetan dan kecil di kejauhan
tidak boleh terlewat (sekarang baru sekitar 1/3 yang terdeteksi), dan jenisnya harus lebih tepat.

Semua perintah dijalankan di PowerShell dari folder utama `TraficLight`.

Isi folder `latih\`:

| Berkas                       | Isi                                                                  |
| ---------------------------- | -------------------------------------------------------------------- |
| `latih\siapkan_dataset.py`   | menyiapkan dataset (Eksperimen 0 atau gabungan) dan mencetak angka   |
| `latih\colab_finetune.ipynb` | notebook Colab (latih, uji, ekspor ke ONNX)                          |
| `latih\tests\`               | tes (`.\.venv\Scripts\python.exe -m pytest latih\tests -q`)          |
| `latih\dataset_eks0\`        | dataset Eksperimen 0 (dibuat skrip), beserta `latih\dataset_eks0.zip` |
| `latih\rekaman\` (kamu buat) | klip hasil rekam. **Jangan dibagikan.**                              |
| `latih\hasil\` (kamu buat)   | `best.pt`, angka hasil, dan ONNX dari Colab                          |

---

## Eksperimen 0 (sekarang)

Ini percobaan pertama. Kita melatih model hanya dengan dataset yang sudah ada di komputer: **Indonesia Vehicle v1**.
Belum ada foto dari kamera Magelang di dalamnya.

### Peringatan jujur, baca dulu

Dataset ini berisi **foto dekat**. Rata-rata hanya sekitar 1,1 kendaraan per foto. Kendaraannya besar: kotak
tengahnya memenuhi sekitar 57% luas foto. Sedangkan CCTV Magelang berisi banyak kendaraan kecil yang berdempetan.

Artinya:

- Kemungkinan besar model ini **tidak memperbaiki** deteksi kendaraan berdempetan atau kecil.
- Model bisa **jadi lebih buruk**. Ia bisa "lupa" cara melihat kendaraan kecil, karena selama dilatih ia hanya melihat
  kendaraan besar.
- Nilai mAP pada data uji dataset itu akan terlihat bagus, tetapi itu **tidak berarti** bagus di CCTV. Jangan tertipu.

Angka hasil menjalankan skrip (30 Nov 2026, dibuang: duplikat augmentasi dan foto yang bocor):

| Bagian | Foto | Kotak | Kotak per foto |
| ------ | ---- | ----- | -------------- |
| train  | 7141 | 7956  | 1,11           |
| val    | 2036 | 2234  | 1,10           |
| test   | 1009 | 1103  | 1,09           |

Foto bocor yang dibuang: 52 dari val (ada juga di train) dan 32 dari test (ada di train atau val).

Lalu untuk apa? Dua hal:

1. Menguji seluruh alur dari awal sampai akhir: Colab, lalu ONNX, lalu dashboard. Kalau alur ini jalan sekarang,
   nanti tinggal mengganti datanya.
2. Melihat apakah pengenalan **jenis** kendaraan (motor, mobil, bus, truk) membaik.

### Kenapa hanya 4 kelas?

Dataset ini hanya punya motor, mobil, bus, dan truk (kelas "Pickup" digabung ke mobil). Tidak ada sepeda, becak, atau
bentor. Jadi di Eksperimen 0 model hanya punya 4 kelas. Model dengan 7 kelas baru dibuat nanti, dari foto Magelang
yang kamu label sendiri.

### Langkah demi langkah

1. Buka PowerShell di folder `TraficLight`.
2. Pastikan dataset belum pernah dibuat. Kalau folder `latih\dataset_eks0` sudah ada dan terisi, tambahkan `--timpa`
   di perintah langkah 3.
3. Buat dataset. Skrip hanya **menyalin** foto. Foto asli tidak diubah atau dipindah.

   ```powershell
   .\.venv\Scripts\python.exe latih\siapkan_dataset.py --hanya-indonesia `
     --indonesia datasets\indonesia-vehicle-v1 dashboard\dataset_baru `
     --keluar latih\dataset_eks0
   ```

   Dua folder sumber dipakai karena datanya sempat terbelah: sebagian di `datasets\indonesia-vehicle-v1`, sebagian
   di `dashboard\dataset_baru`. Skrip membaca keduanya.
4. Skrip mencetak ringkasan angka: jumlah foto, jumlah kotak, kotak per foto, dan kotak per kelas. Ia juga
   melaporkan berapa foto yang dibuang karena **bocor** (foto yang sama ada di data latih dan data uji; ini membuat
   nilai uji terlihat terlalu bagus). Lihat angkanya, catat.
5. Buat zip (sekitar 0,85 GB, jadi unggahan ke Drive butuh waktu):

   ```powershell
   Compress-Archive -Path latih\dataset_eks0\* -DestinationPath latih\dataset_eks0.zip -Force
   ```

6. Buka [colab.research.google.com](https://colab.research.google.com) dan masuk dengan akun Google.
7. Unggah dua berkas ke Google Drive, di folder `latih` (buat folder itu di Drive bila belum ada):
   - `latih\dataset_eks0.zip` menjadi `Drive\latih\dataset_eks0.zip`
   - `latih\colab_finetune.ipynb` (bisa juga dibuka lewat menu File > Upload notebook di Colab)
8. Buka notebook. Pilih menu Runtime > Change runtime type > **T4 GPU**. Tanpa GPU, jangan lanjut.
9. Di sel "Pengaturan" paling atas, pastikan `PILIHAN_DATASET = "eks0"`. Angka lain boleh dibiarkan.
10. Jalankan sel satu per satu dari atas ke bawah (tombol putar di kiri sel). Colab akan minta izin ke Drive: izinkan.
    - Sel cek dataset akan berhenti bila jumlah foto dan label tidak cocok. Itu tanda ada yang salah, jangan paksa lanjut.
    - Melatih memakan waktu. Jangan tutup tab.
11. Setelah selesai, hasilnya ada di `Drive\latih\hasil_eks0\`: `best.pt`, `metrik.json`, berkas ONNX, dan grafik.
12. Unduh isi folder itu ke komputer, ke `latih\hasil\eks0\`.

### Cara menilai hasilnya

Jangan hanya lihat mAP uji. Bandingkan dengan **model bawaan**, pada dua hal yang sama:

- klip `asset\clip_60s.mp4`, dan
- tayangan live Magelang.

Yang dilihat: jumlah kendaraan yang terdeteksi, apakah kendaraan kecil dan berdempetan masih terdeteksi, dan apakah
jenisnya lebih tepat. Karena belum ada hitungan manual, ini hanya **bukti tidak langsung**, bukan akurasi.

Menjalankan ONNX 4 kelas di dashboard butuh dashboard yang bisa membaca kelas selain bawaan COCO. Itu dikerjakan di
bagian lain (lihat plan `plan\2026-11-30-matangkan-satu-kaki.md`). Sebelum itu siap, cukup simpan hasilnya.

Kalau hasilnya buruk, itu **bukan kegagalan**. Itu informasi: berarti memang perlu foto dari kamera ini sendiri.

---

## Keputusan yang sudah diambil (30 Nov 2026)

- Kelas ada 7, urutannya tetap: `motor` 0, `mobil` 1, `bus` 2, `truk` 3, `sepeda` 4, `becak` 5, `bentor` 6. Pikap
  masuk `mobil`. Jangan ubah urutan setelah mulai melabel.
- Alat label: awalnya CVAT lokal; **diganti label di UI dashboard (2 Des 2026, berlaku sejak 3 Des 2026)**. CVAT tidak
  dipakai lagi.
- Rekam, ambil frame, galeri, label, dan buat dataset kini ada di dashboard (halaman Latih, lihat "Jalur UI" di bawah).
  Langkah terminal di bagian 0, A, C, dan E tetap berlaku sebagai jalur manual cadangan.
- Melatih tetap di Google Colab (komputer ini hanya CPU). Unggah model hasil latih ke UI menyusul (bagian H plan
  `plan\2026-12-01-frame-ui-hitung-manual-simulasi.md`, belum dibuat).
- Garis untuk hitungan manual = garis penanda di dashboard (garis masuk dan garis berhenti).
- Pembagian 3 hari disetujui, tetapi dijalankan sambil jalan (paralel dengan Eksperimen 0).

---

## Jalur UI (utama, sejak 3 Des 2026)

Semua lewat dashboard, sebagai super-admin, di halaman Latih (`/app/latih`). Halaman itu punya 6 langkah bernomor.
Alamat CCTV tidak pernah sampai ke browser, jadi bagian 0 tidak diperlukan. Pengguna sudah mencoba langkah 1-4 di
browser dan ponsel (3 Des 2026, "normal semua"). Yang **belum diuji**: dataset dari label UI sampai Colab, dan model
hasilnya.

1. **Rekam klip**: pilih kamera dan durasi (1, 2, 3, atau 5 menit). Centang "Untuk hitungan manual" bila klip itu
   untuk uji (klip GT tidak dipakai melatih). Area privasi ditutup saat merekam. Syarat stream pemda tetap perlu kamu
   cek (lihat bagian A).
2. **Ambil frame**: dari klip di daftar, atur interval (bawaan 2,5 detik) dan buang frame mirip. Klip biasa dihapus
   otomatis setelah frame berhasil diambil. Klip GT ditolak kecuali dipaksa, dan frame-nya hanya masuk test.
3. **Galeri frame**: lihat thumbnail, hapus frame jelek (frame berlabel ikut menghapus labelnya), jadikan satu frame
   gambar acuan penanda. Nomor frame bukan waktu video.
4. **Label**: klik "Label frame ini" di galeri, atau "Buka Editor Label" di langkah Label. Editor penanda terbuka di
   tab "Label frame" (aturan label di bagian D).
5. **Dataset + Colab**: tentukan peran tiap grup tanggal-jam (latih, val, test, tidak dipakai), buat dataset 7 kelas,
   lalu unduh `dataset.zip`. Petunjuk Colab di halaman itu sama dengan bagian F di bawah (T4 GPU, privasi, AGPL-3.0).
6. **Model**: unggah file `.onnx` hasil Colab (hanya ONNX, maks 120 MB; berkas berakhiran `-nms.onnx` benar, ekspor
   `[1,300,6]` ditolak). Dashboard memvalidasinya (4 atau 7 kelas, imgsz kelipatan 32, satu inferensi uji). Lalu:
   - **Banding**: jalankan banding model baru dengan model aktif pada klip yang sama (klip uji atau klip rekaman).
     Hasilnya angka pembanding (track unik, masuk/keluar, antrean, waktu infer), **bukan akurasi**.
   - **Pakai model ini**: menjadikannya model aktif. Bila live sedang berjalan, live dimulai ulang otomatis.
     "Kembali ke model sebelumnya" membatalkannya.
   - Simpan `best.pt` di Google Drive untuk latih lanjut; dashboard hanya menerima ONNX.
   - Jangan klaim akurasi sebelum dibandingkan dengan hitungan manual (`ground_truth.csv`, bagian B/D).
   Alur ini baru diuji dengan model COCO sebagai bukti alur; **belum diuji** dengan model hasil latih asli.

Alur ringkas: rekam, ambil frame, galeri, label di editor "Label frame", dataset, Colab, unggah ONNX, banding, pakai.

Catatan: hitungan manual (bagian B) belum ada di UI. Bagian itu tetap dikerjakan dengan cara lama.

---

## 0. Alamat CCTV jangan sampai terlihat (jalur manual terminal)

Hanya perlu bila kamu merekam lewat terminal (bagian A). Jalur UI tidak membutuhkannya.

Alamat (URL) ada di `urlcctv.csv`. Jangan dicetak, jangan ditempel ke chat atau dokumen. Masukkan ke variabel
sementara tanpa mencetaknya:

```powershell
$env:CCTV_URL = (Import-Csv urlcctv.csv | Where-Object { $_.lokasi -eq 'Magelang' -and $_.id -eq '<id kamera>' }).url
if (-not $env:CCTV_URL) { 'URL tidak ditemukan' }
```

Ganti `<id kamera>` dengan kolom `id` kamera yang dipantau dashboard. Variabel ini hilang saat jendela PowerShell
ditutup. Pesan galat ffmpeg bisa memuat URL, jadi jangan tempel galatnya ke mana pun. Tutup jendela setelah selesai.

## A. Rekam klip

(Jalur UI: langkah 1 halaman Latih. Di bawah ini jalur manual terminal.)

Syarat pemakaian stream dari pemda **belum dicek**. Cek dulu: bolehkah merekam, menyimpan, dan memakainya untuk
melatih? Hapus klip dan foto sesuai syaratnya (misalnya hapus klip mentah setelah foto diambil).

```powershell
New-Item -ItemType Directory -Force latih\rekaman | Out-Null
$nama = "latih\rekaman\magelang_{0}.mp4" -f (Get-Date -Format "yyyyMMdd-HHmm")
ffmpeg -hide_banner -loglevel error -rw_timeout 15000000 -i $env:CCTV_URL -t 180 -an -c copy $nama
```

- `-t 180` = 3 menit (boleh 120 sampai 300 detik). Kalau hasilnya tidak bisa diputar, hapus `-c copy` dan pakai
  `-c:v libx264 -crf 18`.
- Nama berkas wajib `magelang_YYYYMMDD-HHMM.mp4` (jam mulai rekam). Skrip membaca tanggal dan jam dari nama ini.
- Rekam yang beragam: pagi ramai, siang, sore ramai, malam, hujan bila ada. Perkiraan 10 sampai 20 klip, minimal
  3 hari berbeda. Tiap kondisi direkam di **jam yang berbeda**.
- Cek klip tanpa membukanya: `ffprobe -v error -show_entries stream=width,height,r_frame_rate,duration -of csv=p=0 <klip>`.

## B. Hitungan manual (`ground_truth.csv`)

Ini dipakai untuk menilai model sebelum dan sesudah dilatih. **Klip untuk hitungan manual tidak boleh dipakai melatih.**

Cara membagi klip (per hari dan jam, bukan acak):

1. Satu grup = satu tanggal + satu jam (`YYYYMMDD-HH`). Foto yang mirip dalam satu grup tidak boleh terpisah ke
   latih dan uji.
2. Pilih 2 sampai 3 klip dari grup yang tidak dipakai melatih untuk hitungan manual.
3. Usul pembagian: hari 1 dan 2 untuk latih (semua kondisi). Hari 3: pagi ramai jadi test dan hitungan manual, sore
   jadi val, malam jadi test.
4. Tetapkan pembagian **sebelum** melihat hasil model. Jangan ubah setelah melihat skor.

Merekam klip hitungan manual (diperbarui 4 Des 2026): di halaman Latih langkah 1, centang **"Untuk hitungan manual"**
lalu rekam 2 sampai 5 menit. Klip ini disimpan **14 hari** dan **tidak dipakai melatih**. Putar di PC dari
`latih\rekaman` (jangan dibagikan; isinya video CCTV).

Format `latih\ground_truth.csv` (UTF-8, pakai koma), satu baris per menit per jenis. Kolom `masuk_sisi` baru
(4 Des 2026), dan definisi `antre` **diganti** (sebelumnya "berhenti atau merayap") agar sama dengan antrean dashboard:

| kolom        | arti                                                                                          |
| ------------ | --------------------------------------------------------------------------------------------- |
| `klip`       | nama klip tanpa `.mp4`, mis. `magelang_20261201-1715`                                         |
| `menit`      | menit ke-n dari awal klip: menit 0 = detik 0 sampai 59, menit 1 = detik 60 sampai 119, dst.   |
| `jenis`      | `motor`, `mobil`, `bus`, `truk`, `sepeda`, `becak`, `bentor` (pikap dihitung `mobil`)         |
| `masuk`      | jumlah yang secara fisik melewati **garis masuk** (hijau) ke arah zona antrean, pada menit itu |
| `masuk_sisi` | jumlah yang secara fisik masuk zona antrean lewat tepi lain, **bukan** garis hijau (lihat di bawah) |
| `keluar`     | jumlah yang melewati garis berhenti ke arah keluar, pada menit itu                            |
| `antre`      | jumlah kendaraan di dalam zona antrean pada **detik ke-30** menit itu (lihat di bawah)        |
| `catatan`    | opsional (ragu, hujan, terhalang)                                                             |

Hitungan manual adalah kebenaran lapangan, jadi semua definisi di sini **fisik** dan tidak bergantung pada perilaku
detektor.

`masuk_sisi`: kendaraan yang secara fisik masuk ke zona antrean lewat tepi lain, bukan garis hijau, mis. dari seberang
lewat sisi kiri zona. Satu kendaraan dihitung sekali, sesuai tepi yang ia lewati (`masuk` atau `masuk_sisi`).
Kendaraan yang sudah ada di zona saat klip mulai tidak dihitung masuk.

`antre`: jumlah kendaraan yang ada di dalam zona antrean pada **detik ke-30** tiap menit (hitung langsung, berhenti
maupun bergerak), per jenis. Dashboard menghitung antrean dari awal + masuk - keluar, jadi selisih antara keduanya
justru yang ingin diukur.

Catatan teknis: di dashboard, aturan (f) dan "masuk tepi" di `dashboard/server/lalin/antrean-io.ts` adalah cara
detektor menebak `masuk_sisi`. Perbandingannya dikerjakan alat `ukur-masuk-sisi`.

Contoh (angka karangan, bukan data nyata):

```csv
klip,menit,jenis,masuk,masuk_sisi,keluar,antre,catatan
magelang_20261201-1715,0,motor,14,2,9,11,
magelang_20261201-1715,0,mobil,5,0,3,4,
magelang_20261201-1715,0,truk,1,0,0,1,truk box diragukan
```

Cara menghitung:

1. Pakai garis yang **sama** dengan penanda di dashboard: garis masuk, garis berhenti, dan zona antrean. Arah garis
   berhenti Magelang dibetulkan dulu sebelum mulai.
2. Putar di VLC atau mpv dengan kecepatan 0,5x (0,25x di bagian padat). Jeda dan mundur bila ragu.
3. Kendaraan dihitung saat bagian depannya melewati garis (atau, untuk `masuk_sisi`, saat titik tengah kendaraan
   masuk poligon zona).
4. Antrean dihitung pada satu frame (jeda di detik 30 tiap menit), supaya bisa diperiksa ulang.
5. Bila padat: putar 0,5x dan hitung **satu jenis per putaran** (motor sendiri, lalu mobil dan sisanya).

Membuat `ground_truth.csv` lewat dashboard (4 Des 2026; sisi server selesai, tab UI menyusul): klip GT dihitung di tab
"Hitung manual" (`/app/penanda/:id?tab=hitung&klip=...`), tanpa VLC dan Excel. Server menyimpan log JSON v1 per sesi di
`latih\gt\<klip>\<sid>.json` (di luar `rekaman`, jadi **tidak ikut terhapus** saat klip dihapus; folder `gt/` diabaikan
git) dan membuat CSV dari log lewat `GET /api/app/latih/gt/<klip>/sesi/<sid>/csv` dengan kolom persis di atas
(`klip,menit,jenis,masuk,masuk_sisi,keluar,antre,catatan`). Aturan CSV dari log:

- `menit = floor(t/60)` dari waktu video; `t` dijepit ke [0, durasi). Semua 7 jenis muncul di tiap menit, nol ditulis
  eksplisit.
- `antre` diambil dari sampel detik ke-30. Di dashboard sampel itu **otomatis** (lihat bawah) atau manual (kosong
  bila menit itu tidak disampel). Menit terakhir yang hanya sebagian
  (klip berakhir di tengah menit) diberi catatan "menit parsial"; bandingkan dengan hati-hati.
- Kolom `catatan` memuat catatan sampel antrean menit itu dan catatan klip (menit 0, baris `motor`).
- **Antre otomatis dari tabel** (7 Des 2026): dashboard tidak lagi berhenti di detik ke-30 tiap menit. Saat sesi dibuka
  dashboard meminta **isi awal zona** satu kali (jumlah kendaraan per jenis di zona antrean pada detik 0; boleh
  dilewati, dianggap 0 dan ada peringatan). Antre tiap menit dihitung otomatis per jenis:
  `max(0, awal + sum(masuk + masuk_sisi) - sum(keluar))` untuk kejadian sampai detik ke-30 menit itu, hanya untuk menit
  yang detik ke-30-nya sudah ditonton. Definisinya tetap semua kendaraan di zona antrean pada detik ke-30 (bukan hanya
  yang berhenti), sama dengan mesin. Nilai manual (tombol atau pintasan `N`, video lompat ke detik ke-30 menit itu)
  tidak pernah ditimpa; "Pakai turunan" mengembalikannya. Isi awal zona tersimpan di log sebagai `awalZona`, sampel
  turunan ditandai `otomatis: true` di log (CSV tidak berubah). **Risiko drift**: satu kendaraan yang terlewat atau
  salah jenis terbawa ke menit-menit berikutnya, jadi untuk klip panjang cek manual dengan `N` tiap beberapa menit dan
  perbaiki bila selisih.
- Satu klip boleh dihitung dua kali (sesi `utama` dan `ulang`, jarak beberapa hari) untuk mengukur galat penghitung
  sendiri.
- Klik manual punya jeda 0,3 sampai 1 detik; pencocokan per kejadian dengan mesin (toleransi ±2 detik) hanya
  **indikatif** dan tidak mengklaim penyebab selisih.
- Sewa kunci: selama sesi dikerjakan klip tidak dihapus retensi (sewa 2 menit, diperpanjang tiap simpan; hilang bila
  server restart).
6. Hitung 1 klip dua kali, dengan jarak beberapa hari. Catat selisihnya. Itu galat penghitung (kamu sendiri).

Sesudah CSV jadi, bandingkan dengan dashboard memakai alat `dashboard/tools/ukur-masuk-sisi.ts` (sedang dibuat; lihat
plan `plan/2026-12-01-frame-ui-hitung-manual-simulasi.md`, bagian E).

Akurasi model baru boleh diklaim hanya setelah file ini ada.

## C. Ambil frame untuk dilabel

(Jalur UI: langkah 2 dan 3 halaman Latih. Di bawah ini jalur manual terminal.)

Target awal: **300 sampai 500 frame** dari semua grup (perkiraan; tambah bila motor padat masih lemah). Kasarnya:
latih 70%, val 15%, test 15%.

```powershell
New-Item -ItemType Directory -Force latih\frame | Out-Null
$klip = "magelang_20261201-1715"
ffmpeg -hide_banner -loglevel error -i latih\rekaman\$klip.mp4 -vf "fps=1/2.5,mpdecimate=hi=64*12:lo=64*5:frac=0.33,setpts=N/FRAME_RATE/TB" -fps_mode vfr -q:v 2 latih\frame\${klip}_f%06d.jpg
```

- `fps=1/2.5` = 1 frame tiap 2,5 detik. `mpdecimate` membuang frame yang hampir sama.
- Nama hasil harus `<klip>_f<nomor>.jpg`. Skrip memakai nama ini untuk mengenali klip dan grup.
- Pilih frame yang ada kendaraannya. Frame kosong sedikit saja (sekitar 5%) boleh.
- Privasi: kalau wajah atau plat terbaca, tutup dulu (kotak hitam atau blur) sebelum diunggah ke mana pun. Jangan
  tutup area kendaraan yang akan dilabel.
- Hapus klip mentah bila syarat stream mewajibkan.

## D. Melabel (di UI dashboard)

Alat label: tab **"Label frame"** di editor penanda (`/app/penanda`), khusus super-admin. CVAT **tidak dipakai lagi
(3 Des 2026)**; ekspor/impor CVAT sudah dihapus dari dashboard. Rujukan CVAT di `asset\pedoman_label.md` bagian 4
sudah usang.

Cara kerja di editor:

- Buka dari galeri ("Label frame ini") atau dari langkah Label. Seret di kanvas untuk menggambar kotak; kotak bisa
  dipilih, digeser, dan diubah ukurannya lewat 8 pegangan. Zoom dan geser kanvas tersedia. Garis dan zona penanda
  kamera tampil samar sebagai patokan dan tidak bisa disunting di tab ini (tekan H untuk menyembunyikan).
- Label disimpan otomatis saat pindah frame, 2 detik setelah perubahan, dan lewat Ctrl+S. Hasilnya format YOLO di
  `latih\berlabel\magelang\labels` (gambar di `images`), jadi bagian E tidak berubah.
- Pintasan papan ketik:

  | Tombol                  | Fungsi                                              |
  | ----------------------- | --------------------------------------------------- |
  | 1 sampai 7              | pilih kelas (urutan tabel di bawah)                 |
  | Del                     | hapus kotak terpilih                                |
  | Ctrl+Z, Ctrl+Shift+Z    | undo, redo                                          |
  | Ctrl+S                  | simpan sekarang                                     |
  | panah kiri/kanan, A/D   | frame sebelum / berikut                             |
  | E                       | tandai "tanpa kendaraan"                            |
  | P                       | pra-label                                           |
  | Enter                   | terima usulan pra-label (semua bila tak ada yang dipilih) |
  | H                       | sembunyikan/tampilkan penanda                       |
  | Esc                     | lepas pilihan; kedua kali membuang semua usulan     |
  | + - 0                   | zoom masuk, keluar, setel ulang                     |

- **"Tanpa kendaraan" berbeda dari belum dilabel.** Frame tanpa kendaraan disimpan sebagai berkas label **kosong**
  (tombol E atau "Tandai tanpa kendaraan"), dan dihitung sebagai contoh negatif di dataset. Frame yang belum dilabel
  tidak punya berkas label dan tidak masuk dataset. Jadi jangan membiarkan frame kosong tanpa ditandai. Menghapus
  semua kotak pada frame berlabel meminta pilihan: tandai kosong atau hapus labelnya.
- **Pra-label:** tombol Pra-label atau P menjalankan detektor ONNX yang dipakai live pada frame itu. Hanya memberi
  usulan untuk **motor, mobil, bus, dan truk**. Sepeda, becak, dan bentor selalu manual. Usulan tampil putus-putus
  dengan skor dan **baru menjadi label setelah diterima** (Enter). Periksa juga kendaraan yang tidak diberi kotak:
  motor yang melaju sering terlewat. Pra-label ditolak saat sesi live sedang berjalan. Simpan otomatis berhenti selama
  masih ada usulan yang belum diputuskan. Mutu pra-label pada frame Magelang belum diukur.
- Pemeriksaan di server: kelas harus 0 sampai 6, koordinat 0 sampai 1, kotak tidak boleh keluar gambar, maksimal 500
  kotak per frame.

Kelas, urutan = id (jangan diubah):

| id | kelas    |
| -- | -------- |
| 0  | `motor`  |
| 1  | `mobil`  |
| 2  | `bus`    |
| 3  | `truk`   |
| 4  | `sepeda` |
| 5  | `becak`  |
| 6  | `bentor` |

Pikap dilabel `mobil`.

Aturan label:

1. **Semua** kendaraan yang kelihatan diberi kotak. Termasuk yang tertutup sebagian, kecil, atau jauh. Satu kendaraan =
   satu kotak. Kalau ragu jenisnya, pilih yang paling mungkin (kecil di antrean = `motor`).
2. Kotak mengikuti bagian yang **terlihat**. Jangan menebak bagian yang tertutup. Kendaraan yang sama sekali tidak
   kelihatan tidak dikotaki. Motor yang berdempetan tetap dikotaki satu per satu selama masih kelihatan.
3. Motor = satu kotak berisi motor, pengendara, dan boncengan. Pejalan kaki dan gerobak tidak dilabel.
4. Sisi bawah kotak harus tepat di bagian bawah kendaraan (tempat roda menyentuh jalan). Posisi di zona dan garis
   dihitung dari titik tengah sisi bawah kotak.
5. Peringatan: sepeda, becak, bentor tidak ada di dataset Indonesia Vehicle. Model hanya belajar dari foto Magelang
   kamu. Kalau satu kelas muncul kurang dari sekitar 50 kali di foto berlabel, model akan lemah di kelas itu.
6. Editor menulis format YOLO sendiri ke `latih\berlabel\magelang\images` dan `latih\berlabel\magelang\labels`. Cek
   bila perlu: jumlah berkas label sama dengan jumlah gambar di `images`. (Bila kamu melabel di alat lain dan
   menaruh hasilnya manual, urutan kelas harus persis `motor, mobil, bus, truk, sepeda, becak, bentor`.)

Saran: labeli sekitar 100 foto dulu, latih singkat, lihat hasilnya, baru tambah. (Perkiraan alur, belum diuji.)

## E. Dataset gabungan (7 kelas)

(Jalur UI: langkah 5 halaman Latih, yang memanggil skrip yang sama. Di bawah ini jalur manual terminal, tetap
berlaku.)

Dipakai setelah ada foto Magelang berlabel. Hasilnya:

```
latih\dataset\
  data.yaml        (nc: 7)
  images\{train,val,test}\   labels\{train,val,test}\
  ATRIBUSI.txt  ringkasan.json
```

Yang dilakukan skrip:

- Foto Magelang adalah data utama. Dibagi per **grup tanggal dan jam**. Grup val dan test berbeda dari grup latih.
  Minimal 3 grup.
- `--klip-gt` mengeluarkan klip hitungan manual dari semua pembagian.
- Indonesia Vehicle v1 jadi tambahan kecil, **hanya masuk train**. Kelasnya dipetakan ke 4 kelas pertama (Pickup ke
  `mobil`). Bentuk poligon diubah jadi kotak. Duplikat hasil augmentasi dibuang. Jumlahnya dibatasi `--maks-rasio`
  (bawaan 0,3 = paling banyak 30% dari foto latih; mulai kecil).
- Sumber Indonesia terbelah di dua folder. Berikan keduanya. Skrip hanya menyalin.

Contoh (ganti klip dan grup sesuai rekamanmu):

```powershell
.\.venv\Scripts\python.exe latih\siapkan_dataset.py `
  --magelang latih\berlabel\magelang `
  --indonesia datasets\indonesia-vehicle-v1 dashboard\dataset_baru `
  --keluar latih\dataset `
  --klip-gt magelang_20261201-1715 `
  --grup-val 20261202-12 --grup-test 20261203-07 `
  --maks-rasio 0.3
```

Tanpa `--grup-val` dan `--grup-test`, grup dipilih otomatis. Lihat angka yang dicetak. Kelas `bus`, `truk`, dan kelas
baru (sepeda, becak, bentor) mungkin sangat sedikit. Jangan klaim akurasi per kelas bila contoh di test kurang dari 50.

Zip untuk Colab:

```powershell
Compress-Archive -Path latih\dataset\* -DestinationPath latih\dataset.zip -Force
```

Atribusi (wajib bila dataset atau model dibagikan): "Indonesia Vehicle v1", proyek `arkhsat-project/indonesia-vehicle-ww6hv`
di Roboflow Universe, versi 1, lisensi CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Teksnya sudah
ditulis di `ATRIBUSI.txt`.

## F. Colab (dataset gabungan)

1. Unggah `latih\dataset.zip` ke `Drive\latih\dataset.zip` dan notebook ke Drive.
2. Runtime > Change runtime type > T4 GPU.
3. Di sel Pengaturan, ubah `PILIHAN_DATASET = "gabungan"`. Jumlah kelas dibaca otomatis dari `data.yaml`.
4. Pengaturan lain: `IMGSZ` (960 dulu; foto asli sekitar 640x360, jadi 1280 hanya memperbesar), `EPOCHS`, `BATCH`
   (turunkan bila muncul CUDA OOM, artinya memori GPU habis).
5. Hasil di `Drive\latih\hasil_gabungan\`.

Risiko:

- **Privasi**: foto CCTV keluar dari komputermu ke Google Drive dan Colab. Tutup wajah dan plat. Hapus dari Drive
  setelah selesai bila perlu.
- **Lisensi**: Ultralytics AGPL-3.0, jadi model hasil latih (`best.pt`) juga AGPL-3.0. Dataset Indonesia Vehicle:
  CC BY 4.0 (wajib atribusi). Lisensi foto CCTV mengikuti syarat pemda (belum dicek).
- Colab gratis bisa terputus. Hasil antara hanya tersimpan di Colab sampai sel penyimpanan dijalankan.
- Belum ada angka. Jangan percaya hasil sebelum dievaluasi (bagian G).

## G. Hasil dan evaluasi

1. Unduh dari Drive ke `latih\hasil\<eks0 atau gabungan>\`: `best.pt`, `metrik.json`, `ekspor-*.json`, `*.onnx`.
2. Bandingkan dengan model bawaan pada frame test yang sama:

   ```powershell
   .\.venv\Scripts\python.exe -c "from ultralytics import YOLO; m=YOLO(r'latih\hasil\gabungan\best.pt').val(data=r'latih\dataset\data.yaml',split='test',imgsz=960,device='cpu',conf=0.001); print(m.box.map50, m.box.map)"
   ```

   Model bawaan memakai id COCO. Untuk adil, hitung per kelas dengan pemetaan di `asset\kelas.yaml`
   (`pemetaan_coco`). `asset\banding_detektor.py` dibuat untuk itu, tetapi belum dicoba di sini.
3. Ukuran yang lebih berarti daripada mAP: hitungan masuk, keluar, dan antrean model dibanding `ground_truth.csv`
   pada klip hitungan manual (selisih per menit dan per jenis; bandingkan juga dengan galat penghitung dari bagian B).
   Klip itu tidak dipakai melatih, jadi ini uji yang jujur. Laporkan apa adanya, termasuk bila model baru tidak lebih baik.
4. ONNX untuk dashboard sudah diekspor notebook. Bisa juga dari komputer sendiri:

   ```powershell
   .\.venv\Scripts\python.exe dashboard\tools\python\ekspor_onnx.py --model latih\hasil\gabungan\best.pt --kepala nms --keluar latih\hasil\onnx
   ```

   Perbedaan penting dari model bawaan: bentuk keluaran bukan `[1, 84, N]`. Dengan 4 kelas jadi `[1, 8, N]`, dengan
   7 kelas `[1, 11, N]`. Urutan kelas bukan id COCO. Ukuran masukan harus sama dengan pengaturan dashboard.
   Unggah lewat langkah 6 halaman Latih (lihat "Jalur UI"); jangan menimpa berkas ONNX di `dashboard\storage\model\`
   secara manual, dashboard menyimpannya berversi.

---

## Hal yang perlu kamu putuskan

Jawaban sudah diisi per 30 Nov 2026.

1. Pikap masuk mana? **Jawaban: mobil** (di dataset kamu dan di Indonesia Vehicle).
2. Gaya kotak? **Jawaban: bagian yang terlihat.** Motor berdempetan tetap dikotaki satu per satu selama masih
   kelihatan. Yang sama sekali tidak kelihatan tidak dikotaki.
3. Sepeda, becak, bentor? **Jawaban: kelas sendiri (A).** Urutan id tetap: motor 0, mobil 1, bus 2, truk 3,
   sepeda 4, becak 5, bentor 6 (7 kelas). Catatan: dataset Indonesia Vehicle tidak punya tiga kelas ini.
4. Alat label? **Jawaban awal: CVAT lokal (B). Diganti 2 Des 2026: label di UI dashboard; CVAT tidak dipakai lagi
   (3 Des 2026).**
5. Rekam, ambil frame, dan buat dataset lewat UI dashboard? **Jawaban: setuju (C), sudah dibuat** (plan
   `plan\2026-11-30-alat-latih-ui.md`). Melatih tetap di Colab karena komputer ini hanya CPU.
   Syarat pemda soal merekam tetap perlu kamu cek.
6. Letak garis kaki simpang dan arah masuk/keluar? **Jawaban: pakai garis penanda dashboard, yaitu garis masuk dan
   garis berhenti (D).** Arah garis berhenti Magelang dibetulkan dulu (editor dikerjakan worker lain).
7. Grup untuk val, test, dan hitungan manual? **Jawaban: pembagian 3 hari disetujui (E)**, dijalankan paralel sambil
   jalan: hari 1 dan 2 latih; hari 3 pagi ramai = test dan hitungan manual, sore = val, malam = test. Sekarang
   dikerjakan dulu **Eksperimen 0** (bagian paling atas).
