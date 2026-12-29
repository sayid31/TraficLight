# Prompt untuk Claude Code: video perbandingan detektor (split-screen)

Tempel seluruh isi di bawah ini ke Claude Code, dijalankan dari root `TraficLight`.

---

Tugas: tambahkan subperintah `video` pada riset/asset/banding_detektor.py untuk membuat SATU video
perbandingan berdampingan (split-screen) beberapa model deteksi pada frame yang sama.
Ini target C (plan/2026-11-14-riset-sumo-lampu.md). Jangan mengubah perilaku subperintah yang
sudah ada (siapkan, deteksi, cek, potong, evaluasi) dan jangan mengubah skema CSV.

ATURAN KERJA PROYEK (wajib)
- Baca CLAUDE.md dan plan/README.md dulu. Tulis plan baru di
  plan/2026-11-18-video-banding-detektor.md (template plan/README.md) SEBELUM menulis kode.
- Kamu worker: kerjakan sendiri, jangan menyuruh pengguna menulis kode.
- Hanya boleh mengubah: riset/asset/banding_detektor.py, riset/asset/tests/test_banding_detektor.py,
  riset/asset/hasil_banding/ (keluaran baru), riset/asset/README.md (catatan uji), plan tersebut.
- Jangan menyentuh riset/asset/yolo_traffic.py, riset/sumo/, videoCoba.mp4, dan bagian uji
  880,8-1258,2 detik. Untuk video, default pakai riset/asset/clip_60s.mp4 (0-60 s).
- Semua keluaran dan komentar dalam bahasa Indonesia.

YANG SUDAH ADA (pakai ulang, jangan duplikasi)
- Model dict: MODEL (kunci seperti yolo26s_960, rtdetr-l_640, rfdetr_small) di baris ~63.
- Pemuat + inferensi: buat_detektor(spec, device) -> callable(img, conf, cfg) yang mengembalikan
  daftar (cid, ?, box) dengan cid COCO.
- Pemetaan kelas: COCO80_DARI_NAMA + ad.kelas_dari_coco(kelas, cid); jumlah per kelas:
  hitung_per_kelas(dets, kelas, poligon); zona: poligon_zona(cfg).
- Pembacaan frame: ad.baca_frame(video, idx), ad.buramkan_privasi(img, cfg),
  _gambar_zona_diperbesar(img, cfg, lebar) (sudah dipakai cmd_cek, baris ~531).
- Penjaga bagian uji: ad.tolak_uji(t, pemb, dengan_penyangga=True) — wajib dipanggil.

SPESIFIKASI SUBPERINTAH `video`
  python riset\asset\banding_detektor.py video [opsi]
Opsi:
  --model   daftar kunci MODEL dipisah koma, default "yolo26s_960,rtdetr-l_640,rfdetr_small"
  --conf    default 0.1 (boleh dipisah koma bila ingin beberapa ambang)
  --device  default cpu
  --video   default riset\asset\clip_60s.mp4
  --mulai   detik awal, default 0
  --durasi  detik, default 60
  --stride  default 3 (sama dengan uji video proyek)
  --lebar-panel default 420 px per panel
  --out     default riset\asset\hasil_banding\video\banding.mp4
  --frame-maks  untuk uji cepat (0 = semua)
  --tanpa-zona  (opsional) tampilkan frame utuh, bukan potongan zona

Perilaku:
1. Model dimuat sekali per kunci, di luar loop frame. Urutan panel = urutan --model.
2. Frame yang dipakai identik untuk semua model: indeks frame yang sama, diambil sekali,
   dideteksi untuk tiap model pada frame itu (jangan baca ulang per model).
3. Panel: potongan zona (default) diperbesar ke --lebar-panel, tinggi disamakan (crop tengah),
   digabung horizontal dengan garis pemisah 2 px. Gambar poligon zona tipis.
4. Tiap panel diberi label: nama kunci model, conf, "total=N (motor a, mobil b, truk c, bus d)",
   dan ms/frame model itu (rata-rata berjalan). Pojok kiri atas: waktu detik + nomor frame.
5. Kotak digambar dengan warna kelas["warna"][nama] seperti cmd_cek, tebal 1-2 px sesuai skala.
6. Tulis video mp4 (fourcc mp4v; kalau gagal coba avc1) pada fps = 30/stride, tanpa audio.
7. Tulis juga riset\asset\hasil_banding\video\ringkasan_video.json: per model -> n_frame, rata2 total,
   min/max total, rata2 per kelas, ms/frame, fps efektif, conf, lisensi (dari LISENSI), dan
   catatan "angka = jumlah kotak, BUKAN akurasi (kunci_jawaban.csv belum diisi)".
8. Progres dicetak tiap 50 frame saja (jangan log panjang). Akhiri dengan satu baris ringkas:
   path, jumlah frame, ukuran file, durasi proses.

BATASAN
- CPU only (torch 2.15.0+cpu). Jangan menambah dependensi baru.
- Video 60 s, stride 3, 3 model: target selesai < 20 menit dan file < 60 MB.
  Bila terlalu besar, turunkan --lebar-panel, jangan turunkan fps.
- Jangan mengimpor ultralytics/transformers/rfdetr di top-level modul (mengikuti pola yang ada).
- Logika yang bisa diuji tanpa model (penyusunan panel, label teks, perhitungan fps, nama file)
  taruh di fungsi murni dan uji di riset/asset/tests/test_banding_detektor.py.

VERIFIKASI (jalankan dan laporkan hasilnya)
1. .\.venv\Scripts\python.exe -m pytest riset\asset\tests -q   (semua tes lama harus tetap lulus)
2. Uji cepat: ... video --frame-maks 10 --durasi 2 --out riset\asset\hasil_banding\video\uji.mp4
   -> cek file ada, bisa dibuka cv2.VideoCapture, jumlah frame sesuai, ada 3 panel.
3. Jalankan penuh 60 detik dengan 3 model default, ukur waktu dan ukuran file.
4. Tunjukkan 1 frame hasil (simpan sebagai JPG kecil) supaya bisa diperiksa tanpa membuka video.
5. Catat di riset/asset/README.md: tanggal, perintah, hasil, yang gagal/tidak diuji.

LAPORAN AKHIR
Sebutkan: file yang diubah, perintah yang dijalankan, waktu & ukuran output, tes lulus/gagal,
dan hal yang belum diuji (mis. model gagal muat, mp4v tidak tersedia). Jangan mengklaim akurasi.

---

Dua catatan sebelum dijalankan:

- `rtdetr-l_640` butuh ±7 menit untuk 60 detik; kalau ingin cepat, ganti default jadi `yolo26s_960,yolo26s_1280,rfdetr_small`.
- Prompt ini sengaja menyuruh plan ditulis dulu, karena aturan `CLAUDE.md`. Kalau tidak mau ada plan, hapus baris itu.
