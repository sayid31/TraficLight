# Pengukur antrean 1 kaki (isi zona per pita, tanpa jenis kendaraan)

Status: rencana
Tanggal plan: 2026-11-17
Terakhir diperbarui: 2026-11-17

## Tujuan

- Satu kamera mengukur **isi zona antrean kakinya sendiri** secara stabil, tanpa perlu tahu jenis kendaraan (motor,
  mobil, bus, truk tidak dibedakan).
- Hasilnya satu angka per detik: **isi zona %** (berapa bagian zona yang terisi kendaraan bersambung dari garis henti).
- Harus tetap benar saat antrean **bergerak keluar** (lampu hijau):
  - selama ekor antrean belum lewat, zona tetap terbaca penuh;
  - angka turun saat ekor antrean lewat dan bagian belakang zona mulai kosong.
- Angka ini yang dibaca algoritma lampu di SUMO (MP varian (c) membaca `isi_zona_persen`, lihat
  `plan/2026-11-14-riset-sumo-lampu.md`). Jadi definisi kamera dan SUMO harus sama.
- Plan ini **menggantikan Tugas D** (validasi panjang antrean) di `plan/2026-11-12-mvp-deteksi-yolo.md`. Tugas D
  memakai definisi lama (hanya kendaraan berhenti, 3 kategori kosong/sedang/panjang). Definisi baru di bawah dipakai
  sebagai gantinya. Bagian lain plan lama tetap ditunda.

### Tahapan produk (keputusan pengguna 17 Nov 2026)

| Tahap | Isi | Syarat lanjut |
|---|---|---|
| 1 kaki | Satu kamera mengukur isi zonanya sendiri (plan ini) | Lulus ukuran "stabil" (P3) |
| 2 kaki | 2 kamera timur–barat, satu kamera per kaki; algoritma membandingkan isi zona tiap kaki | 2 kaki stabil |
| 3 kaki | Tambah kaki ketiga | 3 kaki stabil |
| 4 kaki | Simpang penuh | – |

## Definisi (ditetapkan sebelum menilai)

Mengacu ke zona `antrean timur` dan garis henti `timur` di `asset/config.json`.

- **Pita**: zona dibagi N pita sejajar garis henti. Pita 1 = paling dekat garis henti. Tebal pita sama dalam
  piksel, jadi pita jauh mewakili jarak jalan lebih panjang (efek perspektif).
- **Pita terisi**: ada kendaraan yang menutup cukup banyak bagian pita (program: fraksi piksel berbeda dari latar
  ≥ `--strip-thresh`).
- **Bersambung**: pita terisi berturut-turut mulai dari garis henti. Celah kosong pendek (jarak antarkendaraan) masih
  dianggap bersambung. **Nilai toleransi celah mengikuti D2** (penyamaan definisi "bersambung" SUMO–kamera yang sedang
  dikerjakan di `sumo/`). Pita pertama boleh kosong sejauh toleransi celah (kendaraan terdepan berhenti agak di
  belakang garis).
- **Ujung antrean**: pita terakhir yang masih bersambung = kendaraan terakhir yang bersambung. Ditulis sebagai nomor
  pita 0–N (0 = kosong).
- **Isi zona %** = pita ujung ÷ N × 100. Contoh gambar pengguna: 8 dari 12 pita = sekitar 67 %.
- **Diam dan bergerak sama-sama dihitung.** Yang dinilai hanya "ada kendaraan bersambung atau tidak", bukan apakah
  kendaraan berhenti.
- **Batas zona**: zona hanya ±26–30 m. Bila antrean lebih panjang dari zona, terbaca 100 %. Kamera tidak tahu
  berapa panjang antrean di luar zona.
- Kendaraan yang tidak bersambung (terpisah celah lebih dari toleransi) **tidak** dihitung, walau ada di zona.

## Temuan: jumlah pita kode vs gambar pengguna

- Kode sekarang: `QueueMeter` di `asset/yolo_traffic.py` bawaan **20 pita** (`--strips 20`), `--gap-strips 2`,
  `--strip-thresh 0.3`, `--diff-thresh 30`.
- Gambar pengguna: **12 pita**.
- Belum diputuskan mana yang dipakai → P1.

## Keputusan yang dibutuhkan

| No | Pertanyaan | Pilihan | Saran |
|---|---|---|---|
| P1 | Jumlah pita | a) 12 seperti gambar; b) 20 bawaan kode; c) lain | **a) 12**. Lebih mudah ditandai manusia, tiap pita ±2–2,5 m (kira-kira satu mobil), cukup halus untuk algoritma. Toleransi celah (D2) disesuaikan dalam meter, lalu diubah ke jumlah pita. |
| P2 | Kunci jawaban (frame yang ditandai pengguna) | a) 60–100 frame; b) lebih sedikit (±40); c) lebih banyak | **a) ±80 frame**, hanya dari bagian latih/setel (0–874,8 s). Tersebar: antrean diam, antrean bergerak keluar, kosong/sepi, siang berbayang. Tambah ±40 frame dari bagian uji, ditandai **setelah** setelan dikunci. |
| P2b | Cara memilih frame | a) acak berstrata oleh program; b) dipilih pengguna | **a)**. Program memilih acak per kelompok (strata). Pengguna **tidak melihat angka program** sebelum selesai menandai (penilaian buta), agar penilaian tidak terpengaruh. |
| P3 | Ukuran "stabil" (disepakati **sebelum** menguji) | angka usulan di samping, boleh diubah | Lulus bila: (1) selisih program vs kunci jawaban ≤ 1 pita di ≥ 80 % frame, di bagian setel **dan** uji; (2) saat tidak ada perubahan nyata, loncatan angka antar detik ≤ 1 pita. |
| P4 | Izin mengubah `asset/` | a) izinkan; b) tidak | **a)**. Perlu mode tanpa YOLO dan alat kunci jawaban. Setelah disetujui, worker memperbarui ruang lingkup di `CLAUDE.md` (sekarang `asset/` hanya boleh diubah untuk target C). |
| P5 | Mode "hanya ukur antrean" (tanpa YOLO) | a) buat; b) tetap pakai `run` dengan YOLO | **a)**. Sekarang `run` selalu menjalankan YOLO (±4 FPS di CPU). Tanpa YOLO jauh lebih cepat, dan produk 1 kaki memang tidak butuh jenis kendaraan. |
| P6 | Latar adaptif (latar diperbarui otomatis) | a) nanti; b) sekarang | **a) nanti**. Pakai `asset/latar.png` statis dulu agar hasil mudah dibandingkan. Latar adaptif masuk plan sendiri bila bayangan/perubahan cahaya terbukti jadi masalah. |

## Langkah implementasi

Perkiraan waktu = waktu kerja worker, kecuali yang ditandai **(pengguna)**. Langkah 1 baru dimulai setelah P1–P6
dijawab.

1. **Alat ekspor frame berpita** (±1 jam). Skrip baru `asset/ekspor_pita.py`:
   - memilih frame acak berstrata dari bagian latih/setel saja (batas dibaca dari `asset/pembagian.yaml` lewat
     `asset/alat_data.py`), deterministik (seed tetap);
   - menggambar batas zona dan garis pita **bernomor** (1 = dekat garis henti), seperti gambar pengguna, **tanpa**
     warna/angka hasil program; overlay wajah diburamkan (`privasi` di `config.json`);
   - nama file diacak urutannya; strata dan angka program disimpan di file terpisah yang tidak dibuka pengguna;
   - membuat template CSV kunci jawaban `asset/kunci_antrean/kunci_setel.csv`, kolom: `file, waktu_s, pita_ujung,
     catatan` (`pita_ujung` 0–N diisi pengguna).
2. **(pengguna)** Menandai `pita_ujung` tiap frame (±80 frame, ±1–2 jam). Panduan singkat 1 halaman disertakan
   (contoh: gambar pengguna 17 Nov).
3. **Mode hanya ukur antrean** (±1–2 jam). Subperintah baru (mis. `antrean`) di `asset/yolo_traffic.py`:
   - memakai `QueueMeter` yang sama, tanpa memuat ultralytics;
   - keluaran CSV per detik: `waktu_s, pita_ujung, isi_zona_persen, okupansi_latar_persen`; opsi `--no-video`;
   - toleransi celah memakai nilai D2.
4. **Evaluasi otomatis** (±1 jam). Skrip `asset/evaluasi_antrean.py`:
   - selisih pita program vs kunci jawaban per frame; % frame dengan selisih ≤ 1 pita; rata-rata selisih;
   - per strata (diam, bergerak keluar, kosong, berbayang);
   - kestabilan: loncatan antar detik di potongan tanpa perubahan nyata.
5. **Setel** `--gap-strips` (dalam batas D2) dan `--strip-thresh` (juga `--diff-thresh` bila perlu) **hanya** di
   frame setel (±1 jam). Pilih nilai dengan % frame ≤ 1 pita tertinggi; seri → paling dekat bawaan. Lalu kunci.
6. **Uji akhir sekali** di bagian uji (880,8–1258,2 s) (±1 jam + **(pengguna)** menandai ±40 frame uji, ±1 jam).
   Pengguna menandai frame uji setelah setelan dikunci. Tidak boleh menyetel ulang setelah melihat hasil uji.
7. **Catat** di `asset/README.md`: tanggal, definisi, parameter, angka setel dan uji, lulus/tidak ukuran P3, folder
   hasil (±30 menit). Perbarui status plan ini.

Titik berhenti: setelah langkah 1 (sebelum pengguna menandai), setelah langkah 5 (setelan dikunci), dan setelah
langkah 7. Di tiap titik worker memberi ringkasan.

## Tahap berikutnya (garis besar)

- **2 kaki** (timur–barat, 2 kamera):
  - kalibrasi zona dan pita per kamera (sudut dan jarak kamera beda);
  - kunci jawaban per kamera, ukuran "stabil" yang sama;
  - **keadilan antar kamera**: bila satu kamera cenderung membaca lebih tinggi/rendah (bias), algoritma akan
    memihak kaki itu. Target B di plan SUMO menguji seberapa besar bias yang masih aman;
  - algoritma membandingkan isi zona tiap kaki, lalu memperpanjang atau memotong hijau.
- **3 kaki, lalu 4 kaki**: cara yang sama, satu kamera per kaki. Plan terpisah untuk tiap tahap.

## File yang terdampak

Hanya setelah P4 disetujui.

- `asset/yolo_traffic.py`: subperintah baru hanya ukur antrean (tanpa YOLO); `QueueMeter` tidak diubah kecuali nilai
  bawaan (pita, celah, ambang) sesuai P1 dan hasil setelan.
- `asset/ekspor_pita.py` (baru): ekspor frame berpita + template kunci jawaban.
- `asset/evaluasi_antrean.py` (baru): bandingkan program vs kunci jawaban.
- `asset/kunci_antrean/` (baru): frame berpita, `kunci_setel.csv`, `kunci_uji.csv`, file strata (rahasia sampai
  selesai menandai).
- `asset/tests/test_antrean_pita.py` (baru): tes sintetis (lihat verifikasi).
- `asset/README.md`: catatan uji.
- `CLAUDE.md`: ruang lingkup `asset/` diperbarui (oleh worker setelah P4 disetujui).
- `plan/2026-11-12-mvp-deteksi-yolo.md`: catatan bahwa Tugas D digantikan plan ini (oleh worker, setelah worker lain
  selesai menyentuh plan).

## Cara verifikasi

- Tes: `.\.venv\Scripts\python.exe -m pytest asset\tests -q` (semua tes lama tetap lulus). Tes baru dengan gambar
  sintetis (tanpa ultralytics):
  - zona kosong → 0 pita; zona penuh → N pita (100 %);
  - antrean bersambung dengan celah ≤ toleransi → tetap dihitung; celah lebih besar → berhenti di celah;
  - pita pertama kosong ≤ toleransi → antrean tetap terbaca;
  - "bergerak keluar": kendaraan bergeser maju tapi rapat → isi tetap; ekor lewat → isi turun;
  - mode tanpa YOLO tidak mengimpor ultralytics;
  - evaluasi: selisih pita dan % ≤ 1 pita dihitung benar dari data buatan;
  - ekspor frame: deterministik dan tidak pernah memilih waktu di bagian uji (kecuali mode uji).
- Uji video (perubahan deteksi di `asset/`):
  - cepat: `.\.venv\Scripts\python.exe asset\yolo_traffic.py antrean --video asset\clip_60s.mp4 --config
    asset\config.json --background asset\latar.png --out asset\hasil_antrean_pita --vid-stride 3 --no-video`
    (nama subperintah bisa berubah saat implementasi);
  - cek kolom CSV dan ringkasan saja, jangan cetak CSV panjang;
  - setel: frame setel di 0–874,8 s; uji akhir sekali di 880,8–1258,2 s.
- Definisi sama dengan SUMO: nilai toleransi celah dan cara hitung "bersambung" dicek cocok dengan D2 di `sumo/sensor.py`
  (`rantai_isi`).

## Risiko dan batasan

- **Bayangan** (pohon, gedung, kendaraan besar di lajur sebelah) bisa terbaca sebagai kendaraan. Strata "siang
  berbayang" dipakai untuk mengukur ini.
- **Malam dan hujan belum ada videonya.** Hasil plan ini hanya berlaku untuk siang cerah/berbayang; ditulis jujur di
  README.
- **Penyeberang, pedagang, kendaraan parkir/berhenti lama** di zona ikut terbaca sebagai antrean.
- **Kamera bergeser** sedikit saja membuat latar tidak cocok → angka naik semua. Perlu dicek berkala (nanti).
- **Zona pendek (±26–30 m)** cepat mentok 100 %. Antrean panjang di luar zona tidak terlihat.
- **Latar statis** (`asset/latar.png`): perubahan cahaya sepanjang hari membuat selisih latar naik. Latar adaptif
  ditunda (P6).
- **Perspektif**: pita jauh mewakili jarak lebih panjang; selisih 1 pita di belakang = beberapa meter lebih banyak
  daripada di depan.
- Kunci jawaban dari satu orang penilai; tidak ada penilai kedua untuk cek kesepakatan.
- Angka akurasi hanya diklaim setelah ada kunci jawaban (bukan dari tebakan).

## Komentar pengguna

P1:

P2:

P2b:

P3:

P4:

P5:

P6:

Lain-lain: pada P1,P2,P2b ini belum fahama aku apa maksdunya

## Hasil (diisi setelah selesai)

- Belum dikerjakan.
