# Traffic Light ⚡

Fullstack template dengan **satu port, tanpa CORS, siap production**. Frontend dan backend berjalan dalam satu proses Elysia — tidak ada proxy, tidak ada CORS config, cookies langsung bekerja.

```
Browser  →  Bun/Node :3005
              /api/auth/*  →  Better Auth
              /api/*       →  Elysia API (Eden Treaty)
              /assets/*    →  static Vite (immutable, prod)
              /*           →  React Router v8 SSR
```

## Catatan produk ini (dashboard lalu lintas): SQLite, Google saja

Salinan template ini sudah diubah untuk dashboard pemantau lalu lintas (rencana: `plan/2026-11-19-ui-dashboard.md`).
Bagian lain README ini masih menjelaskan template aslinya; bila bertentangan, bagian ini yang berlaku.

**Menjalankan**

```bash
bun install
# isi .env (lihat .env.example): BETTER_AUTH_SECRET, BETTER_AUTH_URL, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, SUPER_ADMIN_EMAILS
bun run dev          # http://localhost:3005 ; basis data dibuat otomatis di storage/app.db
```

**Kamera CCTV** (29 Des 2026; belum diuji dengan CCTV nyata, tampilan belum dilihat di browser): semua kamera disimpan di tabel `cctv` di basis data (`storage/app.db`, tidak masuk git). Saat server pertama kali menyala, kamera dari `urlcctv.csv`, `storage/cctv-pilihan.json`, dan tabel lama `cctv_tambahan` diimpor otomatis sekali; berkas lama tidak dihapus dan tidak dibaca lagi untuk daftar kamera. Untuk impor, salin `urlcctv.contoh.csv` (root repo) menjadi `urlcctv.csv` dan isi sendiri sebelum server pertama menyala; berkas itu tidak ada di repo karena memuat alamat stream. Kamera baru ditambahkan lewat UI, bukan dari berkas.
- **Kelola kamera:** super-admin membuka menu Kamera, tab "Kelola CCTV": tambah, edit (nama, lokasi, alamat baru, Referer, aktif), uji alamat, dan hapus. Hapus ditolak (409) bila kamera tertaut simpang; lepaskan dulu di Kelola simpang. API: `/api/app/cctv/tambahan` (GET, POST, PATCH, DELETE).
- **Alamat:** disimpan polos di basis data, tidak pernah ikut respons, log, atau audit. Cadangan `storage/app.db` berisi alamat kamera; perlakukan sebagai rahasia. Alamat yang diisi lewat UI divalidasi anti-SSRF (hanya http/https publik) dan divalidasi ulang sebelum ffmpeg dibuka untuk live, live simpang, gambar latar, dan rekam klip latih.
- **Referer per kamera:** kolom "Situs asal (Referer)" opsional per kamera (menggantikan pemetaan per awalan id). Bila sumber menjawab 403 dan Referer kosong, server mencoba sekali lagi dengan alamat situs kamera itu sendiri sebagai Referer; bila berhasil, nilainya disimpan dan kamera ditandai Referer otomatis (maksimal sekali per 30 menit per kamera). Nilai Referer otomatis tidak pernah ditampilkan; API hanya memberi tanda ada atau tidak. Bila tetap 403, isi kolom Referer dengan alamat situs resmi kamera.
- **Jalan mundur:** env `CCTV_SUMBER=berkas` memakai daftar dari berkas lama (tanpa impor, tanpa tabel `cctv`); kamera yang dibuat atau diubah setelah migrasi tidak ikut. Bawaan: database.

**Live simpang** (S4, 10 Des 2026; belum diuji dengan CCTV nyata): `GET /api/app/live-simpang` (status, memperpanjang sewa 2 menit), `POST /api/app/live-simpang/:simpangId` (mulai/bergabung; body opsional `{ ganti, kameraIds }`, `ganti` hanya super-admin), `DELETE /api/app/live-simpang/:simpangId` (super-admin atau pemulai). Hanya satu simpang aktif; kaki berarah saja (PTZ tanpa arah tidak), maks `DETEKSI_KAMERA_MAKS` (bawaan DML 4, CPU 1). Inferensi dibagi lewat kolam Worker ONNX bersama (DML 2, CPU 1; Worker DML mati = kolam dibuat ulang di CPU), FPS total `DETEKSI_FPS_TOTAL` (bawaan DML 20, CPU 4) dibagi rata per kamera. Live satu kamera bersama live simpang (29 Des 2026; belum diuji dengan CCTV nyata, tampilan belum dilihat di browser): kamera yang bagian dari simpang live ditonton lewat sesi simpang (halaman Kamera menampilkan "Menonton live simpang <nama>" dan tombol "Berhenti menonton" yang hanya melepas penonton; bila simpang berhenti, muncul tombol "Lanjut live satu kamera", tanpa pindah otomatis); kamera di luar simpang berjalan sebagai "video saja" (wajib MSE, tanpa deteksi, kotak, hitungan, dan FPS; JPEG ditolak `VIDEO_BUTUH_MSE`); simpang yang menyala saat kamera yang sama sedang video-saja mengalihkan penontonnya jadi penonton tile tanpa tindakan pengguna. Sumber `rekaman` tetap ditolak `SIMPANG_AKTIF`; live satu kamera biasa (dengan deteksi) tetap ditolak selagi simpang berjalan dan sebaliknya (`LIVE_KAMERA_AKTIF`). `DETEKSI_LIVE_SATU_BERSAMA=0` mengembalikan perilaku lama (semua ditolak). Tanpa polling status selama ±2,5 menit, live simpang berhenti sendiri.

**Pengukuran kinerja deteksi** (Tahap 0 plan video-mse, 15 Des 2026): env `DETEKSI_UKUR=1` (bawaan mati; saat mati tidak ada timer, log, atau biaya per frame, perilaku deteksi tidak berubah). Tiap 10 detik server mencetak satu baris per kamera dan satu baris global ke keluaran server (hanya id kamera dan angka; tanpa URL dan tanpa isi frame):

```
[ukur] kamera=<id> fpsSumber=7.9 res=1280x720 deteksi/s=7.8 antreKolam=12ms(n=1.2) infer=112ms(p95 119) pasca=3.4ms lacak=2.3ms siar=0.6ms tile=4ms jpeg=- dibuang=0/0 provider=dml anggaran=5
[ukur] global lagLoop=1ms(maks 13.8) cpu=49.4%(inti 790.6%) kameraBersesi=4
```

Arti: `fpsSumber` frame sumber diterima per detik (termasuk yang dibuang antrean); `deteksi/s` frame yang selesai dideteksi; `antreKolam` rata-rata tunggu di kolam bersama (n = panjang antrean saat masuk); `infer` praolah + `session.run` di Worker (rata-rata, p95), `pasca` NMS; `lacak` pelacak + mesin hitung; `siar` kirim ke penonton; `tile`/`jpeg` encode gambar (hanya bila ada penonton); `dibuang=<frame sumber dibuang antrean>/<frame dibuang kolam>`; `provider` penyedia aktual kolam (cpu bila turun dari DML); `anggaran` batas FPS per kamera saat ini. Baris global: lag event loop (rata-rata, maks) dan CPU proses (`cpu` = % seluruh inti, `inti` = % satu inti; proses ffmpeg anak TIDAK ikut, lihat Task Manager).

**Kolom tambahan Tahap 0b** (16 Des 2026; di belakang kolom di atas pada baris yang sama; tetap hanya angka). Untuk mencari mengapa `deteksi/s` jauh di bawah `fpsSumber`/anggaran padahal CPU kecil dan jumlah tahap terukur kecil:

```
... selang<10ms=62 selang>500ms=3 selangMax=1980ms selangMed=8ms gelombang=4(rata 17,maks 40) tungguFrame=870ms(p95 1900) tidur=0ms putaran=1000ms(p95 2100) semuaDeteksi=105ms kirim=1.2ms rttWorker=22ms umurFrame=5ms(p95 9)
```

- `selang<10ms`, `selang>500ms`, `selangMax`, `selangMed`: selang waktu antar frame sumber yang diterima adapter ffmpeg, diukur SEBELUM antrean `terbaru` membuang (frame yang dibuang tetap dihitung). Jumlah selang = frame masuk - 1 per jendela.
- `gelombang=n(rata R,maks M)`: rombongan frame, yaitu >= 2 frame berturut-turut dengan selang < 50 ms. `n` = jumlah rombongan di jendela, `rata`/`maks` = ukuran rombongan (frame).
- `tungguFrame`: lama `it.next()` menunggu frame (rata-rata, p95). `tidur`: jeda pacing sebelum mengambil frame (rata-rata; 0 bila tidak perlu menunggu). `putaran`: selang antar mulai putaran loop sesi (rata-rata, p95; putaran yang frame-nya dibuang kolam ikut dihitung).
- `semuaDeteksi`: lama `Promise.all` (deteksi + encode JPEG/tile yang berjalan paralel). `kirim`: salin frame + `postMessage` ke Worker (sinkron di thread utama; hanya detektor Worker). `rttWorker` = lama janji `detektor.deteksi` - (antre kolam + kirim + praolah + session.run + NMS), yaitu waktu "tak terukur" antara thread utama dan Worker (antrean pesan, penjadwalan, `onmessage`). Memakai janji deteksi saja (bukan `Promise.all`) supaya encode JPEG tidak mengotori angkanya.
- `umurFrame`: `sekarang - diterimaMs` saat `it.next()` kembali (rata-rata, p95): umur frame di antrean sebelum diambil.

Cara membaca:
- `selang<10ms` besar dengan `gelombang` sedikit tetapi besar (mis. 4 rombongan @ 17-40 frame) dan `selang>500ms` > 0, `selangMed` kecil: frame sumber tiba BERROMBONGAN per segmen HLS (H1); antrean `terbaru` membuang hampir semuanya, `dibuang` besar, `deteksi/s` rendah walau Worker menganggur.
- `selang<10ms` kecil dan `selangMed` mendekati 1000/`fpsSumber`: aliran rata; bukan H1.
- `tungguFrame` mendekati `putaran` (dan `tidur` ~0): loop menunggu sumber (H3, sumber lambat atau berombongan).
- `semuaDeteksi` jauh di atas `infer+pasca+antreKolam` dan `rttWorker` besar: latensi antar thread/Worker (H2). `kirim` besar: salinan frame lambat.
- `semuaDeteksi` besar tetapi `rttWorker` kecil: encode JPEG/tile yang menahan, bukan Worker.

Pacing HLS (tahap 0c, BAWAAN AKTIF sejak 16 Des 2026; matikan dengan `DETEKSI_HLS_PACING=0`, juga false/off/no): menambah `-re` (atau `-readrate 1` bila ffmpeg >= 5, dideteksi sekali lewat `ffmpeg -version`; gagal deteksi = `-re`) dan `-live_start_index -1` sebelum `-i` pada sumber HLS, agar frame tidak tiba berombongan per segmen. Hanya sumber jenis hls yang terpengaruh (berkas lokal/rekaman tidak). Saat mati argumen ffmpeg sama dengan sebelumnya. Hasil ukur pemilik (4 kamera Denpasar, DML): `deteksi/s` 0,6-1,4 -> 4,3-4,5. Ukur ulang dengan `DETEKSI_UKUR=1 DETEKSI_PROVIDER=dml` (tambah `DETEKSI_HLS_PACING=0` untuk pembanding) dan lihat `deteksi/s`, `gelombang`, `dibuang`.

**Video langsung (MSE) di Layar pantau simpang** (tahap 2-4 plan video-mse; bawaan HIDUP sejak tahap 3-4, belum diukur pemilik dengan 4 kamera): semua kamera simpang yang sedang dibuka (hanya simpang yang dibuka yang aktif) bersesi mode mse sampai `DETEKSI_SIMPANG_MSE_MAKS` (bawaan 4, dibatasi `DETEKSI_KAMERA_MAKS`; angka <1 atau tak valid = 4); kamera selebihnya tetap tile JPEG dengan lencana "JPEG". Kaki baru otomatis ikut MSE. `DETEKSI_SIMPANG_VIDEO=rgb` mematikan semuanya (perilaku lama persis); `DETEKSI_VIDEO=jpeg` juga mematikan. `DETEKSI_SIMPANG_MSE_PENONTON` (bawaan 3) membatasi penonton MSE per kamera. Tile yang meminta `mse` hanya dikabulkan bila sesi kameranya mse dan slot ada; selain itu server menjawab `jpeg`. Kegagalan MSE satu kamera (browser tak mendukung, galat pemutar, macet > 8 detik) hanya menurunkan tile itu ke JPEG; kamera lain dan deteksi tidak terganggu. Encode ulang untuk privasi (x264) malas per kamera: ffmpeg C hanya jalan selagi ada penonton video kamera itu dan mati 5 detik setelah yang terakhir pergi; menutup/pindah simpang menutup semua sesi (tanpa ffmpeg yatim). Aliran asli tanpa penutup privasi tidak pernah dikirim ke klien. Ponsel: tile terpilih saja yang dipasang dan memutar; tab/tile tersembunyi dijeda dan saat kembali mulai dari tepi live; unmount menutup MediaSource dan URL. Status super-admin (`GET /api/app/live-simpang`) memuat `statistikVideo` per kamera MSE (`fpsSumber`, `kbpsKlien`, `encodeUlang`, `encodeAktif`, `penontonMse`) dan `kbpsKlienTotal`; dengan `DETEKSI_UKUR=1` baris `[ukur]` kamera MSE ditambah `mseFps`, `mseKbps`, `mseEnkode` (`ya` = encode jalan, `mati` = malas mati, `salin` = tanpa encode ulang) dan baris global `mseKbpsTotal`. Ukur pemilik (4 kamera): CPU ffmpeg dan bun (Task Manager), `kbpsKlien`, `deteksi/s`; turunkan beban lewat `DETEKSI_SIMPANG_MSE_MAKS` atau `DETEKSI_SIMPANG_VIDEO=rgb`. Hanya klip lokal/unit yang dipakai tes; belum diuji dengan CCTV nyata.

Cara pemilik mengukur (Bun Windows, DML), di PowerShell dari akar repo:

```powershell
$env:DETEKSI_UKUR="1"; $env:DETEKSI_PROVIDER="dml"; bun run dev
```

1. Jalankan simpang Denpasar 3 menit (tanpa membuka video bila bisa), lalu salin 6 baris log terakhir per kamera dan baris global, plus CPU dari Task Manager (proses bun dan ffmpeg).
2. Ulangi dengan Puputan saja, Kenyeri saja, lalu 4 kamera sekaligus (restart `bun run dev` antar-uji bila perlu agar jendela bersih).
3. Catat kombinasi kamera yang dipakai pada tiap salinan.

**Layar pantau simpang** (S6, 10 Des 2026; belum diuji di browser/ponsel/CCTV nyata): halaman `/app/pantau/:simpangId` (semua peran login). Tile kamera lewat WebSocket `/api/app/live/ws` dengan pesan `{ t: 'mulai', kameraId, sumber: 'cctv', simpangId }`: hanya bergabung ke sesi kamera live simpang yang sudah berjalan (tidak memulai, tidak memperpanjang sewa), menerima pesan `frame` JPEG kecil (lebar maks 480 px, ±2 FPS, kotak diskalakan) dari frame yang sudah didekode untuk deteksi; ditolak `SIMPANG_TIDAK_AKTIF`, `KAMERA_BUKAN_SIMPANG`, `KAMERA_BERHENTI`. Halaman membaca `GET /api/app/simpang/:id/pantau` tiap 3 detik dan `GET /api/app/live-simpang` tiap 30 detik hanya selama tab terlihat dan simpang itu aktif.

**Skala meter antrean** (T2, 17 Des 2026; kode siap, belum diuji di browser): `skalaMeter` opsional pada kaki penanda (tangga `{pita 0..1, meter}`: awal (0,0), akhir pita 1 = panjang zona 1..500 m, naik tegas, maks 6 titik; disimpan dalam JSON `penanda_versi`, tanpa migrasi, tidak diekspor ke Python). Modul murni `server/lalin/skala.ts`. Panel "Skala meter" di editor penanda (`PanelSkalaMeter.tsx`; isi manual, tanpa angka bawaan). Data live `KakiLive.antreanMeter` = tepi jauh pita terakhir pada deretan pita terisi berturut-turut dari garis berhenti (`pitaAntrean`, celah 1 pita), lewat skala; null bila skala kosong atau tak ada antrean. `antreanKotakPersen`, lampu bayangan, ringkasan, dan sampel tidak berubah (T3). Skala memakai gambar acuan versi ini; kamera bergeser/PTZ membuat meter salah tanpa pemberitahuan.

**Kalibrasi kamera** (T2c, 22 Des 2026; kode siap, belum diuji di editor/video nyata): `kalibrasi` opsional pada konfigurasi kamera (bukan per kaki): `{ titik: 4 titik norm urut kiri-dekat, kanan-dekat, kanan-jauh, kiri-jauh; lebarM (sisi 1-2); panjangM (sisi 2-3); ukuranAcuan }`, divalidasi `galatKalibrasi` (titik di dalam frame, segiempat cembung tidak segaris, 0,3..300 m). Modul murni `server/lalin/kalibrasi.ts` (homografi 4 titik, piksel <-> meter, `penghitungUjungKal`, garis jarak di bidang jalan, kisi). Prioritas: kamera dengan kalibrasi sah memakai homografi untuk `antreanMeter` SEMUA kaki dan mengabaikan `skalaMeter` kaki; tanpa kalibrasi perilaku T2/T2b persis. Ujung antrean = jarak tanah dari titik tengah garis berhenti ke titik sumbu zona pada pita terakhir yang terisi (sumbu seperti `PengukurAntreanKotak`). Pesan `penanda` live membawa `kalibrasi` (angka saja). Editor: panel "Kalibrasi kamera" (empat klik, geser, pilihan cepat marka 8/13 m, kisi 1/10 m, penggaris). Jalan harus datar; kamera bergeser membuat meter salah (penanda "mungkin basi" hanya menangkap perubahan ukuran frame acuan). Titik di atas garis cakrawala tidak punya meter.

**Mistar, tingkat macet, dan pita berwarna** (T2b, 18 Des 2026; kode siap, belum diuji di editor/video nyata): (1) `server/lalin/skala.ts`: titik terakhir skala boleh di pita < 1 (titik acuan terjauh; sisanya perkiraan); dua titik = linear, tiga titik atau lebih = pemetaan proyektif 1D `m(p) = a·p/(1 + c·p)` (tiga titik terbaik, wajib monoton dan penyebut > 0, selain itu jatuh ke linear per segmen); `antreanMeter` otomatis memakainya. (2) `server/lalin/tingkat-meter.ts`: tingkat `lancar|padat|macet|macet-parah` (hijau/kuning/oranye/merah + teks), `ambangTingkatMeter` opsional per kaki (tiga angka naik, bawaan 10/30/60 m = hipotesis, berlabel eksperimental; tidak diekspor ke Python, tidak ikut `salinPenanda`). (3) Editor: tombol "Mistar" per kaki di panel Skala meter (klik di jalan, isi jarak, `+10 m`), pita 10 m berwarna di kanvas (`app/lib/penanda/mistar.ts`, `GambarMistar.tsx`). Sumbu pita = jarak tegak lurus dari garis berhenti ke arah sisi datang dibagi jarak terjauh sudut zona (sama dengan `PengukurAntreanKotak`); garis jarak sejajar garis berhenti di layar (perkiraan pada perspektif kuat). (4) Pesan `penanda` live membawa `skalaMeter` + `ambangTingkatMeter` (hanya angka); tile video menggambar pita translusen + legenda saat "Marker zona dan garis" menyala (`app/lib/live/pita-live.ts`), "Skala belum diisi" bila skala kosong. Batasan: jalan lurus dan datar; skala yang diedit berlaku pada sesi live berikutnya.

**Marker zona dan garis, label jenis** (T1, 17 Des 2026; kode siap, belum diuji di browser): dua Switch di baris "Kotak deteksi" Layar pantau simpang, bawaan MATI, tingkat halaman, disimpan di localStorage (`makuro:pantau-marker`, `makuro:pantau-label`; dibaca setelah hidrasi). Marker memakai pesan WebSocket `penanda` yang sudah ada (`gambarPenanda` lewat adaptor translate/scale contain); kamera tanpa penanda menampilkan "Belum ada penanda". Label = chip singkatan jenis (mtr, mbl, bus, trk, spd, bck, btr) di atas kotak, hanya bila Kotak deteksi menyala, kotak < 20 px dan kotak terkunci dilewati, maks 40 chip, chip bertabrakan dilewati. Hanya tile video langsung (MSE); tile JPEG cadangan belum. Logika murni: `app/lib/live/label-kotak.ts`.

**Lampu bayangan** (S7, 10 Des 2026; SIMULASI, tidak mengendalikan lampu sebenarnya; belum diuji di browser/CCTV nyata): bagian `bayangan` di `GET /api/app/simpang/:id/pantau`, dihitung di server (`server/bayangan/`) dan ditampilkan di Layar pantau simpang. Menyala otomatis bersama live simpang, satu instans per simpang, tick 1 detik. Fase = jumlah kaki berarah (urut U, T, S, B). Max Pressure atas antrean model (kedatangan kamera dikurangi pelepasan saat hijau); bila satu kamera tanpa frame lebih dari `BAYANGAN_PUTUS_S`, tidak dijalankan (batas kamera), atau belum tersambung, simpang memakai timer (waktu tetap) mulai titik keputusan berikutnya (hijau minimum tetap dihormati) dan kembali ke Max Pressure setelah semua kamera sehat `BAYANGAN_PULIH_S` detik, di batas fase. Env (opsional; kosong/tidak sah = bawaan; dibaca saat live simpang dimulai):

| Env | Bawaan | Arti (sumber) |
|---|---|---|
| `BAYANGAN_HIJAU_MIN` / `BAYANGAN_HIJAU_MAKS` | 10 / 60 | hijau minimum/maksimum, detik (`riset/sumo/pembungkus.py` `ParamLampu`) |
| `BAYANGAN_KUNING` / `BAYANGAN_SEMUA_MERAH` | 3 / 2 | detik (idem) |
| `BAYANGAN_INTERVAL` | 5 | keputusan tiap sekian detik setelah hijau minimum (idem) |
| `BAYANGAN_MERAH_MAKS` | 150 | pindah paksa agar tidak ada kaki merah lebih lama (idem) |
| `BAYANGAN_AMBANG_MP` | 2 | ambang histeresis Max Pressure, kendaraan antrean model (`max_pressure.AMBANG_AWAL["pcu"]`; Python utama memakai % zona) |
| `BAYANGAN_HIJAU_TIMER` | 20 | hijau per kaki mode timer (`waktu_tetap.param_awal()`) |
| `BAYANGAN_ARUS_JENUH` | 5100 | arus jenuh model antrean, kend/jam per kaki (asumsi, `buat_permintaan.ARUS_JENUH_KAKI`) |
| `BAYANGAN_HILANG_AWAL` | 3 | detik awal hijau tanpa pelepasan (asumsi) |
| `BAYANGAN_KURAS_KUNING` | 1 | 1 = antrean tetap dilepas selama kuning, 0 = tidak |
| `BAYANGAN_PUTUS_S` | 5 | kamera tanpa frame lebih dari ini = putus |
| `BAYANGAN_PULIH_S` | 30 | detik semua kamera sehat berturut-turut sebelum kembali ke Max Pressure |

**Basis data = SQLite** (`storage/app.db`, diubah lewat env `DATABASE_FILE`; `storage/` diabaikan git). Migrasi
(`server/db/migrations`) dijalankan otomatis saat server mulai. Tidak ada PostgreSQL/RustFS dan tidak ada unduhan
runtime. Skema PostgreSQL dan migrasi lamanya disimpan di `server/db/arsip-pg/`. Hanya SATU proses server yang boleh
menulis ke berkas itu.

**Login = Google saja.** Login email+password dan demo/anonymous ditutup di server (`/api/auth/sign-in/email`,
`/sign-up/email`, `/sign-in/anonymous`, `/api/demo/start` menjawab 404). Hanya email yang ada di tabel `izin_masuk`
atau di `SUPER_ADMIN_EMAILS` yang boleh punya akun; dicek saat akun dibuat (hook di `server/auth.ts`) dan lagi di setiap
permintaan (`server/guard.ts`), jadi izin yang dicabut langsung berlaku. Akun ditolak melihat halaman
`/tidak-diizinkan`. Peran: `user` (viewer), `admin`, `super-admin` (hanya dari `SUPER_ADMIN_EMAILS`).
Kelola izin lewat endpoint (admin): `GET/POST/DELETE /api/app/izin` (isi `{ "email": "...", "peran": "user|admin" }`;
memberi peran admin hanya oleh super-admin). Belum ada UI untuk ini.

**Alat latih (`/app/latih`, khusus super-admin)**: halaman Latih berisi 6 langkah bernomor: 1 Rekam klip, 2 Ambil
frame, 3 Galeri frame, 4 Label (membuka editor tab "Label frame"), 5 Dataset + petunjuk Colab, 6 Model (baru
unggah, banding, dan pemasangan model ONNX; lihat di bawah). Melatih tetap di Google Colab (GPU); komputer server hanya CPU.
Rekam klip menumpang live simpang yang sedang dipantau (tanpa sambungan baru ke CCTV; matikan dengan env
`LATIH_REKAM_MENUMPANG=0`; kamera di luar live berjalan ditolak `LIVE_KAMERA_LAIN`, live JPEG `LIVE_TANPA_VIDEO`, keduanya 409).
Pelabelan sepenuhnya di UI; ekspor/impor CVAT sudah dihapus dari UI dan server (3 Des 2026).

- **Galeri:** thumbnail per klip, pilih banyak lalu hapus, gambar penuh, tanda hitungan manual (GT), lencana status label
  (belum / sudah / tanpa kendaraan), tombol "Label frame ini" dan "Jadikan Gambar Acuan".
- **Editor penanda (`/app/penanda/:id`)** punya dua tab: "Penanda" (garis/zona kamera) dan "Label frame"
  (`?tab=label&klip=...&frame=...`). Tab Label frame: gambar kotak di atas frame, 7 kelas (motor, mobil, bus, truk,
  sepeda, becak, bentor), daftar frame sebelum/berikut, zoom dan geser. Penanda kamera tampil samar dan tidak bisa
  disunting di tab ini. Label disimpan dalam format YOLO ke `berlabel/magelang` (otomatis saat pindah frame, 2 detik
  setelah perubahan, dan Ctrl+S). Berkas label kosong = "frame tanpa kendaraan", dibedakan dari belum dilabel.
- **Pintasan papan ketik:** 1-7 pilih kelas; Del hapus kotak; Ctrl+Z / Ctrl+Shift+Z undo/redo; Ctrl+S simpan;
  panah kiri/kanan atau A/D pindah frame; E tandai tanpa kendaraan; P pra-label; Enter terima usulan; H sembunyikan
  penanda; Esc lepas pilihan (dua kali = buang semua usulan); + - 0 zoom.
- **Pra-label:** detektor ONNX yang dipakai live, hanya motor/mobil/bus/truk (sepeda, becak, bentor selalu manual).
  Hasil hanya usulan (putus-putus, dengan skor) yang harus diterima dulu. Ditolak 409 `LIVE_AKTIF` saat sesi live
  berjalan. Pra-label mengikuti model aktif (7 kelas bila model aktif 7 kelas).
- **Langkah 6 Model:** unggah ONNX saja (maks 120 MB, header Content-Length wajib). Berkas dari notebook Colab
  berakhiran `-nms.onnx` = kepala mentah `[1, 4+nc, N]` (NMS dikerjakan dashboard); ekspor e2e `[1,300,6]` ditolak.
  Validasi berjalan sebagai tugas latar: `nc` 4 atau 7 dengan metadata `names` (80 kelas hanya bila
  `MODEL_IZINKAN_COCO=1`), imgsz kelipatan 32, lalu satu inferensi uji di subproses (batas 120 detik). Disimpan berversi
  di `storage/model/versi/<id>/` (`LATIH_MODEL_DIR`), maks 10 versi, sha yang sama ditolak, ada versi semu `bawaan`.
  Model aktif ada di `aktif.json`; env `DETEKSI_MODEL` bila diisi mengunci pilihan. "Pakai model ini" dan "Kembali ke
  model sebelumnya": bila live berjalan, ada konfirmasi lalu live dimulai ulang otomatis dengan model baru (penonton
  tetap tersambung); ditolak 409 `LATAR_BERJALAN` selagi gambar latar dibuat dari live, dan hanya satu pergantian
  sekaligus. Satu sesi live = satu model (dibaca sekali saat sesi mulai, tercatat di audit).
- **Banding model:** tugas latar pada "klip uji" atau klip rekaman. Frame didekode sekali, dua model berurutan, laju
  tetap ±10 fps (live ±5 fps). Hasil: deteksi dan track unik per kelas, masuk/keluar per menit, rata-rata antrean,
  infer median/p95. Ini angka pembanding, bukan akurasi. Banding/validasi, live, pra-label, dan tugas latih saling
  menolak (live baru ditolak `SERVER_SIBUK`); klip yang dibanding dikunci (`KLIP_DIPAKAI`), klip yang masih direkam
  ditolak.

Endpoint di bawah `/api/app/latih` (anonim 401, non-super-admin 403, nama divalidasi, bukan berkas statis,
`Cache-Control: private, no-store`):

- Klip dan tugas: `GET /klip`, `POST /rekam`, `GET /tugas`, `POST /tugas/batal`, `POST /klip/:nama/frame`,
  `DELETE /klip/:nama`.
- Frame: `GET /frame` (jumlah), `GET /frame/:klip` (daftar frame beserta status), `GET /frame/:klip/:nama` (gambar
  penuh), `GET /frame/:klip/:nama/mini` (thumbnail lebar 320, cache `frame/.mini/`), `POST /frame/:klip/hapus`
  (`{ nama: string[] }`; frame berlabel ikut menghapus pasangan di `berlabel/`; 409 bila tugas latih lain berjalan),
  `DELETE /frame/:klip` (tidak menyentuh berkas berlabel), `POST /frame/:klip/:nama/acuan` (`{ kameraId?, paksa? }`;
  409 `ACUAN_RASIO_BEDA` bila rasio aspek beda dengan penanda/acuan lama, kecuali `paksa: true`).
- Label: `GET|PUT|DELETE /frame/:klip/:nama/label` (PUT berisi `{ kotak: [[kelas,cx,cy,w,h],...] }` atau
  `{ kosong: true }`; maksimal 500 kotak; 409 `TUGAS_BERJALAN` saat dataset berjalan). Simpan label ditulis lewat Python
  `latih/alat_ui.py` (satu penulis format YOLO).
- Pra-label: `POST /frame/:klip/:nama/pralabel` (`{ conf? }` 0,05-0,9, bawaan 0,25; hasil `{ kotak, inferMs }`; galat
  409 `LIVE_AKTIF` / `PRALABEL_SIBUK`, 503 `MODEL_TIDAK_ADA` / `FFMPEG_TIDAK_ADA`). Tidak menulis label.
- Dataset: `GET /grup`, `POST /dataset`, `GET /dataset`, `GET /dataset/unduh`.
- Model: `GET /model` (versi, aktif, tugas), `POST /model` (unggah ONNX, mentah, Content-Length wajib, maks 120 MB),
  `GET /model/tugas`, `POST /model/tugas/batal`, `POST /model/:id/aktifkan`, `POST /model/kembalikan`,
  `POST /model/:id/banding` (`{ klip, pembanding? }`, 202), `GET /model/:id/banding/:bid`, `PATCH /model/:id`
  (`{ catatan }`), `DELETE /model/:id`. Batas body 130 MB di produksi dan dev bridge.
- Dihapus: `GET /paket-label` dan `POST /label` (CVAT); kini dijawab 404.

Env (lihat `.env.example`): `LATIH_DIR`, `LATIH_PYTHON`, `LATIH_INDONESIA`, `LATIH_KUOTA_MB`, `LATIH_UMUR_JAM`,
`LATIH_UMUR_GT_HARI`, `LATIH_HAPUS_SETELAH_FRAME`, `LATIH_MODEL_DIR` (folder versi model), `MODEL_IZINKAN_COCO` (`1` =
izinkan model 80 kelas COCO, hanya untuk uji alur), `DETEKSI_MODEL` (mengunci model live), `FFPROBE_PATH`, dan `PRALABEL_THREAD` (thread onnxruntime pra-label,
bawaan 4; detektor pra-label terpisah dari live dan ditutup setelah 2 menit menganggur).

Diuji pengguna di browser dan ponsel (3 Des 2026, "normal semua"; tanpa angka rinci). Belum diuji: mutu pra-label pada
frame Magelang, pelatihan di Colab dari dataset hasil label UI, dan waktu satu simpan label (belum diukur).

**Membuat kredensial Google OAuth**

1. Buka Google Cloud Console, buat atau pilih proyek, lalu menu APIs & Services, OAuth consent screen (isi nama
   aplikasi dan email dukungan; mode Testing cukup, tambahkan email Anda sebagai Test user).
2. APIs & Services, Credentials, Create Credentials, OAuth client ID, jenis **Web application**.
3. Authorized JavaScript origins: `http://localhost:3005`.
4. Authorized redirect URIs: `http://localhost:3005/api/auth/callback/google`. (Alamat dasar = `BETTER_AUTH_URL`, jalur
   `/api/auth/callback/google` ditetapkan Better Auth; port 3005 = `PORT` di `.env.example`. Bila port atau domain
   berbeda, ganti keduanya, juga `BETTER_AUTH_URL`. Selain localhost, Google mewajibkan HTTPS.)
5. Salin Client ID dan Client secret ke `.env` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`; tanpa spasi di ujung),
   isi `SUPER_ADMIN_EMAILS` dengan email Google Anda (admin pertama), lalu mulai ulang `bun run dev`.

**Fitur makuro yang DIMATIKAN** (kode tetap ada, hanya tidak didaftarkan/diuji; pengembalian = porting ke SQLite):
analitik (visit/login/rate-limit), API key dan MCP, retensi dan scheduler, demo/anonymous, penyimpanan S3/avatar,
PostgreSQL tertanam (`server/local-pg`, `server/local-s3`) dan CLI `init/backup/doctor/start` yang
mengandalkannya, serta halaman dev console `/dev/*`, `/dashboard`, `/profile`, landing `/`. Rincian dan alasan ada di
plan. Tes fitur itu dipindah ke `tes-dimatikan/` (lihat README di dalamnya). `bun run db:migrate` hanya memuat modul
`server/db` (yang memigrasi sendiri).

## Untuk AI agent

Dokumentasi ini adalah satu-satunya sumber dan bisa dibaca tanpa JavaScript:

- `GET /README.md` — file ini apa adanya (`text/markdown`), juga `/llms-full.txt` (`text/plain`).
- `GET /llms.txt` — indeks singkat (judul, ringkasan, daftar bagian, endpoint untuk agent), dibangkitkan dari heading README.
- `GET /api/version` — `{ name, version, env, bun }`, publik.
- `GET /api/openapi.json` — spec OpenAPI 3 untuk API REST, butuh API key apa pun yang valid (tanpa key → `401 API_KEY_REQUIRED`). Isinya hanya endpoint yang boleh dipanggil key tersebut; scope tiap operasi ada di field `x-required-scope`.
- API dipakai dengan header `X-API-Key: mk_live_…` atau `Authorization: Bearer mk_live_…`; scope per route ada di bagian **API keys**. Semua error API berbentuk JSON `{ error, code, status, requestId }`.
- Fitur produk dibangun di area `/app` (halaman) dan `/api/app/*` (endpoint), keduanya butuh login — lihat **Membangun fitur produk (`/app`)**. `/dev` khusus operasional, `/dashboard` khusus admin.
- Server MCP di `/api/mcp` (Streamable HTTP) menerima API key ber-scope `mcp`; katalog tool ada di bagian **Dev console → Tools & MCP**.

Untuk mesin pencari: `/robots.txt` (area login, konsol, dan API ditutup) dan `/sitemap.xml` dibangun dari `APP_URL`, sedangkan landing punya meta Open Graph/Twitter, `og:image` (`/og.png`, 1200×630), dan `canonical` — jadi set `APP_URL` ke origin publik di produksi.

Ketiga URL dokumentasi dilayani sebelum SSR, ber-ETag (`304` bila tidak berubah), tidak dihitung sebagai kunjungan, dan tetap tersedia saat mode maintenance.

## Apa yang sudah ada

| Fitur | Detail |
|---|---|
| **Single-port** | API + SSR dalam satu Elysia server, dev dan prod identik |
| **Type safety end-to-end** | Eden Treaty: tipe client diekstrak dari route Elysia, tanpa codegen |
| **Auth lengkap** | Better Auth: Google OAuth, email+password, multi-session, sistem role |
| **SSR tanpa waterfall** | React Router v8 loader berjalan server-side, session tersedia di loader |
| **ORM type-safe** | Drizzle ORM + PostgreSQL, schema-as-code, migration files, Drizzle Studio |
| **Penyimpanan file** | S3-compatible lewat `Bun.S3Client`; RustFS lokal otomatis tanpa server terpisah, foto profil siap pakai |
| **UI kit terkonfigurasi** | Mantine v9, TanStack Query, Zustand, Biome — semua sudah terhubung |
| **Dev console `/dev`** | 14 halaman operasional: users, sessions, posts, API keys, DB schema, log pengunjung/login/rate-limit/server/audit, file health, tools, settings — badge hidup di sidebar |
| **API keys** | Kunci `mk_live_…` ber-scope, kedaluwarsa, rotasi dengan masa tenggang, IP allow-list, rate limit per kunci, jejak pemakaian + rollup harian, kunci pribadi per user |
| **Observability** | Visitor/login/rate-limit log dengan geo & perangkat, audit trail semua aksi admin, buffer log server, retensi otomatis, mode maintenance, feature flags |
| **Error yang konsisten** | Halaman 404/401/403/5xx bermerek (sidebar tetap tampil di konsol), error API selalu `{ error, code, status, requestId }`, fallback HTML bila SSR gagal |
| **Ramah AI agent** | `/README.md` + `/llms.txt` teks polos, server MCP ber-API-key, tool file health agar konteks agent tidak meledak |

## Stack

| Layer | Tech | Versi |
|---|---|---|
| Runtime | Bun | 1.4.x |
| Backend | Elysia + Eden Treaty | 1.4.x |
| Auth | Better Auth (Drizzle adapter) | 1.7.x |
| ORM / DB | Drizzle ORM + PostgreSQL | 0.45 / PG 18 |
| Frontend | React Router v8 SSR + React | 8.x / 19.x |
| UI | Mantine + @mantine/form | 9.6.x |
| Data fetching | TanStack Query | 5.x |
| Client state | Zustand | 5.x |
| Validation | TypeBox (API) + Zod (env) | 0.34 / 4.x |
| Tooling | Biome, Pino, TypeScript, Vite | 2.5 / 10 / 7 / 8 |

## Quick start

```bash
# 1. Install
bun install

# 2. Konfigurasi env
cp .env.example .env
# Wajib: BETTER_AUTH_SECRET (openssl rand -base64 32)
# DATABASE_URL: .env.example mengirimnya TERISI ke localhost:5432 — KOSONGKAN (atau
#   komentari) untuk Postgres lokal otomatis, atau isi ke Postgres sendiri. Jangan
#   biarkan nilai bawaan kalau tak punya Postgres di :5432, nanti `bun run dev` gagal.
#   `bun run cli init --db=local` menuliskan .env yang benar untuk kamu.
# Opsional: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
# Opsional: HOST (interface yang di-bind; default 0.0.0.0 = semua interface,
#   set 127.0.0.1 agar port tidak terekspos ke jaringan di belakang reverse proxy)
# Wajib di belakang reverse proxy/LB/Cloudflare: TRUSTED_PROXIES (IP/CIDR proxy, lihat "Rate limiting")

# 3. Database (pilih satu)
# Opsi A — tanpa Postgres: biarkan DATABASE_URL kosong, unduh runtime sekali
#   (migrasi otomatis saat boot, lihat "Database: dari lokal ke produksi"):
#   bun run cli init --db=local
# Opsi B — pakai Postgres yang sudah ada:
#   psql -c "CREATE DATABASE makuro_template;" && bun run db:migrate
# Opsi C — spin up lokal dengan Docker:
#   docker compose --profile local-db up -d && bun run db:migrate

# 4. Dev server (single port, HMR)
bun run dev   # → http://localhost:3005

# 5. Production
bun run build
bun run start
```

## Scripts

| Script | Fungsi |
|---|---|
| `bun run dev` | Dev server satu port (Elysia + Vite HMR + RR SSR) |
| `bun run build` | Build client + server bundle |
| `bun run start` | Production server (`server/prod.ts`, NODE_ENV=production) |
| `bun run smoke:prod` | Build lalu boot `server/prod.ts` di port bebas dan jalankan 23 pemeriksaan black-box (`scripts/smoke-server.ts`) |
| `bun run smoke:binary` | Sama, tetapi terhadap binary hasil `build:binary` |
| `bun run smoke:coldboot` | Boot binary dari folder kosong dengan Postgres lokal (init → migrasi → start) |
| `bun run build:binary` | Build binary platform saat ini → `./makuro-template`; `-- --all` → `dist/` 4 target + `checksums.txt` |
| `bun run build:binary:demo` | Build binary instance demo → `./makuro-template-demo`; mode demo dipaku saat compile, tidak bisa dimatikan lagi |
| `bun run cli <cmd>` | CLI dari source: `init`, `doctor`, `version`, `backup`, `start` |
| `bun run typecheck` | `react-router typegen` + `tsc --noEmit` |
| `bun run lint` | Biome check |
| `bun run format` | Biome format --write |
| `bun run rebrand` | Rebrand template ke nama project sendiri (dry run; `--apply` untuk menulis) |
| `bun run db:generate` | Generate SQL migration dari Drizzle schema |
| `bun run db:migrate` | Apply migration |
| `bun run db:push` | Push schema langsung (interaktif) |
| `bun run db:studio` | Drizzle Studio |
| `bun run test` | Test suite (bun:test, `tests/`, pakai DATABASE_URL_TEST) |

## Rebrand ke project sendiri

Template ini dipakai sebagai dasar project lain, jadi penggantian nama tidak perlu cari-ganti manual:

```bash
bun run rebrand --name acme-app                          # dry run: lihat semua yang akan berubah
bun run rebrand --name acme-app --owner acme --apply     # tulis ke disk
bun install                                              # segarkan bun.lock
```

Nama lama dibaca dari `name` dan `repository.url` di `package.json`, bukan dipatok di script, jadi perintahnya tetap benar saat dijalankan ulang di project yang sudah di-rebrand. `--name` wajib dan harus kebab-case; brand (`acme-app` → `Acme`) ditebak dari segmen pertama nama — `--brand` menggantinya, `--old-brand` menimpa tebakan untuk sisi lama. Tanpa `--owner`, owner GitHub di slug repo dibiarkan apa adanya.

**Dry run adalah default:** tanpa `--apply` script hanya mencetak setiap file dan baris yang akan berubah, tidak menulis apa pun. `--apply` menolak berjalan di working tree yang kotor (file untracked tidak masalah), supaya `git diff` tetap bisa dipakai untuk review dan `git checkout .` untuk membatalkan semuanya sekaligus. File biner dan `bun.lock` dilewati — jalankan `bun install` setelahnya.

Token huruf kecil `makuro` **tidak** diganti otomatis: ia tertanam di identifier JavaScript, nama header internal, nama server MCP, kunci localStorage, nama env var `MAKURO_*`, dan kredensial contoh Postgres, di mana penggantian tekstual justru merusak kode. Barisnya dicetak sebagai daftar untuk kamu putuskan sendiri. Setelah `--apply`, script juga mengingatkan bahwa nama database Postgres lokal ikut berganti (cluster lama di `./data/pg` masih memegang database dengan nama lama) dan bahwa `.env` tidak tracked sehingga tidak ikut disentuh.

## Binary distribution (tanpa Bun di server)

```bash
# Pasang dari GitHub Release (deteksi OS/arch, verifikasi sha256, → ~/.local/bin)
curl -fsSL https://raw.githubusercontent.com/bipprojectbali/makuro-template/main/install.sh | sh
#   MAKURO_VERSION=v0.1.0   pin versi (default: rilis terbaru)
#   MAKURO_INSTALL_DIR=…    folder tujuan (default: ~/.local/bin)
#   MAKURO_REPO=owner/repo  untuk fork

# Di folder app (jadi direktori kerja: .env, data/, backups/)
makuro-template init      # buat .env (secret acak), unduh runtime Postgres, initdb + migrasi
makuro-template doctor    # periksa kesiapan
makuro-template           # = start
```

Build sendiri: `bun run build:binary` → `./makuro-template` (platform saat ini), `bun run build:binary -- --all` → `dist/makuro-template-<os>-<arch>` untuk linux-x64, linux-arm64, darwin-arm64, darwin-x64 + `checksums.txt`. Push tag `v*` menjalankan `.github/workflows/release.yml` yang membangun dan mempublikasikan aset yang sama ke GitHub Release. Varian instance demo: `bun run build:binary:demo` → `./makuro-template-demo`, `bun run build:binary:demo -- --all` → `dist/makuro-template-demo-<os>-<arch>`.

| Perintah | Fungsi |
|---|---|
| `start` (default) | Jalankan server. Mode Postgres lokal: start PG + migrasi otomatis dulu; gagal dengan petunjuk `init` bila runtime belum diunduh |
| `version [--json]` | Nama, versi, platform |
| `init [--yes] [--db=local\|external] [--database-url=…] [--pg-archive=file.tgz] [--systemd] [--force]` | Siapkan `.env`, runtime PG (atau `--pg-archive` untuk offline), database, dan opsional unit systemd |
| `doctor [--json]` | Cek lingkungan, `.env`, koneksi DB, runtime PG, migrasi pending, disk, port, umur backup; exit 1 bila ada ❌ |
| `backup [--out=dir] [--keep=7]` | Backup cold folder data PG lokal (hentikan server dulu), simpan N terakhir |
| `upgrade [--version=vX.Y.Z] [--check]` | Self-update dari GitHub Release dengan verifikasi sha256 |

Dari source: `bun run cli <perintah>`.

**systemd:** `makuro-template init --systemd` menulis `./makuro-template.service` (`User=` user saat ini, bukan root — Postgres menolak berjalan sebagai root) lalu mencetak langkah `sudo cp … /etc/systemd/system/` dan `sudo systemctl enable --now makuro-template`.

**Satu file, tidak ada dependensi eksternal:**

```
makuro-template   ← binary ~130 MB — semua embedded:
                     • Bun runtime (JavaScriptCore)
                     • Server code (Elysia, Better Auth, Drizzle)
                     • React Router SSR bundle
                     • Seluruh static assets (CSS, JS, favicon, dll)
                     • Migrasi database
                    (runtime Postgres lokal tidak di-embed — diunduh saat init)
```

Seperti Go binary: copy satu file ke server, langsung jalan. Tidak perlu `build/`, tidak perlu Node/Bun, tidak perlu `npm install`.

**Verifikasi sebelum deploy:** `bun run smoke:binary` membangun binary, menjalankannya di port acak dengan `NODE_ENV=production`, lalu memeriksa versi, SSR landing/login, redirect guard, favicon, probe, halaman 404, JSON 404 API, Better Auth, penolakan API key palsu dan MCP anonim, `/README.md`, `/llms.txt`, meta OG landing, `/robots.txt`, `/sitemap.xml`, gambar OG, apple-touch-icon, header rate limit, `X-Forwarded-For`/`X-Real-IP` palsu dari klien tak tepercaya yang diabaikan, dan aset client ber-cache immutable. `bun run smoke:prod` melakukan hal yang sama untuk mode skrip (`bun run start`). Keduanya keluar dengan kode ≠ 0 bila ada yang gagal.

**NODE_ENV:** binary men-default `NODE_ENV=production`, tetapi Bun otomatis memuat `.env` dari direktori kerja — bila file itu berisi `NODE_ENV=development`, binary berjalan dalam mode development (detail error API terbuka, tanpa log file) dan mencetak peringatan saat start. Di server, gunakan `.env` tanpa `NODE_ENV` atau set `production`.

> **Teknik:** SSR bundle di-embed via static `import * as ssrBuild from '../build/server/index.js'` — Bun bundler mengikuti static import dan mem-bundle seluruh dependensi (`@react-router/node`, `react-dom`, dll) ke dalam binary. `--asset ./build/client` embed seluruh direktori client ke VFS (tersedia di runtime sebagai `client/` — satu level parent directory di-strip). `inlineDynamicImports: true` di Vite memastikan SSR bundle adalah satu file tunggal tanpa dynamic chunk splits.

> **Catatan:** Binary lebih besar (~130 MB) karena embed Bun runtime (JavaScriptCore). Trade-off yang sama dengan semua single-binary JS runtimes (Deno, Node SEA).

## Database: dari lokal ke produksi

Satu dialect (PostgreSQL) di semua tahap — yang berganti hanya siapa yang menjalankan Postgres.

**Postgres lokal otomatis** aktif bila `DATABASE_URL` kosong atau `LOCAL_PG_DIR` diset. Bila `DATABASE_URL` diisi, perilaku sama seperti biasa.

- Runtime PostgreSQL 18.4 dari paket npm `@embedded-postgres/<os>-<arch>` (MIT), diunduh sekali saat `init` (±53 MB, dengan progres: persen/kecepatan/ETA), hash sha512 di-pin di binary. Disimpan di cache global `~/.cache/makuro-template/pg/18.4.0/<platform>` (`XDG_CACHE_HOME` dihormati), dipakai bersama semua folder app dengan nama package sama.
- **Unduhan lambat?** `registry.npmjs.org` bisa lambat/stall di sebagian wilayah. Alihkan ke mirror lebih dekat lewat `MAKURO_PG_REGISTRY` (checksum sha512 tetap diverifikasi, jadi aman):

  ```bash
  MAKURO_PG_REGISTRY=https://registry.npmmirror.com bun run cli init --db=local
  ```

  Atau unduh tarball sendiri (curl mendukung resume `-C -`) lalu pasang offline: `bun run cli init --db=local --pg-archive=<file.tgz>`.
- Data di `./data/pg` (`LOCAL_PG_DIR`), port `54329` (`LOCAL_PG_PORT`), nama database = nama package `makuro_template` (ubah dengan `LOCAL_PG_DB`; test memakai `<nama>_test`). Tanpa listener TCP: koneksi hanya lewat unix socket di direktori 0700 milik user (`/tmp/makuro_template-pg-<uid>`, ubah dengan `LOCAL_PG_SOCKET_DIR`), sehingga user lain di mesin yang sama tidak bisa masuk. Zona waktu database selalu UTC. Postmaster yatim dari proses yang di-`kill -9` dihentikan otomatis saat start berikutnya. Migrasi berjalan otomatis saat boot (dev, `start`, binary).
- Platform: linux-x64, linux-arm64 (glibc), darwin-arm64, darwin-x64. musl/Alpine tidak didukung untuk mode lokal.
- Postgres menolak berjalan sebagai root — jalankan app sebagai user biasa.
- Lihat struktur/data: `bun run db:studio` (Drizzle Studio) otomatis menunjuk cluster embedded lewat unix socket saat `DATABASE_URL` kosong — nyalakan `bun run dev` dulu agar socket-nya ada. Dengan `DATABASE_URL` terisi, Studio memakai database itu.

**Tangga pertumbuhan:**

1. **Dev** — `bun run dev` dengan `DATABASE_URL` kosong: PG lokal start sendiri.
2. **Produksi kecil** — satu VPS: binary + PG lokal + `init --systemd`, `backup` terjadwal (cold: hentikan service sebentar).
3. **Membesar** — Postgres Docker atau terkelola: pindahkan data, isi `DATABASE_URL`, selesai.

**Pindah ke Postgres Docker/terkelola** — pakai `pg_dump` dengan versi mayor yang sama (18), jangan salin folder data mentah (locale/glibc bisa berbeda):

```bash
# Saat PG lokal berjalan (app aktif)
PGSOCK=/tmp/makuro_template-pg-$(id -u)   # atau nilai LOCAL_PG_SOCKET_DIR
docker run --rm --user "$(id -u)" -v "$PGSOCK:$PGSOCK" postgres:18 \
  pg_dump -h "$PGSOCK" -p 54329 -U postgres makuro_template > dump.sql
# Restore ke tujuan, lalu set DATABASE_URL di .env dan restart
psql "$DATABASE_URL" < dump.sql
```

**Docker:** `docker compose up -d app` menjalankan app lengkap dengan Postgres + RustFS di dalam container, datanya di volume `app_data`. `docker build .` menghasilkan image embedded — runtime Postgres/RustFS sudah ter-bake, jadi container baru boot tanpa mengunduh apa pun; `docker build --target runtime .` memberi image tipis untuk database/S3 eksternal. Modenya tetap ditentukan ada/tidaknya `DATABASE_URL`/`S3_ENDPOINT`. Image berjalan sebagai `USER bun` dengan `VOLUME /app/data`. Untuk database eksternal, migrasi tidak ikut jalan saat boot — jalankan `bun run db:migrate` sendiri.

## Penyimpanan file (S3)

Satu API untuk file, gambar, dan dokumen: `storage()` dari `server/storage` mengembalikan `Bun.S3Client` bawaan Bun (tanpa AWS SDK) yang terarah ke bucket app. Kodenya sama untuk semua backend S3-compatible.

```ts
import { storage, storageEnabled } from '../storage';

await storage().write(`docs/${id}.pdf`, file, { type: 'application/pdf' });
const url = storage().presign(`docs/${id}.pdf`, { expiresIn: 3600 }); // tautan sementara
await storage().delete(`docs/${id}.pdf`);
```

**Storage lokal otomatis** aktif bila `S3_ENDPOINT` kosong: app menjalankan [RustFS](https://github.com/rustfs/rustfs) 1.0.1 (Apache-2.0) sebagai child process, sama seperti Postgres lokal, jadi tidak perlu menjalankan server storage sendiri.

- Runtime diunduh sekali (`init`, atau otomatis saat `bun run dev`/test) dari GitHub Release RustFS dengan sha256 yang di-pin, ke `~/.cache/makuro-template/rustfs/1.0.1/<platform>` (~88 MB), dengan progres langsung (persen/MB/kecepatan/ETA). Ekstraksi memakai `unzip`, jadi pastikan `unzip` terpasang. Server tanpa internet: `init --s3-archive=<zip>` memakai arsip yang diunduh manual (sha256 tetap diverifikasi).
- Unduhan lambat? Rilis GitHub bisa lambat/stall di sebagian wilayah — alihkan ke mirror lewat `MAKURO_RUSTFS_RELEASES` (checksum sha256 tetap diverifikasi), mis. `MAKURO_RUSTFS_RELEASES=https://mirror.example/rustfs/1.0.1 bun run cli init`.
- Data di `./data/s3` (`LOCAL_S3_DIR`), port `54330` (`LOCAL_S3_PORT`), hanya `127.0.0.1`. Kredensial acak dibuat saat boot pertama dan disimpan di `<LOCAL_S3_DIR>/keys.json` (mode 0600). Nama bucket = nama package (ubah dengan `LOCAL_S3_BUCKET`), test memakai `<bucket>-test`.
- Platform: linux-x64, linux-arm64, darwin-arm64. darwin-x64 belum didukung, jadi isi `S3_ENDPOINT` dengan S3 eksternal.
- RustFS tidak mengunci volume sendiri. App mencegah dua instance dengan memeriksa port dan `<LOCAL_S3_DIR>/rustfs.pid`, jadi jangan menjalankan RustFS lain di direktori yang sama.
- Gagal lunak: bila RustFS tidak bisa start, app (dan `init`) tetap jalan dengan peringatan, dan fitur upload membalas `503 STORAGE_DISABLED`. `doctor` menampilkannya di grup "Storage" sebagai peringatan, bukan error.

**S3 eksternal** (AWS S3, Cloudflare R2, MinIO, RustFS terpisah): isi `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, dan opsional `S3_REGION` (default `us-east-1`). Bucket harus sudah ada. Pindah dari lokal: salin objek dengan klien S3 apa pun (mis. `aws s3 sync`), lalu isi env dan restart.

**Foto profil** memakai storage ini:
- `POST /api/app/avatar` (multipart, field `file`, maks 2 MB; PNG/JPEG/WEBP/GIF dicek dari isi file, SVG ditolak) → `{ image }`.
- `DELETE /api/app/avatar` → `{ image: null }`.
- Gambar dilayani publik di `GET /api/storage/avatars/<userId>/<file>` dengan cache `immutable` (nama file acak per unggahan).
- Foto lama dihapus dari storage saat diganti, dihapus, atau saat akunnya dihapus (oleh user sendiri maupun admin).
- Foto dari URL luar (mis. foto akun Google lama) tetap tampil dan bisa dihapus, tetapi halaman Profil tidak lagi menyediakan isian URL foto.

## Struktur project

```
app/                    React Router app (SSR)
  root.tsx              Provider (Mantine, TanStack Query, Modals) + ErrorBoundary root
  entry.server.tsx      Streaming SSR + handleError (404 senyap, sisanya ke pino)
  routes.ts             Konfigurasi route (per-role layout guards)
  routes/
    home.tsx            Landing page (angka hidup dari server/landing-stats.ts)
    login.tsx  go.tsx   Login/signup, post-auth resolver ke home role
    app/  admin/        Area /app + /profile dan /dashboard (layout + ErrorBoundary ber-sidebar)
    super/              Area /dev: 14 halaman konsol super-admin
  components/
    AppFrame.tsx frame/ Shell sidebar (nav model, badge, brand header)
    errors/             ErrorPage (standalone), ErrorPanel, AreaErrorBoundary
    logs/               Komponen bersama halaman log: StatTile, BreakdownPanel, LogCells, DetailParts
    api-keys/ users/ sessions/ posts/ settings/ profile/ … komponen per halaman
  lib/                  Klien API bertipe per domain (*-api.ts), error-page.ts, theme, query
server/
  env.ts                Env vars divalidasi Zod
  auth.ts               Better Auth (Drizzle adapter, admin + apiKey plugin)
  guard.ts              requireRole / requireAnyRole / resolveActor (sesi atau API key)
  permissions.ts roles  ROLES, homeFor(role), rekonsiliasi super-admin dari env
  api/
    index.ts            Elysia app: error plugin → rate limit → maintenance → api key → router
    *.ts  *.query.ts    Route handler (≤150 baris) dan query per domain
  api-keys/             scopes, plugin (onRequest), service/query, usage + rollup harian
  api-error.ts          Bentuk JSON error seragam + requestId
  error-page.ts         HTML fallback 500/503 tanpa React
  readme.ts             /README.md, /llms.txt, /llms-full.txt dari satu sumber
  http-probes.ts        favicon.ico, .well-known, apple-touch-icon sebelum SSR
  seo.ts                /robots.txt dan /sitemap.xml dari APP_URL sebelum SSR
  sidebar-badges.ts     Counter badge sidebar /dev (cache 15 dtk)
  settings*.ts          app_setting: auth, rate limit, retensi, maintenance, flags, branding
  middleware/           client-ip, visitor (+geo, UA), rate-limiter, maintenance
  mcp/                  Server MCP + tool (status, log, DB, file health)
  file-health/          Pemindai ukuran file / risiko konteks agent
  db/
    schema.*.ts         Drizzle schema per concern (auth, app, logs, keys)
    migrations/         SQL migration idempotent (0001…0012)
  http-bridge.ts        Node ↔ Fetch Request/Response bridge
  dev.ts  prod.ts       Dev server (Vite middleware) dan Bun.serve produksi
tests/                  bun:test, mirror struktur server/ (DATABASE_URL_TEST)
tools/                  Skrip bantu (`*.ts`) dan `tools/python/` (ekspor/verifikasi ONNX)
public/  storage/       Aset statis; data lokal (`storage/app.db`, tidak masuk git)
models/                 Bobot `*.pt` (yolo26n, yolo26s, rtdetr-l); tidak masuk git
latih/                  Panduan dan data latih model (`latih/PANDUAN.md`)
riset/                  Riset lama (dibekukan): `riset/asset/` (YOLO, Python), `riset/sumo/` (SUMO)
plan/  laporan/         Plan fitur dan laporan
```

Semua perintah dijalankan dari akar repo: `bun run dev`, `bun test ./tests/<berkas>`, `bunx tsc --noEmit -p .`.

## Cara single-port bekerja

**Dev** (`server/dev.ts`): Node `http` server di satu port. `/api/*` ke Elysia; sisanya ke Vite dev middleware (assets + HMR), lalu ke React Router SSR handler (`virtual:react-router/server-build`).

**Prod** (`server/prod.ts`): `Bun.serve` di satu port. `/api/*` → Elysia, static assets dari `build/client` dengan immutable cache, sisanya → compiled React Router server build.

Karena FE dan BE satu origin: Eden client dan Better Auth client pakai relative URL — tanpa CORS, cookies langsung bekerja.

## Auth & roles

Sistem role: `user` → `admin` → `super-admin`. Role tersimpan di tabel `user` via Better Auth admin plugin.

| Role | Home | Area |
|---|---|---|
| `user` | `/app` | Fitur produk (`/app`), profil, keamanan akun, sesi perangkat, API key pribadi |
| `admin` | `/dashboard` | Dashboard, manajemen user (ban, role change), API key pribadi |
| `super-admin` | `/dev` | Overview, users, sessions, posts, DB schema, visitor/login/rate-limit/server/audit logs, file health, tools & MCP, settings |

Area `/app` dan `/profile` terbuka untuk semua role yang sudah masuk; admin dan super-admin membukanya lewat tautan **App** di sidebar.

Google OAuth: set `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`. Authorized redirect URI di Google Console: `${BETTER_AUTH_URL}/api/auth/callback/google`.

**Ban & hapus akun — apa yang dilihat user.** Better Auth sendiri hanya menolak *pembuatan sesi baru* untuk user yang diblokir; template ini melengkapinya:

- Saat admin memblokir (`POST /api/admin/users/:id/ban`), semua sesi aktif user itu dicabut seketika (tercatat di audit). Request berikutnya dari perangkat user diarahkan ke `/login?notice=session` dengan pesan bahwa sesi berakhir.
- Bila user yang diblokir masih memegang sesi (misalnya diblokir lewat jalur lain), guard (`server/guard.ts`) menolaknya dan mengarahkan ke **`/banned`**: halaman yang menampilkan alasan, apakah permanen atau sampai kapan (dengan hitung mundur), langkah yang bisa dilakukan, tautan dukungan dari branding, tombol keluar, dan ke beranda. Ban yang sudah lewat waktunya diperlakukan sebagai dicabut.
- Saat mencoba masuk lagi, halaman login menerjemahkan kode Better Auth (`BANNED_USER`, `INVALID_EMAIL_OR_PASSWORD`, `USER_NOT_FOUND`, …) ke pesan bahasa Indonesia yang actionable; login Google yang ditolak kembali ke `/login?error=<kode>` (bukan halaman error mentah Better Auth) berkat `errorCallbackURL`.
- User yang **dihapus permanen** kehilangan sesinya (cascade), sehingga perangkatnya mendapat notice "sesi berakhir" di login; mencoba masuk dengan email lama menghasilkan "akun tidak ditemukan", dan login Google akan membuat akun baru yang bersih. Tidak ada jejak yang disimpan tentang akun yang dihapus (selain audit log admin).

## Membangun fitur produk (`/app`)

Template ini dipakai sebagai dasar project lain, jadi fitur produk punya satu tempat default:

- **Halaman** — `app/routes/app/<nama>.tsx`, didaftarkan sebagai child layout `routes/app/layout.tsx` di `app/routes.ts`, plus item `NAV` di layout itu. Setiap loader **wajib** memanggil `requireUser(request)` (`server/guard.ts`), atau `requireAnyRole(request, [...])` bila fitur khusus role tertentu — loader layout dan halaman berjalan paralel, jadi guard layout saja tidak melindungi data halaman. `tests/app-routes.test.ts` memeriksa ini.
- **Endpoint** — tambahkan ke `server/api/app.ts` (prefix `/api/app`); semua route di sana otomatis menolak pemanggil tanpa sesi dengan `401 UNAUTHORIZED`. Contoh: `GET /api/app/whoami` → `{ userId, name, role }`. Batasan per role: cek `actor.role` di handler dan kembalikan 403. Dari client pakai Eden: `client.api.app.whoami.get()` (`app/lib/eden.ts`).
- **API key** — `/api/app/*` dipetakan ke scope `app:read` (GET/HEAD) dan `app:write` (lainnya), tersedia untuk semua role.
- `/dev` untuk operasional dan `/dashboard` untuk admin — jangan taruh fitur produk di sana.

## Simulasi (`/app/simulasi`)

Halaman untuk menjalankan simulasi lampu lalu lintas di SUMO (folder `riset/sumo/`) dari browser.

- **Peran:** khusus `super-admin` (menu Simulasi tersembunyi untuk peran lain; endpoint menolak dengan 403).
- **Endpoint** (`/api/app/simulasi`, `server/api/simulasi.ts`): `GET /status`, `GET|POST /skenario`, `PUT|DELETE /skenario/:id`, `POST /rencana`, `POST /jalankan`, `GET /tugas`, `POST /tugas/batal`, `GET /hasil`, `GET|DELETE /hasil/:hid`. Aksi dicatat di audit `simulasi.*`.
- **Cara kerja:** server memanggil `riset/sumo/simulasi_ui.py` di `.venv` (JSONL progres). Satu simulasi berjalan sekaligus dan saling menolak dengan tugas berat lain (live, banding model, pra-label). Maks 4 algoritma x 5 seed (20 run); pemanasan 10 menit dan ukur 30 menit (60 menit pilihan). Batal atau batas waktu menghentikan proses beserta `sumo.exe`.
- **Env** (lihat `.env.example`): `SIMULASI_DIR` (bawaan `storage/simulasi`; maks 50 skenario dan 100 hasil) dan `SIMULASI_SUMO_HOME` (diteruskan sebagai `SUMO_HOME`; kosong = pakai env sistem).
- **Syarat:** SUMO terpasang dan paket `traci` bisa diimpor dari `SUMO_HOME\tools` oleh Python `.venv` (`LATIH_PYTHON`). Tanpa itu halaman menampilkan status SUMO tidak tersedia.
- **Peringatan:** hasil adalah simulasi dengan arus yang Anda isi; arus jenuh dan bobot PCU masih perkiraan. Bukan kinerja nyata. Tampilan browser/ponsel belum diuji.

## Pola per jam di Layar pantau simpang (Tahap 5, 16 Des 2026)

Kartu baris penuh "Pola per jam" di `/app/pantau/:simpangId` (menggantikan placeholder "segera hadir"): profil arus per jam (24 batang), strip jam macet, komposisi jenis kendaraan per jam, dan satu kalimat otomatis. Semua peran login boleh melihat. Semua angka adalah **hitungan mesin, belum dikoreksi** (di antrean padat hanya sebagian kendaraan terdeteksi) dan **indeks macet eksperimental** (ambang `PANTAU_*`, belum disepakati). Bobot PCU placeholder. Status: kode siap, menunggu uji pemilik di browser.

- **Endpoint** `GET /api/app/simpang/:id/pola?hari=7|14|30&kaki=<kameraId opsional>`: `no-store`, cache memori 5 menit per (simpang, hari, kaki), simpang tidak ada = 404 seragam, `hari` di luar {7, 14, 30} atau `kaki` bukan kaki simpang itu = 400. Hanya membaca `sampel_menit`; tanpa URL kamera dan tanpa frame. Logika murni di `server/analisis/pola.ts` (pemuat: `muat-pola.ts`), fungsi indeks macet bersama dengan ringkasan pantau (`indeksMenit` di `server/simpang/ringkasan.ts`).
- **Zona waktu**: kolom baru `simpang.zona_waktu` (IANA). Migrasi `0007_loving_maestro.sql` hanya `ADD COLUMN` (bawaan `Asia/Jakarta`) lalu mengisi `Asia/Makassar` untuk simpang yang `daerah`-nya memuat "Denpasar". Jam lokal dihitung dengan `Intl.DateTimeFormat`, bukan jam server; UI menampilkan WIB/WITA/WIT. Belum ada UI untuk mengubah zona (ubah lewat DB atau minta fitur).
- **Aturan data**: sel = (hari lokal, jam lokal, kaki) valid bila >= 30 menit berdata (menit tanpa baris = celah, bukan nol); arus = masuk / menit berdata x 60 (kendaraan/jam), median antarhari; jam berprofil bila >= 2 hari valid; P25-P75 hanya bila >= 5 hari; komposisi tanpa persen bila < 200 kendaraan tercatat. Data per jenis ada sejak ±15 Des 2026, jadi di awal sebagian besar jam kosong (berpola garis, bukan nol).
- **Migrasi di DB Anda**: otomatis saat `bun run dev` dijalankan ulang (migrasi berjalan saat `server/db` dimuat). Cadangkan `storage/app.db` dulu bila ragu; migrasi hanya menambah satu kolom.
- **Pratinjau dengan data sintetis** (tanpa menyentuh `storage/app.db`): dari akar repo, buat DB sementara lalu jalankan server terpisah di port lain.
  1. `bun tools/seed-pola-demo.ts --db "%TEMP%\pola-demo.db"` (menolak jalur `storage/app.db` termasuk lewat symlink/nama lain, dan menolak DB yang berisi data selain data demo; mengisi simpang `demo-pola` dengan 2 kaki dan 7 hari data sintetis).
  2. Server pratinjau (PowerShell): `$env:DATABASE_FILE="$env:TEMP\pola-demo.db"; $env:PORT="3077"; bun run dev`, lalu buka `http://localhost:3077/app/pantau/demo-pola` (butuh login Google seperti biasa dan `BETTER_AUTH_URL` yang cocok dengan alamat itu; bila tidak cocok, pakai tes `bun test tests/pola-komponen-ssr.test.ts`). Jangan memakai port 3005.
  3. Hapus berkas `.db` sementara setelah selesai.
  Data demo sintetis, bukan bukti akurasi.
- **Tes**: `tests/analisis/pola.test.ts` (WIB/WITA, tengah malam, menit berdata, median, episode dan celah, komposisi, kalimat), `tests/simpang-pola-api.test.ts` (endpoint, migrasi 0007, seed menolak app.db), `tests/pola-komponen-ssr.test.ts`.

## Mode demo

Halaman `/login` dan hero halaman utama menampilkan satu tombol **Coba sebagai …** per role yang ditawarkan server (semua `ASSIGNABLE_ROLES`, jadi `super-admin` tidak termasuk — role itu hanya dari `SUPER_ADMIN_EMAILS`). Tombolnya memasukkan pengunjung sebagai user anonim sementara (Better Auth `anonymous`, `user.isAnonymous = true`) dengan role yang dipilih dan data contoh, lalu mendarat di beranda role itu (`homeFor`: `user` → `/app`, `admin` → `/dashboard`). Daftar role datang dari `GET /api/demo`, jadi menambah role di `ASSIGNABLE_ROLES` otomatis menambah tombolnya. Gunanya: QC manual tiap area bisa dilakukan tanpa menyiapkan akun per role, dan mendemokan app ke orang lain cukup satu klik. Pengunjung yang sudah di demo bisa berpindah role tanpa keluar dulu (sesi yang sama dipakai ulang), dan banner sisa waktu + tombol keluar tampil di `/app` maupun `/dashboard`. Setelah masa berlaku habis (default 24 jam, 1–168 jam) sesi demo dianggap keluar dan job per jam menghapus user beserta datanya (cascade). Saklar dan masa berlaku diatur super-admin di `/dev/settings`; user demo tidak ikut statistik/daftar user admin.

| Endpoint | Akses | Respons |
|---|---|---|
| `GET /api/demo` | publik | `{ enabled, ttlHours, roles }` (`roles` = role yang bisa dicoba) |
| `POST /api/demo/start` | publik | body opsional `{ role }` (tanpa body → `user`). `200 { redirect }` + cookie sesi, `redirect` = beranda role itu (`/app`, `/dashboard`); sesi demo yang masih aktif dipakai ulang dengan role baru, yang kedaluwarsa diganti sandbox baru. `400 INVALID_ROLE` (role di luar daftar — ditolak, bukan diturunkan diam-diam), `403 INVALID_ORIGIN` (header `Origin` dari situs lain), `404 DEMO_DISABLED`, `409 ALREADY_SIGNED_IN` (sudah masuk dengan akun biasa), `429 DEMO_RATE_LIMITED` (maks. 5 per 10 menit per IP, dengan `Retry-After`) |
| `PUT /api/settings/demo` | super-admin, teraudit | body `{ enabled, ttlHours: number \| null }` (`null` = default) |

`POST /api/auth/sign-in/anonymous` tidak bisa dipanggil lewat HTTP (`404`); demo hanya dimulai lewat `/api/demo/start`, yang memeriksa saklar dan batas IP. Aksi sensitif dari user demo ditolak `403 DEMO_RESTRICTED` dengan pesan yang menjelaskan alasannya: API key, ganti email/password, reset password, verifikasi email, foto profil, dan menautkan akun sosial. Termasuk juga seluruh konsol admin (`/api/admin`) — pengunjung demo boleh memegang role `admin`, jadi router itu tetap ditutup agar nama dan email user asli tidak terbuka untuk pengunjung anonim. `/dev` tidak perlu entri karena butuh super-admin, yang tidak bisa dipegang akun demo.

Untuk app turunan:

- **Data contoh** — isi `seedDemo(userId)` di `server/demo/seed.ts`. Tabel baru milik user wajib punya FK ke `user.id` dengan `onDelete: 'cascade'` agar ikut terhapus saat demo berakhir.
- **Aksi terlarang** — tambahkan entri `{ method?, prefix, reason }` ke `DEMO_BLOCKED` di `server/demo/restrict.ts`, atau di handler: `const denied = assertNotDemo(actor); if (denied) return status(403, denied);`.
- **Instance demo khusus** — `bun run build:binary:demo` menghasilkan binary terpisah `./makuro-template-demo` dengan mode demo dipaku saat compile: tidak bisa dimatikan lewat env var (`MAKURO_DEMO=0`) maupun saklar `/dev/settings`, hanya masa berlakunya yang masih bisa diatur, dan banner start menandainya `[DEMO BUILD — demo mode forced on]`. Pakai ini agar instance demo publik terpisah dari produksi. Untuk mencoba mode demo tanpa build, jalankan dev dengan `MAKURO_DEMO=1`.

## Visitor analytics

Setiap page navigation (bukan `/api/*`, aset, atau loader `.data`) dicatat ke `visit_log` oleh `server/middleware/visitor.ts` dan ditampilkan di `/dev/visits` (super-admin): statistik, breakdown negara/perangkat/browser/OS/halaman/referer, filter, detail per kunjungan, hapus massal, dan export CSV.

Data yang dikumpulkan per kunjungan: IP, path, referer (query string dibuang), user login, tipe bot (`isbot`), browser/OS/versi dan jenis perangkat (parser in-house + Client Hints di `visitor-ua.ts`), bahasa (`Accept-Language`), serta negara/wilayah/kota.

**Negara & kota dibaca dari header proxy** — tidak ada database GeoIP atau lookup pihak ketiga. Pastikan app berjalan di belakang salah satu:

| Proxy | Header yang dibaca |
|---|---|
| Cloudflare | `CF-IPCountry` (default), `CF-Region-Code`, `CF-IPCity` (aktifkan *Managed Transforms → Add visitor location headers*) |
| Vercel | `X-Vercel-IP-Country`, `X-Vercel-IP-Country-Region`, `X-Vercel-IP-City` |
| CloudFront | `CloudFront-Viewer-Country`, `-Country-Region`, `-City` |
| nginx + geoip2 | `X-Country-Code`, `X-Region`, `X-City` |

Tanpa header tersebut kolom geo bernilai `null`; UI menampilkan "Lokal" untuk IP privat/loopback dan "Tidak diketahui" untuk sisanya.

Di belakang proxy mana pun, **set `TRUSTED_PROXIES`** ke IP/CIDR proxy tersebut — tanpa itu IP klien yang tercatat (dan dipakai rate limit) adalah IP proxy. Lihat [IP klien & `TRUSTED_PROXIES`](#ip-klien--trusted_proxies).

Login log (`/dev/login-logs`) memakai enrichment yang sama plus kolom `method` (email / provider OAuth / impersonation / switch) dari endpoint Better Auth yang membuat sesi; API `/api/analytics/login-logs` punya bentuk yang sama (`search`, `country`, `device`, `method`, `userId`, `days`, `/stats`, `/export`, `DELETE` massal).

API (`/api/analytics/visits`, super-admin): `GET` list dengan query `page`, `limit`, `sort`, `search`, `type=human|bot`, `country`, `device`, `browser`, `os`, `days`; `GET /stats`; `GET /export` (CSV, maks. 10.000 baris, filter sama); `DELETE /:id`; `DELETE` body `{ ids: string[] }` (maks. 100).

## Dev console (`/dev`)

Konsol super-admin dengan pola yang sama di tiap halaman: loader SSR (data lengkap di paint pertama), KPI, filter, tabel + kartu mobile, drawer detail, konfirmasi aksi destruktif, notifikasi, dan audit.

- **Overview** — angka utama, peringatan (maintenance, retensi belum diatur, user banned, API key hampir kedaluwarsa, file berbahaya), aktivitas terbaru.
- **Sidebar** — tiap menu punya badge hidup dari `server/sidebar-badges.ts` (cache 15 detik, gagal lunak): nada *perhatian* berwarna (user diblokir, impersonasi aktif, migrasi tertunda, request diblokir, error server, kunci hampir habis, masalah konfigurasi) atau nada *informasi* abu-abu (jumlah user, sesi aktif, kunjungan/login/aksi 24 jam). Hover menampilkan fungsi menu dan arti angkanya.
- **Kelola**: Users (role, ban dengan alasan/durasi, impersonasi, hapus), Sessions (cabut sesi lintas user), Posts (konten contoh; pemilik atau admin), API Keys (lihat bagian di bawah), DB Schema (ERD + statistik nyata + status migrasi).
- **Log & monitoring**: Visitor Logs, Login Logs, Rate Limits, Server Logs (buffer pino di memori, `GET /api/logs`; live lewat SSE `GET /api/logs/stream`, resume via `Last-Event-ID`), Audit Log (`audit_log`: semua aksi berhak istimewa, read-only, `GET /api/audit`), File Health.
- **Tools & MCP**: status proses, katalog tool MCP + contoh `.mcp.json` (auth lewat API key ber-scope `mcp`, tombol "Buat kunci MCP"), ringkasan API, reset cache/limiter (`POST /api/ops/reset/:target`, teraudit).
- **Changelog** — `CHANGELOG.md` (Keep a Changelog) dirender sebagai timeline per versi dengan filter jenis dan pencarian. Badge sidebar kuning bila versi di `package.json` belum punya entry, abu-abu untuk jumlah perubahan di `[Unreleased]`. Dev membaca file langsung; `bun run start`/binary memakai salinan yang ter-embed saat build.
- **Settings** (`app_setting`, semua perubahan teraudit): autentikasi, rate limit, **retensi log** (usia maksimum per tabel, job harian + jalankan manual), **mode maintenance** (503 untuk semua kecuali role yang diizinkan; login tetap terbuka), **feature flags** (`isFeatureEnabled(key)` di server, `GET /api/settings` → `features` di client), **mode demo** (lihat [Mode demo](#mode-demo)), **branding** (nama, tagline, URL dukungan → sidebar, meta, login).

Migrasi yang dibutuhkan fitur-fitur ini: 0008 (audit_log), 0009 (settings), 0010 (post.updated_at), 0011 (apikey, api_key_usage), 0012 (api_key_usage_daily), 0013 (mode demo: `user.is_anonymous`, setting demo) — semuanya idempotent.

Menambah halaman `/dev` baru berarti menyentuh lima tempat sekaligus: `app/routes.ts`, `NAV` di `app/routes/super/layout.tsx`, `QuickLinks` overview, `CONSOLE_PAGES` di landing (test menjaga jumlahnya sama dengan route), dan badge di `server/sidebar-badges.ts`.

## Halaman & respons error

Semua kegagalan punya wajah yang konsisten, di UI maupun API:

- **Halaman** — `ErrorBoundary` root (`app/components/errors/ErrorPage.tsx`) merender 404/401/403/5xx dengan judul, penjelasan, langkah berikutnya, path, kode referensi, dan aksi yang relevan (kembali, muat ulang, beranda, masuk). Di dalam area ber-sidebar (`/dev`, `/dashboard`, `/app`, `/profile`) halaman yang gagal tetap menampilkan sidebar (boundary di tiap layout). Detail teknis hanya tampil di development. Judul tab ikut kode status (`404 Halaman tidak ditemukan — Traffic Light`) dan `noindex`.
- **API** — `server/api-error.ts` menyeragamkan semua error `/api/*` menjadi `{ error, code, status, requestId, method, path }`: 404 JSON untuk route/method tak dikenal (termasuk yang tadinya ditelan mount Better Auth), 422 dengan `issues[{ path, message }]` untuk validasi (tanpa dump skema), 400 body tak terbaca, 500 dengan pesan generik di produksi. Handler cukup `return status(4xx, { error, code? })`: bentuknya dilengkapi otomatis (`code` diturunkan dari status bila kosong, mis. 401 → `UNAUTHORIZED`, 403 → `FORBIDDEN`; field tambahan dipertahankan). Setiap 5xx dicatat sekali ke log dengan `requestId` yang sama seperti header `X-Request-Id`, jadi laporan user bisa langsung dicocokkan.
- **Fallback tanpa React** — bila SSR sendiri gagal, `server/error-page.ts` mengirim HTML statis (500/503, dark-mode aware, dengan kode referensi) baik di dev maupun prod; halaman pemeliharaan (503) memakai pola yang sama.

## Versi

Versi aplikasi punya satu sumber: `version` di `package.json` (dibaca `server/app-info.ts`). Nilai yang sama tampil di header sidebar konsol, halaman Tools, statistik landing, dan `GET /api/version` (publik, tanpa auth) yang mengembalikan `{ name, version, env, bun }` — cocok untuk probe deploy/uptime. Naikkan versi lewat `package.json` saja.

## API keys

Akses terprogram ke `/api/*` tanpa cookie sesi. Dikelola super-admin di `/dev/api-keys`; dibangun di atas plugin `@better-auth/api-key` (kunci di-hash, hanya prefix yang disimpan terbaca).

- **Format & header** — kunci `mk_live_…`, dikirim lewat `X-API-Key: <key>` atau `Authorization: Bearer <key>`. Nilai asli hanya ditampilkan **sekali** saat dibuat/dirotasi.
- **Scope** — tiap route memetakan ke satu scope (`server/api-keys/scopes.ts`, mis. `users:read`, `analytics:write`, `me:read`, `app:read`). Kunci tidak pernah melebihi role pemiliknya: scope di atas role ditolak saat dibuat, dan jika role pemilik turun belakangan request mendapat `403 ROLE_TOO_LOW`. Route auth dan manajemen kunci tidak bisa diakses dengan kunci; MCP butuh scope `mcp`.
- **Kedaluwarsa & rotasi** — default 90 hari, maksimum 1 tahun; tanpa kedaluwarsa hanya untuk pemilik super-admin. Rotasi membuat kunci baru dengan pengaturan sama dan memberi kunci lama masa tenggang 24 jam. Cabut = permanen tapi riwayat tetap; hapus = baris dan riwayatnya hilang.
- **Pembatasan** — rate limit per kunci (opsional, `429 RATE_LIMITED`), daftar IP/prefix yang diizinkan (`403 IP_NOT_ALLOWED`, dicocokkan dengan IP klien hasil `TRUSTED_PROXIES` sehingga tidak bisa dipalsukan lewat `X-Forwarded-For`), nonaktifkan sementara (`401 KEY_DISABLED`).
- **Jejak pemakaian** — tiap request dicatat ke `api_key_usage` (method, path, status, IP, negara, UA, durasi) secara batch, lalu digulung per hari ke `api_key_usage_daily` (job tiap jam, upsert monoton) sehingga grafik 90 hari dan total seumur kunci tetap murah dan tidak hilang saat retensi menghapus baris mentah. Halaman detail menampilkan total, harian 90 hari, endpoint/IP/negara tersering, request terakhir, dan penanda anomali (negara baru, lonjakan 4xx/5xx). Tab **Log penggunaan** di `/dev/api-keys` menampilkan log lintas kunci dengan filter dan export CSV. Retensi baris mentah diatur di Settings → Retensi log.
- **Kunci pribadi** — setiap user yang masuk bisa membuat kunci sendiri di `/profile` (maks. 10 aktif) lewat `/api/me/api-keys`; scope dibatasi role-nya, hanya pemiliknya yang bisa mengelola, dan kunci API tidak bisa dipakai untuk mengelola kunci. Overview `/dev` dan sidebar memperingatkan kunci yang berakhir dalam 7 hari.
- **API** (`/api/api-keys`, super-admin, semua aksi teraudit): `GET` list (`page`, `limit`, `search`, `status`, `ownerId`, `scope`), `GET /stats`, `GET /scopes`, `POST` buat (mengembalikan `key` sekali), `GET /:id`, `GET /:id/usage`, `PUT /:id`, `POST /:id/rotate`, `POST /:id/revoke`, `DELETE /:id`; log lintas kunci `GET /api/api-keys/usage` (`keyId`, `status=2xx|4xx|5xx|errors`, `method`, `search`, `days`, `page`, `limit`) dan `GET /api/api-keys/usage/export` (CSV, maks. 10.000 baris). Kunci pribadi: `/api/me/api-keys` dengan operasi yang sama tanpa `ownerId`.
- **Spec OpenAPI** — `GET /api/openapi.json` dengan key apa pun mengembalikan OpenAPI 3 yang dibangkitkan dari validasi route (`@elysia/openapi`), difilter ke scope key dan role pemiliknya, plus endpoint baca publik. MCP, auth, dan manajemen kunci tidak dicantumkan. Skema respons belum ada karena route belum mendeklarasikannya.
- **MCP** — `/api/mcp` menerima API key ber-scope `mcp` (`Authorization: Bearer mk_live_…`, hanya pemilik super-admin), sehingga tiap agent punya kunci sendiri yang bisa dicabut dan terlacak pemakaiannya. `MCP_ADMIN_TOKEN` di env tetap diterima sebagai jalur lama (header Bearer atau `?mcpAdminToken=`); tanpa env itu, hanya API key yang diterima. Contoh `.mcp.json` ada di `.mcp.json.example` (kunci dari env `MAKURO_MCP_KEY`).

## Rate limiting

Setiap request `/api/*` dibatasi per IP klien dengan *sliding-window counter* (hitungan jendela sebelumnya + jendela berjalan, dibobot sisa waktu). IPv4 dihitung per alamat; IPv6 dihitung per prefix **/64** (mis. `2001:db8:1:2::/64`), karena satu pelanggan IPv6 biasanya memegang seluruh /64 dan bisa berganti alamat sesukanya — log tetap mencatat IP lengkap. Default 100 request / 60 detik dari env `RATE_LIMIT_MAX` dan `RATE_LIMIT_WINDOW_MS`; super-admin bisa menimpanya (batas, jendela, path yang dikecualikan, atau mematikan sementara) di `/dev/settings` tanpa restart — nilai tersimpan di `app_setting`, `NULL` berarti pakai default env. `/api/auth/*` (Better Auth) dan `/api/mcp` (API key/token) dikecualikan dari limiter ini. Setiap response membawa `X-RateLimit-Limit` / `X-RateLimit-Remaining`, dan request yang ditolak tidak ikut dihitung. Limiter berjalan di `onRequest`, **sebelum** verifikasi API key dan routing — banjir request dengan `x-api-key` palsu ditolak `429` tanpa menyentuh database, dan path `/api/*` yang tidak ada (404) ikut dihitung. Mengubah lama jendela di settings mereset semua hitungan; mengubah batas saja tidak.

Request yang ditolak mendapat `429` dengan header `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-Request-Id`, dan body berformat error API standar (`Retry-After` = waktu tunggu tepat sampai satu request lagi diterima; dengan batas yang sangat kecil nilainya bisa melebihi lama jendela, paling lama ≈ jendela × (1 + 1/batas)):

```json
{
  "error": "Terlalu banyak request. Coba lagi dalam 42 detik.",
  "code": "RATE_LIMITED",
  "status": 429,
  "requestId": "…",
  "retryAfterSeconds": 42
}
```

**Login** (`/api/auth/*`) dibatasi oleh rate limit bawaan Better Auth, aktif di production (penyimpanan memori, aturan khusus default untuk sign-in). Better Auth membaca IP klien yang sama dengan limiter aplikasi (`advanced.ipAddress.ipAddressHeaders`), sehingga tiap klien punya bucket login sendiri. Respons 429 Better Auth (`{ message }` + header `X-Retry-After`) ditampilkan di halaman login sebagai pesan berbahasa Indonesia.

### IP klien & `TRUSTED_PROXIES`

IP klien dihitung **sekali** di tepi HTTP (`server/dev.ts`, `server/prod.ts`) lalu dipakai oleh rate limit, Better Auth, allow-list IP API key, dan semua log. Header `X-Forwarded-For` / `X-Real-IP` dari luar **tidak dipercaya** kecuali request datang langsung dari proxy yang terdaftar di env `TRUSTED_PROXIES`:

| `TRUSTED_PROXIES` | Perilaku |
|---|---|
| kosong (default) | Tidak ada proxy yang dipercaya. `X-Forwarded-For` / `X-Real-IP` diabaikan; IP socket adalah IP klien. Cocok bila app langsung menerima koneksi dari internet. |
| daftar IP/CIDR | Bila IP socket cocok dengan daftar, `X-Forwarded-For` dibaca dari kanan ke kiri dengan melewati entri yang juga terpercaya; IP valid pertama yang tidak terpercaya adalah klien. Bila semua entri terpercaya, entri paling kiri yang dipakai. `X-Real-IP` hanya dipakai bila `X-Forwarded-For` tidak ada; tanpa keduanya, IP socket. |

Setiap entri `X-Forwarded-For` dinormalisasi dulu: spasi dibuang, port dilepas (`1.2.3.4:5678`, `[2001:db8::1]:80`), kurung siku IPv6 dilepas, dan `::ffff:1.2.3.4` dibaca sebagai `1.2.3.4`. Entri yang **tetap bukan IP valid** (mis. `unknown`) menghentikan pembacaan dan IP socket yang dipakai — entri di kirinya bisa ditulis klien, jadi tidak pernah dipercaya.

> **Proxy harus menimpa header:** proxy terpercaya wajib **menimpa** `X-Real-IP` dan menambahkan IP peer-nya sendiri ke `X-Forwarded-For` (perilaku default nginx `proxy_add_x_forwarded_for`, Caddy, dan load balancer cloud). Proxy yang meneruskan `X-Real-IP` dari klien apa adanya membuat IP bisa dipalsukan saat `X-Forwarded-For` tidak dikirim. Bila proxy menyertakan port, alamat IPv6 wajib dikurung siku (`[2001:db8::1]:443`) — bentuk tanpa kurung bersifat ambigu (`2001:db8::1:443` sendiri adalah IPv6 valid) dan terbaca sebagai alamat lain.

Nilainya dipisah koma, boleh campuran IPv4, IPv6, dan CIDR. Entri yang tidak valid membuat server **gagal boot** dengan pesan yang jelas. `0.0.0.0/0` atau `::/0` diterima tetapi memicu peringatan saat boot: semua peer dianggap proxy, sehingga setiap klien bisa memalsukan IP-nya. Contoh:

```bash
# nginx/Caddy di mesin yang sama
TRUSTED_PROXIES=127.0.0.1,::1

# load balancer di jaringan privat
TRUSTED_PROXIES=10.0.0.0/8,172.16.0.0/12,192.168.0.0/16
```

Di belakang Cloudflare (proxy oranye, origin menerima koneksi langsung dari edge), isi dengan rentang IP Cloudflare yang dipublikasikan resmi (IPv4 + IPv6), ditambah proxy lokal bila ada. Lewat **Cloudflare Tunnel** (`cloudflared`), peer origin adalah `cloudflared` itu sendiri: isi dengan IP-nya (`127.0.0.1,::1` bila satu host, atau IP/subnet container bila di Docker) — rentang IP Cloudflare tidak diperlukan.

Cek hasilnya di **`/dev/tools` → Status proses**: "Proxy tepercaya" berwarna oranye bila request datang lewat proxy yang tidak dipercaya (atau ada entri `/0`), dan "IP Anda" harus menampilkan IP publik Anda, bukan IP proxy. Bila konfigurasinya terdeteksi salah, konsol `/dev` menampilkan banner berisi panduan sesuai setup yang terdeteksi (Cloudflare, Cloudflare Tunnel, atau nginx) beserta baris `.env` siap-salin, dan server mencatat warning sekali per proses.

> **Wajib di belakang proxy:** bila app berjalan di belakang reverse proxy, load balancer, atau Cloudflare tanpa `TRUSTED_PROXIES`, semua klien terlihat sebagai IP proxy — semua orang berbagi satu bucket rate limit (dan satu bucket login), allow-list IP API key tidak berguna, dan log mencatat IP proxy.

Server menulis hasilnya ke header internal `x-makuro-client-ip` (selalu ditimpa, tidak pernah dipercaya dari luar); kode server membacanya lewat `resolveClientIp()` di `server/middleware/client-ip.ts`, bukan dari `X-Forwarded-For` langsung.

### Log & batas memori

Plugin `rateLimitPlugin()` harus didaftarkan **sebelum** `apiKeyPlugin()` di `server/api/index.ts` — hook `onRequest` berjalan sesuai urutan pendaftaran, jadi urutan itulah yang membuat limiter menolak sebelum verifikasi API key. Penolakan dicatat ke `rate_limit_log` (method, path, IP, geo, perangkat) per **episode**: paling banyak satu baris per IP per jendela rate limit (penolakan pertama), bukan setiap request yang ditolak — klien yang terus membanjiri API tidak ikut membanjiri database. Log ditampilkan di `/dev/rate-limit-logs` dengan API `/api/analytics/rate-limit-logs` (`search`, `ip`, `path`, `method`, `country`, `device`, `days`, `/stats`, `/export`, `DELETE` massal).

State limiter ada di memori proses: tiap klien hanya menyimpan dua hitungan (O(1), tidak bergantung pada nilai batas), dengan maksimum `MAX_TRACKED_KEYS` (10.000 klien, `server/rate-limit.ts`) sehingga memori terbatas apa pun batas yang diset. Urutan kunci LRU; saat penuh, sekumpulan kunci yang paling lama tidak dipakai (10% kapasitas) dikeluarkan tanpa memindai seluruh map, dan hitungannya ikut ter-reset. Kunci kedaluwarsa juga dibuang berkala. Karena per proses, batas berlaku per instance — untuk multi-instance gunakan store bersama seperti Redis.

## File health & penyelamat konteks agent

`/dev/file-health` (super-admin) memindai seluruh repo (kecuali `node_modules`, `build`, `.git`, cache) dan menilai setiap file teks:

- **Limit baris per peran** — route/handler 150, service 300, repository/query 250, schema 200, types 300, utility 200, config 100, test 400, page/component 300; hard limit global 500 baris / 20.000 karakter. Migration, generated, seed, fixture, lockfile, dan skill vendor (`.agents/`) dikecualikan. Aturan ada di `server/file-health/file-health.rules.ts`.
- **Risiko konteks agent** — estimasi token (≈ 4 karakter/token). ≥ 5.000 token = hati-hati, ≥ 15.000 = bahaya. Tujuannya mencegah AI agent membaca file seperti `bun.lock` secara utuh dan menghabiskan context window.

Agent bisa mengecek sendiri lewat tool MCP `check_file_health` (server `makuro-debug`): tanpa argumen mengembalikan ringkasan, file lewat/hampir limit, dan daftar file berbahaya; dengan `path` mengembalikan metrik + saran cara membaca file itu. REST: `GET /api/file-health` (filter `status`, `kind`, `hazard`, `search`, `sort`, `page`, `limit`, `refresh=true` untuk melewati cache 30 detik) dan `GET /api/file-health/file?path=`.

## Testing

```bash
bun run test
```

Semua test ada di root `tests/` (mirror struktur `server/`). Test **selalu** memakai database terpisah dari dev/prod. Preload `tests/preload.ts` (didaftarkan di `bunfig.toml`, jadi berlaku juga untuk `bun test` langsung) memaksa `NODE_ENV=test` lalu mengarahkan `DATABASE_URL` ke database test:

- **Mode Postgres lokal** (`DATABASE_URL` kosong): database `<nama package>_test` dibuat dan dimigrasi otomatis di cluster lokal. Cluster yang sedang dipakai `bun run dev` ikut dipakai; kalau belum jalan, cluster dinyalakan selama test.
- **Postgres eksternal:** set `DATABASE_URL_TEST` di `.env`. Tanpa variabel ini, `server/db` menolak dimuat saat test agar data dev tidak terhapus. Migrasi baru harus dijalankan ke kedua database.

Pola autentikasi di integration test: stub `auth.api.getSession` dan `resolveUserRole` dengan `spyOn` lalu pakai guard asli (lihat `tests/api/posts.test.ts`, `tests/api/me-api-keys.test.ts`). `mock.module('../../server/guard', …)` hanya aman untuk route yang cuma memakai `requireRole`; mock yang mengganti `resolveActor` bocor ke file test lain dalam satu run. Identitas API key bisa disimulasikan dengan `setApiKeyIdentity(request, …)`. Hook `onAfterResponse` (log pemakaian) berjalan setelah `app.handle()` selesai — tunggu sejenak sebelum `flushUsage()`.

## Catatan teknis

- **SSR di Bun**: import `react-dom/server.node` bukan bare `react-dom/server` (bare specifier resolve ke web-streams build tanpa `renderToPipeableStream`).
- **Bundle SSR berisi salinan kode server**: modul `@server/*` yang diimpor dari `app/` (loader, `entry.server.tsx`) ikut dibundel Vite ke `build/server/index.js`, jadi singleton seperti logger akan punya dua instance. `entry.server.tsx` melapor lewat `@server/ssr-log` (jembatan `globalThis` yang diisi `server/logger.ts`), bukan mengimpor logger langsung.
- **pino-roll v4** menerima satu objek opsi (`{ file, frequency: 'daily', size, limit, mkdir }`); bentuk lama `build(path, opts)` melempar "No file name provided" dan membuat `bun run start` gagal boot.
- **No FOUC**: `ColorSchemeScript` + inline `<style>` blocking di `<head>` di `root.tsx` — background warna yang benar dirender sebelum Mantine CSS dimuat.
- **Multiple Set-Cookie**: `http-bridge.ts` pakai `Headers.getSetCookie()` (WinterCG) untuk kumpulkan semua Set-Cookie header, lalu set sekaligus sebagai array ke Node.js response. Ini kritis untuk multi-session Better Auth.
- **Sidebar collapsed state**: disimpan di cookie `mk-sidebar-collapsed`, dibaca server-side di layout loader — tidak ada flash saat hard reload.
- **Urutan hook Elysia**: `derive` di route berjalan pada fase transform, *sebelum* `onBeforeHandle` global mana pun. Plugin yang menyuntik identitas untuk route ber-`derive` (auth API key) harus memakai `onRequest`; hook lain hanya berlaku untuk route yang didaftarkan setelahnya.
- **Mount Better Auth = catch-all**: `.mount(handler)` menangkap semua path `/api/*` yang tidak cocok, jadi `server/api/index.ts` hanya meneruskan `/api/auth/*` ke Better Auth dan mengembalikan JSON 404 untuk sisanya.
- **Better Auth apiKey**: panggilan server-side (`createApiKey`, `updateApiKey`) tidak boleh membawa `headers` (dianggap request klien → `SERVER_ONLY_PROPERTY`); scope kurang dilaporkan sebagai `KEY_NOT_FOUND`, sehingga scope dicek sendiri di `server/api-keys/plugin.ts`; `requestCount` hanya counter jendela rate limit, total pemakaian ada di `api_key_usage`.
- **Tanggal di fragmen `sql` mentah**: fragmen raw tidak mendapat pemetaan tipe kolom — kirim `${d.toISOString()}::timestamp`, bukan objek `Date`.
- **Dev server `--hot`**: plugin Elysia atau hook baru tidak selalu ikut dimuat ulang; restart `bun run dev` setelah menambah plugin. Untuk smoke test jalankan instance kedua dengan `PORT=<lain> bun run server/dev.ts` agar tidak mengganggu server yang sedang berjalan.

## Lisensi

MIT
