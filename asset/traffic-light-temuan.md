# Lampu Lalu Lintas Adaptif: Rangkuman Temuan

Catatan kerja untuk tugas dari Pak Fahmi: mempelajari sistem lampu lalu lintas yang bisa menyesuaikan kondisi jalan (lampu sekarang hanya memakai timer).
Disusun 10 November 2026.

> **Cara membaca catatan ini.** Bagian bertanda *(perlu dicek)* berasal dari ingatan atau pengetahuan umum dan belum diverifikasi ke sumber resmi. Angka kinerja dari paper atau README adalah klaim penulisnya, bukan hasil uji sendiri.

---

## 1. Masalah dan tujuan

- Lampu lalu lintas yang umum dipakai berjalan dengan **jadwal waktu tetap (timer)**. Lampu tidak tahu kapan hijau perlu lebih cepat berakhir atau kapan merah perlu lebih lama.
- Tujuan: lampu **menyesuaikan durasi hijau/merah dengan kondisi lalu lintas** (panjang antrean, jumlah kendaraan datang, kondisi jalan keluar).
- Ukuran keberhasilan yang lazim: rata-rata waktu tempuh, delay, panjang antrean, waktu tunggu terlama (fairness).

---

## 2. Ringkasan temuan (versi singkat)

1. **Sensor:** radar, kamera + AI (YOLO), loop induktif, kamera termal, ultrasonic (cocok untuk maket, kurang cocok di luar ruangan).
2. **Algoritma:** dari yang paling sederhana ke kompleks: waktu tetap, kontrol teraktuasi, SOTL, **Max Pressure (MP)**, **fuzzy logic**, sistem adaptif koridor, lalu RL (riset).
3. **RL (PressLight, dll.)** bagus di simulasi dan riset, tetapi belum disarankan langsung di jalan. Paling berguna untuk menemukan aturan yang lalu diterjemahkan ke fuzzy/MP.
4. **LLM (LA-Light)** menarik untuk kejadian langka, tetapi tidak cocok di loop kendali waktu nyata (lambat, mahal, tidak deterministik, butuh internet). Yang layak dipinjam adalah **pola desainnya**.
5. **Arsitektur yang disarankan:** sistem pintar menjadi **lapisan saran** di atas kontroler lampu bersertifikat. Kontroler tetap memegang keselamatan.
6. **Tantangan khas Indonesia:** sepeda motor (menyelip, rapat, tidak disiplin lajur). Gunakan panjang antrean (meter), keterisian zona (%), dan bobot PCU, bukan sekadar jumlah kendaraan.
7. **Perangkat keras:** ESP32 cocok untuk maket dan node sensor sederhana. Untuk YOLO di lapangan butuh perangkat edge lebih kuat. Penyalaan lampu sungguhan jangan oleh ESP32.
8. **Dataset tidak ditanam di mikrokontroler.** Dataset hanya dipakai saat melatih model. Perangkat lapangan hanya memuat file model.
9. **Tahapan kerja:** survei, simulasi (digital twin di SUMO), shadow mode, pilot, operasi penuh.
10. **Instalasi nyata** menyangkut Dishub dan kepolisian. Tidak bisa dipasang sendiri.

---

## 3. Referensi GitHub dan paper

### 3.1 Yang sudah dipelajari

| Repo | Peran | Catatan |
|---|---|---|
| **RL_signals** | Daftar referensi (paper, dataset, benchmark) | Hanya README, poster PDF, dan gambar. Commit terakhir Februari 2020. Peta bidang RL untuk lampu lalu lintas dari grup Penn State (Zhenhui Li dan Hua Wei). |
| **CityFlow** | Simulator lalu lintas (C++ dengan binding Python) | Cepat dan multi-thread, cocok untuk benchmark RL. Versi 0.1, maintenance minim. Tidak punya model motor sub-lajur dan pejalan kaki yang memadai. |
| **PressLight** | Kode paper KDD'19 (agen RL di CityFlow) | README-nya sendiri menyebut repo "as-is". Tidak bisa langsung dijalankan (lihat 3.3). Pengembangan lanjutan pindah ke LibSignal dan CoLight. |
| **LA-Light** (Traffic-Alpha/LLM-Assisted-Light) | LLM + Max Pressure di SUMO untuk kejadian khusus | 107 bintang, lisensi Apache-2.0. Satu persimpangan. Dibahas di bagian 8. |
| **Ultralytics (YOLO)** | Model deteksi objek untuk kamera | 62,7 ribu bintang, lisensi **AGPL-3.0**. YOLO26 terbaru, YOLO27 "segera hadir". |
| **Eclipse SUMO** | Simulator lalu lintas mikroskopik | 4,3 ribu bintang, lisensi EPL-2.0, lebih dari 53 ribu commit. Buatan DLR (Jerman). |

### 3.2 Repo tambahan yang ditemukan

| Repo | Bintang | Update terakhir (menurut halaman topik GitHub) | Isi |
|---|---|---|---|
| LucasAlegre/sumo-rl | 1,1 ribu | 8 Mar 2026 | Lingkungan RL untuk lampu lalu lintas di SUMO (Gymnasium, PettingZoo). Titik awal RL paling populer. |
| DaRL-LibSignal/LibSignal | 184 | sekitar 7 bulan sebelum pengecekan | Pustaka benchmark RL (PyTorch), SUMO dan CityFlow. |
| Traffic-Alpha/LLM-Assisted-Light | 107 | 18 Sep 2026 (dokumen lain menyebut refactor 13 sampai 15 Okt 2026) | LA-Light. |
| Traffic-Alpha/VLMLight | 42 | 18 Sep 2026 | Kendali berbasis gambar dengan model bahasa-visual. |
| poudel-bibek/DeCoR | 4 | 18 Sep 2026 | RL di SUMO yang memperhitungkan pejalan kaki. |
| **kafle1/relay (R.E.L.A.Y.)** | 1 | tidak terlihat | Kamera + YOLO + Max Pressure, diuji di SUMO dengan lalu lintas dominan motor. **Paling mirip rencana kita.** |

Catatan: tanggal di halaman topik GitHub bisa tertinggal. Daftar ini mungkin belum lengkap karena pengurutan "terbaru di-update" sempat terkena batas akses. Tidak ada repo yang memenuhi sekaligus "bintang banyak" dan "di-update sebulan terakhir" pada pencarian ini.

### 3.3 Detail PressLight (paper KDD'19 dan kodenya)

**Gagasan:** menggabungkan RL dengan teori Max Pressure (Varaiya, 2013).

**Pressure satu gerakan** = kendaraan di lajur masuk dikurangi kendaraan di lajur keluar.

| Kasus | Lajur masuk | Lajur keluar | Pressure | Artinya |
|---|---|---|---|---|
| A (N→S) | 4 | 1 | 3 | Jalan hilir masih lega, beri hijau |
| B (N→S) | 2 | 4 | -2 | Jalan hilir penuh, percuma diberi hijau |

Max Pressure bersifat greedy: setiap saat nyalakan fase dengan pressure terbesar. Kelemahannya: asumsi antrean tanpa panjang fisik (tidak bisa meluber), dan hanya melihat kondisi sekarang.

**Desain PressLight menurut paper/poster:**
- Reward: pressure tiap persimpangan, diberi tanda negatif.
- State: fase saat ini, jumlah kendaraan di lajur masuk, dan jumlah kendaraan per segmen lajur masuk.
- Eksperimen bobot reward: pressure saja (w1=0, w2=1) memberi waktu tempuh terbaik (sekitar 150 detik). Fitur gambar justru memperburuk hasil.
- Koordinasi antar-persimpangan (*green wave*) muncul sendiri di jalan arteri.

**Hasil di data nyata (rata-rata waktu tempuh dalam detik, makin kecil makin baik; dari poster):**

| Data | FixedTime | MaxPressure | PressLight |
|---|---|---|---|
| Qingdao Rd., Jinan | 317.40 | 567.06 | 54.87 |
| Beaver Ave., State College | 336.29 | 222.90 | 92.00 |
| 8th Ave., NYC | 432.60 | 412.58 | 223.36 |
| 11th Ave., NYC | 368.84 | 224.54 | 140.82 |

**Implementasi di kode:**
- Persimpangan 4 arah (W, E, N, S); gerakan terkontrol: belok kiri dan lurus (belok kanan tidak diatur lampu). Total 8 gerakan.
- Aksi (mode "set"): memilih satu dari 4 fase: WT_ET (lurus barat-timur), NT_ST (lurus utara-selatan), WL_EL (belok kiri barat-timur), NL_SL (belok kiri utara-selatan).
- Keputusan tiap 10 detik (MIN_ACTION_TIME). Jika fase berganti, kuning 5 detik dipasang otomatis.
- State default: `cur_phase` (one-hot 8 gerakan) dan `lane_num_vehicle`.
- Agen DQN (Keras): 2 layer dense berukuran 20. Target = r/20 + 0.8 · max Q_bar. Target network diperbarui tiap 5 ronde. Epsilon mulai 0.8, dikali 0.95 tiap ronde, minimum 0.2. Memori 10.000 sampel, 1.000 diambil acak per ronde. Satu model per persimpangan (atau satu model bersama dengan `ONE_MODEL`).
- Alur per ronde (300 sampai 700 ronde): generator (simulasi paralel) → construct_sample (hitung reward) → updater (latih jaringan) → model_test (uji).

**Perbedaan kode dan paper:**
- Konfigurasi default memakai `pressure: 0`. Reward aktif justru jumlah kendaraan berhenti (`sum_num_vehicle_been_stopped_thres1: -0.25`). Agar benar-benar mengoptimalkan pressure, bobotnya harus diaktifkan (negatif).
- Pressure di kode memakai jumlah kendaraan menunggu (kecepatan di bawah 0.1 m/s) tanpa normalisasi kapasitas.
- State di kode tidak memakai segmen lajur.

**Kenapa tidak bisa langsung dijalankan:**
1. Engine berupa file `.so` khusus Linux x86 dengan Python 3.6 dan API lama.
2. Import Keras versi lama gagal di TensorFlow modern.
3. Hanya untuk jaringan grid (nama jalan wajib `road_x_y_dir`, panjang lajur ditulis langsung 300 m).
4. Pelatihan lambat (`predict` dipanggil satu per satu di dalam loop).

**Saran:** ambil konsepnya, jangan pakai repo ini sebagai dasar. Gunakan CityFlow versi pip atau SUMO dengan PyTorch, atau LibSignal.

### 3.4 Detail CityFlow

- Input: `config.json` (interval, seed, roadnetFile, flowFile, `rlTrafficLight`, saveReplay, laneChange), `roadnet.json` (graf jalan, fase lampu), `flow.json` (arus kendaraan).
- `set_tl_phase(inter_id, phase_idx)` hanya bekerja bila `rlTrafficLight: true`. Fase = indeks ke `lightphases[]`.
- Kendaraan dihitung "menunggu" bila kecepatan di bawah 0.1 m/s.
- Tidak ada antarmuka standar ala Gym. State, reward, dan logika kuning harus ditulis sendiri.

```python
import cityflow
eng = cityflow.Engine("config.json", thread_num=4)

for t in range(3600):
    if t % 10 == 0:                                   # keputusan tiap 10 detik
        q = eng.get_lane_waiting_vehicle_count()      # {lane_id: jumlah menunggu}
        n = eng.get_lane_vehicle_count()              # {lane_id: jumlah kendaraan}
        phase = agent.act(state_from(q, n))
        eng.set_tl_phase("intersection_1_1", phase)
    eng.next_step()

print(eng.get_average_travel_time())                  # metrik evaluasi standar
```

Fungsi penting: `get_lane_vehicle_count`, `get_lane_waiting_vehicle_count`, `get_lane_vehicles`, `get_vehicle_speed`, `get_average_travel_time`, `set_tl_phase`, `reset`, `snapshot/load`.

### 3.5 Dataset dan metrik standar

- Format CityFlow (`roadnet.json`, `flow.json`): Hangzhou 1x1 dan 4x4, sintetis 1x1 sampai 4x4, Manhattan (2510 persimpangan).
- Metrik acuan: average travel time. Baseline lazim: SOTL dan MaxPressure.
- Survei arXiv 1904.08117.

---

## 4. Algoritma dan metode yang tersedia

Dari yang paling sederhana ke yang paling kompleks:

| # | Metode | Ringkas | Butuh dataset? | Catatan |
|---|---|---|---|---|
| 1 | **Waktu tetap beberapa rencana** | Jadwal per jam (pagi/siang/sore) | Tidak | Paling dasar, kondisi sekarang |
| 2 | **Kontrol teraktuasi (gap-out)** | Hijau diperpanjang bila masih ada kendaraan datang, dipotong bila sepi | Tidak | Pesaing serius bagi metode pintar |
| 3 | **SOTL** | Lampu berganti bila antrean arah merah melewati ambang | Tidak | Baseline di banyak paper |
| 4 | **Webster** | Menghitung siklus dan pembagian hijau dari arus rata-rata | Tidak | Baseline waktu tetap yang "disetel benar" |
| 5 | **Max Pressure (MP)** | Pilih fase dengan pressure terbesar (selisih masuk dan keluar) | Tidak | Sederhana, ada bukti throughput, punya ide anti-meluber |
| 6 | **Fuzzy logic** | Aturan "kira-kira" (antrean panjang berarti hijau diperpanjang) | Tidak | Mudah dijelaskan dan diaudit, parameter bisa disetel otomatis di simulasi |
| 7 | **Sistem adaptif koridor** (kelas SCATS/SCOOT) | Mengoordinasikan banyak simpang | Tidak | Sudah matang secara komersial |
| 8 | **RL (DQN, PPO, dll.)** | Agen belajar dari simulasi | Ya (simulasi) | Riset, mahal, sulit diaudit untuk jalan sungguhan |
| 9 | **LLM (LA-Light)** | LLM memutuskan di atas saran MP untuk kejadian khusus | Tidak (API) | Tidak cocok di loop waktu nyata |

**Pembagian peran yang disarankan:** RL dipakai di simulasi untuk menemukan aturan, lalu aturannya diterjemahkan jadi fuzzy atau MP untuk dipasang di lapangan.

### 4.1 Rancangan fuzzy untuk kondisi nyata

**Input (per kelompok fase):**

| Input | Sumber | Himpunan fuzzy |
|---|---|---|
| Antrean_hijau (m) | Zona antrean arah hijau | Pendek / Sedang / Panjang |
| Antrean_merah (m) | Antrean terpanjang arah merah | Pendek / Sedang / Panjang |
| Kedatangan (kend/menit) | Zona depan arah hijau | Jarang / Sedang / Padat |
| Okupansi_hilir (%) | Lajur keluar arah hijau | Lega / Padat / Macet |

**Output:** perpanjang hijau sekian detik, atau akhiri fase sekarang.

**Contoh aturan:**

```
R1: IF Antrean_hijau Panjang AND Antrean_merah Pendek  THEN perpanjang Panjang
R2: IF Antrean_hijau Pendek  AND Kedatangan Jarang     THEN akhiri fase      (gap-out cerdas)
R3: IF Antrean_merah Panjang AND Antrean_hijau Sedang  THEN perpanjang Pendek
R4: IF Okupansi_hilir Macet                            THEN akhiri fase      (anti-meluber, ide pressure)
R5: IF Antrean_hijau Panjang AND Okupansi_hilir Padat  THEN perpanjang Pendek
```

R4 adalah warisan terpenting dari Max Pressure: jangan memberi hijau ke arah yang jalan keluarnya sudah macet, karena hanya mengunci persimpangan (gridlock).

**Batas keras (dipegang kontroler, bukan fuzzy):**

| Parameter | Cara menentukan |
|---|---|
| Hijau minimum | Waktu menyeberang pejalan kaki dan start-up antrean |
| Hijau maksimum | Supaya arah lain tidak menunggu terlalu lama (mis. 60 sampai 90 detik) |
| Kuning dan all-red | Dihitung dari geometri dan kecepatan (waktu mengosongkan persimpangan) |
| Siklus maksimum | Mis. 120 sampai 150 detik |

---

## 5. Sensor

| Sensor | Kelebihan | Kekurangan | Catatan |
|---|---|---|---|
| **Loop induktif** | Standar lama, sangat andal | Membongkar jalan, motor kecil sulit terdeteksi | |
| **Radar (FMCW)** | Tahan hujan dan gelap | Motor rapat bisa terhitung satu objek | Bagus untuk zona antrean dan stop line |
| **Kamera + YOLO** | Membedakan motor/mobil/bus, menghitung antrean | Silau, hujan lebat, malam, butuh komputasi | Bobot PCU bisa diterapkan |
| **Kamera termal** | Bagus malam dan cuaca buruk | Mahal | |
| **Ultrasonic** | Murah | Terpengaruh suhu, angin, hujan di luar ruangan | **Cocok untuk maket** |

**Praktik umum:** gabungkan dua jenis sensor (mis. kamera dan radar) supaya ada cadangan.

**Zona radar/detektor yang dirancang per kaki simpang:**
- Zona stop line: ada kendaraan atau okupansi.
- Zona antrean: panjang antrean (m).
- Zona depan: arus datang (kendaraan/menit, kecepatan).
- Lajur keluar: okupansi hilir untuk mendeteksi antrean meluber.

**Catatan akurasi:** radar/kamera wajib diuji terhadap rekaman video di lokasi sebelum dipercaya. Jangan mengandalkan spesifikasi brosur.

---

## 6. Fitur sistem yang sebaiknya ada

**Fitur inti**
- Pengukuran antrean (meter) dan okupansi zona (%).
- Pemilihan fase dan perpanjangan atau pemotongan hijau (fuzzy atau MP).
- Aturan anti-meluber (cek jalan keluar sebelum memberi hijau).
- Bobot PCU/smp untuk campuran motor, mobil, angkot, dan bus.

**Fitur keselamatan (di kontroler)**
- Hijau minimum dan maksimum, kuning, dan all-red.
- Pemantau konflik (perangkat keras) agar dua arah yang bertabrakan tidak hijau bersamaan.
- Fase pejalan kaki dan batas tunggu maksimum.
- Pencegahan arah yang tidak pernah kebagian hijau (anti-starvation).
- Rencana cadangan waktu tetap per jam.

**Fitur keandalan**
- Validasi data sensor (deteksi data hilang, macet, atau tidak masuk akal).
- Penurunan bertahap (graceful degradation) ke aturan yang lebih sederhana.
- Watchdog dan log keputusan.

**Fitur tambahan**
- Prioritas ambulans/kendaraan darurat (butuh sumber deteksi nyata, lihat 8.3).
- Koordinasi antar-simpang (green wave) dengan menghitung antrean hilir.
- Pusat pemantauan: alarm, log, kendali jarak jauh.

### 6.1 Penurunan bertahap saat sensor bermasalah

| Gejala | Kemungkinan | Tindakan |
|---|---|---|
| Data tidak masuk lebih dari X detik | Kabel atau radar mati | Turun level |
| Okupansi tetap 100% terus-menerus | Sensor tertutup atau rusak | Abaikan sensor itu |
| Nilai tidak berubah sama sekali | Sensor macet | Abaikan |
| Tidak masuk akal (antrean 300 m di kaki simpang 80 m) | Salah kalibrasi | Alarm |

```
Fuzzy penuh  →  (1 sensor bermasalah)  fuzzy tanpa input itu
             →  (banyak bermasalah)    aktuasi sederhana dari sensor stop line
             →  (semua gagal)          rencana waktu tetap per jam
```

**Prinsip dari LA-Light yang wajib dipakai:** "sensor rusak ≠ nol". Input dari sensor rusak jangan dibaca "antrean pendek". Aturan yang memakai input itu dinonaktifkan atau diganti data historis.

---

## 7. Arsitektur

### 7.1 Arsitektur lampu lalu lintas yang ada sekarang *(pengetahuan umum, perlu dicek ke sumber lokal)*

| Bagian | Fungsi |
|---|---|
| Lampu sinyal | LED merah, kuning, hijau di tiang, plus lampu pejalan kaki di beberapa simpang |
| Kontroler lampu | "Otak" di kabinet. Menjalankan jadwal dan urutan fase, menjaga keselamatan lewat pemantau konflik, mode kuning berkedip saat gangguan |
| Detektor (opsional) | Loop induktif, kamera, atau radar. Hanya di simpang teraktuasi/adaptif |
| Komunikasi | Kabel, serat optik, atau seluler ke pusat kendali |
| Pusat kendali (ATCS) | Server dan layar di Dishub untuk memantau banyak simpang, mengubah rencana waktu, koordinasi, terhubung ke CCTV |
| Catu daya | PLN dengan baterai/UPS, di beberapa lokasi panel surya |

**Tiga tingkatan:**
1. Berdiri sendiri dengan timer (paling banyak, kondisi yang disebut Pak Fahmi).
2. Terkoordinasi (sinkron antar-simpang, tetap berbasis jadwal).
3. Adaptif lewat ATCS (ada detektor dan pusat kendali).

### 7.2 Arsitektur yang diusulkan (lapangan)

```
┌───────────────────────── LAPANGAN ─────────────────────────┐
│  Sensor per kaki simpang (radar/kamera, tiang ±5–7 m)       │
│   ├─ zona stop line  : ada kendaraan / okupansi             │
│   ├─ zona antrean    : panjang antrean (m)                  │
│   ├─ zona depan      : arus datang (kend/menit, kecepatan)  │
│   └─ lajur KELUAR    : okupansi hilir → deteksi meluber     │
└──────────────┬──────────────────────────────────────────────┘
               │ Ethernet / RS-485
┌──────────────▼───────────────┐
│  EDGE CONTROLLER             │  ← fuzzy/MP (dan YOLO bila kamera) jalan di sini
│  1. validasi data sensor     │
│  2. fuzzy/MP → saran         │
│  3. watchdog & log           │
└──────────────┬───────────────┘
               │ perintah terbatas: tahan fase / akhiri fase / ganti rencana
┌──────────────▼───────────────────────────────┐
│  KONTROLER LAMPU (kabinet, bersertifikat)    │  ← pemegang keputusan akhir
│  • hijau min/maks, kuning, all-red           │
│  • fase pejalan kaki                         │
│  • pemantau konflik (hardware)               │
│  • cadangan: rencana waktu tetap per jam     │
└──────────────┬───────────────────────────────┘
               │
          Lampu APILL          + Pusat pemantauan (log, alarm, remote)
```

**Prinsip utama:** bila edge controller mati atau datanya ngawur, kontroler lampu tetap berjalan dengan rencana waktu tetap. Kegagalan sistem pintar tidak boleh menyebabkan kecelakaan.

**Hal yang perlu dicari tahu:** apakah kontroler yang dipakai di lokasi target mendukung masukan dari luar (menentukan cara sistem terhubung).

### 7.3 Alur satu keputusan

```
Sensor → angka (antrean m, okupansi %, kedatangan) → validasi
      → fuzzy/MP hitung saran → kontroler cek batas keras
      → lampu berubah → log keputusan
      → (ulang tiap beberapa detik)
```

### 7.4 Arsitektur versi maket (tugas)

```
Sensor ultrasonic (per lajur)  →  ESP32  →  logika fuzzy/MP  →  LED merah-kuning-hijau
                                    │
                                    └─ bila sensor tidak valid → fallback jadwal tetap
```

- Ultrasonic memainkan peran radar, ESP32 memainkan peran edge controller.
- Uji ketahanan yang mudah dipamerkan: cabut kabel sensor dan tunjukkan lampu kembali ke jadwal tetap.
- Versi kamera untuk maket: kamera USB ke laptop atau Raspberry Pi yang menjalankan YOLO, lalu hasil hitungan dikirim ke ESP32 lewat UART. Ini lebih mirip arsitektur lapangan.
- ESP32-CAM sudut pandangnya sempit (sekitar 65°, perlu dicek) dan resolusinya rendah. Bila dipakai di maket, pasang di tempat tinggi supaya seluruh persimpangan mini masuk gambar.

---

## 8. Pelajaran dari LA-Light (LLM + Max Pressure)

**Ide:** algoritma MP memberi saran, LLM memutuskan apakah diikuti atau disesuaikan terutama untuk kejadian khusus. Prioritas di system prompt: (1) kendaraan darurat, (2) kecelakaan, (3) sensor rusak, (4) lalu lintas biasa (umumnya ikuti MP).

**Alur:** snapshot (fase, okupansi per gerakan, situasi khusus, saran MP) → LLM (boleh memanggil tool, maksimal 2 putaran) → jawaban JSON `{"decision": n, "explanation": "..."}` → bila tidak valid, fallback ke MP → fase dijalankan 5 detik.

### 8.1 Temuan penting dari kodenya
1. "MP" di sana bukan Max Pressure sungguhan: hanya menjumlahkan okupansi lajur masuk, tanpa mengurangi lajur keluar.
2. Ambulans dikenali dari **nama ID kendaraan** di simulasi. Tidak mungkin di dunia nyata.
3. Simulasi berhenti menunggu LLM, jadi latensi tidak dihitung dalam hasil.
4. Dokumentasi sebagian usang, dan bagian RL sudah dibuang dari repo.

### 8.2 Kenapa LLM tidak cocok di loop kendali
- Lambat (beberapa detik, bisa timeout).
- Mahal (satu panggilan per 5 detik berarti sekitar 17.000 panggilan per hari per persimpangan).
- Butuh internet.
- Tidak deterministik dan bisa berhalusinasi, sulit diaudit untuk sistem keselamatan.
- LLM hanya menghasilkan teks (keputusan dan penjelasan singkat di log), bukan suara.

### 8.3 Pola yang layak dipinjam (tanpa LLM)
1. **Pakar dan supervisor:** kontroler dasar deterministik untuk kondisi normal, lapisan aturan terpisah untuk kejadian khusus.
2. **Sensor rusak ≠ nol.**
3. **Antarmuka sumber data abstrak** (`TrafficStateProvider`) agar logika sama berjalan di simulasi dan lapangan.
4. **Skenario kejadian dalam YAML** (kecelakaan, ambulans, sensor rusak) sebagai test suite regresi.
5. **Log keputusan JSONL** (sumber keputusan, penjelasan, selisih dari baseline) untuk audit.
6. **Fallback berlapis.**

### 8.4 Tempat LLM masuk akal
Di luar loop kendali dengan ritme lambat: asisten operator di pusat pemantauan, analisis insiden dari log, bantuan menyusun konfigurasi atau skenario uji.

### 8.5 Prioritas ambulans
Radar saja tidak cukup. Perlu sumber deteksi nyata: transponder/GPS dari armada ambulans (V2I/preemption), deteksi sirene, atau kamera. Kandidat fitur tambahan.

---

## 9. Kamera dan YOLO

**YOLO (Ultralytics):**
- Tugas: deteksi objek, segmentasi, estimasi kedalaman, klasifikasi, pose, OBB, dan pelacakan antar-frame (untuk menghitung kendaraan yang lewat).
- Ukuran model: n, s, m, l, x. YOLO26n sekitar 2,4 juta parameter, sekitar 39 ms per gambar di CPU (tabel Ultralytics, di server Amazon).
- Pemakaian: `pip install ultralytics`, lalu model bisa dilatih ulang dengan data sendiri dan diekspor (mis. ONNX).
- **Lisensi AGPL-3.0:** untuk produk perusahaan yang tertutup perlu Enterprise License berbayar atau konsultasi legal. Untuk riset dan prototipe tidak masalah.

**Dataset vs model (penting):**
- **Fase latihan (training):** dataset dipakai di laptop atau server untuk melatih model. Dilakukan sekali atau sesekali.
- **Fase pemakaian (inference):** hasil latihan berupa satu file model kecil dipasang di perangkat lapangan. Perangkat menerima gambar, menjalankan model, mengeluarkan hasil (mis. "7 motor di lajur kiri"). Dataset tidak dibuka lagi.
- Konsekuensi: sistem **tidak butuh Wi-Fi atau internet untuk berjalan**. Pengolahan di tempat (edge computing) membuat lampu tetap bekerja walau internet putus.
- Fuzzy dan Max Pressure sama sekali tidak butuh dataset.

**Pengiriman gambar kamera (tanpa Wi-Fi):**

| Cara | Cocok untuk | Catatan |
|---|---|---|
| Kamera IP + Ethernet (PoE) | Standar persimpangan | Satu kabel untuk data dan listrik, sekitar 100 m per segmen, video via RTSP ke perangkat edge |
| Serat optik | Jarak jauh atau banyak gangguan listrik | Tahan petir dan interferensi, lebih mahal |
| Kamera analog/AHD (koaksial) | Memakai instalasi CCTV lama | Murah dan jauh, kualitas lebih rendah, butuh konverter |
| Kabel langsung (USB/MIPI CSI) | Kamera menempel pada edge | Jarak pendek |
| Seluler 4G/5G | Cadangan atau lokasi tanpa kabel | Boros kuota dan latensi tidak stabil, hanya untuk data ringan |

**Cara terbaik:** pasang perangkat edge dekat kamera, jalankan YOLO di tempat, kirim hanya angka hasilnya (mis. "lajur A: 7 PCU") lewat RS-485, Ethernet, atau seluler.

```
Kamera → (kabel PoE) → perangkat edge dengan YOLO → angka antrean → fuzzy/MP → kontroler lampu
```

**Kemungkinan alur dari R.E.L.A.Y.** (klaim README penulisnya, belum diverifikasi): satu model YOLO membaca kamera tetap dan menghasilkan jumlah kendaraan per arah dan per kelas dengan bobot PCU. Zona pendekatan dan lajur dikalibrasi otomatis lalu ditinjau manusia. Kendali memakai Max Pressure berbobot antrean dengan batas keselamatan. Hasil README: delay turun 28 sampai 44% dibanding timer Webster yang disetel baik dan lebih baik di 72 skenario uji; klaim itu tidak boleh dikutip sebelum diverifikasi. Penulisnya sendiri mencatat keterbatasan: motor yang sangat padat masih sulit dihitung.

---

## 10. Simulasi (digital twin)

**SUMO** (rekomendasi untuk tahap simulasi di proyek nyata):
- Mikroskopik, kontinu, mendukung pejalan kaki dan multimoda, alat bantu pembuatan skenario lengkap.
- Dari pengetahuan sebelumnya *(belum diverifikasi di halaman repo)*: punya model sub-lajur untuk motor yang menyelip, detektor bawaan (E2 lane area detector) yang mirip keluaran radar, dan antarmuka kontrol dari Python (TraCI).
- Cara mulai: unduh dari situs resminya, coba folder `docs/tutorial` dan `examples`.

**CityFlow:** unggul untuk benchmark RL yang cepat, tetapi tidak punya model motor sub-lajur dan pejalan kaki yang memadai. Konverter SUMO ke CityFlow tersedia bila ingin membandingkan dengan RL.

**Fungsi simulasi:**
- Membandingkan timer, MP, fuzzy, dan RL pada lalu lintas campuran motor.
- Menyetel parameter fuzzy otomatis (algoritma genetika atau Bayesian optimization).
- Menguji skenario kejadian (kecelakaan, ambulans, sensor rusak).

---

## 11. Tantangan khas Indonesia: sepeda motor

| Masalah | Akibatnya |
|---|---|
| Motor tidak disiplin lajur, menyelip, menumpuk di depan (ruang henti khusus) | Pengukuran per lajur tidak akurat |
| Motor kecil dan rapat | Radar atau kamera bisa menghitung beberapa motor sebagai satu objek, atau melewatkannya |
| Campuran mobil, motor, angkot, bus | "Jumlah kendaraan" tidak mencerminkan beban |

**Penyesuaian:**
- Ukur **panjang antrean (m)** dan **okupansi zona (%)**, bukan jumlah kendaraan.
- Bila perlu satuan arus, gunakan smp/PCU sesuai pedoman kapasitas jalan Indonesia (PKJI 2023 sebagai pengganti MKJI 1997) *(perlu dicek)*.
- Uji akurasi sensor terhadap video lokasi.

---

## 12. Komponen dan perangkat keras

### 12.1 Tiga lapis (pisahkan tugasnya)

| Lapisan | Tugas | Pilihan yang masuk akal *(setahu saya, perlu dicek datasheet dan ketersediaan)* |
|---|---|---|
| **Kontroler lampu** | Menyalakan lampu, aturan keselamatan | Kontroler lalu lintas komersial bersertifikat, atau PLC industri (Siemens, Omron, Schneider, Mitsubishi) |
| **Edge** | Menjalankan YOLO dan fuzzy/MP | PC industri, NVIDIA Jetson, Raspberry Pi/Compute Module versi industri, papan Rockchip RK3588, kadang dengan akselerator AI (Hailo, Coral) |
| **Node sensor sederhana** | Membaca radar atau sensor lain, mengirim data | MCU kelas industri seperti STM32 (varian suhu -40 sampai 105 °C ke atas), atau ESP32 dengan syarat di bawah |

### 12.2 Soal ESP32
- Cocok untuk **maket dan purwarupa**.
- Untuk **node sensor di lapangan** bisa, bila memakai PCB sendiri, catu daya industri, watchdog, dan komunikasi kabel.
- **Jangan** dipakai menyalakan lampu sungguhan. Itu tugas kontroler bersertifikat.
- Kekhawatiran ketahanan ada pada papan pengembangan konsumen, kestabilan Wi-Fi, brownout, dan keausan flash bila listrik tidak stabil.
- YOLO tidak cocok dijalankan di ESP32 biasa.

### 12.3 Syarat ketahanan lapangan
- Rentang suhu industri dan perlindungan panas/hujan tropis.
- Watchdog perangkat keras.
- Catu daya bersih dengan perlindungan lonjakan, UPS.
- Komunikasi kabel (Ethernet atau RS-485), bukan Wi-Fi biasa.
- PCB dengan pelapis anti-lembap, kabinet tertutup berventilasi.
- Antisipasi vandalisme dan akses pemeliharaan.

### 12.4 Daftar komponen per versi

**Maket (tugas):**
- ESP32 (kontroler maket).
- Sensor ultrasonic per lajur (mis. HC-SR04).
- LED merah/kuning/hijau per arah (dengan resistor).
- Buzzer atau modul suara bila ingin indikator sensor rusak.
- Catu daya, kabel, papan maket.
- Opsional: kamera USB + laptop/Raspberry Pi untuk uji YOLO.

**Lapangan (uji dan produksi):**
- Kamera IP PoE dan/atau radar lalu lintas.
- Perangkat edge (Jetson/PC industri) di kabinet.
- Switch PoE, kabel Ethernet/RS-485 atau serat optik.
- Kontroler lampu bersertifikat (yang sudah ada atau baru).
- UPS/baterai, perlindungan petir, kabinet tahan cuaca.
- Pusat pemantauan (server, dasbor, penyimpanan log).

---

## 13. Tahapan pelaksanaan

| Tahap | Kegiatan | Keluaran |
|---|---|---|
| 0. Survei | Geometri, jumlah lajur, fase eksisting, survei arus belok per 15 menit (jam sibuk dan sepi), pejalan kaki, rekam video | Data dasar dan kinerja awal (delay, antrean, waktu tempuh) |
| 1. Digital twin | Model simulasi (SUMO), kalibrasi dengan data survei, tiru zona sensor, setel parameter fuzzy otomatis | Fuzzy terbukti lebih baik dari rencana eksisting di simulasi |
| 2. Shadow mode | Pasang sensor dan edge. Fuzzy menghitung saran tetapi tidak mengendalikan lampu. Bandingkan data sensor dengan video | Akurasi sensor terverifikasi, saran fuzzy masuk akal |
| 3. Pilot | Kendalikan lampu di jam sepi, diawasi operator, cadangan siap | Bukti di lapangan |
| 4. Operasi | Penuh, dengan pemantauan KPI | Perbandingan kinerja sebelum dan sesudah |

**Kaitan maket dengan tahapan:** maket (ESP32 + ultrasonic) adalah purwarupa dari tahap 2 sampai 3 pada skala kecil, untuk membuktikan logika, mekanisme fallback, dan penanganan sensor rusak.

---

## 14. Ekspektasi yang realistis

- Untuk **satu persimpangan**, kontrol teraktuasi biasa yang disetel baik dengan sensor di stop line sudah memberi sebagian besar manfaat. Keunggulan fuzzy biasanya moderat dan paling terasa saat volume berfluktuasi.
- Manfaat besar muncul di **koridor** (beberapa simpang berurutan) lewat aturan anti-meluber dan koordinasi.
- Sistem adaptif komersial matang sudah ada (SCATS, SCOOT). Solusi buatan sendiri perlu alasan jelas: lebih murah, lebih sesuai lalu lintas motor, atau bisa diaudit.
- **RL langsung di jalan sungguhan sebaiknya jangan dulu.** Fuzzy lebih mudah dijelaskan ke Dishub dan diaudit.

---

## 15. Regulasi, lisensi, dan hal yang harus dicek

**Regulasi *(dari ingatan, perlu dicek ulang karena pengecekan web sempat gagal)*:**
- Lampu lalu lintas adalah infrastruktur publik yang menyangkut keselamatan. Pemiliknya Dishub (kota, provinsi, atau pusat, tergantung status jalan), dan kepolisian ikut terlibat.
- Dasar hukum yang disebut: UU 22/2009 tentang Lalu Lintas dan Angkutan Jalan, dan aturan APILL (setahu saya Permenhub PM 49/2014).
- Pedoman kapasitas jalan: PKJI 2023 (pengganti MKJI 1997).

**Lisensi:**
| Perangkat lunak | Lisensi | Catatan |
|---|---|---|
| Ultralytics YOLO | AGPL-3.0 | Produk tertutup perlu Enterprise License atau legal review |
| R.E.L.A.Y. | AGPL-3.0 | Mewarisi dari YOLO |
| Eclipse SUMO | EPL-2.0 | Lebih longgar untuk lingkungan perusahaan |
| LA-Light | Apache-2.0 | |

**Pertanyaan terbuka yang perlu dijawab (menentukan desain):**
1. Satu persimpangan atau koridor?
2. Sudah ada kontroler/ATCS eksisting, dan apakah sudah bekerja sama dengan Dishub? Apakah kontrolernya menerima masukan dari luar?
3. Peran: peneliti/kampus, vendor, atau dari instansi?
4. Lokasi target dan jenis lalu lintasnya (seberapa dominan motor).
5. Tenggat dan bentuk laporan yang diharapkan Pak Fahmi.
6. Status lisensi YOLO untuk produk perusahaan.

---

## 16. Langkah berikutnya yang disarankan

1. Pasang SUMO dan jalankan satu contoh persimpangan dari folder tutorial.
2. Coba YOLO di laptop dengan video lalu lintas jalan lokal untuk melihat seberapa baik ia menghitung motor.
3. Pelajari repo R.E.L.A.Y. sebagai acuan arsitektur kamera + YOLO + Max Pressure (perhatikan lisensi dan statusnya yang masih prototipe).
4. Buat maket ESP32 + ultrasonic dengan fuzzy atau MP sederhana, lengkap dengan fallback saat sensor tidak valid.
5. Bandingkan timer, MP, dan fuzzy di SUMO, lalu pilih sensor sesuai kebutuhan akurasi dan biaya.
6. Catat hasil dan bawa ke diskusi tim.

---

## 17. Daftar sumber

- RL_signals (daftar referensi RL lampu lalu lintas)
- CityFlow, PressLight (kode paper KDD'19 dan poster)
- LA-Light: https://github.com/Traffic-Alpha/LLM-Assisted-Light (paper arXiv 2403.08337)
- Ultralytics: https://github.com/ultralytics/ultralytics
- Eclipse SUMO: https://github.com/eclipse-sumo/sumo (dokumentasi: https://sumo.dlr.de/docs)
- sumo-rl: https://github.com/LucasAlegre/sumo-rl
- LibSignal: https://github.com/DaRL-LibSignal/LibSignal (paper arXiv 2211.10649)
- R.E.L.A.Y.: https://github.com/kafle1/relay
- Survei RL lampu lalu lintas: arXiv 1904.08117
