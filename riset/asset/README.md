# Uji YOLO untuk menghitung kendaraan di persimpangan

Tujuan: menguji apakah YOLO bisa **mendeteksi kendaraan, menghitung jumlahnya, mengukur kepadatan zona, dan
menghitung kendaraan masuk/keluar** dari video persimpangan. Penggabungan dengan algoritma lampu
(Max Pressure, fuzzy) dikerjakan terpisah di SUMO dan **tidak** ada di folder ini.

## Aturan kerja

Aturan kerja (sesi utama sebagai orkestrator, perubahan dikerjakan oleh worker/subagent), konvensi, dan temuan penting
ada di `CLAUDE.md` di akar repo `TraficLight` (dua tingkat di atas folder ini). Baca itu sebelum mengubah kode atau dokumen.

Fitur baru wajib punya plan di `../../plan/` (aturan dan template di `../../plan/README.md`), ditulis setelah didiskusikan
dan sebelum diimplementasikan. Fitur yang tercatat di README ini dibuat sebelum aturan itu berlaku, jadi tidak punya plan.

## Isi folder

| File | Fungsi |
|---|---|
| `yolo_traffic.py` | `setup`: klik garis dan zona di satu frame, simpan ke config. `background`: buat gambar latar (jalan kosong). `run`: deteksi + pelacakan + penghitungan + panjang antrean |
| `bytetrack_padat.yaml` | Setelan tracker default untuk antrean padat (lihat "Deteksi motor di antrean padat") |
| `latar.png` | Gambar latar `videoCoba.mp4` (median 120 frame dari 0–874,8 detik, tanpa bagian uji), untuk ukur antrean. Dibuat ulang 12 Nov 2026 |
| `latar_lama_bocor.png` | Latar lama dari seluruh video (termasuk bagian uji). **Tidak dipakai lagi**; disimpan hanya sebagai catatan kebocoran |
| `kelas.yaml` | Sumber tunggal 5 kelas MVP (motor, mobil, bus, truk, lainnya), pemetaan COCO, warna, bobot PCU placeholder |
| `pembagian.yaml` | Batas waktu latih/validasi/uji `videoCoba.mp4` dan penyangga 6 detik |
| `alat_data.py` | Baca kelas/pembagian (PyYAML), bagian dari waktu/frame, penjaga bagian uji, baca frame, buram overlay wajah, abu-abu di luar zona |
| `ekspor_frame.py` | Ekspor frame untuk pelabelan di app.cvat.ai (YOLO 1.1): `--mode latih` (100 frame latih/validasi + pra-label yolo26s), `--mode uji --bagian uji` (40 frame uji, tanpa pra-label) |
| `bagi_dataset.py` | Bagi ekspor CVAT (YOLO) ke latih/validasi menurut waktu di nama file; menolak frame uji dan penyangga |
| `pedoman_label.md` | Pedoman pelabelan (definisi kelas, kasus batas, aturan kotak/zona, langkah app.cvat.ai) |
| `dataset/` | Paket pelabelan: `cvat_latih/` + `cvat_latih.zip`, `cvat_uji/` + `cvat_uji.zip`, `frame_latih.csv`, `frame_uji.csv`. Nanti juga `ekspor_cvat/` (hasil label dari CVAT) dan `yolo/` + `yolo.zip` (dari `bagi_dataset.py`) |
| `hasil_konfirmasi/` | `konfirmasi_area_lain.jpg` (gambar konfirmasi tahap 1, poligon lama tanpa lajur kiri), `cek_ekspor_latih.jpg` dan `cek_ekspor_uji.jpg` (cek visual paket CVAT, ≤ 640 px) |
| `evaluate_counts.py` | Bandingkan `summary.json` dengan hitungan manual (`ground_truth.csv`), hitung MAE dan MAPE |
| `diagnose_tracks.py` | Diagnosis: catat tiap deteksi di sekitar garis (ID, kelas, conf, sisi garis) di awal video, untuk mencari sebab kendaraan tidak terhitung |
| `tests/` | Tes pytest logika penghitungan, alat data, ekspor frame, dan pembagi dataset (tanpa YOLO, data sintetis) |
| `config.json` | Garis "timur" (diperpanjang ke kiri 12 Nov 2026 sampai menutup lajur kiri zona antrean, segaris dengan garis lama), zona "antrean timur" (garis henti "timur"), zona "area lain" (jalan di depan kamera + lajur kiri zona antrean; disetujui pengguna), `privasi` (lingkaran wajah, disetujui), `margin_abu_px` untuk `videoCoba.mp4`. Sejak zona "area lain" ditambahkan, `run` juga menulis kolom `area lain_*` |
| `config_kosong.json` | Config tanpa garis/zona, dipakai untuk uji deteksi saja |
| `config_demo.json` | Config demo: garis `H_tengah`, `V_tengah`, dan zona `Tengah` di tengah frame. Menurut catatan di filenya, posisinya ditebak secara geometris dan tidak disesuaikan dengan jalan di video |
| `ground_truth_template.csv` | Template hitungan manual (kolom `garis,arah,jumlah`) |
| `hitungan_manual/` | Hitungan manual K13 (sejak 16 Nov 2026): `template_k13.csv` (kendaraan keluar garis "timur" per kelas per menit, 0–600 s), `CARA_MENGHITUNG.md`, `ringkas_k13.py` (lihat "5. Hitungan manual K13") |
| `hasil_banding/` | Hasil perbandingan model n vs s (lihat bawah), dan sejak 14 Nov 2026 perbandingan detektor target C (lihat "Perbandingan detektor (target C)") |
| `banding_detektor.py` | Target C: gambar untuk hitungan manual, jalankan beberapa detektor (bobot COCO) di 20 frame validasi, evaluasi terhadap `hasil_banding/kunci_jawaban.csv` |
| `hasil_uji/` | Uji `run` 11 Nov 2026 dengan video keluaran (yolo26n, conf 0.25, `bytetrack.yaml`, `config_kosong.json`, klip 60 detik): `annotated.mp4`, CSV, `summary.json`, log |
| `hasil_config/` | Uji `run` dengan `config.json`, yolo26n dan yolo26s, setelan lama (lihat "Dengan `config.json`") |
| `hasil_demo/` | Uji `run` dengan `config_demo.json` (lihat "Uji dengan `config_demo.json`") |
| `hasil_diag/` | CSV dari `diagnose_tracks.py` (11 Nov 2026). Nama file menunjukkan variasi model, imgsz, conf, stride, atau tracker |
| `hasil_antrean/` | Uji `run` dengan setelan default baru (yolo26s, conf 0.1, `bytetrack_padat.yaml`, antrean). **Dibuat dengan latar lama (bocor)** |
| `videoCoba.mp4`, `clip_60s.mp4` | Video uji dan potongan 60 detik pertamanya |
| `traffic-light-temuan.md` | Rangkuman temuan tentang lampu lalu lintas adaptif (10 Nov 2026), bukan bagian dari kode |
| `../../CLAUDE.md` | Aturan kerja orkestrator/worker, konvensi, dan temuan penting |
| `../../plan/` | Plan fitur baru, satu file per fitur (`<YYYY-MM-DD>-<nama-fitur>.md`). Aturan dan template di `../../plan/README.md` |
| `../../_eksperimen/` | Skrip uji sekali pakai dan gambar cek dari sesi sebelumnya (12 Nov 2026). Tidak dipakai kode utama, boleh dihapus |

## Instalasi (sudah diuji, Windows 11, CPU)

Dari folder `TraficLight` (induk folder ini):

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install ultralytics opencv-python numpy pytest pyyaml
```

Versi yang terpasang saat diuji: Python 3.14.2, ultralytics 8.4.210, torch 2.15.0+cpu, opencv 5.0.0, numpy 2.5.4,
PyYAML 6.0.3 (dipakai `alat_data.py` untuk membaca `kelas.yaml`/`pembagian.yaml`; dipasang 12 Nov 2026).
Saat pertama dijalankan dengan `bytetrack.yaml`, ultralytics memasang paket `lap` secara otomatis.
Bobot model (`yolo26n.pt`, `yolo26s.pt`) ada di `models/` (akar repo); bawaan `--model` kini `models/yolo26s.pt`.

Perintah di bawah memakai `py` sebagai singkatan dari `.\.venv\Scripts\python.exe` dan dijalankan dari folder `TraficLight`.

## Pemakaian

### 1. Tes logika penghitungan dan alat data (sudah diuji 12 Nov 2026: 91 lulus)

```powershell
.\.venv\Scripts\python.exe -m pytest riset\asset\tests -q
```

### 2. Gambar garis dan zona (BELUM DIUJI, interaktif, jalankan sendiri)

```powershell
.\.venv\Scripts\python.exe riset\asset\yolo_traffic.py setup --video riset\asset\videoCoba.mp4 --config riset\asset\config.json
```

Di jendela yang muncul:
- `l` lalu klik **2 titik ujung garis** + **1 titik di sisi asal kendaraan** (sisi ini menentukan arah "masuk").
  Nama garis diketik di terminal.
- `z` lalu klik titik-titik sudut zona, tekan **Enter** untuk selesai. Nama zona diketik di terminal.
- `u` hapus terakhir, `s` simpan, `q` keluar. Tekan `s` sebelum `q`.

Setelah nama zona, terminal menanyakan **garis henti**: ketik nama garis di mulut antrean (mis. `timur`) agar
panjang antrean zona itu diukur, atau kosongkan. Di config tersimpan sebagai `"garis_henti": "timur"`.

### 2b. Buat gambar latar untuk ukur antrean (sudah diuji)

```powershell
.\.venv\Scripts\python.exe riset\asset\yolo_traffic.py background --video riset\asset\videoCoba.mp4 --start 0 --end 874.8 --out riset\asset\latar.png
```

Gambar latar = median 120 frame yang tersebar rata di rentang `--start`/`--end`, sehingga kendaraan hilang dan tersisa
jalan kosong. Untuk `videoCoba.mp4` rentangnya **wajib** 0–874,8 detik (bagian latih + validasi dengan penyangga, lihat
`pembagian.yaml`); bagian uji (≥ 880,8 detik) tidak boleh dipakai. Tanpa `--end`, seluruh video terpakai.

Kebocoran lama (dicatat 12 Nov 2026): latar sebelumnya dibuat dari seluruh video, termasuk bagian uji. Latar itu
disimpan sebagai `latar_lama_bocor.png` dan tidak dipakai lagi. `latar.png` dibuat ulang 12 Nov 2026 dengan perintah di
atas (median 120 frame); dicek dengan 1 gambar dikecilkan: zona "antrean timur" terlihat kosong. Hasil di
`hasil_antrean/` dibuat dengan latar lama (bocor). Ambang antrean (`--gap-strips 2` dll.) juga disetel dengan melihat
frame dari seluruh video; disetel ulang di Tugas D plan MVP.
**Buka gambarnya dan pastikan zona antrean kosong.** Bila masih ada kendaraan (mis. antrean hampir selalu penuh),
pakai rentang waktu lain dengan `--start`/`--end` (detik), atau ganti dengan screenshot saat jalan kosong.
Buat ulang bila kamera bergeser atau pencahayaan sangat berbeda (pagi vs sore, hujan).

### 2c. Ekspor frame untuk pelabelan (sudah dijalankan 12 Nov 2026; impor ke CVAT belum diuji)

Plan MVP Tugas A langkah 4–5. Pedoman pelabelan: `pedoman_label.md`.

```powershell
# Paket latih/validasi: 100 frame + pra-label yolo26s (±2 menit di CPU)
.\.venv\Scripts\python.exe riset\asset\ekspor_frame.py --mode latih --device cpu --gambar-cek riset\asset\hasil_konfirmasi\cek_ekspor_latih.jpg
# Paket uji: 40 frame tanpa pra-label (±30 detik). --bagian uji wajib ditulis
.\.venv\Scripts\python.exe riset\asset\ekspor_frame.py --mode uji --bagian uji --gambar-cek riset\asset\hasil_konfirmasi\cek_ekspor_uji.jpg
```

Tambahkan `--timpa` untuk mengganti paket lama. Default: `--seed 0`, `--langkah 2` (kandidat tiap 2 detik),
`--jarak-min 6`, `--conf 0.25`, `--imgsz 960`, `--model yolo26s.pt`, `--porsi-validasi 0.2`, `--porsi-padat 0.7`,
`--ambang-antrean 50`, `--ambang-motor 10`, `--kuota-uji 14,13,13`. Pilihan frame deterministik (seed tetap; dicek:
dua kali `--mode uji` menghasilkan `frame_uji.csv` yang identik).

Cara kerja:
- **Mode latih**: kandidat tiap 2 detik di latih (0–698,6 s) dan validasi (710,6–874,8 s); frame bagian uji dan
  penyangganya ditolak penjaga. Tiap kandidat dideteksi yolo26s (conf 0,25) dan diukur `QueueMeter`. Padat = antrean
  ≥ 50% atau motor terdeteksi di zona antrean ≥ 10; lainnya sepi_sedang. Dipilih 80 latih + 20 validasi, 70% padat.
  Pra-label = kotak yang dipetakan lewat `kelas.yaml` dan titik tengah bawahnya di area yang tidak diabu-abukan.
- **Mode uji**: kandidat tiap 2 detik di 886,8–1258,2 s, tanpa YOLO. Strata dari `QueueMeter`: sepi = 0%, sedang
  = > 0 dan < 50%, padat = ≥ 50%; target 14/13/13. Bila satu strata tidak cukup (karena jarak 6 detik), sisanya diisi
  strata lain dan jumlah nyata dicatat di CSV.
- `QueueMeter` di kedua mode memakai latar baru (`latar.png`) tetapi **ambang lama** (`--diff-thresh 30`,
  `--strip-thresh 0.3`, `--gap-strips 2`, yang disetel dengan melihat frame seluruh video). Ambang ini disetel ulang di
  Tugas D. Di sini ia **hanya** dipakai untuk memilih strata, bukan untuk mengukur apa pun.
- Semua frame: overlay wajah diburamkan, lalu area di luar (antrean timur ∪ area lain) + 40 px diabu-abukan.
- Frame dibaca berurutan dari awal video (tanpa seek). Dicek pada frame 9000 dan 21150: hasilnya identik piksel demi
  piksel dengan `alat_data.baca_frame` (seek), jadi evaluasi nanti bisa membaca frame yang sama dari video.

Hasil 12 Nov 2026 (folder `dataset/`):

| Paket | Frame | Komposisi | Pra-label |
|---|---|---|---|
| `cvat_latih/`, `cvat_latih.zip` (10,6 MB), `frame_latih.csv` | 100: latih 80 (2–696 s), validasi 20 (710,6–870,6 s) | latih 56 padat + 24 sepi_sedang; validasi 14 padat + 6 sepi_sedang | 1522 kotak: motor 611, mobil 594, bus 14, truk 303, lainnya 0 (7–26 per frame) |
| `cvat_uji/`, `cvat_uji.zip` (3,7 MB), `frame_uji.csv` | 40 (888,8–1250,8 s) | sepi 12, sedang 13, padat 15 (sepi kurang 2: hanya 37 kandidat sepi dan berkelompok dalam waktu) | tidak ada |

Catatan:
- Semua 70 frame "padat" masuk karena antrean ≥ 50%. Motor yang terdeteksi yolo26s (conf 0,25) di zona antrean paling
  banyak 5 per frame (rata-rata 0,75), jadi syarat "motor ≥ 10" tidak pernah terpenuhi. Kolom `skor_kepadatan` di
  `frame_latih.csv` = jumlah motor itu; `antrean_persen` = keluaran `QueueMeter`.
- Pra-label banyak yang salah (mis. kios dan minibus terbaca `truk`) dan banyak motor padat terlewat. Pra-label
  bukan ground truth; pengguna wajib mengoreksi.
- Uji putar balik: `cvat_latih.zip` langsung diberikan ke `bagi_dataset.py` (seolah hasil CVAT) → latih 80 frame,
  validasi 20 frame, jumlah kotak sama dengan pra-label. `cvat_uji.zip` tidak bisa dibagi (tanpa label; setelah
  dilabeli akan ditolak sebagai bagian uji).
- **Jangan membuka `frame_uji.csv`** sebelum penilaian antrean buta di Tugas D: isinya strata dan antrean % program.

Langkah pengguna (detail di `pedoman_label.md` bagian 4):
1. Di app.cvat.ai buat **proyek privat** (workspace pribadi) dengan 5 label *Rectangle* berurutan sesuai `kelas.yaml`:
   `motor`, `mobil`, `bus`, `truk`, `lainnya`.
2. Tugas `latih_validasi`: unggah `dataset\cvat_latih\obj_train_data\*.jpg` (*Image quality* 100), lalu
   **Upload annotations → YOLO 1.1** dengan `dataset\cvat_latih.zip`. Koreksi pra-label dan tambah kotak yang
   terlewat sesuai pedoman.
3. Tugas `uji`: unggah `dataset\cvat_uji\obj_train_data\*.jpg`, tanpa anotasi. Labeli dari nol.
4. Ekspor kedua tugas dengan **Export task dataset → YOLO 1.1**.
5. Simpan hasilnya sebagai `dataset\ekspor_cvat\latih_validasi.zip` dan `dataset\ekspor_cvat\uji.zip`.
6. Bagi paket latih/validasi (paket uji **tidak** diberikan ke perintah ini):
   ```powershell
   .\.venv\Scripts\python.exe riset\asset\bagi_dataset.py --masukan riset\asset\dataset\ekspor_cvat\latih_validasi.zip --gambar riset\asset\dataset\cvat_latih
   ```

### 3. Jalankan deteksi dan penghitungan (sudah diuji dengan `config_kosong.json`, `config_demo.json`, dan `config.json`)

Uji cepat (klip 1 menit, tanpa video keluaran). Catatan: isi `hasil_uji/` saat ini dibuat 11 Nov 2026 dengan setelan
lama (yolo26n, conf 0.25, `bytetrack.yaml`) dan dengan video keluaran. Perintah ini dengan default sekarang akan menimpanya.

```powershell
.\.venv\Scripts\python.exe riset\asset\yolo_traffic.py run --video riset\asset\clip_60s.mp4 --config riset\asset\config_kosong.json --out riset\asset\hasil_uji --device cpu --vid-stride 3 --no-video
```

Dengan garis, zona, dan ukur antrean (sudah diuji, hasil di `hasil_antrean/`):

```powershell
.\.venv\Scripts\python.exe riset\asset\yolo_traffic.py run --video riset\asset\clip_60s.mp4 --config riset\asset\config.json --background riset\asset\latar.png --out riset\asset\hasil_antrean --device cpu --vid-stride 3
```

Default sejak 12 Nov 2026: `--model models/yolo26s.pt --conf 0.1 --tracker riset\asset\bytetrack_padat.yaml`. Untuk setelan lama:
`--model models/yolo26n.pt --conf 0.25 --tracker bytetrack.yaml`.

Hasil di folder `--out`:
- `summary.json`: meta (versi ultralytics, model, parameter), FPS, deteksi per kelas, hitungan masuk/keluar per garis
- `per_interval.csv`: per 10 detik, kepadatan zona dan hitungan garis. Zona dengan antrean menambah kolom
  `_antrean_persen_rata2`, `_antrean_persen_maks`, dan `_okupansi_latar_persen_rata2`
- `events.csv`: tiap hitungan garis (waktu detik, garis, arah, track ID, kelas), untuk dicocokkan dengan video
- `annotated.mp4`: video beranotasi (tidak dibuat bila `--no-video`). Waktu di video sama dengan `waktu_detik` di `events.csv`

Arah: **masuk** = kendaraan datang dari sisi titik ke-3 yang diklik saat `setup` (`"from"` di config), **keluar** = sebaliknya.
(Plan MVP membalik label ini di Tugas C: melintas dari sisi antrean = keluar.) Sejak 12 Nov 2026 garis "timur"
diperpanjang ke kiri (a = (715, 323), segaris dengan garis lama), sehingga kendaraan di lajur kiri zona antrean yang
datang dari persimpangan juga melintasi garis. Dengan label sekarang mereka tercatat "keluar"; setelah Tugas C
"masuk". Hasil `hasil_*` lama dibuat dengan garis pendek. `QueueMeter` tidak berubah karena garisnya segaris.

Diagnosis (sudah diuji):

```powershell
.\.venv\Scripts\python.exe riset\asset\diagnose_tracks.py --video riset\asset\clip_60s.mp4 --config riset\asset\config.json --model models/yolo26s.pt --seconds 5 --out riset\asset\hasil_diag\diag.csv
```

Catatan dari uji 0–5 detik (`hasil_diag/`): pada `--tracker tracktrack.yaml` (default ultralytics 8.4.210) hanya 1 truk
yang muncul di sekitar garis, jadi tracker itu belum dipakai. imgsz 1280 malah membuat ID motor lebih sering terputus
dibanding 960.

Default `diagnose_tracks.py`: `--model models/yolo26s.pt`, `--conf 0.1`, `--tracker` `bytetrack_padat.yaml`, `--imgsz 960`,
`--vid-stride 3`, `--device cpu`, `--seconds 5`, `--margin 80` (piksel di sekitar garis), `--out diag.csv`.
File di `hasil_diag/` dibuat 11 Nov 2026; nama filenya menunjukkan setelan yang dipakai saat itu.

Argumen penting `run`:
- `--model` (default `models/yolo26s.pt`), `--conf` (default 0.1), `--tracker` (default `bytetrack_padat.yaml` di folder ini;
  bawaan ultralytics: `bytetrack.yaml`), `--imgsz` (default 960)
- `--vid-stride` (proses tiap n frame, default 1), `--device` (default otomatis dari ultralytics; `cpu`, `0` untuk GPU
  NVIDIA, `mps` untuk Mac), `--interval` (detik per baris CSV, default 10)
- `--anchor` (`bottom` atau `center`, default `bottom`), `--still-sec` (default 1,5), `--still-frac` (default 0,004),
  `--pcu` (mis. `motor=0.25,mobil=1`), `--show`, `--no-video`
- Antrean: `--background` (gambar latar; tanpa ini antrean tidak diukur), `--diff-thresh` (selisih warna 0–255,
  default 30), `--strip-thresh` (fraksi piksel bukan latar agar pita terisi, default 0,3), `--strips` (jumlah pita,
  default 20), `--gap-strips` (pita kosong berturut-turut yang masih dianggap antrean, default 2)

### 4. Hitung galat terhadap hitungan manual

1. Salin `ground_truth_template.csv` menjadi `ground_truth.csv`.
2. Tonton klip yang sama dengan yang diproses YOLO, hitung manual kendaraan yang melewati tiap garis per arah.
   Nama garis harus sama dengan di `config.json`, arah `masuk` atau `keluar`. Contoh baris: `Utara,masuk,42`.
3. Jalankan:

```powershell
.\.venv\Scripts\python.exe riset\asset\evaluate_counts.py --summary riset\asset\hasil_uji\summary.json --truth riset\asset\ground_truth.csv
```

Status: **belum diuji** dengan data nyata, karena `ground_truth.csv` belum ada.

### 5. Hitungan manual K13 (kendaraan keluar per menit, 16 Nov 2026)

Plan: `../../plan/2026-11-14-riset-sumo-lampu.md`, K13. Panduan untuk pengguna: `hitungan_manual/CARA_MENGHITUNG.md`.
Pengguna menghitung dengan mata kendaraan yang keluar dari antrean timur melewati garis "timur" (titik tengah bawah),
per kelas `kelas.yaml`, per menit. Gunanya: kalibrasi permintaan dan komposisi kelas di SUMO; menit 0–60 s juga bisa
jadi `ground_truth.csv` untuk `clip_60s.mp4`.

- `template_k13.csv`: kolom `menit_ke,mulai_detik,selesai_detik,motor,mobil,bus,truk,lainnya,catatan`, 10 baris
  0–600 s (bagian latih; menit 1 = `clip_60s.mp4`). Jendela boleh digeser asal di 0–874,8 s. Formatnya beda dengan
  `ground_truth_template.csv` (per menit dan per kelas, bukan satu total per garis/arah).
- `ringkas_k13.py` (tanpa ultralytics, tidak membuka video): total dan komposisi % per kelas, kend/jam rata-rata dan
  puncak per menit, PCU/jam (bobot placeholder). Menolak sel kosong, bukan bilangan bulat, baris tumpang tindih, dan
  baris di atas 874,8 s (`alat_data.tolak_rentang_uji`). Pemisah `;`/desimal koma dari Excel bisa dibaca.
  `--ground-truth PATH --rentang 0 60` menulis `garis,arah,jumlah` untuk `evaluate_counts.py`; default `--arah masuk`,
  karena `yolo_traffic.py` sekarang memberi label `masuk` pada kendaraan dari sisi antrean (`"from"`).

```powershell
.\.venv\Scripts\python.exe riset\asset\hitungan_manual\ringkas_k13.py --masukan riset\asset\hitungan_manual\hitungan_k13.csv
```

Status: template dan skrip siap; **hitungan belum diisi**, jadi belum ada angka. Tes: `tests/test_ringkas_k13.py`
(18 tes, CSV sintetis); total 145 lulus (16 Nov 2026).

## Asumsi yang memengaruhi hasil (perlu dikonfirmasi)

| Asumsi | Nilai sekarang | Pengaruh |
|---|---|---|
| Posisi garis dan zona | `config.json`: garis "timur" (715,323)–(1065,375), zona "antrean timur" (garis henti "timur"), zona "area lain" | Hitungan masuk/keluar, kepadatan, dan antrean hanya untuk area ini |
| Arah lajur kiri zona antrean | Menjauhi persimpangan (ke atas gambar). Dari optical flow 140 titik waktu bagian latih (0–695 s): 80–100% gerakan di x ±760–890, y 140–360 mengarah ke atas, sedangkan di zona antrean ke bawah | Kendaraan lajur ini dihitung di garis "timur" sebagai arah dari persimpangan; tidak dicek dengan menonton video |
| Strata padat paket latih | Antrean (`QueueMeter`, ambang lama) ≥ 50% atau motor terdeteksi ≥ 10 | Dalam praktik hanya syarat antrean yang terpenuhi (lihat 2c) |
| Model dan ambang | yolo26s, `--conf 0.1`, `bytetrack_padat.yaml` | Lebih banyak motor tertangkap, tetapi deteksi palsu naik (mis. kios di kanan bawah terdeteksi "truk") dan hanya ~4 FPS di CPU |
| Antrean | Selisih warna > 30 (`--diff-thresh`), pita terisi bila ≥ 30% pikselnya berbeda (`--strip-thresh`), 20 pita (`--strips`), celah ≤ 2 pita (`--gap-strips`) | Lihat bagian "Panjang antrean" |
| Titik jangkar kendaraan | Tengah sisi bawah kotak (`--anchor bottom`) | Titik inilah yang harus melewati garis dan berada di zona |
| Ambang "menunggu" | Diam ≥ 1,5 detik (`--still-sec`) dengan gerak < 0,4% diagonal frame (`--still-frac`) | Jumlah kendaraan menunggu per zona |
| Okupansi zona | Luas gabungan kotak deteksi di dalam zona ÷ luas zona | Kotak lebih besar dari kendaraan, terutama dari sudut miring, jadi okupansi cenderung lebih tinggi |
| Kelas kendaraan | COCO: 2 mobil, 3 motor, 5 bus, 7 truk | Kendaraan lain (bajaj, becak, pikap) masuk ke kelas terdekat atau tidak terdeteksi |
| `vid_stride` | 3 (10 frame/detik dari video 30 fps) pada uji di bawah | Stride besar mempercepat, tetapi kendaraan cepat bisa melompati garis tanpa terlacak |
| Bobot PCU | mobil 1, motor 0,25, bus 1,2, truk 1,3 | **Placeholder, bukan nilai resmi.** Ganti sesuai pedoman (mis. PKJI) sebelum dipakai di laporan |

## Perbandingan model

Diuji 11 Nov 2026 pada `clip_60s.mp4` (60 detik pertama `videoCoba.mp4`, 1280×574, 30 fps) dengan
`config_kosong.json`. Parameter sama untuk kedua model: ultralytics 8.4.210, `imgsz=960`, `conf=0.25`,
`tracker=bytetrack.yaml`, `vid_stride=3` (600 frame diproses), `device=cpu` (laptop tanpa GPU NVIDIA).
Hasil lengkap: `hasil_banding/yolo26n/summary.json` dan `hasil_banding/yolo26s/summary.json`.

| Model | FPS (CPU) | Rata-rata deteksi per frame: mobil / motor / bus / truk | ID unik terlacak: mobil / motor / bus / truk |
|---|---|---|---|
| yolo26n.pt | 11,59 | 3,73 / 1,15 / 0,43 / 3,13 | 39 / 51 / 7 / 40 |
| yolo26s.pt | 4,83 | 3,79 / 6,97 / 0,34 / 4,26 | 37 / 103 / 16 / 58 |

Cara membaca:
- **FPS** = frame yang diproses per detik waktu nyata, termasuk memuat model, decoding video, dan pelacakan.
  Dengan `vid_stride=3`, video 30 fps butuh 10 fps agar setara real-time: n mampu, s tidak (di CPU ini).
- **Rata-rata deteksi per frame** = berapa kendaraan per kelas terlihat di satu frame. Ini angka paling stabil untuk dibandingkan.
- **ID unik** = berapa track ID per kelas. Angka ini **bukan** jumlah kendaraan: tracker bisa memberi ID baru
  untuk kendaraan yang sama setelah tertutup, sehingga angkanya bisa lebih besar dari kenyataan.

Temuan (tanpa ground truth, jadi **belum ada angka akurasi**):
- Model s mendeteksi motor sekitar 6× lebih banyak per frame daripada n (6,97 vs 1,15). Kemungkinan n
  melewatkan banyak motor yang kecil atau rapat. Tetapi sebagian deteksi s bisa juga salah. Hanya hitungan
  manual yang bisa memastikan.
- Deteksi truk tinggi di kedua model (3–4 per frame). Belum dicek apakah ini truk sungguhan atau pikap/minibus
  yang dikelaskan sebagai truk.
- Uji ini memakai `config_kosong.json`, jadi tidak ada hitungan masuk/keluar dan kepadatan zona. Keduanya diuji
  kemudian dengan `config.json` (`hasil_config/`, bagian berikut) dan dengan setelan baru (`hasil_antrean/`).

### Uji dengan `config_demo.json`

Dijalankan 11 Nov 2026 (menurut waktu file) pada `clip_60s.mp4`, parameter sama seperti di atas, dengan video keluaran.
Hasil: `hasil_demo/yolo26n/` dan `hasil_demo/yolo26s/` (`annotated.mp4`, `per_interval.csv`, `summary.json`; tanpa
`events.csv`) serta `log_yolo26n.txt` dan `log_yolo26s.txt`. Garis dan zona di `config_demo.json` ditebak di tengah frame
dan tidak disesuaikan dengan jalan, jadi hitungannya **tidak bermakna** sebagai data lalu lintas. Tujuan uji ini tidak
tercatat selain catatan "DEMO" di config.

### Dengan `config.json` (garis "timur", zona "antrean timur")

Diuji 11 Nov 2026 pada `clip_60s.mp4`, parameter sama seperti di atas, dengan video keluaran.
Hasil: `hasil_config/yolo26n/` dan `hasil_config/yolo26s/`.

| Model | FPS (CPU, dengan video keluaran) | timur masuk | timur keluar | Zona: rata-rata kendaraan / menunggu / okupansi |
|---|---|---|---|---|
| yolo26n.pt | 10,41 | 1 (1 motor) | 0 | 0,0–0,23 / 0 / 0–5,5 % |
| yolo26s.pt | 4,10 | 6 (6 motor) | 0 | 2,6–3,7 / 1,0–3,5 / 21–27 % |

- Model n hampir tidak mendeteksi apa pun di zona ini (sejak detik 20 nilainya 0), sedangkan s melihat sekitar 3 kendaraan,
  sebagian besar motor yang diam. Kemungkinan objek di area ini kecil di gambar sehingga n melewatkannya.
- **Akurasi belum diketahui.** Perlu hitungan manual garis "timur" pada `clip_60s.mp4` di `ground_truth.csv`.

### Deteksi motor di antrean padat (12 Nov 2026)

Masalah: pada setelan lama (yolo26n, conf 0.25) zona "antrean timur" tertulis `n=0` padahal berisi antrean penuh.
Hitungan mata pada detik 25 `clip_60s.mp4`: sekitar **25–30 motor dan 1 mobil** di zona. Jumlah yang terdeteksi
di zona (satu frame, detik 5/15/25/40, tanpa tracker):

| Model | Frame penuh conf 0.25 | Frame penuh conf 0.1 | Crop zona diperbesar, conf 0.25 |
|---|---|---|---|
| yolo26n | 0 | 0–4 | 1–3 |
| yolo26s | 3–5 | 8–11 | 1–4 |

Motor di zona ini kecil (±15–25 piksel), saling menutupi, dan videonya buram. Memperbesar crop zona tidak membantu.
Yang membantu: model s + conf 0.1. Tetapi menurunkan `--conf` saja hampir tidak berpengaruh, karena `bytetrack.yaml`
bawaan membuang deteksi lemah. Uji 20 detik pertama (yolo26s, conf 0.1, stride 3), rata-rata kendaraan di zona:

| Tracker | Rata-rata di zona |
|---|---|
| `bytetrack.yaml` (ambang 0.25, fuse_score True), conf 0.25 | 3,21 |
| `bytetrack.yaml`, conf 0.1 | 3,67 |
| ambang 0.1, fuse_score True | 3,35 |
| **ambang 0.1, fuse_score False, match 0.9 (`bytetrack_padat.yaml`)** | **7,32** |
| tanpa tracker (deteksi mentah) | 7,67 |

Hasil penuh 60 detik dengan setelan baru (`hasil_antrean/`): rata-rata **7–10 kendaraan** di zona per interval 10 detik
(sebelumnya 0–0,23 dengan n, 2,6–3,7 dengan s + tracker bawaan), garis "timur" masuk 8 motor. Ini masih sekitar
sepertiga dari kenyataan, jadi jumlah per kendaraan di antrean padat **tetap terlalu rendah**. Agar akurat, model perlu
di-fine-tune dengan frame berlabel dari kamera ini. Kelas "truk" naik ke 6,4 per frame, sebagian deteksi palsu.

### Panjang antrean (tanpa YOLO)

Karena jumlah kendaraan di antrean padat tidak bisa diandalkan, zona dengan `garis_henti` juga diukur dengan cara lain.
Tiap frame dibandingkan dengan `latar.png`. Zona dibagi 20 pita sejajar garis henti, dan pita "terisi" bila ≥ 30% pikselnya
berbeda dari latar. **Antrean %** = pita terisi berturut-turut mulai dari garis henti ÷ 20, dengan celah sampai 2 pita kosong
masih dianggap tersambung. Di video, bagian antrean diarsir merah.

Kenapa celah 2 pita: pada zona ini, pita 0–1 (tepat di garis henti) hampir selalu kosong karena kendaraan berhenti sedikit
di belakang garis, dan pita 14–15 hampir selalu rendah karena tertutup pipa yang melintang di atas jalan. Dengan celah 1 pita,
banyak frame antrean penuh terbaca 0%.

Pengecekan visual pada 24 frame yang tersebar di `videoCoba.mp4`: jalan kosong terbaca 0%, antrean padat 95–100%, kendaraan
yang hanya ada di separuh jauh zona terbaca 0% (memang bukan antrean dari garis henti). Hasil 60 detik `clip_60s.mp4`:
antrean rata-rata 58% pada 10 detik pertama, lalu 95–100%.

Batasan:
- **Tidak membedakan kendaraan diam dan bergerak.** Arus padat saat hijau juga terbaca sebagai antrean. Pakai bersama fase
  lampu (ukur saat merah) atau kolom `menunggu`.
- **Persen pita, bukan meter.** Pita sama tebal dalam piksel, dan karena perspektif, pita yang jauh dari kamera mewakili jalan
  lebih panjang. 100% artinya antrean mencapai ujung zona; panjangnya bisa lebih dari itu.
- Bayangan, genangan, dan perubahan cahaya besar bisa terbaca sebagai kendaraan. Buat ulang `latar.png` bila perlu.
- Ambang belum dikalibrasi terhadap hitungan manual panjang antrean.

## Perbandingan detektor (target C, 14 Nov 2026)

Plan: `../../plan/2026-11-14-riset-sumo-lampu.md`, bagian "Target C". Skrip: `banding_detektor.py`. Hasil: `hasil_banding/`.
**Akurasi belum diketahui sampai `hasil_banding/kunci_jawaban.csv` diisi** (hitungan manual pengguna). Angka di bawah
hanya banyaknya deteksi, bukan ketepatan.

```powershell
.\.venv\Scripts\python.exe riset\asset\banding_detektor.py siapkan        # 20 gambar hitung/ + template kunci_jawaban.csv
.\.venv\Scripts\python.exe riset\asset\banding_detektor.py deteksi        # semua model, conf 0.1 dan 0.25
.\.venv\Scripts\python.exe riset\asset\banding_detektor.py evaluasi --kunci riset\asset\hasil_banding\kunci_jawaban.csv
```

Parameter:
- Frame: 20 frame bagian validasi dari `dataset/frame_latih.csv` (710,6–870,6 s), dibaca utuh dari `videoCoba.mp4`
  per indeks (tidak diabu-abukan, tanpa buram wajah, seperti `run`). Penjaga `alat_data.tolak_uji` (dengan penyangga)
  menolak bagian uji. `frame_uji.csv` tidak dibaca.
- Hitung: deteksi dipetakan ke `kelas.yaml` lewat nama kelas COCO (car, motorcycle/motorbike, bus, truck, bicycle);
  dihitung di zona "antrean timur" bila titik tengah bawah kotak di poligon (`cv2.pointPolygonTest >= 0`, aturan sama
  dengan `run`). conf tetap 0,1 dan 0,25 (tidak disetel). Waktu = ms/frame inferensi CPU (termasuk pra/pascaproses,
  tanpa muat model, 1 inferensi pemanasan tidak dihitung), torch 8 thread.
- Model/varian: yolo26n dan yolo26s imgsz 640; yolo26s imgsz 960 (pembanding, default `run`) dan 1280; yolo26s
  potong-zona (zona + 40 px, diperbesar 3×, imgsz 864, koordinat dikembalikan); yolo26s ubin (ubin 320 px tumpang 20%
  di imgsz 640 + satu prediksi frame utuh 640, digabung NMS per kelas IoS > 0,5, ditulis sendiri tanpa paket SAHI);
  RT-DETR ultralytics `rtdetr-l.pt` (640); RT-DETRv2 Hugging Face `PekingU/rtdetr_v2_r18vd` (640×640); RF-DETR
  `rfdetr` small (512) dan medium (576).
- Paket dipasang 14 Nov 2026 di `.venv` (dicek dulu dengan `pip install --dry-run`: torch/numpy/opencv/ultralytics
  tidak berubah): `rfdetr 1.12.1`, `transformers 5.23.0`, dan dependensinya (antara lain `scipy 1.18.1`,
  `supervision 0.31.7`, `huggingface_hub 2.4.0`). Bobot baru: `rtdetr-l.pt` (kini `models/`), RF-DETR di
  `%USERPROFILE%\.roboflow\models\`, RT-DETRv2 di cache Hugging Face. Unduhan bobot RF-DETR medium sekali putus
  (galat koneksi), berhasil pada percobaan kedua. Tidak ada model yang gagal.

Rata-rata per frame di zona antrean (20 frame):

| Model, varian | conf | motor | total | ms/frame | Lisensi |
|---|---|---|---|---|---|
| yolo26n 640 | 0,1 / 0,25 | 0,05 / 0,0 | 1,65 / 0,7 | 47 | AGPL-3.0 |
| yolo26s 640 | 0,1 / 0,25 | 0,35 / 0,1 | 2,6 / 1,3 | 80 | AGPL-3.0 |
| yolo26s 960 | 0,1 / 0,25 | 1,2 / 0,9 | 3,25 / 2,15 | 156 | AGPL-3.0 |
| yolo26s 1280 | 0,1 / 0,25 | 1,9 / 1,1 | 3,9 / 2,35 | 250 | AGPL-3.0 |
| yolo26s potong zona 3× | 0,1 / 0,25 | 1,65 / 1,05 | 4,75 / 2,5 | 243 | AGPL-3.0 |
| yolo26s ubin 320 | 0,1 / 0,25 | 1,95 / 1,45 | 6,35 / 4,4 | 1450 | AGPL-3.0 |
| RT-DETR-l (ultralytics) | 0,1 / 0,25 | 12,4 / 3,65 | 28,85 / 7,5 | 657 | AGPL-3.0 |
| RT-DETRv2-r18 (HF) | 0,1 / 0,25 | 6,95 / 2,9 | 31,05 / 10,15 | 500 | Apache-2.0 |
| RF-DETR small | 0,1 / 0,25 | 7,2 / 1,8 | 15,05 / 4,05 | 382 | Apache-2.0 |
| RF-DETR medium | 0,1 / 0,25 | 7,55 / 2,15 | 16,35 / 4,3 | 478 | Apache-2.0 |

Catatan:
- Model keluarga DETR jauh lebih banyak mendeteksi daripada YOLO26 di zona ini, terutama pada conf 0,1. Cek 1 gambar
  (`hasil_banding/cek/cek_kotak_rtdetr_conf0.1.jpg`, RT-DETR-l dan RT-DETRv2, conf 0,1, frame 822,6 s): kotak tepat
  pada kendaraan (koordinat benar), tetapi **banyak kotak ganda** pada kendaraan yang sama dengan kelas berbeda
  (mis. satu truk box mendapat kotak mobil + truk + bus) dan kotak bertumpuk pada motor. DETR tidak memakai NMS, jadi
  pada conf rendah jumlahnya kemungkinan besar **berlebih**. Mana yang paling dekat kenyataan baru bisa dinilai setelah
  kunci jawaban diisi; jangan pilih model dari tabel ini.
- Kelas `lainnya` hampir tidak pernah muncul (COCO hanya punya bicycle).
- Uji 2 frame lebih dulu (`hasil_banding/uji_2frame/`). Di situ RT-DETRv2 HF masih memberi motor 0, karena kartu
  modelnya menamai kelas 3 `motorbike`; pemetaan sudah diperbaiki dan model ini dijalankan ulang di hasil utama.
- `yolo26s 960` di sini lebih rendah daripada catatan "Deteksi motor di antrean padat" (8–11 di zona) karena
  frame-nya lain (validasi, banyak truk/minibus) dan tanpa tracker; tidak dibandingkan langsung.
- Waktu diukur sekali di laptop ini (CPU, 8 thread), tanpa optimasi (ONNX/OpenVINO). Tidak ada yang mendekati
  real-time untuk lebih dari satu kamera kecuali yolo26n/s 640.
- 20 frame, satu kamera, satu hari: hanya selisih besar yang bermakna. Deteksi palsu dan yang terlewat bisa saling
  menutupi pada hitungan jumlah. Bukan mAP.
- Lisensi: ultralytics AGPL-3.0 (METADATA paket); bobot yolo26*/rtdetr-l dianggap ikut AGPL-3.0 (dari ingatan, README
  ultralytics tidak dibaca ulang). RT-DETRv2 `PekingU/rtdetr_v2_r18vd`: apache-2.0 (kartu model Hugging Face, dibaca
  14 Nov 2026). `rfdetr`: Apache License 2.0 (METADATA paket; `ModelConfig.license = "Apache-2.0"`).

Keluaran di `hasil_banding/`: `hitung/` (20 gambar potongan zona diperbesar ke lebar 800 px, garis zona kuning, wajah
diburamkan, tanpa kotak), `kunci_jawaban.csv` (template kosong), `CARA_MENGHITUNG.md`, `deteksi_per_frame.csv`,
`ringkasan_deteksi.csv`, `meta_model.json` (status, lisensi, versi, spesifikasi tiap model), `log_deteksi*.txt`,
`cek/` (gambar cek kotak dan potongan panjang zona). `evaluasi.csv` dibuat setelah kunci diisi; `evaluasi` menolak kunci
kosong atau terisi sebagian. Tes: `tests/test_banding_detektor.py` (36 tes, data sintetis); total 127 lulus.

Perkiraan panjang zona "antrean timur" (K6): dari `cek/panjang_zona.jpg` (latar | frame 840 = 28,0 s, bagian latih,
antrean penuh): di satu lajur dari garis henti ke ujung zona ada ±8 baris motor lalu 1 mobil/van di ujung. Setara
±4 mobil (rentang 3–5) × 6,5 m ≈ **26 m (±20–33 m)**. Keyakinan **rendah**: perkiraan mata dari 1 gambar kecil,
perspektif memampatkan bagian jauh, antrean berisi motor (jarak antarbaris motor dianggap ±2–2,5 m), dan pipa
melintang menutupi sebagian zona.

## Lisensi

Ultralytics YOLO berlisensi **AGPL-3.0**. Pemakaian di produk atau layanan perusahaan perlu dicek ke bagian legal
(Ultralytics juga menawarkan lisensi Enterprise).
