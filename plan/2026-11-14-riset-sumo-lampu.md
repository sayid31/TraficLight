# Riset SUMO: algoritma lampu, kebutuhan akurasi sensor, perbandingan detektor

Status: dikerjakan
Tanggal plan: 2026-11-14
Terakhir diperbarui: 2026-11-17 (penyetelan tahap 1 `setel_mp` dan tahap 2 `setel_hibrida` selesai, dijalankan
pengguna; varian MP (c) dipilih pengguna; `macet_per_kaki=False` dan D1–D9 plan diskusi disetujui pengguna 17 Nov;
D2 isi zona setara kamera + D3 preset setel teraktuasi: kode + tes selesai, menunggu dijalankan pengguna)


| Target | Isi                                                                                                       | Prioritas                  | Status     |
| ------ | --------------------------------------------------------------------------------------------------------- | -------------------------- | ---------- |
| A      | Algoritma hijau/merah: waktu tetap, teraktuasi, Max Pressure, hibrida (K9); fuzzy bila sempat; RL dibuang | wajib (fuzzy: bila sempat) | dikerjakan: 4 algoritma + pelari + uji singkat selesai; K20/K23 dibuat; penyetelan tahap 1 (`setel_mp`) selesai 17 Nov, (c) terbaik dan dipilih pengguna 17 Nov; tahap 2 (`setel_hibrida`) dengan (c) selesai 17 Nov (`macet_per_kaki=False` disetujui pengguna 17 Nov, D4); D1–D9 disetujui 17 Nov; D2 (isi zona setara kamera) + D3 (setel teraktuasi) kode + tes selesai 17 Nov, menunggu `setel_mp_d2` dan `setel_teraktuasi` dijalankan pengguna, lalu A penuh |
| B      | Kebutuhan akurasi sensor: ideal vs tidak sempurna (motor kurang hitung, antrean berderau)                 | wajib                      | rencana (model galat dan pelari sudah siap) |
| C      | Perbandingan kasar model deteksi pada 20 frame validasi, zona antrean, kunci jawaban hitungan (K2, K14)   | sebaiknya                  | dikerjakan: model sudah dijalankan; menunggu hitungan 20 gambar (K14) |
| L      | Laporan perbandingan                                                                                      | wajib                      | rencana    |


Cara membaca: K1–K23 sudah diputuskan (K18–K23 pada 16 Nov). Tahap 1 penyetelan selesai (17 Nov): varian MP (c)
`satuan=isi_persen` satu-satunya yang lebih baik dari waktu tetap di ketiga permintaan (tabel di "Hasil", K23); (c)
dipilih pengguna 17 Nov. Tahap 2 `setel_hibrida` (dengan (c)) selesai 17 Nov, dijalankan pengguna (tabel di "Hasil",
K19). `macet_per_kaki=False` disetujui pengguna 17 Nov (D4).
Plan diskusi `plan/2026-11-17-arah-model-algoritma.md` (ide leader) mengubah urutan sebelum A penuh.
**Langkah berikut:** pengguna menjalankan `--preset setel_mp_d2` dan `--preset setel_teraktuasi` (±35 menit, 4 proses;
kode D2/D3 selesai 17 Nov), lalu pilih celah teraktuasi, lalu A penuh. Daftar tugas pengguna ada di plan diskusi itu.
**Hitungan 20 gambar (K14) masih ditunggu.**

Catatan dari pertanyaan sebelumnya (ringkas):

- **Fuzzy vs MP:** Max Pressure diprioritaskan, bukan fuzzy: punya dasar teori, parameternya sedikit, tidak bergantung
selera perancang. Sejak K9, fuzzy turun ke "bila sempat". Pengguna: "OKEH".
- **Sensor apa:** "sensor" = sumber data yang dibaca algoritma lampu (di dunia nyata kamera + YOLO + `QueueMeter`). Di
SUMO ditiru detektor bawaan: E2 (area, setara zona "antrean timur") dan E1 (titik di garis henti, setara garis "timur").
- **Target C sehari:** setuju, semua model dipakai jadi (bobot COCO) tanpa melatih, ±setengah–satu hari. Versi
Apache-2.0 (RT-DETR Hugging Face, RF-DETR) lebih aman untuk produk dari AGPL.

## Tujuan

Dalam 5 hari (14–18 Nov 2026) menjawab tiga pertanyaan:

- **Arah baru (disetujui 14 Nov, K1):** MVP = logika penentuan merah/hijau sesuai kondisi; deteksi kamera pendukung.
- **A.** Algoritma lampu mana yang paling cocok untuk satu simpang 4 kaki: waktu tetap, teraktuasi, Max Pressure,
hibrida (waktu tetap saat normal, Max Pressure saat macet; K9); fuzzy bila sempat. RL dibuang.
- **B.** Seberapa akurat sensor harus agar algoritma adaptif masih lebih baik dari waktu tetap: sensor ideal vs sensor
dengan motor kurang hitung dan antrean berderau (sensor mati jadi fitur lanjutan, K7).
- **C.** Perbandingan kasar model deteksi (YOLO26 n dan s, RT-DETR, RF-DETR bila sempat, beserta varian potong/perbesar
dan tiling) pada frame zona antrean: model mana yang paling banyak menangkap kendaraan dengan benar, terutama motor.

Masukan per kaki yang diminta pengguna: antrean arah hijau dan merah, keluar per detik, masuk per menit, waktu tunggu
terlama, isi jalan keluar, fase dan lama hijau berjalan (lihat "Keputusan hasil diskusi").

## Konteks

- Pipeline YOLO jalan (yolo26s, `--conf 0.1`, `bytetrack_padat.yaml`), 91 tes lulus. YOLO hanya menangkap ±1/3 motor di
antrean padat. `QueueMeter` (metode jalan kosong) ada tetapi belum divalidasi (MVP Tugas D).
- `asset/videoCoba.mp4` hanya **satu** kaki (zona "antrean timur", garis henti "timur"), ±21 menit; bagian uji
880,8–1258,2 s tidak boleh dipakai menyetel. Tiga kaki lain tanpa data. Video hanya contoh; simpang nyata untuk produk
belum ditentukan (K3).
- 20 frame validasi (710,6–870,6 s; 14 padat, 6 sepi-sedang) di `asset/dataset/cvat_latih`, belum dilabel kotak
(pelabelan kotak ditunda, K2).
- Di plan ini "keluar" = melintasi garis henti dari sisi antrean ke persimpangan (label garis di kode masih arti lama).
- SUMO 1.28.0 terpasang di Windows; kecocokan TraCI/libsumo dengan Python 3.14 **belum dicek** (langkah 1).
- K1 disetujui pengguna 14 Nov 2026: CLAUDE.md sudah diperbarui (plan aktif = plan ini, kode lampu di `sumo/`), dan
plan MVP deteksi lama berstatus "ditunda".

## Keputusan yang dibutuhkan

K1–K17 sudah diputuskan (14 Nov 2026). K18–K23 diputuskan 16 Nov 2026 (pengguna setuju semua saran); daftarnya di
akhir bagian ini.

### K1. Ruang lingkup folder

- Keputusan: MVP baru = logika penentuan merah/hijau sesuai kondisi. Plan MVP deteksi lama "ditunda" (hasil Tugas A
disimpan). CLAUDE.md diubah. Kode lampu di `sumo/` di root. Hasil SUMO tetap simulasi; klaim produk butuh uji nyata.
- Status: diputuskan (14 Nov 2026)

### K2. Prioritas waktu terhadap MVP

- Keputusan: pelabelan kotak di CVAT ditunda. Target C memakai hitungan jumlah per jenis oleh pengguna di 20 gambar
(K14).
- Tanggapan Claude (putaran 4): Ada beberapa solusi lain, tetapi tidak ada yang bisa menggantikan kebenaran dari
manusia untuk kamera ini:
  1. Kunci jawaban otomatis dari model besar, gabungan beberapa model, atau deteksi per potongan gambar (tiling/SAHI):
  bukan kebenaran. Model yang mirip akan tampak bagus, dan motor padat yang sama-sama terlewat tidak ketahuan.
  2. Model bahasa-visual (VLM) disuruh menghitung: masih lemah menghitung banyak objek kecil yang padat.
  3. Hitung-bantu (model membuat draf, manusia mengoreksi): lebih cepat, tetapi penghitung cenderung ikut draf.
  4. Dataset publik berlabel lalu lintas Indonesia/Asia: sudut kamera beda, tidak menjawab kamera ini.
  Jadi hitungan manusia di 20 gambar (±30–60 menit) adalah cara termurah yang tetap jujur. Deteksi per potongan
  (tiling) tetap diuji sebagai salah satu varian model di target C.
- Status: diputuskan (14 Nov 2026)

### K3. Jumlah lajur per kaki dan pola fase

- Keputusan: simpang umum kota: 4 kaki, tiap kaki 2 lajur masuk + 2 lajur keluar, lebar lajur ±3,5 m, kaki 500 m, fase
bergiliran per kaki (Utara → Timur → Selatan → Barat). Asumsi, ditulis di laporan.
- Tanggapan Claude (putaran 4): "Jaringan" di SUMO = peta jalan digital yang digambar di komputer: letak jalan,
panjangnya, jumlah lajur, lajur mana boleh belok ke mana, dan letak lampu. Bukan jaringan internet. Bila simpang nyata
sudah dipilih, peta ini diganti (bisa diambil dari OpenStreetMap), sedangkan kode algoritma lampu tetap sama.
- Status: diputuskan (14 Nov 2026)

### K4. Belok kiri langsung saat merah

- Keputusan: dua skenario: utama "belok kiri ikut lampu" (UU 22/2009 Pasal 112 ayat 3, isi dari ingatan, belum dicek),
varian "belok kiri jalan terus". Diatur di konfigurasi simpang.
- Status: diputuskan (14 Nov 2026)

### K5. Porsi motor dalam permintaan

- Keputusan: komposisi utama motor 84%, mobil 12%, truk 3,6%, bus 0,5% (data populasi kendaraan, dinormalkan ke 100%);
uji kepekaan motor 70%; komposisi dari video (K13) sebagai pembanding. **Sumber data menyusul dari pengguna.**
- Status: diputuskan (14 Nov 2026; sumber menyusul)

### K6. Panjang zona kamera dalam meter = panjang detektor E2

- Keputusan: worker memperkirakan panjang zona kamera contoh dari jumlah mobil berbaris di 1 frame bagian latih
(±6,5 m per mobil), ditandai asumsi; ditambah varian "kamera ideal" 200 m.
- Status: diputuskan (14 Nov 2026)

### K7. Perilaku cadangan saat sensor "tidak diketahui"

- Keputusan: sensor mati menjadi fitur lanjutan, tidak diuji di target B. Produk nyata tetap butuh perilaku aman saat
kamera mati sebelum dipasang (dicatat di Risiko).
- Status: diputuskan (14 Nov 2026)

### K8. Permintaan tiga kaki lain tanpa data

- Keputusan: YOLO tidak dijalankan di SUMO; galat YOLO ditiru di lapisan sensor (target B). Permintaan 3 kaki lain:
keempat kaki sama ramai + varian jalan utama 2× jalan kecil. SUMO + CARLA = fitur lanjutan.
- Status: diputuskan (14 Nov 2026)

### K9. Parameter bersama dan mode hibrida

- Keputusan: algoritma **hibrida** wajib (waktu tetap saat normal, Max Pressure saat macet, kembali saat normal; jeda
±2 menit; ambang dari % zona). Fuzzy turun ke "bila sempat". Batas keselamatan berlaku di semua mode: hijau min 10 s,
maks 60 s, kuning 3 s, semua-merah 2 s, keputusan tiap 5 s, merah terlama 150 s (kuning/semua-merah belum dicek
dengan aturan APILL Kemenhub). Ditambah skenario jam sibuk.
- Status: diputuskan (14 Nov 2026)

### K10. Satuan antrean untuk Max Pressure

- Keputusan: utama panjang antrean (meter / % zona). Hitungan kendaraan dipakai sebagai tambahan, berbentuk varian
pembanding dengan hitungan berbobot PCU (MKJI/PKJI, nilai dari ingatan, belum dicek).
- Tanggapan Claude (putaran 4): Dipahami: meter sebagai dasar utama, hitungan kendaraan sebagai tambahan. Gabungan
keduanya dalam satu rumus belum dibuat dulu agar hasil mudah dibaca; bisa jadi langkah berikutnya bila varian PCU
terlihat membantu.
- Status: diputuskan (14 Nov 2026)

### K11. Urutan fase Max Pressure

- Keputusan: urutan **tetap/bergiliran** (Utara → Timur → Selatan → Barat) sebagai utama; algoritma memutuskan kapan
pindah ke fase berikutnya. Urutan bebas sebagai pembanding bila waktu cukup.
- Status: diputuskan (14 Nov 2026)

### K12. Batas keanggotaan fuzzy

- Keputusan: 0/30/60/100 % kapasitas zona.
- Status: diputuskan (14 Nov 2026)

### K13. Hitungan manual ±10 menit

- Keputusan: pengguna menghitung kendaraan keluar di garis "timur" per kelas per menit, ±10 menit dari bagian
0–874,8 s, sambil target C berjalan; template CSV dibuat worker; 15–16 Nov.
- Status: diputuskan (14 Nov 2026)

### K14. Kunci jawaban target C

- Keputusan: pengguna menghitung 20 gambar pada 15 Nov (Minggu, "besok") dan 16 Nov (Senin), cadangan 17 Nov; worker
menjalankan model sekarang tanpa menunggu hitungan. Gambar: `asset/hasil_banding/hitung/` (potongan zona antrean
diperbesar, garis batas zona digambar, tanpa kotak deteksi). Template: `asset/hasil_banding/kunci_jawaban.csv`. Aturan:
kendaraan dihitung bila titik tengah bawahnya di dalam garis zona (sesuai `asset/pedoman_label.md`).
- Tanggapan Claude (putaran 4): Saran: hitung dulu sebelum membuka hasil per gambar dari model
(`deteksi_per_frame.csv`), agar hitungan tidak terpengaruh angka model. Ringkasan rata-rata per model boleh dilihat
kapan saja.
- Status: diputuskan (14 Nov 2026)

### K15. Tingkat permintaan dan lama simulasi

- Keputusan: derajat kejenuhan 0,5 / 0,75 / 0,9 / 1,05; 60 menit + pemanasan 10 menit (tidak dihitung); ditambah
skenario jam sibuk (sepi → macet → sepi).
- Status: diputuskan (14 Nov 2026)

### K16. Metrik utama penentu peringkat

- Keputusan: utama tundaan rata-rata per kendaraan (termasuk tundaan belum masuk jaringan). Pendukung: waktu tunggu
persentil 95, antrean terpanjang, kendaraan lolos per jam.
- Status: diputuskan (14 Nov 2026)

### K17. Lokasi laporan dan skrip target C

- Keputusan: (a) laporan `laporan/2026-11-18-perbandingan.md`, skrip `asset/banding_detektor.py` + `asset/hasil_banding/`.
- Status: diputuskan (14 Nov 2026)

### K18. Arti "permintaan sedang" untuk rencana waktu tetap

- Keputusan: "permintaan sedang" = **X 0,75** (siklus 100 s, hijau 20 s tiap kaki, simetris). Sudah bawaan, tidak ada
  perubahan kode. X 0,9 boleh dijalankan sebagai pembanding kecil (`--atur wt_kejenuhan=0.9`).
- Status: diputuskan (16 Nov 2026)

### K19. Syarat hibrida masuk mode macet

- Keputusan: kedua pilihan disimpan sebagai parameter `macet_per_kaki`: True = kaki yang **sama** terus ≥ X selama
  120 s; False = kaki **mana saja** ≥ X selama 120 s. Dipilih dengan seed penyetelan 100–104 (preset `setel_hibrida`,
  tahap 2). Uji singkat: True tidak pernah masuk macet di jam sibuk dengan zona 30 m.
- Hasil `setel_hibrida` (17 Nov, (c), 5 seed): False lebih baik dari waktu tetap di ketiga permintaan (+18,7 % jam
  sibuk, +11,8 % X 0,9, +43,1 % X 1,05); True +9,6 %, +5,8 % (tidak beda nyata), +40,6 %. Dengan False, di X 0,9 dan
  X 1,05 seluruh jam di mode macet, jadi hasilnya ≈ MP (c) murni (tabel di "Hasil").
- Status: diputuskan (16 Nov 2026); `macet_per_kaki=False` disetujui pengguna 17 Nov (D4 di
  `plan/2026-11-17-arah-model-algoritma.md`)

### K20. Max Pressure saat antrean fase hijau kosong

- Keputusan: tambah aturan "pindah bila antrean fase hijau kosong", parameter `pindah_bila_kosong` (bawaan **True**;
  False = perilaku lama). Berlaku juga untuk MP di dalam hibrida. Sudah dibuat dan dites.
- Arti "kosong": tekanan fase hijau ≤ 0 dalam satuan yang dipakai MP (antrean %, meter, PCU, atau isi zona). Bila
  kosong **dan** ada fase lain > 0 → pindah, walau selisihnya di bawah ambang. Bila **semua** fase kosong → hijau
  dipertahankan (tidak ada yang menunggu; pindah hanya membuang 5 s kuning + semua-merah; hijau maks tetap berlaku).
- Di uji singkat aturan ini tidak mengubah apa pun (MP sudah selalu pindah saat hijau kosong).
- Status: diputuskan (16 Nov 2026), dibuat

### K21. Max Pressure urutan bebas

- Keputusan: ditunda ("bila sempat"). A dijalankan dengan urutan tetap.
- Status: diputuskan (16 Nov 2026)

### K22. Asumsi baru yang perlu diketahui

- Keputusan: diterima sebagai asumsi dan ditulis di laporan: (1) zona kamera 30 m (dari 1 gambar); (2) τ deteksi 10 s;
  (3) ambang histeresis MP awal 10 % / 10 m / 2 PCU / 10 % isi zona (belum disetel); (4) "belok kiri jalan terus"
  belum berpengaruh pada tekanan MP (sensor tidak memisah arah belok); (5) teraktuasi memeriksa celah tiap 5 s.
- Status: diputuskan (16 Nov 2026)

### K23. Ukuran antrean untuk Max Pressure (temuan uji singkat)

- Masalah: dengan antrean kendaraan **berhenti** di zona 30 m, kaki hijau cepat terlihat ±0 % begitu mulai jalan, jadi
  MP pindah di 10–15 s dan banyak waktu hilang (uji singkat X 1,05: tundaan MP 280 s vs waktu tetap 187 s).
- Keputusan: sebelum A penuh, uji cepat 4 cara mengukur antrean dengan seed penyetelan 100–104 (preset `setel_mp`,
  tahap 1), semua dengan K20:
  (a) spesifikasi sekarang (antrean kendaraan berhenti, zona kamera 30 m);
  (b) hijau tidak dipotong selama kendaraan masih lewat garis henti (celah < 3 s), param `tahan_bila_mengalir`;
  (c) tekanan = isi zona oleh semua kendaraan (berhenti dan bergerak), `satuan=isi_persen` (sensor punya bacaan baru
  `isi_zona_persen` / `isi_zona_meter`);
  (d) spesifikasi (a) dengan zona ideal 200 m;
  ditambah (b+c) karena murah. Varian terpilih dipakai untuk MP dan hibrida di tahap 2 dan A penuh.
- Hasil tahap 1 (17 Nov): (c) terbaik, satu-satunya yang lebih baik dari waktu tetap di ketiga permintaan (tabel di
  "Hasil"). (c) dipakai untuk MP dan hibrida di tahap 2 dan A penuh.
- Catatan D2 (17 Nov): definisi isi zona (c) disamakan dengan `QueueMeter` kamera: pita 1,5 m, pita terisi ≥ 0,3
  bagian di salah satu lajur, celah 3 m (2 pita), bukan lagi rantai kontinu dengan celah 10 m. Hasil tahap 1/2 di atas
  memakai definisi lama. Ulang singkat: preset `setel_mp_d2` (belum dijalankan). Keunggulan (c) bisa menyusut.
- Status: diputuskan 16 Nov; varian (c) dipilih pengguna 17 Nov; definisi isi zona diganti 17 Nov (D2), menunggu
  `setel_mp_d2`

## Keputusan hasil diskusi (14 Nov 2026)

- **Wajib:** satu simpang; waktu tetap, teraktuasi, Max Pressure, hibrida (K9); sensor ideal; sapuan galat (B); laporan.
- **Sebaiknya:** target C (yolo26 n/s, RT-DETR, varian potong-zona/perbesar, varian tiling); uji kepekaan sublane.
- **Bila sempat:** fuzzy kecil (K9); RF-DETR; Max Pressure urutan bebas (K11); skenario jalan keluar penuh (spillback);
kalibrasi permintaan dari hitungan manual (K13).
- **Fitur lanjutan (di luar plan ini):** perilaku saat sensor mati (K7); SUMO + simulator 3D (CARLA) agar YOLO melihat
gambar sintetis (K8); gabungan meter + PCU dalam satu rumus (K10); pelabelan kotak CVAT (K2).
- **Dibuang:** RL (tidak cukup waktu untuk dilatih dan dievaluasi dengan adil); fine-tune YOLO P2 (tanpa bobot COCO P2).
- Hasil A menjawab "pada skenario permintaan asumsi", bukan "untuk simpang ini".
- Algoritma inti hanya memakai: antrean per kaki, hitungan keluar di garis henti, fase berjalan, lama hijau berjalan.
Waktu tunggu terlama dan isi jalan keluar (tidak terukur kamera sekarang) hanya di varian spillback.
- Lapisan sensor dibangun sebelum algoritma; algoritma hanya membaca dari lapisan sensor, **tidak** langsung dari
TraCI, agar target B cukup mengganti model galat.
- Protokol ditetapkan sebelum eksperimen: metrik di muka (K16); ≥ 10 seed per sel; pemanasan dibuang, 4 tingkat
permintaan + jam sibuk (K15); waktu tetap disetel dengan Webster agar pembanding tidak lemah; seed penyetelan (100–104)
terpisah dari seed evaluasi (0–9). Fuzzy dibatasi 9 aturan, tanpa optimasi.

## Rancangan SUMO

### Jaringan dan kendaraan

- Satu simpang 4 kaki terisolasi, lalu lintas kiri (`netconvert --lefthand`), kaki 500 m (muat antrean 200 m).
Simpang umum kota (K3): tiap kaki 2 lajur masuk + 2 lajur keluar, lebar ±3,5 m, fase bergiliran per kaki (asumsi).
- Belok kiri, dua skenario (K4): utama "belok kiri ikut lampu" (UU 22/2009 Pasal 112 ayat 3, isi dari ingatan);
varian "belok kiri jalan terus". Diatur di konfigurasi simpang, bukan di algoritma.
- Tundaan kendaraan yang belum bisa masuk jaringan (`departDelay` di tripinfo) ikut dihitung. Teleport dimatikan atau
dicatat jumlahnya (teleport menyembunyikan tundaan).
- Motor: model sublane, `--lateral-resolution 0.8`. vType: motor (sempit, `minGap` kecil, boleh menyelip,
`latAlignment` diatur), mobil, bus, truk. Yang dipercaya peringkat antar-algoritma, bukan angka mutlak tundaan.
- Komposisi (K5): utama motor 84%, mobil 12%, truk 3,6%, bus 0,5% (dinormalkan); uji kepekaan motor 70%; komposisi
dari video (K13) sebagai pembanding bila ada.
- Uji kepekaan sublane (sebaiknya): ulang subset A dengan `--lateral-resolution` 0,4 dan parameter motor lain.

### Detektor

- E2 per lajur dari garis henti ke hulu; antrean mentok di panjang zona, seperti kamera. Dua panjang zona (K6):
"seperti kamera contoh" (diperkirakan dari 1 frame bagian latih, ±6,5 m per mobil, asumsi) dan "kamera ideal" 200 m.
- E1 di garis henti (setara garis "timur") untuk hitungan keluar. E2 jalan keluar (hilir) hanya di skenario spillback.
- Kedatangan per menit = perubahan antrean + keluar (tanpa garis kedua, sama seperti kamera); batas bawah saat mentok.
- YOLO tidak dijalankan di SUMO (K8): galat YOLO yang terukur dari video ditiru di lapisan galat sensor.

### Lapisan galat sensor (antara simulasi dan algoritma)

- Sensor ideal = bacaan detektor apa adanya. Sensor mati tidak diuji (fitur lanjutan, K7).
- Peluang deteksi per kelas **berkorelasi dalam waktu**: status terdeteksi/terlewat tiap kendaraan berganti menurut
rantai Markov 2 keadaan (peluang rata-rata = p kelas, lama rata-rata keadaan τ detik). Acak per langkah terlalu
optimis (galat saling meniadakan).
- Antrean: derau, pembulatan ke pita (seperti `QueueMeter`), mentok di panjang zona.
- Bias tidak sama antar-kaki (mis. satu kaki p motor 0,33, lainnya 1,0), karena bias seragam sebagian besar saling
meniadakan di Max Pressure.
- Usulan sapuan B (disesuaikan setelah hasil A dan lama simulasi): p motor {1,0; 0,8; 0,6; 0,33} × derau antrean
{0; 10; 20; 40}% zona × bias antar-kaki {tidak; ya}. Posisi sensor kita sekarang: p motor ±0,33, derau antrean belum
diketahui (MVP Tugas D).

### Permintaan dan data dari video

- Garis "timur" mengukur yang keluar, bukan yang datang; hitungan keluar = batas bawah kedatangan bila antrean tidak
habis tiap siklus.
- Kalibrasi memakai hitungan manual ±10 menit di 0–874,8 s (K13). Tanpa itu permintaan sepenuhnya asumsi, dinyatakan
sebagai derajat kejenuhan (K15). Video (hanya 0–874,8 s) juga untuk: komposisi kelas, pola kedatangan, lama
hijau/merah nyata, arus jenuh kasar.
- Tiga kaki lain tanpa data (K8): keempat kaki sama ramai, ditambah satu skenario jalan utama (Timur–Barat) 2× jalan
kecil (Utara–Selatan).

## Spesifikasi algoritma

### Parameter bersama (K9), waktu tetap, teraktuasi

- **Parameter bersama:** hijau min 10 s, hijau maks 60 s, kuning 3 s, semua-merah 2 s, keputusan tiap 5 s, merah
terlama 150 s (setelah itu fase yang paling lama merah dipaksa dilayani berikutnya). Berlaku di semua algoritma dan
semua mode hibrida. Kuning/semua-merah belum dicek dengan aturan APILL Kemenhub.
- **Waktu tetap:** rumus Webster (C₀ = (1,5L + 5) ÷ (1 − Y)), satu rencana untuk permintaan sedang, dipakai di semua
tingkat (seperti lampu nyata yang tidak disetel ulang). Arus jenuh untuk Y diukur dari simulasi. Lama hijau/merah kaki
timur dari video (0–874,8 s) dicatat sebagai pembanding.
- **Teraktuasi:** setelah hijau min, hijau diperpanjang selama celah antar-kendaraan di E1 < 3 s, sampai hijau maks.
Urutan fase tetap. Ditulis sendiri (agar bisa diberi galat sensor), dicek sekali terhadap `actuated` bawaan SUMO.

### Max Pressure

- Tekanan fase = Σ (antrean hulu − isi hilir) untuk gerakan yang hijau di fase itu; tanpa data jalan keluar, isi hilir
= 0. Satuan antrean (K10): panjang antrean (meter, setara % zona) sebagai utama; hitungan berbobot PCU sebagai varian
pembanding.
- Urutan tetap (K11): setelah hijau min, tiap 5 s, pertahankan hijau selama tekanan fase berjalan tidak kalah dari
tekanan terbesar fase lain lebih dari ambang histeresis; selain itu pindah ke fase berikutnya dalam urutan lewat kuning
+ semua-merah. Hijau maks dan penjaga merah terlama tetap berlaku. Pembanding urutan bebas (bila sempat): pindah ke
fase dengan tekanan tertinggi.
- Gerakan belok kiri ikut dihitung dalam tekanan di skenario "belok kiri ikut lampu"; di varian "belok kiri jalan
terus" tidak dihitung (K4). Ambang histeresis disetel di seed penyetelan saja.
- (16 Nov, K20) Bila tekanan fase hijau ≤ 0 dan ada fase lain > 0 → pindah; semua fase kosong → pertahankan.
- (K23) Varian yang diuji di penyetelan tahap 1: (b) tidak memotong hijau selama celah garis henti kaki hijau < 3 s;
(c) tekanan = isi zona (berhenti + bergerak); (d) zona 200 m. **Dipakai: (c) `satuan=isi_persen`** (dipilih pengguna
17 Nov) untuk MP dan hibrida di tahap 2 dan A penuh.

### Hibrida (K9)

- Masukan: antrean % zona per kaki dari lapisan sensor. Mode normal = waktu tetap (rencana Webster); mode macet = Max
Pressure (urutan tetap, spesifikasi di atas).
- Masuk mode macet: antrean ≥ X% zona selama ≥ 2 menit berturut-turut (K19: kaki yang sama, atau kaki mana saja;
dipilih di penyetelan). Keluar ke mode normal: semua
kaki < Y% zona selama ≥ 2 menit berturut-turut (jeda ini mencegah bolak-balik mode).
- X dan Y disetel di seed penyetelan saja; nilai awal usulan X = 80, Y = 50.
- Perpindahan mode hanya di akhir fase (setelah hijau min), tidak memotong hijau yang sedang berjalan. Batas keselamatan
berlaku di kedua mode.
- Diuji khusus di skenario jam sibuk (sepi → macet → sepi), dibandingkan dengan waktu tetap murni dan MP murni.

### Fuzzy (bila sempat)

- Masukan: antrean fase hijau dan antrean terbesar di fase merah, masing-masing pendek/sedang/panjang (segitiga, batas
0/30/60/100 % kapasitas zona, K12). Keluaran: perpanjangan hijau 0/3/6 s.
- 9 aturan (3 × 3), ditetapkan di muka, tanpa optimasi. Urutan fase tetap; dievaluasi tiap 5 s setelah hijau min.

### Metrik (K16)

Utama: tundaan rata-rata per kendaraan (termasuk tundaan belum masuk jaringan). Pendukung: waktu tunggu persentil 95,
antrean terpanjang, kendaraan lolos per jam. Rata-rata dengan selang kepercayaan 95% antar-seed.

## Target C: perbandingan detektor

- **Frame:** 20 frame validasi yang sudah diekspor. Bagian uji dilarang karena ini pemilihan model.
- **Kunci jawaban (K2, K14):** pengguna menghitung jumlah kendaraan per kelas di zona antrean per gambar, tanpa kotak.
Gambar di `asset/hasil_banding/hitung/` (potongan zona antrean diperbesar, garis batas zona digambar, tanpa kotak
deteksi); template `asset/hasil_banding/kunci_jawaban.csv`; kendaraan dihitung bila titik tengah bawahnya di dalam
garis zona (`asset/pedoman_label.md`). Model dijalankan sekarang; **evaluasi dijalankan setelah `kunci_jawaban.csv`
terisi**. Hasil: galat jumlah per kelas per frame (MAE, selisih bertanda). Sebelum itu hanya ada banyaknya deteksi,
bukan ketepatan.
- **Model (bobot jadi COCO, tanpa melatih):** yolo26n, yolo26s (pemetaan lewat `kelas.yaml`), RT-DETR (ultralytics,
atau Hugging Face transformers yang Apache-2.0). Varian murah: potong zona antrean (±170×200 px) lalu perbesar;
naikkan `imgsz`; deteksi per potongan/tiling (SAHI-like: gambar dipotong beberapa bagian yang saling tumpang, tiap
bagian dideteksi, hasil digabung). RF-DETR (paket `rfdetr`, Apache-2.0) bila sempat. Mengunduh model butuh izin
pengguna.
- **Keadilan:** gambar, pemetaan kelas, ukuran masukan sama untuk semua model (kecuali varian); conf tidak disetel di 20
frame ini, dilaporkan pada conf tetap 0,1 dan 0,25; bukan mAP. Karena kunci jawaban berupa hitungan jumlah, deteksi
palsu dan yang terlewat bisa saling menutupi. 20 frame → hanya selisih besar yang bermakna. Semua ini ditulis di
laporan.
- **CPU dan waktu:** FPS CPU diukur sebagai kolom, tidak ada yang diharapkan real-time (tiling lebih lambat karena
satu gambar dideteksi beberapa kali). RF-DETR dan RT-DETR transformers butuh paket tambahan (mungkin venv terpisah);
Python 3.14 **belum dicek**, cadangan Colab. 2–3 jam worker, +1–2 jam bila RF-DETR bermasalah.
- **Lisensi (dicek ulang saat pasang):** YOLO26 dan RT-DETR ultralytics AGPL-3.0; RT-DETR Hugging Face transformers dan
RF-DETR `rfdetr` (sampai Large) Apache-2.0.

## Langkah implementasi

K1 disetujui: kode lampu di `sumo/` di root. Lokasi target C dan laporan sesuai K17 (a).


| Hari          | Worker                                                                                                    | Paralel                                                       | Dari pengguna                                                                        |
| ------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 14 Nov (Sab)  | SUMO langkah 1–3: cek alat, jaringan, permintaan, ukur lama satu simulasi dan arus jenuh                  | target C: jalankan model, siapkan 20 gambar + template (K14) | —                                                                                    |
| 15 Nov (Min)  | lapisan sensor; waktu tetap; teraktuasi; Max Pressure; hibrida; pelari eksperimen; tes; template CSV K13 | —                                                             | hitung 20 gambar (sebagian, K14); mulai hitungan manual 10 menit (K13)               |
| 16 Nov (Sen)  | fuzzy (bila sempat); jalankan eksperimen A (bisa semalam)                                                 | —                                                             | selesaikan hitungan 20 gambar (K14) dan K13; tinjau hasil A sebelum matriks B dikunci |
| 17 Nov (Sel)  | evaluasi target C (setelah `kunci_jawaban.csv` terisi); eksperimen B (jalan semalam); uji kepekaan sublane | —                                                             | cadangan bila hitungan K14 belum selesai                                             |
| 18 Nov (Rab)  | laporan; grafik; pembaruan plan                                                                           | —                                                             | tinjau laporan                                                                       |


**Penyetelan (16 Nov, putaran 6). Simulasi dijalankan pengguna sendiri** (Claude tidak menjalankan SUMO). Urutan:

1. Tahap 1, pilih varian MP (K23): `.\.venv\Scripts\python.exe sumo\jalankan_eksperimen.py --preset setel_mp --proses 4`.
   Waktu tetap + MP (a), (b), (c), (d), (b+c) × X 0,9, X 1,05, jam sibuk × seed 100–104 = 90 simulasi, **±0,5 jam**
   dengan 4 proses (1,7 jam berurutan; perkiraan kasar). Hasil: `sumo/hasil/setel_mp/banding_waktu_tetap.csv`, baris
   `tundaan_rata_s`, kolom `varian` dan `perbaikan_persen`. **Selesai 17 Nov: (c) terbaik, dipilih pengguna 17 Nov**
   (lihat "Hasil").
2. Tahap 2, pilih `macet_per_kaki` (K19), dengan varian MP dari tahap 1 (tanpa `--atur` = varian a):
   `... --preset setel_hibrida --proses 4` ditambah `--atur tahan_bila_mengalir=true` (b), `--atur satuan=isi_persen`
   (c), `--atur zona=ideal` (d), atau keduanya (b+c). Waktu tetap + hibrida True/False × 3 permintaan × seed 100–104 =
   45 simulasi, **±0,25 jam**. Hasil: `sumo/hasil/setel_hibrida/banding_waktu_tetap.csv`.
3. (17 Nov, D2 dan D3 plan diskusi) Kode selesai, **belum dijalankan**:
   `... --preset setel_mp_d2 --proses 4`: waktu tetap + MP (c) + hibrida (c) `macet_per_kaki=False` dengan isi zona
   setara `QueueMeter` × 3 permintaan × seed 100–104 = 45 simulasi, **±0,25 jam**;
   `... --preset setel_teraktuasi --proses 4`: waktu tetap + teraktuasi celah 2 / 3 / 4 s = 60 simulasi, **±0,33 jam**.
   Hasil: `sumo/hasil/setel_mp_d2/` dan `sumo/hasil/setel_teraktuasi/`, `banding_waktu_tetap.csv`.
4. A penuh dengan pilihan: `--preset A_utama --atur <varian> --atur macet_per_kaki=<pilihan> --atur
   celah_teraktuasi_s=<pilihan>`; untuk `A_varian` pakai `--bawaan` (bukan `--atur`) agar blok PCU dan zona ideal tidak
   tertimpa. Isi zona = definisi baru (D2) secara bawaan. Perintah lengkap di `sumo/README.md` bagian "Penyetelan".

Perkiraan lama (diperbarui 16 Nov dari uji singkat; per run 35–155 s saat 4 proses berjalan bersama, X 1,05 paling
lama; X 0,5 dan 0,75 belum diukur):

- A utama (preset `A_utama`): 4 algoritma × 5 permintaan × 10 seed = 200 simulasi, **±0,9 jam dengan 4 proses**
(±3 jam berurutan). Fuzzy belum ada.
- A varian (preset `A_varian`): jalan terus (4 algoritma), zona ideal 200 m (MP, hibrida), utama2x (4), PCU (MP,
hibrida), motor70 (4) × X 0,9 dan 1,05 × 10 seed = 320 simulasi, **±2,1 jam dengan 4 proses**. MP urutan bebas tidak
ada (K21).
- Total A ±3 jam dengan 4 proses (bisa jalan semalam, bisa dihentikan dan dilanjutkan). B ±600 simulasi, perkiraan
±4 jam dengan 4 proses. Komputer punya 16 CPU logis; 6–8 proses mungkin lebih cepat (belum diuji).

Langkah rinci:

1. Cek alat: impor `traci`/`libsumo` dari `%SUMO_HOME%\tools` di `.venv`. Bila gagal, lapor dan minta izin sebelum pasang.
2. Jaringan `.nod/.edg` → `netconvert --lefthand` → `.net.xml`; program lampu fase bergiliran (K3); belok kiri (K4).
3. Rute/permintaan per tingkat (K5, K15, jam sibuk; 3 kaki lain sesuai K8); ukur lama satu simulasi dan arus jenuh di
simulasi; rencana Webster.
4. `sensor.py`: bacaan per kaki (antrean meter dan % zona, keluar, kedatangan per menit, fase, lama hijau), sensor
ideal, model galat.
5. Algoritma di `algoritma/`: fungsi murni `putuskan(bacaan, keadaan) → aksi` tanpa TraCI; pembungkus TraCI terpisah.
6. `jalankan_eksperimen.py`: matriks algoritma × permintaan × varian × galat × seed, CSV ringkas per run dan per sel.
7. Uji singkat per algoritma, lalu penyetelan (tahap 1 `setel_mp`, tahap 2 `setel_hibrida`, seed 100–104), lalu A
penuh dengan pilihan penyetelan, lalu B setelah ditinjau pengguna. Simulasi dijalankan pengguna.
8. Target C (paralel): `banding_detektor.py` menjalankan tiap model dan varian, menyiapkan gambar hitung dan template
(K14), lalu setelah `kunci_jawaban.csv` terisi menghitung galat jumlah dan menulis tabel ke `hasil_banding/`.
9. Laporan dan pembaruan plan; catat uji di `asset/README.md` (target C) dan README `sumo/`.

## File yang terdampak

Baru:

- `sumo/jaringan/` (`simpang.nod.xml`, `simpang.edg.xml`, `simpang.net.xml`, program lampu), `sumo/rute/`
- `sumo/detektor.add.xml`: E2 per lajur (dua panjang zona), E1 di garis henti, E2 hilir (spillback saja)
- `sumo/sensor.py`; `sumo/algoritma/`: `waktu_tetap.py`, `teraktuasi.py`, `max_pressure.py`, `hibrida.py`, `fuzzy.py`
(bila sempat); `sumo/jalankan_eksperimen.py`, `sumo/README.md`, `sumo/tests/` (tes sintetis tanpa SUMO), `sumo/hasil/`
- template CSV hitungan manual (K13)
- `asset/banding_detektor.py`, `asset/hasil_banding/` (termasuk `hitung/`, `kunci_jawaban.csv`,
`deteksi_per_frame.csv`); `laporan/2026-11-18-perbandingan.md`

Diubah:

- `CLAUDE.md` (ruang lingkup) dan `plan/2026-11-12-mvp-deteksi-yolo.md` (status ditunda): sudah diubah 14 Nov (K1)
- `asset/README.md`: catatan uji target C; plan ini: status dan hasil

Tidak diubah: `asset/yolo_traffic.py` dan modul `asset/` lain, `asset/config.json`, data uji.

## Cara verifikasi

- Tes: `.\.venv\Scripts\python.exe -m pytest sumo\tests -q` (baru) dan `.\.venv\Scripts\python.exe -m pytest asset\tests -q`
(tetap 91 lulus). Logika algoritma dan sensor diuji dengan data sintetis tanpa SUMO:
  - lapisan sensor: peluang deteksi rata-rata mendekati p, lama keadaan ≈ τ, mentok zona, pembulatan pita;
  - algoritma: hijau min/maks, kuning dan semua-merah di antara fase, penjaga merah terlama, pilihan fase Max Pressure
  dan histeresis, aturan fuzzy dan rencana Webster (contoh hitungan tangan);
  - hibrida: masuk mode macet hanya setelah ≥ 2 menit di atas X, keluar hanya setelah ≥ 2 menit semua kaki di bawah Y,
  tidak berpindah di tengah hijau, batas keselamatan tetap berlaku saat berpindah.
- Uji SUMO singkat per algoritma (70 menit, 1 seed) sebelum matriks penuh: selesai 16 Nov (lihat "Hasil").
- Kekekalan kendaraan: dibangkitkan = tiba + di jaringan + belum masuk.
- Teraktuasi dibandingkan sekali dengan `actuated` bawaan SUMO (tundaan sejenis, bukan harus sama).
- Target C: uji skrip pada 2 frame dulu; tidak memakai bagian uji; tanpa uji video pipeline (`asset/` tidak diubah).

## Struktur laporan akhir

1. Ringkasan jawaban A/B/C + tingkat keyakinan.
2. Ruang lingkup dan yang tidak diuji.
3. Setup simulasi dengan sumber tiap parameter (terukur/asumsi).
4. Spesifikasi algoritma dan penyetelan.
5. Hasil A: algoritma × permintaan × varian.
6. Hasil B: penurunan kinerja per jenis galat, titik saat adaptif setara waktu tetap, posisi sensor kita sekarang.
7. Hasil C: galat jumlah per kelas (terutama motor), FPS CPU, lisensi.
8. Keterbatasan: permintaan sintetis, simpang terisolasi dan umum (bukan simpang nyata), motor tak terkalibrasi,
komposisi dari data populasi, model galat asumsi, YOLO tidak dijalankan di SUMO, 20 frame dengan kunci jawaban
hitungan (bukan kotak), satu kamera satu hari, isi UU dan bobot PCU dari ingatan.
9. Rekomendasi dan lampiran (perintah, versi, seed).

## Risiko dan batasan

- Permintaan dan geometri asumsi (simpang umum, K3); peringkat bisa berubah di simpang nyata.
- Bentuk galat sensor (korelasi, bias) menentukan kesimpulan B, tanpa ground truth untuk memeriksanya.
- YOLO tidak dijalankan di SUMO; galatnya ditiru di lapisan sensor (K8). Kesimpulan B sebaik model galat itu.
- Pencarian web belum berhasil; isi UU 22/2009 Pasal 112 ayat 3 dan bobot PCU MKJI/PKJI dari ingatan, perlu dicek.
Nilai kuning 3 s dan semua-merah 2 s juga belum dicek dengan aturan APILL Kemenhub.
- Realisme motor sublane belum terkalibrasi; yang dipercaya peringkat, bukan angka mutlak. Komposisi kendaraan dari
data populasi, bukan arus di simpang ini (K5); dicek dengan uji kepekaan motor 70%.
- Panjang zona kamera contoh diperkirakan dari jumlah mobil di 1 frame (K6), bukan diukur.
- Sensor mati tidak diuji (K7): produk nyata tetap butuh perilaku aman saat kamera mati sebelum dipasang.
- Kunci jawaban 20 gambar dari pengguna (K14) menjadi penentu C; evaluasi C bergeser bila hitungan terlambat.
- Hitungan pengguna bisa terpengaruh bila melihat hasil model (per gambar) lebih dulu; karena itu disarankan menghitung
sebelum membuka `deteksi_per_frame.csv` (K14).
- Kunci jawaban berupa hitungan, bukan kotak (K2): deteksi palsu dan yang terlewat bisa saling menutupi.
- Alat belum dicek: TraCI/libsumo, RT-DETR transformers, dan RF-DETR di Python 3.14; lama satu simulasi. Jumlah
simulasi A naik karena varian; bisa melewati jadwal (lihat perkiraan).
- Penyetelan tidak adil dicegah dengan Webster dan seed terpisah, tetapi tingkat permintaan sama untuk penyetelan dan
evaluasi. Waktu tetap satu rencana: unggul di permintaan sedang, kalah di tingkat lain; ini sengaja.
- MVP deteksi lama ditunda (K1); pelabelan kotak CVAT ditunda (K2).

## Hasil (diisi setelah selesai)

Belum selesai. Rincian di `sumo/README.md` dan `asset/README.md`.

| Langkah | Isi | Status | Tes / bukti |
| --- | --- | --- | --- |
| 1 | cek alat: `traci`/`sumolib` bisa dari `.venv`; `libsumo` tidak (dibangun untuk Python 3.11) | selesai 14 Nov | `sumo/cek_alat.py` |
| 2 | jaringan 4 kaki, 2+2 lajur, lalu lintas kiri, varian belok kiri ikut lampu / jalan terus | selesai 14 Nov | `test_jaringan.py` |
| 3 | permintaan (kejenuhan, jam sibuk, utama2x, motor70), arus jenuh terukur ±5100 kend/jam/kaki, lama 1 simulasi | selesai 14 Nov | `test_permintaan.py` |
| 4 | lapisan sensor (ideal + model galat target B), pembungkus TraCI dengan batas keselamatan K9 | selesai 16 Nov | `test_sensor.py`, `test_pembungkus.py` |
| 5 | algoritma waktu tetap (Webster), teraktuasi, Max Pressure, hibrida | selesai 16 Nov | `test_algoritma_*.py` |
| 6 | pelari eksperimen `sumo/jalankan_eksperimen.py`: preset/konfigurasi, seed evaluasi/penyetelan terpisah, lanjutkan bila terhenti, paralel, `per_run.csv` + `per_sel.csv` (selang 95 %) | selesai 16 Nov | `test_jalankan_eksperimen.py` |
| 7 | uji singkat per algoritma (1 seed) | selesai 16 Nov | `sumo/hasil/uji_singkat*/` |
| 7 | K20 (`pindah_bila_kosong`) dan varian MP K23 (b) `tahan_bila_mengalir`, (c) isi zona di sensor + `satuan=isi_persen`; preset `setel_mp` (90 run), `setel_hibrida` (45 run); `--bawaan` | selesai 16 Nov (kode + tes) | `test_algoritma_max_pressure.py`, `test_sensor.py`, `test_jalankan_eksperimen.py`, `--kering` |
| 7 | penyetelan tahap 1 (`setel_mp`, 90 run, semua sukses) | selesai 17 Nov (dijalankan pengguna) | `sumo/hasil/setel_mp/banding_waktu_tetap.csv` |
| 7 | penyetelan tahap 2 (`setel_hibrida`, dengan (c) `satuan=isi_persen`, 45 run) | selesai 17 Nov (dijalankan pengguna) | `sumo/hasil/setel_hibrida/banding_waktu_tetap.csv` |
| 7 | D2: isi zona setara `QueueMeter` (`sensor.pita_isi`, field `isi_celah_m` 3 / `isi_pita_m` 1,5); D3: `celah_teraktuasi_s`; preset `setel_mp_d2` (45 run), `setel_teraktuasi` (60 run) | selesai 17 Nov (kode + tes); **simulasi belum** (dijalankan pengguna) | `test_isi_zona_d2.py`, `test_jalankan_eksperimen.py`, `--kering` |
| 7 | matriks A penuh, lalu B | **belum** (menunggu `setel_mp_d2` dan `setel_teraktuasi`) | — |
| 8 | target C: model dijalankan di 20 frame | sebagian | evaluasi menunggu hitungan 20 gambar (K14) |

Tes 17 Nov (D2/D3): `pytest sumo\tests` 227 lulus, `pytest asset\tests` 145 lulus. Hasil lama di `sumo/hasil/` tetap
terbaca: 148 JSON cocok id-nya, `--ringkas-saja` untuk `uji_singkat`, `uji_singkat_tambahan`, `setel_mp`,
`setel_hibrida` jalan (angka sama; label isi zona lama kini "(lama: celah 10 m, tanpa pita)").

**Uji singkat (16 Nov 2026).** 70 menit (10 menit pemanasan dibuang), seed 0, sensor ideal, zona kamera 30 m, simetris,
belok kiri ikut lampu. **Satu seed: uji jalan, bukan hasil A.**

| Algoritma | Permintaan | Tundaan rata (s) | Tunggu p95 (s) | Antrean terpanjang (m) | Lolos/jam |
| --- | --- | --- | --- | --- | --- |
| waktu tetap | X 0,9 | 70,8 | 122 | 87 | 3792 |
| teraktuasi | X 0,9 | 75,9 | 138 | 101 | 3813 |
| Max Pressure | X 0,9 | 115,0 | 167 | 110 | 3786 |
| hibrida | X 0,9 | 85,9 | 139 | 94 | 3792 |
| waktu tetap | X 1,05 | 186,8 | 288 | 169 | 4283 |
| teraktuasi | X 1,05 | 100,6 | 166 | 155 | 4417 |
| Max Pressure | X 1,05 | 279,7 | 460 | 288 | 4064 |
| hibrida | X 1,05 | 275,2 | 402 | 230 | 4081 |
| waktu tetap | jam sibuk | 82,3 | 149 | 102 | 3284 |
| teraktuasi | jam sibuk | 71,7 | 144 | 126 | 3284 |
| Max Pressure | jam sibuk | 101,6 | 186 | 104 | 3290 |
| hibrida (kaki sama, K19 a) | jam sibuk | 82,3 | 149 | 102 | 3284 |
| hibrida (kaki mana saja, K19 b) | jam sibuk | 105,6 | 221 | 156 | 3285 |

- Semua 13 run lancar: teleport 0, kekekalan kendaraan cocok (selisih 0), tidak ada yang gagal. Tabrakan kecil 0–20 per
run (dicatat).
- Batas keselamatan dipatuhi: hijau selalu 10–60 s, merah terlama ≤ 150 s.
- Max Pressure tidak mentok di hijau maks; justru pindah terlalu cepat (hijau rata 11–15 s), lihat K23.
- Hibrida: lihat K19 (dengan syarat "kaki sama" tidak pernah masuk macet di jam sibuk).
- Lama: 9 run dengan 4 proses selesai dalam ±4 menit; lanjutkan (resume) dan penolakan campur seed sudah dicek.
- Bug yang ditemukan: tidak ada.

**Penyetelan tahap 1 `setel_mp` (17 Nov 2026, dijalankan pengguna).** Seed 100–104 (5 seed per sel), sensor ideal,
zona kamera 30 m kecuali (d). Tundaan rata (s), rata 5 seed; dalam kurung perbaikan terhadap waktu tetap (+ = lebih
baik) dan kesimpulan uji berpasangan.

| Algoritma | Jam sibuk | X 0,9 | X 1,05 |
| --- | --- | --- | --- |
| waktu tetap | 73,9 | 62,0 | 167,1 |
| MP (a) antrean berhenti | 103,3 (−39,7 %, lebih buruk) | 85,7 (−38,2 %, lebih buruk) | 241,9 (−44,7 %, lebih buruk) |
| MP (b) tahan selama mengalir | 74,6 (−1,0 %, tidak beda) | 76,3 (−23,0 %, lebih buruk) | 102,0 (+38,9 %, lebih baik) |
| MP (c) isi zona `isi_persen` | **62,1 (+16,0 %, lebih baik)** | **55,3 (+10,8 %, lebih baik)** | **95,7 (+42,7 %, lebih baik)** |
| MP (d) zona 200 m | 73,7 (+0,3 %, tidak beda) | 59,6 (+4,0 %, tidak beda) | 147,3 (+11,9 %, tidak beda) |
| MP (b+c) | 76,1 (−3,0 %, tidak beda) | 76,1 (−22,7 %, lebih buruk) | 98,0 (+41,3 %, lebih baik) |

- (c) satu-satunya yang lebih baik dari waktu tetap di ketiga permintaan. Metrik lain mendukung: tunggu p95 dan tundaan
  kaki terburuk lebih baik di ketiganya; lolos/jam setara (X 1,05 +4,2 %); antrean terpanjang lebih baik di X 0,9, tidak
  beda di lainnya.
- (b+c) lebih buruk dari (c) di X 0,9: menahan hijau selama kendaraan masih mengalir membuat hijau kepanjangan.
- Batasan: hanya 5 seed penyetelan, sensor ideal, zona 30 m. Angka evaluasi sesungguhnya dari A penuh (seed 0–9).

**Penyetelan tahap 2 `setel_hibrida` (17 Nov 2026, dijalankan pengguna).** Varian (c) `satuan=isi_persen`, seed
100–104, 45 run. Tundaan rata (s), rata 5 seed; dalam kurung perbaikan terhadap waktu tetap dan kesimpulan uji
berpasangan.

| Permintaan | Waktu tetap | Hibrida `macet_per_kaki=False` | Hibrida `macet_per_kaki=True` |
| --- | --- | --- | --- |
| jam sibuk | 73,9 | **60,1 (+18,7 %, lebih baik)** | 66,8 (+9,6 %, lebih baik) |
| X 0,9 | 62,0 | **54,7 (+11,8 %, lebih baik)** | 58,4 (+5,8 %, tidak beda nyata) |
| X 1,05 | 167,1 | **95,0 (+43,1 %, lebih baik)** | 99,3 (+40,6 %, lebih baik) |

- Dengan False, `detik_macet` = 3600 di X 0,9 dan X 1,05 untuk kelima seed: seluruh jam di mode macet, jadi hasilnya
  ≈ MP (c) murni (54,7 vs 55,3; 95,0 vs 95,7; jam sibuk 60,1 vs 62,1). Di jam sibuk False ganti mode 2× per run
  (normal → macet → normal).
- Semua run: teleport 0, belum masuk 0.
- Run aneh: X 1,05 seed 103 False, antrean terpanjang kaki T 488 m, padahal tundaan kaki T 92,6 s, merah terlama kaki T
  132 s, 11 tabrakan. Kemungkinan lonjakan sesaat; belum diperiksa.
- Batasan: hanya 5 seed penyetelan, sensor ideal. `macet_per_kaki=False` disetujui pengguna 17 Nov (D4).

## Komentar pengguna

untuk jawaban dan diskusi langsung dari file ini ja jika memang terlalu banyak baris melewati batas update yang terbaru aja jangan semua di masukin di sini, jadi aku udah jawab di sini kamu jawab langsung disini nanti aku jawab juga dari file ini, dan ingat dengan aturan di [claude.md](http://claude.md) 

**Tanggapan Claude:** Dipahami. Diskusi lewat file ini; bila kepanjangan, isi lama diganti versi terbaru. Semua
perubahan file tetap dikerjakan worker sesuai CLAUDE.md.
