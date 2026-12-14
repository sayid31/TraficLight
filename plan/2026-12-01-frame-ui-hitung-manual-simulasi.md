# Frame di UI, hitung manual, perbaikan hitungan, dan simulasi di UI

Status: dikerjakan (A, B, 29, C, H, G selesai; G menunggu uji browser; D dikerjakan mulai 4 Des 2026 sebagai tab di editor penanda; E menunggu GT)
Tanggal plan: 2026-12-01
Terakhir diperbarui: 2026-12-04

Dokumen ini adalah **catatan diskusi untuk dikomentari pengguna**. Belum ada yang diputuskan. Semua usulan dan
perkiraan waktu di bawah ini adalah perkiraan kasar dan boleh diubah atau dicoret.

## Tujuan

Pengguna sudah merekam klip Magelang dan mengambil frame lewat halaman `/app/latih`. Frame tersimpan di
`latih/frame/`, tetapi **tidak tampil di UI**. Pengguna ingin:

1. frame masuk ke UI/editor penanda supaya bisa dipakai untuk perhitungan dan penanda;
2. simulasi lalu lintas di UI.

Dua masalah hitungan masih terbuka (dari diagnosa live dan plan `2026-12-01-sinkron-kartu-hitungan.md`):

- Kendaraan dari seberang masuk antrean lewat **sisi kiri zona** tanpa melewati garis masuk hijau, jadi tidak
terhitung.
- Motor yang melaju tanpa berhenti banyak tidak terdeteksi. Penyebab yang diketahui: deteksi baru ±1/3 dari jumlah
sebenarnya, live hanya ±5 fps, sumber 640x360, pelacak butuh beberapa frame, dan umur minimum track 3 frame.

Plan ini memecah keinginan itu menjadi bagian A sampai H supaya pengguna bisa memilih dan mengurutkan.

## Catatan penting (batas fakta)

- Menghitung kendaraan **lewat garis tidak bisa dari frame**. Frame diambil tiap 2,5 detik, sedangkan kendaraan
melewati garis dalam hitungan detik, jadi banyak yang terlewat. Menghitung masuk/keluar butuh **video**.
- Frame cocok untuk **label kotak** dan **hitung antrean sesaat** (satu foto, satu hitungan).
- Untuk hitung masuk/keluar dipakai **klip hitungan manual (GT)**. Klip GT tidak dihapus otomatis dan disimpan 14
hari (keputusan plan alat latih).

## Keputusan hasil diskusi

Dari jawaban pengguna (1-2 Des 2026) atas "Pertanyaan untuk pengguna" nomor 1-6:

- Semua bagian A sampai G dikerjakan. Urutan B + A, lalu D, lalu E, lalu C, lalu G; F paralel setelah D. Berhenti
dan beri ringkasan di tiap bagian.
- G memakai S2 (SUMO dijalankan dari UI).
- `ground_truth.csv` mendapat kolom baru `masuk_sisi`; tetap dicatat per jenis kendaraan.
- C: pra-label dari detektor ONNX yang dipakai sekarang, 7 kelas tetap, memakai dataset yang sudah ada. CVAT tidak
dicoba dulu.
- Kaki simpang yang tidak terlihat kamera: menunggu kamera lain (lihat konflik dengan G di "Hasil debat").
- G: UI simulasi dibuat dulu (S2); data/permintaan untuk kaki 2, 3, dan 4 menyusul setelah kaki pertama (1 kaki)
selesai. G tetap urutan terakhir (jawaban 2 Des 2026).
- E: diubah menjadi "ukur aturan (f) masuk lewat sisi zona yang sudah ada terhadap hitungan manual D"; garis masuk
kedua hanya bila (f) terbukti kurang (jawaban 2 Des 2026).
- D: definisi `antre` di hitungan manual disamakan dengan antrean dashboard (masuk - keluar di zona), bukan "berhenti
atau merayap"; `latih/PANDUAN.md` bagian B perlu diperbarui saat D dikerjakan (belum diubah sekarang).

Keputusan baru pengguna (2 Des 2026), di luar pertanyaan 1-9:

- Pelabelan sepenuhnya di UI dashboard (bagian C), **tanpa CVAT**. Langkah "3. Label (CVAT)" di halaman Latih diganti
label di UI. (Diputuskan kemudian pada hari yang sama: ekspor/impor CVAT dihapus dari UI, lihat keputusan di
bawah.)
- Melatih (fine-tune) tetap di **Google Colab (GPU)**, bukan di komputer server (hanya CPU). UI menyediakan: unduh
dataset, (latih di Colab), unggah model hasil latih kembali ke UI (bagian H).
- Tujuan: semua alur selain komputasi latih ada di UI, tanpa pindah ke CVAT atau terminal.

Keputusan pengguna (2 Des 2026), jawaban pertanyaan 10 dan 11:

- **Urutan baru DISETUJUI** (pertanyaan 10): 29 syarat penanda Magelang, lalu C (label di UI), lalu H (model), lalu D,
lalu E dan F, lalu G. Ini menjadi urutan aktif; urutan lama ditandai diganti (lihat "Urutan yang diusulkan
orkestrator").
- **Halaman Latih dirapikan menjadi langkah bernomor** (pertanyaan 11). Ekspor/impor CVAT **dihapus dari UI**
(tombol/langkah dan endpoint UI CVAT). Fungsi pemeriksa format di `latih/alat_ui.py` (mis. `_periksa_baris`) **tetap
dipakai** sebagai satu-satunya penulis format label (dipanggil oleh simpan label dari UI). Fungsi impor CVAT di
Python boleh dihapus setelah C teruji; ini dicatat sebagai keputusan langkah C.
- **Lokasi pelabelan: satu editor dengan dua tab** di halaman editor penanda (`/app/penanda`):
  - Tab "Penanda": seperti sekarang (garis/zona per kamera).
  - Tab "Label frame": frame dari galeri dirender di kanvas react-konva yang sama (zoom, geser, gambar kotak); panel 7
  kelas; daftar frame berikut/sebelum; pra-label detektor; pintasan papan ketik; status sudah/belum dilabel dan
  "frame tanpa kendaraan". Garis/zona penanda kamera ditampilkan samar sebagai patokan dan **tidak bisa disunting**
  di tab ini.
  - Data dipisah: penanda tetap di penyimpanan penanda; label disimpan ke `latih/berlabel/magelang` format YOLO.
  - Dari halaman Latih, langkah "Label" membuka tab Label frame pada klip terpilih; dari Galeri ada tombol "Label
  frame ini".
  - Akses super-admin saja (sama seperti editor penanda).

Batas yang **tetap berlaku** dari plan sebelumnya (bukan hasil diskusi baru):

- Frame, klip, dan label hanya untuk super-admin.
- URL CCTV tidak pernah sampai ke browser, log, galat, atau nama berkas.
- Frame dan klip tidak dilayani sebagai berkas statis (hanya lewat endpoint terlindung).
- Klip GT tidak dipakai melatih.
- Tanpa hitungan manual (`ground_truth.csv`) tidak ada klaim akurasi.
- Syarat pemakaian stream pemda belum dicek (risiko ditanggung pengguna).
- Lisensi AGPL-3.0 (ultralytics dan model turunan) tetap berlaku.

## Usulan bagian kerja

### A. Galeri frame di halaman Latih

- **Tujuan:** frame yang sudah diambil bisa dilihat dari UI.
- **Langkah garis besar:** daftar thumbnail per klip/grup; hapus frame jelek satu per satu atau banyak sekaligus;
tanda GT terlihat jelas. Gambar dilayani lewat endpoint terlindung (cek super-admin, validasi nama seperti
`:nama`), **bukan** statis. Thumbnail dikecilkan di server agar ringan.
- **Berkas yang kemungkinan terdampak:** `dashboard/server/api/latih.ts`, `dashboard/server/latih/frame.ts` atau
`layanan.ts`, komponen baru di `dashboard/app/components/latih/`, audit. Yang sudah ada baru hapus per klip
(`DELETE /frame/:klip`); hapus per frame belum ada dan harus dibuat. Hapus frame yang sudah berlabel harus ikut
menghapus berkas di `berlabel/images` dan `labels`.
- **Verifikasi:** tes API (403 untuk non-super-admin, nama `..` ditolak, gambar tidak bisa diambil tanpa login); uji
tampilan oleh pengguna di browser dan ponsel.
- **Risiko:** gambar bisa memuat wajah/plat di luar area privasi; endpoint harus ketat.
- **Perkiraan kasar:** ±½ hari.

### B. Frame jadi gambar acuan penanda

- **Tujuan:** frame yang jelas bisa dipakai sebagai gambar latar editor penanda untuk kamera itu.
- **Langkah garis besar:** di galeri, pilih satu frame lalu "Jadikan gambar acuan" untuk kamera tertentu. Alurnya
mirip snapshot lalu acuan yang sudah ada: disimpan sebagai `storage/frame/<id>/acuan.jpg`. Server mengecek
**resolusi sama dengan aliran** (penanda memakai koordinat relatif terhadap frame; resolusi beda berarti garis
bergeser).
- **Berkas yang kemungkinan terdampak:** kode snapshot/acuan di `dashboard/server/` (perlu dibaca dulu untuk
menemukan lokasi tepatnya), `dashboard/app/components/penanda/`, komponen galeri dari A.
- **Verifikasi:** tes (resolusi beda ditolak, super-admin saja, acuan lama tidak rusak bila gagal); uji pengguna:
editor penanda menampilkan frame yang dipilih.
- **Risiko:** area hitam privasi bukan hal baru (snapshot acuan juga ditutup privasi, `server/cctv/snapshot.ts`
baris 77-87). Risiko sebenarnya: penanda disimpan ternormalisasi terhadap `ukuranAcuan` (`server/lalin/penanda/konfig.ts`
baris 76), sedangkan `simpanAcuan` (`server/cctv/acuan.ts` baris 72) hanya mengecek batas ukuran. Usulan: cek
rasio aspek frame terhadap aliran dan terhadap `ukuranAcuan` penanda yang sudah ada, dan beri peringatan bila beda.
- **Perkiraan kasar:** ±½ hari.

### C. Label kotak di UI (pengganti CVAT; = Tahap 2 plan alat latih)

- **Tujuan:** melabel frame langsung di dashboard dan **menggantikan CVAT sepenuhnya** (keputusan 2 Des 2026).
Langkah "3. Label (CVAT)" di halaman Latih diganti label di UI; ekspor/impor CVAT dihapus dari UI.
- **Lokasi:** satu editor dengan dua tab di `/app/penanda` ("Penanda" dan "Label frame"; rincian di "Keputusan hasil
diskusi"). Kanvas react-konva yang sama dipakai; garis/zona penanda tampil samar dan hanya-baca di tab Label frame.
- **Halaman Latih (disetujui):** dirapikan menjadi langkah bernomor: 1 Rekam klip, 2 Ambil frame, 3 Galeri frame,
4 Label (membuka editor tab Label frame), 5 Dataset + petunjuk Colab, 6 Model (bagian H).
- **Aturan format:** simpan ke `latih/berlabel/magelang` dalam format YOLO (6 desimal, kelas 0-6, koordinat 0-1) yang
sama dengan yang dipakai bagian dataset sekarang, jadi dataset tidak berubah. Format tidak ditulis ulang di
TypeScript: satu penulis, yaitu `latih/alat_ui.py` (memakai `_periksa_baris`). Berkas label kosong berarti "frame
tanpa kendaraan", dibedakan dari belum dilabel (tanpa berkas). Aturan label mengikuti `latih/PANDUAN.md` bagian D.
- **Pra-label:** detektor ONNX yang dipakai sekarang, hanya 4 kelas COCO (motor, mobil, bus, truk lewat pemetaan);
sepeda, becak, bentor selalu manual.

#### Langkah implementasi C (dikerjakan mulai 3 Des 2026)

- **C1. Struktur tab dan pemuat frame:** editor penanda dipecah menjadi dua tab (komponen terpisah per tab);
pemuat frame dari galeri memakai endpoint gambar galeri yang sudah ada (`GET /frame/:klip/:nama`), dengan daftar
frame berikut/sebelumnya dan status sudah/belum dilabel.
- **C2. Kanvas kotak:** gambar, geser, ubah ukuran, hapus kotak; pilih kelas dari panel 7 kelas; pintasan papan ketik;
penanda kamera tampil samar dan hanya-baca.
- **C3. Simpan label:** subperintah baru di `latih/alat_ui.py` yang menerima JSON, memvalidasi (kelas 0-6, koordinat
0-1) dan menulis format YOLO 6 desimal; berkas kosong = frame tanpa kendaraan (beda dari belum dilabel); menyalin
gambar ke `berlabel/images`. Endpoint di `server/api/latih.ts` memanggilnya lewat `server/latih/python.ts`.
- **C4. Pra-label:** jalankan detektor ONNX pada frame, petakan 4 kelas COCO ke kelas dataset; hasilnya hanya usulan
yang bisa dibetulkan pengguna.
- **C5. Rapikan halaman Latih:** 6 langkah bernomor (lihat di atas), tombol "Label frame ini" di Galeri, dan hapus UI
serta endpoint CVAT.
- **C6. Tes dan dokumentasi:** tes API/sintetis, pytest, README dashboard, CHANGELOG, dan `latih/PANDUAN.md` bagian
label. Setelah C teruji, fungsi impor CVAT di Python boleh dihapus (`_periksa_baris` tetap).
- **Berkas yang kemungkinan terdampak:** `dashboard/app/routes/app/penanda.tsx`, `dashboard/app/components/penanda/`
(`EditorPenanda`, `KanvasKotak`), `dashboard/app/components/latih/`, `dashboard/server/api/latih.ts`,
`dashboard/server/latih/`, `latih/alat_ui.py`, `latih/tests`, `latih/PANDUAN.md`.
- **Verifikasi:** `bun test`, `tsc --noEmit`, lint; tes sintetis (kotak tersimpan sesuai format YOLO yang ada; kelas di
luar 0-6 ditolak; koordinat di luar 0-1 ditolak; berkas kosong dibedakan dari belum dilabel); pytest
`latih\tests`; uji pengguna di browser dan ponsel (editor primary desktop, tidak boleh rusak di ponsel): melabel
beberapa frame lalu membuat dataset.
- **Risiko:**
  - Editor penanda menjadi besar; komponen dipisah per tab.
  - Salah sunting penanda dicegah karena tab Label frame hanya-baca untuk penanda.
  - Pra-label condong ke model lama (motor melaju sering terlewat), jadi pengguna tetap harus memeriksa kendaraan
  yang tidak diberi kotak.
  - Interaksi kanvas sulit diuji otomatis (tampilan belum bisa diuji agent).
- **Perkiraan kasar:** tetap ±2-4 hari.

#### Rancangan rinci C (arsitek, 3 Des 2026)

- **Aturan data:** gambar di `berlabel/magelang/images` hanya ada bila `.txt` pasangannya ada di `labels`.
`siapkan_dataset.py` baris 67 membaca label yang hilang sebagai kosong, sehingga frame yang belum dilabel bisa
masuk dataset sebagai "tanpa kendaraan".
  - Simpan: tulis label dulu, lalu gambar.
  - Hapus: hapus gambar dulu, lalu label.
- **C1 (pemuat dan status):**
  - `ItemFrame` (`server/latih/galeri.ts`) diberi `status: 'belum' | 'sudah' | 'kosong'` dan `kotak`; `infoFrame`
  diberi hitungan `kosong`.
  - Endpoint `GET /api/app/latih/frame/:klip/:nama/label` mengembalikan `{status, kotak: [{kelas, cx, cy, w, h}], gt}`; 400 `NAMA_TIDAK_VALID`, 404 `FRAME_TIDAK_ADA`.
  - Rute `/app/penanda/:id?tab=label&klip=...&frame=...`. Loader mengalihkan ke kamera dari meta klip;
  `shouldRevalidate` bernilai false bila hanya `frame` yang berubah.
  - Tab Mantine dikontrol lewat query `tab`; konfirmasi muncul bila penanda belum disimpan.
- **C2 (kanvas kotak di klien):**
  - Berkas baru `app/lib/label/{kotak,reducer}.ts`, `app/components/label/{EditorLabel,KanvasLabel,PanelKelas, DaftarFrameLabel}.tsx`, dan `app/components/penanda/GambarPenanda.tsx` (`GAYA` dan `GambarItem` dipindah dari
  `KanvasPenanda`).
  - Penanda kamera tampil samar (opacity 0,35) dan tidak bisa disunting. Penanda disembunyikan bila rasio aspeknya
  beda lebih dari 1% dari `ukuranAcuan`.
  - Interaksi: seret untuk menggambar kotak, pilih, geser, 8 pegangan ubah ukuran, zoom dan geser.
  - Pintasan: 1-7 pilih kelas, Del hapus, Ctrl+Z dan Ctrl+Shift+Z undo/redo, Ctrl+S simpan, ←/→ atau A/D pindah
  frame, E tanpa kendaraan, P pra-label, Enter terima usulan, H sembunyikan penanda, Esc, serta + − 0 untuk zoom.
- **C3 (simpan label):**
  - Subperintah Python `simpan-label --dir D --frame STEM --masukan berkas.json`. Masukan berupa
  `{"kotak": [[kelas, cx, cy, w, h], ...]}` atau `{"kosong": true}`.
  - Validasi lewat `_periksa_baris` dan pengecekan kotak yang keluar gambar; maksimal 500 kotak. Tulis atomik.
  - Tanda GT digabung ke `klip_gt.json` dan tidak pernah dikurangi.
  - Endpoint `PUT /frame/:klip/:nama/label` (422 kode Python, 409 `TUGAS_BERJALAN`, 404, 503 `PYTHON_TIDAK_ADA`) dan
  `DELETE /frame/:klip/:nama/label` (kembali ke belum dilabel; audit `latih.hapus_label`).
  - Simpan label tidak diaudit per simpan, hanya dicatat di log server (keputusan 3 Des 2026).
  - Klien menyimpan otomatis saat pindah frame dan 2 detik setelah perubahan, serta lewat Ctrl+S. Berkas kosong
  hanya lewat aksi "Tandai tanpa kendaraan". Simpan otomatis berhenti bila masih ada usulan pra-label.
- **C4 (pra-label):**
  - `POST /frame/:klip/:nama/pralabel` dengan `{conf?: 0,05-0,9, bawaan 0,25}` mengembalikan `{kotak (dengan skor), inferMs}`. Sinkron.
  - Modul `server/latih/pralabel.ts` dengan DetektorWorker sendiri (singleton, ditutup setelah 2 menit menganggur).
  - Pemetaan COCO 3/2/5/7 ke kelas 0/1/2/3.
  - Ditolak 409 `LIVE_AKTIF` saat live berjalan, 409 `PRALABEL_SIBUK`, serta 503 `MODEL_TIDAK_ADA` atau
  `FFMPEG_TIDAK_ADA`.
  - Usulan tampil putus-putus dan harus diterima dulu sebelum menjadi label.
- **C5 (halaman Latih):**
  - Halaman Latih menjadi 6 langkah. `LabelPanel.tsx` diganti `LangkahLabel.tsx` (tabel per klip dan tombol
  "Buka Editor Label").
  - Galeri mendapat lencana status dan tombol "Label frame ini". Langkah 5 berisi Dataset dan petunjuk Colab;
  langkah 6 berupa placeholder Model.
  - Dihapus: `GET /paket-label`, `POST /label`, dan fungsi klien/server yang terkait.
  - Konstanta audit lama tetap. Fungsi Python CVAT tetap ada sampai C teruji.
- **C6 (tes dan dokumentasi):**
  - pytest untuk `simpan-label` (6 desimal, kosong, kelas dan koordinat salah, traversal, GT, atomik).
  - bun: `tests/latih/label.test.ts`, `tests/latih/pralabel.test.ts`, `tests/label/{kotak,reducer}.test.ts`, dan 404
  untuk endpoint CVAT.
  - Dokumen: README, CHANGELOG, dan bagian label di `latih/PANDUAN.md`.
- **Titik berhenti:**
  - Titik 1: C1 + C2 + C3 (label manual ujung ke ujung), lalu uji browser oleh pengguna.
  - Titik 2: C4 + C5. Setelah itu C6, lalu penghapusan impor CVAT Python setelah pengguna setuju.
- **Risiko C:**
  - Satu proses Python per simpan butuh ±0,5-1 detik (belum diukur).
  - Simpan ditolak 409 selama dataset dibangun. Pra-label ditolak saat live berjalan (RAM/CPU).
  - Kamera di meta klip bisa kosong, sehingga tidak ada lapis samar.
  - `DELETE /frame/:klip` tetap tidak menyentuh berkas berlabel.
  - Tidak bisa diuji agent: interaksi kanvas di browser dan ponsel, kualitas pra-label, dan waktu infer nyata.

### D. Hitung manual di UI (= Tahap 0 dan Tahap 1)

- **Tujuan:** membuat `ground_truth.csv` tanpa VLC dan Excel, lalu langsung membandingkannya dengan hitungan
dashboard pada klip yang sama.
- **Langkah garis besar:**
  1. Putar klip GT di UI dengan garis dan zona penanda digambar di atas video.
  2. Tombol/papan ketik untuk mencatat lintasan per jenis pada waktu video: masuk lewat garis hijau, **masuk dari
  seberang/sisi**, dan keluar. Ada undo.
  3. Otomatis berhenti di **detik ke-30 tiap menit** untuk menghitung antrean (klik kendaraan satu per satu).
  4. Hasil disimpan sebagai `ground_truth.csv` dengan format `latih/PANDUAN.md` bagian B (`klip, menit, jenis,  masuk, keluar, antre, catatan`) **ditambah kolom baru**, mis. `masuk_sisi`, untuk kendaraan yang masuk dari
  seberang. Kolom baru ini belum ada di PANDUAN dan PANDUAN perlu diperbarui.
  5. Putar ulang klip yang sama lewat **jalur dashboard** (detektor, pelacak, dan mesin yang sama dengan live),
  lalu tampilkan tabel perbandingan **per menit per jenis** dan daftar kejadian yang tidak terhitung beserta
  alasannya (tidak terdeteksi sebelum zona, ID berganti, dll.).
  6. Hitung satu klip **dua kali** (jarak beberapa hari) untuk mengukur galat penghitung (pengguna sendiri).
- **Berkas yang kemungkinan terdampak:** halaman dan komponen baru di `dashboard/app/`, endpoint pemutar klip
terlindung (bukan statis, mendukung `Range`), `dashboard/server/latih/`, jalur pemutaran ulang di
`dashboard/server/deteksi/` (perlu dicek apakah sudah ada alat serupa, mis. `tools/`), `latih/PANDUAN.md` bagian B.
- **Verifikasi:** tes sintetis untuk pembuatan CSV, undo, dan pembanding; uji pemutaran ulang pada
`asset/clip_60s.mp4` untuk memastikan hasilnya sama dengan jalur live (seperti tes kesetaraan yang sudah ada);
uji pengguna menghitung satu klip pendek.
- **Risiko:** hitung manual lewat UI di browser tetap melelahkan (klip 1-5 menit, kecepatan 0,5x); ketepatan waktu
klik bergantung pada pemutar browser; pemutaran ulang butuh CPU server dan tidak real-time; angka hasil hanya
berlaku untuk klip itu, bukan semua kondisi.
- **Perkiraan kasar:** ±2-3 hari.

#### Rancangan rinci D (arsitek + keputusan pengguna, 4 Des 2026)

- **Keputusan pengguna:** tanpa halaman baru. Hitung manual menjadi tab ketiga "Hitung manual" di editor penanda
(`/app/penanda/:id?tab=hitung&klip=...`), seperti tab "Label frame". Loader `routes/app/penanda.tsx` sudah
mengalihkan ke kamera klip dan memvalidasi `namaKlipSah`. Tombol "Hitung" di daftar klip GT (halaman Latih) membuka
tab ini. Jawaban 2-4 diasumsikan ikut usulan: log+CSV disimpan walau video terhapus; antre lewat angka per jenis
(mode klik kendaraan menyusul); toleransi ±2 dtk bersifat indikatif.
- **Endpoint** (di `latihApi`, prefix `/api/app/latih/gt`, super-admin, `no-store`):
  - `GET /klip`: klip `gt:true` (nama, durasi, kameraId, sisa umur, jumlah sesi, codec, terkunci).
  - `GET /:klip/info`: fps, lebar, tinggi, durasi, penanda versi aktif + nomor.
  - `GET /:klip/video`: tanpa `Range` 200 + `Accept-Ranges`; rentang tunggal 206 `Content-Range`; rentang ganda atau
  di luar rentang 416 `bytes */N`; `video/mp4`, `nosniff`; klip non-GT 404 `BUKAN_KLIP_GT`; nama lewat `namaKlipSah`.
  - Sesi: `POST /:klip/sesi` (jenis `utama`|`ulang`, memasang kunci), `GET /:klip/sesi`, `GET|PUT /:klip/sesi/:sid`
  (revisi optimistis, 409 `REVISI_BASI`, maks 2 MB), `POST .../selesai`, `DELETE .../:sid`, `GET .../sesi/:sid/csv`.
  - Banding: `POST .../sesi/:sid/banding` (202, tugas latar, gerbang `tugas-berat` jenis `hitung`, ditolak 409
  `SERVER_SIBUK` saat live/pra-label/latih/banding model/simulasi), `GET /gt/tugas`, `POST /gt/tugas/batal`,
  `GET .../sesi/:sid/banding`.
  - `sid` memakai regex `s\d{8}-\d{6}-[0-9a-f]{4}`. Kunci retensi berupa sewa 2 menit (PUT memperpanjang;
  selesai atau habis melepas).
- **Codec:** klip dengan privasi di-encode libx264 yuv420p (aman); tanpa privasi `-c copy` mengikuti sumber (bisa
HEVC). ffprobe codec saat daftar; bila bukan H.264, UI memperingatkan. Tanpa transkode di D.
- **Data:** log JSON v1 di `latih/gt/<klip>/<sid>.json` (di luar `rekaman/`, tidak ikut terhapus; `gt/` ditambah ke
`.gitignore` latih). Isi: meta, `sumberWaktu` (rvfc|currentTime), `klipInfo`, `penanda{kameraId,nomor}`,
`kejadian[] {n,t,jenis,tipe: masuk|masuk_sisi|keluar,kecepatan,catatan?}`, `sampelAntre[] {menit,t,perJenis,catatan?}`,
`catatanKlip`. Undo/redo di klien.
  - CSV dari log (`gtKeCsv`): kolom `klip,menit,jenis,masuk,masuk_sisi,keluar,antre,catatan` (PANDUAN B).
  - `menit=floor(t/60)`; semua 7 jenis tiap menit dengan nol eksplisit; `t` dijepit [0,durasi).
  - Menit terakhir parsial memakai aturan `ringkasMenit` (antre kosong + catatan); antre dari sampel detik ke-30.
- **UI tab:** panggung video ber-aspect-ratio klip + lapisan penanda Konva `pointer-events:none` di atas
(koordinat ternormalisasi). Kontrol sendiri: putar/jeda, kecepatan 0,25/0,5/0,75/1, slider, ±5 dtk, satu frame.
Waktu dari `requestVideoFrameCallback` `mediaTime`.
  - Papan ketik: 1-7 jenis (motor, mobil, bus, truk, sepeda, becak, bentor); mode sticky A masuk garis / S masuk
  sisi / D keluar; Spasi/K putar; Ctrl+Z/Ctrl+Y; ←/→ 5 dtk; `,` `.` satu frame; `[` `]` kecepatan; N dialog antre.
  Memakai pola `usePintasanLabel` (abaikan saat mengetik atau dialog).
  - Penghitung 7 jenis × 3 tipe (menit berjalan + total); daftar kejadian (klik lompat ke t-1,5 dtk; hapus dengan
  konfirmasi).
  - Berhenti otomatis di detik ke-30 tiap menit (belum disampel): jeda, seek tepat, dialog 7 NumberInput.
  - Simpan otomatis (debounce 5 dtk, saat jeda, `visibilitychange`) dan lanjutkan sesi. Ponsel: papan tombol besar.
  - Hasil banding: tabel menit × jenis (GT, mesin, selisih; kartu di ponsel), ringkasan MAE/rasio, peringatan
  stride tetap ≠ live ±5 fps, dan kejadian tidak cocok.
- **Pencocokan per kejadian:** serakah per (jenis,tipe), toleransi ±2 dtk; kategori cocok/hilang/lebih/salah jenis;
median selisih waktu (jeda reaksi); tidak mengklaim penyebab; indikatif. Alat E sudah mencatat kejadian lengkap di
memori (`ukur-masuk-sisi.ts` ±263-272, CSV hanya sebagian ±350), jadi ekspor dibuat lengkap.
- **Langkah:**
  - Refaktor inti `main()` alat E (`ukur-masuk-sisi.ts` ±237-291) menjadi `server/hitung/ukur-klip.ts` +
  `ukur-logika.ts` (`tools/ukur-masuk-sisi-logika.ts` jadi `export *`; 10 tes lama tetap lulus).
  - D1 `server/hitung/` (log, `gtKeCsv`, validasi, simpan atomik, sewa, `cocokkanKejadian` + tes).
  - D2 endpoint video/daftar/info. D3 endpoint sesi + CSV + PANDUAN B + CHANGELOG. D4 tugas banding.
  - Klien: D5 tab + pemutar + lapisan + pintasan + penghitung + undo/redo + daftar; D6 dialog antre + simpan
  otomatis + lanjutkan; D7 hasil banding.
  - D8 integrasi + uji nyata (`asset/clip_60s.mp4` disalin sebagai klip GT uji di `LATIH_DIR` sementara).
  - Titik berhenti: setelah D2, D6 (pengguna menghitung klip pendek), dan D8. Perkiraan 3-4 hari.
- **Risiko:** jeda klik 0,3-1 dtk membuat pencocokan per kejadian bias; stride tetap ≠ live; klip HEVC tanpa privasi
mungkin tak bisa diputar; sewa kunci hilang saat restart; menghitung 7 jenis di klip padat melelahkan (satu jenis
per putaran).
- **Tidak bisa diuji agent:** akurasi waktu klik, pemutaran browser nyata (codec, rvfc, seek tepat 30,0), ergonomi
papan ketik, dan ponsel.

### E. Perbaiki hitungan masuk dari seberang (Tahap 2)

Bergantung pada hasil D (agar tahu seberapa besar masalahnya sebelum memperbaiki).

- **Tujuan:** kendaraan dari seberang yang masuk antrean lewat sisi kiri zona ikut terhitung.
- **Pilihan:**
  - **(a) Beberapa garis masuk per kaki.** Garis hijau ditambah garis "masuk dari seberang" di sisi kiri zona;
  editor penanda bisa menambah garis masuk kedua; warna kotak menjadi biru setelah melewati garis mana pun.
  **Usulan awal**, karena risiko hitung ganda paling kecil (satu kendaraan dihitung sekali per kaki).
  - **(b) Longgarkan aturan masuk lewat sisi zona** (tanpa garis baru). Lebih sederhana bagi pengguna, tetapi
  lebih rawan hitung ganda saat ID berganti.
- **Berkas yang kemungkinan terdampak:** `dashboard/server/lalin/antrean-io.ts`, mesin dan skema penanda di
`dashboard/server/lalin/`, `dashboard/app/components/penanda/EditorPenanda.tsx`, kontrak live dan kartu hitungan.
- **Verifikasi:** tes sintetis; ukur pada klip yang **sama** dengan D dan bandingkan dengan hitungan manual
(sebelum/sesudah); kesetaraan 3e (`DETEKSI_DEDUP=0`) tetap selisih 0 bila jalur lama tidak boleh berubah.
- **Risiko:** hitung ganda; perubahan skema penanda tersimpan (perlu migrasi yang tidak merusak penanda lama).
- **Perkiraan kasar:** ±1-2 hari.

#### Langkah E (4 Des 2026)

Pengguna memilih menghitung manual sendiri (belum lewat UI D) lalu meminta E dikerjakan. Urutan:

1. **Alat ukur** `dashboard/tools/ukur-masuk-sisi.ts` (sedang dibuat): memutar ulang klip lewat jalur dashboard dan
 mencetak per menit per jenis: masuk-garis, masuk-sisi, keluar, antre. Dijalankan dengan `ANTREAN_MASUK_SISI=1`
 dan `=0` untuk melihat sumbangan aturan (f). Pembanding opsional `--gt ground_truth.csv`.
2. **Pengguna merekam klip GT** dan menghitung manual sesuai `latih/PANDUAN.md` bagian B (kolom baru `masuk_sisi`;
 `antre` didefinisikan sama dengan dashboard).
3. **Jalankan alat** pada klip yang sama, lalu tulis tabel perbandingan di plan ini (bagian Hasil).
4. **Keputusan:**
   - bila `masuk_sisi` manual jauh lebih besar daripada yang tertangkap aturan (f), atau aturan (f) menambah hitung
    ganda: rancang garis masuk kedua (pilihan a; butuh migrasi `garisMasuk` menjadi daftar);
   - bila cukup baik: E selesai tanpa perubahan kode.

Catatan: D versi UI belum dibuat. Hitung manual sementara di luar UI (VLC/Excel). Tanyakan nanti apakah D UI tetap
dibuat.

Risiko tambahan E: putar ulang dengan stride tetap tidak sama dengan live (±5 fps), jadi selisih kecil bisa berasal
dari perbedaan itu. Status saat ini: `latih\rekaman` kosong dan belum ada `ground_truth.csv`; belum ada angka hasil.

### F. Motor melaju yang lolos (Tahap 3)

- **Tujuan:** tahu seberapa jauh setelan bisa memperbaiki motor melaju yang tidak terdeteksi.
- **Langkah garis besar:** uji beberapa setelan pada klip yang sama (ambang keyakinan, fps, umur minimum track,
buffer pelacak). Tabel: terdeteksi / hitung ganda / kotak palsu dibanding hitungan manual.
- **Berkas yang kemungkinan terdampak:** setelan deteksi dan pelacak di `dashboard/` (hanya bila ada yang
dipilih), alat ukur di `dashboard/tools/`, catatan hasil di plan ini.
- **Verifikasi:** tabel di atas, ditulis jujur termasuk setelan yang gagal.
- **Risiko:** perbaikan **terbatas**. Perbaikan utama tetap fine-tune model (plan matangkan-satu-kaki). Menurunkan
ambang dan umur minimum menambah kotak palsu dan hitung ganda.
- **Perkiraan kasar:** ±1 hari. Bisa jalan paralel setelah D.

### G. Simulasi lalu lintas di UI

Dua pilihan:

- **S1. Simulasi sederhana di browser.** Model antrean per kaki dengan lampu yang bisa diatur; interaktif tetapi
kasar dan **bukan SUMO**. Cepat dibuat, tidak butuh server berat.
- **S2. Menjalankan SUMO dari UI.** Pilih algoritma (waktu tetap, teraktuasi, Max Pressure, hibrida) dan sumber
permintaan (isi manual atau data kamera). Server menjalankan skrip di `sumo/` yang sudah ada. UI menampilkan
tabel/grafik tundaan dan panjang antrean per algoritma. Animasi kendaraan menyusul belakangan.
- **Usulan:** S2 dengan permintaan isi manual dulu.
- **Berkas yang kemungkinan terdampak:** S2: endpoint dan tugas latar baru di `dashboard/server/`, memanggil
`sumo/jalankan_eksperimen.py` atau `sumo/uji_singkat.py` lewat Python `.venv` (seperti `LATIH_PYTHON`), halaman
baru di `dashboard/app/`. S1: halaman dan modul simulasi baru di `dashboard/app/`.
- **Verifikasi:** tes sintetis untuk pembungkus pemanggil dan pembacaan hasil; pytest `sumo\tests`; uji SUMO
singkat; uji pengguna.
- **Catatan jujur:**
  - Data kamera **belum layak** jadi masukan: deteksi ±1/3 dan masuk dari seberang belum terhitung. Sambungkan
  setelah D/E terukur.
  - Kamera hanya melihat **satu kaki**. Kaki lain butuh perkiraan atau kamera lain (di riset SUMO, kaki tanpa data
  diisi perkiraan, K8).
  - `CLAUDE.md` menulis TraCI/libsumo dengan Python 3.14 belum dicek, tetapi `sumo/README.md` mencatat hasil cek
  14 Nov: `traci` dan `sumolib` bisa diimpor dari `.venv`, `libsumo` tidak bisa (dibangun untuk Python 3.11).
  Jadi S2 memakai `traci`, yang lebih lambat. Perlu dipastikan lagi di mesin ini sebelum mulai, dan `CLAUDE.md`
  mungkin perlu diperbarui.
  - Beban CPU server: satu simulasi SUMO lewat `traci` memakan CPU yang sama dengan sesi deteksi live. Perlu
  batas satu simulasi sekaligus dan penolakan saat live berjalan.
  - Hasil SUMO adalah riset algoritma (plan `2026-11-14-riset-sumo-lampu.md`); matriks A dan B penuh belum
  dijalankan, jadi hasil di UI bukan klaim kinerja nyata.
- **Risiko:** SUMO tidak terpasang di server tujuan (mis. bila dashboard dipasang di tempat lain); jalur Windows;
durasi simulasi lama.
- **Perkiraan kasar:** ±3-5 hari (S2). S1 lebih singkat, belum diperkirakan.
- Lanjutan: plan/2026-12-07-diagram-ringkas-simulasi.md
- Lanjutan: plan/2026-12-09-analisis-pola-lalin.md dan plan/2026-12-09-mode-bayangan-lampu.md
- Lanjutan: plan/2026-12-09-simpang-layar-pantau.md

#### Rancangan rinci G (arsitek, 4 Des 2026; belum dikerjakan)

- **Langkah 0 (dicek 4 Des 2026):** SUMO 1.28.0, `SUMO_HOME` tingkat Machine (`C:\Program Files (x86)\SUMO\`),
`sumo.exe` ada di PATH. `traci` dan `sumolib` dari `.venv` bisa diimpor, `libsumo` tidak. `uji_singkat.py --akhir 900`
sukses dalam 14 dtk (teleport 0, tabrakan 1 yang perlu dicek di riset SUMO, selisih kekekalan 0, tundaan rata
61,2 dtk). Pytest `sumo\tests`: 227 lulus.
- **Temuan:** `pembungkus.jalankan` tidak punya callback progres, dan "berhenti" belum dibaca (`baca_tripinfo` hanya
membaca timeLoss/waitingTime, `pembungkus.py` ±368-374). Usul: tambahan aditif yang bawaannya mati di
`pembungkus.py`, yaitu parameter `kemajuan(t_sim)` tiap 60 dtk simulasi dan `waitingCount` menjadi `berhenti_rata`
di `metrik_per_kaki`. `jalankan_eksperimen.py` tidak diubah.
- **`sumo/simulasi_ui.py`:** subperintah `periksa`, `rencana --masukan` (hanya Webster, tanpa SUMO), dan
`jalankan --masukan --keluar`.
  - Masukan: per kaki U/T/S/B arus kend/jam per jenis (motor, mobil, bus, truk), belok % kiri/lurus/kanan, dan
  sumber. Algoritma: `waktu_tetap`, `teraktuasi`, `max_pressure`, `hibrida`. Seed maksimal 5. Pemanasan 600 dtk,
  ukur 1800 atau 3600 dtk.
  - Y per kaki = q_PCU/1978 (perkiraan, PCU placeholder). Y >= 1 ditolak dengan `LEWAT_JENUH`. Rute dibangkitkan
  per kaki dengan `buat_permintaan` tanpa mengubahnya.
  - Progres lewat stdout JSONL. Hasil JSON ditulis atomik: per algoritma/kaki/seed plus rangkuman (selang 95%) untuk
  tundaan rata, tunggu p95, antrean rata dan terpanjang (m), lolos per jam, dan berhenti rata. Penanda mutu:
  teleport, tabrakan, kekekalan.
  - Kode galat: `MASUKAN_TIDAK_SAH`, `LEWAT_JENUH`, `ALGORITMA_TIDAK_DIKENAL`, `SUMO_TIDAK_ADA`,
  `TRACI_TIDAK_ADA`, `SUMO_GALAT`, `PYTHON_GALAT`.
  - Satu run 70 menit simulasi memakan 30-155 dtk. Maksimal 20 run berurutan.
- **Data:** `dashboard/storage/simulasi/` (`SIMULASI_DIR`).
  - `skenario/<id>.json`: kaki dengan sumber manual/hipotesis/kamera-nanti. Bawaan: kaki kamera manual, tiga kaki
  lain hipotesis.
  - `hasil/<hid>.json`: skenario yang dibekukan, hasil, dan status.
  - `kerja/<hid>/`: dihapus setelah selesai. Batas 50 skenario dan 100 hasil.
- **Server:** `server/simulasi/*` dan `server/api/simulasi.ts` (`/api/app/simulasi`: status, skenario CRUD,
rencana, jalankan 202, tugas, batal, hasil). Hanya super-admin, audit `simulasi.jalankan` dan `simulasi.hapus`.
  - Gerbang `tugas-berat` jenis `simulasi`: ditolak saat live/pra-label/latih/banding berjalan, dan live baru
  ditolak selama simulasi.
  - Pemijah baru yang membaca stdout per baris. Batal atau batas waktu memakai `taskkill /PID <pid> /T /F` agar
  `sumo.exe` tidak tertinggal. Env opsional `SIMULASI_SUMO_HOME`. Jalur tidak dikirim ke browser.
- **UI:** rute `/app/simulasi` dan NAV (super-admin).
  - Komponen: FormSkenario (4 kaki, lencana "hipotesis, bukan data kamera"), PratinjauWebster (Y, siklus, hijau;
  Jalankan mati bila Y >= 1), PilihJalankan (algoritma, seed, durasi, perkiraan waktu), ProgresSimulasi (polling,
  Batalkan), TabelHasil (per kaki x algoritma, rata ± selang; kartu di ponsel; bar Mantine Progress, tanpa pustaka
  grafik baru), RiwayatHasil.
  - Peringatan tetap: hasil simulasi bukan kinerja nyata; asumsi kendaraan dan arus jenuh; PCU placeholder; kaki
  hipotesis; matriks A/B riset belum dijalankan. Tanpa animasi.
- **Langkah:**
  1. G1: Python `sumo/`, pytest, dan uji SUMO singkat (2 algoritma x 1 seed, ukur 600).
  2. G2: server, paralel dengan G1 (Python palsu JSONL, uji batal dan gerbang).
  3. G3: klien, setelah tipe G2 ada.
  4. G4: integrasi, uji nyata 4 algoritma x 1 seed, uji batal (tidak ada `sumo.exe` tersisa), dan dokumen.
  - Titik berhenti: uji browser oleh pengguna. Perkiraan 4-5,5 hari kerja worker.
- **Risiko:** `sumo.exe` tertinggal bila server mati mendadak; CPU penuh 10-40 menit; Y dari PCU placeholder; seed
0-4 sama dengan seed evaluasi riset (dicatat).

### H. Model hasil latih di UI

- **Tujuan:** model hasil fine-tune di Colab bisa dipasang dan dibandingkan dari UI, tanpa terminal.
- **Langkah garis besar:**
  1. Unggah berkas model (`.pt` dan/atau `.onnx`). Super-admin saja, ada batas ukuran, dan berkas divalidasi.
  2. Bila `.pt`, server mengonversi ke ONNX lewat Python `.venv` (`ultralytics export`), memakai pola pemanggil
  `server/latih/python.ts`.
  3. Simpan berversi; model lama tidak ditimpa.
  4. Bandingkan model baru dengan model lama pada **klip yang sama** lewat jalur putar ulang dashboard
  (`tools/kesetaraan-3e.ts` / mode klip-uji). Hasilnya angka pembanding, **bukan akurasi**, kecuali ada hitungan
  manual (GT) dari D.
  5. Tombol "Pakai model ini" untuk live, dengan konfirmasi, dan tombol kembali ke model lama. Ditolak saat sesi live
  berjalan, atau diterapkan pada sesi berikutnya (dipilih saat dikerjakan).
  6. Petunjuk Colab di UI dan di `latih/PANDUAN.md`: unggah zip dataset, perintah latih, unduh `best.pt`.
- **Berkas yang kemungkinan terdampak:** `dashboard/server/deteksi/` (pemuat model ONNX), `dashboard/server/latih/`,
`dashboard/server/api/latih.ts`, `dashboard/app/components/latih/`, `latih/` (skrip ekspor Python),
`latih/PANDUAN.md`.
- **Verifikasi:** tes API (hanya super-admin, berkas tidak sah ditolak, versi lama tetap utuh); pytest `latih\tests`
bila skrip Python berubah; uji video `asset\clip_60s.mp4` dengan model baru (`--device cpu`); uji pengguna.
- **Risiko:**
  - Kelas model baru (7 kelas) berbeda dari COCO, jadi pemetaan kelas di dashboard (`pemetaan_coco`) harus
  mengikuti.
  - Ukuran masukan dan opset ONNX harus cocok dengan `MesinOrt`.
  - Lisensi AGPL-3.0 berlaku untuk model turunan.
  - Model baru bisa lebih buruk di kondisi lain (malam, hujan, kamera lain).
- **Perkiraan kasar:** ±1-2 hari.

#### Rancangan rinci H (arsitek, 3 Des 2026; belum dikerjakan)

- Perubahan setelah jawaban 12-13: tidak ada unggah `.pt`, `latih/alat_model.py`, maupun pemindai pickle;
aktifkan dengan `mulaiUlangLive:true` menghentikan dan memulai ulang live.
- **Temuan:**
  - Model dibaca sekali saat proses mulai (`server/deteksi/pengelola-bawaan.ts` ±144, 224-225, 276). Perlu
  resolver `modelAktif()` yang dipanggil tiap sesi live mulai.
  - Detektor sudah mendukung nc≠80 lewat metadata `names` (`kelas-model.ts` ±179-205; id internal sepeda 1,
  becak 100, bentor 101).
  - Pra-label perlu peta tambahan: id internal 1 ke kelas 4, 100 ke kelas 5, 101 ke kelas 6. Peta ini ditutup
  saat model berganti.
  - Kategori dashboard tidak perlu diubah. Kelas mengalir sebagai string, dan PCU placeholder sudah ada untuk
  sepeda 0,2, becak 0,8, bentor 0,8.
  - Notebook Colab sudah mengekspor ONNX dengan NMS (`eks0-448x960-nms.onnx`). Dataset eks0 punya 4 kelas,
  jadi validasi menerima nc 4 dan 7 (nc 80 hanya untuk uji COCO).
- **Penyimpanan:**
  - `dashboard/storage/model/versi/<id>/` dengan `id = mYYYYMMDD-HHMMSS-<sha8>`, berisi `model.onnx`,
  `sumber.pt` (opsional), `meta.json` (sumber, kelas, nc, ukuran masukan, kepala, sha256, pengunggah,
  catatan, hasil validasi), dan `banding/`.
  - Model bawaan `yolo26s-448x960-nms.onnx` didaftarkan sebagai versi semu `bawaan` (hanya-baca).
  - Usulan: batas 120 MB per berkas dan 10 versi, tanpa hapus otomatis. Versi aktif dan versi sebelumnya tidak
  bisa dihapus. sha256 yang sama ditolak 409.
- **Validasi:**
  - ONNX diperiksa di Bun: muat ORT, kepala NMS, nc, nama kelas dikenal, imgsz kelipatan 32, dan satu infer uji.
  - `.pt` dikonversi lewat `latih/alat_model.py ekspor` (Python `.venv`), setelah pemindaian opcode pickle
  dengan allowlist modul, di subproses dengan batas waktu.
  - Risiko sisa: `torch.load` bisa menjalankan kode dari pickle.
- **Endpoint** `/api/app/latih/model` (super-admin):
  - `GET /model`, `POST /model` (multipart; tugas latar 202), `GET /model/tugas`, `POST /model/tugas/batal`.
  - `POST /model/:id/banding`, `GET /model/:id/banding[/:bid]`, `POST /model/:id/aktifkan`,
  `POST /model/kembalikan`, `PATCH /model/:id`, `DELETE /model/:id`.
- **Model aktif:** disimpan di `storage/model/aktif.json` (id, sebelumnya, waktu, oleh); aksi diaudit sebagai
`latih.model_*`. Usulan: aktifkan ditolak saat live berjalan. Env `DETEKSI_MODEL` bila diisi menang (UI
menampilkan "dikunci env").
- **Gerbang tugas berat** (`server/deteksi/tugas-berat.ts`): konversi dan banding ditolak saat live,
pra-label, atau tugas latih berjalan. Live ditolak `SERVER_SIBUK` selama gerbang dipegang.
- **Banding:**
  - Fungsi putar ulang bersama diangkat dari `tools/kesetaraan-3e.ts` ke `server/deteksi/putar-ulang.ts`
  (selisih kesetaraan harus tetap 0).
  - Frame didekode sekali, dua model dijalankan berurutan, stride tetap ±10 fps (beda dari live ±5 fps).
  - Hasil: deteksi dan track unik per kelas, masuk/keluar per kelas per menit, antrean, infer ms median dan
  p95, dengan teks "angka pembanding, bukan akurasi".
  - Perkiraan durasi: `clip_60s` 3-4 menit; klip 5 menit sekitar 15 menit.
- **Klien dan UI langkah 6:** `LangkahModel`, `UnggahModel`, `ProgresTugasModel`, `BandingModel`, dan
`app/lib/latih/model-api.ts`. Konfirmasi untuk Pakai, Kembalikan, dan Hapus.
- **Langkah:**
  - H1: `latih/alat_model.py` + pytest.
  - H2: simpan, validasi, aktif, tugas, gerbang, resolver, dan pra-label.
  - H3: putar ulang dan banding.
  - H4: API.
  - H5: klien, paralel dengan kontrak H4.
  - H6: dokumen.
  - Coder A: `server/**` dan `latih/**`. Coder B: `app/**`.
  - Titik berhenti: (1) unggah ONNX sampai aktif; (2) banding; (3) UI dan uji browser oleh pengguna.
- **Uji sebelum ada `best.pt` asli:** konversi `yolo26s.pt` (COCO) dan ONNX 7 kelas sintetis berbobot acak.
Ini hanya membuktikan alur, bukan mutu.
- **Risiko:**
  - Pickle (lihat Validasi).
  - Putar ulang tidak sama dengan live.
  - CPU penuh selama banding.
  - Batas body Bun 128 MB belum dicek.
  - Riwayat per kelas tercampur sebelum dan sesudah ganti model.

#### Catatan jalur latih: dataset umum dulu (ide pengguna, 3 Des 2026; belum diputuskan)

- Ide pengguna: latih dulu dari dataset umum (tanpa data CCTV live), pakai di live; bila kurang, tambah data latih
dari CCTV, karena tiap sudut kamera berbeda.
- Pendapat orkestrator: masuk akal sebagai urutan. Catatan: model sekarang (yolo26s COCO) sudah dari data umum dan
baru ±1/3 terdeteksi; penilaian tetap harus memakai frame/klip CCTV Magelang (banding H, akurasi lewat D); satu
model bisa dilatih dari campuran dataset umum + sedikit frame beberapa kamera, tidak perlu model per kamera.
- Isi `datasets/indonesia-vehicle-v1` (dicek orkestrator 3 Des 2026): Roboflow CC BY 4.0, 5 kelas (Bus, Mobil,
Motor, Pickup, Truck; Pickup -&gt; mobil); `train/` 130 gambar TANPA label, `test/` 1050 gambar 640x640 berlabel,
tidak ada `valid/` walau `data.yaml` menyebutnya. Kotak di test: Bus 226, Mobil 290, Motor 182, Pickup 216,
Truck 228 (±1 kendaraan per gambar), ±95 baris poligon (bukan kotak). Tidak ada sepeda, becak, bentor.
Kesimpulan: kecil, sedikit motor, kemungkinan bukan sudut CCTV; tidak cukup sebagai satu-satunya data latih.
Alat dataset sekarang membatasi dataset umum maks 30% dan mewajibkan val/test Magelang; bila jalur ini dipilih,
batas itu perlu dijadikan pilihan.

## Hasil debat (2 Des 2026)

Tiga peninjau: pembela, pengkritik, dan penilai kelayakan S2. Ringkasan di bawah; usulan belum diputuskan sampai
pengguna menjawab pertanyaan 7-9.

### Pembela: banyak kode bisa dipakai ulang

- `dashboard/server/api/latih.ts`: semua endpoint super-admin; `GET /frame` hanya jumlah; `DELETE /frame/:klip` per klip.
- `dashboard/server/latih/frame.ts`: `RE_BERKAS_FRAME`, `bacaMetaFrame` (menyimpan gt dan kameraId).
- `dashboard/server/cctv/acuan.ts`: `simpanAcuan`, `periksaJpegAcuan`, tulis atomik; endpoint di
`dashboard/server/api/cctv.ts` baris 136.
- Putar ulang: `dashboard/tools/kesetaraan-3e.ts` dan mode klip-uji di `dashboard/server/deteksi/pengelola-bawaan.ts`.
- Alat ukur: `dashboard/tools/ukur-antrean-io.ts`, `ukur-kotak-ganda.ts`, `banding-resolusi*.ts`.
- `KanvasKotak.tsx` (tipe `Kotak` ternormalisasi, hanya tampil) dan pemanggil Python `dashboard/server/latih/python.ts`.
- Perkiraan: A, B, F wajar. D sebaiknya batas atas 3 hari. E mendekati 2 hari bila pilihan (a). G dinaikkan ke 4-6
hari (penilai S2: 3-5 hari realistis untuk lingkup minimum, tabel saja).

### Pengkritik (dari yang paling serius)

1. **E:** pilihan (b) sudah ada di kode. Aturan (f) "masuk lewat sisi zona" ada di
`dashboard/server/lalin/antrean-io.ts` baris 26-31, nyala bawaan lewat `ANTREAN_MASUK_SISI=1` (terverifikasi
orkestrator). Usul: E diubah menjadi "ukur aturan (f) terhadap hitungan manual D"; pilihan (a) hanya bila (f)
terbukti kurang. Pilihan (a) butuh migrasi `garisMasuk` tunggal (`server/lalin/penanda/konfig.ts` baris 53)
menjadi daftar, plus versi skema (`konfig.ts` baris 74) dan tabel `penanda_versi`.
2. **D:** putar ulang tidak sama dengan live. Live HLS memakai `fpsMaks` 8, membuang frame lama, nyata ±5 fps;
alat yang ada memakai stride tetap 10 fps. Usul: putar ulang deterministik dengan stride tetap, plus opsi "tiru
live", dilaporkan terpisah.
3. **D:** simpan klik sebagai log kejadian JSON (waktu, jenis, arah); CSV dibuat dari log. Pencocokan memakai
toleransi ±1-2 detik. Waktu diambil lewat `requestVideoFrameCallback`/`mediaTime`. Definisi `antre` pada GT
(`latih/PANDUAN.md` baris 181, "berhenti atau merayap") berbeda dengan antrean input-output dashboard; perlu
diputuskan.
4. Endpoint klip belum punya `Range`. Perlu tes 206/416, rentang ganda ditolak, `no-store`, dan validasi
`namaKlipSah` (`server/latih/nama.ts` baris 9). `+faststart` sudah ada (`server/latih/rekam.ts` baris 94).
5. **D:** klip GT perlu kunci "sedang dihitung/diputar ulang" terhadap retensi dan hapus. Putar ulang saling
meniadakan dengan live dan tugas latih (`lainAktif`, `server/latih/frame.ts` baris 141). Catat versi penanda
yang dipakai.
6. **A:** hapus per frame belum ada (kalimat lama "aksi hapus frame sudah ada" keliru, sudah diperbaiki). Hapus
frame berlabel harus ikut menghapus `berlabel/images` dan `labels`.
7. **B:** area hitam bukan hal baru; risiko sebenarnya adalah rasio aspek/`ukuranAcuan` (sudah dimasukkan ke risiko B).
8. **C:** jangan menulis ulang format YOLO di TypeScript. Tambah subperintah `latih/alat_ui.py` yang menerima JSON
dan memakai `_periksa_baris` (satu penulis). Bedakan "frame tanpa kendaraan" (berkas kosong) dari "belum
dilabel". Pra-label hanya 4 kelas COCO; sepeda, becak, bentor selalu manual.
9. **G** bertentangan dengan jawaban 6 (lihat penilai S2).
10. **Urutan:** D butuh penanda Magelang yang benar (garis masuk ada, arah garis berhenti dibetulkan,
`latih/PANDUAN.md` baris 195-196). Ini syarat setelah B dan dicentang sebelum D. `masuk_sisi` didefinisikan
secara geometris agar GT tetap berlaku setelah E.
11. Kecil: nomor frame (`_f%06d`, vfr + mpdecimate) bukan waktu video, jadi galeri tidak bisa menampilkan detik
tepat. Juga `asset/evaluate_counts.py` dan `ringkas_k13.py` membaca `ground_truth.csv`; kolom baru bisa
memengaruhinya (belum dicek).

### Penilai kelayakan S2

- Bisa lewat skrip tipis baru `sumo/simulasi_ui.py`: masukan arus per kaki, algoritma, seed; rencana waktu tetap
dari `rencana_webster(arus)`, ditolak bila Y >= 1 (`sumo/buat_permintaan.py` baris 152); keluaran satu baris
JSON. Bahan: `buat_permintaan.buat(arus_tetap=...)` dan `pembungkus.jalankan(...)` dengan `metrik_per_kaki`.
`jalankan_eksperimen.py` tidak diubah.
- Hanya `traci` (`sumo/README.md` baris 12-15); catatan di `CLAUDE.md` root sudah usang. `SUMO_HOME` harus terlihat
oleh proses Bun. Risiko `sumo.exe` yatim saat proses dibunuh; gunakan `taskkill /T`.
- Durasi: satu run 70 menit simulasi memakan 30-155 detik; 4 algoritma x 5 seed bisa 10-40 menit, melewati batas
Python 10 menit. Jadi perlu tugas latar asinkron, satu sekaligus, bisa dibatalkan, dan ditolak saat live aktif
(`kunci-kamera.ts` hanya mengunci kamera, perlu penanda baru).
- **Konflik:** kamera hanya melihat satu kaki. "Menunggu kamera lain" berarti S2 sekarang tidak punya masukan
jujur. Pilihan: (i) S2 sebagai skenario hipotetis, keempat kaki diisi manual berlabel "hipotesis, bukan data
kamera"; atau (ii) G ditunda sampai ada kamera lain. Usul: langkah 0 G adalah cek impor `traci` di mesin ini.

## Urutan yang diusulkan orkestrator

**Urutan aktif (DISETUJUI pengguna 2 Des 2026, jawaban 10):** 29 syarat penanda Magelang (lihat "Syarat D" di bawah)
lalu C (label di UI) lalu H (model) lalu D lalu E dan F lalu G.

Alasan: label adalah jalan utama memperbaiki deteksi (baru ±1/3), dan pengguna ingin semua alur ada di UI. D tetap
wajib sebelum ada klaim akurasi model baru.

**Urutan lama (diganti 2 Des 2026; sebelumnya disetujui pada jawaban 3):**

B + A, lalu D (sekaligus Tahap 0-1), lalu E, lalu C, lalu G. F bisa paralel setelah D.

Alasannya: A dan B murah dan langsung menjawab keluhan "frame tidak tampil"; D memberi angka nyata untuk E dan F
dan juga syarat agar tidak ada klaim akurasi tanpa hitungan manual; C paling besar dan tidak mendesak selama
alur CVAT masih bisa dipakai; G paling terakhir karena masukan dari kamera baru layak setelah D/E.

**Titik berhenti** setelah tiap bagian: berhenti, beri ringkasan ke pengguna, tunggu arahan.

### Syarat D: betulkan penanda Magelang (task 29, langkah pertama urutan aktif)

- **Tujuan:** penanda kamera Magelang benar sebelum dipakai melabel (patokan di tab Label frame) dan sebelum D.
- **Keadaan:** garis masuk sudah ada; arah garis berhenti masih perlu dibetulkan (`latih/PANDUAN.md` baris 195-196).
Bila perlu, pakai gambar acuan dari frame (bagian B) supaya garis digambar di atas pemandangan yang jelas.
- **Cara:** dikerjakan pengguna di editor penanda; worker membantu hanya bila ada bug. `masuk_sisi` didefinisikan
secara geometris agar GT tetap berlaku setelah E.
- **Verifikasi:** pengguna memeriksa penanda tersimpan dan tampil benar di live; belum diuji.
- **Status:** selesai 2 Des 2026 (dibetulkan pengguna di editor penanda).

## Langkah implementasi

### Bagian A dan B (dikerjakan 2 Des 2026)

Bagian C sampai G belum dikerjakan; langkahnya ditulis setelah bagian itu dipilih.

1. Server (`dashboard/server/latih/galeri.ts` baru, metode baru di `layanan.ts`, rute di `server/api/latih.ts`):
   - `GET /api/app/latih/frame/:klip` daftar frame (nama, nomor, ukuran, berlabel, gt, kameraId; tanpa detik).
   - `GET .../frame/:klip/:nama` gambar penuh; `GET .../frame/:klip/:nama/mini` thumbnail lebar 320 (ffmpeg,
    cache di `frame/.mini/`, dibuang ikut hapus). Nama divalidasi `namaKlipSah` + `RE_BERKAS_FRAME`; header
    `private, no-store`, `nosniff`.
   - `POST .../frame/:klip/hapus` (daftar nama) menghapus frame + pasangan `berlabel/magelang/images` dan `labels`;
    409 bila tugas latih lain aktif; audit `latih.hapus_frame_pilih`.
   - `POST .../frame/:klip/:nama/acuan` (`kameraId?`, `paksa?`) memakai `simpanAcuan`. Rasio aspek dibandingkan
    dengan `ukuranAcuan` penanda aktif dan acuan lama; beda tanpa `paksa` = 409 `ACUAN_RASIO_BEDA`. Audit
    `latih.frame_acuan`.
2. Klien: `app/lib/latih/api.ts` (fungsi API), komponen `app/components/latih/GaleriFrame.tsx` (grid, pilih banyak,
hapus dengan konfirmasi, modal gambar penuh, tanda GT, tombol "Jadikan gambar acuan" dengan konfirmasi),
dipasang di `HalamanLatih.tsx`.
3. Tes `tests/latih/galeri.test.ts` (folder data sementara via `LATIH_DIR`-setara dan `FRAME_DIR`).
4. CHANGELOG, `dashboard/README.md`, bagian "Hasil" plan ini.

## File yang terdampak

Lihat tiap bagian di atas. Daftar pasti baru disusun setelah bagian dipilih.

## Cara verifikasi

- Tes dashboard: `bun test --cwd "C:\Users\Muhamad Sayid\Documents\TraficLight\dashboard" tests`, tsc, lint.
- Pytest sesuai bagian: `.\.venv\Scripts\python.exe -m pytest latih\tests -q`, dan `sumo\tests` untuk G.
- Uji video untuk perubahan hitungan (D, E, F): klip GT yang sama (atau `asset\clip_60s.mp4` untuk kesetaraan),
`--device cpu`. Tampilan browser diuji oleh pengguna (agent tidak menguji tampilan).
- Tanpa hitungan manual, hasil hanya ditulis sebagai angka pembanding, bukan akurasi.

## Risiko dan batasan

- Semua perkiraan waktu kasar; D, C, dan G paling mungkin meleset.
- Tampilan dan interaksi browser tidak bisa diuji otomatis; bergantung pada uji pengguna.
- Hitungan manual adalah kerja pengguna sendiri dan butuh waktu; akurasi tidak boleh diklaim sebelum selesai.
- Klip GT harus disimpan sampai selesai dihitung (14 hari); lewat itu terhapus otomatis.
- Perbaikan hitungan (E, F) bisa menambah hitung ganda; harus diukur, bukan diasumsikan.
- Syarat pemakaian stream pemda belum dicek.

## Pertanyaan untuk pengguna

1. "Frame masuk ke penanda" yang kamu maksud itu bagian A (galeri), B (jadi gambar acuan penanda), C (label  
kotak), D (hitung manual), atau gabungan? Yang mana yang paling kamu butuhkan dulu?  
Jawaban: semuanya
2. Simulasi: pilih S1 (sederhana di browser, kasar, bukan SUMO) atau S2 (menjalankan SUMO dari UI)? Usulan: S2  
dengan permintaan isi manual dulu.  
Jawaban: S2
3. Setuju dengan urutan B + A, D, E, C, G (F paralel setelah D), berhenti di tiap bagian? Atau ada yang mau  
didahulukan/dicoret?  
Jawaban: ya
4. Hitungan manual: setuju menambah kolom `masuk_sisi` (masuk dari seberang/sisi) di `ground_truth.csv`? Dan
apakah dicatat **per jenis** kendaraan (motor, mobil, bus, truk, dst.) seperti format PANDUAN sekarang, atau  
cukup total supaya lebih cepat?  
Jawaban: ya
5. Untuk C (label di UI): cukup 7 kelas tetap (motor, mobil, bus, truk, sepeda, becak, bentor) dan pra-label dari  
model yang dipakai sekarang? Atau CVAT tetap mau dicoba dulu?  
Jawaban: model yang sekarang dengan dataset yang ada
6. Untuk G: kaki simpang yang tidak dilihat kamera diisi bagaimana, perkiraan manual (kamu isi angkanya) atau  
menunggu kamera lain?  
Jawaban: menunggu kamera lain
7. G: pilih (i) skenario hipotetis, keempat kaki diisi manual dan diberi label "bukan data kamera", atau (ii)
tunda G sampai ada kamera lain?  
Jawaban: buat dulu ui nya untuk datanya menegnaik 2,3 dan 4 kaki itu nanti setelah 1 kaki ini sudah selesai
8. E: setuju E diubah menjadi "ukur aturan (f) yang sudah ada terhadap hitungan manual D", dengan garis masuk kedua
hanya bila (f) kurang?  
Jawaban: ya
9. Definisi `antre` di hitungan manual: tetap "berhenti atau merayap" (PANDUAN), atau disamakan dengan antrean
dashboard (masuk - keluar di zona)?  
Jawaban: samakan
10. Setuju urutan baru: penanda Magelang (29) → C label di UI → H model → D → E/F → G?  
Jawaban: setuju
11. Halaman Latih dirapikan jadi 6 langkah bernomor (Rekam, Ambil frame, Galeri, Label, Dataset + Colab, Model)?
Ekspor/impor CVAT dihapus setelah C teruji, atau disimpan?  
Jawaban: ya rapikan, tidak perlu CVAT; label di editor penanda (tab Label frame)
12. H: unggah `.pt` tetap dibuka (dengan pemindai pickle), atau ONNX saja? Usulan: dibuka, ONNX diutamakan.  
Jawaban: ONNX saja (3 Des 2026). Melatih tetap di Colab; notebook membuat .onnx dari best.pt; best.pt disimpan
di Drive untuk latih lanjut.
13. H: aktifkan model ditolak saat live berjalan (berlaku di sesi berikutnya setelah live dihentikan)? Usulan: ya.  
Jawaban: Pilihan (c): "Pakai model ini" saat live berjalan meminta konfirmasi, lalu live dimulai ulang otomatis
dengan model baru (sesi lama selesai dengan model lama). Hasil model dilihat lewat banding pada klip,
pra-label, dan live.
14. H: sepeda ikut "total kendaraan" dan antrean? Usulan: ya, PCU placeholder 0,2.  
Jawaban: ya
15. H: batas 10 versi dan 120 MB per berkas? Usulan: ya.  
Jawaban: ya
16. G: halaman simulasi hanya untuk super-admin? Usulan: ya.  
Jawaban: ya (super-admin saja)
17. G: durasi bawaan pemanasan 10 menit + ukur 30 menit simulasi ("singkat"), 60 menit sebagai pilihan? Usulan: ya.  
Jawaban: ikut usulan: pemanasan 10 menit + ukur 30 menit simulasi bawaan, 60 menit pilihan
18. G: batas sekali jalan 4 algoritma x 3 seed (maks 5 seed)? Usulan: ya.  
Jawaban: ikut usulan: maks 4 algoritma x 5 seed (20 run), bawaan 3 seed (setelah pengguna minta penjelasan ulang) 
19. G: arus tiap kaki diisi per jenis kendaraan (kend/jam), dengan tombol "isi dari komposisi bawaan"? Usulan: ya.  
Jawaban: ikut usulan: per jenis kend/jam + belok %, tombol "Isi dari komposisi bawaan" (motor 84, mobil 12, truk 3,6, bus 0,5)
20. D: rute baru /app/hitung atau tab di editor penanda?  
Jawaban: tab ketiga "Hitung manual" di editor penanda, tanpa halaman baru
21. D: log+CSV tetap disimpan walau video terhapus?  
Jawaban: diasumsikan ya (belum dikonfirmasi)
22. D: antre lewat angka per jenis dulu?  
Jawaban: diasumsikan ya (belum dikonfirmasi)
23. D: toleransi ±2 dtk, indikatif?  
Jawaban: diasumsikan ya (belum dikonfirmasi)

## Komentar pengguna

sebar agent untuk mendebatkan plan ini, update task di ptm dashboard di sana kan sudah ada task yang terbuat dan itu sudah tidak relevan dengan progress sekarang jadi task yang sudah ada aja ganti jadi progress sekarang

## Hasil (diisi setelah selesai)

### Bagian A dan B (2 Des 2026): dikerjakan, tampilan browser belum diuji

Dibuat:

- Server: `dashboard/server/latih/galeri.ts` (baru), metode galeri dan `jadikanAcuan` di `server/latih/layanan.ts`, rute
di `server/api/latih.ts`, aksi audit baru `latih.hapus_frame_pilih` dan `latih.frame_acuan` (`server/audit.ts`).
Endpoint (semua super-admin, `private, no-store`, nama divalidasi `namaKlipSah` + `RE_BERKAS_FRAME`):
`GET /frame/:klip`, `GET /frame/:klip/:nama`, `GET /frame/:klip/:nama/mini` (ffmpeg, lebar 320, cache
`latih/frame/.mini/`), `POST /frame/:klip/hapus` (`{nama: []}`), `POST /frame/:klip/:nama/acuan`
(`{kameraId?, paksa?}`).
- Hapus frame menghapus juga `berlabel/magelang/images` dan `labels` serta thumbnail; ditolak 409 bila ada tugas
rekam, frame, atau Python berjalan; meta klip dibuang bila frame habis. Hapus per klip lama juga membuang thumbnail.
- Acuan: rasio aspek (toleransi 1%) dibandingkan dengan `ukuranAcuan` penanda aktif lalu acuan lama; beda tanpa
`paksa` = 409 `ACUAN_RASIO_BEDA` (membawa ukuran frame dan pembanding), `simpanAcuan` dipakai ulang (atomik),
kamera divalidasi terhadap daftar CCTV.
- Klien: `app/components/latih/GaleriFrame.tsx` (grid thumbnail, pilih banyak, hapus dengan konfirmasi, modal gambar
penuh, tanda GT, "Jadikan Gambar Acuan" dengan konfirmasi timpa dan modal peringatan rasio), `app/lib/latih/api.ts`,
dipasang di `HalamanLatih.tsx` (item "Galeri frame"). Tidak ada tampilan detik.

Verifikasi (bun Windows 1.4.4, jalur Windows lewat `--cwd`): `tests/latih/galeri.test.ts` 13 tes lulus (401/403,
traversal, daftar, gambar, thumbnail, hapus satu/banyak/berlabel, 409 tugas aktif, acuan rasio sama/beda/paksa/acuan
lama utuh bila gagal, audit). `bun test tests` penuh: 1125 lulus, 20 dilewati, 0 gagal (1 run sebelumnya sempat 1
timeout 5 dtk pada tes e2e dataset lama di `frame-label.test.ts`, lulus sendiri dan pada run ulang; beban CPU).
`tsc --noEmit -p .` nol galat. `bun run lint`: tidak ada temuan di berkas yang diubah; 8 galat lama di berkas lain
(tests penanda/cctv, `.claude/settings.local.json`) tidak disentuh. `latih/alat_ui.py` tidak diubah (pytest tidak
dijalankan).

Perbaikan setelah review (2 Des 2026): thumbnail maksimal 2 ffmpeg serentak (antrean di `globalThis`) dan permintaan
bersamaan untuk frame yang sama digabung; sebelum rename, frame sumber dicek lagi (tidak ada `.mini` atau berkas
sementara yatim); hapus frame satu klip penuh juga menyapu `.mini` klip itu (juga saat frame sudah tidak ada).
Galeri kini punya Select kamera tujuan (daftar dari `GET /api/app/cctv`, tanpa URL; bawaan dari meta klip). 5 tes
tambahan (ffmpeg gagal, gabung, batas 2, yatim, sapu `.mini`); `galeri.test.ts` 18 tes lulus.

Batasan yang dicatat:

- Hapus frame satu klip penuh (endpoint lama `DELETE /frame/:klip`) TIDAK menghapus pasangan berlabel di
`berlabel/`; hanya hapus per frame/terpilih yang menghapusnya.
- `ukuranAcuan` penanda tidak diperbarui saat gambar acuan disimpan dengan `paksa` (sama dengan alur acuan dari
snapshot CCTV); penanda mungkin perlu digambar ulang.

Belum diuji: tampilan dan interaksi di browser/ponsel (grid, modal, konfirmasi) oleh pengguna; frame dengan privasi
nyata; uji dengan klip dan kamera nyata. Pengguna perlu restart `bun run dev` (plugin rute baru di `latih.ts` tidak
selalu dimuat ulang oleh `--hot`).

Bagian C sampai G belum dikerjakan.

### Catatan 2 Des 2026

- A dan B sudah diuji pengguna di browser dan diterima.
- Penanda Magelang (syarat 29) sudah dibetulkan pengguna: versi 4, garis masuk dan garis berhenti.
- Gambar latar antrean diputuskan permanen dan label "Mungkin basi" dihapus dari UI (field basi di server tetap).

### Bagian C1-C3 (3 Des 2026): dikerjakan, tampilan browser belum diuji

Dibuat:

- Server/Python: subperintah `simpan-label` di `latih/alat_ui.py` (format YOLO 6 desimal lewat `_periksa_baris`;
cek kotak keluar gambar; maksimal 500 kotak; label ditulis dulu, lalu gambar; rollback bila gagal, termasuk
tulis `klip_gt.json`). `ItemFrame` (`server/latih/galeri.ts`) punya `status` belum/sudah/kosong dan `kotak`;
`infoFrame` punya hitungan `kosong`.
- Endpoint: `GET/PUT/DELETE /api/app/latih/frame/:klip/:nama/label`. Kode 422 tambahan: `MASUKAN_TIDAK_VALID`,
`MASUKAN_TERLALU_BESAR`, `TERLALU_BANYAK_KOTAK`, `LABEL_KOSONG_TANPA_TANDA`. Audit `latih.hapus_label`; simpan
label tidak diaudit (hanya dicatat di log server).
- Kunci: simpan label ditolak 409 saat dataset/impor atau ambil frame klip yang sama berjalan; simpan bersamaan
diantrekan; hapus frame/dataset ditolak selama simpan label berjalan; rekam tidak terpengaruh. DELETE label
memindahkan gambar kembali ke `frame/` bila sumbernya sudah tidak ada.
- Klien: tab "Penanda" dan "Label frame" di `/app/penanda/:id?tab=label&klip=...&frame=...` (loader mengalihkan
ke kamera dari meta klip; `shouldRevalidate` hanya melewati perubahan query `frame`). Berkas baru:
`app/lib/label/{kotak,reducer}.ts`, `app/components/label/{EditorLabel,KanvasLabel,PanelKelas,DaftarFrameLabel, PemilihKlip,BilahLabel,useSimpanLabel}.tsx`, `app/components/penanda/GambarPenanda.tsx`. `EditorPenanda` hanya
menerima prop `onKotor` (konfirmasi pindah tab lewat `useBlocker` yang sudah ada).
- Simpan otomatis saat pindah frame, 2 detik setelah perubahan, dan Ctrl+S; antre satu per satu; 409 dicoba
ulang hingga 6 kali. Pindah frame dibatalkan bila masih ada edit yang belum tersimpan. Hapus semua kotak pada
frame berlabel meminta pilihan tandai kosong atau hapus label. Frame yang hanya ada di `berlabel/` ikut tampil.
Tombol pra-label belum ada (C4).

Perbaikan setelah review:

- Urutan tulis impor CVAT lama dibalik (label dulu); berkas JSON sementara selalu dihapus.
- Edit selama retry tidak hilang saat pindah frame; revisi reducer monoton.
- `keYolo` tidak lagi menghasilkan w/h 0 atau NaN di tepi gambar; pesan saat pindah frame ditolak.

Verifikasi (Windows):

- pytest `latih\tests` 88 lulus.
- `bun test tests` penuh 0 gagal (20 dilewati), tests/label 37 lulus, tests/latih 107 lulus.
- `tsc --noEmit` nol galat; lint bersih di berkas yang diubah (galat lama di berkas lain tidak disentuh);
`bun run build` berhasil.

Belum diuji:

- Semua interaksi kanvas di browser/ponsel (gambar, geser, ubah ukuran, zoom, pinch, Spasi+seret, pintasan).
- Redirect dan simpan ke server nyata; waktu satu simpan Python di Windows; frame dengan privasi nyata.

### Bagian C4-C5 (3 Des 2026): dikerjakan, tampilan browser belum diuji

- C4 server: `dashboard/server/latih/pralabel.ts` (baru). `POST /api/app/latih/frame/:klip/:nama/pralabel` dengan
`{conf?}` (0,05-0,9, bawaan 0,25) mengembalikan `{kotak (kelas 0-3 + skor), inferMs}`. Endpoint ini tidak menulis
label dan tidak diaudit (hanya dicatat satu baris di log).
- Detektor ONNX sendiri (singleton, dijalankan dengan conf 0,05 lalu disaring). Ditutup setelah 2 menit menganggur,
dan ditutup sendiri bila live menyala (cek tiap 5 dtk). Jalur live tidak diubah.
- Dekode JPEG lewat ffmpeg dengan batas 15 dtk.
- Galat: 409 `LIVE_AKTIF`, 409 `PRALABEL_SIBUK`, 422 `CONF_SALAH`, 503 `MODEL_TIDAK_ADA` / `FFMPEG_TIDAK_ADA`,
500 `PRALABEL_GAGAL`. Env `PRALABEL_THREAD` (bawaan 4).
- Uji nyata satu frame `asset\clip_60s.mp4`: 20 kotak, ±150 ms (satu frame, bukan ukuran mutu).
- C4 klien: `app/lib/label/{pralabel,pintasan}.ts`, `app/components/label/{PanelPralabel,usePralabel,usePintasanLabel}`.
  - Tombol Pra-label atau `P`. Usulan tampil putus-putus dengan skor. Usulan yang tumpang tindih IoU > 0,7 dengan
  kotak yang sudah ada tidak ditampilkan.
  - Enter menerima usulan yang terpilih, atau semua bila tidak ada yang terpilih. Del membuang. Esc pertama melepas
  pilihan, Esc kedua membuang semua usulan.
  - Simpan otomatis berhenti selama masih ada usulan. Pindah frame membuang usulan yang belum diputuskan. Undo tidak
  memulihkan usulan. Pintasan diabaikan saat dialog terbuka.
- C5: halaman Latih menjadi 6 langkah (Rekam, Ambil frame, Galeri, Label, Dataset + petunjuk Colab, Model placeholder).
`LabelPanel.tsx` diganti `LangkahLabel.tsx` (tombol "Buka Editor Label" per klip).
  - Galeri mendapat lencana status dan tombol "Label frame ini".
  - Petunjuk Colab hanya diambil dari `latih/PANDUAN.md` (T4 GPU, privasi, AGPL-3.0).
  - Dihapus: `GET /paket-label`, `POST /label`, serta fungsi klien dan server CVAT (dijawab 404 oleh tes). Konstanta
  audit lama dan fungsi Python CVAT tetap; fungsi Python dihapus di C6 setelah pengguna setuju.
- Review: 4 temuan sedang sudah diperbaiki (dekode tanpa batas waktu, detektor tetap hidup saat live menyala, Enter di
dialog, Esc membuang semua), ditambah temuan kecil.
- Verifikasi (Windows, 3 Des 2026):
  - `bun test tests`: 1221 lulus, 20 dilewati, 0 gagal (142 berkas).
  - pytest `latih\tests`: 88 lulus.
  - `tsc --noEmit` nol galat; lint bersih di berkas yang diubah; `bun run build` berhasil.
- Belum diuji:
  - Semua interaksi di browser dan ponsel, termasuk usulan pra-label.
  - Pra-label saat live sungguh berjalan; mutu pra-label pada frame Magelang.
  - Riwayat audit menampilkan aksi lama `latih.paket_label` dan `latih.impor_label` sebagai teks mentah.

### Uji browser C1-C5 oleh pengguna (3 Des 2026)

- Pengguna menjalankan daftar uji: halaman Latih 6 langkah; Galeri "Label frame ini"; label manual (gambar,
geser, ubah ukuran, kelas, zoom); pindah frame; tandai tanpa kendaraan; hapus semua kotak; konfirmasi
pindah tab; jumlah `labels` = `images`; pra-label (terima, buang, terima semua, undo/Esc, Enter di dialog,
ditolak saat live); tampilan ponsel.
- Hasil: "normal semua". Angka rinci (waktu pra-label, jumlah frame) tidak dilaporkan.
- Sempat muncul galat 500 sekali di `/app/penanda/<kamera>` (ERR-6XVTLI). Worker tidak bisa mereproduksinya
(dev server terpisah dan Chrome headless dengan salinan DB: 200). Dugaan: galat sesaat saat `--hot` memuat
modul yang sedang ditulis.
  - Tindakan: tes render `tests/penanda-ssr.test.ts` (4 kasus); pembacaan meta klip di loader dibungkus
  try/catch.
- Peringatan React "useEffect must not return anything besides a function" di tab Label: sumber belum
ditemukan. Empat effect berbentuk arrow ringkas dirapikan.
- Tes setelah itu: `bun test tests` 1225 lulus, 20 dilewati, 0 gagal.

### Bagian C6 (3 Des 2026): selesai

- Python: subperintah `paket-label` dan `impor-label` serta pembantunya dihapus dari `latih/alat_ui.py` (571 -&gt; 373
baris). `_periksa_baris`, `simpan-label`, dan `dataset` tetap. Tes CVAT dihapus dari `latih/tests/test_alat_ui.py`;
tes dataset kini mengisi label lewat `simpan_label`. Pemeriksaan grep: tidak ada pemanggil lain. Konstanta audit
`latih.paket_label` dan `latih.impor_label` tetap di `server/audit.ts` untuk riwayat lama.
- Dokumen:
  - `dashboard/CHANGELOG.md`: [Unreleased] Added, Removed, Fixed (3 Des).
  - `dashboard/README.md`: bagian "Alat latih".
  - `latih/PANDUAN.md`: jalur UI sebagai jalur utama; bagian D (label di UI); CVAT ditandai tidak dipakai lagi.
  Bagian B belum diubah, menunggu D.
  - `plan/2026-11-30-alat-latih-ui.md`: status selesai, langkah 7 selesai.
  - `CLAUDE.md` root diselaraskan: TraCI bisa diimpor, libsumo tidak; plan aktif terbaru; CVAT tidak dipakai lagi.
  Cadangan: `CLAUDE.md.bak-2026-12-03`.
  - `dashboard/CLAUDE.md` tidak perlu diubah.
- PM dashboard (`.env.pm`): task 30 (C) ditutup 100%; deskripsi task 26 diperbarui; task 31 (H) menjadi berikutnya.
Cadangan: `_eksperimen/pm-cadangan-sebelum-update-2026-12-03*.json`.
- Verifikasi:
  - pytest `latih\tests`: 56 lulus.
  - `bun test tests/latih`: 123 lulus, 0 gagal.
  - Tes dashboard penuh terakhir: 1225 lulus (dijalankan sebelum penghapusan Python). Server tidak memanggil
  subperintah yang dihapus.
- Belum diuji: dataset.zip sampai latih di Colab.

### Bagian H (3 Des 2026): dikerjakan, tampilan browser belum diuji

- Berkas utama: `server/model/*`, `server/api/latih.ts` (`/model*`), `server/deteksi/{tugas-berat,putar-ulang,pengelola}.ts`,
`app/components/latih/{LangkahModel,UnggahModel,BandingModel,ProgresTugasModel}.tsx`, `.env.example`.
`tools/kesetaraan-3e.ts` memakai fungsi putar ulang bersama (diuji byte-identik dengan versi lama).
- Keputusan:
  - Unggah ONNX saja (maks 120 MB, Content-Length wajib). `-nms.onnx` = kepala mentah `[1, 4+nc, N]`, NMS di dashboard;
  ekspor e2e `[1,300,6]` ditolak.
  - Validasi sebagai tugas latar: nc 4/7 dengan metadata `names` (80 hanya bila `MODEL_IZINKAN_COCO=1`), imgsz
  kelipatan 32, satu infer uji di subproses (batas 120 dtk).
  - Simpan berversi di `storage/model/versi/<id>/` (`LATIH_MODEL_DIR`), maks 10 versi, sha sama ditolak, versi semu
  `bawaan`. Model aktif di `aktif.json`; `DETEKSI_MODEL` mengunci.
  - Pakai/kembalikan model: bila live berjalan, konfirmasi lalu live dimulai ulang otomatis (penonton tetap
  tersambung); 409 `LATAR_BERJALAN` selagi latar dibuat dari live; satu pergantian sekaligus. Satu sesi live = satu
  model (dibaca sekali saat sesi mulai, tercatat di audit). Pra-label mengikuti model aktif (7 kelas bila 7 kelas).
  - Banding: tugas latar pada klip uji atau klip rekaman, frame didekode sekali, dua model berurutan, stride tetap
  ±10 fps (live ±5 fps); keluaran: deteksi/track unik per kelas, masuk/keluar per menit, rata antrean, infer
  median/p95. Angka pembanding, bukan akurasi.
  - Gerbang tugas berat: banding/validasi, live, pra-label, tugas latih saling menolak (live baru `SERVER_SIBUK`);
  klip yang dibanding dikunci (`KLIP_DIPAKAI`), klip yang masih direkam ditolak.
  - Batas body 130 MB (prod dan dev bridge); sisa `.sementara/` dibersihkan saat server mulai; audit `latih.model_*`.
- Review: 3 temuan sedang (gerbang setelah await, aktifkan bersamaan, balapan mulai ulang + latar) dan temuan kecil
(jalur di pesan ORT, unggah ke memori, sisa berkas, klip direkam, model dibaca berkali-kali) sudah diperbaiki.
- Verifikasi: `bun test tests` 1276 lulus, 20 dilewati, 0 gagal; tsc 0 galat. Uji nyata (model COCO 576x960 vs bawaan
448x960, hanya bukti alur, bukan mutu): validasi ±1 dtk (infer uji 313 ms); banding klip-uji 600 frame 201 dtk;
infer median 151 vs 123 ms; track unik motor 128 vs 124, mobil 88 vs 84.
- Dokumen: `dashboard/CHANGELOG.md`, `dashboard/README.md` (Alat latih), `latih/PANDUAN.md` (langkah 6).
- Belum diuji: browser/ponsel; mulai ulang live sungguhan lewat WebSocket; unggah ±120 MB lewat HTTP; model hasil latih
asli 4/7 kelas; banding pada klip rekaman; batal banding sungguhan.

### Bagian E langkah 1: alat ukur masuk-sisi (4 Des 2026): selesai, menunggu GT pengguna

Berkas:

- `dashboard/tools/ukur-masuk-sisi.ts` (CLI).
- `dashboard/tools/ukur-masuk-sisi-logika.ts`: parser GT dengan atau tanpa kolom `masuk_sisi`, ringkasan per
menit per jenis, dan pembanding.
- `dashboard/tests/tools/ukur-masuk-sisi.test.ts`: 10 tes.
- `dashboard/server/lalin/antrean-io.ts`: hanya menambah pencatat `catat` (bawaan null, tidak aktif di live).
Tes membuktikan hasil identik.
- Hasil di `dashboard/tools/hasil/masuk-sisi/` (JSON, `-menit.csv`, `-kejadian.csv`).

Cara pakai:

```
bun run --cwd "C:\Users\Muhamad Sayid\Documents\TraficLight\dashboard" tools/ukur-masuk-sisi.ts --klip <klip> --kamera <id> --gt <ground_truth.csv>
```

Opsi: `--penanda`, `--config-asset`, `--garis-masuk-sintetis`, `--model`, `--stride`, `--nama`.

Metode: deteksi dijalankan sekali, lalu mesin dihitung dua kali: `sisi-nyala` (ANTREAN_MASUK_SISI=1) dan
`sisi-mati`. `masuk_sisi` pada GT dibandingkan dengan sisi ditambah masuk tepi dashboard (kolom `via`
memisahkan keduanya).

Hasil uji `asset\clip_60s.mp4` (600 frame, stride 3, yolo26s 448x960, penanda `asset/config.json` + garis masuk
sintetis, ±90 dtk). Angka pembanding, **bukan akurasi**:


| Mode       | Masuk garis | Sisi | Tepi | Keluar | Antre akhir |
| ---------- | ----------- | ---- | ---- | ------ | ----------- |
| sisi-nyala | 1           | 3    | 6    | 4      | 11          |
| sisi-mati  | 3           | 0    | 6    | 4      | 10          |


Temuan untuk dicek: track 63 keluar pada 11,8 dtk lalu masuk lewat sisi pada 53,1 dtk. Kemungkinan ID dipakai
ulang sehingga aturan (f) menghitung ganda. Aturan (f) hanya membatasi satu kali per track, sebelum keluar.

Keterbatasan:

- Stride tetap ±10 fps, sedangkan live ±5 fps.
- Penanda klip-uji v1 di DB tidak punya garis masuk.
- Belum diuji dengan GT nyata dan belum diuji pada klip lebih dari 1 menit.

Verifikasi: `bun test tests` 1286 lulus, 20 dilewati, 0 gagal; `tsc` 0 galat.

Status: langkah 1 selesai. Menunggu GT dari pengguna (langkah 2) sebelum langkah 3 dan keputusan langkah 4.

### Bagian E langkah 2-3 (14 Des 2026): GT nyata, hasil ukur, keputusan

Data: klip `magelang_20261204-1505` (120 dtk, 25 fps, kamera `magelang-atcs-cctv-simpang-cacaban-timur`, penanda v4 dari DB).
Angka pembanding untuk SATU klip 120 dtk, **bukan akurasi umum**.

GT (`latih/gt/magelang_20261204-1505/`, folder diabaikan git):

- Sesi sah: `s20261207-064111-cda6` (revisi 48, `selesai: true`, `awalZona` motor 7 + mobil 1, 72 kejadian, 2 sampel
antre otomatis). Sesi `s20261204-083044-76a7` (revisi 2, belum selesai, 2 kejadian masuk, tanpa sampel/awalZona) adalah
percobaan awal: **diabaikan**.
- Kejadian sesi sah: masuk motor 28, mobil 7, truk 2 (= 37); masuk_sisi motor 1 (t 65,8 dtk); keluar motor 29, mobil 3,
truk 2 (= 34).
- CSV dibuat lewat `gtKeCsv` + `validasiLog` (modul server yang sama dengan endpoint CSV) ke
`latih/gt/magelang_20261204-1505/ground_truth.csv`.

Perintah (Bun Windows): `bun run --cwd "<jalur>\dashboard" tools/ukur-masuk-sisi.ts --klip ..\latih\rekaman\magelang_20261204-1505.mp4 --kamera magelang-atcs-cctv-simpang-cacaban-timur --gt ..\latih\gt\magelang_20261204-1505\ground_truth.csv`.
Model bawaan `yolo26s-448x960-nms.onnx`, 1000 frame, stride 3 (8,3 fps, bukan live), 126 dtk. Hasil di
`dashboard/tools/hasil/masuk-sisi/magelang_20261204-1505-2026-12-14T02-10-25*`.

Total klip (GT vs dashboard):

| Ukuran                  | GT  | sisi-nyala | sisi-mati | selisih nyala (rel) | selisih mati (rel) |
| ----------------------- | --- | ---------- | --------- | ------------------- | ------------------ |
| masuk garis             | 37  | 12         | 12        | -25 (-68%)          | -25 (-68%)         |
| masuk sisi              | 1   | 3          | 0         | +2                  | -1                 |
| masuk tepi (dashboard)  | -   | 18         | 18        | -                   | -                  |
| masuk total             | 38  | 33         | 30        | -5 (-13%)           | -8 (-21%)          |
| keluar                  | 34  | 34         | 34        | 0                   | 0                  |
| antre detik 30 (jumlah) | 10  | 12         | 10        | +2                  | 0                  |

Per menit (semua jenis; masuk total = garis + sisi + tepi dashboard, GT = masuk + masuk_sisi):

| Menit | masuk GT / nyala / mati | keluar GT / dash | antre GT / nyala / mati |
| ----- | ----------------------- | ---------------- | ----------------------- |
| 0     | 17 / 12 / 12            | 20 / 21          | 3 / 5 / 5               |
| 1     | 21 / 21 / 18            | 14 / 13          | 7 / 7 / 5               |

Per jenis (total klip, masuk total nyala): motor GT 29 vs 25, mobil 7 vs 8, truk 2 vs 0. Keluar: motor 29 vs 27
(menit 0: 17 vs 16; menit 1: 12 vs 11), mobil 3 vs 5, truk 2 vs 2 (satu mobil dibaca truk, track 34/35 pada 28 dtk).

Pencocokan kejadian (rakus, toleransi 3 dtk, indikatif; klik manual punya jeda):

- Masuk: 33 kejadian dashboard, 29 cocok dengan GT (tepi 18/18, garis 10/12, sisi 1/3). 9 kejadian GT tidak
tertangkap (8 motor, 1 mobil), tanpa kejadian dashboard yang tak punya pasangan GT kecuali 4 (2 garis, 2 sisi).
- Keluar: 34 vs 34 sama jumlah, tetapi hanya 19 cocok pada ±3 dtk (motor rapat di dtk 0-10 dan 68-82: urutan
kejadian bertukar). Jumlah baik, pencocokan per kejadian tidak bermakna di bagian rapat.
- Kolom `via`: "tepi" (18) adalah masuk ke zona tanpa melewati garis hijau tercatat. Hampir semuanya cocok dengan masuk yang oleh
manusia dihitung di garis hijau (GT hanya 1 `masuk_sisi`). Jadi pembagian garis/tepi dashboard tidak sebanding
dengan `masuk` vs `masuk_sisi` manual; yang bermakna adalah totalnya.
- `masuk_sisi` manual (65,8 dtk, motor) tidak tertangkap aturan (f) pada ±3 dtk; tiga kejadian sisi dashboard pada
68,4, 72,5, 112,9 dtk (track 51, 54, 93): satu cocok dengan masuk GT di dekatnya, dua tanpa pasangan. Jadi (f)
menangkap 0 dari 1 kejadian sisi nyata dan menambah paling banyak 2 kelebihan; sumbangan netto +3 pada total
(33 vs 30).

Dugaan hitung ganda track 63 (ID dipakai ulang): **tidak terjadi** di klip ini. Tidak ada track dengan dua kejadian
masuk pada kedua varian (track 63: masuk garis 78,2 dtk, keluar 80,2 dtk, satu kali). Dugaan itu dari klip lain
(`clip_60s`) tetap belum terbukti dan belum dibantah.

**Keputusan menurut kriteria langkah 4:** `masuk_sisi` manual hanya 1 dari 38 masuk (2,6%), bukan "jauh lebih besar"
daripada yang tertangkap (f) (3 kejadian, 1 benar-ish). Aturan (f) tidak menimbulkan hitung ganda track di klip ini;
ia menaikkan total masuk dari 30 ke 33 (GT 38) dan antre menit 1 dari 5 ke 7 (GT 7), tetapi menit 0 sama-sama 5 vs 3.
Kekurangan terbesar masuk adalah kendaraan (motor, truk) yang tidak terdeteksi, bukan jalur masuk lewat sisi, dan
garis masuk kedua tidak akan menolongnya. **Rekomendasi: E selesai tanpa perubahan kode**; pertahankan aturan (f)
(`ANTREAN_MASUK_SISI=1`). Garis masuk kedua (pilihan a) tidak dibenarkan oleh data satu klip ini; tinjau ulang bila
klip lain (jam ramai, kaki lain) menunjukkan `masuk_sisi` manual besar.

Batasan: satu klip, 120 dtk (hanya 2 menit; satu menit antre sampel), stride ±8,3 fps bukan live ±5 fps, antre GT
turunan dari awalZona + kejadian (rawan drift), GT satu pencatat tanpa hitung ulang, `masuk_sisi` GT hanya 1
kejadian sehingga rasio bermakna kecil. Tidak ada kode produksi diubah; tidak menjalankan banding tugas latar
(`server/hitung/banding*`), karena alat ini sudah memakai jalur yang sama (`ukur-klip`).

### Bagian G (4 Des 2026): dikerjakan, tampilan browser belum diuji

Python:

- `sumo/simulasi_ui.py`: subperintah `periksa`, `rencana`, `jalankan`. Keluaran JSONL (progres per run), opsi `--kerja`.
Galat `LEWAT_JENUH` membawa nilai y per kaki.
- `sumo/pembungkus.py`: tambahan opsional `kemajuan` dan `catat_berhenti`. Tanpa keduanya keluaran sama;
`jalankan_eksperimen.py` tidak diubah.
- Arus 0 per kaki boleh (simpang T) asal total > 0. Batasan: kaki berarus 0 tetap mendapat hijau minimum 10 dtk per
siklus.

Server:

- `dashboard/server/simulasi/*` dan `dashboard/server/api/simulasi.ts` (`/api/app/simulasi`: status, skenario, rencana,
jalankan, tugas, batal, hasil). Khusus super-admin; ikut gerbang tugas berat (jenis `simulasi`).
- Penyimpanan `storage/simulasi` (maks 50 skenario, 100 hasil).
- Batal atau lewat batas waktu memakai `taskkill /T /F` plus sapu `sumo.exe` yatim berdasarkan id hasil (ada balapan:
Python sempat memulai `sumo.exe` baru saat dibunuh). Folder kerja dihapus. Hasil berstatus "berjalan" yang yatim
menjadi gagal `SERVER_BERHENTI` saat server mulai.
- Audit `simulasi.*`; env `SIMULASI_DIR` dan `SIMULASI_SUMO_HOME`.

Klien:

- `/app/simulasi` (menu Simulasi, super-admin): status SUMO; formulir 4 kaki (arus per jenis, belok %, sumber
manual/hipotesis, tombol komposisi bawaan); pratinjau Webster (Y, siklus, hijau per kaki, kaki jenuh ditunjuk); pilihan
algoritma, seed, dan durasi dengan perkiraan kasar 10-90 dtk per run (30 menit); progres dan batal; tabel hasil (kartu di
ponsel); riwayat. Ada peringatan bahwa hasil simulasi bukan kinerja nyata.

Review: 6 temuan sedang (hijau tampil "-", nomor run, perkiraan durasi, pesan galat, polling macet setelah restart, kaki
jenuh tak terlihat) dan temuan kecil sudah diperbaiki. Uji nyata sempat 3 gagal dan 1 `sumo.exe` yatim karena balapan
`taskkill`; diperbaiki (sapu yatim, tunggu pipa maks 3 dtk).

Uji nyata (4 Des 2026): `waktu_tetap` vs `max_pressure`, 1 seed, ukur 600 dtk (arus contoh per kaki: motor 700, mobil 120,
bus 6, truk 12). Y total 0,64, siklus 100 dtk. Tundaan rata-rata kaki U 58,6 vs 46,6 dtk; antrean terpanjang 63,7 vs
50,7 m. Teleport 0, kekekalan 0, tabrakan 1 di `waktu_tetap` (perlu dicek di riset SUMO). Satu run ukur 30 menit lewat
API ±10 dtk. Ini angka simulasi dengan arus contoh, bukan kinerja nyata.

Verifikasi orkestrator: `bun test tests` penuh 1339 lulus, 23 dilewati, 0 gagal; uji nyata API (`SIMULASI_NYATA=1`) 3/3
lulus dan 0 `sumo.exe` tersisa; `tsc` 0 galat; pytest `sumo\tests` 252 lulus.

Belum diuji: tampilan browser/ponsel; 4 algoritma x banyak seed lewat UI; batas waktu bawaan 300 dtk per run; jalur
sapu yatim saat balapan benar-benar terjadi.

Tambahan 7 Des 2026: diagram ringkas (kartu banding, diagram simpang dengan pemutar fase, grafik antrean) dikerjakan dan diuji
nyata lewat API (4 algoritma x 1 seed memuat `deret`); tampilan browser belum diuji dan 2 tes kontrak mobile gagal. Rincian di
`plan/2026-12-07-diagram-ringkas-simulasi.md`.
