# MVP deteksi YOLO: jumlah per kelas, panjang antrean, kendaraan darurat

Status: ditunda (14 Nov 2026; MVP baru: plan/2026-11-14-riset-sumo-lampu.md, K1)
Tanggal plan: 2026-11-12
Terakhir diperbarui: 2026-11-12 (keputusan pertanyaan terbuka; Tugas A tahap 1 dan 2) (14 Nov 2026: ditunda)

| Tugas | Isi | Status |
|---|---|---|
| A | Data dan pelabelan (kelas, pembagian waktu, latar baru, ekspor frame, CVAT) | dikerjakan |
| B | Fine-tune detektor di Colab, ukur presisi/recall/mAP50 di frame uji | rencana |
| C | Jumlah per kelas di pipeline + akurasi jumlah (bawaan vs fine-tune) | rencana |
| D | Validasi panjang antrean dengan penilaian manual buta | rencana |
| E | Classifier kendaraan darurat (ambulans/damkar) + aturan N frame | rencana |
| F | Ukur recall dan alarm palsu kendaraan darurat | rencana |
| G | Satukan keluaran, video demo, README | rencana |

## Tujuan

MVP hanya deteksi berbasis YOLO dari kamera `videoCoba.mp4`:
1. Jumlah kendaraan per kelas (motor, mobil, bus, truk, lainnya): (a) per frame di zona, (b) rata-rata per interval
   (default 10 detik) per kelas, (c) kumulatif yang melewati garis (tetap ada, bukan syarat selesai).
2. Panjang antrean (metode jalan kosong yang sudah ada), divalidasi dengan penilaian manual.
3. Deteksi ambulans dan damkar.

Di luar ruang lingkup: modul algoritma lampu (Max Pressure, fuzzy) dan fitur apa pun di luar daftar ini. Keduanya
dilarang dibuat atau diubah.

### Keluaran
- `per_interval.csv`, per zona dan per kelas: `<zona>_motor_rata2`, `_mobil_rata2`, `_bus_rata2`, `_truk_rata2`,
  `_lainnya_rata2`, `_total_rata2`, `_pcu_rata2`, `_antrean_persen_rata2`, `_antrean_persen_maks`, ditambah kolom
  peringatan darurat (`darurat_ambulans`, `darurat_damkar` = jumlah event baru di interval; `darurat_peringatan` = 0/1).
  `_total_rata2` menggantikan `_jumlah_rata2`. Kolom lama lain (okupansi, menunggu, okupansi latar, garis) tetap ada
  di belakang kolom wajib.
- `summary.json`: jumlah per kelas untuk seluruh video (per zona: rata-rata dan maksimum per frame per kelas; per garis:
  kumulatif masuk/keluar per kelas; jumlah event darurat per kelas), ditambah meta yang sudah ada. Jumlah ID unik
  tracker tidak dipakai sebagai jumlah kendaraan (ID bisa berganti untuk kendaraan yang sama).
- `events.csv`: satu file untuk event garis dan event darurat, dibedakan kolom `jenis` (lihat Tugas E).
- `annotated.mp4`: video demo beranotasi (jumlah per kelas per zona, antrean, peringatan darurat).

### Kriteria selesai
- [ ] Jumlah per kelas ada di `per_interval.csv`, `summary.json`, dan video demo.
- [ ] Ada tabel galat jumlah per kelas (bawaan vs fine-tune) dari hitungan manual.
- [ ] Ada angka kesesuaian antrean dengan penilaian manual.
- [ ] Ada angka recall dan alarm palsu kendaraan darurat.
- [ ] `asset/README.md` diperbarui.

## Keputusan hasil diskusi (12 Nov 2026)

### Aturan kerja
- Tidak ada klaim berhasil sebelum dijalankan dan dibandingkan dengan data berlabel. Yang belum ditulis "belum diuji".
- Hasil dilaporkan apa adanya, termasuk motor padat yang terlewat.
- PCU tetap placeholder.
- Lisensi setiap dataset dicek dan dicatat. Lisensi AGPL-3.0 Ultralytics (termasuk bobot hasil fine-tune) dicatat untuk
  pemakaian di produk perusahaan.
- Asumsi yang memengaruhi hasil ditulis di README dan ditanyakan ke pengguna.
- Video tidak dibuka atau dimasukkan ke percakapan. CSV/log panjang tidak dicetak (cukup header atau ringkasan). Uji
  berulang memakai klip pendek dan `--no-video`. Untuk melihat tampilan, maksimal 3 frame yang sudah dikecilkan.
- Tugas dikerjakan berurutan A→G. Di akhir tiap tugas worker berhenti dan memberi ringkasan ke pengguna.

### Data dan pembagian
`asset/videoCoba.mp4`: 1280×574, 30 fps, 37747 frame (±1258,2 detik). Batas disimpan di satu file
`asset/pembagian.yaml`; semua skrip membacanya dari sana.

| Bagian | Waktu (detik) | Frame (30 fps) | Dipakai untuk |
|---|---|---|---|
| latih | 0–704,6 | 0–21137 | melatih detektor |
| validasi | 704,6–880,8 | 21138–26423 | memilih model/epoch/conf detektor |
| uji | 880,8–1258,2 | 26424–37746 | hanya uji akhir; tidak boleh disentuh saat menyetel |

- "Bagian latih/setel" = latih + validasi dengan penyangga (0–874,8 detik). Ambang antrean, latar, dan ambang darurat
  disetel di sini (disetujui pengguna 12 Nov 2026; yang dilarang hanya bagian uji).
- Penyangga 6 detik di tiap batas: frame yang diekspor tidak boleh berjarak < 6 detik dari batas bagian lain
  (latih ≤ 698,6; validasi 710,6–874,8; uji ≥ 886,8), karena frame yang berdekatan hampir identik.
- Skrip penyetelan memanggil fungsi penjaga yang menolak frame di bagian uji. Skrip evaluasi akhir hanya membaca bagian
  uji bila diberi `--bagian uji` secara eksplisit.
- `clip_60s.mp4` seluruhnya di bagian latih; dipakai untuk uji berulang.
- **Kebocoran yang sudah terjadi (wajib diperbaiki di Tugas A dan D, dicatat di README):** `asset/latar.png` dibuat dari
  seluruh video, dan `--gap-strips 2` disetel dengan melihat frame dari seluruh video, termasuk 8 frame bagian uji.
  `latar.png` dibuat ulang dari 0–874,8 detik; ambang antrean disetel ulang di Tugas D hanya dari bagian latih/setel.
  Hasil lama di `asset/hasil_antrean/` ditandai "dibuat dengan latar lama (bocor)".

### Masuk/keluar: tafsiran (a), semua kelas
- Satu garis di garis henti. **keluar** = melintas dari sisi antrean ke persimpangan. **masuk** = melintas dari arah
  sebaliknya (bukan dari antrean).
- Ini kebalikan dari setelan sekarang (melintas dari titik `from`, yaitu sisi antrean, dihitung "masuk"). Titik `from`
  di config tetap berarti "sisi antrean"; yang dibalik adalah label arahnya. Tes lama yang memakai arti lama diubah.
- Alternatif (b) "masuk = bergabung ke antrean dari tepi atas zona" ditolak pengguna.

### Kelas (selaras golongan PKJI)
Sumber tunggal: `asset/kelas.yaml`. Semua skrip (pipeline, ekspor, pembagi dataset, evaluasi, Colab) membaca dari sini.

| id | kelas | isi | pemetaan COCO (model bawaan) |
|---|---|---|---|
| 0 | motor | sepeda motor | 3 motorcycle |
| 1 | mobil | sedan, MPV, pikap, mikrolet/angkot, minibus | 2 car |
| 2 | bus | bus | 5 bus |
| 3 | truk | truk barang selain pikap | 7 truck |
| 4 | lainnya | sepeda, becak, bentor, gerobak | 1 bicycle |

- `kelas.yaml` juga memuat warna gambar, bobot PCU placeholder (mobil 1, motor 0,25, bus 1,2, truk 1,3, lainnya 0,5;
  semuanya placeholder), dan `min_contoh: 50`.
- Kelas apa pun (bukan hanya "lainnya") dengan contoh berlabel di frame uji < `min_contoh` dilaporkan "data kurang"
  (angka tetap ditampilkan dengan tanda itu).
- Ambulans/damkar bukan kelas detektor; ditangani classifier terpisah (Tugas E).

### Jumlah per frame dari deteksi
Jumlah per frame per zona diambil dari DETEKSI, bukan track (tracker membuang sebagian: 7,32 vs 7,67). Tracking hanya
untuk garis, menunggu, dan aturan N frame darurat. Satu inferensi per frame: `predict`, lalu tracker dipanggil terpisah
pada deteksi yang sama.

### Batasan yang disepakati untuk dicatat
Satu kamera, satu hari, bagian uji hanya ±6 menit. Hasil belum membuktikan kinerja di jam lain, saat hujan, atau di
kamera lain.

## Langkah implementasi

### Tugas A: data dan pelabelan
Status: dikerjakan. Tahap 1 (langkah 1, 2, 3 sebagai draf, 6, 7) dan tahap 2 (konfirmasi pengguna diterapkan, langkah
4–5: pra-label dan paket CVAT) dikerjakan 12 Nov 2026. Menunggu label dari pengguna (lihat "Hasil").

Langkah:
1. Buat `asset/kelas.yaml` dan `asset/pembagian.yaml` (isi sesuai tabel di atas) serta `asset/alat_data.py`: baca
   kelas, baca pembagian, `bagian_dari_waktu(t)`, penjaga `tolak_uji(t)`, baca frame per indeks, buramkan overlay wajah,
   abu-abukan area di luar zona. Pengabu-abuan hanya untuk data latih/label; `run` memproses frame utuh (lihat
   keputusan pertanyaan terbuka no. 2).
2. Buat ulang latar dari bagian latih/setel saja:
   `.\.venv\Scripts\python.exe asset\yolo_traffic.py background --video asset\videoCoba.mp4 --start 0 --end 874.8 --out asset\latar.png`.
   Latar lama diganti nama menjadi `asset/latar_lama_bocor.png` (tidak dipakai). Cek: 1 gambar dikecilkan, zona kosong.
3. Zona "area lain" (jalan di depan kamera): worker memperkirakan poligon dari `latar.png`, menambahkannya ke
   `asset/config.json` (tanpa `garis_henti`). Di config yang sama ditambahkan `"privasi"`: lingkaran overlay wajah
   (pusat, jari-jari) di kanan atas, dan `"margin_abu_px"` (usulan 40 px). Worker membuat 1 gambar dikecilkan
   (maks. lebar 640 px) berisi poligon kedua zona, area abu-abu, dan lingkaran buram; pengguna mengonfirmasi.
4. `asset/ekspor_frame.py --mode latih`: ±100 frame dari latih/validasi (±80 latih, ±20 validasi menurut waktu),
   jarak antar-frame ≥ 6 detik, komposisi ±70% padat motor / ±30% sepi-sedang. Kandidat diambil tiap 2 detik; strata
   ditentukan dari `QueueMeter` (latar baru) dan jumlah motor pra-label di zona antrean (padat = antrean ≥ 50% atau
   motor ≥ 10); pemilihan acak dengan seed tetap. Pra-label dari yolo26s, conf 0,25, dipetakan lewat `kelas.yaml`, hanya
   kotak yang titik tengah bawahnya di dalam zona. Semua frame: area di luar zona (dengan margin) diabu-abukan, overlay
   wajah diburamkan. Nama file memuat indeks frame dan detik (mis. `f021150_t0705.00.jpg`). Keluaran: folder + zip
   format YOLO 1.1 untuk impor ke app.cvat.ai (`asset/dataset/cvat_latih/`).
5. `asset/ekspor_frame.py --mode uji --bagian uji`: ±40 frame uji (886,8–1258,2 detik), TANPA pra-label, jarak ≥ 6 detik,
   berstrata sepi/sedang/padat dari keluaran `QueueMeter` (sepi = 0%, sedang = > 0 dan < 50%, padat = ≥ 50%; target
   ±14/13/13, jumlah nyata dicatat). Ini hanya menjalankan program, bukan menyetel. Pemrosesan privasi sama. Keluaran:
   `asset/dataset/cvat_uji/` + daftar waktu `asset/dataset/frame_uji.csv`.
6. Tulis `asset/pedoman_label.md`: definisi 5 kelas (tabel di atas, dengan contoh kasus batas: pikap = mobil, minibus =
   mobil, bentor = lainnya); kendaraan tertutup sebagian tetap dilabeli dengan kotak pada bagian yang terlihat; kendaraan
   dianggap di dalam zona menurut titik tengah bawah kotak; yang di area abu-abu tidak dilabeli; pengendara tidak
   dilabeli terpisah dari motornya; cara impor/ekspor app.cvat.ai (format YOLO 1.1, proyek privat).
7. `asset/bagi_dataset.py`: baca ekspor CVAT (YOLO), tentukan latih/validasi dari detik di nama file lewat
   `pembagian.yaml`, tolak file dari bagian uji dan file yang melanggar penyangga, tulis `asset/dataset/yolo/`
   (`images/{train,val}`, `labels/{train,val}`, `data.yaml` dari `kelas.yaml`) dan zip untuk Colab. Cetak jumlah kotak
   per kelas per bagian (ringkas).
8. Tambahan frame (disetujui pengguna; dikerjakan setelah Tugas B, hanya bila validasi masih membaik): ukur dulu dengan melatih pada 50% vs
   100% frame latih; bila mAP50 validasi naik ≥ 0,02, ekspor 50–100 frame lagi dengan `--mode tambahan --model <bobot>`.
   Karena frame belum berlabel, "paling banyak salah" didekati dengan skor ketidakpastian: jumlah deteksi di zona dengan
   conf 0,1–0,5, ditambah selisih antara antrean% dan jumlah deteksi. Hanya dari latih/validasi, jarak ≥ 6 detik dari
   frame yang sudah ada.

File: `asset/kelas.yaml`, `asset/pembagian.yaml`, `asset/alat_data.py`, `asset/ekspor_frame.py`,
`asset/bagi_dataset.py`, `asset/pedoman_label.md`, `asset/config.json` (zona "area lain", `privasi`, garis "timur"
diperpanjang), `asset/latar.png` (dibuat ulang), `asset/latar_lama_bocor.png`, `asset/dataset/` (cvat_latih(.zip),
cvat_uji(.zip), frame_latih.csv, frame_uji.csv, ekspor_cvat, yolo), `asset/tests/test_alat_data.py`,
`asset/tests/test_ekspor_frame.py`.

Input pengguna: konfirmasi poligon "area lain" dan lingkaran wajah (1 gambar); label ±100 frame latih/validasi di CVAT;
label kotak ±40 frame uji di CVAT (tanpa pra-label).

Verifikasi:
- pytest: `bagian_dari_waktu` di tepi batas, penjaga menolak uji, penyangga 6 detik, pemilihan frame berjarak ≥ 6 detik
  dan seed tetap, pemetaan COCO → kelas, konversi kotak ke format YOLO, masker abu-abu dan buram pada gambar sintetis,
  `bagi_dataset` menolak file uji.
- Uji nyata: `ekspor_frame.py --mode latih` dengan `--video asset\clip_60s.mp4 --jumlah 5` ke folder sementara; cek
  jumlah file dan isi 1 label; lihat maks. 1 frame dikecilkan untuk cek abu-abu dan buram.

Berhenti: (1) setelah gambar konfirmasi zona/lingkaran dibuat, tunggu konfirmasi; (2) setelah paket CVAT latih dan uji
siap, ringkas jumlah frame per bagian/strata, lalu tunggu label dari pengguna.

### Tugas B: fine-tune detektor di Google Colab
Status: rencana

Langkah:
1. `asset/colab/latih_deteksi.ipynb`: pasang `ultralytics==8.4.210` (sama dengan lokal), unggah zip dari
   `bagi_dataset.py`, jalankan 4 run: yolo26s dan yolo26n × imgsz 960 dan 1280. Parameter tetap: bobot awal COCO,
   `epochs=100`, `patience=20`, `seed=0`, augmentasi default ultralytics; semua argumen disimpan (`args.yaml`). Ukur FPS
   GPU tiap model pada set validasi. Hasil per run dizip: `best.pt`, `results.csv`, `args.yaml`, log.
2. Pengguna menjalankan notebook di Colab dan mengembalikan zip. Bobot disimpan di `asset/model/` dengan nama
   `deteksi_s960.pt`, `deteksi_s1280.pt`, `deteksi_n960.pt`, `deteksi_n1280.pt`.
3. Pilih model akhir dari set validasi: mAP50 validasi tertinggi; bila selisih < 0,01, pilih yang lebih cepat di CPU.
   Ambang conf operasional fine-tune dipilih di validasi (WAPE jumlah terkecil). Bawaan tetap conf 0,1.
4. `asset/evaluasi_deteksi.py --bagian uji`: presisi, recall per kelas (pada conf operasional) dan mAP50 per kelas di
   ±40 frame uji berlabel, model bawaan (pemetaan COCO) vs fine-tune terpilih. Pencocokan IoU ≥ 0,5; hanya kotak dengan
   titik tengah bawah di zona antrean atau "area lain". Frame dibaca dari video asli pada indeks yang sama, dengan
   pra-proses inferensi yang sama dengan pipeline. Keluaran `asset/hasil_evaluasi/deteksi_per_kelas.csv`.
5. FPS CPU lokal: `run` pada `clip_60s.mp4`, `--vid-stride 3`, `--no-video`, untuk tiap bobot; ambil
   `fps_pemrosesan` dari `summary.json`. Acuan lama: yolo26s ±4 FPS, n ±10 FPS di CPU; real-time butuh 10 FPS pada
   stride 3.
6. Catat di README: versi, parameter, hasil validasi 4 run, tabel uji, FPS GPU Colab dan CPU, lisensi AGPL bobot.

File: `asset/colab/latih_deteksi.ipynb`, `asset/model/`, `asset/metrik.py` (pencocokan IoU, P/R, AP50),
`asset/evaluasi_deteksi.py`, `asset/hasil_evaluasi/`, `asset/tests/test_metrik.py`.

Input pengguna: menjalankan Colab (4 run) dan mengembalikan bobot + log; label ±40 frame uji (dari Tugas A).

Verifikasi:
- pytest: P/R/AP50 pada kotak sintetis (sempurna, meleset, duplikat, kelas salah), penyaringan kotak per zona.
- Notebook diuji sintaksnya secara lokal dengan 1 epoch, imgsz 320, CPU, pada 5 frame latih (bukan uji); hasil tidak
  dilaporkan sebagai akurasi.
- `evaluasi_deteksi.py` diuji dulu pada frame validasi (`--bagian validasi`), baru sekali pada uji.

Berhenti: (1) setelah notebook dan zip data siap, tunggu hasil Colab; (2) setelah tabel uji dan FPS, ringkas dan berhenti.

### Tugas C: jumlah per kelas di pipeline dan akurasinya
Status: rencana

Langkah:
1. Ubah `asset/yolo_traffic.py`:
   - baca `kelas.yaml` (`--kelas`, default `asset\kelas.yaml`); bila nama kelas model sama dengan `kelas.yaml` pakai
     langsung, selain itu pakai pemetaan COCO;
   - `yolo_frames`: `predict` per frame, lalu tracker dipanggil terpisah; menghasilkan deteksi mentah dan track;
   - jumlah per kelas per zona per frame dari deteksi mentah (fungsi murni `hitung_per_zona`, dipakai juga oleh
     evaluasi); okupansi juga dari deteksi; garis dan menunggu dari track;
   - kolom `per_interval.csv` sesuai bagian "Keluaran"; `summary.json` per kelas per zona;
   - arah garis tafsiran (a): melintas dari sisi `from` (antrean) = keluar;
   - `--start`/`--end` (detik) agar bisa memproses bagian uji saja; `waktu_detik` tetap waktu absolut video.
2. Template `asset/ground_truth_jumlah_template.csv` (kolom `frame,zona,motor,mobil,bus,truk,lainnya`).
   `asset/evaluasi_jumlah.py --buat-ground-truth` menurunkan `asset/ground_truth_jumlah.csv` dari kotak berlabel ±40
   frame uji (titik tengah bawah di zona). Hitungan manual langsung tetap boleh mengisi file yang sama.
3. `asset/evaluasi_jumlah.py --bagian uji`: jalankan model bawaan dan fine-tune pada frame yang sama, hitung per kelas
   per zona: MAE, WAPE (Σ|selisih| ÷ Σ sebenarnya), rata-rata selisih bertanda (negatif = kurang hitung), jumlah contoh
   (frame-zona dan kendaraan sebenarnya). Tabel dipisah: zona antrean dan "area lain". Kelas < 50 contoh = "data kurang".
   Keluaran `asset/hasil_evaluasi/jumlah_per_kelas.csv`.
4. Tidak ada angka akurasi sebelum `ground_truth_jumlah.csv` ada.
5. README: tabel galat, arti tanda selisih, motor padat yang terlewat (apa adanya), perubahan arah masuk/keluar.

File: `asset/yolo_traffic.py`, `asset/evaluasi_jumlah.py`, `asset/metrik.py` (MAE, WAPE, bias),
`asset/ground_truth_jumlah_template.csv`, `asset/ground_truth_jumlah.csv`, `asset/tests/test_counter.py` (arah baru,
kolom per kelas, jumlah dari deteksi bukan track), `asset/tests/test_metrik.py`.

Input pengguna: label ±40 frame uji (sudah dari Tugas A); opsional hitungan manual langsung.

Verifikasi:
- pytest: arah (a) pada garis sintetis, deteksi tanpa track tetap terhitung di zona, kolom CSV per kelas, kelas
  `lainnya`, WAPE dengan jumlah 0, bias bertanda.
- Uji nyata:
  `.\.venv\Scripts\python.exe asset\yolo_traffic.py run --video asset\clip_60s.mp4 --config asset\config.json --background asset\latar.png --out asset\hasil_mvp_cepat --device cpu --vid-stride 3 --no-video`;
  cek header CSV dan kunci `summary.json` saja (tanpa mencetak isi panjang).
- `evaluasi_jumlah.py` diuji dulu di frame validasi, baru sekali di uji.

Berhenti: setelah tabel galat bawaan vs fine-tune, ringkas dan berhenti.

### Tugas D: validasi panjang antrean
Status: rencana

Definisi (ditetapkan sebelum menilai, mengacu ke zona "antrean timur" dan garis henti "timur"):
- kosong = tidak ada kendaraan berhenti dari garis henti;
- sedang = antrean mencapai kurang dari separuh zona;
- panjang = mencapai separuh zona atau lebih.

Pemetaan program: kosong = 0%, sedang = > 0% dan < 50%, panjang = ≥ 50%, diukur pada frame pertama tiap pasangan.

Langkah:
1. `asset/ekspor_antrean.py`: ±40 titik waktu di bagian latih/setel (0–874,8 detik, untuk menyetel) dan ±40 di bagian
   uji (memakai waktu yang sama dengan `frame_uji.csv`, untuk angka akhir). Tiap titik = sepasang frame mentah berjarak
   1 detik (t dan t+1), tanpa overlay dan tanpa abu-abu, hanya overlay wajah diburamkan. Satu gambar acuan terpisah
   menunjukkan batas zona dan garis separuh zona. Urutan titik diacak; nilai program tidak ikut diekspor ke pengguna.
2. Template `asset/penilaian_antrean/penilaian_latih.csv` dan `penilaian_uji.csv` (kolom `waktu,nilai`; nilai: kosong,
   sedang, panjang).
3. `asset/evaluasi_antrean.py`: persen kesesuaian, weighted Cohen's kappa (bobot linear, urutan kosong < sedang <
   panjang), matriks kebingungan 3×3. Persen kesesuaian juga dilaporkan per strata (sepi/sedang/padat menurut
   `QueueMeter`), karena sampelnya berstrata.
4. Setel ulang di titik latih saja: grid `--diff-thresh` {20, 25, 30, 35, 40}, `--strip-thresh` {0,2, 0,3, 0,4},
   `--gap-strips` {1, 2, 3}; pilih kappa tertinggi (seri → paling dekat default). Usulkan ambang baru bila lebih baik.
5. Jalankan sekali di titik uji dengan ambang terpilih; laporkan juga hasil ambang lama sebagai pembanding.
6. README: definisi, ambang baru, angka uji, catatan kebocoran lama dan perbaikannya, batasan "tidak membedakan diam dan
   bergerak".

File: `asset/ekspor_antrean.py`, `asset/evaluasi_antrean.py`, `asset/metrik.py` (kappa, matriks),
`asset/penilaian_antrean/`, `asset/yolo_traffic.py` (hanya default ambang bila berubah), `asset/tests/test_metrik.py`.

Input pengguna: penilaian antrean 2×40 secara buta (latih dulu, uji setelah ambang dikunci).

Verifikasi:
- pytest: kappa (sempurna = 1, acak ≈ 0, contoh hitungan tangan), matriks, pemetaan persen → kategori, penjaga uji pada
  grid search.
- Uji nyata: `ekspor_antrean.py` dengan `--jumlah 2` di bagian latih ke folder sementara; cek jumlah file.

Berhenti: (1) setelah paket penilaian latih siap; (2) setelah ambang dikunci dan paket uji siap; (3) setelah angka uji.

### Tugas E: kendaraan darurat
Status: rencana

Langkah:
1. Data: cari dataset publik ambulans/damkar (kandidat: Open Images, Kaggle, Roboflow Universe; Roboflow Universe dan
   Kaggle boleh untuk unduh), catat sumber, URL, lisensi, dan jumlah gambar di `asset/dataset/darurat/LISENSI.csv`;
   izin pengguna diminta per dataset sebelum mengunduh; dataset tanpa lisensi jelas tidak dipakai. Ditambah foto/video dari pengguna (idealnya kendaraan Indonesia). Kelas
   "biasa": potongan mobil/bus/truk dari kamera ini, hanya dari bagian latih/setel.
2. `asset/siapkan_data_darurat.py`: potong kendaraan (kotak dataset atau deteksi model utama), buramkan wajah bila ada
   overlay, bagi latih/validasi/uji per kendaraan/sumber (bukan per gambar) agar kendaraan yang sama tidak ada di dua
   bagian; zip untuk Colab. Bagian uji per kendaraan disimpan untuk Tugas F.
3. `asset/colab/latih_darurat.ipynb`: yolo26n-cls dan yolo26s-cls, imgsz 224, kelas ambulans/damkar/biasa; pilih dari
   validasi. Bobot ke `asset/model/darurat_n.pt` / `darurat_s.pt`.
4. `asset/darurat.py` (logika tanpa ultralytics): classifier dijalankan pada track yang dikelaskan mobil/truk/bus dengan
   sisi kotak terpendek ≥ 32 px, setiap `--darurat-tiap` frame yang diproses (default 1). Kendaraan darurat sah bila
   kelas ambulans/damkar dengan conf ≥ `--darurat-conf` pada N langkah klasifikasi berturut-turut dengan ID tracker sama
   (`--darurat-n`, default 5; lama dalam detik = N × `--darurat-tiap` × `--vid-stride` ÷ fps). Satu event per ID.
5. `events.csv` diperluas: `waktu_detik,jenis,track_id,kelas,keyakinan,garis,arah` (jenis = garis | darurat). Event
   darurat: waktu saat sah, kelas, ID, keyakinan rata-rata N langkah.
6. Integrasi ke `yolo_traffic.py` (`--darurat-model`; tanpa argumen ini fitur mati) dan kolom darurat di
   `per_interval.csv`.
7. Catat FPS CPU dengan dan tanpa classifier.

File: `asset/darurat.py`, `asset/siapkan_data_darurat.py`, `asset/colab/latih_darurat.ipynb`,
`asset/dataset/darurat/` (+ `LISENSI.csv`), `asset/model/darurat_*.pt`, `asset/yolo_traffic.py`,
`asset/tests/test_darurat.py`.

Input pengguna: izin sumber dataset publik (khususnya Roboflow Universe untuk unduh); foto/video ambulans dan damkar;
menjalankan Colab.

Verifikasi:
- pytest: N berturut-turut sah, terputus 1 langkah → hitung ulang, ID berganti → hitung ulang, satu event per ID, conf
  di bawah ambang tidak dihitung, hanya kelas mobil/truk/bus yang diperiksa, kolom `events.csv` dan `per_interval.csv`.
- Uji nyata: `run` pada `clip_60s.mp4`, `--vid-stride 3`, `--no-video`, `--darurat-model asset\model\darurat_n.pt`;
  laporkan jumlah event (diharapkan 0 atau sedikit; tiap event dicek dengan maks. 1 potongan dikecilkan).

Berhenti: (1) setelah daftar dataset + lisensi, tunggu persetujuan sebelum mengunduh; (2) setelah paket Colab siap;
(3) setelah integrasi dan uji klip.

### Tugas F: ukur kendaraan darurat
Status: rencana

Langkah:
1. Ground truth `asset/ground_truth_darurat.csv` (template `ground_truth_darurat_template.csv`, kolom
   `video,waktu_mulai,waktu_selesai,kelas`): satu baris per kendaraan darurat yang tampak, diisi pengguna untuk materi uji
   dan untuk kendaraan darurat yang diketahui di rekaman tambahan.
2. `asset/evaluasi_darurat.py`:
   - recall per kendaraan (bukan per frame): kena bila ada event dengan kelas sama di dalam [mulai, selesai]; event
     darurat dengan kelas tertukar dilaporkan terpisah; interval Wilson 95%;
   - alarm palsu per jam pada ±80% akhir rekaman tambahan + bagian uji `videoCoba.mp4`: event yang tidak cocok dengan ground truth.
     Tiap event diekspor sebagai 1 potongan kecil ke `asset/hasil_darurat/cek/` dan dikonfirmasi pengguna di
     `cek_alarm.csv` (benar/palsu). Bila 0 alarm, laporkan batas atas 95% ≈ 3 ÷ jam pengamatan (contoh: 0,1 jam →
     ±29 per jam); bila > 0, interval Poisson eksak.
3. Ambang (`--darurat-conf`, `--darurat-n`) disetel hanya di bagian latih/setel `videoCoba.mp4`, validasi data
   darurat, dan ±20% awal (menurut waktu) rekaman tambahan. Sisa ±80% rekaman tambahan hanya untuk mengukur alarm palsu;
   batas waktunya dicatat sebelum menyetel.
4. Rekaman beberapa jam di CPU lambat (±2,5 jam proses per jam video untuk yolo26s stride 3): jalankan dengan
   `--no-video` dan model n, atau di Colab GPU; yang dipakai dicatat.
5. README: recall + interval, alarm palsu per jam + batas atas, jam pengamatan; catatan bahwa kendaraan darurat yang
   diuji dari sudut kamera lain belum membuktikan kinerja di kamera belokan.

File: `asset/evaluasi_darurat.py`, `asset/metrik.py` (Wilson, batas Poisson), `asset/ground_truth_darurat_template.csv`,
`asset/ground_truth_darurat.csv`, `asset/hasil_darurat/`, `asset/tests/test_metrik.py`.

Input pengguna: rekaman tambahan beberapa jam dari kamera yang sama; ground truth darurat; konfirmasi tiap alarm.

Verifikasi:
- pytest: Wilson (contoh hitungan tangan, 0/n, n/n), batas atas 0 kejadian = 3/T, pencocokan event ke interval
  (tepat di tepi, kelas tertukar, dua event satu kendaraan = satu kena).
- Uji nyata: `evaluasi_darurat.py` pada keluaran klip uji cepat Tugas E dengan ground truth sintetis kecil.

Berhenti: setelah angka recall dan alarm palsu.

### Tugas G: satukan keluaran dan video demo
Status: rencana

Langkah:
1. Periksa `per_interval.csv`, `summary.json`, `events.csv` sesuai bagian "Keluaran" dengan model terpilih (Tugas B),
   ambang antrean (Tugas D), dan classifier (Tugas E/F).
2. `draw()`: per zona jumlah per kelas frame ini (mis. `motor 12 mobil 3 bus 0 truk 1 lain 0`), antrean %, arsir
   antrean, spanduk merah "AMBULANS #id" / "DAMKAR #id" selama 3 detik setelah event, overlay wajah diburamkan.
3. Video demo: bagian uji (886,8–1258,2 detik), `--vid-stride 3`, ke `asset/hasil_mvp/` (`annotated.mp4`, CSV,
   `summary.json`, `events.csv`, log). Dijalankan sekali di akhir; dicek dengan maks. 3 frame dikecilkan.
4. Perbarui `asset/README.md`: isi folder (file baru), pemakaian, keluaran, tabel B/C/D/F, asumsi (tabel, ditanyakan ke
   pengguna), lisensi dataset dan AGPL-3.0 (termasuk bobot fine-tune), kebocoran lama dan perbaikannya, perubahan arah
   masuk/keluar, PCU placeholder, batasan, dan "belum diuji" untuk yang belum diuji.
5. Perbarui plan ini: status tiap tugas dan bagian "Hasil".

File: `asset/yolo_traffic.py` (`draw`), `asset/hasil_mvp/`, `asset/README.md`, plan ini, `asset/tests/test_counter.py`.

Verifikasi:
- pytest seluruhnya lulus (`.\.venv\Scripts\python.exe -m pytest asset\tests -q`).
- `run` pada `clip_60s.mp4` dengan `--no-video` (semua fitur aktif), lalu sekali 10 detik dengan video untuk cek
  tampilan (maks. 3 frame dikecilkan), baru demo penuh bagian uji.

Berhenti: setelah demo dan README; ringkas semua kriteria selesai (terpenuhi / belum).

## File yang terdampak

Baru:
- `asset/kelas.yaml`, `asset/pembagian.yaml`: sumber tunggal kelas dan batas waktu
- `asset/alat_data.py`: baca kelas/pembagian, penjaga uji, privasi (buram wajah, abu-abu)
- `asset/ekspor_frame.py`, `asset/bagi_dataset.py`, `asset/pedoman_label.md`
- `asset/colab/latih_deteksi.ipynb`, `asset/colab/latih_darurat.ipynb`
- `asset/metrik.py`: IoU/P/R/AP50, MAE/WAPE/bias, kappa/matriks, Wilson, batas Poisson
- `asset/evaluasi_deteksi.py`, `asset/evaluasi_jumlah.py`, `asset/ekspor_antrean.py`, `asset/evaluasi_antrean.py`,
  `asset/siapkan_data_darurat.py`, `asset/darurat.py`, `asset/evaluasi_darurat.py`
- `asset/ground_truth_jumlah_template.csv`, `asset/ground_truth_darurat_template.csv` (+ versi terisi)
- `asset/dataset/`, `asset/model/`, `asset/penilaian_antrean/`, `asset/hasil_evaluasi/`, `asset/hasil_darurat/`,
  `asset/hasil_mvp/`
- `asset/tests/test_alat_data.py`, `asset/tests/test_ekspor_frame.py`, `asset/tests/test_metrik.py`,
  `asset/tests/test_darurat.py`

Diubah:
- `asset/yolo_traffic.py`: kelas dari `kelas.yaml`, deteksi mentah + track terpisah, jumlah per kelas, arah (a),
  `--start/--end`, darurat, `draw`
- `asset/config.json`: zona "area lain" (dengan lajur kiri zona antrean), `privasi`, garis "timur" diperpanjang
- `asset/latar.png`: dibuat ulang (lama → `latar_lama_bocor.png`)
- `asset/tests/test_counter.py`: arah baru, kolom baru
- `asset/README.md`, `CLAUDE.md` (bagian ruang lingkup MVP)

Tidak diubah: modul lampu (tidak ada di folder ini dan tidak dibuat), `evaluate_counts.py`, `diagnose_tracks.py`.

## Cara verifikasi (umum)
- Tes: `.\.venv\Scripts\python.exe -m pytest asset\tests -q` setelah tiap perubahan kode (sekarang 91 lulus; tes lama arah
  masuk/keluar disesuaikan dengan tafsiran (a) di Tugas C).
- Uji video berulang: `asset\clip_60s.mp4`, `--vid-stride 3`, `--device cpu`, `--no-video`; cek header/kunci keluaran saja.
- Evaluasi di bagian uji dijalankan sekali per model/ambang yang sudah dikunci, dengan `--bagian uji`.

## Input yang ditunggu dari pengguna
- [x] Konfirmasi poligon "area lain" (dan lingkaran wajah) dari 1 gambar dikecilkan (A; disetujui 12 Nov 2026, ditambah
  lajur kiri zona antrean)
- [ ] Label ±100 frame latih/validasi di CVAT (A; daftar periksa di "Hasil", Tugas A tahap 2)
- [ ] Label kotak ±40 frame uji di CVAT, tanpa pra-label (A; dipakai B dan C)
- [ ] Menjalankan Colab: detektor 4 run (B) dan classifier darurat (E)
- [ ] Penilaian antrean 2×40, buta (D)
- [ ] Foto/video ambulans dan damkar (E)
- [ ] Rekaman tambahan beberapa jam dari kamera yang sama (F)
- [ ] Opsional: label 50–100 frame tambahan bila validasi masih membaik (A langkah 8)

## Risiko dan batasan
- Satu kamera, satu hari, bagian uji hanya ±6 menit. Hasil belum membuktikan kinerja di jam lain, saat hujan, atau di
  kamera lain.
- ±40 frame uji dan ±40 titik antrean memberi interval kepercayaan lebar; bus, truk, dan lainnya kemungkinan "data kurang".
- Frame uji dan titik antrean dipilih berstrata dari keluaran `QueueMeter`, jadi sebaran sampel tidak sama dengan
  sebaran alami; persen kesesuaian berlaku untuk sampel berstrata ini.
- Motor padat kecil (±15–25 px), saling menutupi, dan buram; fine-tune bisa tetap melewatkan banyak. Dilaporkan apa adanya.
- Detektor dilatih pada frame yang diabu-abukan di luar zona, sedangkan inferensi (`run`) pada frame utuh (diputuskan
  12 Nov 2026). Perbedaan ini bisa menurunkan kinerja di tepi zona dan memunculkan deteksi palsu di luar zona (mis. kios);
  evaluasi hanya di dalam zona, jadi deteksi palsu di luar zona tidak terukur.
- Memanggil tracker terpisah dari `predict` memakai API internal ultralytics 8.4.210; bisa berubah di versi lain.
- Antrean tidak membedakan kendaraan diam dan bergerak, satuannya persen pita, bukan meter. Penilai menilai "berhenti";
  ketidaksesuaian saat arus padat bergerak sudah diperkirakan.
- Darurat: bila model utama tidak mendeteksi kendaraannya, classifier tidak pernah melihatnya. Data publik kebanyakan
  kendaraan luar negeri; materi dari sudut kamera lain tidak membuktikan kinerja di kamera belokan.
- Alarm palsu per jam butuh rekaman panjang; di CPU lambat (±2,5 jam proses per jam video untuk yolo26s stride 3).
- Privasi: frame diunggah ke app.cvat.ai (proyek privat) dan Google Drive/Colab; wajah di overlay diburamkan sebelum
  ekspor. CVAT lokal tidak dipakai. Roboflow tidak dipakai untuk pelabelan karena proyek gratisnya publik.
- Lisensi: Ultralytics dan bobot hasil fine-tune AGPL-3.0; pemakaian di produk perusahaan perlu cek legal atau lisensi
  Enterprise. Lisensi tiap dataset darurat dicatat; yang tidak jelas tidak dipakai.
- PCU placeholder, bukan nilai resmi.
- FPS: yolo26s ±4 FPS di CPU, belum real-time untuk stride 3; classifier darurat menambah beban.

## Keputusan pertanyaan terbuka (12 Nov 2026)
Pengguna menyetujui semua rekomendasi:
1. Latar dan penyetelan antrean memakai 0–874,8 detik (latih + validasi, dengan penyangga). Yang dilarang hanya bagian
   uji.
2. Saat inferensi `run`, area di luar zona **tidak** diabu-abukan (frame utuh). Pengabu-abuan hanya untuk data latih.
   Evaluasi dilakukan di dalam zona. Risikonya dicatat di "Risiko dan batasan".
3. Pelabelan memakai app.cvat.ai (proyek privat; overlay wajah diburamkan sebelum diunggah). CVAT lokal tidak dipakai.
4. Bobot PCU "lainnya" = 0,5 (placeholder).
5. `summary.json`: rata-rata dan maksimum per frame per zona per kelas, ditambah kumulatif garis per kelas. Jumlah ID
   unik tidak dipakai sebagai jumlah kendaraan.
6. Aturan "data kurang" (< 50 contoh) berlaku untuk semua kelas.
7. Satu `events.csv` dengan kolom `jenis` (garis | darurat).
8. Rekaman tambahan dibagi menurut waktu: ±20% awal untuk menyetel ambang darurat, sisanya untuk mengukur alarm palsu.
9. Ambang tambah frame (mAP50 validasi naik ≥ 0,02 dari 50% ke 100% frame latih) dan pemilihan frame dengan skor
   ketidakpastian: disetujui.
10. Video demo hanya bagian uji.
11. Dataset darurat boleh diunduh dari Roboflow Universe/Kaggle; lisensi dicatat, dan izin diminta per dataset sebelum
    mengunduh.
12. (Catatan) Angka kesesuaian antrean juga dilaporkan per strata.

## Hasil (diisi setelah selesai)
### Tugas A tahap 1 (12 Nov 2026)
- Dibuat: `asset/kelas.yaml`, `asset/pembagian.yaml`, `asset/alat_data.py` (termasuk pembaca YAML subset, karena PyYAML
  tidak terpasang di venv), `asset/bagi_dataset.py`, `asset/pedoman_label.md`, `asset/tests/test_alat_data.py`.
- pytest: 70 lulus (14 lama + 56 baru).
- Latar: `asset/latar.png` lama → `asset/latar_lama_bocor.png`; latar baru dari
  `.\.venv\Scripts\python.exe asset\yolo_traffic.py background --video asset\videoCoba.mp4 --start 0 --end 874.8 --out asset\latar.png`
  (median 120 frame). Dicek dengan 1 gambar dikecilkan: zona "antrean timur" kosong.
- `asset/config.json`: zona "area lain" (DRAF), `privasi.lingkaran_wajah` (DRAF, pusat (1066, 76), jari-jari 80),
  `margin_abu_px` 40. Gambar konfirmasi: `asset/hasil_konfirmasi/konfirmasi_area_lain.jpg` (frame 9000, t = 300 s,
  bagian latih). Menunggu konfirmasi pengguna.
- Belum dikerjakan (menunggu konfirmasi poligon): langkah 4–5 (`ekspor_frame.py`, pra-label, paket CVAT).
  `bagi_dataset.py` baru diuji dengan data sintetis, belum dengan ekspor CVAT sungguhan.

### Tugas A tahap 2 (12 Nov 2026)
Keputusan pengguna dari konfirmasi tahap 1: poligon "area lain" dan lingkaran wajah disetujui; lajur di kiri zona
antrean ditambahkan ke "area lain" dan garis "timur" diperpanjang menutup lajur itu; pedoman label disetujui
(ambulans van = mobil, damkar = truk); PyYAML dipasang dan pembaca YAML subset dihapus.

- Config (`asset/config.json`):
  - Garis "timur": a (890, 349) → **(715, 323)**, b tetap (1065, 375), `from` tetap (984, 248). Satu segmen, segaris
    dengan garis lama (vektor b − a lama (175, 26) diperpanjang tepat 1×), jadi sisi `from` dan pita `QueueMeter` tidak
    berubah. Zona "antrean timur" tidak diubah.
  - "Area lain": titik (750, 354) diganti lajur kiri (712, 348), (738, 290), (782, 217), (800, 190), (812, 165),
    (899, 165), (890, 340), lalu (890, 357) seperti semula. Tepi kanan lajur 2 px di kiri tepi zona antrean; tes
    memastikan masker keduanya tidak beririsan. Koordinat dari `latar.png` + optical flow bagian latih.
  - Arah lajur kiri: optical flow Farneback (frame t dan t+3) pada 140 titik waktu 0–695 s (bagian latih saja,
    `_eksperimen/arah_lajur_kiri.py`): di x ±760–890, y 140–360, 80–100% sel bergerak mengarah ke atas (dy −1 s.d.
    −2,4 px per 0,1 s), sedangkan di zona antrean ke bawah (dy +1 s.d. +4,7). Disimpulkan lajur itu menjauhi
    persimpangan. Tidak dicek dengan menonton video.
  - Tanda DRAF dihapus dari "area lain" dan `privasi`.
- `asset/alat_data.py`: pembaca YAML subset dihapus, `muat_yaml` = `yaml.safe_load` (PyYAML 6.0.3). README dan
  CLAUDE.md mencantumkan `pyyaml` di instalasi. Tanda asumsi di `pedoman_label.md` dihapus; langkah CVAT disesuaikan
  dengan isi paket.
- Baru: `asset/ekspor_frame.py`, `asset/tests/test_ekspor_frame.py`. pytest: **91 lulus** (70 lama − 2 tes YAML subset
  + 1 tes `muat_yaml` + 2 tes config + 20 tes ekspor).
- Uji klip (verifikasi plan): `--mode latih --video asset\clip_60s.mp4 --jumlah 5` ke folder sementara → 4 frame latih
  (validasi tidak ada di klip), 5 file per frame lengkap, label YOLO valid.
- Ekspor penuh (default `--seed 0`):
  - `--mode latih`: 433 kandidat (latih 350, validasi 83) diproses 113 detik, total ±2 menit. Terpilih 100: latih 80
    (56 padat, 24 sepi_sedang; 2–696 s), validasi 20 (14 padat, 6 sepi_sedang; 710,6–870,6 s). Jarak minimum 6,0 s.
    Pra-label 1522 kotak: motor 611, mobil 594, bus 14, truk 303, lainnya 0 (7–26 per frame).
  - `--mode uji --bagian uji`: 186 kandidat, ±30 detik. Terpilih 40 (888,8–1250,8 s): sepi 12, sedang 13, padat 15.
    Sepi kurang 2 dari target 14 (37 kandidat sepi berkelompok dalam waktu; paling banyak 21 bila sendirian, dan
    bersaing dengan sedang), kekurangan diisi padat.
  - Keluaran: `asset/dataset/cvat_latih/` + `cvat_latih.zip` (10,6 MB), `asset/dataset/cvat_uji/` + `cvat_uji.zip`
    (3,7 MB), `asset/dataset/frame_latih.csv`, `asset/dataset/frame_uji.csv`.
  - Deterministik: `--mode uji` dijalankan dua kali → `frame_uji.csv` identik. Frame dibaca berurutan (tanpa seek);
    frame 9000 dan 21150 identik dengan `alat_data.baca_frame` (seek).
  - Putar balik: `cvat_latih.zip` langsung ke `bagi_dataset.py` → latih 80 frame (motor 524, mobil 437, bus 14,
    truk 239), validasi 20 frame (motor 87, mobil 157, bus 0, truk 64); total sama dengan pra-label.
  - Cek visual (2 gambar ≤ 640 px): `asset/hasil_konfirmasi/cek_ekspor_latih.jpg` (f004980, padat, dengan pra-label)
    dan `cek_ekspor_uji.jpg` (f032484, padat). Abu-abu, lajur kiri, dan garis panjang tampak sesuai; overlay wajah
    berada di area abu-abu. Pra-label tampak banyak salah kelas (minibus/kios → truk).
- Penyimpangan dan temuan:
  - Strata padat latih memakai aturan plan (antrean ≥ 50% atau motor ≥ 10). Motor terdeteksi yolo26s conf 0,25 di zona
    antrean paling banyak 5 per frame (rata-rata 0,75), jadi semua 70 frame padat masuk karena antrean ≥ 50%. Kolom
    `skor_kepadatan` = jumlah motor itu.
  - Ambang `QueueMeter` masih ambang lama (bocor), dipakai hanya untuk memilih strata; dicatat di README.
  - Bila satu strata kurang karena jarak 6 detik, pemilihan diulang hingga 200 kali (sub-seed tetap) dan sisa kuota
    diisi strata lain.
  - Impor ke app.cvat.ai **belum diuji**.
  - `frame_uji.csv` berisi strata/antrean % program; jangan dibuka pengguna sebelum penilaian buta Tugas D.

Daftar periksa input pengguna (Tugas A):
- [ ] Buat proyek privat di app.cvat.ai dengan 5 label berurutan `motor`, `mobil`, `bus`, `truk`, `lainnya`.
- [ ] Tugas `latih_validasi`: unggah `asset/dataset/cvat_latih/obj_train_data/*.jpg`, impor `cvat_latih.zip`
  (YOLO 1.1), cek kotak tidak bergeser, koreksi/tambah label sesuai `asset/pedoman_label.md`.
- [ ] Tugas `uji`: unggah `asset/dataset/cvat_uji/obj_train_data/*.jpg`, labeli dari nol (tanpa pra-label).
- [ ] Ekspor YOLO 1.1 ke `asset/dataset/ekspor_cvat/latih_validasi.zip` dan `asset/dataset/ekspor_cvat/uji.zip`.
- [ ] Jalankan `bagi_dataset.py` untuk `latih_validasi.zip` saja (perintah di README 2c).
- [ ] Laporkan bila menu/impor CVAT berbeda dari pedoman, dan kendaraan yang kelasnya ragu.
