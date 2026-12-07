# Katalog Lampu Lalu Lintas Adaptif

Daftar algoritma, model, hardware, sensor, dan kamera yang bisa dipakai, lengkap dengan spesifikasi dan penjelasannya.
Disusun 11 November 2026.

> **Tanda \*** berarti berasal dari pengetahuan umum dan belum diverifikasi ke datasheet atau sumber resmi.
> Angka tanpa tanda diambil dari datasheet, README, atau halaman resmi yang dibaca saat penyusunan.
> Angka kinerja di paper atau README adalah klaim penulisnya, bukan hasil uji sendiri.

---

## 0. Istilah penting

| Istilah | Arti sederhana |
|---|---|
| Gerakan | Arah perjalanan di simpang, mis. "dari barat lurus ke timur" atau "dari utara belok kiri" |
| Fase | Kumpulan gerakan yang hijau bersamaan tanpa saling bertabrakan |
| Lajur masuk / hulu | Lajur yang menuju simpang, tempat kendaraan mengantre |
| Lajur keluar / hilir | Lajur yang meninggalkan simpang, "jalan di depan" setelah lewat |
| Okupansi | Persentase panjang zona yang tertutup kendaraan (0% kosong, 100% penuh) |
| Pressure | Antrean di lajur masuk dikurangi antrean di lajur keluar |
| Hijau minimum / maksimum | Batas tersingkat dan terlama satu fase boleh hijau |
| Semua-merah (all-red) | Jeda singkat semua lampu merah agar simpang kosong sebelum fase berikutnya |
| Meluber (spillback) | Antrean memanjang sampai menutup simpang sebelumnya |
| PCU / smp | Bobot kendaraan dibanding satu mobil, mis. motor lebih kecil dari 1 dan bus lebih besar dari 1 |
| Edge | Komputer kecil di lokasi simpang yang mengolah data tanpa internet |

---

## 1. Algoritma

### 1.1 Ringkasan

| Algoritma | Cara kerja singkat | Kelebihan | Kekurangan | Perlu dataset | Cocok dipasang di jalan |
|---|---|---|---|---|---|
| Waktu tetap | Jadwal per jam, tanpa sensor | Paling sederhana dan murah | Tidak menyesuaikan kondisi | Tidak | Ya (kondisi sekarang) |
| Teraktuasi (gap-out) | Hijau diperpanjang selama masih ada kendaraan datang; berhenti bila ada jeda | Sederhana, cukup sensor garis berhenti | Hanya melihat arah yang sedang hijau | Tidak | Ya |
| SOTL | Ganti fase bila antrean arah merah melewati ambang | Mudah dipahami | Ambang harus disetel per lokasi | Tidak | Ya |
| Max Pressure (MP) | Pilih fase dengan pressure terbesar | Ada dasar teori, mencegah meluber | Perlu sensor lajur keluar | Tidak | Ya |
| Fuzzy logic | Aturan "kira-kira" dari antrean dan kepadatan | Halus, mudah dijelaskan, tahan noise | Aturan harus disetel | Tidak | Ya |
| SCATS / SCOOT | Koordinasi banyak simpang dari pusat | Matang, banyak dipakai di dunia | Sistem komersial, mahal\* | Tidak (perlu kalibrasi) | Ya |
| RL (DQN, PressLight) | Agen belajar coba-coba di simulator | Hasil terbaik di benchmark | Sulit dijelaskan dan disertifikasi | Ya (simulasi) | Belum, untuk riset |
| LLM (LA-Light) | LLM memilih fase dengan bantuan saran algoritma | Bisa menangani kejadian khusus | Lambat, mahal, butuh internet | Tidak (API) | Tidak di loop nyata |

**Saran urutan pemakaian:** MP dengan batas keras sebagai dasar dan pembanding. Fuzzy ditambahkan bila di simulasi terbukti lebih baik dari MP.

### 1.2 Max Pressure (MP)

**Analogi:** seperti air di pipa. Air mengalir dari tekanan tinggi ke rendah. Buka "keran" (beri hijau) ke arah yang antreannya banyak **dan** jalan di depannya masih lega.

**Rumus:**

```
pressure gerakan = antrean lajur masuk − antrean lajur keluar
pressure fase    = jumlah pressure semua gerakan dalam fase itu
keputusan        = nyalakan fase dengan pressure terbesar (dihitung ulang tiap 5–10 detik)
```

**Contoh sederhana:**

| Kasus | Masuk | Keluar | Pressure | Keputusan |
|---|---|---|---|---|
| A | 4 | 1 | 3 | Beri hijau, jalan depan lega |
| B | 2 | 4 | −2 | Jangan, jalan depan penuh |

**Contoh satu simpang (4 fase):** barat-lurus antre 12 (depan 3), timur-lurus antre 8 (depan **10, macet**), utara-lurus 6 (depan 1), selatan-lurus 7 (depan 2).

| Fase | MP (masuk − keluar) | Hanya antrean masuk |
|---|---|---|
| Lurus barat-timur | (12−3) + (8−10) = **7** | 12 + 8 = **20** ← dipilih |
| Lurus utara-selatan | (6−1) + (7−2) = **10** ← dipilih | 6 + 7 = 13 |

MP tidak memilih barat-timur walau antreannya terbesar, karena jalan keluar ke arah barat sudah macet. Memberi hijau di sana hanya mengunci simpang.

**Kelebihan:**
- Terbukti secara teori memaksimalkan jumlah kendaraan yang terlayani (Varaiya 2013).
- Tiap simpang cukup melihat datanya sendiri, tanpa server pusat. Mudah dipasang di ratusan simpang.
- Tanpa dataset dan tanpa latihan. Hitungannya ringan, bisa di mikrokontroler.

**Kekurangan dan cara mengatasinya:**

| Kekurangan | Cara mengatasi |
|---|---|
| Greedy, hanya melihat kondisi sekarang | Dipadukan dengan fuzzy atau batas waktu |
| Perlu sensor di lajur keluar | Sensor yang mencakup dua arah jalan, atau data simpang tetangga |
| Lampu bisa terlalu sering berganti | Hijau minimum |
| Arah sepi bisa menunggu sangat lama | Merah maksimum per arah |
| Jumlah kendaraan mentah menyesatkan untuk lajur pendek | Pakai okupansi (0–1) per lajur |
| Teori menganggap antrean tak terbatas | Aturan tambahan: hilir macet = tidak boleh hijau |

### 1.3 Fuzzy logic

**Analogi:** meniru cara polisi berpikir. Bukan "antrean = 23 m", tetapi "antrean **agak panjang**". Satu nilai bisa sebagian "sedang" dan sebagian "panjang".

**Tiga langkah:**
1. **Fuzzifikasi:** angka sensor diubah menjadi derajat, mis. antrean 40 m = 30% "sedang" + 70% "panjang".
2. **Aturan IF-THEN:** semua aturan dievaluasi sekaligus.
3. **Defuzzifikasi:** hasil gabungan diubah kembali menjadi angka, mis. "perpanjang hijau 8 detik".

| Masukan | Sumber | Himpunan fuzzy |
|---|---|---|
| Antrean_hijau (m) | Zona antrean arah hijau | Pendek / Sedang / Panjang |
| Antrean_merah (m) | Antrean terpanjang arah merah | Pendek / Sedang / Panjang |
| Kedatangan (kendaraan/menit) | Zona depan arah hijau | Jarang / Sedang / Padat |
| Okupansi_hilir (%) | Lajur keluar arah hijau | Lega / Padat / Macet |

Contoh aturan:

```
R1: IF Antrean_hijau Panjang AND Antrean_merah Pendek  THEN perpanjang Panjang
R2: IF Antrean_hijau Pendek  AND Kedatangan Jarang     THEN akhiri fase
R3: IF Antrean_merah Panjang AND Antrean_hijau Sedang  THEN perpanjang Pendek
R4: IF Okupansi_hilir Macet                            THEN akhiri fase      (anti-meluber, ide dari MP)
R5: IF Antrean_hijau Panjang AND Okupansi_hilir Padat  THEN perpanjang Pendek
```

Bentuk himpunan dan isi aturan sebaiknya disetel otomatis di simulator (mis. SUMO), bukan ditebak di lapangan.

**Batas keras** dipegang kontroler, bukan fuzzy: hijau minimum (dari waktu menyeberang pejalan kaki), hijau maksimum (mis. 60–90 detik\*), kuning, semua-merah, siklus maksimum (sekitar 120–150 detik\*).

### 1.4 RL: PressLight (DQN)

Agen belajar dengan mencoba fase, melihat hasilnya, dan memperbaiki pilihannya selama ratusan simulasi.

| Item | Nilai |
|---|---|
| State (yang dilihat agen) | Fase sekarang (one-hot 8 gerakan) dan jumlah kendaraan per lajur masuk |
| Aksi | Pilih 1 dari 4 fase (lurus barat-timur, lurus utara-selatan, belok kiri barat-timur, belok kiri utara-selatan) |
| Reward (nilai) | Pressure persimpangan, bertanda negatif |
| Jaringan | 2 lapis dense, masing-masing 20 neuron |
| Target Q | r/20 + 0,8 × max Q_bar (γ = 0,8) |
| Epsilon (peluang coba acak) | Mulai 0,8, dikali 0,95 tiap ronde, minimum 0,2 |
| Memori | 10.000 sampel terakhir, 1.000 diambil acak per ronde |
| Pelatihan | Maksimal 100 epoch, batch 20, RMSprop (lr 0,001), berhenti dini bila loss validasi tidak membaik selama 10 epoch |
| Target network | Diperbarui tiap 5 ronde |
| Ronde latihan | 300 sampai 700 ronde, tiap ronde simulasi 3600 detik |
| Keputusan | Tiap 10 detik, kuning 5 detik otomatis saat fase berganti |

Hasil di paper (rata-rata waktu tempuh, detik, makin kecil makin baik):

| Data | FixedTime | MaxPressure | PressLight |
|---|---|---|---|
| Qingdao Rd., Jinan | 317,40 | 567,06 | 54,87 |
| Beaver Ave., State College | 336,29 | 222,90 | 92,00 |
| 8th Ave., NYC | 432,60 | 412,58 | 223,36 |
| 11th Ave., NYC | 368,84 | 224,54 | 140,82 |

Catatan: kode default repo-nya memakai reward jumlah kendaraan berhenti, bukan pressure. Engine dan Keras-nya versi lama sehingga tidak bisa langsung dijalankan.

### 1.5 LLM: LA-Light

LLM berperan seperti polisi lalu lintas yang memegang tablet: membaca data, memanggil tool, lalu memilih fase.

| Item | Nilai |
|---|---|
| Simulator | SUMO (lewat TransSimHub) |
| Keputusan | Tiap 5 detik |
| LLM | API kompatibel OpenAI, default GPT-4 (ada contoh DeepSeek) |
| Tool yang bisa dipanggil | 6 (kendaraan darurat, detail insiden, status sensor, inspeksi gerakan, riwayat lalu lintas, saran algoritma) |
| Putaran tool maksimal | 2 |
| Timeout | 60 detik |
| Keluaran | JSON: nomor fase dan penjelasan maksimal 30 kata (teks, bukan suara) |
| Fallback | Saran algoritma bila jawaban tidak valid |

**Penting:** yang disebut "MP" di LA-Light hanya menjumlahkan okupansi lajur masuk, tanpa dikurangi lajur keluar. Jadi itu "antrean terbanyak", bukan Max Pressure sungguhan. Deteksi ambulansnya juga dari nama kendaraan di simulator, tidak bisa dipakai di dunia nyata.

**Kenapa tidak cocok di loop kendali nyata:** lambat, mahal (sekitar 17.000 panggilan per hari per persimpangan), butuh internet, dan jawabannya tidak selalu sama untuk kondisi yang sama.

**Pola yang layak dipinjam:** lapisan aturan terpisah untuk kejadian khusus; sensor rusak tidak sama dengan jalan kosong; log setiap keputusan beserta alasannya; fallback ke algoritma sederhana.

---

## 2. Model deteksi: YOLO26 (Ultralytics)

YOLO mendeteksi dan mengotakkan objek (mobil, motor, bus, truk, orang) di setiap frame kamera. Semua angka di bawah diuji di dataset COCO (80 kelas) dengan ukuran gambar 640 piksel (sumber: `ultralytics/README.md`, commit 10 Nov 2026).

| Ukuran | Parameter | FLOPs | mAP 50-95 | mAP e2e | CPU ONNX | GPU T4 TensorRT10 |
|---|---|---|---|---|---|---|
| n (nano) | 2,4 juta | 5,5 B | 40,9 | 40,1 | 38,9 ms | 1,7 ms |
| s (small) | 9,5 juta | 20,9 B | 48,6 | 47,8 | 87,2 ms | 2,5 ms |
| m (medium) | 20,4 juta | 68,4 B | 53,1 | 52,5 | 220,0 ms | 4,7 ms |
| l (large) | 24,8 juta | 86,8 B | 55,0 | 54,4 | 286,2 ms | 6,2 ms |
| x (extra large) | 55,7 juta | 194,4 B | 57,5 | 56,9 | 525,8 ms | 11,8 ms |

**Cara membaca tabel:**
- **Parameter / FLOPs:** ukuran model dan banyaknya hitungan. Makin besar, makin berat.
- **mAP 50-95:** skor ketepatan deteksi (0–100). Makin tinggi makin akurat.
- **mAP e2e:** skor saat model dijalankan tanpa tahap penyaringan kotak ganda (NMS). Sedikit lebih rendah, tetapi lebih sederhana dipasang\*.
- **ms:** waktu per gambar. 33 ms ≈ 30 gambar per detik. T4 adalah GPU server, bukan Jetson. Kecepatan di Jetson harus diuji sendiri.

**Yang perlu diketahui:**
- Nano atau small paling cocok untuk perangkat edge. Lalu lintas tidak butuh 30 fps; beberapa gambar per detik cukup untuk menghitung antrean\*.
- Bisa melacak kendaraan antar-frame (untuk menghitung yang lewat), dilatih ulang dengan data sendiri, dan diekspor (mis. ONNX, TensorRT).
- **Dataset hanya dipakai saat melatih.** Di lapangan perangkat hanya memuat satu file model, sehingga tidak butuh internet.
- **YOLO hanya menghitung kotak, bukan meter.** Untuk panjang antrean, gambar perlu dikalibrasi: gambar poligon zona per lajur di layar dan petakan piksel ke meter.
- Akurasi untuk motor di lokasi sendiri harus diuji. Angka di atas dari COCO, bukan dari persimpangan Indonesia. Kemungkinan perlu dilatih ulang dengan rekaman lokal.
- **Lisensi AGPL-3.0.** Produk perusahaan yang tertutup perlu lisensi enterprise atau tinjauan hukum.

---

## 3. Hardware

| Perangkat | Spesifikasi | Peran |
|---|---|---|
| **ESP32** (WROOM-32E) | CPU 2 inti Xtensa LX6 sampai 240 MHz, SRAM 520 KB, ROM 448 KB, Wi-Fi 802.11b/g/n dan Bluetooth, catu 3,0 sampai 3,6 V, suhu −40 sampai 85 °C (varian 105 °C ada, flash 4 atau 8 MB), arus rata-rata sekitar 80 mA, flash tahan lebih dari 100 ribu siklus tulis dan 20 tahun penyimpanan | Maket dan node sensor sederhana |
| **STM32**\* | Keluarga ARM Cortex-M, dari puluhan sampai ratusan MHz tergantung seri, banyak varian suhu industri (sampai 105 atau 125 °C), sebagian punya CAN dan Ethernet. Cek datasheet seri yang dipilih. | Node sensor kelas industri |
| **NVIDIA Jetson Orin Nano Super** (dev kit) | 67 TOPS (INT8 sparse), GPU 1024 inti CUDA dan 32 inti Tensor, CPU 6 inti Arm Cortex-A78AE, RAM 8 GB LPDDR5, bandwidth 102 GB/s, daya 7/15/25 W, harga sekitar US$249 | Perangkat edge untuk YOLO |
| Raspberry Pi / PC industri\* | Pi hanya CPU, sehingga YOLO lebih lambat dan perlu diuji. PC industri lebih tahan panas, debu, dan getaran. | Alternatif edge |
| **Kontroler lampu lalu lintas**\* | Perangkat khusus lampu lalu lintas yang bersertifikat. Punya pemantau konflik (perangkat keras yang mematikan lampu ke mode aman bila dua arah bertabrakan hijau bersamaan) dan rencana cadangan waktu tetap. Contoh vendor: Yunex Traffic (dulu bagian Siemens)\*, vendor lokal yang memasok Dishub\*. | **Pemegang keputusan akhir** di lapangan |
| PLC industri umum\* | Omron, Schneider, Mitsubishi, Siemens, dll. Untuk otomasi pabrik. **Bukan** kontroler lampu bersertifikat dan tidak punya pemantau konflik bawaan. | Maket tingkat lanjut atau gerbang I/O, bukan pengganti kontroler lampu |
| Komunikasi\* | Ethernet PoE (sekitar 100 m per segmen), RS-485, serat optik, seluler 4G/5G sebagai cadangan | Penghubung sensor, edge, kontroler |

Catatan:
- Dev kit Jetson itu untuk pengembangan. Untuk dipasang di jalan biasanya dipakai versi modul industri\*.
- ESP32 cocok untuk maket. Untuk lapangan perlu PCB sendiri, catu daya industri, watchdog, dan komunikasi kabel. **Jangan dipakai menyalakan lampu sungguhan.**
- YOLO tidak cocok dijalankan di ESP32 biasa\*.

---

## 4. Sensor

| Sensor | Spesifikasi | Melihat mobil berhenti? | Catatan |
|---|---|---|---|
| **HC-SR04** (ultrasonic) | Jarak 2 sampai 400 cm, akurasi sekitar 3 mm (realistisnya sekitar 1 cm), sudut sekitar 15°, 40 kHz, catu 5 V, arus 15 mA, harga sekitar US$5 | Ya, tetapi hanya di satu titik | Cocok untuk maket. Satu penjual mencantumkan suhu kerja −10 sampai 50 °C, jadi kurang cocok di luar ruangan. Varian HC-SR04+ bisa 3,3 V, cocok untuk ESP32. Pasang menghadap ke bawah dari atas lajur. |
| Radar Doppler\* (10/24 GHz) | Hanya mendeteksi benda **bergerak** dan kecepatannya | **Tidak** | Murah. Cocok untuk menghitung kendaraan yang lewat, **tidak** untuk mengukur antrean di lampu merah |
| **Radar FMCW**\* (24/60/77 GHz) | Mengukur jarak dan kecepatan banyak objek sekaligus. Jangkauan puluhan sampai ratusan meter tergantung model. | Ya | Pilihan utama untuk antrean. Tahan hujan dan gelap, tanpa urusan privasi. Motor yang rapat bisa terhitung satu objek. Cek datasheet produk. |
| Loop induktif\* | Kabel di aspal, mendeteksi logam di atasnya | Ya, di satu titik | Sangat andal, tetapi harus membongkar jalan dan mudah putus saat perbaikan jalan. Kurang peka terhadap motor. |
| Magnetometer nirkabel\* | Sensor kecil ditanam di aspal | Ya, di satu titik | Pemasangan lebih mudah dari loop, perlu ganti baterai |
| Kamera termal\* | Membaca panas | Ya | Bagus malam dan cuaca buruk, mahal |

**Zona pengukuran per kaki simpang:**

```
Lajur masuk ─────────────────────────────── GARIS BERHENTI ── simpang ── lajur keluar
      [zona depan]       [zona antrean]       [zona garis berhenti]       [zona hilir]
      kendaraan datang   panjang antrean (m)  ada kendaraan?              meluber?
```

Satu radar atau kamera di satu kaki simpang biasanya bisa mencakup kedua arah jalan, jadi lajur masuk dan lajur keluar terukur oleh satu perangkat\*.

**Untuk lalu lintas campuran motor:** ukur panjang antrean (meter) dan keterisian zona (%), bukan jumlah kendaraan. Bila perlu satuan arus, pakai bobot PCU (acuan PKJI 2023, perlu dicek).

**Sensor rusak tidak sama dengan jalan kosong.** Bila sensor mati, nilainya "tidak diketahui" (null), bukan nol. Gunakan data historis jam yang sama dan catat di log.

---

## 5. Kamera

| Jenis | Spesifikasi tipikal\* | Catatan |
|---|---|---|
| **Kamera IP PoE** | Resolusi 2 sampai 8 MP, PoE (data dan listrik satu kabel), tahan cuaca (IP66/67), penglihatan malam inframerah, WDR untuk mengatasi silau | Standar di persimpangan |
| ESP32-CAM | Sudut lensa sempit (sekitar 65°), resolusi rendah | Hanya untuk maket |
| Kamera USB | Murah | Untuk uji YOLO di laptop |
| Kamera termal | Membaca panas | Untuk malam dan cuaca buruk, mahal |

**Kelebihan kamera dibanding radar:** bisa membedakan motor, mobil, bus, dan mengenali kendaraan darurat. Rekamannya juga bisa dipakai sebagai bukti dan untuk menguji akurasi sensor lain.

**Kelemahan:** silau matahari, hujan deras, lensa kotor, dan malam hari menurunkan akurasi. Kamera juga merekam wajah dan pelat nomor, sehingga terkena aturan perlindungan data pribadi (UU PDP\*). Cara aman: olah di edge, simpan hanya angka, jangan simpan video kecuali diperlukan.

**Pengiriman gambar tanpa Wi-Fi:** kabel Ethernet PoE (standar), serat optik (jarak jauh), koaksial untuk instalasi CCTV analog lama, atau kabel langsung USB/MIPI bila kamera menempel pada perangkat edge. Cara terbaik: olah gambar di tempat dengan perangkat edge dan kirim hanya angka hasilnya (mis. "lajur A: 7 PCU").

---

## 6. Memilih sumber data

| Kebutuhan | Sumber yang disarankan |
|---|---|
| Antrean lajur masuk | Radar FMCW atau kamera + YOLO |
| Antrean lajur keluar (untuk MP) | Sensor yang sama bila mencakup dua arah; data simpang tetangga sebagai pelengkap |
| Membedakan motor dan mobil | Kamera + YOLO |
| Kendaraan darurat | Transponder atau GPS armada ambulans ke kontroler, atau kamera. Radar saja tidak cukup. |
| Maket | HC-SR04 |

**Satu format data untuk semua sensor.** Algoritma tidak perlu tahu datanya dari radar atau kamera. Setiap sensor diterjemahkan oleh "adapter" ke format yang sama:

```
per gerakan: { okupansi_masuk: 0–1 atau null, okupansi_keluar: 0–1 atau null, sumber: "radar" | "kamera", sehat: ya/tidak }
```

Dengan begitu produk bisa dipasang di lokasi yang sudah punya CCTV, loop, atau belum punya sensor sama sekali.

---

## 7. Susunan yang disarankan

**Maket (tugas):**

```
HC-SR04 per lajur  →  ESP32 (fuzzy atau Max Pressure)  →  LED merah, kuning, hijau
                          └─ sensor tidak valid → jadwal tetap
```

**Lapangan:**

```
Kamera IP / radar FMCW  →  perangkat edge  →  kontroler lampu bersertifikat  →  lampu
(lajur masuk + keluar)     1. cek sensor sehat      ├─ hijau min/maks, kuning, semua-merah
                           2. YOLO (bila kamera)    ├─ pemantau konflik
                           3. MP / fuzzy            └─ edge gagal → jadwal tetap per jam
                           4. log keputusan
```

**Turun bertahap bila ada masalah:** fuzzy/MP penuh → tanpa sensor yang rusak → teraktuasi sederhana → jadwal tetap.

**Prinsip:** sistem pintar hanya memberi saran. Kontroler lampu bersertifikat memegang keputusan akhir dan aturan keselamatan.

---

## 8. Yang perlu dicek

- Lisensi AGPL-3.0 (YOLO) sebelum dipakai di produk perusahaan.
- Regulasi (dari ingatan, perlu dicek ulang): UU 22/2009, Permenhub PM 49/2014, UU PDP untuk kamera. Lampu lalu lintas milik Dishub dan melibatkan kepolisian.
- Datasheet seri STM32, radar FMCW, dan kamera yang akan dibeli. Pastikan radar FMCW, bukan Doppler.
- Kontroler lampu yang sudah terpasang di lokasi target (merek dan cara menyambungkannya).
- Akurasi sensor terhadap video di lokasi, terutama untuk motor.
- Kecepatan YOLO26 di Jetson (angka di tabel dari GPU T4).
