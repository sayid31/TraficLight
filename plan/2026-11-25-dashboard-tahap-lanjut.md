# Dashboard tahap lanjut (latar, kelola pengguna, sampel/kesetaraan, layar pantau)

Status: dikerjakan
Tanggal plan: 2026-11-25
Terakhir diperbarui: 2026-11-30

Plan terkait (bagian "Hasil"): `plan/2026-11-19-ui-dashboard.md`, `plan/2026-11-19-dashboard-deteksi.md`,
`plan/2026-11-19-dashboard-editor-penanda.md`. Semua perkiraan waktu di sini = perkiraan kasar.

## Tujuan

Melanjutkan dashboard (`dashboard/`) setelah uji browser pengguna 25 Nov 2026 dengan empat fitur:

- A. Gambar latar per kamera CCTV, agar antrean % tersedia di video live (sekarang `antreanPersen` = null untuk CCTV).
- B. UI kelola pengguna dan izin (sisa task PM 25, progres 50%).
- C. Sisa task PM 22 (progres 40%): sampel antrean ke SQLite + grafik, impor penanda `klip-uji`, uji kesetaraan 3e.
- D. (opsional) Layar pantau memakai data nyata, bukan `app/lib/mock-kamera.ts`.

## Keputusan hasil diskusi

- Peran (keputusan pengguna): user hanya melihat video; admin melihat video dan menambah user; HANYA super-admin
  menambah/menghapus admin.
- Multi-kamera dan CLI tetap ditunda kecuali pengguna minta.
- Keputusan pengguna 26 Nov 2026 (UI halaman kamera): spanduk "Penanda aktif" dan "Privasi" dihapus untuk semua peran;
  susunan halaman: video live paling atas, lalu grafik, lalu "Pengaturan kamera" (Accordion tertutup, super-admin).
- Lisensi YOLO (AGPL-3.0) tetap ditunda; titik keputusan wajib tetap seperti di plan deteksi.
- Belum diputuskan (lihat "Pertanyaan untuk pengguna"): izin simpan gambar latar, jadwal pembaruan latar, siapa boleh
  melihat video live/snapshot, retensi sampel (P6), perlu tidaknya impor `klip-uji` + 3e sekarang, perlu tidaknya D,
  urutan prioritas.

## Batas izin CCTV (tetap berlaku untuk semua fitur)

- Hanya baca. Tanpa video atau segmen ke disk.
- Alamat (URL) CCTV tidak boleh sampai ke browser, log, atau pesan galat.
- Satu kamera aktif pada satu waktu (kunci satu-kamera `server/deteksi/kunci-kamera.ts`).
- Peringatan bila FPS < 3.
- Yang boleh disimpan saat ini hanya: gambar acuan, angka, konfigurasi. Gambar latar (A) butuh izin baru (Pertanyaan 1).

## A. Gambar latar per kamera CCTV

Tujuan: `QueueMeter` (port TS di `server/lalin/antrean.ts`) butuh gambar latar kosong. Mode rekaman memakai
`asset/latar.png`; CCTV belum punya latar, jadi antrean % = null.

Langkah:
1. Tombol super-admin "Buat gambar latar" di `/app/kamera/:id` (dengan confirm Mantine dan perkiraan lama proses).
2. Server mengambil sampel frame dari aliran live HANYA di memori, mis. 60 frame dalam 10 menit (merata).
3. Hitung median per piksel, sama dengan `build_background` di `asset/yolo_traffic.py` (`np.median` atas tumpukan
   frame, lalu uint8). Untuk 60 frame 1280x574 RGB perlu ±130 MB memori bila disimpan utuh; bisa diperkecil dengan
   median per kanal per baris atau resolusi kamera yang lebih kecil (640x480 ±55 MB).
4. Simpan SATU gambar `storage/frame/<id>/latar.png` + `latar.json` (waktu mulai/selesai, jumlah frame, resolusi),
   tulis atomik seperti E2 (`acuan.jpg`). Audit `CCTV_LATAR`.
5. Pakai kunci satu-kamera yang ada: selama pembuatan latar, sesi live dan snapshot kamera lain ditolak 409 (atau
   pembuatan latar menumpang sesi live yang sedang jalan, tanpa sambungan kedua ke CCTV).
6. Sesi live memuat `latar.png` bila ada dan resolusinya cocok; bila tidak, antrean % tetap null dengan alasan di UI.
7. UI: status proses (progres frame, batal), tanggal latar terakhir, tanda "latar mungkin basi" bila umur > N jam.

Berkas terdampak: `server/cctv/` (modul latar baru), `server/deteksi/pengelola.ts`, `server/api/` (endpoint
`POST/GET /api/app/cctv/:id/latar`), `app/routes/app/kamera.tsx`, `app/components/cctv/KameraCctvUi.tsx`, tes baru
di `tests/cctv/`.

Verifikasi: tes unit median dengan frame sintetis (hasil = nilai tengah; kendaraan lewat hilang dari latar);
tes kunci (409 saat sesi lain aktif); tes URL tidak muncul di galat; uji nyata pendek oleh pengguna (lihat angka
antrean %, bukan isi gambar di percakapan).

Risiko:
- Perubahan cahaya (pagi/siang/malam, hujan) membuat latar basi dan antrean % salah. Opsi: pembaruan manual,
  berkala (mis. tiap 2 jam), atau latar per jam-hari (Pertanyaan 2).
- Kendaraan yang diam lama (antrean padat, parkir) ikut masuk latar sehingga antrean terbaca kosong.
- Latar median bisa memuat wajah/plat bila kendaraan/orang diam lama; perlu kotak hitam privasi seperti acuan
  `klip-uji` atau penyamaran area.
- Menyimpan gambar latar di luar izin sekarang; tanpa izin pengguna fitur ini tidak dikerjakan.

Perkiraan kasar: 1-2 hari.

## B. UI kelola pengguna dan izin (task PM 25)

Tujuan: admin dan super-admin bisa mengelola daftar izin dari UI. Endpoint `GET/POST/DELETE /api/app/izin` sudah ada
(audit `izin.tambah`, `izin.hapus`; peran admin hanya oleh super-admin).

Langkah:
1. Periksa endpoint: pastikan admin TIDAK bisa menghapus admin atau super-admin (sekarang hanya pemberian peran admin
   yang dibatasi; penghapusan perlu dicek dan ditambah tes bila belum).
2. Halaman `/app/pengguna` (admin dan super-admin; user dialihkan ke `/app`), `meta()` "Pengguna — Traffic Light".
3. Tabel: email, peran, waktu ditambahkan (dan sudah pernah masuk atau belum, bila datanya ada). Mobile: kartu.
4. Tambah: form email + peran (pilihan "admin" hanya tampil untuk super-admin). Hapus: confirm Mantine.
5. Menu sidebar "Pengguna" untuk admin dan super-admin.
6. Opsional: ubah peran akun yang sudah ada (sekarang belum ada endpoint).

Berkas terdampak: `app/routes/app/pengguna.tsx` (baru), daftar rute, sidebar, `server/izin.ts` dan endpoint izin
(bila perlu pembatasan hapus), `tests/izin-masuk.test.ts` + tes UI.

Verifikasi: tes API (admin tambah user OK, admin tambah/hapus admin 403, super-admin OK, audit tercatat); tes UI;
uji browser oleh pengguna (desktop + 375 px).

Risiko: celah privasi: keputusan "user/admin melihat video" bertentangan dengan keadaan sekarang (live dan snapshot
khusus super-admin karena privasi), lihat Pertanyaan 3. Menghapus izin langsung memutus sesi (sudah diuji di guard).

Perkiraan kasar: 1 hari (tanpa perubahan akses video).

## C. Sisa task PM 22

### C(1) Sampel antrean ke SQLite + grafik

Langkah: tabel sampel (per kaki per detik) dan agregat per menit di `schema.app.ts` + migrasi Drizzle; ditulis oleh
pengelola sesi; pembersihan retensi sekali per jam; endpoint baca beberapa menit terakhir; grafik antrean di
`/app/kamera/:id` (Mantine/charts, mobile ramah).
Retensi usulan P6 (a) bawaan, BELUM dijawab pengguna: per detik disimpan 7 hari, agregat per menit 1 tahun
(±600 ribu baris per kaki per 7 hari, perkiraan puluhan MB).
Berkas: `server/db/schema.app.ts`, `server/db/migrations/`, `server/deteksi/pengelola.ts`, `server/api/`,
`app/routes/app/kamera.tsx`, tes baru.
Verifikasi: tes pengelola dengan pekerja palsu (sampel tertulis, agregat benar, retensi menghapus yang lama).
Perkiraan kasar: 1-2 hari.

### C(2) Impor penanda `klip-uji` dari `asset/config.json`

Langkah: alat sekali jalan yang membaca `asset/config.json`, konversi lewat `server/lalin/konfig.ts`, validasi, lalu
simpan sebagai versi penanda `klip-uji` (audit). Agar mode rekaman menghitung masuk/keluar.
Verifikasi: tes round-trip (sudah sama persis di Tingkat 3); mode rekaman menampilkan hitungan masuk/keluar.
Perkiraan kasar: ½ hari.

### C(3) Uji kesetaraan formal 3e

Langkah: jalankan klip uji lewat jalur TS dan bandingkan dengan fixture Python `dashboard/storage/fixture/`.
Toleransi (plan deteksi): hitungan ±10% atau ±2 kendaraan, zona ±15%, antrean ±1 pita. Selidiki selisih kasar
sebelumnya: keluar 10 vs 8, total di zona 18,4 vs 20,7 (dugaan awal: beda FPS/stride, beda letterbox ONNX, atau
masa hilang ByteTrack; belum diverifikasi). Catat hasil di plan deteksi.
Verifikasi: skrip/tes perbandingan mencetak satu tabel ringkas (tanpa CSV panjang).
Perkiraan kasar: 1-2 hari (penyelidikan selisih bisa lebih lama).

### C(4) Ditunda

Multi-kamera dan CLI tetap ditunda kecuali pengguna minta.

## D. (opsional) Layar pantau data nyata

Tujuan: `/app/pantau` memakai angka nyata, bukan `app/lib/mock-kamera.ts`.
Langkah: angka dari sampel antrean C(1) (status terakhir + menit terakhir); bergilir antar-kamera yang punya
penanda; kamera tanpa sesi aktif ditandai "tidak aktif" (karena hanya satu kamera aktif).
Bergantung pada C(1). Berkas: `app/routes/app/pantau.tsx`, `app/lib/mock-kamera.ts` (dihapus bila tak terpakai),
endpoint ringkasan. Verifikasi: tes endpoint + uji browser pengguna. Perkiraan kasar: 1 hari.

## Urutan yang disarankan

1. B (tidak bergantung; bisa paralel dengan A atau C).
2. C(2) lalu C(3) (impor penanda dibutuhkan agar mode rekaman menghitung masuk/keluar untuk 3e).
3. C(1) (bisa paralel dengan C(3); butuh jawaban P6, bawaan (a)).
4. A (setelah izin simpan latar dijawab; bisa paralel dengan B/C).
5. D setelah C(1).

## Titik berhenti

- Setelah tiap fitur (A, B, C(1), C(2)+C(3), D) worker berhenti dan orkestrator melapor ke pengguna.
- Cara membuka: `bun run dev` di `dashboard/`, buka `http://localhost:3005`, lalu:
  A = `/app/kamera/<id>` tombol "Buat gambar latar"; B = `/app/pengguna`; C(1) = grafik di `/app/kamera/<id>`;
  C(2) = panel live `klip-uji`; C(3) = ringkasan perbandingan di bagian "Hasil"; D = `/app/pantau`.

## Cara verifikasi (umum)

- Tes: `bun test --cwd "C:\Users\Muhamad Sayid\Documents\TraficLight\dashboard" tests`
- Tipe (lokal, karena `bun run typecheck` gagal di Node 22.18):
  `bun run --cwd "C:\Users\Muhamad Sayid\Documents\TraficLight\dashboard" tsc --noEmit -p .`
- Lint: `bun run --cwd "C:\Users\Muhamad Sayid\Documents\TraficLight\dashboard" lint` (sisa galat `tools/spike-onnx`
  dicatat, bukan dianggap baru).
- Build: `bun run --cwd "C:\Users\Muhamad Sayid\Documents\TraficLight\dashboard" build`.
- Uji browser dilakukan pengguna. Worker tidak melihat isi frame/snapshot CCTV di percakapan (hanya angka/status).

## Risiko dan batasan (umum)

- Antrean % tetap persen pita, bukan meter, dan tidak membedakan diam/bergerak.
- Deteksi baru ±1/3 dari jumlah sebenarnya; angka grafik dan layar pantau bukan akurasi.
- Lisensi YOLO ditunda; dashboard tidak boleh dirilis sebelum titik keputusan lisensi.
- Akar masalah 429 di tes (pembatas laju bersama) belum dibereskan; tes baru bisa terkena.

## Pertanyaan untuk pengguna

1. Izin menyimpan gambar latar: boleh menyimpan satu `latar.png` per kamera (median, tanpa video)?
   Usulan bawaan: boleh, dengan kotak hitam privasi bila ada area wajah/plat. Jawaban: ____
   Tanggapan: usulan bawaan dipakai (pengguna menjawab 'kerjakan', 25 Nov 2026)
2. Cara/jadwal pembaruan latar: manual saja, berkala (mis. tiap 2 jam), atau per jam-hari?
   Usulan bawaan: manual dulu + tanda "basi" setelah 6 jam. Jawaban: ____
   Tanggapan: usulan bawaan dipakai (pengguna menjawab 'kerjakan', 25 Nov 2026)
3. Siapa yang boleh melihat video live dan snapshot: user, admin, super-admin? (Sekarang hanya super-admin.)
   Usulan bawaan: live untuk semua peran yang login, snapshot dan "Buat gambar latar" tetap super-admin. Jawaban: ____
   Tanggapan: usulan bawaan dipakai (pengguna menjawab 'kerjakan', 25 Nov 2026)
4. P6 retensi sampel: (a) per detik 7 hari + per menit 1 tahun; (b) tidak disimpan, grafik hanya live; (c) simpan
   semua tanpa batas. Usulan bawaan: (a). Jawaban: ____
   Tanggapan: usulan bawaan dipakai (pengguna menjawab 'kerjakan', 25 Nov 2026)
5. Perlu impor penanda `klip-uji` dan uji kesetaraan 3e sekarang?
   Usulan bawaan: ya, sebelum grafik dan layar pantau. Jawaban: ____
   Tanggapan: usulan bawaan dipakai (pengguna menjawab 'kerjakan', 25 Nov 2026)
6. Perlu Layar pantau dengan data nyata (D)?
   Usulan bawaan: ya, setelah C(1). Jawaban: ____
   Tanggapan: usulan bawaan dipakai (pengguna menjawab 'kerjakan', 25 Nov 2026)
7. Urutan prioritas A/B/C/D?
   Usulan bawaan: B, C(2)+C(3), C(1), A, D. Jawaban: ____
   Tanggapan: usulan bawaan dipakai (pengguna menjawab 'kerjakan', 25 Nov 2026)
8. Kepala detektor ONNX: (a) ekspor ulang dengan kepala NMS + NMS di TypeScript, agar setara `.pt` dan mendeteksi
   lebih banyak kendaraan kecil (FPS perlu diukur ulang); (b) tetap tanpa NMS dan jadikan acuan.
   Usulan bawaan: (a). Jawaban: ____
   Tanggapan: usulan bawaan dipakai (pengguna 'kerjakan')
9. Penonton live: (1) tetap satu penonton; (2) super-admin boleh merebut slot; (3) nonton bareng.
   Usulan bawaan: (3). Jawaban: ____
   Tanggapan: usulan bawaan dipakai (pengguna 'kerjakan')
10. Perbaiki mode produksi (`server/prod.ts` gagal start karena migrasi tidak ikut build) sekarang?
    Usulan bawaan: ya, sebelum dipakai di server. Jawaban: ____
    Tanggapan: usulan bawaan dipakai (pengguna 'kerjakan')

## Komentar pengguna



## Hasil (diisi setelah selesai)

25 Nov 2026. Verifikasi: `bun test` penuh 848 lulus, 20 dilewati, 0 gagal (868 tes, 107 berkas); tsc lokal 0 galat;
lint 0 galat, 54 peringatan.

- **B selesai**: `/app/pengguna` (admin dan super-admin; admin hanya kelola user, super-admin juga admin). Celah
  ditemukan dan ditutup: admin bisa mencabut izin admin/super-admin dan menurunkan admin lewat POST `peran: 'user'`;
  kini 403 (`emailBerlevelAdmin()`). Video live dibuka untuk semua peran login (usulan bawaan P3); snapshot, acuan,
  periksa ulang, penanda tetap super-admin. Satu penonton live untuk seluruh server (penonton kedua ditolak
  `SESI_SIBUK`); nonton bareng belum dibuat. Mengubah peran akun yang sudah ada belum ada (cabut lalu tambah ulang).
  Belum diuji di browser.
- **C(1) selesai**: tabel `sampel_detik`/`sampel_menit` (migrasi 0002), penulis per batch, masuk/keluar disimpan sebagai
  selisih per detik, retensi 7 hari / 1 tahun (usulan bawaan P4 a), endpoint
  `GET /api/app/kamera/:id/sampel?rentang=10m|1h|24h`, grafik SVG di halaman kamera; rekaman disimpan sebagai
  `klip-uji` (`SAMPEL_REKAMAN=0` mematikan). Uji rekaman 60 dtk: 59 sampel. Ukuran kasar ±12 MB/hari/kamera (24 jam),
  ±85 MB per 7 hari; per menit ±40 MB/tahun. Grafik belum diuji di browser.
- **C(2) selesai**: `tools/impor-penanda-klip-uji.ts` (idempoten; menolak menimpa versi aktif yang berbeda kecuali
  `--timpa`). Hanya diuji di DB sementara. Pengguna menjalankan sendiri saat server berhenti:
  `bun run --cwd "<dashboard>" tools/impor-penanda-klip-uji.ts --db storage/app.db`
- **C(3) selesai, TIDAK seluruhnya dalam toleransi**. Jalur TS penuh vs fixture Python: masuk 6 vs 8 (dalam
  toleransi), keluar 10 vs 8 (dalam), antrean timur rata-rata di zona 3,73 vs 8,08 (-54%, DI LUAR), menunggu 2,78 vs
  5,30 (-48%, DI LUAR), area lain 14,21 vs 12,62 (+13%, dalam; bus/truk di luar), total zona 17,94 vs 20,7 (-13%,
  dalam), antrean % 91,39 vs 91,39 (sama).
  - Penyebab terukur: DETEKTOR, bukan port. ONNX diekspor tanpa NMS (kepala end-to-end), sedangkan fixture `.pt`
    (Ultralytics 8.4.210) memakai NMS; keduanya hanya 76,6% kotak cocok. Di antrean timur kepala tanpa NMS mendeteksi
    3,9 vs 8,4 per frame (kendaraan kecil jauh terlewat). Dengan kepala yang sama (Python `.pt` tanpa NMS) jalur TS
    0 baris di luar toleransi, kotak cocok 98,9%.
  - Pelacak TS diperbaiki agar identik dengan Ultralytics ByteTrack (600/600 frame; sebelumnya 2): penugasan setara
    `lap.lapjv`, prediksi hanya track terkonfirmasi/hilang, hapus duplikat, abaikan kotak nol, satu frame ekstra
    setelah buffer; `mesin.ts` memotong kotak ke frame sebelum menghitung.
  - Alat: `tools/kesetaraan-3e.ts`, `tools/python/kesetaraan_3e.py`, ringkasan `storage/kesetaraan/ringkasan-3e.json`.
    Ini kesetaraan TS vs Python, bukan akurasi.
- **Temuan lain**: `bun run server/prod.ts` gagal start karena folder migrasi tidak ikut ke `build/server` (masalah
  lama; mode produksi belum bisa jalan). Lihat pertanyaan 10.
- Pertanyaan baru: 8 (kepala detektor ONNX), 9 (penonton live), 10 (mode produksi).

### Gelombang 2 (26 Nov 2026)

Verifikasi (laporan worker + orkestrator): lint 0 galat, 54 peringatan; tes penuh terakhir 914 lulus, 20 dilewati,
0 gagal (menurut worker); tsc 0 galat.

- **8a selesai**: ONNX dengan kepala NMS (`storage/model/yolo26s-448x960-nms.onnx`, keluaran `[1,84,8820]`) + NMS
  TypeScript orisinal (`server/deteksi/nms.ts`; per kelas, IoU 0,5, conf 0,1, maks 300, kelas terbaik dari 80 lalu
  saring 2/3/5/7). `DETEKSI_KEPALA=nms|e2e`, bawaan nms. Dua perbaikan pra-olah (resize setara OpenCV; skala balik per
  sumbu). Kotak 100% sama dengan `.pt` (523/523 pada 20 frame; 600/600 frame klip). Uji kesetaraan 3e: SEMUA baris
  Python = TS (masuk 8, keluar 8, antrean timur 8,08, menunggu 5,3, area lain 12,62, total zona 20,7, antrean %
  91,39). FPS 448: lama 8,9, baru 8,5 (NMS ±4 ms). Ini kesetaraan TS vs Python, bukan akurasi.
- **9 selesai (nonton bareng)**: banyak penonton satu sesi (satu ffmpeg, satu detektor); penonton terlambat mendapat
  init + fragmen sejak keyframe terakhir (maks 8 MB); kamera lain ditolak kecuali super-admin "Ganti kamera untuk
  semua"; jumlah penonton tampil di status; 2 penonton tidak menambah CPU terukur; "Hentikan" dari penonton terakhir
  langsung menghentikan sesi, putus koneksi diberi jeda 30 dtk.
- **10 sebagian**: mode produksi jalan dengan SQLite (migrasi dicari di 3 jalur; folder `server/db/migrations` harus
  ikut dideploy); `smoke:prod` 24/24; binary dibuat (±121 MB) dan smoke 24/24, tetapi migrasi dalam binary dan deteksi
  live di binary BELUM terbukti; `smoke:binary` memanggil nama tanpa `.exe`; README masih menyebut 23 pemeriksaan.
- **D selesai**: Layar pantau memakai data nyata (`GET /api/app/pantau`, angka terakhir dari tabel sampel, bergilir
  15 dtk antar-kamera berdata, "tidak terkini" bila > 2 menit, tanpa sesi live).
- **Perbaikan bug SSR**: `pantau.tsx` tidak lagi mengimpor kode server (penyebab "paths[0] undefined" di dev karena
  `import.meta.dir`); `import.meta.dir` diganti bentuk portabel di 4 modul; tes penjaga impor klien-server ditambah.
- **A selesai (dengan catatan)**: gambar latar per kamera ("Buat gambar latar", median per piksel setara numpy, frame
  hanya di memori, satu `latar.png` per kamera, basi > 6 jam, dipakai antrean % pada live untuk kamera yang punya
  penanda). Pengguna sudah berhasil membuat latar kamera Magelang (640x360, 60 frame). Uji nyata worker di Banjarmasin
  gagal (3/18 frame, kamera diam > 30 dtk; batas tunggu dinaikkan ke 90 dtk, belum diuji ulang; kamera itu 2560x1440
  sedangkan acuannya 640x480: dugaan varian HLS berbeda, belum terbukti). Keterbatasan: kotak hitam privasi pada latar
  tidak ditutup pada frame live.
- **File-health**: tes (fitur dimatikan) dipindah ke `tes-dimatikan/api/` karena timeout tidak tentu.
- **UI halaman kamera** (keputusan pengguna 26 Nov): spanduk "Penanda aktif" dan "Privasi" dihapus untuk semua peran;
  video live paling atas, lalu grafik, lalu "Pengaturan kamera" (Accordion tertutup, super-admin) berisi petunjuk 4
  langkah, snapshot + "Jadikan gambar acuan", pratinjau gambar acuan dan gambar latar (rute baru
  `GET /api/app/cctv/:id/latar/gambar`, super-admin). BELUM diuji di browser.
- **Uji pengguna**: pengguna mencoba langsung (video live, model, layar pantau, latar Magelang) dan menyebut hasil
  sesuai untuk video live; halaman pengguna dan UI baru belum dikonfirmasi pengguna.
- **Masih terbuka**: multi-kamera serentak dan CLI (ditunda); ubah peran akun yang sudah ada (sekarang cabut lalu
  tambah ulang); lisensi YOLO AGPL (ditunda, titik keputusan wajib di plan deteksi); syarat pemakaian stream CCTV
  pemda belum dicek; 54 peringatan lint.

### Hitungan sekali (26 Nov 2026)

Masalah pengguna: satu motor sering mendapat 2-3 kotak (ID/kelas beda) sehingga terhitung 2-3 kali. Tanpa hitungan
manual, semua angka di bawah = bukti TIDAK LANGSUNG (jumlah pasangan kotak ganda), bukan akurasi.

- **Ukur dulu** (`tools/ukur-kotak-ganda.ts`; klip `clip_60s.mp4` stride 3, 600 frame, deteksi pasca-NMS kepala `-nms`;
  live: satu sesi 40 dtk, 100 frame, satu kamera berpenanda, hanya angka). Per frame, klip | live:
  (a) beda kelas IoU > 0,5: 2,32 | 0,1; (b) kelas sama terkandung (IoA >= 0,8, rasio luas >= 0,3): 1,86 | 3,8;
  (c) dua track aktif pada objek sama: 3,18 | 3,23; frame berkotak ganda 98% | 100%. (d) ID berganti: ID unik 350 | 42,
  ID lahir di tengah zona 303 | 30, kandidat sambung 37 | 9.
- **Perbaikan** (`server/lalin/dedup.ts`, env `DETEKSI_DEDUP`, bawaan 1, `0` = setara Python): pasca-NMS buang
  kotak beda kelas IoU > 0,5 (skor tertinggi menang) dan kotak terkandung kelas sama (kotak "gabungan" yang memuat 2
  kendaraan dibuang lebih dulu); pasca-pelacak sembunyikan track ganda yang lebih muda dan sambung ID baru ke track
  yang hilang <= 10 frame (kelas sama, atau mobil/bus/truk; jarak pusat <= 0,6 x diagonal; ukuran 1/2,5..2,5x).
  Conf global TIDAK dinaikkan. Sesudah: (a)(b)(c) = 0 pada klip dan live; kotak/frame klip 26,44 -> 22,56, live
  15,39 -> 12,1; ID unik klip 350 -> 180, live 42 -> 33.
- **Hitung sekali**: `garisMasuk` kini dipakai mesin (`ringkasanAntrean`): masuk antrean = lintas garis masuk ke arah
  zona, keluar antrean = lintas garis berhenti ke arah keluar; tiap (garis, track) sekali, arah berlawanan diabaikan,
  umur minimum 3 frame (lintasan track lebih muda ditunda). Kamera tanpa garis masuk: cara lama + petunjuk "Gambar
  garis masuk antrean agar masuk dihitung sekali". Masuk/keluar kumulatif sejak sesi dimulai (tidak kembali 0 saat
  sambung ulang). "Di zona", per kelas, menunggu = zona antrean saja; Area lain terpisah (`areaLain`).
- **UI** (`KartuHitungan`): "Ada di zona antrean sekarang", "Masuk antrean"/"Keluar antrean" + rincian per kelas,
  "Menunggu", "Area lain (pembanding, tidak dijumlah)", catatan "jumlah kotak, bukan akurasi". Kontrak
  `HitunganLive` diperluas (bidang opsional); tabel sampel tanpa migrasi (kolom total/masuk/keluar kini memakai arti
  baru).
- **Kesetaraan 3e**: `DETEKSI_DEDUP=0` (ONNX diulang): SEMUA baris selisih 0 (masuk 8, keluar 8, antrean timur 8,08,
  area lain 12,62, total 20,7, antrean % 91,39). Dedup nyala: masuk timur 8 -> 5, keluar 8 -> 7, antrean timur 8,08 ->
  6,83 (truk 0,72 -> 0,35, mobil 1,29 -> 1,0), area lain 12,62 -> 11,25, total 20,7 -> 18,07, antrean % sama. Ketiga
  "masuk" yang hilang (bingkai 272, 494, 538) berasal dari ID baru pada motor yang sama dengan track yang sudah
  terhitung (dicek per peristiwa); ini dugaan kuat, bukan bukti tanpa hitungan manual.
- **Risiko**: dedup bisa membuang kendaraan nyata yang berimpit rapat: kotak dibuang yang titik acuannya jauh dari
  kotak penekannya 0,19/frame di klip (dari 3,87 dibuang); kejadian satu kotak menekan >= 2 kotak yang bukan ganda satu
  sama lain: klip 11/600 frame, live 19/100 frame. Belum diuji di browser; garis masuk pada CCTV nyata belum diuji
  dengan kendaraan yang benar-benar melintas (live hanya mengukur laju kotak ganda).
- Verifikasi: tes penuh 943 lulus, 20 dilewati, 0 gagal; tsc 0; lint 0 galat (54 peringatan lama); build berhasil.

### Antrean masuk − keluar (27 Nov 2026)

Keputusan pengguna (27 Nov, "setuju"): angka antrean UTAMA = metode input-output per kaki dan per jenis: lintas garis
masuk antrean ke arah zona dikurangi lintas garis berhenti ke arah keluar; kendaraan di dalam zona tidak dihitung ulang.
Tanpa hitungan manual, semua angka di bawah = bukti TIDAK LANGSUNG, bukan akurasi.

- **Modul** `server/lalin/antrean-io.ts` (murni): `SuaraKelas` (jenis per track = suara terbanyak; seri = pemimpin
  lama), `PenyaringTerkunci` (kotak terkunci), `AntreanIo` (penghitung per kaki), `LapisAntrean` (rangkaian yang dipakai
  pengelola live dan alat uji). Mesin kini memberi `peristiwaAntrean` per zona (lintasan yang disahkan; tidak mengubah
  keluaran setara Python). Pengelola: pelacak -> suara terbanyak + kotak terkunci (hanya bila `DETEKSI_DEDUP` nyala)
  -> mesin (kotak tampil saja) -> `AntreanIo`; dibuat ulang bersama mesin (sambung ulang = nilai awal baru).
- **Pengaman dan ambang** (env `ANTREAN_IO_*`, `ANTREAN_KUNCI*`, didokumentasikan di `.env.example`): (a) nilai awal =
  median per jenis yang terlihat di zona selama 1,5 dtk pertama; lintasan selama itu dan lintas masuk oleh track yang
  sudah termasuk nilai awal tidak dihitung; (b) per jenis tidak pernah < 0; (c) koreksi otomatis bila kotak di zona
  <= 1 DAN antrean % <= 10 (bila latar ada) terus-menerus 3 dtk (lintas masuk memulai ulang hitungan waktu): antrean
  disetel ke yang terlihat, waktu dicatat; (d) jenis dihitung ulang terus dari suara terbanyak (track tak terlihat 20 dtk
  dibekukan); (e) `selisihBesar` bila |hitung - terlihat| > max(3, 0,5 x nilai yang lebih besar) selama 5 dtk. Kaki
  tanpa garis masuk: `antreanIo` null + petunjuk menggambar garis masuk. Kotak terkunci: track yang lahir di zona,
  > 0,04 x diagonal frame dari garis masuk, dan bertumpuk (IoU >= 0,3 atau IoA >= 0,5) dengan track terkunci (umur >= 3
  frame, di zona) disembunyikan dan tidak diteruskan ke mesin; dilepas bila 1 dtk tidak bertumpuk. RISIKO: bisa
  menyembunyikan kendaraan asli yang sangat rapat.
- **Kontrak/UI/sampel**: `KotakLive.tersembunyi`, `HitunganLive.kaki[]` {nama, antreanIo {total, perKelas, awal,
  koreksiTerakhir, jumlahKoreksi, selisihBesar} | null, terlihat, antreanPersen}, `antreanIo`, `kotakTersembunyi`.
  `KartuHitungan`: angka utama "Antrean (masuk − keluar)" per kaki + per jenis, pembanding "Terlihat di zona sekarang"
  dan antrean %, "Disesuaikan saat zona kosong, HH.MM", peringatan selisih besar, catatan jujur. `PanelLive`: saklar
  "Tampilkan semua kotak" (kotak terkunci abu putus-putus). Migrasi `0003_closed_captain_cross.sql`: `sampel_detik`
  (`antrean_io`, `antrean_io_per_kelas`), `sampel_menit` (`antrean_io_rata`, `antrean_io_maks`). Grafik dan Layar pantau
  memakai angka ini bila ada, selain itu angka lama.
- **Uji klip** (`tools/ukur-antrean-io.ts`; `clip_60s.mp4` stride 3, 600 frame dari deteksi tersimpan; garis masuk
  SINTETIS di tepi atas zona antrean timur karena `asset/config.json` tidak punya garis masuk): nilai awal 5 (motor 3,
  mobil 2); antrean input-output min 2 / maks 6 / rata 5,24 vs terlihat di zona 3 / 12 / 6,75 (selisih rata -1,51);
  lintas masuk 4, keluar 5; koreksi otomatis 0 (zona tidak pernah kosong); selisih besar 0 frame; kotak disembunyikan
  79 kotak-frame (6 track, 4 dilepas lagi; tanpa kunci terlihat rata 6,89); kelas per frame berganti 442 kali di 67
  track, suara terbanyak berpindah 44 kali. Masuk sangat sedikit: kemungkinan detektor jarang menangkap kendaraan di
  tepi atas zona (jauh dari kamera) atau kendaraan masuk dari samping; belum dicek per peristiwa.
- **Uji live** (satu sesi 40 dtk, satu kamera berpenanda + garis masuk, hanya angka; 111 frame dalam 29,7 dtk):
  nilai awal 7 (motor 6, mobil 1); antrean input-output 7 / 9 / 7,57 vs terlihat 5 / 14 / 9,53; masuk 3, keluar 0;
  koreksi 0; selisih besar 0 frame; kotak terkunci 61 kotak-frame di 50 frame.
- **Kesetaraan 3e** `DETEKSI_DEDUP=0` (deteksi ONNX tersimpan, pelacak Python diulang): semua baris selisih 0 (masuk
  8, keluar 8, antrean timur 8,08, area lain 12,62, total 20,7, antrean % 91,39).
- **Belum diuji**: tampilan browser (kartu, saklar, grafik, Layar pantau); koreksi otomatis pada data nyata (tidak
  pernah terpicu); garis masuk pada CCTV nyata dengan kendaraan yang dicek manual.
- **Langkah berikut (setelah pengguna melihat hasil ini)**: membahas fine-tune model untuk kamera target. Butuh izin
  menyimpan frame CCTV, pelabelan, frame uji terpisah, dan perhatian lisensi AGPL-3.0 (Ultralytics). Plan YOLO MVP lama
  (`plan/2026-11-12-mvp-deteksi-yolo.md`) masih berstatus ditunda.
- Verifikasi: tes penuh 963 lulus, 20 dilewati, 0 gagal (983 tes, 119 berkas); tsc 0; lint 0 galat (54 peringatan
  lama); build berhasil (folder `build/` dihapus).

### Pembaruan 30 Nov 2026

**1. Penanda di video live + warna status kotak** (selesai menurut worker; tes penuh verifikasi orkestrator: 979 lulus,
20 dilewati, 0 gagal). Tombol "Tampilkan penanda" (bawaan nyala). Geometri penanda dikirim lewat sesi live ke semua
penonton (koordinat saja, tanpa URL). Warna kotak: kuning = belum masuk antrean, biru = di dalam antrean, hijau = sudah
keluar lewat garis berhenti (memudar ±3 dtk), abu = kotak terkunci. Garis berhenti berkedip 0,5 dtk saat ada yang
keluar. Ada legenda warna. Kontrak: pesan `penanda`, `KotakLive.status`/`pudar`, `hitungan.keluarBaru` (opsional).
Belum diuji di browser oleh worker.

**2. Temuan uji pengguna (30 Nov): kotak tidak berubah hijau saat keluar di kamera Magelang.**
- Penyebab terverifikasi dari kode: `server/lalin/mesin.ts` (baris ±328) hanya menghitung lintasan antrean dari sisi
  `dari`. Di `konfig.ts`, garis berhenti `dari` = sisi antrean, garis masuk `dari` = sisi luar zona.
- Pada penanda Magelang, titik sisi asal garis berhenti ditaruh di sisi luar (zebra cross), sehingga lintasan keluar
  diabaikan. Cocok dengan uji live sebelumnya: masuk 3, keluar 0. Bukan masalah jarak ke tepi kamera.
- Perbaikan manual oleh pengguna: pindah titik sisi asal ke dalam zona antrean, simpan versi baru, mulai ulang pantau.
- Usulan perbaikan editor (BELUM dikerjakan, menunggu pengguna): peringatan otomatis arah garis terbalik, tombol "Balik
  arah", legenda "panah = arah kendaraan yang dihitung (garis masuk: ke dalam zona; garis berhenti: keluar zona)".

**3. Rencana fitur "Analisis jam ramai per jenis kendaraan"** (diskusi; plan terpisah belum dibuat).
- Butuh mode rekam latar belakang tanpa penonton (sekarang angka hanya tersimpan selama sesi live, satu kamera aktif).
- Usulan dasar hitungan: kendaraan yang lewat garis berhenti per jenis.
- Tampilan: batang per jam, jam puncak per jenis, peta panas hari x jam, antrean per jam, ekspor CSV (masukan permintaan
  SUMO). Perlu kolom masuk/keluar per jenis di tabel per menit.
- Keterbatasan: angka relatif, malam hari kualitas rendah, jam tanpa data bukan nol, minimal ±2 minggu data.
- Pertanyaan terbuka: satu kamera 24 jam atau bergilir (kamera mana), izin beban CPU terus-menerus, setuju dasar
  hitungan.

**4. Dataset baru (pengguna, 30 Nov): "Indonesia Vehicle v1"** (Roboflow, CC BY 4.0, atribusi wajib).
- 17.861 gambar (train 14.710 / valid 2.101 / test 1.050), 19.856 kotak, kelas Bus, Mobil, Motor, Pickup, Truck
  (Pickup kelas baru).
- Temuan: ±1,1 kotak per gambar, median luas kotak 57% gambar (foto dekat, bukan adegan CCTV padat), pra-olah stretch
  640x640 + auto-contrast, augmentasi 2 versi per gambar sumber, ±11% baris label berupa poligon.
- Penilaian: dipakai sebagai tambahan (bersama frame berlabel kamera target), bukan satu-satunya. Latih di CPU
  kemungkinan berhari-hari (perkiraan, belum diukur), disarankan GPU. Lisensi model hasil latih tetap turunan YOLO
  (AGPL).
- STATUS PEMINDAHAN: pemindahan ke `datasets\indonesia-vehicle-v1` (luar `dashboard/`) dihentikan pengguna di tengah
  jalan. Keadaan sekarang TERBELAH: tujuan berisi 2.233 berkas (`data.yaml`, kedua README, seluruh `test`, 130 gambar
  `train\images`); asal `dashboard\dataset_baru` berisi 33.492 berkas (sisa train termasuk semua label, seluruh
  valid). Total 35.725, tidak ada yang hilang. Dataset belum bisa dipakai sampai pengguna memilih lanjutkan,
  kembalikan, atau lokasi lain.

**5. Lain-lain**
- Proyek belum repo git (tidak ada `main` lokal). Bila dibuat, `.gitignore` wajib mengecualikan `.env*` (kecuali
  `.env.example`), `urlcctv.csv`, `dashboard/storage/`, `datasets/`, `node_modules/`, `.venv/`, `*.pt`, `*.onnx`, video
  `asset/*.mp4`, `_eksperimen/`, `build/`.
- Task PM 22 dan 25 belum diperbarui untuk langkah 27-30 Nov (digabung per tonggak).
- Rencana fine-tune dan analisis jam ramai disarankan dibuat di sesi baru.
