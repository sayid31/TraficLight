# Alat latih di UI dashboard (rekam klip, ambil frame, dataset)

Status: selesai (langkah 1-7 selesai; uji end-to-end lewat UI oleh pengguna 3 Des 2026: rekam, frame, galeri, label,
pra-label "normal semua"; dataset sampai Colab belum diuji sampai akhir)
Tanggal plan: 2026-11-30
Terakhir diperbarui: 2026-12-03

Catatan 3 Des 2026: jembatan CVAT (Tahap 1: paket-label, impor-label, endpoint `GET /paket-label` dan `POST /label`,
bagian Label di UI) **digantikan label di UI** (tab "Label frame" di editor penanda; lihat plan
`2026-12-01-frame-ui-hitung-manual-simulasi.md` bagian C). Ekspor/impor CVAT dihapus dari UI, server, dan subperintah
Python. Bagian di bawah yang menyebut CVAT adalah catatan sejarah dan tidak berlaku lagi. Tahap 2 (pra-label) dikerjakan
di plan itu dengan detektor ONNX; Tahap 3 (model) menjadi bagian H plan itu dan belum dikerjakan.

## Tujuan

Memindahkan alur manual `latih/PANDUAN.md` (bagian A, C, E) ke dashboard agar pengguna tidak perlu terminal.
Tahap 1 (detail di plan ini): super-admin bisa merekam klip CCTV, melihat daftar klip, mengambil frame, menghapus
klip, menyiapkan paket untuk CVAT, mengunggah hasil label, dan membuat `dataset.zip` siap Colab. Tahap 2 dan 3 hanya
garis besar. Melatih tetap di Colab (komputer ini hanya CPU).

## Keputusan hasil diskusi (pengguna, 30 Nov 2026)

- Alat dipindah ke UI secara bertahap. Hanya super-admin.
- Boleh menyimpan klip CCTV SEMENTARA (perluasan izin, lihat bagian berikut). Syarat stream pemda belum dicek (risiko).
- Kelas (urutan = id, tetap): motor 0, mobil 1, bus 2, truk 3, sepeda 4, becak 5, bentor 6. Pikap = mobil.
- Alat label pilihan: CVAT lokal (Tahap 2). Di Tahap 1, jembatannya: unduh paket frame, label di CVAT, unggah label.
- Ditolak: melatih di server (CPU, bisa berhari-hari); merekam dengan menumpang sesi live (sesi live hanya memberi
frame terdekode yang jarang, ±1 fps, bukan video penuh untuk hitungan manual).

## Perubahan "Batas izin CCTV" (eksplisit)

Berlaku menggantikan baris "Tanpa video atau segmen ke disk" untuk fitur ini saja. Aturan lain tetap.

- **Yang kini boleh disimpan:** klip video CCTV pendek (60-600 dtk) dan frame JPG hasil ekstraksi, khusus untuk
melatih/menguji model. Area privasi (`storage/privasi-cctv.json`) sudah ditutup hitam SAAT merekam, jadi tidak
pernah ada video tanpa penyamaran di disk. Sesi live, snapshot, dan deteksi tetap tanpa video ke disk.
- **Di mana:** `LATIH_DIR` (bawaan `<repo>/latih`, sama dengan PANDUAN): `rekaman/`, `frame/`, `berlabel/magelang/`,
`dataset/`, `dataset.zip`. Tidak di `dashboard/storage` (di sana ada DB dan berkas yang bisa ikut dicadangkan atau
dideploy). Server menulis `latih/.gitignore` (`*`). Tidak pernah dilayani statis.
- **Retensi:** klip latih dihapus otomatis setelah ambil frame sukses (bawaan nyala). Klip tanpa frame dihapus setelah
48 jam. Klip hitungan manual (GT) disimpan sampai 14 hari. Kuota total `rekaman/` 3 GB; bila penuh, rekam baru
ditolak (507). Frame dan dataset tidak dihapus otomatis (hapus manual dari UI; lihat Pertanyaan 3). Pembersih berjalan
saat server mulai dan tiap jam. Semua angka bisa diatur lewat env `LATIH_*`.
- **Siapa:** hanya super-admin (UI dan API 403 untuk peran lain). Setiap aksi tercatat di audit.
- **URL:** tetap tidak boleh sampai ke browser, log, galat, nama berkas, atau metadata MP4.
- Dicatat juga di `CLAUDE.md` root, `dashboard/CLAUDE.md` (Aturan CCTV), dan plan dashboard tahap lanjut.

## Desain

1. **Kunci satu-kamera.** `server/deteksi/kunci-kamera.ts` kini hanya menyimpan satu string. Diubah agar mencatat
 siapa saja pemegang kunci: `ambilKunci(kameraId, pemilik): boolean` (berhasil bila kosong atau semua pemegang
 memakai kamera yang sama), `lepasKunci(pemilik)`, `kameraLiveAktif()` tetap ada (kamera milik pemegang mana pun).
 Fungsi lama `setKameraLiveAktif` dipertahankan sebagai pembungkus untuk pemilik `live`, supaya pengelola dan
 `latar-bawaan.ts` tidak berubah perilaku. Selama merekam, live/latar/snapshot kamera LAIN ditolak 409. Rekam saat
 live kamera YANG SAMA berjalan: bawaan boleh (sambungan kedua ke CCTV yang sama; Pertanyaan 1). Snapshot tetap
 ditolak selama kunci dipegang siapa pun. Risiko utama: sesi live berakhir lalu melepas kunci milik rekaman. Ini
 dicegah oleh pencatatan per pemilik dan diuji.
2. **Proses rekam** (`server/latih/rekam.ts`). Satu tugas berjalan sekaligus untuk seluruh server (rekam, frame, atau
 dataset; singleton disimpan di `globalThis`). Argumen ffmpeg dibuat oleh fungsi murni yang bisa diuji:
 `-hide_banner -nostats -loglevel error -rw_timeout 15000000 -i <url> -t <durasi> -an -map_metadata -1`.
 Tanpa area privasi: `-c copy`. Dengan area privasi: `drawbox` + `libx264 -preset veryfast -crf 20` (sumber
 640x360, beban CPU kecil). Keluaran ditulis dulu sebagai MPEG-TS `rekaman/.sementara/<nama>.ts` (tetap bisa
 dibaca bila ffmpeg terputus atau dibatalkan). Setelah itu: remux lokal ke `.mp4` (`-c copy -movflags +faststart`),
 cek `ffprobe` (durasi ≥ 50% dari yang diminta), lalu rename atomik ke `rekaman/<nama>.mp4` + `<nama>.json` (berisi
 kameraId, mulai, durasi, ukuran, privasi, gt, status; tanpa URL). Batas waktu proses = durasi + 30 dtk, lalu kill.
 Batal = `q` ke stdin, lalu kill. Teks stderr hanya masuk lewat `pesanGalatAman`/`samarkan`. Ke browser hanya kode
 generik (`REKAM_GAGAL`, `KAMERA_SIBUK`, `KUOTA_PENUH`).
3. **Penamaan.** `<lokasi>_YYYYMMDD-HHMM` (WIB, `Asia/Jakarta`, jam awal), `<lokasi>` = slug lokasi kamera dari
 `server/cctv/daftar.ts` (Magelang = `magelang`). Bila nama sudah dipakai, ditambah akhiran `-2`, `-3`. Ini tetap
 cocok dengan `RE_GRUP` dan `RE_KLIP` di `siapkan_dataset.py`. Frame diberi nama `<klip>_f%06d.jpg`.
4. **Ambil frame** (`server/latih/frame.ts`). ffmpeg membaca berkas lokal (tanpa URL):
 `fps=1/<interval>` (bawaan 2,5 dtk, rentang 0,5-30) + opsional `mpdecimate=hi=64*12:lo=64*5:frac=0.33` (sama dengan
 PANDUAN), `-fps_mode vfr -q:v 2`, batas 400 frame per klip. Area privasi sudah tertutup di klip. Setelah sukses dan
 bila klip bukan GT: klip dihapus otomatis. Klip GT ditolak untuk ambil frame (422) kecuali dipaksa (Pertanyaan 4).
5. **Python untuk zip/label/dataset** (`latih/alat_ui.py`, dipanggil server lewat `LATIH_PYTHON`, bawaan
 `<repo>/.venv/Scripts/python.exe`; keluaran JSON satu baris ke stdout). Subperintah:
   - `paket-label`: zip frame + `obj.names`/`obj.data` (7 kelas), siap impor ke CVAT.
   - `impor-label`: menerima zip YOLO 1.1 dari CVAT (berisi label saja, tanpa gambar). Diperiksa: tanpa path traversal,
   hanya `.txt`, maks 50 MB / 20.000 berkas, nama cocok dengan frame yang ada, id kelas 0-6, `obj.names` persis 7
   kelas berurutan. Hasilnya disalin bersama gambar ke `berlabel/magelang/{images,labels}`.
   - `dataset`: memanggil `siapkan()` dari `siapkan_dataset.py` (satu sumber aturan pembagian, sudah lulus tes), lalu
   membuat zip (`zipfile`) secara atomik ke `dataset.zip`, berisi `data.yaml`, `ATRIBUSI.txt`, `ringkasan.json`.
    Alasan memilih Python: aturan pembagian split dan tesnya sudah ada; Bun tidak punya penulis/pembaca zip bawaan.
6. **Pembagian split di UI.** Server membaca grup (`YYYYMMDD-HH`) dari nama frame berlabel. Tiap grup diberi peran
 latih/val/test/tidak dipakai (bawaan dari usulan PANDUAN butir 7, atau otomatis berdasarkan seed). Klip bertanda
 GT selalu masuk `--klip-gt`. Validasi: grup yang berisi klip GT tidak boleh latih/val (422). Minimal 1 grup val dan
 1 grup test yang berbeda. Indonesia Vehicle v1: folder dari env `LATIH_INDONESIA` (dipisah `;`), hanya untuk
 train, `--maks-rasio` bawaan 0,3. Pembagian dicatat di `ringkasan.json` dan audit (tidak diubah setelah melihat skor).
7. **Audit** (`AUDIT_ACTIONS`): `latih.rekam`, `latih.rekam_batal`, `latih.frame`, `latih.hapus_klip`,
 `latih.hapus_otomatis` (pelaku sistem), `latih.hapus_frame`, `latih.paket_label`, `latih.impor_label`,
 `latih.dataset`, `latih.unduh_dataset`. Detail yang dicatat: kameraId, nama klip, angka. Tanpa URL.

## Endpoint (prefix `/api/app/latih`, semua super-admin, 403 untuk peran lain)

- `GET /klip` (daftar + status kuota), `POST /rekam` `{kameraId, durasiDetik, hitunganManual}`,
`GET /tugas` (progres untuk polling), `POST /tugas/batal`, `POST /klip/:nama/frame` `{intervalDetik, buangMirip}`,
`DELETE /klip/:nama`, `GET /frame` (jumlah per klip/grup, tanpa gambar), `DELETE /frame/:klip`,
`GET /paket-label` (unduh zip), `POST /label` (unggah zip), `GET /grup`, `POST /dataset`
`{peranGrup, maksRasio, pakaiIndonesia}`, `GET /dataset` (angka ringkasan), `GET /dataset/unduh` (stream berkas).
- `:nama` divalidasi dengan regex nama klip (tanpa `/`, `..`). Bentuk galat seragam `{error, code}`.

## UI (`/app/latih`, `app/routes/app/latih.tsx`, menu hanya untuk super-admin)

Accordion dengan 4 bagian, ramah ponsel (card list di bawah `sm`, tabel dengan `overflowX` di atasnya):

1. Rekam klip: pilih kamera, durasi (`SegmentedControl` 1/2/3/5 menit), centang "Untuk hitungan manual", tombol
 "Rekam Klip" (dengan konfirmasi berisi perkiraan ukuran), progres + tombol "Batalkan".
2. Daftar klip: nama, waktu, durasi, ukuran, label GT, sisa umur; aksi "Ambil Frame" (modal: interval, sakelar buang
 frame mirip) dan "Hapus Klip" (konfirmasi). Sisa kuota disk ditampilkan. Ada empty state.
3. Label: "Unduh Paket untuk CVAT", "Unggah Hasil Label" (`FileInput` zip), jumlah frame berlabel/belum.
4. Dataset: tabel grup dengan `Select` peran, maks-rasio, tombol "Buat Dataset", angka ringkasan (gambar, kotak per
 kelas per split, peringatan bila kelas < 50 contoh di test), "Unduh dataset.zip".
Teks kecil: "Syarat pemakaian stream pemda belum dicek". Semua tombol punya `loading`, notifikasi sukses/gagal.

## Langkah implementasi (berhenti di tiap titik)

1. [selesai] Plan ini + jawaban Pertanyaan 1-6. **Titik berhenti.**
2. [selesai 2026-12-01] Kunci multi-pemilik + tes (live, latar, dan snapshot tetap lulus).
3. [selesai 2026-12-01, menunggu uji nyata pengguna] `server/latih/` (nama, jalur, argumen ffmpeg, rekam, retensi/kuota, pembersih) + endpoint rekam/klip/tugas/hapus
   - audit + tes sintetis. **Titik berhenti: pengguna menguji rekam nyata 1 menit** (hanya angka/status).
4. [selesai 2026-12-01] Ambil frame + `GET /frame` + hapus otomatis + tes.
5. [selesai 2026-12-01] `latih/alat_ui.py` + pytest `latih/tests`; endpoint paket-label/label/grup/dataset/unduh.
6. [selesai 2026-12-01: bagian 1-4 + tombol Ambil Frame] Halaman UI + NAV + tes rute (guard super-admin).
7. [selesai 3 Des 2026] Dokumen: `PANDUAN.md` (jalur UI di samping jalur manual), `CLAUDE.md` root dan dashboard,
 `.env.example`, README, CHANGELOG. Dokumen diperbarui di C6 plan `2026-12-01-frame-ui-hitung-manual-simulasi.md`
 (`dashboard/README.md`, `dashboard/CHANGELOG.md`, `latih/PANDUAN.md`). Uji end-to-end oleh pengguna: lihat Status
 di atas. Tidak diubah di C6: `CLAUDE.md` root dan dashboard (bukan wewenang worker dokumen ini; belum dicek apakah
 sudah memuat alat latih).

## File yang terdampak

- `dashboard/server/deteksi/kunci-kamera.ts`, `server/cctv/layanan.ts`, `server/cctv/latar-bawaan.ts`,
`server/deteksi/pengelola.ts` (pemakai kunci).
- Baru: `dashboard/server/latih/{nama,jalur,rekam,frame,retensi,python,layanan}.ts`, `server/api/latih.ts`
(didaftarkan di `server/api/app.ts`), `server/audit.ts` (aksi baru).
- Baru: `dashboard/app/routes/app/latih.tsx`, `app/components/latih/*`, `app/routes.ts`, NAV di `routes/app/layout.tsx`.
- Baru: `latih/alat_ui.py`, `latih/tests/test_alat_ui.py`; `latih/PANDUAN.md` (bagian UI).
- `dashboard/.env.example` (`LATIH_DIR`, `LATIH_PYTHON`, `LATIH_INDONESIA`, `LATIH_KUOTA_MB`, `LATIH_UMUR_JAM`,
`LATIH_UMUR_GT_HARI`, `LATIH_HAPUS_SETELAH_FRAME`), `CLAUDE.md` root, `dashboard/CLAUDE.md`,
`plan/2026-11-25-dashboard-tahap-lanjut.md` (rujukan ke batas izin baru), `dashboard/CHANGELOG.md`.

## Cara verifikasi

- Tes dashboard: `bun test --cwd "C:\Users\Muhamad Sayid\Documents\TraficLight\dashboard" tests`, tsc lokal, lint.
Tes baru (tanpa CCTV): argumen ffmpeg (privasi menghasilkan drawbox, `-map_metadata -1`); rekam dari sumber yang
disuntik = `asset/clip_60s.mp4`, dengan jalurnya diperlakukan sebagai "rahasia" lalu diperiksa tidak muncul di
status, galat, log, isi `.json`, maupun byte MP4; kunci (409 untuk kamera lain, live yang selesai tidak melepas
kunci rekaman); nama + akhiran tabrakan; retensi/kuota dengan jam palsu; hapus otomatis setelah frame; validasi
`:nama` (traversal); 403 untuk admin/user; audit tercatat.
- Pytest: `.\.venv\Scripts\python.exe -m pytest latih\tests -q` (zip traversal ditolak, kelas salah ditolak, grup GT
di latih ditolak, isi zip lengkap).
- Uji nyata oleh pengguna: rekam 1 menit kamera Magelang, ambil frame, cek angka (jumlah frame, ukuran). Frame tidak
dibuka di percakapan. URL tidak tercetak. Lalu paket CVAT, label 10 frame, buat dataset, buka di Colab sel cek dataset.

## Risiko dan batasan

- Syarat stream pemda belum dicek. Menyimpan klip bisa melanggar syarat itu; pengguna yang menanggung keputusan ini.
- Sambungan kedua ke CCTV (rekam bersamaan dengan live kamera yang sama) bisa ditolak atau dibatasi oleh server pemda.
- Kunci multi-pemilik menyentuh jalur live yang sudah stabil; regresi bisa memblokir live (dimitigasi dengan tes).
- Encode ulang untuk penyamaran memakai CPU selama rekam dan bisa menurunkan FPS deteksi live (cek di uji nyata).
- Ketergantungan pada Python `.venv` (PyYAML). Bila tidak ada, fitur dataset dimatikan dengan pesan jelas.
- Frame dan dataset bisa memuat wajah/plat di luar area privasi; zip dikirim ke Drive/Colab (keputusan pengguna).
- Jam server harus benar (WIB) karena grup split diambil dari nama klip.
- Lisensi: model turunan AGPL-3.0; Indonesia Vehicle v1 CC BY 4.0 (atribusi ikut di dalam zip).

## Tahap 2 (garis besar): label

- Pra-label: dashboard menjalankan detektor ONNX sekarang pada frame (COCO dipetakan ke motor/mobil/bus/truk lewat
`pemetaan_coco`), hasil `.txt` YOLO ikut di paket CVAT sebagai anotasi awal.
- CVAT lokal (pilihan pengguna) butuh Docker Desktop + WSL2 (RAM ±4 GB+, belum dicek di komputer ini). Integrasi lewat
REST API CVAT: buat task dari frame, unggah pra-label, tarik ekspor YOLO 1.1. Alternatif: alat kotak sederhana di UI
(react-konva sudah ada), lebih lambat dikerjakan dan kurang fitur. Butuh plan sendiri.

## Tahap 3 (garis besar): model

- Unggah ONNX, atau `best.pt` yang diekspor lewat `tools/python/ekspor_onnx.py --kepala nms`. Diperiksa bentuk
keluarannya `[1, 4+7, N]` dan ukuran masukannya.
- Pemetaan 7 kelas ke kategori dashboard (`kelas-model.ts`), uji di frame test (mAP lewat Python `val`, plus hitungan
vs `ground_truth.csv`), lalu pilih model aktif (setelan + restart sesi; berkas lama tidak ditimpa). Butuh plan sendiri.

## Perkiraan kasar

Tahap 1: 4-6 hari kerja worker (kunci 0,5; rekam + retensi 1,5; frame 0,5; Python + API 1; UI 1-1,5; dokumen + uji 0,5).

## Pertanyaan untuk pengguna (usulan bawaan dalam kurung)

1. Boleh merekam saat live kamera yang sama sedang ditonton (sambungan kedua ke CCTV)? (Boleh; live kamera lain ditolak.)  
 Jawaban: boleh. Tercatat; ambilKunci mengizinkan rekam saat live kamera yang sama.
2. Lokasi simpan: `<repo>/latih` (usul) atau `dashboard/storage/latih`? Jawaban: latih (`<repo>/latih`, `LATIH_DIR` bawaan). Tercatat.
3. Retensi: klip latih dihapus setelah frame diambil, klip tanpa frame 48 jam, klip GT 14 hari, kuota 3 GB; frame  
 dan dataset dihapus manual. Perlu batas umur untuk frame juga? (Tidak, kecuali syarat pemda mewajibkan.) Jawaban awal: belum paham, dijelaskan lagi. Jawaban akhir (1 Des 2026): **tidak** perlu batas umur untuk frame; retensi klip tetap usulan bawaan (hapus setelah frame, tanpa frame 48 jam, GT 14 hari, kuota 3 GB), bisa diatur lewat env `LATIH_*`.
4. Klip GT boleh juga diambil frame-nya untuk grup test? (Tidak sebagai bawaan; boleh dipaksa dengan konfirmasi.)  
 Jawaban awal: belum paham, dijelaskan lagi. Jawaban akhir (1 Des 2026): ikut usulan (klip GT ditolak untuk ambil frame, 422; boleh dipaksa dengan konfirmasi). Dikerjakan di langkah 4.
5. Perlu tombol unduh klip lewat browser untuk hitungan manual di ponsel? (Tidak; putar dari `latih/rekaman` di PC.)  
 Jawaban awal: minta penjelasan. Jawaban akhir (1 Des 2026): tidak perlu (tanpa tombol unduh klip lewat browser).
6. Kamera lain di lokasi yang sama perlu id kamera di nama klip? (Tidak sekarang, karena fokus satu kaki Magelang.)  
 Jawaban: jangan dulu (tanpa id kamera di nama klip). Tercatat.

## Komentar pengguna

di bagian dashboard itu bisa ngapain aja kecuali melatih data yang butuh gpu itu baru di lempar ke google collaps untuk lainnya cantumkan semua di dashboard jadi smeuanya melalui dashboard aja 

## Hasil (diisi setelah selesai)

### Langkah 2-3 (1 Des 2026, status: dikerjakan)

Dibuat:
- `dashboard/server/deteksi/kunci-kamera.ts`: kunci per pemilik (`ambilKunci`, `lepasKunci`, `kameraLiveAktif`,
  `setKameraLiveAktif` = pembungkus pemilik `live`). Pemilik live/latar dan snapshot tidak diubah; `pengelola.ts`,
  `latar-bawaan.ts`, `layanan.ts` tidak disentuh. Catatan: sesi live BARU pada kamera yang sama selagi rekaman
  berjalan masih ditolak `SESI_SIBUK` (cek lama `kameraLiveAktif() !== null`); yang diizinkan adalah rekam saat live
  sudah berjalan (P1).
- `dashboard/server/latih/`: `nama.ts` (nama + akhiran, regex `:nama`), `jalur.ts` (`LATIH_DIR`, `.gitignore`),
  `rekam.ts` (argumen ffmpeg murni + `PerekamKlip`), `retensi.ts` (aturan + kuota + env `LATIH_*`), `layanan.ts`
  (daftar klip, hapus, pembersih saat start + tiap jam; dipanggil dari `prod.ts` dan `dev.ts`).
- `dashboard/server/api/latih.ts` (didaftarkan di `api/app.ts`): `GET /klip`, `POST /rekam`, `GET /tugas`,
  `POST /tugas/batal`, `DELETE /klip/:nama`; super-admin saja.
- `server/audit.ts`: semua aksi `latih.*` dari Desain butir 7 (target `klip`); yang dipakai sekarang: `latih.rekam`,
  `latih.rekam_batal`, `latih.hapus_klip`, `latih.hapus_otomatis`. `.env.example`: variabel `LATIH_*`, `FFPROBE_PATH`.
- Tes baru: `tests/deteksi/kunci-kamera.test.ts`, `tests/latih/{nama-retensi,rekam,api}.test.ts`.

Keputusan kecil di luar teks plan:
- `latih/.gitignore` berisi daftar folder data (`rekaman/ frame/ berlabel/ dataset/ dataset.zip`), BUKAN `*`, karena
  `latih/` juga berisi kode (`siapkan_dataset.py`, tes, PANDUAN). Hanya ditulis bila belum ada.
- Klip buatan manual (tanpa `.json`) tidak pernah dihapus otomatis, tetapi dihitung di kuota.
- Rekam yang terputus tetap dipakai bila durasi >= 50% (metadata `status: terpotong`); dibatalkan = dibuang.
- Kuota juga membatasi ukuran keluaran ffmpeg (`-fs` = sisa kuota). Durasi 60-600 dtk (tes memakai min 3 lewat injeksi).
- `ffprobe` dicari lewat `FFPROBE_PATH`, atau diturunkan dari `FFMPEG_PATH`, atau PATH; bila tak ada, durasi dibaca
  dari `ffmpeg -i`.

Verifikasi (powershell, Windows): `bun test tests` 1040 lulus, 20 dilewati, 0 gagal (128 berkas); tsc nol galat;
lint 54 peringatan (sama dengan sebelumnya), 0 galat. Tes baru 37 di 4 berkas, memakai ffmpeg nyata + `asset/clip_60s.mp4` sebagai sumber suntikan (jalurnya diperiksa tidak
muncul di status, galat, log, `.json`, dan byte MP4).

Belum diuji: rekam dari CCTV nyata (HLS, H.264), `-c copy` dari stream nyata, encode ulang dengan area privasi nyata
(beban CPU terhadap FPS live), rekam saat live kamera yang sama, `latih/.gitignore` di folder `latih` nyata,
pembersih berjalan di server yang sungguh hidup (hanya diuji dengan jam palsu). Tidak ada tombol di UI (langkah 6).

### Keputusan tambahan (1 Des 2026)

1. UI rekam dimajukan dari langkah 6 agar uji nyata tidak lewat konsol.
2. Live kamera yang SAMA boleh dibuka saat rekaman berjalan (`pengelola.ts` memakai `bisaAmbilKunci`/`ambilKunci`
   pemilik `live`). Kamera lain tetap ditolak (`SESI_SIBUK`); snapshot tetap ditolak selama kunci dipegang; live
   berhenti tidak melepas kunci rekaman dan rekam selesai tidak melepas kunci live (tes di `pengelola.test.ts`).

### UI rekam dan daftar klip (selesai 2026-12-01)

- Halaman `/app/latih` (`app/routes/app/latih.tsx`, menu "Latih" hanya super-admin; loader `requireAnyRole`
  super-admin, peran lain dialihkan). Komponen: `app/components/latih/{HalamanLatih,RekamKlip,DaftarKlip}.tsx`,
  klien `app/lib/latih/api.ts` (galat hanya dari kode generik).
- Bagian 1: pilih kamera, durasi 1/2/3/5 menit, centang "Untuk hitungan manual", "Rekam Klip" dengan konfirmasi
  (perkiraan ukuran kasar 8-30 MB per menit, angka tebakan), progres via polling `GET /tugas` tiap 2 dtk, "Batalkan".
- Bagian 2: daftar klip (kartu di bawah `sm`, tabel `overflowX` di atasnya): nama, waktu, durasi, ukuran, lencana
  hitungan manual/terpotong/privasi/manual, sisa umur, "Hapus Klip" dengan konfirmasi, sisa kuota, empty state.
  `GET /klip` kini juga memuat `terpotong`.
- Belum ada (sengaja): Ambil Frame, unduh klip, Label, Dataset.
- Verifikasi (powershell): `bun test tests` 1051 lulus, 20 dilewati, 0 gagal (129 berkas); tsc nol galat; lint 54
  peringatan (tetap), 0 galat; `bun run build` berhasil (folder `build/` dihapus lagi). Tes rute/guard dan pembantu
  klien di `tests/latih/halaman.test.ts` dan `tests/app-routes.test.ts`. Tidak ada tes render komponen (pola belum
  ada di repo), jadi tampilan, polling, dan konfirmasi di browser BELUM diuji.

### Cara uji nyata oleh pengguna (lewat halaman /app/latih)

1. Restart `bun run dev` (plugin Elysia baru tidak selalu termuat ulang oleh `--hot`). Masuk sebagai super-admin.
2. Buka menu "Latih" (`/app/latih`). Pilih kamera Magelang, durasi 1 mnt, biarkan centang manual mati.
3. Klik "Rekam Klip", baca konfirmasi, setujui. Harapan: notifikasi "Rekam dimulai", status berganti
   Menyambung > Merekam (ukuran terekam naik, sisa waktu turun) > Memproses > Selesai.
4. Klip muncul di Daftar klip (nama `magelang_YYYYMMDD-HHMM` WIB, durasi, ukuran, sisa umur 48 jam). Cek juga
   `Get-ChildItem latih\rekaman` (ada `.mp4` + `.json`, `.sementara` kosong). Putar klip di PC: lancar, area privasi
   tertutup. Jangan tempel isinya ke percakapan.
5. Uji tambahan: "Batalkan" di tengah rekam; buka live kamera YANG SAMA saat merekam (harus bisa) dan perhatikan
   apakah FPS live turun; coba live kamera lain saat merekam (harus ditolak); buka halaman di ponsel (kartu); hapus klip.
6. Cek riwayat audit: `latih.rekam`, `latih.rekam_batal`/`latih.hapus_klip`, tanpa URL.
7. Laporkan ke orkestrator: tiap langkah berhasil atau tidak, `keadaan` akhir, durasi/ukuran klip, apakah live
   terganggu. Konsol browser (fetch ke `/api/app/latih/...`) hanya cadangan bila halaman bermasalah.

### Perbaikan: rekam kamera Pasuruan gagal (1 Des 2026)

- Gejala: kamera "ATCS Simpang 3 Gempol" (Pasuruan), 60 dtk, UI "Rekaman gagal" (REKAM_GAGAL), `.sementara` kosong.
- Akar masalah (dibuktikan uji nyata, stderr disamarkan): server kamera itu mengirim rantai sertifikat TLS TIDAK
  LENGKAP (hanya sertifikat daun DigiCert, tanpa perantara). ffmpeg (GnuTLS) menolak: "Peer certificate failed
  verification", keluar 251, 0 byte. Peramban dan Bun lolos karena mengambil perantara lewat AIA. Bukan masalah
  `-rw_timeout`, `-c copy`, `-fs`, jalur ffmpeg/ffprobe, atau header. Snapshot kamera ini (`argsSnapshot`) juga
  gagal dengan sebab sama; 5 kamera lain di daftar berfungsi. `-tls_verify 0` dan `-ca_file` tidak membantu: demuxer
  HLS tidak meneruskannya ke pembukaan segmen (hanya berlaku untuk daftar putar).
- Perbaikan: `server/latih/relay-hls.ts` (baru). Bila ffmpeg gagal sertifikat dan 0 byte, perekam mencoba SEKALI
  lewat relay lokal 127.0.0.1 (port acak, hidup selama satu rekaman): `fetch` ke hulu dengan perantara dari AIA
  (verifikasi tetap menyala, bukan dimatikan; segmen hanya satu asal dengan daftar putar), disajikan ke ffmpeg lewat
  HTTP polos. Kamera lain tetap langsung seperti semula.
- Alasan gagal aman (tanpa URL): `klasifikasiGalat` di `rekam.ts` menghasilkan kode (SERTIFIKAT, DITOLAK,
  TIDAK_DITEMUKAN, SAMBUNGAN_DITOLAK, TIDAK_TERJANGKAU, CODEC, DATA_RUSAK, TIDAK_ADA_DATA, REMUX, DURASI_PENDEK).
  Tercatat di log server ("latih: rekam gagal"), `status.alasan`, dan `status.pesan` (mis. "Rekaman gagal:
  sertifikat TLS server kamera tidak bisa diverifikasi."). UI (`RekamKlip.tsx`, `HalamanLatih.tsx`) kini menampilkan
  `pesan` bila ada. Klip gagal tidak punya `.json` (tidak ada klip), jadi alasan hanya di status tugas dan log.
- Perbaikan kecil: `status()` tidak lagi menimpa `ukuranByte` dengan 0 setelah selesai (UI sebelumnya bisa
  menampilkan "Klip tersimpan (0 B)").
- Tes: `tests/latih/rekam-galat.test.ts` (klasifikasi, alasan di status/log tanpa bocor URL, relay dipakai sekali dan
  hanya untuk gagal sertifikat, tulis ulang daftar putar, relay meneruskan segmen). `bun test tests`: 1066 lulus,
  20 dilewati, 0 gagal; `tsc --noEmit` bersih; `biome check .` 0 galat (54 peringatan lama).
- Uji nyata (jalur `PerekamKlip` yang sama dengan UI, kamera Pasuruan, 1 Des 2026): 15 dtk lalu 60 dtk berhasil:
  keadaan selesai, durasi 60,0 dtk, 5,1 MB, H.264 640x480, ±25 fps. Klip uji dihapus. Log ffmpeg memuat galat
  jinak "Error reading HTTP response" saat relay ditutup.
- Belum diuji: lewat halaman UI sungguhan (perlu restart `bun run dev`), live/snapshot kamera Pasuruan (jalur live
  dan snapshot masih langsung ke ffmpeg dan akan gagal sertifikat yang sama; relay bisa dipakai ulang bila diperlukan).

### Langkah 4-5 dan UI Label/Dataset (1 Des 2026, status: selesai, belum diuji nyata oleh pengguna)

Dibuat:
- Server: `server/latih/frame.ts` (argumen ffmpeg murni, `PengambilFrame`, metadata `frame/.meta/<klip>.json` berisi tanda GT),
  `server/latih/python.ts` (`LATIH_PYTHON`, `LATIH_INDONESIA`, `AlatPython`, `GalatAlat`), perluasan `layanan.ts`, `jalur.ts`,
  `rekam.ts` (hanya `tugasLainAktif` dan `berjalan`), `server/api/latih.ts`. Endpoint baru: `POST /klip/:nama/frame`, `GET /frame`,
  `DELETE /frame/:klip`, `GET /paket-label[?semua=1]`, `POST /label` (multipart `berkas`), `GET /grup`, `POST /dataset`,
  `GET /dataset`, `GET /dataset/unduh` (stream). Audit: `latih.frame`, `latih.hapus_otomatis`, `latih.hapus_frame`,
  `latih.paket_label`, `latih.impor_label`, `latih.dataset`, `latih.unduh_dataset`; batal ambil frame memakai `latih.rekam_batal`.
- Python: `latih/alat_ui.py` (paket-label, impor-label, dataset; satu baris JSON; pembagian split tetap dari `siapkan()` dan
  `bagi_grup` di `siapkan_dataset.py`, tidak diduplikasi). Hanya folder `latih/` baru; `siapkan_dataset.py` tidak diubah.
- UI `/app/latih`: `AmbilFrame.tsx` (modal interval + sakelar buang mirip; klip GT lewat confirm dulu), `ProgresFrame.tsx`,
  `LabelPanel.tsx` (bagian 3), `DatasetPanel.tsx` (bagian 4), `HalamanLatih.tsx`, `DaftarKlip.tsx`, `RekamKlip.tsx`, `app/lib/latih/api.ts`.

Keputusan desain di luar teks plan:
- Frame ditulis ke `frame/.sementara/` lalu dipindah ke `frame/` hanya bila sukses (tidak ada hasil setengah jalan). Satu klip
  hanya boleh diambil frame-nya sekali: bila frame atau salinan berlabelnya sudah ada, 409 `FRAME_SUDAH_ADA` (hindari nama sama
  dengan isi beda); hapus frame lewat `DELETE /frame/:klip` (salinan di `berlabel/` tidak ikut terhapus).
- Tugas tunggal: rekam dan ambil frame saling menolak (409 `TUGAS_BERJALAN`). Operasi Python (paket, impor, dataset) saling menolak
  dan menolak selagi frame berjalan, tetapi TIDAK memblokir rekam (penyimpangan dari Desain butir 2, supaya rekam 5 menit tidak
  menahan dataset dan sebaliknya). Dataset dijalankan di dalam permintaan (detik, bukan tugas latar) sehingga tidak muncul di `GET /tugas`.
- Tanda GT: di `frame/.meta/<klip>.json` dan disalin saat impor ke `berlabel/magelang/klip_gt.json` (tetap ada walau frame dihapus).
  Di dataset, grup berisi klip GT: peran latih/val ditolak (422 `GRUP_GT_BUKAN_TEST`, dicek di server dan di Python), "otomatis" menjadi
  test, "tidak dipakai" mengeluarkannya. Klip GT tidak lagi dilewatkan lewat `--klip-gt` ke `siapkan()` (itu membuang semua frame GT);
  yang tidak dipakai disaring dengan folder staging (hardlink) sebelum `siapkan()`.
- "Otomatis" memakai `bagi_grup` (seed 42); bila itu menggeser grup yang kamu pilih latih ke val/test, ditolak (`TENTUKAN_VAL_TEST`).
- Paket CVAT: `obj_train_data/<frame>.jpg`, `obj.names`, `obj.data`, `train.txt`, `BACA-DULU.txt`; hanya frame yang belum berlabel
  (`?semua=1` untuk semua). Impor menolak apa pun selain `.txt`, `obj.names`, `obj.data` (jadi ekspor CVAT tanpa gambar), baris
  selain 5 angka (poligon), koordinat di luar 0-1; satu kesalahan = tidak ada yang ditulis. Batas: zip 50 MB, 20.000 berkas, 1 MB per
  berkas, 200 MB setelah dibuka.
- `dataset.zip` dan `latih/dataset/` ditulis lewat folder kerja lalu diganti atomik; hasil lama utuh bila gagal. Zip berisi
  `data.yaml`, `ATRIBUSI.txt`, `ringkasan.json` (ditambah peran grup, grup GT, peringatan kelas < 50 contoh di test), `images/`, `labels/`.
- Unduh paket lewat fetch+blob (galat jadi notifikasi), unduh dataset lewat tautan langsung (stream). Pesan galat Python (hanya
  nama frame/grup dan angka) dikirim sebagai `rincian` dan hanya ditampilkan untuk kode label/dataset.

Verifikasi (powershell, Windows, 1 Des 2026): `bun test tests` 1112 lulus, 20 dilewati, 0 gagal (133 berkas); `tsc --noEmit` nol galat;
lint 54 peringatan (sama) 0 galat; `bun run build` berhasil (folder `build/` dihapus); `pytest latih\tests` 53 lulus (22 baru di
`test_alat_ui.py`). Tes baru `tests/latih/frame-label.test.ts` (15, ffmpeg + Python nyata, folder sementara): argumen ffmpeg, 401/403,
validasi, frame + hapus otomatis + audit, GT 422 / paksa, batal, hapus frame, alur lengkap klip -> frame -> paket -> label palsu 7 kelas
-> impor -> grup -> dataset (GT ke test) -> unduh stream, cek isi zip (nc 7, ATRIBUSI, ringkasan, split), tanpa jalur/URL di respons dan log.

Belum diuji: tampilan dan interaksi di browser (modal, FileInput, unduh blob, tampilan ponsel; tidak ada tes render komponen),
impor zip ekspor CVAT yang sungguhan (zip uji dibuat sintetis; CVAT belum dipasang), paket zip dibaca CVAT, `LATIH_INDONESIA` dengan
folder Indonesia Vehicle v1 asli (hanya folder tiruan di pytest), ambil frame dari klip rekaman CCTV nyata, ambil frame lewat halaman
saat rekam berjalan, dataset ribuan frame (waktu dan memori), Windows lain di luar mesin ini.

### Cara uji nyata oleh pengguna: rekam -> frame -> CVAT -> dataset

1. Restart `bun run dev` (plugin/route baru). Masuk sebagai super-admin, buka `/app/latih`.
2. Rekam klip Magelang 1-2 menit (bagian 1). Setelah klip muncul di Daftar klip, klik "Ambil Frame": interval 2,5, buang mirip
   nyala, "Ambil Frame". Harapan: progres naik, notifikasi "Frame selesai diambil", klip sumber hilang dari daftar (dihapus otomatis),
   bagian 3 menampilkan jumlah frame. Cek `Get-ChildItem latih\frame | Measure-Object` (jumlah saja; jangan buka gambar di percakapan).
3. Coba juga klip "hitungan manual": tombol Ambil Frame memunculkan konfirmasi yang menjelaskan frame hanya untuk test.
4. Bagian 3: "Unduh Paket untuk CVAT", buat task di CVAT dari gambar di dalam zip (7 label berurutan), label beberapa frame,
   ekspor "YOLO 1.1" TANPA gambar, lalu "Unggah Hasil Label". Harapan: notifikasi jumlah frame/kotak. Zip salah (kelas lain, ada
   gambar, nama tak cocok) ditolak dengan pesan dan tidak mengubah apa pun.
5. Bagian 4: dibutuhkan minimal 3 grup (tanggal-jam rekam berbeda) berlabel. Pilih peran tiap grup, "Buat Dataset", lalu "Unduh
   dataset.zip". Cek tabel ringkasan (kelas oranye = < 50 contoh di test) dan audit (`latih.frame`, `latih.paket_label`,
   `latih.impor_label`, `latih.dataset`, `latih.unduh_dataset`).
6. Laporkan: tiap langkah berhasil/gagal, apakah impor zip CVAT asli diterima, ukuran dataset, kendala tampilan di ponsel.
