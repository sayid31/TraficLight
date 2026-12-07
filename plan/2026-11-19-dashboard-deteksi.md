# Pipeline deteksi dashboard (Tahap 2 dan 3 plan induk)

Status: rencana
Tanggal plan: 2026-11-19
Terakhir diperbarui: 2026-11-20 (keputusan urutan baru dan izin siaran CCTV; 3d dan 3e ditunda)

Jawaban pengguna dicatat 19 Nov 2026; menunggu: ffmpeg, jawaban P6, konfirmasi P5.

Plan induk: `plan/2026-11-19-ui-dashboard.md` (bagian 1, 2, 4, 5, "Langkah implementasi" Tahap 2 dan 3). Plan ini
merinci Tahap 2 (HLS + ONNX + pelacak + spike go/no-go) dan Tahap 3 (porting logika zona/garis/menunggu/antrean piksel

- uji kesetaraan dengan Python). Bila ada beda dengan plan induk, plan ini yang terbaru untuk dua tahap itu.

Tanda klaim: `[dibaca: ...]` terbaca dari berkas lokal; `[perkiraan]` pengetahuan penulis (batas Januari 2026), belum
dicek (WebFetch/WebSearch rusak, jadi paket eksternal tidak bisa diverifikasi).

## Tujuan

Membuktikan dan membangun bagian "otak" dashboard di sisi server, TANPA UI baru:

1. Server Bun bisa menerima video (berkas atau HLS), menjalankan YOLO26 lewat ONNX di CPU, melacak kendaraan, lalu
menghitung zona, garis masuk/keluar, kendaraan menunggu, dan antrean piksel, dengan hasil yang setara dengan
`asset/yolo_traffic.py` dalam toleransi tertulis.
2. Memutuskan dengan ANGKA apakah `onnxruntime-node` layak di Bun (go/no-go), sebelum UI dibangun di atasnya.
3. Menyimpan sampel antrean ringkas ke SQLite (tanpa video, tanpa kotak) sebagai bahan grafik Tahap 4.

Ini PROTOTIPE INTERNAL. Bobot model tidak dibagikan ke siapa pun (lihat "Lisensi").

## Keputusan hasil diskusi

Dari pengguna (19 Nov 2026):

- CCTV memakai HLS; dashboard mengikuti makuro (Bun, Elysia, Better Auth, Drizzle, SQLite B-ringan, React Router,
Mantine); login Google saja `[dibaca: plan induk]`.
- Lisensi model YOLO (AGPL-3.0): **"tunda, belum diputuskan"**. Plan ini hanya mengerjakan prototipe internal dan
menandai titik keputusan wajib.
- Pengguna meminta plan untuk langkah berikutnya = pipeline deteksi (Tahap 2 dan 3).

Ringkasan jawaban pengguna atas "Pertanyaan untuk pengguna" (19 Nov 2026):

- P1 setuju (deteksi 5 FPS, antrean piksel 2 FPS). P3 iya (opsi B: HLS langsung di browser + overlay). P4 setuju
(skrip Python hanya-baca). P7 iyaa (prototipe internal). P8 setuju (buang frame lama). Semua terjawab.
- P2 setuju (1 kamera dulu). Sumber video: `urlcctv.csv` di root proyek, pilih yang di persimpangan, tanpa menonton
videonya. Dibuat langkah baru 2b-2 (pemilih CCTV).
- P10: ada `urlcctv.csv`, pakai beberapa saja, semuanya CCTV live. Uji latensi/sinkron/autentikasi HLS kini bisa lebih
awal pada CCTV live terpilih (2c dan Tahap 4), tanpa menonton video. HLS buatan dari `asset\clip_60s.mp4` tetap
dipakai untuk uji kesetaraan.
- P9 dibaca sebagai opsi (a): tetap model Ultralytics yolo26s, FPS deteksi diturunkan dan ditulis jujur di UI;
yolo26n tidak dipakai. Lisensi AGPL-3.0 tetap berlaku.
- P5: pengguna bertanya "buat apa logika murni?"; sudah dijawab di plan, menunggu konfirmasi.
- P6: pengguna belum paham; sudah dijelaskan ulang, menunggu pilihan (a)/(b)/(c). Bila tidak dijawab, (a) dipakai.
- Prasyarat: ffmpeg belum terpasang (belum terpenuhi); pengguna memasang sendiri.

Keputusan pengguna 20 Nov 2026 (versi terbaru; menggantikan urutan lama bila bertentangan):

- Urutan baru: BANGUN EDITOR PENANDA DULU (`plan/2026-11-19-dashboard-editor-penanda.md`), lalu hubungkan CCTV ke UI.
  Sub-tahap 3d (perekat pekerja) dan 3e (uji kesetaraan) tetap di rencana tetapi DITUNDA. Spike 2c sudah GO (448x960,
  Bun worker thread, 12 thread; satu kamera 6-9 FPS).
- Langkah bertahap (berhenti dan beri cara membukanya tiap langkah): E1 (editor penanda per kaki; zona "area lain" dan
  zona jalan keluar menyusul sebagai E1b) -> K1 -> E2 -> K2. Rincian E1/E2 di plan editor.
- K1 (hubungkan CCTV): daftar kamera dari `dashboard/storage/cctv-pilihan.json` dengan status hidup/mati, dan satu
  gambar diam (snapshot) dari kamera yang dipilih pengguna; area privasi diburamkan bila kamera itu punya `privasi`
  (kemungkinan tidak ada karena jalan raya; tanpa area berarti tidak ada blur). Wajah/plat bisa tampak di frame CCTV,
  tetapi hanya super-admin yang melihat gambar acuan. Padanan: sebagian E5 plan editor + bagian dari 2b/2b-2.
- E2 (pengguna): editor memakai snapshot kamera live sebagai gambar acuan; penanda disimpan untuk kamera itu. Penanda
  dari klip uji (`asset/clip_60s.mp4`) tidak berlaku untuk kamera CCTV mana pun.
- K2 (tampilan live): kotak deteksi dan jumlah per kelas; antrean dan hitungan masuk/keluar bila penanda untuk kamera
  itu ada; tombol cepat kembali ke mode rekaman bila live bermasalah.
  **KETERGANTUNGAN: K2 membutuhkan pekerja deteksi yang berjalan di server dan mengirim hasil ke UI, yaitu sebagian dari
  3d yang ditunda. Sebelum K2 dimulai, perlu diputuskan bersama pengguna versi MINIMAL 3d untuk K2.**

## Izin pemakaian siaran CCTV

Pengguna (20 Nov 2026) menyetujui koneksi ke CCTV live dengan batasan berikut:

- Hanya baca.
- JANGAN menyimpan video atau segmen ke disk; yang boleh disimpan hanya gambar acuan (snapshot), angka, dan konfigurasi.
- Alamat dan kunci tidak boleh sampai ke browser, log, repositori, atau pesan galat. URL tetap di `urlcctv.csv`/`.env`
  sisi server; UI hanya memakai id.
- Satu kamera aktif pada satu waktu pada tahap ini.
- Batasi FPS dan beban CPU; tampilkan peringatan bila FPS di bawah 3.
- Sambung ulang otomatis dengan jeda bertambah; status tampil di UI.

Catatan: syarat pemakaian stream CCTV pemerintah daerah belum dicek (risiko 11). Frame snapshot tersimpan lokal di
`dashboard/storage/frame/` (tidak ikut git).

Keputusan teknis dari penulis plan (alasan di samping):

- Port ke TypeScript, ByteTrack ditulis sendiri (bukan dari kode Ultralytics): hindari menyalin kode AGPL.
- Logika murni (garis, zona, menunggu, antrean, ByteTrack) tanpa API Bun/Node, di `server/lalin/`: bisa diuji dengan
`bun test` dan dipakai ulang bila pekerja pindah ke Node.
- Pekerja deteksi TIDAK mengirim gambar. Hanya angka dan kotak. Frame untuk tampilan = urusan Tahap 4.
- Belum ada tabel kamera. Kamera prototipe didefinisikan dari env/berkas konfigurasi lokal; tabel kamera dan penanda
berversi menunggu Tahap 4/5 (alasan: editor penanda belum ada, tabel sekarang akan dibuang atau diubah).
- Pekerja deteksi mati secara bawaan (`DETEKSI_AKTIF=0`); dashboard yang sudah jadi tetap jalan seperti sekarang
tanpa ffmpeg dan tanpa model.
- Ekspor ONNX: coba `.venv` yang ada (hanya menambah paket `onnx`, `onnxslim`, `onnxruntime` bila belum ada, dicatat
versinya). Bila gagal karena Python 3.14, buat venv terpisah (Python 3.12) khusus ekspor. Alasan: venv utama dijaga
tetap seperti di CLAUDE.md (tes `asset/` tidak boleh rusak). Hanya `py` 3.14 terlihat sekarang (`py -0p`), jadi
Python 3.12 harus dipasang dulu bila dibutuhkan (izin pengguna, lihat "Prasyarat").

## Ruang lingkup

Dikerjakan: ekspor ONNX, sumber video (berkas + HLS), pemilih CCTV dari `urlcctv.csv`, pekerja deteksi, spike go/no-go, ByteTrack TS, mesin lalu lintas
(zona/garis/menunggu/antrean), uji kesetaraan, penyimpanan sampel antrean, skrip CLI uji.

TIDAK dikerjakan di plan ini:

- Editor penanda (konfigurasi hanya dari `asset/config.json` yang dikonversi ke bentuk normalisasi).
- Halaman/grafik/overlay UI nyata, WebSocket ke browser, hls.js (Tahap 4). Tidak ada perubahan di `app/`.
- Lampu lalu lintas dan SUMO. `asset/` dan `sumo/` tidak diubah (hanya dibaca).
- Fine-tune model, penerbitan ulang HLS dengan blur privasi, tabel kamera, retensi lewat fitur makuro (dimatikan).
- Akun/peran/audit baru (sudah ada dari Tahap 1 dipersempit).

## Prasyarat (fakta lokal, 19 Nov 2026)

- **Pembaruan 19 Nov 2026 (setelah gelombang 1)**: ffmpeg SUDAH dipasang pengguna (versi dari folder paket 9.0.2 `[perkiraan nama]`);
PATH sesi lama belum memuatnya, jadi kode memakai env `FFMPEG_PATH`. Catatan di bawah adalah keadaan awal.
- `ffmpeg`: **TIDAK terpasang** (`ffmpeg -version` tidak dikenali di PowerShell dan Bash). **Prasyarat BELUM TERPENUHI** (per
19 Nov 2026); pengguna memasang sendiri lewat terminal (perintah usulan di bawah). Sub-tahap 2b dan 2c butuh
ffmpeg. Worker tidak memasang perangkat lunak sistem sendiri. Usulan: pengguna memasang, mis.
`winget install Gyan.FFmpeg` `[perkiraan: nama paket winget]`, lalu membuka terminal baru dan mengecek
`ffmpeg -version`. Alternatif tanpa pemasangan sistem: paket npm berisi biner ffmpeg (mis. `ffmpeg-static`
`[perkiraan]`; periksa lisensi biner yang dibawa sebelum dipakai). Jalur kerja yang tidak butuh ffmpeg: 2a, 2b-2 (hanya mengunduh teks daftar putar), 2d, 3a,
3c, dan bagian sintetis 3b.
- Bun 1.4.4 (`bun --version`), Node v22.18.0 (`node --version`): ada, jadi cadangan "proses Node" bisa langsung diuji.
- Python: hanya 3.14 (`py -0p`). `.venv`: ultralytics 8.4.210, torch 2.15.0+cpu `[dibaca: CLAUDE.md]`. Ketersediaan
wheel `onnx`/`onnxruntime` untuk Python 3.14 `[perkiraan: belum tentu ada]`.
- Bobot `yolo26s.pt` dan `yolo26n.pt` ada di root proyek `[dibaca: listing]`.
- Hasil acuan Python: `asset/hasil_antrean/` (`summary.json`, `events.csv`, `per_interval.csv`): yolo26s, conf 0,1,
imgsz 960, stride 3, `bytetrack_padat.yaml`, 600 frame, 4,11 FPS pemrosesan, garis "timur" masuk 8 (motor), keluar 0,
antrean rata-rata 91,53%, maks 100% `[dibaca: summary.json]`. Juga `asset/hasil_config/yolo26s/` dan
`asset/hasil_banding/yolo26s/` (belum dibaca isinya; pilih yang parameternya identik di 3e).
- `urlcctv.csv` (root proyek, disediakan pengguna) `[dibaca: diperiksa orkestrator 19 Nov 2026, hanya statistik]`:
2.608 kamera; kolom: kelompok, lokasi, no, id, nama, format, keterangan, url. Format: 2.458 HLS, 134 FLV, 16 MJPEG.
Kelompok: 2.040 kota, 568 tol. Lokasi terbanyak: Nganjuk 289, Malang 199, Surabaya 141, Surakarta 134,
Yogyakarta 133. TIDAK ada kolom koordinat (hanya 1 nama berisi kode plus code). Nama berisi kata persimpangan
(simpang, perempatan, pertigaan, persimpangan, bundaran, lampu): 535 kamera, 521 di antaranya HLS; terbanyak Nganjuk
93, Yogyakarta 81, Magelang 38, Bukittinggi 29, Gresik 23, Banjarmasin 21. Tidak ada URL berisi kredensial/token
(0 dari 2.608). Berkas ini BUKAN untuk dipublikasikan atau dikomit; URL tidak disalin ke plan, log, atau tes.
- `dashboard/storage/` sudah di `.gitignore`: tempat bobot ONNX, HLS uji, dan frame mentah (tidak pernah ikut
repositori atau dibagikan). `dashboard/tools/` belum ada.
- Struktur server makuro yang dipakai `[dibaca: listing server/]`: `server/db/schema.app.ts` (tabel `post`,
`app_setting`, `izin_masuk`; skema SQLite), `server/api/app.ts`, `server/guard.ts`, `tests/` di root dashboard.

## Struktur berkas yang diusulkan (mengikuti pola makuro: logika di `server/`, tes di `tests/` meniru `server/`)

```
dashboard/
  tools/python/            ekspor ONNX + fixture (hanya-baca ke asset/), README.md singkat
  tools/deteksi-uji.ts     CLI: jalankan satu sumber, cetak ringkasan (tanpa CSV panjang)
  tools/pilih-cctv.ts      2b-2: pemilih CCTV dari urlcctv.csv (hasil: storage/cctv-pilihan.json, tanpa URL)
  tools/hls-uji.ps1        (atau .ts) buat HLS uji dari asset\clip_60s.mp4
  server/lalin/            logika murni (tanpa Bun/Node API)
    geometri.ts            side, seg_t, sign, titik-dalam-poligon, pembulatan gaya Python
    konfig.ts              KonfigKamera (TypeBox), impor/ekspor asset/config.json <-> normalisasi
    mesin.ts               TrafficCounter versi TS (garis, zona, menunggu, ringkasan)
    antrean.ts             QueueMeter versi TS (blur, selisih, morfologi, pita)
    citra.ts               blur Gaussian 5x5, fillPoly, buka morfologi 3x3 (murni TS)
    bytetrack/             kalman.ts, hungarian.ts, bytetrack.ts
  server/sumber/           SumberVideo: antarmuka, ffmpeg.ts, berkas.ts, hls.ts
  server/deteksi/          kontrak.ts (TypeBox), onnx.ts, praolah.ts, pascaolah.ts, pekerja.ts, pengelola.ts
  server/db/schema.app.ts  + tabel sampel_lalin, agregat_lalin_menit (migrasi drizzle baru)
  tests/lalin/ tests/sumber/ tests/deteksi/ tests/fixtures/lalin/   (fixture kecil JSON saja)
  storage/model/  storage/hls-uji/  storage/fixture-mentah/          (di-ignore git)
```

Letak final boleh disesuaikan worker setelah membaca `tsconfig.json` (alias `@server`), asal logika murni tetap
terpisah dari pekerja.

## Kontrak pesan pekerja deteksi &lt;-&gt; server (TypeBox, ringkas)

Bentuk sama untuk worker thread Bun maupun cadangan proses Node (lewat JSON di WebSocket/IPC lokal).

```ts
// server -> pekerja
Mulai   { t: 'mulai'; kameraId: string; sumber: { jenis: 'berkas'|'hls'; lokasi: string };
          konfig: KonfigKamera; fpsDeteksi: number; fpsAntrean: number }
Berhenti { t: 'berhenti'; kameraId: string }
MuatUlang { t: 'muatUlang'; kameraId: string; konfig: KonfigKamera }
// pekerja -> server
Siap    { t: 'siap'; model: string; ukuranMasukan: [number, number]; versiOrt: string }
Status  { t: 'status'; kameraId: string; keadaan: 'menyambung'|'berjalan'|'putus'|'berhenti';
          fpsDeteksi: number; fpsEfektif: number; tertinggalMs: number; pesan?: string }
Hasil   { t: 'hasil'; kameraId: string; seq: number; pts: number; waktuProgram?: string;
          ukuran: [number, number];
          kotak: { id: number; kotak: [number, number, number, number]; kelas: string; skor: number }[];
          kaki: { kakiId: string; jumlahZona: Record<string, number>; menunggu: number;
                  antreanPersen?: number; okupansiLatar?: number;
                  lintas: { garisId: string; arah: 'masuk'|'keluar'; kelas: string; trackId: number }[] }[] }
Galat   { t: 'galat'; kameraId?: string; kode: string; pesan: string }
```

Catatan: `pts` = cap waktu sumber (detik) untuk sinkron overlay di Tahap 4; `waktuProgram` hanya bila HLS membawa
`EXT-X-PROGRAM-DATE-TIME` `[perkiraan]`. URL sumber (bisa berisi kredensial) hanya lewat pesan `mulai`, tidak pernah
dicatat di log atau dikirim ke browser. `kotak` ke browser baru dipakai di Tahap 4 (dan tidak disimpan di SQLite).

## Data di SQLite (ringkas, tanpa video, tanpa kotak)

- `sampel_lalin`: `id`, `kamera_id`, `kaki_id`, `ts` (ms epoch), `antrean_persen`, `okupansi_latar`, `jumlah_zona`
(JSON per kelas), `menunggu`, `masuk_delta`, `keluar_delta`, `fps_deteksi`. Indeks `(kamera_id, ts)`. Ditulis
1 baris per kaki per detik, dikelompokkan satu transaksi per detik.
- `agregat_lalin_menit`: kunci `(kamera_id, kaki_id, menit)`; antrean rata-rata/maks, masuk, keluar, menunggu
rata-rata, jumlah sampel.
- Retensi usulan (mengikuti Pertanyaan 7 plan induk): sampel 7 hari, agregat 1 tahun. Pembersihan oleh timer kecil
milik pekerja/pengelola (bukan fitur retensi makuro yang dimatikan), sekali per jam. Perkiraan ukuran: 86.400 baris
per kaki per hari x 7 hari ≈ 600 ribu baris per kaki `[perkiraan: puluhan MB]`; diukur di 3d.
- Satuan: antrean = persen pita, bukan meter; tidak membedakan diam dan bergerak. Jumlah = jumlah kotak terdeteksi,
bukan akurasi.

## Sub-tahap dan ketergantungan

Satu sub-tahap = satu brief worker. Waktu = perkiraan KASAR hari kerja worker (belum termasuk waktu tunggu
pengguna); jalur kritis lebih pendek dari jumlahnya karena ada yang paralel.


| Kode | Isi                                                                 | Bergantung pada                           | Paralel dengan       | Perkiraan                                    |
| ---- | ------------------------------------------------------------------- | ----------------------------------------- | -------------------- | -------------------------------------------- |
| 2a   | Ekspor YOLO26s ke ONNX (Python)                                     | -                                         | 2b, 2d, 3a, 3b, 3c   | 0,5-1 (sampai 2 bila Python 3.14 bermasalah) |
| 2b   | Sumber video: antarmuka, adapter berkas + HLS lewat ffmpeg, HLS uji | ffmpeg terpasang                          | 2a, 2d, 3a, 3b, 3c   | 1-2                                          |
| 2b-2 | Pemilih CCTV dari `urlcctv.csv` (daftar pendek, hanya daftar putar) | - (tidak butuh ffmpeg)                    | semua                | 0,5-1                                        |
| 2c   | SPIKE go/no-go onnxruntime-node di Bun                              | 2a, 2b (2b-2 untuk uji CCTV live)         | 2d, 3a, 3b, 3c       | 1,5-3                                        |
| 2d   | ByteTrack TypeScript                                                | -                                         | semua kecuali 3d, 3e | 2-3                                          |
| 3a   | Logika murni: geometri, konfigurasi, zona, garis, menunggu          | -                                         | 2a-2d, 3b, 3c        | 1,5-2,5                                      |
| 3b   | Antrean piksel (blur, selisih, morfologi, pita)                     | - (sintetis); 3c untuk uji kesetaraan     | 2a-2d, 3a            | 2-3                                          |
| 3c   | Skrip fixture Python hanya-baca (`tools/python/`)                   | jawaban Pertanyaan 4                      | 2a-2d, 3a, 3b        | 1-1,5                                        |
| 3d   | (DITUNDA 20 Nov) Perekat: pekerja + pelacak + mesin + sampel SQLite + CLI | 2c = GO, 2d, 3a, 3b                 | -                    | 1,5-2,5                                      |
| 3e   | (DITUNDA 20 Nov) Uji kesetaraan Tingkat 1-3 + catatan hasil         | 3a, 3b, 3c (Tingkat 1, 3); 3d (Tingkat 2) | -                    | 1,5-2,5                                      |


Jumlah kerja ≈ 12-21 hari-pekerja, ditambah 2b-2 ≈ 0,5-1 (tidak butuh ffmpeg). Jalur kritis (2a/2b -&gt; 2c -&gt; 3d -&gt; 3e) ≈ 7-12 hari. Banding dengan plan induk:
Tahap 2 (5-9) + Tahap 3 (4-7) = 9-16. Semua `[perkiraan]`, bukan janji.

Urutan pelaksanaan:

- **Gelombang 1 (paralel)**: 2a, 2b, 2b-2, 2d, 3a, 3b, 3c. Tidak ada berkas bersama (folder berbeda); satu-satunya berkas
bersama `package.json`/`bun.lock` tidak disentuh di gelombang ini (onnxruntime-node baru ditambah di 2c). Disarankan
maksimal 3 worker sekaligus agar tinjauan hasil tetap bisa dikejar: mis. {2a, 2b, 3a} lalu {2d, 3b, 3c}. 2b
menunggu ffmpeg terpasang; bila belum, kerjakan yang lain dulu.
- **Titik berhenti 1**: setelah 2c. Ringkasan go/no-go ke pengguna (angka FPS, memori, stabilitas). Tanpa jawaban GO
atau pilihan cadangan, 3d tidak dimulai.
- **Gelombang 2**: 3d lalu 3e (3e Tingkat 1 dan 3 sebenarnya bisa mulai begitu 3a, 3b, 3c selesai, sebelum 3d).
- **Titik berhenti 2**: setelah 3e. Ringkasan kesetaraan + status lisensi ke pengguna.

### 2a. Ekspor YOLO26s ke ONNX

- Skrip `dashboard/tools/python/ekspor_onnx.py` (memakai ultralytics, sekali jalan) + `README.md`: perintah, versi paket,
checksum sha256 berkas ONNX, waktu ekspor. Perintah dasar `[perkiraan]`:
`.\.venv\Scripts\python.exe dashboard\tools\python\ekspor_onnx.py --model yolo26s.pt --imgsz 448 960`.
- Ukuran masukan: Python sekarang memakai `imgsz=960` pada video 1280x574, yang di Ultralytics biasanya menjadi
persegi panjang 448x960 (574*0,75 = 430, dibulatkan ke kelipatan 32) `[perkiraan]`. Plan induk menyebut 576x960.
Ekspor KEDUANYA (448x960 dan 576x960, `dynamic=False`, `half=False`); 2c mengukur kecepatan keduanya, 3e memakai
yang hasil kotaknya paling dekat dengan Python. Bentuk keluaran DIBACA dari berkas ONNX (nama masukan/keluaran,
bentuk; YOLO26 end-to-end diperkirakan `[1, 300, 6]`: x1,y1,x2,y2,skor,kelas `[perkiraan]`), lalu dicatat di README;
pascaolah ditulis sesuai bentuk yang terbaca, bukan perkiraan.
- Verifikasi: jalankan model ONNX dengan `onnxruntime` Python pada 1-2 frame dari `asset\clip_60s.mp4` dan
bandingkan jumlah kotak (conf 0,1, kelas COCO 2,3,5,7) dengan keluaran `.pt` pada frame yang sama; catat selisih.
Tanpa membuka video ke percakapan.
- Keluaran: `dashboard/storage/model/*.onnx` (tidak masuk repositori). Bila ekspor gagal di Python 3.14: laporkan
galat persis, lalu usulkan venv Python 3.12 terpisah (butuh izin memasang Python).

### 2b. Sumber video (berkas + HLS lewat ffmpeg)

- Antarmuka `SumberVideo` (`buka()`, `bingkai(): AsyncIterable<FrameMentah>`, `tutup()`, `info`) mengikuti plan
induk. `FrameMentah` = `{ pts, lebar, tinggi, data: Uint8Array (rgb24 atau bgr24, tetapkan satu), seq }`.
- ffmpeg sebagai proses anak, keluaran `rawvideo` ke pipa. Batas FPS pada adapter (berkas: ambil tiap frame ke-3,
meniru `--vid-stride 3`; HLS: batas waktu). Sambung ulang dengan jeda bertahap berbatas; status
menyambung/berjalan/putus. Kebijakan lambat: bila pekerja tertinggal, buang frame lama dan proses yang terbaru,
hitung `tertinggalMs` (Pertanyaan 8).
- Kredensial URL tidak dicatat di log (sembunyikan di pesan galat).
- Pembuat HLS uji (`dashboard/tools/hls-uji.*`). Tetap dipakai walau kini ada CCTV live (2b-2), karena uji kesetaraan
dengan Python butuh video yang SAMA dengan yang dipakai Python; CCTV live tidak punya pembanding Python. Perintah
dasar `[perkiraan]`:
`ffmpeg -re -stream_loop -1 -i asset\clip_60s.mp4 -c:v libx264 -preset veryfast -g 60 -an -f hls -hls_time 2 -hls_list_size 6 -hls_flags delete_segments+program_date_time dashboard\storage\hls-uji\index.m3u8`.
Disajikan lewat server statis kecil (Bun.serve di `tools/`, port bebas, hanya localhost). `-re` agar laju seperti
kamera; tanpa `-re` untuk uji cepat. Catatan: HLS buatan ini TIDAK menggantikan uji pada CCTV nyata (latensi,
autentikasi, basis waktu tetap belum diketahui).
- Tes `bun test`: adapter dengan sumber palsu (urutan frame, stride, sambung ulang, batas FPS, kredensial tersembunyi).
Uji nyata (dilewati otomatis bila `ffmpeg` tidak ada): baca `clip_60s.mp4` dan HLS uji, hitung jumlah frame dan
ukuran 1280x574.

### 2b-2. Pemilih CCTV dari `urlcctv.csv` (baru, dari jawaban P2 dan P10)

Latar: pengguna menyediakan `urlcctv.csv` (root proyek; statistik di "Prasyarat") dan meminta memilih beberapa kamera
di persimpangan TANPA melihat videonya. Berkas tidak punya kolom koordinat, jadi pemilihan memakai kata pada kolom
`nama` (dan `keterangan`).

- Skrip TypeScript/Bun kecil `dashboard/tools/pilih-cctv.ts` (letak boleh dipindah worker ke `server/deteksi/` bila
lebih cocok). Jalur CSV lewat argumen/env (mis. `DETEKSI_DAFTAR_CCTV`, nilai contoh saja di `.env.example`).
- Langkah: (1) baca CSV (tangani tanda kutip/koma); (2) saring `format = HLS` dan nama berisi kata persimpangan (simpang,
perempatan, pertigaan, persimpangan, bundaran, lampu; tanpa membedakan huruf besar/kecil); (3) ambil sampel beberapa
kamera dari lokasi BERBEDA (usulan 3-5 kamera, round-robin per lokasi, seed tetap agar hasil bisa diulang);
(4) periksa apakah daftar putar `.m3u8` menjawab dengan mengunduh HANYA berkas teks daftar putar (tidak mengunduh
segmen video, tidak membuka stream, tidak menonton): batas waktu pendek, batas ukuran respons, 1 permintaan per kamera
per percobaan, jeda antar permintaan, User-Agent generik; (5) tulis daftar pendek ke
`dashboard/storage/cctv-pilihan.json` (di-ignore git): `id`, `lokasi`, `nama`, status hidup/mati, dan hanya fakta
teks dari daftar putar (master atau media, `EXT-X-TARGETDURATION`, jumlah segmen, ada/tidak
`EXT-X-PROGRAM-DATE-TIME`, `RESOLUTION` bila master). TANPA URL lengkap di berkas hasil, di log, dan di pesan galat
(URL tetap hanya di CSV lokal; di log tampilkan `id` saja).
- CSV bukan untuk dipublikasikan atau dikomit: pastikan tidak ada salinannya di dalam `dashboard/` yang terlacak git;
tes tidak boleh memakai CSV asli (pakai CSV sintetis kecil dan `fetch` palsu).
- Tes `bun test`: penyaringan kata/format, sampel beda lokasi dan seed, penguraian daftar putar (master, media, rusak,
bukan `#EXTM3U`), status mati (batas waktu, 4xx/5xx), URL tidak muncul di keluaran/log/galat.
- Catatan jujur: nama berisi "simpang" belum menjamin sudut pandang kamera cocok untuk mengukur antrean (zona, garis
berhenti). Memilih kamera terbaik dan menggambar zona di editor tetap butuh melihat 1-2 frame kecil (aturan proyek:
maksimal 3 frame dikecilkan); itu keputusan pengguna dan hanya untuk kamera terpilih, bukan bagian skrip ini.

### 2c. SPIKE go/no-go `onnxruntime-node` di Bun

Tujuan: jawaban ya/tidak berdasarkan angka. Hanya kode minimum untuk mengukur (`dashboard/tools/spike-ort/`,
boleh dihapus setelahnya); pekerja sungguhan ditulis di 3d.

1. Pasang `onnxruntime-node` di `dashboard/` `[perkiraan: paket addon native, butuh biner platform win32-x64]`.
Langkah 1a: di thread utama Bun, muat model, jalankan 1 frame. Langkah 1b: di `Worker` Bun (worker thread). Langkah
1c (cadangan, bila 1a/1b gagal atau tidak memenuhi kriteria): skrip yang sama sebagai proses Node (Node v22.18.0 ada)
dengan pesan JSON lewat stdin/stdout atau WebSocket lokal.
2. Pipa: `2b` (ffmpeg, rgb24) -&gt; letterbox -&gt; tensor float32 NCHW (0..1) -&gt; `session.run` -&gt; pascaolah (conf 0,1,
kelas 2/3/5/7, kembalikan ke koordinat asli). Tanpa pelacak dan tanpa logika zona (diukur terpisah supaya jelas
sumber lambatnya).
3. Ukur pada `asset\clip_60s.mp4`, stride 3 (600 frame), untuk 448x960 dan 576x960 (yolo26s), sekali juga yolo26n
sebagai pembanding batas bawah. Atur `intraOpNumThreads` (mis. jumlah inti fisik, lalu variasi) dan catat
pengaruhnya. Laporkan: FPS inferensi saja, FPS ujung ke ujung (decode + pra + infer + pasca), waktu per tahap,
RSS awal/puncak/akhir, jumlah inti dan tipe CPU mesin (`Get-CimInstance`, perintah polos).
4. Uji ketahanan: putar `clip_60s.mp4` berulang (`-stream_loop`) atau HLS uji selama 10 menit pada FPS bebas. Catat
galat, penyimpangan memori (cek pertumbuhan RSS tiap menit; mungkin perlu `session.release()` / dispose tensor
`[perkiraan]`), dan apakah worker terminasi bersih saat `terminate()`.
5. Uji kebenaran: jumlah kotak per frame (rata-rata dan 20 frame pertama) vs Python pada frame yang sama (dari 2a);
pasangan kotak IoU >= 0,9 pada kotak berskor tinggi.

**Uji HLS pada CCTV live (baru, setelah 2b-2)**: uji latensi, sinkron, dan autentikasi HLS kini bisa dilakukan lebih awal
pada kamera dari `cctv-pilihan.json`, tidak menunggu HLS nyata di Tahap 4, dan tetap tanpa menonton video. Diukur dari
sisi waktu saja: header respons (`Date`, `Last-Modified`), `EXT-X-TARGETDURATION` dan durasi segmen, selisih antara
`EXT-X-PROGRAM-DATE-TIME` (bila ada) dan jam komputer, kecepatan daftar putar bertambah, apakah ada autentikasi/token
yang kedaluwarsa, perilaku saat putus-sambung. Kamera live TIDAK punya pembanding Python, jadi hasilnya hanya untuk
latensi/stabilitas/FPS ujung ke ujung, bukan kesetaraan atau akurasi. Menyambungkan ffmpeg ke stream live untuk mengukur
FPS ujung ke ujung (frame dibuang setelah diproses, tidak disimpan, tidak ditampilkan) menunggu persetujuan pengguna
secara eksplisit; sebelum itu, ukur hanya lewat daftar putar. Uji kesetaraan tetap memakai HLS buatan dari
`asset\clip_60s.mp4`.

**Hipotesis kecepatan (BUKAN janji)**: yolo26s di PyTorch CPU sekitar 4 FPS pada proyek ini `[dibaca: CLAUDE.md; summary.json 4,11 FPS, termasuk pelacak dan gambar anotasi]`. Hipotesis: ONNX Runtime CPU sama atau sedikit lebih
cepat untuk inferensi saja, sehingga 4-8 FPS ujung ke ujung `[perkiraan]`; 10 FPS (yang dibutuhkan stride 3 pada 30 fps)
kemungkinan TIDAK tercapai di mesin ini. Karena itu kriteria memakai target 5 FPS (default Pertanyaan 14 plan induk),
bukan 10.

**Kriteria (diukur pada mesin pengembangan ini, Windows 11, CPU saja; hasil di server target ditambahkan bila ada)**:


| Hasil         | Syarat (SEMUA harus terpenuhi)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GO penuh      | (1) `onnxruntime-node` memuat dan menjalankan model di Bun (worker thread) tanpa crash, tanpa patch di `node_modules`; (2) FPS ujung ke ujung >= 5 pada `clip_60s.mp4` stride 3 untuk SATU kamera, ukuran masukan yang dipilih; (3) uji 10 menit tanpa crash/hang, tidak ada frame macet > 5 detik, RSS puncak < 2 GB dan kenaikan RSS dari menit ke-2 sampai ke-10 < 15% (tanpa tren naik terus); (4) rata-rata kotak per frame dalam +-15% dari Python dan kotak berskor tinggi cocok (IoU >= 0,9); (5) `worker.terminate()` bersih (proses berhenti, tanpa berkas terkunci) |
| GO bersyarat  | Semua kriteria di atas KECUALI FPS ujung ke ujung antara 2 dan 5. Lanjut hanya dengan FPS deteksi diturunkan dan ditulis jujur di UI (FPS efektif); keputusan pengguna di titik berhenti 1 (Pertanyaan 9)                                                                                                                                                                                                                                                                                                                                                                      |
| Cadangan Node | Di Bun gagal pada (1), (3), atau (5), TETAPI proses Node memenuhi syarat GO penuh/bersyarat. Pekerja = proses Node terpisah (TypeScript), kontrak pesan sama; waktu 3d + sekitar 0,5-1 hari untuk IPC dan pengelolaan proses                                                                                                                                                                                                                                                                                                                                                   |
| NO-GO         | Gagal di Bun DAN di Node (crash, addon tidak memuat, kebocoran memori tak teratasi), ATAU FPS ujung ke ujung < 2 di jalur terbaik. Berhenti; kembali ke pengguna dengan opsi (model lebih kecil `yolo26n` yang hampir tidak mendeteksi motor, runtime lain, atau kamera diproses lebih jarang). Tidak ada kode lanjutan                                                                                                                                                                                                                                                        |


Keluaran: tabel angka di bagian "Hasil" plan ini; kode spike disimpan (dihapus hanya atas izin pengguna).

### 2d. ByteTrack TypeScript

- `server/lalin/bytetrack/`: filter Kalman 8 keadaan (x, y, rasio, tinggi + kecepatan), asosiasi IoU dua tahap
(deteksi skor tinggi, lalu skor rendah ke track yang belum cocok), penugasan linear (Hungarian/Jonker-Volgenant),
daur hidup track (baru, aktif, hilang, dihapus). Mengacu pada algoritma ByteTrack asli `[perkiraan: lisensi MIT]`;
TIDAK menyalin kode Ultralytics.
- Parameter dari `asset/bytetrack_padat.yaml` `[dibaca: berkas]`: `track_high_thresh 0.1`, `track_low_thresh 0.05`,
`new_track_thresh 0.1`, `track_buffer 30`, `match_thresh 0.9`, `fuse_score false`. `track_buffer` pada Ultralytics
diskalakan dengan frame rate (`frame_rate`/30) `[perkiraan]`; worker memeriksa perilaku di 3e dan menulis aturan
yang dipakai.
- Tes sintetis: satu objek lurus, dua objek berpapasan, objek hilang < buffer lalu kembali (ID tetap), lebih lama
dari buffer (ID baru), deteksi skor rendah memperpanjang track, tidak ada ID ganda dalam satu frame.
- ID track TIDAK akan identik dengan Ultralytics; yang dibandingkan adalah hitungan (3e Tingkat 2).

### 3a. Logika murni: geometri, konfigurasi, zona, garis, menunggu

Acuan: `asset/yolo_traffic.py` (`side` baris 32, `seg_t` 36, `sign` 41, `TrafficCounter` 99-288) dan `asset/config.json`
`[dibaca sebagian; worker membaca TrafficCounter penuh]`. Perilaku wajib sama (dari plan induk):

- Titik acuan = tengah-bawah kotak (`anchor=bottom`) atau tengah. Garis: tanda produk silang, titik tepat di garis
ditunda, sisi terakhir per (garis, track), titik potong harus pada segmen (t di 0..1), tiap (garis, track) dihitung
sekali, arah terhadap sisi `from`. Zona: titik dalam poligon (tepi termasuk). Menunggu: riwayat
`max(2, round(fps_efektif x 1,5))` frame, jarak titik pertama-terakhir < `0,004 x diagonal`. Pembersihan track lama
tiap 300 frame (&gt; 150 frame tak terlihat).
- `round` Python membulatkan setengah ke genap; sediakan fungsi `bulatPython()` dan pakai di semua tempat yang
membulatkan di sisi Python.
- `KonfigKamera` (TypeBox; bentuk dari plan induk bagian "Model data penanda") + impor `asset/config.json` -&gt;
normalisasi 0..1 dan balik ke piksel: hasil harus sama persis (Tingkat 3). Konfigurasi contoh disalin sebagai
fixture `tests/fixtures/lalin/config.json` (tes tidak membaca `asset/` saat jalan).
- Pemetaan istilah masuk/keluar mengikuti plan induk (Pertanyaan 13); label arah di kode Python
(`direction = "masuk"` bila dari sisi `from`) dipertahankan apa adanya dan dikonfirmasi lewat `events.csv`.
- PCU: dihitung seperti Python tetapi tidak diekspos (bobot placeholder).
- Tes: port tes sintetis `asset/tests/test_counter.py` yang relevan ke `bun test` (isi dibaca worker), ditambah kasus tepi
(titik di garis, di tepi poligon, pelacak hilang di tengah).

### 3b. Antrean piksel

Acuan: `QueueMeter` (`asset/yolo_traffic.py` baris 45-98). Zona dibagi 20 pita sejajar garis henti; frame dan latar
di-blur Gaussian 5x5, selisih absolut maksimum antar kanal > 30 jadi piksel depan, buka morfologi 3x3, pita terisi bila
fraksi depan >= 0,3, antrean = pita terisi berturut-turut dari garis henti dengan celah sampai 2 pita kosong; keluaran
persen = 100 x pita / 20, plus okupansi latar.

- Implementasi murni TypeScript (`citra.ts`): Gaussian 5x5 dengan sigma dan penanganan tepi SAMA dengan OpenCV
(`GaussianBlur` dengan sigma 0 menurunkan sigma dari ukuran kernel; tepi `BORDER_REFLECT_101`) `[perkiraan: worker mencocokkan dengan membaca kode` QueueMeter `dan mengujinya]`; `fillPoly` (aturan isi tepi); `MORPH_OPEN` 3x3.
Pustaka citra tambahan (mis. `sharp`) hanya dipakai bila perlu, dengan alasan, karena menambah biner native.
- Latar (`latar.png`): dimuat dari berkas oleh pemuat tersendiri (butuh dekoder PNG; ffmpeg dapat mengubah ke raw);
fixture raw kecil untuk tes, bukan PNG di dalam tes murni.
- Pengukuran waktu per frame antrean pada 1280x574 (target usulan &lt;= 30 ms per frame; bila lebih lambat, antrean
dihitung pada resolusi yang diturunkan dan itu dicatat sebagai selisih dari Python).
- Tes sintetis: latar sama = 0 pita; blok depan di dekat garis henti = pita sesuai; celah 2 pita masih tersambung;
celah 3 memutus; okupansi.

### 3c. Skrip fixture Python hanya-baca (butuh izin: Pertanyaan 4)

- `dashboard/tools/python/buat_fixture.py`: mengimpor `TrafficCounter`/`QueueMeter`/`yolo_frames` dari `asset/`
(hanya baca; tidak ada berkas di `asset/` diubah atau ditulis), menjalankan `asset\clip_60s.mp4`, stride 3, yolo26s,
conf 0,1, `bytetrack_padat.yaml`, `asset\config.json`, `asset\latar.png`.
- Keluaran: (a) `tests/fixtures/lalin/deteksi.jsonl` (per frame: `[id, x1,y1,x2,y2, kelas]` hasil pelacak Python, kecil)
dan `keluaran_python.jsonl` (per frame: jumlah per zona per kelas, menunggu, antrean %, okupansi, peristiwa lintas);
(b) frame mentah terpilih (20 frame merata, rgb24 mentah) ke `dashboard/storage/fixture-mentah/` (di-ignore git;
± 2,2 MB per frame) bersama antrean Python untuk frame itu. Total fixture yang masuk repositori diusahakan < 5 MB.
- Tidak membuka video ke percakapan dan tidak mencetak CSV panjang. Skrip sendiri diuji ringan (pytest kecil untuk
fungsi tulis; `pytest asset\tests` tidak perlu dijalankan karena `asset/` tidak berubah; tes skrip baru dijalankan).
- Bila Pertanyaan 4 DITOLAK: 3e hanya memakai Tingkat 2 dan 3 terhadap CSV `asset/hasil_*` (kehilangan uji logika
per frame; risiko diterima).

### 3d. Perekat: pekerja, pengelola, sampel SQLite, CLI

Status (20 Nov 2026): minimal selesai lewat K2 (pengelola sesi + pekerja + WebSocket). Sampel antrean SQLite, CLI, dan
pekerja multi-kamera TETAP ditunda.

- `pekerja.ts` (worker thread Bun atau proses Node sesuai hasil 2c): sumber -&gt; praolah -&gt; ONNX -&gt; pascaolah -&gt;
ByteTrack -&gt; `MesinLalin` -&gt; pesan `hasil`/`status`; antrean piksel pada `fpsAntrean` tersendiri.
- `pengelola.ts`: menjalankan pekerja bila `DETEKSI_AKTIF=1` (env baru di `.env.example`, nilai contoh saja), menyimpan
sampel (1 per kaki per detik) dan agregat menit ke SQLite, pembersihan retensi, menahan status terakhir di memori
(untuk Tahap 4), sambung ulang pekerja yang mati dengan jeda bertahap.
- Migrasi Drizzle baru (`bun run db:generate` seperti Tahap 1), skema di `schema.app.ts`.
- `tools/deteksi-uji.ts`: jalankan satu sumber N detik, cetak satu blok ringkasan (FPS, jumlah kotak rata-rata, hitungan
garis, antrean rata-rata/maks, memori); tidak mencetak per frame.
- Tidak ada endpoint HTTP/WebSocket baru (Tahap 4). Tidak ada perubahan di `app/`.
- Tes: pengelola dengan pekerja palsu (sampel tertulis, agregat benar, retensi menghapus yang lama, pekerja mati -&gt;
sambung ulang, `DETEKSI_AKTIF=0` tidak menyalakan apa pun); tes lama tetap lulus.

### 3e. Uji kesetaraan bertingkat

Data: `asset\clip_60s.mp4` SAJA, stride 3, `asset\config.json`, `asset\latar.png`. DILARANG memakai bagian uji
`videoCoba.mp4` (880,8-1258,2 detik) maupun menyetel apa pun terhadapnya. Toleransi di bawah = USULAN (Pertanyaan 5).


| Tingkat                        | Apa yang dibandingkan                                                                      | Syarat lulus                                                                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1a: logika murni               | Deteksi Python per frame (fixture) -&gt; `mesin.ts`                                        | hitungan masuk/keluar per garis dan kelas SAMA persis; jumlah per zona dan menunggu per frame SAMA persis                                            |
| 1b: antrean piksel, frame sama | 20 frame mentah yang sama -&gt; `antrean.ts` vs Python                                     | antrean % dalam +-1 pita (5 poin persen) pada >= 95% frame; selisih pita maks dicatat                                                                |
| 1c: antrean + decode ffmpeg    | 600 frame dari ffmpeg -&gt; `antrean.ts` vs Python (OpenCV decode)                         | rata-rata 60 detik dalam +-2 poin persen; selisih decode (rata-rata selisih absolut piksel) dicatat                                                  |
| 2: ujung ke ujung              | ONNX + ByteTrack TS + mesin vs `asset/hasil_*` (yolo26s, conf 0,1, `bytetrack_padat.yaml`) | hitungan masuk/keluar dalam +-10% atau +-2 kendaraan; jumlah rata-rata di zona dalam +-15%; antrean rata-rata dalam +-2 poin. ID track tidak dinilai |
| 3: konfigurasi                 | `config.json` -&gt; normalisasi -&gt; piksel                                               | sama persis                                                                                                                                          |


Catatan: Tingkat 1a ("logika murni") memberi Python dan TypeScript daftar kotak yang SAMA persis, jadi bila hasil beda,
salahnya di penerjemahan kode, bukan di deteksi. CCTV live (2b-2) tidak dipakai di 3e karena tidak punya pembanding
Python; 3e tetap hanya `clip_60s.mp4` dan HLS buatan darinya.

Bila tidak lulus: catat selisih jujur, cari penyebab (blur, pembulatan, pelacak, decode), perbaiki hanya yang
benar-benar bug di sisi TS. Toleransi TIDAK dilonggarkan diam-diam; pelonggaran adalah keputusan pengguna.
Catatan: untuk garis "timur" hasil acuan hanya 8 kendaraan masuk dan 0 keluar, jadi ±2 kendaraan adalah selisih besar
secara relatif; laporkan angka mentahnya, bukan hanya persen. Tidak ada `ground_truth.csv`, jadi TIDAK ada klaim akurasi:
yang dinilai hanya kesetaraan dengan Python. Frame visual bila perlu: maksimal 3 frame, dikecilkan.

## File terdampak

- Baru: `plan/2026-11-19-dashboard-deteksi.md` (ini).
- Baru di `dashboard/`: `tools/python/*`, `tools/deteksi-uji.ts`, `tools/pilih-cctv.ts`, `storage/cctv-pilihan.json`
(di-ignore git), `tools/hls-uji.*`, `tools/spike-ort/` (sementara),
`server/lalin/**`, `server/sumber/**`, `server/deteksi/**`, `tests/lalin/**`, `tests/sumber/**`,
`tests/deteksi/**`, `tests/fixtures/lalin/**`, migrasi SQLite baru di `server/db/migrations/`.
- Diubah di `dashboard/`: `server/db/schema.app.ts` (tabel baru), `package.json` + `bun.lock` (hanya di 2c:
`onnxruntime-node`; paket lain hanya bila diperlukan dan dijelaskan), `.env.example` (`DETEKSI_AKTIF`,
`DETEKSI_SUMBER`, `DETEKSI_MODEL`, tanpa nilai nyata), `README.md` dashboard (bagian "Deteksi": prasyarat ffmpeg,
cara ekspor ONNX, cara menjalankan, batasan, lisensi), satu baris rujukan di `plan/2026-11-19-ui-dashboard.md`
bagian Hasil.
- Dibaca saja: `urlcctv.csv` (root; hanya oleh skrip pemilih, tidak dikomit, URL tidak disalin), `asset/yolo_traffic.py`, `asset/config.json`, `asset/bytetrack_padat.yaml`, `asset/latar.png`,
`asset/clip_60s.mp4`, `asset/hasil_*`.
- TIDAK diubah: `asset/**`, `sumo/**`, `CLAUDE.md`, `dashboard/app/**` (UI), `dashboard/.env` (tidak dibaca),
fitur makuro yang dimatikan. Bobot `.pt`/`.onnx` tidak di-commit atau disalin ke luar `dashboard/storage/`.

## Cara verifikasi

- `bun test --cwd dashboard tests` (484 lulus, 18 skip pada awal plan ini; semua tes lama harus tetap lulus), ditambah
tes baru per sub-tahap. `bun run typecheck` dan `bun run lint` bersih.
- Tes yang butuh ffmpeg/model/`clip_60s.mp4` dilewati otomatis (dengan pesan) bila tidak ada, supaya `bun test`
tetap hijau di mesin tanpa itu; hasil uji nyata dicatat di "Hasil".
- Spike 2c: tabel angka sesuai kriteria go/no-go.
- Kesetaraan 3e: tabel Tingkat 1-3 terhadap Python di atas, data `asset\clip_60s.mp4` saja.
- Uji pipeline nyata: `bun tools/deteksi-uji.ts` dengan `clip_60s.mp4`, lalu dengan HLS uji; pemeriksaan visual hanya bila
perlu, maksimal 3 frame kecil; tidak membuka video ke percakapan, tidak mencetak CSV/log panjang.
- Angka "jumlah kendaraan" = jumlah kotak terdeteksi, BUKAN akurasi. Yolo26s hanya mendeteksi sekitar sepertiga
kendaraan di antrean padat `[dibaca: CLAUDE.md]`.
- `pytest asset\tests` tidak dijalankan (asset/ tidak berubah). Skrip Python baru di `dashboard/tools/python/`
diuji dengan pytest kecilnya sendiri.

## Lisensi (AGPL-3.0, keputusan pengguna: ditunda)

Batas yang dipegang plan ini (prototipe internal):

- Bobot `.pt`/`.onnx` hanya di komputer ini (`dashboard/storage/model/`, di-ignore git); tidak dikirim, diunggah,
atau ditaruh di repositori/paket/instalasi pihak lain.
- Skrip ekspor dan fixture memakai ultralytics (AGPL) hanya dijalankan secara internal. Kode TypeScript dashboard tidak
menyalin kode Ultralytics (ByteTrack ditulis dari algoritma). ffmpeg dan `onnxruntime-node` punya lisensi sendiri
`[perkiraan: MIT/LGPL atau GPL tergantung build ffmpeg]`; periksa sebelum didistribusikan.
- Dashboard hanya diakses oleh tim sendiri selama tahap ini.

Titik di mana keputusan lisensi menjadi WAJIB (berhenti dan tanyakan pengguna sebelum melangkah): (1) bobot ONNX atau
dashboard diberikan ke orang/organisasi di luar tim internal; (2) dashboard dipasang di server yang diakses pihak di
luar tim (AGPL punya kewajiban untuk layanan jaringan); (3) demo ke pelanggan/calon pelanggan atau rilis produk;
(4) bobot/model dimasukkan ke paket instalasi atau binary build makuro. Pilihan keputusan ada di Pertanyaan 8 plan
induk (beli lisensi enterprise, terima AGPL, ganti ke model berlisensi longgar, tunda). Ini bukan nasihat hukum.

## Risiko dan batasan (urut dampak)

1. **`onnxruntime-node` di Bun** `[perkiraan]`: addon native + worker thread belum terbukti. Mitigasi: spike 2c,
cadangan proses Node, logika murni terpisah. Bila NO-GO, rancang ulang (keputusan pengguna).
2. **Kecepatan CPU**: yolo26s ±4 FPS (PyTorch CPU); stride 3 pada 30 fps butuh 10 FPS. Hipotesis ONNX sedikit lebih
cepat belum terbukti. Mitigasi: kriteria 5 FPS, FPS deteksi bisa dikonfigurasi, FPS efektif ditampilkan, tidak
berpura-pura real-time, antrean piksel dipisah dari YOLO.
3. **Akurasi deteksi**: hanya sekitar sepertiga kendaraan terdeteksi di antrean padat; model n hampir tidak mendeteksi
motor. Kesetaraan dengan Python tidak memperbaiki ini. Jangan klaim akurasi tanpa `ground_truth.csv`.
4. **Kesetaraan TS vs Python**: blur/morfologi/`fillPoly` OpenCV, pembulatan Python, decode ffmpeg vs OpenCV, ByteTrack
tidak identik. Mitigasi: Tingkat bertahap (1a, 1b, 1c, 2) agar sumber selisih terlihat; selisih dicatat jujur.
5. **ffmpeg belum terpasang** (diperiksa 19 Nov 2026) dan Python 3.14 mungkin tanpa wheel `onnx`: menghambat 2a/2b/2c.
Mitigasi: kerjakan yang tidak bergantung dulu; venv Python 3.12 khusus ekspor bila perlu (butuh izin).
6. **Lisensi** (AGPL, ffmpeg, onnxruntime-node): ditunda; batas dan titik wajib di bagian "Lisensi".
7. **Privasi**: pekerja hanya menghasilkan angka dan kotak (tanpa gambar), tidak ada video disimpan. Tetapi frame mentah
di `storage/fixture-mentah/` adalah video CCTV contoh; tetap lokal, hapus setelah uji, tidak masuk repositori.
Blur privasi untuk tampilan tetap urusan Tahap 4/Pertanyaan 15 plan induk.
8. **HLS nyata berbeda dari HLS uji** (kini bisa diukur lebih awal pada CCTV live terpilih, lihat 2b-2 dan 2c): latensi, autentikasi, basis waktu, putus-sambung belum diketahui. Uji HLS buatan
hanya membuktikan adapter bekerja.
9. **Beban SQLite**: 1 baris per detik per kaki; tulis satu transaksi per detik, ukuran diukur di 3d.
10. **Antrean % hanya persen pita**, tidak membedakan diam/bergerak, sensitif cahaya/latar.
11. **Izin/syarat pemakaian stream CCTV** (CCTV pemerintah daerah dari `urlcctv.csv`) belum dicek. Dipakai hanya untuk
analisis internal prototipe; syarat pemakaian belum diketahui; rekaman tidak disimpan dan tidak didistribusikan
ulang (hanya angka ringkas yang disimpan); `urlcctv.csv` tidak dipublikasikan atau dikomit. Bila akan dipakai di luar
prototipe internal, cek syarat pemilik stream lebih dulu (termasuk titik wajib di bagian "Lisensi").
12. **Pemilihan kamera lewat nama** tidak menjamin sudut pandang cocok (kamera "simpang" bisa terlalu jauh, tanpa
garis henti jelas, atau malam hari). Stream live juga bisa mati/berganti alamat sewaktu-waktu. Mitigasi: 2b-2 memilih
beberapa kamera dari lokasi berbeda dan memeriksa hidup/mati; pemilihan akhir butuh 1-2 frame kecil yang dilihat
pengguna.

## Pertanyaan untuk pengguna

Hanya soal alur/fitur. Bila dikosongkan, usulan bawaan dipakai. Keputusan teknis lain sudah diputuskan penulis plan
(lihat "Keputusan hasil diskusi").

1. **FPS target** untuk prototipe. Usulan: deteksi 5 FPS, antrean piksel 2 FPS; go penuh bila 5 FPS tercapai pada satu  
kamera di mesin pengembangan ini (bukan 10 FPS).  
Jawaban: setuju
Tanggapan: terjawab, dipakai seperti usulan (deteksi 5 FPS, antrean piksel 2 FPS).
2. **Jumlah kamera** untuk prototipe dan uji. Usulan: 1 kamera (video contoh/HLS buatan), struktur disiapkan untuk  
beberapa; spike mengukur satu kamera saja, uji dua kamera serentak baru setelah GO.  
Jawaban: setuju, untuk videonya udah ada di urlcctv.csv tinggal pilih yang di persimpangan aja jangan lihat videonya tapi titik koordinatnya aja
Tanggapan: terjawab. Berkas `urlcctv.csv` sudah diperiksa (hanya statistik, tanpa membuka video): 2.608 kamera, kolom  
kelompok, lokasi, no, id, nama, format, keterangan, url. Format: 2.458 HLS, 134 FLV, 16 MJPEG. Kelompok: 2.040 kota,  
568 tol. Lokasi terbanyak: Nganjuk 289, Malang 199, Surabaya 141, Surakarta 134, Yogyakarta 133. TIDAK ada kolom  
koordinat (hanya 1 nama berisi kode plus code), jadi pemilihan "berdasarkan koordinat" tidak bisa dari berkas ini.  
Sebagai gantinya, persimpangan dipilih dari kata pada kolom nama (simpang, perempatan, pertigaan, persimpangan,  
bundaran, lampu): 535 kamera, 521 di antaranya HLS; terbanyak Nganjuk 93, Yogyakarta 81, Magelang 38, Bukittinggi 29,  
Gresik 23, Banjarmasin 21. Tidak ada URL berisi kredensial/token (0 dari 2.608), tetapi URL tetap hanya di berkas  
lokal. Dibuat langkah baru 2b-2 (pemilih CCTV, hanya mengunduh teks daftar putar). Catatan jujur: nama berisi  
"simpang" belum menjamin sudut pandang cocok; menggambar zona di editor tetap butuh melihat 1-2 frame kecil (maksimal  
3 frame dikecilkan), keputusan Anda dan hanya untuk kamera terpilih. Bila "titik koordinatnya" maksudnya koordinat  
GPS lokasi kamera, tulis di sini; data itu tidak ada di berkas ini. Jawaban: pilih kamera di jogja aja beberapa yang cukup untuk 4 kaki supaya tidak terlalu banyak dulu untuk kamera livenya karena ini masih tahap awal jadi seperti plan awal aja mulai dari 1 kaki dan seterusnya, jika sudah 4 kakaki nanti buat kelompok simpng 4 simpang 3 kayak gitu
3. **Tampilan video di Tahap 4**: HLS langsung di browser dengan overlay disinkronkan cap waktu (opsi B, sesuai plan
induk), atau bingkai gambar dari server (opsi A). Usulan: tetap B; pekerja membawa `pts` (dan waktu program bila  
ada). Opsi A tidak dibangun di Tahap 2 dan 3.  
Jawaban: iya
Tanggapan: terjawab, opsi B (HLS di browser + overlay sesuai cap waktu).
4. **Skrip Python hanya-baca** di `dashboard/tools/python/` yang mengimpor `asset/` (tanpa mengubahnya) untuk membuat
fixture uji kesetaraan. Usulan: izinkan. Bila tidak, 3e hanya Tingkat 2 dan 3 terhadap CSV di `asset/hasil_*`.  
Jawaban: setuju
Tanggapan: terjawab, skrip Python hanya-baca (3c) diizinkan; `asset/` tidak diubah.
5. **Toleransi kesetaraan** (tabel di 3e): logika murni sama persis, antrean +-1 pita, ujung ke ujung +-10% atau +-2  
kendaraan, zona +-15%. Usulan: setuju.  
Jawaban: buat apa logika murni?
Tanggapan: "Logika murni" = bagian program yang hanya berhitung (zona, garis, antrean) tanpa YOLO. Kita memberi
Python dan TypeScript daftar kotak yang SAMA persis, lalu hasilnya harus sama persis. Bila beda, salahnya di
penerjemahan kode, bukan di deteksi. Sesudah itu baru uji ujung ke ujung (dengan YOLO) yang boleh beda sedikit karena
pelacak dan model berbeda. Tanpa langkah ini kita tidak bisa tahu penyebab selisih. Jika tidak ada keberatan, usulan
dianggap disetujui.
6. **Data yang disimpan**: sampel antrean ringkas per detik (antrean %, jumlah per zona per kelas, menunggu, masuk/keluar)  
dan agregat per menit; tanpa video, tanpa kotak. Retensi usulan: sampel 7 hari, agregat 1 tahun. Setuju?  
Jawaban: jelaskan lagi aku belum faham
Tanggapan (angka = PERKIRAAN): dashboard menampilkan grafik antrean beberapa menit terakhir, jadi angka harus
disimpan sebentar. Yang disimpan hanya angka kecil, bukan video dan bukan gambar: tiap detik satu baris (antrean %,
jumlah kendaraan per jenis di zona, jumlah menunggu, masuk/keluar). Satu kamera = 86.400 baris/hari; 7 hari ≈ 600
ribu baris ≈ puluhan MB. Setelah 7 hari baris per detik dihapus otomatis; ringkasan per menit (1.440 baris/hari)
disimpan 1 tahun untuk melihat tren seperti jam sibuk (≈ puluhan MB per tahun per kamera). Pilihan: (a) usulan: 7
hari per detik + 1 tahun per menit (rekomendasi); (b) tidak menyimpan sama sekali: grafik hanya live, hilang saat
server dimulai ulang, tidak ada tren; (c) simpan semuanya tanpa batas: boros ruang. Bila tidak dijawab, (a) dipakai.
Jawaban (setelah penjelasan): \_\_\_\_
7. **Prototipe internal**: setuju bahwa selama tahap ini bobot model hanya di komputer ini, dashboard hanya dipakai tim  
sendiri, dan keputusan lisensi diminta lagi sebelum salah satu titik wajib di bagian "Lisensi" terjadi?  
Jawaban: iyaa
Tanggapan: terjawab, prototipe internal; keputusan lisensi diminta lagi sebelum titik wajib terjadi.
8. **Bila deteksi tidak sanggup mengikuti video** (CPU lambat): usulan: buang frame lama dan selalu proses yang terbaru,  
tampilkan FPS efektif dan keterlambatan; bukan memproses semua frame dengan tertinggal makin jauh.  
Jawaban: setuju
Tanggapan: terjawab, frame lama dibuang dan FPS efektif/keterlambatan ditampilkan.
9. **Bila hasil spike "GO bersyarat"** (2-5 FPS): pilih (a) lanjut dengan FPS deteksi diturunkan dan ditulis jujur di UI  
(usulan), (b) coba model lebih kecil (yolo26n, hampir tidak mendeteksi motor), (c) berhenti dan bahas ulang.  
Jawaban: pakai model ultarlythic karena di sana mereka udah bisa untuk mendeteksi itu
Tanggapan: dibaca sebagai opsi (a): tetap memakai model Ultralytics yolo26s (yang sudah dipakai); bila hasil spike
"GO bersyarat", FPS deteksi diturunkan dan ditulis jujur di UI. yolo26n TIDAK dipakai (hampir tidak mendeteksi
motor). Dua catatan jujur: (1) semua opsi tetap Ultralytics, jadi lisensi AGPL-3.0 tetap berlaku (titik wajib di
bagian "Lisensi"); (2) temuan proyek: yolo26s baru mendeteksi sekitar 1/3 kendaraan di antrean padat pada video
contoh, jadi "sudah bisa mendeteksi" belum berarti cukup akurat untuk motor padat; peningkatan butuh fine-tune dengan
frame berlabel dari kamera terpilih (di luar Tahap 2-3). Jika maksud Anda lain, tulis di sini.
10. **Sumber uji**: apakah ada alamat HLS nyata (atau CCTV yang bisa diakses) untuk uji? Usulan: sampai ada, pakai HLS
buatan dari `asset\clip_60s.mp4`; uji latensi/sinkron/autentikasi pada HLS nyata ditunda ke awal Tahap 4.  
Jawaban: ada urlcctv.csv pakai beberapa aja ini cctv live
Tanggapan: terjawab. Hasil pemeriksaan `urlcctv.csv` ada di tanggapan P2 dan "Prasyarat" (2.608 kamera, 2.458 HLS,
535 bernama persimpangan). Karena ini CCTV live (bukan rekaman), uji latensi/sinkron/autentikasi HLS kini bisa lebih
awal pada daftar pendek dari 2b-2 (di 2c dan Tahap 4), diukur dari sisi waktu tanpa menonton video. HLS buatan dari
`asset\clip_60s.mp4` tetap dipakai untuk uji kesetaraan karena butuh video yang sama dengan Python; CCTV live tidak
punya pembanding Python. Izin/syarat pemakaian stream CCTV pemerintah daerah belum dicek (lihat Risiko 11).

Yang dibutuhkan dari pengguna di luar pertanyaan (prasyarat): memasang ffmpeg (atau mengizinkan alternatif), dan izin
memasang Python 3.12 hanya bila ekspor ONNX gagal di Python 3.14.

Status prasyarat (19 Nov 2026): ffmpeg BELUM terpasang (belum terpenuhi). Pengguna memasang sendiri lewat terminal,
mis. `winget install Gyan.FFmpeg` `[perkiraan: nama paket]`, lalu membuka terminal baru dan mengecek `ffmpeg -version`.
2b-2 dan sub-tahap lain yang tidak butuh ffmpeg bisa jalan lebih dulu.

## Langkah implementasi

Dikerjakan setelah pengguna menjawab/menyetujui plan ini. Satu brief worker per sub-tahap di atas.

1. Gelombang 1 (paralel, maks 3 worker sekaligus): 2a, 2b, 2b-2, 2d, 3a, 3b, 3c. 2b menunggu ffmpeg terpasang; 2b-2
tidak butuh ffmpeg dan hanya mengunduh teks daftar putar. Uji HLS pada CCTV live (latensi/sinkron/autentikasi) dilakukan
di 2c setelah 2b-2, tanpa menonton video.
2. 2c (spike) setelah 2a dan 2b selesai. TITIK BERHENTI 1: ringkasan go/no-go ke pengguna.
3. Gelombang 2: 3d (bila GO), lalu 3e. TITIK BERHENTI 2: ringkasan kesetaraan + status lisensi.
4. Tiap worker: ikuti `CLAUDE.md`, jalankan `bun test`, typecheck, lint; laporkan perintah, hasil, dan yang gagal atau
tidak diuji; perbarui bagian "Hasil" plan ini (status per sub-tahap).
5. Setelah selesai, perbarui plan induk (Tahap 2 dan 3) dan status plan ini.

## Hasil (diisi setelah selesai)

- 26 Nov 2026 (8a): uji kesetaraan 3e penuh dengan kepala NMS, semua baris Python = TS; rincian di plan/2026-11-25-dashboard-tahap-lanjut.md, "Gelombang 2".

- Gelombang 1 selesai 19 Nov 2026 (rincian di bawah, menurut laporan worker; belum semua diverifikasi ulang orkestrator).
Status plan: dikerjakan. Status per sub-tahap: 2a selesai, 2b selesai (HLS live nyata belum diuji), 2b-2 selesai, 2c
GO (448x960, Bun worker thread, 12 thread; satu kamera 6-9 FPS; keputusan pengguna 20 Nov), 2d selesai, 3a selesai, 3b
selesai, 3c selesai, 3d DITUNDA atas keputusan pengguna 20 Nov 2026 (urutan baru: editor penanda dulu; K2 butuh versi
minimal 3d), 3e DITUNDA atas keputusan yang sama.
- **2a ekspor ONNX (selesai)**: Python 3.14 cukup (onnx 1.23.2, onnxslim 0.1.99, onnxruntime 1.32.0 ada); Python 3.12 TIDAK
perlu. Model `dashboard/storage/model/yolo26s-448x960.onnx` dan `yolo26s-576x960.onnx` (±38 MB, opset 18); masukan
`images [1,3,H,960]`; keluaran `[1,300,6]` terbaca dari berkas, hanya dengan `nms=False` (ekspor bawaan = kepala mentah
`[1,84,N]` yang butuh NMS); kelas 2/3/5/7. Jumlah kotak frame 0/300 `clip_60s` (conf 0,1): `.pt` 21/35; ONNX448 23/30;
ONNX576 24/29 (jumlah kotak, bukan akurasi; selisih dari letterbox skrip). onnxruntime Python CPU 139-213 ms/frame
termasuk pemanasan (bukan pengukuran Bun). Skrip: `dashboard/tools/python/{ekspor_onnx.py,verifikasi_onnx.py,README.md}`.
- **2b sumber video (selesai)**: `dashboard/server/deteksi/{sumber,ffmpeg,berkas,hls}.ts`, `tools/hls-uji.ts`; env
`FFMPEG_PATH` (bawaan `ffmpeg`). Stride 3 pada `clip_60s` = 600 frame 1280x574, ±278 frame/dtk (berkas) dan ±269 (HLS
uji lokal); 25 tes lulus. HLS live nyata dan sambung ulang di CCTV nyata BELUM diuji.
- **2b-2 pemilih CCTV (selesai)**: `dashboard/tools/pilih-cctv.ts`; dari 2.608 baris ada 493 kandidat HLS bernama
persimpangan (bukan 521: regex memakai batas kata, "Lampung" tidak cocok "lampu"); 6 kamera dari lokasi berbeda diperiksa:
5 hidup, 1 mati; `dashboard/storage/cctv-pilihan.json` hanya berisi id (tanpa URL). Sudut pandang kamera belum dinilai.
- **2d ByteTrack (selesai)**: `dashboard/server/lalin/pelacak/{kalman,hungarian,bytetrack}.ts`; 18/18 tes lulus; ±0,45
ms/frame untuk 50 deteksi; parameter dari `asset/bytetrack_padat.yaml`; pelacakan tidak per kelas; track baru aktif di
frame pertama; masa hilang = round(frameRate/30 x 30), aturan skala belum dicek ke Ultralytics (3e); ID tidak identik
dengan Ultralytics; kode Ultralytics tidak dibuka (isu AGPL dihindari).
- **3a/3b/3c (selesai)**: `dashboard/server/lalin/{geometri,konfig,mesin,antrean,citra}.ts`, tes di
`dashboard/tests/lalin/`, `dashboard/tools/python/buat_fixture.py` (+ pytest 6 lulus), fixture ±62 MB di
`dashboard/storage/fixture/` (git-ignored). `bun test tests/lalin` 78 lulus (60 milik 3a-3c + 18 pelacak).
  - Tingkat 1a (600 frame): hitungan garis per kelas, jumlah per zona dan kelas, menunggu, kendaraan diam, okupansi, PCU,
  peristiwa lintas SAMA PERSIS (3.182 kendaraan-menunggu, 16 lintasan).
  - Tingkat 1b (20 frame mentah): antrean dalam +-1 pita 20/20, selisih maks 0 pita, mask depan beda 0 piksel; ±5 ms/frame
  di 1280x574. Tingkat 3: round-trip `config.json` sama persis.
  - Blur: kernel [1 4 6 4 1]/16 bilangan bulat eksak, pembulatan (jumlah+128)>>8, tepi REFLECT_101 memantul pada tepi
  potongan zona -> identik dengan OpenCV 5.0.0 (0 beda dari 2.176.146 nilai); memantul pada tepi frame penuh meleset di 2
  piksel terluar (opsi `terisolasi:false`).
  - `fillPoly` sama dengan OpenCV untuk 2 zona nyata dan 14 poligon acak di dalam frame; poligon dengan titik di luar frame
  menyimpang (80 dan 39 piksel pada 2 poligon uji; penyebab belum diselidiki).
  - BELUM: Tingkat 1c (butuh ffmpeg); statistik interval/CSV (`flush`) dan `detection_summary` tidak diport.
- **TEMUAN untuk 3e**: keluaran Python dengan config sekarang untuk garis "timur": masuk 8 (motor), keluar 8 (motor 6, truk
1, mobil 1); `asset/hasil_antrean/summary.json` mencatat keluar 0. Dugaan (BELUM diverifikasi): hasil lama dibuat sebelum
garis diperpanjang 12 Nov. Tingkat 2 harus dibandingkan dengan `keluaran_python.jsonl` fixture baru, bukan `hasil_antrean`.
- **Catatan lingkungan**: `bun run typecheck` gagal sebelum tsc jalan karena `react-router typegen` menolak Node 22.18
(butuh >22.22); pekerja memakai `tsc --noEmit` langsung. Menaikkan Node = keputusan pengguna.

### Pembaruan 20 Nov 2026: K1 dan K2 (3d versi minimal)

Verifikasi orkestrator 20 Nov: `bun test tests` penuh = 774 lulus, 20 dilewati, 0 gagal (794 tes, 100 berkas,
`FFMPEG_PATH` diset); `server/deteksi/kontrak-live.ts` sama dengan kontrak di brief. Selebihnya di bawah menurut laporan
worker.

- **K1 halaman Kamera nyata**: `server/cctv/*` + `/api/app/cctv` (daftar + status semua peran login; periksa ulang dan
  snapshot super-admin). Satu kamera aktif, jeda 5 dtk, timeout 15 dtk, backoff 30 dtk-10 mnt, snapshot hanya di memori
  <=60 dtk, penyamaran URL diuji. Uji nyata: 6 kamera diperiksa (5 hidup, 1 mati), 3 snapshot (JPEG valid; isi tidak
  dilihat). Menu CCTV dihapus; `/app/cctv` hanya alihan; daftar di `/app`, detail di `/app/kamera/:id`.
- **K2 (3d minimal)**: `server/deteksi/{kontrak-live,kunci-kamera,mesin-ort,pekerja-ort,detektor,pengode-jpeg,pengelola,
  pengelola-bawaan,gerbang-live,gerbang-live-node}.ts`, `server/api/live.ts`; `onnxruntime-node` 1.31.1 ditambahkan ke
  `package.json`. WebSocket `/api/app/live/ws` (bukan Elysia `.ws()`: upgrade dicegat di `Bun.serve` pada `prod.ts` dan
  lewat event `upgrade` + modul `ws` pada `dev.ts`; hanya super-admin; Origin harus sama dengan `BETTER_AUTH_URL`).
  Transport = bingkai JPEG base64 + kotak + hitungan dalam satu pesan (menggantikan rencana HLS-di-browser karena
  batasan izin: tanpa segmen ke disk dan tanpa alamat ke browser). JPEG dibuat ffmpeg kedua persisten (stdin mentah,
  stdout MJPEG) tanpa sambungan kedua ke CCTV. Batas: satu sesi, FPS maks 5 (`DETEKSI_FPS_MAKS`), thread ORT 8
  (`DETEKSI_THREAD`), buang frame lama, peringatan FPS < 3, sambung ulang dengan jeda bertambah, berhenti otomatis 30
  dtk tanpa klien; snapshot K1 ditolak 409 selagi sesi CCTV berjalan. UI: `app/components/live/*`, `app/lib/live/*`,
  panel di `kamera.tsx` untuk super-admin (tes klien 13 lulus dengan server tiruan; browser TIDAK diuji). Antrean % pada
  CCTV live = null (belum ada gambar latar); mode rekaman (klip uji, kameraId `klip-uji`, latar `asset/latar.png`)
  lengkap bila penanda `klip-uji` ada di basis data.
- **Uji nyata K2, mode rekaman** (270 dtk, model asli): 1.334 frame, FPS efektif 5 (min 4,6), latensi rata-rata 174 ms
  (P95 188), 24,5 kotak/frame, JPEG ±115 KB. Perbandingan KASAR (bukan uji kesetaraan formal) terhadap fixture Python 1
  putaran: total di zona 18,4 vs 20,7; menunggu 9,5 vs 10,8; antrean % 91,4 vs 91,4; masuk 8 vs 8; keluar 10 vs 8;
  selisih belum diselidiki.
- **Uji CCTV live** (1 sesi 45 dtk, 1 kamera hidup, hanya angka): 34 frame, 2,7 FPS (peringatan FPS menyala; dugaan
  sumber HLS lambat, belum diverifikasi), frame 640x480, 4,3 kotak/frame, tanpa URL di pesan WebSocket.
- **Tidak diuji**: server dev nyata (hanya `node:http` buatan), build biner, resolusi besar, browser (UI K1/K2).
- 3e (uji kesetaraan formal) tetap ditunda. `bun run lint` penuh dan `tsc` masih gagal hanya di `tools/spike-onnx` (sisa
  spike); `bun run typecheck` bawaan gagal di Node 22.18.
- Keputusan terbuka: uji browser UI; gambar latar kamera nyata; apakah admin/user boleh melihat video live (privasi);
  impor penanda `klip-uji` dari `asset/config.json` ke basis data; pembersihan `tools/spike-onnx`; masalah 429 di tes.
- 25 Nov 2026: pengguna mencoba UI di browser (editor E1/E1b, gambar acuan E2, daftar kamera K1, video live K2): sesuai.
  Video live kini fMP4/MSE (tampil 25-30 fps sumber) + overlay kotak terinterpolasi, DETEKSI_FPS_MAKS bawaan 8. Temuan
  uji headless pada satu sesi CCTV (video 10 fps, deteksi 2,7/dtk, selisih 4,7 dtk) belum terjelaskan dan tidak tampak
  pada uji pengguna.
- Status task PM (25 Nov 2026): 18, 19, 20, 21 CLOSED 100%; 22 IN_PROGRESS 40% (SQLite, CLI, multi-kamera, 3e ditunda).
- 25 Nov 2026: uji kesetaraan 3e dikerjakan; rincian di plan/2026-11-25-dashboard-tahap-lanjut.md (selisih utama dari
  kepala detektor ONNX tanpa NMS).

## Komentar pengguna

ffmpeg udah aku pasang, sebelum memulai implementasi update task di pm dashboard melalui .env.pm  task yang sudah ada sekarang perbarui isinya dengan plan baru ini seusaikan supaya tidak pelu buat task baru jika memenag task yang ada itu sudah tidak berlaku atau bisa di edit dengan plan baru ini berlaku juga pada plan/[2026-11-19-dashboard-editor-penanda.md](http://2026-11-19-dashboard-editor-penanda.md) 
