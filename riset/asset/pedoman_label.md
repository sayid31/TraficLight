# Pedoman pelabelan frame (MVP deteksi YOLO)

Dipakai untuk melabeli frame `videoCoba.mp4` di app.cvat.ai (plan `../../plan/2026-11-12-mvp-deteksi-yolo.md`, Tugas A).
Ada dua paket:
- **latih/validasi** (±100 frame, dengan pra-label dari yolo26s yang harus dikoreksi) untuk fine-tune detektor;
- **uji** (±40 frame, tanpa pra-label) hanya untuk uji akhir. Jangan dipakai untuk melatih atau menyetel apa pun.

Nama file frame memuat indeks frame dan detik video, mis. `f021150_t0705.00.jpg` (frame 21150, detik 705,00). Jangan
ganti nama file, karena pembagian latih/validasi/uji dibaca dari nama ini.

## 1. Kelas

Urutan dan nama kelas harus **persis** seperti tabel ini (sumber: `kelas.yaml`). Urutan menentukan id kelas di
file label YOLO.

| id | kelas | yang termasuk | contoh kasus batas |
|---|---|---|---|
| 0 | `motor` | sepeda motor (termasuk skuter, motor bebek, motor besar) | motor dengan pengendara dan boncengan = 1 kotak `motor` |
| 1 | `mobil` | sedan, MPV, SUV, pikap, mikrolet/angkot, minibus | pikap (bak terbuka atau tertutup) = `mobil`; minibus (mis. Elf, Hiace) = `mobil`; ambulans jenis van = `mobil` |
| 2 | `bus` | bus sedang dan besar | minibus tetap `mobil`, bukan `bus` |
| 3 | `truk` | truk barang selain pikap (engkel, box, tangki, dump, trailer) | mobil damkar = `truk` |
| 4 | `lainnya` | sepeda, becak, bentor, gerobak | bentor (becak motor) = `lainnya`; sepeda dengan pengendara = 1 kotak `lainnya` |

Aturan tambahan:
- Ambulans dan damkar **bukan** kelas tersendiri di sini. Labeli menurut bentuk kendaraannya (van = `mobil`,
  truk = `truk`). Kendaraan darurat dideteksi oleh classifier terpisah (Tugas E).
- Pengendara dan penumpang **tidak** dilabeli terpisah dari kendaraannya. Kotak motor mencakup motor dan orangnya.
- Pejalan kaki, kios, gerobak yang jelas diparkir sebagai lapak, dan benda diam lain bukan kendaraan: tidak dilabeli.
- Kendaraan yang tidak tercantum di tabel (mis. bajaj, motor roda tiga barang): pilih kelas yang paling mirip, lalu
  catat nama file dan alasannya di catatan proyek agar bisa diputuskan bersama.
- Ragu kelasnya karena kecil atau buram: tetap beri kotak dengan kelas yang paling mungkin. Di antrean padat yang
  kecil biasanya `motor`.

## 2. Cara menggambar kotak

- Kotak serapat mungkin pada bagian kendaraan yang **terlihat** (termasuk pengendara untuk motor/sepeda).
- **Kendaraan tertutup sebagian tetap dilabeli**, dengan kotak hanya pada bagian yang terlihat. Jangan menebak bagian
  yang tertutup kendaraan lain, tiang, pipa, atau pohon.
- Labeli semua kendaraan yang bisa dikenali sebagai kendaraan, sekecil apa pun, termasuk motor rapat di antrean.
  Satu kendaraan = satu kotak; jangan beri dua kotak untuk kendaraan yang sama.
- Pra-label (paket latih/validasi) hanya bantuan: hapus kotak yang salah, perbaiki kelas dan ukurannya, dan tambahkan
  kendaraan yang terlewat. Pra-label dari yolo26s (conf 0,25) melewatkan banyak motor di antrean padat dan sering
  salah kelas (mis. kios atau minibus menjadi `truk`), jadi banyak yang perlu dikoreksi. Kotak pra-label yang
  menjorok ke area abu-abu tidak dipotong otomatis; perkecil sampai batas abu-abu.

## 3. Zona dan area abu-abu

- Area di luar zona "antrean timur" dan "area lain" (diperlebar 40 px) sudah diabu-abukan. **Area abu-abu tidak
  dilabeli.** Kendaraan yang terpotong batas abu-abu dilabeli pada bagian yang tidak abu-abu saja.
- Semua kendaraan yang terlihat di bagian yang tidak abu-abu dilabeli, termasuk yang di pita margin di tepi zona.
- Saat menghitung dan mengevaluasi, kendaraan dianggap **di dalam zona menurut titik tengah bawah kotaknya** (titik
  tengah sisi bawah, kira-kira tempat roda menyentuh jalan). Karena itu sisi bawah kotak harus tepat di bagian bawah
  kendaraan yang terlihat.
- Lingkaran overlay wajah di kanan atas sudah diburamkan sebelum diunggah. Teks tanggal/jam dan nama lokasi bukan
  objek.

## 4. Langkah di app.cvat.ai (format YOLO 1.1)

Nama menu di CVAT bisa sedikit berbeda antarversi.

### Sekali di awal: proyek
1. Masuk ke app.cvat.ai. Buat proyek di workspace pribadi (proyek hanya terlihat oleh pemilik dan anggota yang
   diundang). Jangan bagikan tautan proyek/tugas ke publik.
2. **Projects → + → Create a new project**, nama mis. `TraficLight-MVP`.
3. Tambahkan label **berurutan**: `motor`, `mobil`, `bus`, `truk`, `lainnya`, tipe *Rectangle*. Cek di tab *Raw*
   bahwa urutannya sama. Jangan menambah, menghapus, atau mengurutkan ulang label setelah pelabelan dimulai.

Paket dibuat oleh `riset/asset/ekspor_frame.py` (perintah di `README.md`, bagian "Ekspor frame untuk pelabelan"):

| Paket | Gambar untuk diunggah | Zip YOLO 1.1 | Daftar frame |
|---|---|---|---|
| latih/validasi (100 frame, dengan pra-label) | `riset/asset/dataset/cvat_latih/obj_train_data/*.jpg` | `riset/asset/dataset/cvat_latih.zip` (gambar + pra-label) | `riset/asset/dataset/frame_latih.csv` |
| uji (40 frame, tanpa pra-label) | `riset/asset/dataset/cvat_uji/obj_train_data/*.jpg` | `riset/asset/dataset/cvat_uji.zip` (gambar saja) | `riset/asset/dataset/frame_uji.csv` |

Kedua zip berisi `obj.names` (5 label sesuai urutan `kelas.yaml`), `obj.data`, `train.txt`, dan `obj_train_data/`.
Langkah di CVAT ini **belum diuji** dengan app.cvat.ai sungguhan; bila nama menu atau perilaku impor berbeda, catat
dan laporkan.

### Paket latih/validasi (dengan pra-label)
1. **Create a new task** di dalam proyek, nama mis. `latih_validasi`. Unggah semua gambar `*.jpg` dari
   `riset/asset/dataset/cvat_latih/obj_train_data/`. Di *Advanced configuration*: *Image quality* 100 (agar motor kecil tetap
   jelas), urutan *natural*.
2. Setelah tugas dibuat: **Actions → Upload annotations → YOLO 1.1**, pilih `riset/asset/dataset/cvat_latih.zip`.
   Cek beberapa frame: kotak muncul di kendaraan yang benar (bukan bergeser).
3. Buka job, koreksi tiap frame sesuai pedoman ini, simpan (Ctrl+S) secara berkala.
4. Selesai: **Actions → Export task dataset → YOLO 1.1**. *Save images* tidak wajib (gambar asli ada di paket).
   Simpan zip ke `riset/asset/dataset/ekspor_cvat/latih_validasi.zip`.
5. Bagi ke latih/validasi:
   ```powershell
   .\.venv\Scripts\python.exe riset\asset\bagi_dataset.py --masukan riset\asset\dataset\ekspor_cvat\latih_validasi.zip --gambar riset\asset\dataset\cvat_latih
   ```
   Program berhenti bila ada frame bagian uji, frame yang terlalu dekat (< 6 detik) dengan batas bagian, urutan kelas
   yang berbeda, atau label rusak. Hasil: `riset/asset/dataset/yolo/` dan `riset/asset/dataset/yolo.zip` (untuk Colab).

### Paket uji (tanpa pra-label)
1. Tugas terpisah di proyek yang sama, nama mis. `uji`, gambar `*.jpg` dari `riset/asset/dataset/cvat_uji/obj_train_data/`.
   Jangan unggah anotasi apa pun; labeli dari nol.
2. Ekspor **YOLO 1.1** ke `riset/asset/dataset/ekspor_cvat/uji.zip`. File ini hanya untuk evaluasi akhir (Tugas B dan C);
   jangan diberikan ke `bagi_dataset.py` (akan ditolak) dan jangan dipakai untuk menyetel.
3. Jangan membuka `frame_uji.csv` (berisi strata dan antrean % program) sebelum penilaian antrean buta di Tugas D.

## 5. Cek sebelum ekspor
- Semua kendaraan di area yang tidak abu-abu sudah berkotak; tidak ada kotak di area abu-abu.
- Kelas sesuai tabel (pikap = mobil, minibus = mobil, bentor = lainnya).
- Tidak ada kotak ganda untuk satu kendaraan dan tidak ada kotak terpisah untuk pengendara.
- Nama file tidak berubah.
