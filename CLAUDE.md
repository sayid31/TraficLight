# CLAUDE.md

## Aturan kerja (wajib)

- Sesi utama adalah **orkestrator**. Orkestrator **dilarang** menulis atau mengubah kode, tes, config, maupun dokumen
  secara langsung. Setiap tugas diserahkan ke **worker** (subagent).
- Tugas orkestrator: memahami permintaan, memecah tugas, menulis brief lengkap untuk worker (tujuan, file terkait,
  batasan, cara verifikasi), memeriksa hasil worker (boleh membaca file dan output), lalu melapor ke pengguna.
- Tugas yang independen boleh dijalankan oleh beberapa worker secara paralel.
- Alur fitur baru: diskusi dengan pengguna → worker menulis plan di `plan/<YYYY-MM-DD>-<nama-fitur>.md` (folder `plan/`
  di root) → implementasi oleh worker sesuai plan → plan diperbarui setelah selesai (status dan hasil verifikasi).
  - Plan ditulis worker berdasarkan brief dari orkestrator, karena orkestrator tidak menulis file.
  - Isi minimal: tujuan, keputusan hasil diskusi, langkah implementasi, file terdampak, cara verifikasi (tes + uji
    video), risiko/batasan, status (rencana / dikerjakan / selesai / batal). Template di `plan/README.md`.
  - Perbaikan bug kecil atau perubahan dokumentasi tidak wajib dibuatkan plan.
- Kewajiban worker:
  - Ikuti konvensi di bawah.
  - Jalankan pytest setelah mengubah kode.
  - Untuk perubahan perilaku deteksi/penghitungan di `asset/`, uji juga pada video nyata (biasanya
    `asset\clip_60s.mp4`, `--vid-stride 3`, `--device cpu`).
  - Perubahan di `sumo/` diverifikasi dengan pytest `sumo\tests` (tes sintetis tanpa SUMO) dan uji SUMO singkat. Uji
    video hanya untuk perubahan deteksi di `asset/`.
  - Laporkan apa yang diubah, perintah yang dijalankan, dan hasilnya, termasuk yang gagal atau tidak diuji.
- Alur git (perintah pemilik, 7 Des 2026):
  - Setiap perubahan dikerjakan di cabang baru yang dibuat dari `main`, bernama `fitur/<nama>`, `perbaikan/<nama>`,
    atau `dok/<nama>`. Commit di cabang itu. Jangan commit langsung ke `main`.
  - Setelah verifikasi (tes sesuai bagian Kewajiban worker), cabang di-merge ke `main` dengan `--no-ff`, lalu cabang
    boleh dihapus.
  - Push/remote hanya atas perintah pemilik.
  - Jangan commit rahasia (`.env*`, token), video, bobot model, `.venv`, `node_modules`.
  - Commit dan merge dilakukan oleh worker releaser atas perintah pemilik, bukan orkestrator menulis kode.

## Ruang lingkup saat ini (MVP)

- Plan aktif: `plan/2026-11-14-riset-sumo-lampu.md`. MVP baru: logika penentuan merah/hijau sesuai kondisi, diuji di
  SUMO (target A algoritma, B kebutuhan akurasi sensor, C perbandingan detektor).
- Plan aktif terbaru: `plan/2026-12-01-frame-ui-hitung-manual-simulasi.md` (urutan: C selesai, lalu H, D, E/F, G).
- Plan `plan/2026-11-12-mvp-deteksi-yolo.md` **ditunda** (bukan batal; hasil Tugas A disimpan).
- Kode lampu dan SUMO di folder `sumo/` (tidak mengimpor ultralytics). `asset/` tidak diubah kecuali untuk target C
  (`asset/banding_detektor.py`, `asset/hasil_banding/`).
- Bagian uji `videoCoba.mp4` (880,8–1258,2 detik) tidak boleh disentuh saat menyetel (model, ambang, latar). Hanya untuk
  uji akhir. Batas waktu di `asset/pembagian.yaml`.
- Jangan membuka video ke percakapan. Untuk melihat tampilan, maksimal 3 frame yang sudah dikecilkan. Jangan mencetak
  CSV/log panjang. Uji berulang pakai klip pendek (`asset\clip_60s.mp4`) dan `--no-video`.
- Ikuti urutan/jadwal di plan aktif. Di tiap titik berhenti plan, berhenti dan beri ringkasan ke pengguna.

## Tujuan proyek

Menguji apakah YOLO bisa mendeteksi kendaraan, menghitung kendaraan masuk/keluar lewat garis, mengukur kepadatan zona,
dan mengukur panjang antrean dari video persimpangan. Algoritma lampu (waktu tetap, teraktuasi, Max Pressure, hibrida;
fuzzy bila sempat) dikembangkan dan diuji di SUMO di folder `sumo/`.

## Lingkungan dan perintah

Windows 11, hanya CPU (tanpa GPU NVIDIA). Repo git lokal (dibuat 7 Des 2026), cabang utama `main`. venv `.venv`: Python 3.14.2, ultralytics 8.4.210,
torch 2.15.0+cpu, opencv 5.0.0, numpy 2.5.4, PyYAML 6.0.3. Semua perintah dijalankan dari root (`TraficLight`).
SUMO 1.28.0 terpasang di Windows; `traci` dan `sumolib` dari `%SUMO_HOME%\tools` **bisa** diimpor dari `.venv` (Python 3.14.2) tanpa memasang paket; `libsumo` **tidak bisa** (`_libsumo.pyd` dibangun untuk Python 3.11, galat `DLL load failed while importing _libsumo`), jadi skrip memakai `traci` (dicek 14 Nov 2026, `sumo/README.md`).

```powershell
# Instalasi
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install ultralytics opencv-python numpy pytest pyyaml
# Tes (12 Nov 2026: 91 lulus)
.\.venv\Scripts\python.exe -m pytest asset\tests -q
# Klik garis dan zona (interaktif)
.\.venv\Scripts\python.exe asset\yolo_traffic.py setup --video asset\videoCoba.mp4 --config asset\config.json
# Gambar latar untuk ukur antrean (hanya 0-874,8 detik; bagian uji tidak boleh dipakai)
.\.venv\Scripts\python.exe asset\yolo_traffic.py background --video asset\videoCoba.mp4 --start 0 --end 874.8 --out asset\latar.png
# Deteksi + hitung + antrean (default: yolo26s.pt, --conf 0.1, asset\bytetrack_padat.yaml)
.\.venv\Scripts\python.exe asset\yolo_traffic.py run --video asset\clip_60s.mp4 --config asset\config.json --background asset\latar.png --out asset\hasil_antrean --device cpu --vid-stride 3
```

## Struktur (detail di `asset/README.md`)

- `asset/yolo_traffic.py`: subperintah `setup`, `background`, `run`. Logika (`TrafficCounter`, `QueueMeter`,
  `run_pipeline`) terpisah dari YOLO (`yolo_frames`).
- `asset/tests/`: tes pytest dengan data sintetis. `asset/diagnose_tracks.py`, `asset/evaluate_counts.py`: alat bantu.
- `asset/config.json` (garis "timur", zona "antrean timur", zona "area lain", `privasi`), `asset/bytetrack_padat.yaml`,
  `asset/latar.png`.
- Data MVP: `asset/kelas.yaml`, `asset/pembagian.yaml`, `asset/alat_data.py`, `asset/ekspor_frame.py`,
  `asset/bagi_dataset.py`, `asset/pedoman_label.md`, `asset/dataset/` (paket CVAT lama dan daftar frame). CVAT tidak dipakai lagi (3 Des 2026): label frame dilakukan di dashboard (`/app/penanda` tab "Label frame"), disimpan ke `latih/berlabel/magelang` lewat `latih/alat_ui.py simpan-label`.
- `asset/videoCoba.mp4` (1280×574, 30 fps, ±21 menit), `asset/clip_60s.mp4` (60 detik pertama).
- `asset/hasil_*/`: hasil uji, dicatat di README. `_eksperimen/`: skrip uji sekali pakai, boleh dihapus pengguna.
- `plan/`: plan fitur baru (aturan dan template di `plan/README.md`).
- `sumo/` (rencana; belum ada): jaringan, sensor, algoritma lampu, eksperimen, tes. `laporan/` (rencana): laporan.

## Konvensi

- Bahasa Indonesia untuk dokumentasi, keluaran program, nama variabel/kolom.
- Logika dipisah dari YOLO dan diuji dengan data sintetis (tanpa ultralytics).
- Tiap uji dicatat di `asset/README.md` dengan tanggal, parameter, dan folder hasil.
- Tandai "belum diuji" dengan jujur. Jangan klaim akurasi tanpa `ground_truth.csv` (hitungan manual).
- Bobot PCU (mobil 1, motor 0,25, bus 1,2, truk 1,3) masih **placeholder**, bukan nilai resmi.
- Ultralytics berlisensi AGPL-3.0.

## Temuan penting

- Model n hampir tidak mendeteksi motor di antrean padat.
- Dengan yolo26s + `--conf 0.1` + `bytetrack_padat.yaml`, yang terdeteksi baru ±1/3 dari jumlah sebenarnya.
  Akurasi penuh butuh fine-tune dengan frame berlabel dari kamera ini.
- Antrean % tidak membedakan kendaraan diam dan bergerak, dan satuannya persen pita, bukan meter.
- yolo26s sekitar 4 FPS di CPU (tidak real-time untuk `--vid-stride 3`, yang butuh 10 FPS).
