# Laporan MVP: Max Pressure dari kamera (satu simpang, 4 kamera)

Status laporan: kerangka. Bagian hasil uji nyata masih kosong dan diisi setelah uji pemilik 27-28 Des 2026.
Tanggal kerangka: 27 Des 2026.

Semua keputusan di sini hanya SIMULASI. Sistem tidak mengendalikan lampu sebenarnya.

## 1. Tujuan dan batas MVP

Tujuan (keputusan pemilik, 23 Des 2026): untuk satu simpang 4 kaki dengan 4 kamera, sistem membaca kondisi lalu lintas dari kamera, lalu memilih fase hijau berikutnya dengan Max Pressure. Hasilnya tampil sebagai rekomendasi berlabel SIMULASI. Target selesai 25 Des 2026; uji nyata oleh pemilik 27-28 Des.
Sumber: `plan/2026-12-23-mvp-max-pressure-kamera.md`.

Bukan bagian MVP (sudah ada atau dibekukan, tidak dikembangkan):
- SUMO penuh (target A/B/C) dan fuzzy. Hasil lama disimpan di `riset/sumo/`.
- Kalibrasi panjang antrean dalam meter dan pita jarak.
- Tingkat macet T5-T8.
- Marka cat jalan dan zona dari kalibrasi.
- Deteksi latar versi lama multi-simpang.

## 2. Arsitektur singkat

Kamera CCTV dibaca server tanpa menyimpan video. Server menjalankan deteksi YOLO (format ONNX) dan menghitung kendaraan masuk serta kendaraan di zona antrean per kaki. Angka itu masuk ke model antrean bayangan buatan sendiri, lalu pengendali Max Pressure memilih fase dengan tekanan terbesar. Hasilnya tampil di kartu Lampu dan dicatat di log keputusan. Pemantauan otomatis menyalakan simpang begitu server hidup, selama kapasitas mesin cukup.

```text
kamera (4) -> deteksi YOLO ONNX di server -> hitungan masuk + antrean zona per kaki
   -> model antrean bayangan (tekanan per kaki, kendaraan)
   -> pengendali Max Pressure
   -> kartu Lampu (SIMULASI, "Dipilih karena ...") + log keputusan (30 hari)
```

Aturan pemilihan fase (angka awal adalah asumsi; `plan/2026-12-25-max-pressure-pilih-fase.md`):
- Hijau minimum 10 dtk, maksimum 60 dtk.
- Pindah fase bila selisih tekanan >= 2 kendaraan, fase sekarang kosong (`hijau-kosong`), atau hijau mencapai 60 dtk (`hijau-maks`).
- Pengaman tunggu: kaki yang belum hijau lebih dari 120 dtk dipilih, apa pun tekanannya (`pengaman-tunggu`).
- Kamera putus lebih dari 5 dtk: mode timer (waktu tetap).

Pemantauan otomatis: minimal 3 deteksi/dtk per kamera, simpang utuh atau tidak sama sekali, satu simpang sekaligus. Dimatikan dengan `DETEKSI_PANTAU_OTOMATIS=0` (`plan/2026-12-23-pantau-otomatis-adaptif.md`).

## 3. Yang sudah dikerjakan

Bukti di tabel adalah tes dan catatan di plan atau CHANGELOG. Belum ada yang diuji di CCTV nyata.

| Hasil | Bukti | Catatan |
| --- | --- | --- |
| Pemantauan otomatis adaptif (L1) | Tes terarah 300 lulus, tsc 0 galat (plan pantau otomatis, Hasil L1) | Belum diuji di CCTV/DML nyata |
| Log keputusan bayangan (L2): tabel, CSV/JSON, ringkasan persen mode | Tes terarah 81+ lulus, tsc 0 galat (plan MVP, Hasil) | Satu baris tiap hijau berakhir; simpan 30 hari |
| Alasan pilihan dan tekanan per kaki di kartu Lampu (L3) | Plan MVP, Hasil; CHANGELOG | Tampilan belum dilihat di browser |
| Tombol unduh CSV dan Ringkasan di kartu Lampu | CHANGELOG [Unreleased] | Belum dilihat di browser |
| Max Pressure memilih fase bertekanan terbesar, pengaman tunggu 120 dtk, hijau 10-60 dtk | Digabung pada merge `45d1656`; tes paritas Python lulus (menurut manajer) | Bagian Hasil plan masih kosong |
| Jumlah tes terakhir | 2310 lulus pada merge `45d1656` (angka dari manajer) | Tidak tercatat di plan atau CHANGELOG; periksa ulang sebelum dikutip |

Deteksi live per kaki ada di kode, tetapi laporan ini tidak mengutip bukti tersendiri untuk itu. Isi setelah dicek.

## 4. Hasil uji nyata

Diisi setelah uji pemilik 27-28 Des. Langkah uji: `plan/uji.md`.

| Kriteria | Target | Hasil | Status (belum diuji/lulus/gagal) |
| --- | --- | --- | --- |
| 1. Jalan sendiri tanpa halaman dibuka, bayangan Max Pressure aktif | >= 1 jam; Max Pressure >= 90% waktu | | belum diuji |
| 2. Tiap keputusan tercatat di log (waktu, hitungan per kaki, fase, tekanan) | Semua keputusan ada di log | | belum diuji |
| 3. Pemilik memeriksa 20 titik keputusan: kaki hijau = kaki bertekanan terbesar | > 80% cocok (17 dari 20) | | belum diuji |
| 4. Kendaraan menunggu rata-rata: Max Pressure vs waktu tetap, pada log yang sama (model bayangan; label asumsi) | Dilaporkan apa adanya | | belum diuji |

Catatan tambahan untuk diisi: jumlah baris `pengaman-tunggu`, waktu tunggu terpanjang per kaki, FPS per kamera.

Kriteria 3 uji awal dengan 20 titik dan satu simpang. Hasilnya bukan klaim akurasi. Skrip ringkasan untuk kriteria 4 belum ada (`plan/uji.md`, bagian F).

## 5. Keterbatasan

- Deteksi baru menangkap sekitar sepertiga kendaraan di antrean padat, terutama motor. Model belum di-fine-tune dengan frame berlabel dari kamera ini.
- Tekanan adalah antrean model buatan sendiri (arus jenuh 5100 kend/jam, asumsi), bukan antrean yang dibaca langsung dari kamera. Satuannya kendaraan.
- Ambang 2 kendaraan, 120 dtk, dan hijau 10-60 dtk belum disetel dengan data nyata.
- Bobot PCU masih placeholder.
- Keputusan hanya simulasi; tidak ada lampu yang dikendalikan.
- Klaim "lebih baik dari waktu tetap" hanya bertumpu pada model bayangan dan hasil SUMO lama (+11% sampai +43%, 5 seed, sensor ideal), yang sudah dibekukan. Itu bukan bukti di lapangan.
- Hanya satu simpang; pemantauan otomatis satu simpang sekaligus.
- Tampilan belum diuji luas di browser dan perangkat lain. Login Google nyata belum pernah diuji.
- CPU saja tidak cukup untuk 4 kamera (CPU hanya 1 kamera); butuh DML.
- Aturan CCTV: sistem hanya membaca, tanpa video ke disk, tanpa alamat kamera di browser atau log. Syarat layanan pengelola CCTV untuk pemantauan terus-menerus belum diperiksa.
- Marka dan zona kamera Surabi di live meleset (isu terbuka, penyebab belum terbukti).

## 6. Langkah berikutnya (setelah MVP)

- Fine-tune model dengan data Denpasar (T8). Menunggu keputusan pemilik soal Colab dan privasi.
- Bayangan multi-simpang.
- Menyetel parameter dengan data nyata.
- Evaluasi tingkat macet (T5-T6).
- Uji ketahanan 24 jam.

## 7. Lampiran: plan dan commit penting

Hash di bawah dari riwayat commit yang diterima saat penulisan (bukan hasil `git log` penuh).

Plan:
- `plan/2026-12-23-mvp-max-pressure-kamera.md`
- `plan/2026-12-23-pantau-otomatis-adaptif.md`
- `plan/2026-12-25-max-pressure-pilih-fase.md`
- `plan/uji.md` (langkah uji pemilik)

Commit:
- `45d1656` merge: fitur/max-pressure-pilih-fase
- `5b78eb3` plan Max Pressure pilih fase dan langkah uji MVP
- `bc83479` Max Pressure memilih fase bertekanan terbesar, pengaman tunggu 120 dtk, hijau min/maks
- `60e160c` merge: fitur/log-keputusan-bayangan
- `62f0560` log keputusan bayangan dan alasan pilihan di kartu Lampu

Commit L1 (pemantauan otomatis): tanpa hash.
