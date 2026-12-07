# Arah model deteksi dan algoritma lampu (diskusi ide leader)

Status: dikerjakan (keputusan D1–D9 disetujui pengguna 17 Nov; D2 dan D3 kode + tes selesai 17 Nov, simulasi menunggu
pengguna; lainnya menunggu jawaban leader dan tugas pengguna)
Tanggal plan: 2026-11-17
Terakhir diperbarui: 2026-11-17 ("tracking antar kaki" = pemantauan per kaki, satu kamera per kaki; D7 diubah; sisa
pertanyaan: tahap 2 kaki di simpang 4 kaki yang sama atau simpang 2 arah)

Plan aktif tetap `plan/2026-11-14-riset-sumo-lampu.md`. Plan ini hanya bahan diskusi dengan leader. Usulannya bisa
mengubah urutan kerja sebelum A penuh (lihat "Usulan urutan langkah").

Tanda yang dipakai:

- **[terbukti di proyek]**: sudah diukur atau dicek di kode/hasil proyek ini.
- **[pengetahuan umum, belum dicek]**: dari pengetahuan umum, belum diuji atau dicek sumbernya di proyek ini.

## Tujuan

- Menjawab ide leader: model deteksi dan algoritma lampu mana yang cocok sebelum implementasi produk dimulai.
- Memberi pendapat dan saran, lalu daftar keputusan (D1, D2, …) dan pertanyaan untuk leader.
- Tidak ada kode yang diubah di plan ini.

## Ide leader

Kata-kata asli pengguna (apa adanya):

> "aku tadi diskusi denagn leader saat ini kan target sudaah di 4 persimpangan dan belum menemukan metode yang sesuai
> apa yang akan di pakai, jika sudah mesuk di simpang 2 kaki dulu untuk mencoba tracking antar kaki simpang, karena
> target sekarang menentukan model, dan algoritma apa yang cocok di gunakan untuk project ini sebelum mulai
> implementasi sekarnag sudah ada pilihan yaitu yolo sebagai deteksi dan ada algoritma MP dan fuzzy, untuk yolo itu
> deteksinya bertahap duku mulai dari yang musah yang sudah kita lakukan yaitu mengukur panjang antrean lalau bertahap
> mulai menyusun fitur lainnya seperti deteksi motor berapa, mobil berapa. ini hanya ide berikan pendapat dan saran mu
> taruh di plan/*.md, sebar agent untuk saling menganalisis ide ini sebelum melakukan implementasi"

Tafsiran singkat (baris 1–2 dijawab pengguna 17 Nov):


| Bagian ide                               | Tafsiran kami                                                                           |
| ---------------------------------------- | --------------------------------------------------------------------------------------- |
| Target 4 persimpangan                    | **1 simpang 4 kaki** (sama dengan yang diuji di SUMO sekarang). Terjawab 17 Nov         |
| Simpang 2 kaki dulu, tracking antar kaki | Bertahap: **2 kaki (timur–barat, 2 kamera)** lalu **4 kaki (4 kamera)**, satu kamera per kaki. "Tracking" = **pemantauan per kaki**: tiap kamera melapor antrean/kemacetan kakinya, algoritma membandingkan lalu memperpanjang atau memotong hijau. Terjawab 17 Nov. Sisa: tahap 2 kaki di simpang 4 kaki yang sama, atau simpang yang memang 2 arah? (pertanyaan leader 1) |
| Tentukan model + algoritma dulu          | Pilih detektor (YOLO atau lain) dan algoritma lampu sebelum membuat produk              |
| Pilihan sekarang                         | Deteksi: YOLO. Algoritma: MP (Max Pressure) dan fuzzy                                   |
| YOLO bertahap                            | Tahap 1 ukur antrean (sudah ada), tahap 2 hitung per jenis (motor berapa, mobil berapa) |


## Fakta terbaru dari SUMO (17 Nov)

Semua angka: 5 seed (5 kali ulang dengan acak berbeda) untuk penyetelan, sensor ideal (tanpa galat), simpang sintetis
(buatan, bukan simpang nyata). X = tingkat kepadatan (X 0,9 hampir penuh, X 1,05 lewat kapasitas). Persen = perbaikan
tundaan (waktu tunggu) dibanding waktu tetap. **[terbukti di proyek]**

- Tahap 1 `setel_mp`: varian (c) "isi zona %" dipilih pengguna 17 Nov. Hasil +11 % (X 0,9), +43 % (X 1,05), +16 %
(jam sibuk). Varian (a) "antrean berhenti" justru lebih buruk: −38 sampai −45 %.
- Tahap 2 `setel_hibrida`: `macet_per_kaki=False` lebih baik (+12/+43/+19 %) daripada `True` (+6 tidak beda nyata,
+41, +10). Tetapi dengan `False`, di X 0,9 dan X 1,05 hibrida berada di mode macet seluruh jam, jadi hasilnya
hampir sama dengan MP murni.
- Satu run aneh: X 1,05 seed 103 `False`, antrean terpanjang kaki Timur 488 m padahal tundaan kaki itu normal (93 s).
Kemungkinan lonjakan sesaat atau tabrakan kecil (ada 11 tabrakan). Belum diperiksa.
- Saran orkestrator: `False`, disetujui pengguna 17 Nov (D4). A penuh belum dijalankan.

## Ringkasan hasil analisis

Empat worker menganalisis ide ini, lalu hasilnya diperiksa worker pengkritik. Di bawah ini intinya.

### Deteksi

- Bertahap masuk akal, dengan dua koreksi:
  1. Tahap 1 sebaiknya **"isi zona %"** (berapa persen zona terisi kendaraan, diam maupun bergerak), bukan "panjang
  antrean berhenti". Ini sama dengan yang dibaca MP (c). `QueueMeter` (`asset/yolo_traffic.py` baris ±45–92,
  membandingkan piksel dengan gambar latar jalan kosong) pada dasarnya sudah mengukur ini. **[terbukti di proyek]**
  2. Hitungan per jenis (motor/mobil) **tidak dibutuhkan** algoritma terbaik saat ini. Gunanya: varian PCU (bobot
  per jenis), laporan KPI (ukuran kinerja), dan kalibrasi. **[terbukti di proyek]**
- Detektor jangan dikunci "YOLO" dulu. Hasil target C (`asset/README.md` ±baris 418–427, conf 0,1, rata-rata motor
per frame di zona). Ini **banyaknya deteksi, bukan akurasi**, karena `kunci_jawaban.csv` masih kosong.
**[terbukti di proyek]**


| Detektor         | Lisensi  | Motor/frame di zona | Waktu per frame (CPU) |
| ---------------- | -------- | ------------------- | --------------------- |
| yolo26s (960 px) | AGPL-3.0 | 1,2                 | ±156 ms               |
| RT-DETRv2        | Apache   | 6,95                | ±500 ms               |
| RF-DETR small    | Apache   | 7,2                 | ±382 ms               |
| RT-DETR-l        | AGPL-3.0 | 12,4                | ±657 ms               |


- Model keluarga DETR (RT-DETR-l, RT-DETRv2, RF-DETR) banyak membuat kotak ganda pada kendaraan yang sama, jadi angka
motor/frame mereka terlalu tinggi.
- Kecepatan: keputusan lampu tiap 5 s, jadi ±1 frame per detik per kaki mungkin cukup. Belum diukur untuk 4 kaki
sekaligus.
- Lisensi: ultralytics (YOLO) AGPL-3.0. Produk berlisensi harus membuka kode, atau membeli lisensi Enterprise. Perlu
keputusan legal. **[pengetahuan umum, belum dicek dengan ahli hukum]**

### Koreksi pengkritik untuk deteksi

- Perintah `run` selalu menjalankan YOLO. Mode "hanya piksel, tanpa YOLO" **belum ada**. **[terbukti di proyek]**
- Definisi isi zona di kamera **berbeda** dengan di SUMO: **[terbukti di proyek]**
  - `QueueMeter`: zona dibagi 20 pita (±1,5 m per pita untuk zona 30 m), celah kosong boleh 2 pita (±3 m), pita
  pertama boleh kosong.
  - SUMO `rantai_isi` (`sumo/sensor.py` ±baris 87–103): celah boleh 10 m.
  - Akibatnya: di lapangan isi zona terbaca **lebih rendah** saat arus renggang, sehingga MP (c) bisa memotong hijau
  lebih cepat. Keunggulan MP (c) di SUMO bisa menyusut bila definisinya disamakan.
- Gambar latar diambil sekali, siang hari. Malam, hujan, bayangan belum diuji.
- Zona kamera contoh hanya ±26–30 m, jadi cepat mentok 100 % saat antrean panjang.

### Algoritma

- **MP (c) sekarang** (isi hilir = 0, urutan fase tetap, aturan K20 pindah bila kaki hijau kosong) praktis berarti:
"pertahankan hijau selama isi zona kaki hijau tidak kalah lebih dari 10 % dari kaki lain". **[terbukti di proyek]**
  - Pengkritik: ini lebih mirip "teraktuasi berbasis isi zona". Menjualnya dengan label "Max Pressure" bisa
  menyesatkan.
  - Cara mengukur antrean (isi zona vs antrean berhenti) ternyata lebih menentukan daripada nama algoritma.
- **Hibrida**: hampir sama dengan MP saat permintaan tinggi, tetapi menambah 4 parameter tanpa manfaat terbukti.
Saran: waktu tetap dipakai sebagai **cadangan saat kamera mati**, bukan mode normal. Rencana waktu tetap disetel dari
data lokal, bukan rumus Webster pada data sintetis.
- **Teraktuasi** (lampu hijau diperpanjang selama ada kendaraan datang, dibatasi hijau maksimum) **diremehkan**:
  - 1 seed, belum disetel: X 1,05 tundaan 100,6 s (waktu tetap 186,8 s), setara MP (c) 95,7 s (seed berbeda, jadi
  hanya petunjuk). X 0,9: 75,9 s vs waktu tetap 70,8 s. **[terbukti di proyek, indikatif]**
  - Paling umum di lapangan dan paling mudah dijelaskan ke Dishub. **[pengetahuan umum, belum dicek]**
  - Cukup sensor kehadiran di area garis henti (loop virtual, bisa dengan metode piksel). Tidak butuh tracking:
  `sumo/algoritma/teraktuasi.py` hanya membaca `celah_s` (jeda antar kendaraan). **[terbukti di proyek]**
  - Risiko: motor padat membuat area garis henti hampir selalu terisi, sehingga hijau sering sampai maksimum.
- **Fuzzy** belum dibuat. **[terbukti di proyek]**
  - `Aksi` hanya punya `pindah: bool` (`sumo/tipe.py` ±baris 50–54) dan keputusan tiap 5 s. Keluaran fuzzy
  "perpanjang 0/3/6 s" jadi sekadar ya/tidak.
  - Jadi fuzzy di sini = batas keputusan yang melengkung pada 2 masukan. Kemungkinan bedanya dengan MP kecil.
  - Tanpa jaminan teori; aturannya tergantung perancang.
  - Layak sebagai pembanding murah (±½ hari worker), dengan aturan dikunci di plan sebelum ada hasil. Bukan prioritas.
- MP cocok untuk jaringan beberapa simpang bila isi hilir (jalan keluar) diukur. Tetapi MP tidak membuat "gelombang
hijau" (hijau beruntun antar simpang); itu butuh pengaturan offset antar simpang. **[pengetahuan umum, belum dicek]**

### Target B (kebutuhan akurasi sensor)

- Preset B belum ada, tetapi bisa dijalankan lewat `--konfig` (`Sel` punya `p_motor`, `derau_persen`, `bias_kaki`).
**[terbukti di proyek]**
- Celah yang ditemukan:
  - `p_motor` (motor yang tidak terdeteksi) tidak memengaruhi MP (c) sama sekali, tetapi memengaruhi celah
  teraktuasi. Perbandingan jadi berat sebelah.
  - `tau_derau_s` dan `antrean_dari_deteksi` tidak tersedia di pelari.
  - Derau dibuat acak bebas per langkah, padahal gangguan nyata (bayangan) bertahan beberapa saat.
- Perlu galat yang setara untuk isi zona dan untuk celah.

### Tracking antar kaki

Arti frasa leader (dijawab pengguna 17 Nov):


| Frasa                 | Arti / tafsiran                                                                                                          | Status                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| "4 persimpangan"      | 1 simpang 4 kaki                                                                                                         | terjawab 17 Nov (tafsiran "4 simpang berbeda" gugur)     |
| "simpang 2 kaki"      | tahap awal: 2 kaki timur–barat, 2 kamera; lalu 4 kaki, 4 kamera                                                           | terjawab 17 Nov; sisa: 2 kaki dari simpang 4 kaki yang sama, atau simpang 2 arah? |
| "tracking antar kaki" | **pemantauan per kaki**: kamera timur dan barat melapor antrean/kemacetan, algoritma memutuskan kaki mana yang hijaunya diperpanjang atau dipotong | terjawab 17 Nov                                           |
| (tafsiran lama) ikuti kendaraan satu per satu antar kamera (re-ID) | –                                                                                          | **bukan yang dimaksud**                                   |
| Kamera                | satu kamera per kaki                                                                                                     | terjawab 17 Nov                                           |


- Pemantauan per kaki sudah dikerjakan algoritma yang diuji (MP isi zona, teraktuasi). Re-ID tidak dibutuhkan.
**[terbukti di proyek]**
- ByteTrack tetap dipakai **di dalam satu kamera** untuk hitung kendaraan lewat garis.

### Hal yang perlu dijelaskan ke leader

- Usulan kami "tahap 1 tanpa YOLO (metode piksel)" berbeda dengan arahan leader "YOLO bertahap".
- Usulan pembingkaian: tahap 1 isi zona dengan metode piksel; YOLO dipakai untuk validasi dan tahap 2 (hitung per
jenis). Ini harus dijelaskan dan disetujui leader, bukan diputuskan diam-diam.

## Pendapat dan saran Claude

- **Setuju** arah bertahap, dan setuju "tentukan model + algoritma dulu sebelum implementasi produk".
- **Deteksi:**
  - Tahap 1 = isi zona % dengan metode piksel yang sudah ada, setelah definisinya diselaraskan dengan SUMO.
  - YOLO atau detektor lain untuk validasi dan tahap 2 (motor berapa, mobil berapa).
  - Detektor dipilih setelah `kunci_jawaban.csv` diisi (hitungan manual 20 gambar). Lisensi (AGPL vs Apache)
  diputuskan leader.
- **Algoritma:** belum bisa diputuskan sekarang.
  - Calon kuat dua: MP (c) dan teraktuasi (asal disetel dengan adil).
  - Fuzzy sebagai pembanding murah bila ada waktu ½ hari.
  - Hibrida tidak dipakai sebagai mode normal. Waktu tetap jadi cadangan saat kamera mati.
  - Nama di produk harus jujur, misalnya "adaptif berbasis isi zona".
- **Perubahan urutan penting** sebelum A penuh:
  1. Selaraskan definisi isi zona SUMO dan `QueueMeter` (toleransi celah dalam meter, aturan pita pertama), lalu ulang
  `setel_mp` (c) singkat.
  2. Setel teraktuasi di seed 100–104 (celah 2/3/4 s).
  - Kalau tidak, A penuh berisiko harus diulang.
  - Pilihan `macet_per_kaki` jadi kurang penting bila hibrida tidak dipakai sebagai mode normal. Tetap jalankan
  `False` di A untuk catatan.
- **Simpang 2 kaki lalu 4 kaki** (jawaban 17 Nov):
  - Urutan ini masuk akal: lebih sedikit kamera, hanya 2 fase, lebih mudah divalidasi. Algoritma yang dibahas (MP isi
  zona, teraktuasi, waktu tetap, fuzzy) tetap berlaku untuk 2 fase.
- **"Tracking antar kaki" = pemantauan per kaki** (jawaban 17 Nov):
  1. Ini persis cara kerja algoritma yang sedang diuji (MP isi zona, teraktuasi): tiap kaki punya bacaan, algoritma
  membandingkan, lalu memperpanjang/memotong hijau tiap 5 s dalam batas hijau min 10 s / maks 60 s. Tidak butuh
  re-ID. Kabar baik: kebutuhan ini sudah tercakup.
  2. Istilah: di visi komputer "tracking" berarti mengikuti kendaraan satu per satu. Saran: sebut **"pemantauan per
  kaki"** agar tidak salah paham dengan leader/vendor.
  3. Dengan fase per kaki, "memperpanjang hijau timur" = "memperpanjang merah barat (dan kaki lain)". Itu satu keputusan
  yang sama.
  4. Bila tahap 2 kaki = 2 kamera di simpang 4 kaki (utara–selatan belum berkamera): algoritma tidak tahu kondisi U–S,
  jadi perlu aturan untuk kaki tanpa kamera (mis. waktu tetap). Bisa diuji murah di SUMO: simpang 4 kaki yang ada,
  sensor hanya T–B, U–S waktu tetap ("sensor sebagian"), ±½ hari worker. Bila simpang memang hanya 2 arah: jaringan
  SUMO 2 kaki baru, ±½ hari.
  5. Deteksi memang sangat dibutuhkan, tetapi yang terpenting bagi algoritma: (i) ukuran "seberapa penuh" tiap kaki
  stabil, dan (ii) **adil antar kamera**. Bias berbeda antar kamera (mis. timur menangkap 1/3, barat 2/3) membuat
  algoritma salah memihak; bias yang sama di semua kamera sebagian besar saling meniadakan. Target B (bias antar kaki)
  menguji ini. Tiap kamera beda sudut, jadi zona dan kalibrasi dibuat per kamera.
  6. D7 berubah: pemantauan per kaki = fitur inti. Yang tetap tidak dikerjakan hanya re-ID (tidak dibutuhkan).

## Usulan urutan langkah

Perkiraan waktu kasar. Ingat: simulasi SUMO dijalankan **pengguna sendiri**; worker hanya menulis kode dan memberi
perintah.

### Minggu ini


| No  | Langkah                                                                                   | Siapa                          | Perkiraan                      |
| --- | ----------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------ |
| 1   | Pengguna menjawab D1–D9 di bagian "Komentar pengguna" (**selesai 17 Nov**: semua setuju)  | **pengguna**                   | –                              |
| 2   | Pengguna membawa "Pertanyaan untuk leader" ke leader                                      | **pengguna**                   | –                              |
| 3   | Isi `kunci_jawaban.csv` (hitungan manual 20 gambar, K14)                                  | **pengguna**                   | ±1–2 jam                       |
| 4   | Bila D2 disetujui: selaraskan definisi isi zona SUMO ↔ `QueueMeter` (kode + tes)          | worker                         | ±½ hari                        |
| 5   | Ulang `setel_mp` (c) singkat dengan definisi baru                                         | **pengguna jalankan**          | ±0,5 jam                       |
| 6   | Bila D3 disetujui: preset setel teraktuasi (seed 100–104, celah 2/3/4 s), lalu dijalankan | worker + **pengguna jalankan** | ±2 jam kode, ±0,5 jam simulasi |


### Minggu berikutnya


| No  | Langkah                                                                          | Siapa                          | Perkiraan         |
| --- | -------------------------------------------------------------------------------- | ------------------------------ | ----------------- |
| 7   | Periksa run aneh X 1,05 seed 103 (488 m, 11 tabrakan)                            | worker baca hasil              | ±1 jam            |
| 8   | A penuh: waktu tetap, teraktuasi tersetel, MP (c), hibrida `False` (catatan)     | **pengguna jalankan**          | sesuai plan aktif |
| 9   | Bila D5 disetujui: fuzzy sebagai pembanding (aturan dikunci di plan dulu)        | worker + **pengguna jalankan** | ±½ hari           |
| 10  | Target B dengan galat setara untuk isi zona dan celah (perbaiki celah di pelari) | worker + **pengguna jalankan** | ±1 hari           |
| 11  | Target C: hitung akurasi detektor dari `kunci_jawaban.csv`                       | worker                         | ±½ hari           |


### Nanti (setelah jawaban leader)

- Mode `run` tanpa YOLO (hanya piksel) bila D1 disetujui.
- Uji latar malam/hujan/bayangan; pembaruan latar otomatis.
- SUMO tahap 2 kamera: sensor sebagian (T–B) di simpang 4 kaki, atau jaringan 2 kaki — tergantung jawaban sisa no. 1
(±½ hari worker).
- Uji bayangan di lapangan: program mencatat keputusan tanpa mengendalikan lampu.

## Daftar tugas pengguna (sebelum implementasi)

Hal yang perlu pengguna tanyakan, kerjakan, atau cari. Nomor 10–16: nama aturan dan isinya **dari ingatan Claude,
belum dicek**; mohon dicek ke dokumen aslinya.


| No  | Tugas | Jenis | Untuk apa | Perkiraan waktu | Prioritas |
| --- | ----- | ----- | --------- | --------------- | --------- |
| 1   | Sisa satu: tahap 2 kaki = 2 kaki dari simpang 4 kaki yang sama, atau simpang yang memang 2 arah? (pertanyaan leader 1) | tanya leader | Menentukan skenario SUMO tahap 2 kamera (sensor sebagian atau jaringan 2 kaki) | ±10 menit | wajib |
| 2   | Tanya KPI yang dijual dan pembandingnya (pertanyaan 2) | tanya leader | Ukuran keberhasilan A dan laporan | ±15 menit | wajib |
| 3   | Minta persetujuan: tahap 1 metode piksel (isi zona), YOLO untuk validasi dan hitung jenis (pertanyaan 3, D1) | tanya leader | D1 baru final setelah leader setuju | ±15 menit | wajib |
| 4   | Tanya lisensi: AGPL-3.0 (ultralytics) atau Apache (RT-DETRv2, RF-DETR) (pertanyaan 4) | tanya leader | Pilih detektor (D8) | ±10 menit | wajib |
| 5   | Tanya kontroler lampu, perangkat (CPU, jenis kamera), operator, izin uji bayangan (pertanyaan 5) | tanya leader | Rancangan produk dan uji lapangan | ±15 menit | wajib |
| 6   | Tanya perilaku wajib saat kamera mati, malam, hujan (pertanyaan 6) | tanya leader | Mode cadangan (waktu tetap, D6) | ±10 menit | wajib |
| 7   | Isi `asset/hasil_banding/kunci_jawaban.csv`: hitung kendaraan di 20 gambar `asset/hasil_banding/hitung/`; kendaraan dihitung bila titik tengah bawahnya di dalam garis zona; ikuti `asset/pedoman_label.md`; hitung **sebelum** membuka `deteksi_per_frame.csv` | kerjakan sendiri | Akurasi detektor (target C), menentukan D8 | ±1–2 jam | wajib |
| 8   | Hitungan manual ±10 menit kendaraan keluar per kelas per menit (K13): isi `asset/hitungan_manual/template_k13.csv`, panduan `asset/hitungan_manual/CARA_MENGHITUNG.md` | kerjakan sendiri | Kalibrasi permintaan SUMO | ±2–3 jam (kasar) | sebaiknya |
| 9   | Jalankan simulasi SUMO setelah worker menyiapkan perintah: ulang `setel_mp` (c) setelah D2, setel teraktuasi (D3), A penuh, B | kerjakan sendiri | Hasil target A dan B | ±0,5 + 0,5 + 3 + 4 jam | wajib |
| 10  | Cari aturan APILL Kemenhub (kemungkinan Permenhub PM 49 Tahun 2014 tentang APILL): kuning, semua-merah, hijau minimum/maksimum | cari dokumen | Batas aman algoritma; sekarang kuning 3 s, semua merah 2 s belum dicek | ±1 jam | wajib |
| 11  | Cari bunyi UU 22/2009 Pasal 112 ayat 3 (belok kiri saat merah) | cari dokumen | Aturan belok kiri di SUMO | ±15 menit | sebaiknya |
| 12  | Cari nilai ekr/emp (bobot PCU) motor, mobil, bus, truk dari PKJI 2023 (atau MKJI 1997) | cari dokumen | Ganti bobot PCU placeholder | ±30 menit | sebaiknya |
| 13  | Cari sumber data komposisi kendaraan K5 (motor 84 %, dst.) | cari dokumen | Dasar komposisi permintaan SUMO | ±30 menit | sebaiknya |
| 14  | Cari program lampu yang berjalan sekarang di simpang contoh/calon (siklus, hijau per kaki) | cari dokumen | Pembanding KPI | ±1 jam | wajib bila simpang sudah dipilih |
| 15  | Cari calon simpang nyata + video tambahan (kaki lain, malam, hujan) | cari dokumen | Uji latar dan simpang nyata | – | sebaiknya |
| 16  | Cari UU PDP (UU 27/2022), hanya bila re-ID/plat nomor dipakai (tidak direncanakan) | cari dokumen | Batas data pribadi | ±30 menit | bila perlu |


Yang dikerjakan worker setelah tugas di atas / paralel:

- Penyelarasan definisi isi zona SUMO ↔ `QueueMeter` (D2, ±½ hari) dan preset setel teraktuasi (D3, ±2 jam).
Keduanya tidak bergantung jawaban leader dan bisa mulai begitu pengguna minta.
- Fuzzy pembanding (D5, ±½ hari), aturan dikunci di plan dulu.

## Keputusan yang dibutuhkan


| No  | Keputusan                                                         | Pilihan                                                                               | Saran Claude                            | Keputusan |
| --- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------- | --------- |
| D1  | Tahap 1 deteksi                                                   | (a) isi zona % metode piksel, YOLO untuk validasi dan tahap 2; (b) YOLO sejak tahap 1 | (a), setelah dijelaskan ke leader       | setuju saran (17 Nov); masih perlu persetujuan leader (pertanyaan 3) |
| D2  | Selaraskan definisi isi zona SUMO ↔ `QueueMeter` sebelum A penuh? | ya / tidak                                                                            | ya                                      | setuju saran (17 Nov) |
| D3  | Setel teraktuasi (seed 100–104, celah 2/3/4 s) sebelum A penuh?   | ya / tidak                                                                            | ya                                      | setuju saran (17 Nov) |
| D4  | Konfirmasi `macet_per_kaki`                                       | `False` / `True`                                                                      | `False` (hanya untuk catatan di A)      | setuju saran (17 Nov) |
| D5  | Fuzzy                                                             | (a) buat sebagai pembanding murah ±½ hari; (b) tunda; (c) batal                       | (a) bila waktu ada, aturan dikunci dulu | setuju saran (17 Nov) |
| D6  | Peran hibrida dan waktu tetap di produk                           | (a) waktu tetap hanya cadangan kamera mati; (b) hibrida sebagai mode normal           | (a)                                     | setuju saran (17 Nov) |
| D7  | Tracking antar kaki                                               | (a) tunda sampai makna jelas + bukti SUMO; (b) mulai sekarang                         | (a)                                     | diubah 17 Nov: pemantauan per kaki = fitur inti; re-ID tidak diperlukan |
| D8  | Pilih detektor                                                    | (a) tunggu akurasi dari `kunci_jawaban.csv`; (b) kunci YOLO sekarang                  | (a); lisensi diputuskan leader          | setuju saran (17 Nov) |
| D9  | Nama algoritma di produk/laporan                                  | (a) "adaptif berbasis isi zona"; (b) "Max Pressure"                                   | (a)                                     | setuju saran (17 Nov) |


## Pertanyaan untuk leader

Urut dari yang terpenting:

1. Sudah jelas (17 Nov): bertahap 2 kaki (timur–barat, 2 kamera) lalu 4 kaki (4 kamera); "tracking" = pemantauan per
kaki. Sisa: tahap 2 kaki = 2 kaki dari simpang 4 kaki yang sama (utara–selatan sementara tanpa kamera), atau simpang
yang memang hanya 2 arah?
2. KPI apa yang akan dijual (tundaan, panjang antrean, jumlah kendaraan lewat, …), dan dibandingkan dengan apa
(program lampu yang berjalan sekarang di simpang itu)?
3. Boleh tahap 1 memakai metode piksel (isi zona), dengan YOLO untuk validasi dan tahap 2?
4. Lisensi: YOLO/ultralytics AGPL-3.0 (buka kode atau beli Enterprise) atau detektor berlisensi Apache (RT-DETRv2,
RF-DETR)?
5. Kontroler lampu apa yang dipakai di lapangan, perangkat (CPU, jenis kamera), siapa operatornya, dan
bolehkah uji bayangan (program mencatat keputusan tanpa mengendalikan lampu)?
6. Apa perilaku wajib saat kamera mati, malam, atau hujan?

## File yang terdampak (bila disetujui, perkiraan)

- `sumo/sensor.py`: toleransi celah `rantai_isi` dalam meter dan aturan pita pertama disamakan dengan `QueueMeter` (D2).
- `sumo/tests/`: tes sintetis untuk definisi isi zona baru.
- `sumo/jalankan_eksperimen.py` (atau berkas preset): preset setel teraktuasi (D3); `tau_derau_s` dan galat setara
untuk target B.
- `sumo/algoritma/fuzzy.py` (baru, bila D5 = a) + tesnya.
- `asset/yolo_traffic.py`: mode tanpa YOLO (nanti, bila D1 = a). Perlu izin karena `asset/` saat ini tidak diubah
kecuali untuk target C.
- `plan/2026-11-14-riset-sumo-lampu.md`: urutan dan status diperbarui setelah keputusan.

## Cara verifikasi

- Tes SUMO (sintetis, tanpa SUMO): `.\.venv\Scripts\python.exe -m pytest sumo\tests -q`.
- Tes deteksi bila `asset/` diubah: `.\.venv\Scripts\python.exe -m pytest asset\tests -q`.
- Uji SUMO singkat: perintah diberikan worker, dijalankan **pengguna**; hasil dibaca worker.
- Uji video hanya bila deteksi di `asset/` berubah: `asset\clip_60s.mp4`, `--vid-stride 3`, `--device cpu`.
Bagian uji `videoCoba.mp4` (880,8–1258,2 detik) tidak disentuh.
- Penyelarasan definisi dicek dengan tes yang memberi deretan kendaraan sama ke kedua cara hitung dan hasilnya harus
sama (dalam batas pembulatan pita).

## Risiko dan batasan

- Semua hasil SUMO: simpang sintetis, sensor ideal, 5 seed penyetelan. Belum ada simpang nyata.
- Data nyata hanya 1 kamera, 1 kaki, 1 hari.
- Akurasi detektor belum ada (`kunci_jawaban.csv` kosong). Angka target C hanya banyaknya deteksi.
- Keunggulan MP (c) bisa menyusut setelah definisi isi zona diselaraskan.
- Teraktuasi baru diuji 1 seed tanpa disetel; angka hanya petunjuk.
- Motor padat bisa membuat teraktuasi hampir selalu sampai hijau maksimum.
- Zona kamera pendek (±26–30 m) cepat mentok 100 %.
- Perilaku saat kamera mati belum dibuat (K7 ditunda).
- Latar: pembaruan otomatis, malam, hujan, bayangan belum diuji.
- Pengaman konflik harus ada di perangkat keras: perangkat lunak tidak boleh bisa memberi dua hijau yang bertabrakan.
**[pengetahuan umum, belum dicek]**
- Antarmuka ke kontroler lampu yang ada belum diketahui.
- Biaya CPU untuk 2–4 kamera (satu per kaki) belum dihitung.
- Bias deteksi yang berbeda antar kamera bisa membuat algoritma salah memihak (diuji di target B).
- Siapa operator sistem belum jelas.
- Uji bayangan di lapangan (keputusan dicatat tanpa mengendalikan lampu) belum direncanakan.
- KPI program lampu yang berjalan sekarang belum diukur sebagai pembanding.
- Aturan APILL Kemenhub (kuning 3 s, semua merah 2 s) belum dicek. **[pengetahuan umum, belum dicek]**
- Lisensi AGPL-3.0 ultralytics butuh keputusan legal.
- UU PDP untuk plat nomor belum dicek.

## Hasil

| Keputusan | Isi | Status | Bukti |
| --- | --- | --- | --- |
| D2 | Isi zona SUMO setara `QueueMeter` (bawaan baru): pita 1,5 m (30 m / 20 pita; zona 200 m = 133 pita, panjang pita sama), pita terisi bila tertutup ≥ 0,3 di salah satu lajur, celah 3 m = 2 pita, pita kosong di depan garis henti = celah yang sama, isi = pita terisi ÷ jumlah pita. Field `isi_celah_m` (3) dan `isi_pita_m` (1,5; 0 = tanpa pita). Definisi lama: `--atur isi_celah_m=10 --atur isi_pita_m=0` (id run lama tetap). Preset `setel_mp_d2`: waktu tetap + MP (c) + hibrida (c) False, 45 run | kode + tes selesai 17 Nov; **simulasi belum** (pengguna) | `sumo/tests/test_isi_zona_d2.py` (300 deretan acak sama dengan aturan `QueueMeter` yang ditulis ulang di tes), `--kering`: 9 sel, 45 run, ±0,25 jam (4 proses) |
| D3 | Celah teraktuasi bisa disetel (`celah_teraktuasi_s`, bawaan 3 s = id lama). Preset `setel_teraktuasi`: waktu tetap + teraktuasi 2 / 3 / 4 s, 60 run | kode + tes selesai 17 Nov; **simulasi belum** (pengguna) | `test_jalankan_eksperimen.py`, `--kering`: 12 sel, 60 run, ±0,33 jam (4 proses) |

Tes 17 Nov: `pytest sumo\tests` 227 lulus, `pytest asset\tests` 145 lulus; `--ringkas-saja` hasil lama jalan, angka
sama. Belum diuji: SUMO dengan definisi baru (perilaku MP (c) di simulasi), perspektif kamera (pita jauh lebih panjang
dalam meter) dan pengaruh lebar/tinggi kendaraan pada fraksi piksel.
**Langkah berikut:** pengguna menjalankan kedua preset (perintah di `sumo/README.md` bagian "Penyetelan").

## Komentar pengguna

(Tulis jawaban D1–D9 dan catatan dari leader di sini.)

- D1:setuju
- D2:setuju
- D3:setuju
- D4:setuju
- D5:
- D6:
- D7:
- D8:
- D9:
- Jawaban leader:  
D1-D9 setuju semua sebelum itu apa aja yang harus aku lakukan dan aku cari berikan listnya dan buat task di om daashboard akses melalui .env.pm.

**Tanggapan Claude (17 Nov):** D1–D9 dicatat sebagai setuju. Daftar tugas ada di bagian 'Daftar tugas pengguna'. Task di dashboard menunggu info akses (lihat percakapan).

**Tanggapan Claude (17 Nov):** dicatat: 1 simpang 2 kaki lalu 1 simpang 4 kaki.

**Tanggapan Claude (17 Nov):** "tracking" = pemantauan per kaki, sudah tercakup algoritma; re-ID tidak perlu. Sisa:
tahap 2 kaki di simpang 4 kaki yang sama atau simpang 2 arah?

