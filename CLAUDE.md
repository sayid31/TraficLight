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
  - Untuk perubahan perilaku deteksi/penghitungan di `riset/asset/`, uji juga pada video nyata (biasanya
    `riset\asset\clip_60s.mp4`, `--vid-stride 3`, `--device cpu`).
  - Perubahan di `riset/sumo/` diverifikasi dengan pytest `riset\sumo\tests` (tes sintetis tanpa SUMO) dan uji SUMO singkat. Uji
    video hanya untuk perubahan deteksi di `riset/asset/`.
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

- MVP (perintah pemilik, 23-24 Des 2026): satu simpang 4 kaki dengan 4 kamera. Sistem membaca kondisi dari kamera dan
  memilih fase hijau berikutnya dengan Max Pressure, tampil sebagai rekomendasi berlabel SIMULASI (bukan mengendalikan
  lampu sebenarnya). Target 25 Des 2026.
- Plan aktif: `plan/2026-12-23-mvp-max-pressure-kamera.md` dan `plan/2026-12-23-pantau-otomatis-adaptif.md`.
- Target SUMO A/B/C dan fuzzy **tidak lagi syarat MVP**. Hasil lama disimpan di `riset/sumo/`, jangan dikembangkan.
  Simulasi lalu lintas buatan = mode bayangan di dashboard.
- Fitur **DIBEKUKAN** (sudah jadi, tidak dikembangkan, bukan syarat MVP): kalibrasi panjang antrean meter dan pita
  jarak, tingkat macet T5-T8, marka cat jalan, zona dari kalibrasi, deteksi latar versi lama multi-simpang.
- Plan lama (**ditunda/dibekukan**, bukan aktif): `plan/2026-11-14-riset-sumo-lampu.md` (SUMO A/B/C) dan
  `plan/2026-12-01-frame-ui-hitung-manual-simulasi.md`.
- Plan `plan/2026-11-12-mvp-deteksi-yolo.md` **ditunda** (bukan batal; hasil Tugas A disimpan).
- Kode lampu dan SUMO di folder `riset/sumo/` (tidak mengimpor ultralytics). `riset/asset/` tidak diubah kecuali untuk target C
  (`riset/asset/banding_detektor.py`, `riset/asset/hasil_banding/`); target C kini dibekukan bersama target SUMO lain.
- Bagian uji `videoCoba.mp4` (880,8–1258,2 detik) tidak boleh disentuh saat menyetel (model, ambang, latar). Hanya untuk
  uji akhir. Batas waktu di `riset/asset/pembagian.yaml`.
- Jangan membuka video ke percakapan. Untuk melihat tampilan, maksimal 3 frame yang sudah dikecilkan. Jangan mencetak
  CSV/log panjang. Uji berulang pakai klip pendek (`riset\asset\clip_60s.mp4`) dan `--no-video`.
- Ikuti urutan/jadwal di plan aktif. Di tiap titik berhenti plan, berhenti dan beri ringkasan ke pengguna.

## Tujuan proyek

Menguji apakah YOLO bisa mendeteksi kendaraan, menghitung kendaraan masuk/keluar lewat garis, mengukur kepadatan zona,
dan mengukur panjang antrean dari video persimpangan. Algoritma lampu (waktu tetap, teraktuasi, Max Pressure, hibrida;
fuzzy bila sempat) dikembangkan dan diuji di SUMO di folder `riset/sumo/`.

## Lingkungan dan perintah

Windows 11, hanya CPU (tanpa GPU NVIDIA). Repo git lokal (dibuat 7 Des 2026), cabang utama `main`. venv `.venv`: Python 3.14.2, ultralytics 8.4.210,
torch 2.15.0+cpu, opencv 5.0.0, numpy 2.5.4, PyYAML 6.0.3. Semua perintah dijalankan dari root (`TraficLight`), termasuk perintah dashboard (`bun ...`, lihat bagian Dashboard).
SUMO 1.28.0 terpasang di Windows; `traci` dan `sumolib` dari `%SUMO_HOME%\tools` **bisa** diimpor dari `.venv` (Python 3.14.2) tanpa memasang paket; `libsumo` **tidak bisa** (`_libsumo.pyd` dibangun untuk Python 3.11, galat `DLL load failed while importing _libsumo`), jadi skrip memakai `traci` (dicek 14 Nov 2026, `riset/sumo/README.md`).

```powershell
# Instalasi
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install ultralytics opencv-python numpy pytest pyyaml
# Tes (29 Des 2026: 145 lulus untuk asset, 400 dengan sumo)
.\.venv\Scripts\python.exe -m pytest riset\asset\tests -q
# Tes asset + sumo
.\.venv\Scripts\python.exe -m pytest riset\asset\tests riset\sumo\tests -q
# Klik garis dan zona (interaktif)
.\.venv\Scripts\python.exe riset\asset\yolo_traffic.py setup --video riset\asset\videoCoba.mp4 --config riset\asset\config.json
# Gambar latar untuk ukur antrean (hanya 0-874,8 detik; bagian uji tidak boleh dipakai)
.\.venv\Scripts\python.exe riset\asset\yolo_traffic.py background --video riset\asset\videoCoba.mp4 --start 0 --end 874.8 --out riset\asset\latar.png
# Deteksi + hitung + antrean (default: yolo26s.pt dari `models\`, --conf 0.1, riset\asset\bytetrack_padat.yaml)
.\.venv\Scripts\python.exe riset\asset\yolo_traffic.py run --video riset\asset\clip_60s.mp4 --config riset\asset\config.json --background riset\asset\latar.png --out riset\asset\hasil_antrean --device cpu --vid-stride 3
```

## Struktur (detail di `riset/asset/README.md`; satu root sejak 29 Des 2026)

- `riset/asset/yolo_traffic.py`: subperintah `setup`, `background`, `run`. Logika (`TrafficCounter`, `QueueMeter`,
  `run_pipeline`) terpisah dari YOLO (`yolo_frames`).
- `riset/asset/tests/`: tes pytest dengan data sintetis. `riset/asset/diagnose_tracks.py`, `riset/asset/evaluate_counts.py`: alat bantu.
- `riset/asset/config.json` (garis "timur", zona "antrean timur", zona "area lain", `privasi`), `riset/asset/bytetrack_padat.yaml`,
  `riset/asset/latar.png`.
- Data MVP: `riset/asset/kelas.yaml`, `riset/asset/pembagian.yaml`, `riset/asset/alat_data.py`, `riset/asset/ekspor_frame.py`,
  `riset/asset/bagi_dataset.py`, `riset/asset/pedoman_label.md`, `riset/asset/dataset/` (paket CVAT lama dan daftar frame). CVAT tidak dipakai lagi (3 Des 2026): label frame dilakukan di dashboard (`/app/penanda` tab "Label frame"), disimpan ke `latih/berlabel/magelang` lewat `latih/alat_ui.py simpan-label`.
- `riset/asset/videoCoba.mp4` (1280×574, 30 fps, ±21 menit), `riset/asset/clip_60s.mp4` (60 detik pertama).
- `riset/asset/hasil_*/`: hasil uji, dicatat di README. `_eksperimen/`: skrip uji sekali pakai, boleh dihapus pengguna.
- `plan/`: plan fitur baru (aturan dan template di `plan/README.md`).
- Satu root (perintah pemilik, 29 Des 2026): dashboard (Bun + Elysia + React Router: `app/`, `server/`, `tests/`, `public/`, `scripts/`, `package.json`) ada langsung di akar repo, bukan di `dashboard/`. Riset Python ada di `riset/asset`, `riset/sumo`, `riset/datasets`; bobot model `*.pt` di `models/`. `latih/`, `urlcctv.csv`, `.env*`, dan `storage/` tetap/ada di akar.
- `riset/sumo/` (sudah ada; hasil lama, dibekukan): jaringan, sensor, algoritma lampu, eksperimen, tes. `laporan/` (rencana; belum ada): laporan.

## Konvensi

- Bahasa Indonesia untuk dokumentasi, keluaran program, nama variabel/kolom.
- Logika dipisah dari YOLO dan diuji dengan data sintetis (tanpa ultralytics).
- Tiap uji dicatat di `riset/asset/README.md` dengan tanggal, parameter, dan folder hasil.
- Tandai "belum diuji" dengan jujur. Jangan klaim akurasi tanpa `ground_truth.csv` (hitungan manual).
- Bobot PCU (mobil 1, motor 0,25, bus 1,2, truk 1,3) masih **placeholder**, bukan nilai resmi.
- Ultralytics berlisensi AGPL-3.0.

## Temuan penting

- Model n hampir tidak mendeteksi motor di antrean padat.
- Dengan yolo26s + `--conf 0.1` + `bytetrack_padat.yaml`, yang terdeteksi baru ±1/3 dari jumlah sebenarnya.
  Akurasi penuh butuh fine-tune dengan frame berlabel dari kamera ini.
- Antrean % tidak membedakan kendaraan diam dan bergerak, dan satuannya persen pita, bukan meter.
- yolo26s sekitar 4 FPS di CPU (tidak real-time untuk `--vid-stride 3`, yang butuh 10 FPS).

## Dashboard (Bun + Elysia + React Router)

Aturan bagian ini menambah/override global `~/.claude/CLAUDE.md` dan bagian-bagian di atas dalam berkas ini (dulu berkas terpisah `dashboard/CLAUDE.md`; digabung 29 Des 2026, satu root).
Berkas ini sudah disesuaikan dengan keadaan nyata: **SQLite, login Google saja, banyak fitur makuro dimatikan**.
Bagian yang tidak berlaku dipindah ke "Arsip" di bagian bawah. Bila ragu, kode adalah sumber kebenaran, lalu
`README.md` (bagian "Catatan produk ini"), lalu plan.

### Konteks proyek

- Dashboard pemantau lalu lintas dari kamera CCTV + deteksi YOLO (YOLO dan logika lampu ada di folder lain di
  repo: `riset/asset/` dan `riset/sumo/`; dashboard ini hanya meniru logika `riset/asset/` di TypeScript, tidak memanggilnya).
- Kamera = CCTV nyata. `app/lib/mock-kamera.ts` (data contoh) kini hanya dipakai `GET /api/app/kamera[/:id]` (contoh lama); Layar
  pantau memakai `GET /api/app/simpang/:id/pantau`; endpoint lama `GET /api/app/pantau` (`server/api/pantau.ts`, `server/sampel/ringkasan.ts`) tidak lagi dipakai UI sejak 14 Des 2026 (ditinggal, tesnya tetap). Penanda berversi ada di
  tabel `penanda_versi`.
- Modul server: `server/cctv/` (daftar, pemeriksaan, snapshot, acuan), `server/deteksi/` (ONNX, pengelola sesi, gerbang
  WebSocket), `server/lalin/` (geometri, mesin, antrean, pelacak, `penanda/`), `server/penanda/`. WebSocket
  `/api/app/live/ws` (semua peran yang login; Origin harus sama dengan `BETTER_AUTH_URL`; nonton bareng: satu sesi
  untuk banyak penonton). Snapshot, gambar acuan, gambar latar (`server/cctv/latar.ts`,
  `POST/GET /api/app/cctv/:id/latar`, `storage/frame/<id>/latar.png`), dan penanda tetap khusus super-admin.
- Aturan CCTV: hanya baca; tanpa video/segmen ke disk (live dan deteksi tidak pernah menulis video/frame; hanya Latih yang menulis klip rekam); alamat (URL) CCTV dan nilai Referer/Origin otomatis tidak boleh sampai ke browser, log, atau pesan
  galat; sejak 29 Des 2026 (perintah pemilik) SEMUA kamera disimpan di tabel `cctv` di database (sumber kamera tunggal;
  `urlcctv.csv` tetap katalog rahasia dan hanya bahan impor sekali, `cctv-pilihan.json` hanya bahan impor; env
  `CCTV_SUMBER=berkas` = jalan mundur ke daftar dari berkas); super-admin menambah/mengedit/menghapus kamera di menu Kamera → Kelola CCTV
  (hapus ditolak bila kamera tertaut simpang); simpang dijalankan otomatis saat server menyala selama kapasitas mesin cukup (minimal 3 deteksi/dtk per kamera;
  simpang utuh atau tidak sama sekali; prioritas tetap: simpang yang sedang dibuka diutamakan, sisanya urutan tetap;
  yang tidak muat berstatus "Tidak berjalan: kapasitas penuh"); maksimal 4 kamera per simpang (batas
  `DETEKSI_KAMERA_MAKS`; CPU 1 kamera); pemantauan otomatis boleh dimatikan lewat env (nama persis: lihat plan
  pantau-otomatis-adaptif); live satu
  kamera (halaman kamera, Latih/rekam) tetap berlaku di luar mode simpang; sejak 29 Des 2026 (perintah pemilik) live satu
  kamera di halaman Kamera boleh berjalan bersamaan dengan live simpang HANYA dalam mode "video saja" (tanpa deteksi,
  tanpa menulis video/frame ke disk, satu koneksi hulu per sesi, wajib MSE) untuk kamera di luar simpang yang live;
  kamera yang termasuk simpang live ditonton lewat sesi simpang (bergabung, tanpa sesi baru); simpang yang menyala tidak
  ditunda oleh sesi video-saja, dan bila kameranya sama, sesi video-saja dialihkan otomatis menjadi penonton simpang;
  env `DETEKSI_LIVE_SATU_BERSAMA=0` mengembalikan perilaku lama (live satu kamera ditolak saat simpang aktif); rekam klip di Latih boleh menumpang aliran
  live yang sedang berjalan (tanpa koneksi baru ke kamera, tanpa sambungan sumber ketiga) dan tetap boleh membuka
  sambungan sendiri bila tidak ada live; JANGAN melihat isi snapshot/frame CCTV di
  percakapan (hanya angka/status).
- Header per sumber (28 Des 2026): `server/cctv/header-sumber.ts` memetakan awalan id kamera ke `Referer`/`Origin` (bawaan `denpasar-atcs-` → domain situs ATCS; ditambah/ditimpa env `CCTV_HEADER_SUMBER`, JSON `{"<awalan>":{"referer","origin","userAgent?"}}`, rusak = diabaikan). Dipasang di ffmpeg live, MSE hulu, probe ffmpeg, snapshot, dan probe fetch lewat opsi `kameraId`; kamera tanpa entri tidak kirim header. Nilai header jangan dicatat ke log. Sejak 29 Des 2026 (perintah pemilik): Referer/Origin per kamera diambil dari kolom di tabel `cctv` (database), bukan per awalan id; saat sumber menjawab 403, dicoba otomatis sekali dengan Referer/Origin otomatis. Isi Referer otomatis disembunyikan (tidak sampai ke browser, log, atau galat). Galat 403 beruntun → jeda sambung ulang 5, 10, 30 menit (`jedaSambungSebab`, `server/deteksi/sumber.ts`), galat lain tetap 2..60 dtk.
- Simpang yang dipantau otomatis membuat tugas berat yang butuh `adaLiveAktif` (pra-label, hitung, ganti model, simulasi) tertolak selama live aktif; menjeda: tombol "Hentikan" (jeda 60 menit) atau env `DETEKSI_PANTAU_OTOMATIS=0`.
- Rute produk (semua di bawah layout `routes/app/layout.tsx`, butuh login):
  - `/app` (Kamera, `routes/app/home.tsx`): daftar kamera CCTV NYATA dari `GET /api/app/cctv` (semua peran yang login; tanpa URL). Tidak ada menu CCTV terpisah.
  - `/app/kamera/:id` (`kamera.tsx`): status kamera (id = id CCTV) dan pratinjau live kecil (`app/components/live/*`, semua peran); khusus super-admin: "Periksa ulang" dan "Atur penanda" (`POST .../periksa` tetap super-admin saja). Sejak 28 Des 2026 UI Snapshot, Gambar acuan, dan Gambar latar dihapus dari halaman ini (endpoint `GET .../snapshot`, `POST/GET .../acuan`, `.../latar` tetap ada, belum dipakai UI); gambar acuan dibuat dari Latih ("Jadikan gambar acuan"). Riwayat angka (`GrafikSampel`) pindah ke halaman simpang (`RiwayatKamera.tsx`, accordion di bawah Pola per jam). Komponen bersama di `app/components/cctv/KameraCctvUi.tsx`, hook `app/lib/cctv/pakai-daftar.ts`.
  - `/app/server-log` (Server log, `server-log.tsx`; khusus **super-admin**; komponen `app/components/server-log/*`, klien `app/lib/server-log/api.ts`, bukan `server-logs/` lama): baca-saja atas `logBuffer` lewat `GET /api/app/log-server` (+ `/ringkas`, `/unduh` NDJSON; `server/api/log-server.ts`), keluaran disamarkan dua kali
  - `/app/cctv`: hanya alihan 301 ke `/app` (tautan lama; `cctv.tsx` tanpa `meta()`)
  - `/app/penanda/:id?` (`penanda.tsx`, editor penanda E1: khusus **super-admin** lewat `requireAnyRole(request, [ROLES.SUPER_ADMIN])`; admin dan user dialihkan ke `/app`; menu hanya tampil untuk super-admin). Kanvas react-konva (`react-konva` dipasang eksak `19.2.7` karena React 19.2.x; versi 19.3.x menolak React 19.2) hanya dirender di klien (`React.lazy` setelah hidrasi). Gambar acuan: `storage/frame/<kameraId>/acuan.jpg` lewat `GET /api/app/kamera/:id/frame` (super-admin saja). Untuk `klip-uji` diekstrak sekali dari `riset\asset\clip_60s.mp4` dengan ffmpeg (kotak hitam menutup area privasi).
  - `/app/pantau` (Layar pantau, `pantau.tsx`): hanya daftar kartu simpang (`PilihSimpangPantau`; tanpa tab, tanpa tampilan per kamera); `/app/pantau/:simpangId` (Layar pantau per simpang, `pantau-simpang.tsx`): tile kamera (desktop >= lg: grid 2x2 span 8, kartu Lampu span 4 sejajar tinggi; ponsel < md: satu tile terpilih, kartu Lampu), tombol "Detail per kaki" membuka Drawer (`DrawerKaki.tsx`: lampu simulasi per kaki + status kamera per kaki), kartu baris penuh "Pola per jam" (`PolaSimpang.tsx` di `app/components/analisis/`; `GET /api/app/simpang/:id/pola`, logika murni `server/analisis/pola.ts`, zona waktu `simpang.zona_waktu`; 16 Des 2026), footer catatan satu baris; KPI dan tabel kaki dihapus dari UI (15 Des 2026); `/app/briefing` hanya alihan tautan lama (`briefing-lama.tsx`)
  - Aturan tampilan Layar pantau: detail per kaki di Drawer (bukan accordion/Popover per baris); catatan di satu footer (Popover hanya bila ada catatan server); lencana FPS dan basi/galat tetap di tile, lencana tingkat macet lama dihapus, lencana tingkat EKSPERIMENTAL baru (T4, 22 Des 2026; hanya dari WS live) ada di kartu Lampu dan Drawer, bukan di tile. Aturan umum tetap: tabel >= 4 kolom wajib `Table.ScrollContainer` dan kartu mini di ponsel.
  - Video langsung tile simpang (tahap 2-4, 16 Des 2026; bawaan HIDUP): semua kamera sesi simpang hingga `DETEKSI_SIMPANG_MSE_MAKS` (bawaan 4) bersesi mse, sisanya JPEG; `DETEKSI_SIMPANG_VIDEO=rgb` mematikan (perilaku lama); `DETEKSI_SIMPANG_MSE_PENONTON`. Klien `TileVideoMse.tsx` + `app/lib/live/video-simpang.ts`, fallback per tile ke JPEG (lencana "JPEG"); encode privasi malas per kamera di `aliran-mse.ts` (`enkodeMalas`, `perluVideo`); aliran asli tanpa penutup privasi tidak pernah dikirim. Status kamera: `video` (semua peran), `statistikVideo` dan `kbpsKlienTotal` (super-admin).
- Rute lain yang aktif: `/` (alihan ke `/app` atau `/login`), `/login`, `/go`, `/banned`, `/tidak-diizinkan`.
- Plan acuan (di root repo): `plan/2026-11-19-ui-dashboard.md` (utama; bagian "Hasil" memuat keputusan dan batasan).
  Plan terkait: `plan/2026-11-19-dashboard-deteksi.md` dan `plan/2026-11-19-dashboard-editor-penanda.md` (bagian "Hasil").
- Login Google nyata belum pernah diuji (butuh kredensial OAuth pengguna); jangan klaim sudah teruji.

### Aturan perintah untuk agent

- Pakai perintah **polos, satu per satu**: tanpa `cd`, tanpa pipa, tanpa `&&`. Tentukan folder lewat opsi:
  `bun run <skrip>` dan `bun test ./tests` (semua dari akar repo, karena dashboard sudah di akar).
- Keluaran panjang: arahkan ke berkas, lalu baca dengan Read/Grep. Jangan mencetak log panjang ke percakapan.
- **Jangan membaca atau mencetak `.env`** (berisi rahasia). Rujuk `.env.example` bila perlu daftar variabel.
- **Jangan menghentikan atau menjalankan ulang server dev milik pengguna** (port `3005`). Bila perlu menjalankan
  server sendiri untuk uji, pakai port lain (mis. `PORT=3077`), simpan PID, hentikan hanya PID itu, dan arahkan
  `DATABASE_FILE` ke berkas sementara supaya `storage/app.db` pengguna tidak tersentuh.
- **Login Google nyata tidak bisa diuji agent.** Untuk uji HTTP, buat pengguna + sesi langsung di basis data uji
  (pola: `tests/helpers/sesi.ts`); jangan menambah jalur pintas/bypass login di aplikasi.
- Alamat akses harus `http://localhost:3005`, **bukan** `127.0.0.1`: Better Auth (`BETTER_AUTH_URL`) dan redirect
  URI Google (`http://localhost:3005/api/auth/callback/google`) memakai `localhost`.
- Server dev `--hot` tidak selalu memuat ulang plugin Elysia baru: minta pengguna restart `bun run dev` setelah
  menambah plugin/hook.
- Skrip probe sementara untuk uji wajib dihapus setelah dipakai.

### Membangun Fitur Produk — Default di `/app`

Fitur produk **default dibangun di area `/app`** (minimal sudah login), kecuali user eksplisit meminta area lain.

- **Halaman:** `app/routes/app/<nama>.tsx` → daftarkan sebagai child `layout('routes/app/layout.tsx', [...])` di `app/routes.ts` → tambahkan ke `NAV` di `app/routes/app/layout.tsx`. Wajib `meta()` (`'Nama — Traffic Light'`, lihat `pageTitle()` di `server/brand.ts`).
- **Guard per halaman wajib:** loader memanggil `await requireUser(request)` dari `@server/guard` — atau `requireAnyRole(request, [...])` bila fitur khusus role (mis. editor penanda: `[ROLES.SUPER_ADMIN]` saja). Loader layout & halaman berjalan **paralel** di React Router, jadi guard layout saja tidak melindungi data halaman. `tests/app-routes.test.ts` menjaga ini.
- **Endpoint:** tambahkan ke `server/api/app.ts` (prefix `/api/app`, otomatis `401` tanpa sesi; `actor` tersedia di handler). Batasan role per fitur → cek `actor.role` di handler, `status(403, { error, code })`. Client: Eden `client.api.app.<route>` dari `~/lib/eden`.
- **Peran:** `user` = viewer, `admin`, `super-admin` (string persis di `ROLES`, `server/permissions.ts`; `super-admin` hanya dari env `SUPER_ADMIN_EMAILS`). `homeFor()` selalu `/app`.
- **Jangan** menaruh fitur produk di `/dev` atau `/dashboard` (keduanya dimatikan, lihat bagian "Fitur makuro yang dimatikan").
- `profile.tsx` ada di `app/routes/app/` tetapi **tidak didaftarkan** di `app/routes.ts` (dimatikan).

### Stack

- **Runtime:** Bun
- **Server:** Elysia (`server/api/index.ts`; produk di `server/api/app.ts`)
- **Frontend:** React Router v8 SSR, Mantine v9 (`@mantine/core`, `hooks`, `modals`, `notifications`, `form`)
- **DB:** **SQLite** lewat `bun:sqlite` + Drizzle ORM (`drizzle-orm/bun-sqlite`), berkas `storage/app.db` (env `DATABASE_FILE`; `/storage/` diabaikan git). Migrasi di `server/db/migrations` (dibuat `drizzle-kit generate`) berjalan otomatis saat modul `server/db` dimuat. Hanya SATU proses server yang boleh menulis ke berkas itu. **Bukan PostgreSQL.** Skema dan migrasi PostgreSQL lama ada di `server/db/arsip-pg/` (arsip, jangan dipakai).
- **Auth:** Better Auth (adaptor Drizzle `provider: 'sqlite'`), plugin aktif: `admin` dan `multiSession`. **Login Google saja** (`socialProviders.google`, butuh `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`). Email+password dimatikan (`emailAndPassword.enabled: false`); `/api/auth/sign-in/email`, `/sign-up/email`, `/sign-in/anonymous` ditutup di `server/api/index.ts` (404).
- **Daftar izin masuk:** hanya email di tabel `izin_masuk` (kolom `peran` = `user`|`admin`) atau di `SUPER_ADMIN_EMAILS` yang boleh punya akun. Ditegakkan di server pada hook pembuatan akun (`server/auth.ts`) dan pada **setiap permintaan** di `server/guard.ts` (izin dicabut langsung berlaku; ditolak diarahkan ke `/tidak-diizinkan`). Modul: `server/izin.ts`. Endpoint kelola (admin): `GET/POST/DELETE /api/app/izin`; peran `admin` hanya boleh diberikan super-admin. UI kelola izin belum ada.
- **Peran akun:** viewer = `user`, `admin` dari kolom `peran` izin, `super-admin` hanya dari env `SUPER_ADMIN_EMAILS` (user ber-role `super-admin` diturunkan otomatis bila emailnya tidak ada di env).
- **Test runner:** bun:test.
- `package.json` masih bernama `makuro-template` (sengaja tidak diganti: nama berkas/binary/DB); `postgres` masih tercantum di dependencies tetapi tidak dipakai kode aktif (belum diverifikasi lebih lanjut).

### Merek

- Sumber tunggal nama merek: `server/brand.ts` (`APP_NAME` = "Traffic Light", `APP_TAGLINE` = "Pemantau lalu lintas", `TITLE_SUFFIX`, `pageTitle()`). Ganti nama cukup di sini. Nama juga bisa ditimpa lewat pengaturan Branding di DB bila pernah disimpan.
- Identifier internal (nama paket `makuro-template`, cookie, env `MAKURO_*`, header `x-makuro-client-ip`, prefiks `mk_live_`, kunci localStorage `makuro:*`) sengaja **tidak** diganti.

### UI Framework — Mantine Wajib Dipakai

Project ini menggunakan **Mantine** (`@mantine/core`, `@mantine/hooks`, `@mantine/modals`) sebagai UI framework utama.

**Wajib pakai Mantine untuk semua UI element:**
- Konfirmasi/dialog → `modals.openConfirmModal()` dari `@mantine/modals` — **bukan** `window.confirm()`
- Alert/notifikasi → Mantine `notifications.show()` — **bukan** `window.alert()`
- Semua input, button, badge, tooltip, loader, modal, dll → pakai komponen Mantine

**Setup yang sudah ada di project:**
- `ModalsProvider` sudah wrap app di `app/root.tsx`
- Style modals sudah tercakup dalam `@mantine/core/styles.css` — **jangan** import `@mantine/modals/styles.css` (tidak ada di package ini)
- Gunakan `import { modals } from '@mantine/modals'` untuk confirm dialog

**Blocker:** memakai `window.confirm`/`window.alert`/native HTML element yang sudah di-cover Mantine → STOP sebelum selesai; ganti dengan komponen Mantine.

### UX Production-Ready — Wajib Dipatuhi Agent

Ini adalah standar kualitas UX yang membuat app terasa selesai dan layak produksi. Agent wajib menerapkan ini secara **proaktif** tanpa menunggu user mengingatkan.

#### 1. Konfirmasi untuk Aksi Destruktif / Irreversible
Setiap aksi yang menghapus data, mengakhiri sesi, atau susah dibatalkan **wajib** tampilkan confirm dialog via `modals.openConfirmModal()` sebelum dieksekusi.

Contoh yang **wajib** ada confirm:
- Sign out / logout → confirm "Kamu akan keluar dari akun ini"
- Hapus item (penanda, zona, izin masuk, user) → confirm "Data ini akan dihapus permanen"
- Cabut izin masuk / hapus bulk → confirm dengan deskripsi dampak
- Perubahan role user (escalate/demote) → confirm
- Ban / unban user → confirm

**Blocker:** aksi destruktif tanpa confirm dialog → STOP sebelum selesai.

#### 2. Loading State pada Setiap Aksi Async
Button yang memicu request async **wajib** punya `loading` prop / spinner selama request berlangsung. User tidak boleh dibiarkan tanpa feedback.

#### 3. Feedback Sukses / Gagal
Setelah aksi async selesai:
- Sukses → tampilkan notifikasi singkat atau update UI secara visible (refresh data, badge berubah, dll)
- Gagal → tampilkan pesan error yang jelas (bukan diam-diam gagal)
- Gunakan Mantine `notifications.show()` jika feedback perlu muncul di luar konteks form/button

#### 4. Empty State yang Informatif
Tabel / list kosong → jangan biarkan blank. Tampilkan pesan bermakna seperti "Belum ada data" dengan ikon atau deskripsi singkat.

#### 5. Disabled State yang Kontekstual
Button yang tidak bisa dipakai (misal: "Simpan" saat belum ada perubahan) → `disabled` dengan alasan yang jelas dari konteks UI (tooltip atau label).

#### 6. Konsistensi Bahasa UI
- Label tombol: imperatif dan spesifik — "Hapus Penanda", bukan "OK" atau "Submit"
- Pesan confirm: jelaskan dampak nyata — "Semua penanda kamera ini akan dihapus permanen"
- Pesan error: actionable — "Gagal menyimpan. Coba lagi." bukan "Error"

**Cara agent menerapkan:** Setiap kali menulis fitur baru yang mengandung aksi async, delete, atau state change penting → langsung terapkan standar di atas tanpa menunggu instruksi. Ini bukan optional — ini adalah definisi "fitur selesai" di project ini.

### SEO & Meta Tags — Wajib di Setiap Route

Setiap route yang dirender (bukan redirect-only) **wajib** punya `export function meta()`. Ini berlaku untuk route halaman maupun layout route. Tanpa ini, browser tab kosong dan search engine tidak mendapat sinyal apapun.

#### Format Wajib

```ts
// Halaman publik (login, dll)
export function meta(_: Route.MetaArgs) {
  return [
    { title: 'Judul Halaman — Traffic Light' },
    { name: 'description', content: 'Deskripsi singkat halaman ini, 120–160 karakter.' },
  ];
}

// Halaman app (tidak diindex search engine, tapi title tetap wajib)
export function meta() {
  return [{ title: 'Nama Halaman — Traffic Light' }];
}
```

#### Konvensi Title

- Format: `"Nama Halaman — Traffic Light"` — nama halaman di depan, merek di belakang. Pakai `pageTitle()` / `TITLE_SUFFIX` dari `server/brand.ts` bila memungkinkan, jangan menulis ulang nama merek di banyak tempat.
- Halaman publik: sertakan `description` (120–160 karakter, deskriptif, tidak duplikat).
- Halaman app: cukup `title`, tidak perlu `description` (tidak diindex).
- Root (`root.tsx`) wajib punya `meta()` sebagai **fallback global** — halaman yang tidak define meta sendiri akan fallback ke sini.

#### Favicon

- Favicon didefinisikan secara hardcoded di `root.tsx` `<head>` sebagai `<link rel="icon" href="/favicon.svg" type="image/svg+xml" />`.
- File favicon ada di `public/favicon.svg` — jangan ganti tanpa alasan, ini brand identity.
- Jangan duplikasi favicon lewat `meta()` — sudah cukup di hardcoded.

#### Halaman Publik — OG Tags (Open Graph)

Untuk halaman publik yang bisa dishare (saat ini landing dimatikan, jadi hanya relevan bila ada halaman publik baru):

```ts
export function meta(_: Route.MetaArgs) {
  return [
    { title: 'Traffic Light — Pemantau lalu lintas' },
    { name: 'description', content: '...' },
    { property: 'og:title', content: 'Traffic Light — Pemantau lalu lintas' },
    { property: 'og:description', content: '...' },
    { property: 'og:type', content: 'website' },
  ];
}
```

**Blocker:** route yang dirender tanpa `export function meta()` → STOP sebelum selesai. Redirect-only routes (tidak punya `default export` komponen, mis. `briefing-lama.tsx`) dikecualikan.

### Mobile-Friendly — Standar Ketat Wajib Dipatuhi Agent

App ini harus bisa diakses dengan baik di mobile. Halaman admin/editor tetap primary desktop, namun **tidak boleh rusak di mobile**. Agent wajib menerapkan semua aturan di bawah ini secara proaktif — bukan menunggu diminta. Standar ini berlaku untuk setiap halaman baru maupun yang dimodifikasi.

#### 1. Navigasi — AppShell dengan Mobile Header Wajib

Jangan pernah menempatkan `<Burger>` sebagai elemen `pos="fixed"` floating tanpa `AppShell.Header`. Pola yang wajib dipakai:

```tsx
<AppShell
  header={{ height: { base: 52, sm: 0 } }}  // header hanya muncul di mobile
  navbar={{ width: 240, breakpoint: 'sm', collapsed: { mobile: !mobileOpened } }}
>
  <AppShell.Header withBorder={false} hiddenFrom="sm">
    <Group h="100%" px="md" gap="sm">
      <Burger opened={mobileOpened} onClick={toggleMobile} size="sm" aria-label="Toggle navigation" />
      <Text fw={700}>Nama App</Text>
    </Group>
  </AppShell.Header>
  <AppShell.Navbar>...</AppShell.Navbar>
  <AppShell.Main>...</AppShell.Main>
</AppShell>
```

**Blocker:** Burger floating fixed tanpa AppShell.Header → STOP.

#### 2. Tabel — Kolom Wajib Responsif

Semua tabel harus scrollable horizontal DAN menyembunyikan kolom tidak esensial di mobile:

```tsx
// Wrapper scroll — wajib ada
<Box style={{ overflowX: 'auto' }}>
  <Table>
    <Table.Thead>
      <Table.Tr>
        <Table.Th>Kolom Penting</Table.Th>
        <Table.Th visibleFrom="sm">Kolom Sekunder</Table.Th>  {/* hidden di mobile */}
      </Table.Tr>
    </Table.Thead>
    <Table.Tbody>
      <Table.Tr>
        <Table.Td>...</Table.Td>
        <Table.Td visibleFrom="sm">...</Table.Td>  {/* hidden di mobile */}
      </Table.Tr>
    </Table.Tbody>
  </Table>
</Box>
```

Alternatif: `<Table.ScrollContainer minWidth={640}>` bila semua kolom harus tampil.

**Untuk tabel dengan 4+ kolom data kaya — wajib gunakan card/list view di mobile:**

```tsx
{/* Desktop: tabel biasa */}
<Box style={{ overflowX: 'auto' }} visibleFrom="sm">
  <Table>...</Table>
</Box>

{/* Mobile: card list — semua data terlihat tanpa scroll horizontal */}
<Stack gap="xs" hiddenFrom="sm">
  {rows.map((r) => (
    <Paper key={r.id} withBorder p="sm" radius="md">
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
        <Stack gap={4} style={{ minWidth: 0, flex: 1 }}>
          {/* Data primer: path/nama/judul — truncate dengan minWidth: 0 */}
          <Text truncate style={{ minWidth: 0 }}>{r.path}</Text>
          {/* Data sekunder: timestamp, IP, ID — dimmed, kecil */}
          <Text size="xs" c="dimmed">{fmt(r.createdAt)}</Text>
        </Stack>
        {/* Aksi: delete, edit — flexShrink: 0 agar tidak ikut dipersempit */}
        <ActionIcon style={{ flexShrink: 0 }}>...</ActionIcon>
      </Group>
    </Paper>
  ))}
</Stack>
```

Pola ini berlaku untuk semua halaman daftar/tabel data apapun dengan ≥4 kolom.

**Prioritas kolom yang wajib tampil di mobile:** kolom identitas utama (nama/path) + status + aksi.
**Kolom yang boleh disembunyikan di mobile dengan `visibleFrom="sm"`:** IP, User Agent, User ID, timestamp sekunder, kolom detail.

**Blocker:** Tabel ≥4 kolom tanpa card view mobile DAN tanpa `overflowX: 'auto'` → STOP.

#### 3. Page Header — Tombol Action Wajib Wrap

Header halaman yang berisi judul + tombol-tombol wajib menggunakan `wrap="wrap"`:

```tsx
// ✅ Benar — buttons wrap ke bawah bila tidak muat
<Group justify="space-between" align="flex-start" wrap="wrap">
  <Title order={3}>Judul Halaman</Title>
  <Group gap="xs" wrap="wrap" justify="flex-end">
    <Button>Simpan</Button>
    <Button>Batal</Button>
    <Button>Muat Ulang</Button>
  </Group>
</Group>

// ❌ Salah — buttons overflow layar di mobile
<Group justify="space-between" wrap="nowrap">
```

**Blocker:** Header dengan `wrap="nowrap"` yang berisi tombol-tombol → STOP.

#### 4. Layout & Spacing

- Gunakan Mantine `Grid`, `SimpleGrid`, `Stack` dengan breakpoints — **bukan** fixed-width pixel.
- `width: 800px`, `minWidth: 600px` pada container utama → gunakan `maw` + `w="100%"` sebagai gantinya.
- Padding halaman: minimal `p="sm"` di mobile — gunakan `p={{ base: 'sm', md: 'md' }}` bila perlu.
- Kolom grid yang tidak muat di mobile → `cols={{ base: 1, sm: 2, md: 3 }}`.

#### 5. Touch Targets

- Tombol aksi utama: minimum `size="sm"` (44px touch area).
- `ActionIcon` kecil di dalam tabel: boleh `size="xs"` karena tabel sudah scrollable.
- Jarak antar touch target: minimal `gap="xs"`.
- Hindari link/button berdekatan tanpa jarak yang cukup.

#### 6. Form & Input

- Set `inputMode` yang sesuai: `inputMode="email"`, `inputMode="numeric"`, `inputMode="url"`.
- Jangan set `font-size` di bawah 16px pada input — browser mobile akan auto-zoom.
- Mantine input component sudah handle ini secara default, jangan override ke ukuran lebih kecil.

**Cara agent menerapkan:** Bayangkan layar 375px lebar (iPhone SE). Apakah semua elemen visible dan bisa di-tap? Apakah ada overflow horizontal tanpa scroll? Apakah burger tidak menimpa konten? Jika ada masalah → perbaiki sebelum selesai.

**Blocker (semua harus dipenuhi sebelum selesai):**
- ❌ Burger floating tanpa AppShell.Header
- ❌ Tabel tanpa scroll wrapper
- ❌ Page header `wrap="nowrap"` dengan banyak tombol
- ❌ Container fixed-width melampaui 375px tanpa overflow handling

### Test

- Jalankan: `bun test ./tests` (perintah yang dipakai di plan; hasil terakhir, verifikasi 20 Nov 2026: 774 lulus, 20 dilewati, 0 gagal; 794 tes, 100 berkas). Tes yang butuh ffmpeg memerlukan env `FFMPEG_PATH` (bawaan `ffmpeg` di PATH). Pembatas laju `/api/*`: semua berkas tes berjalan dalam satu proses dan berbagi satu `rateLimiter`; preload mengosongkan hitungannya (`rateLimiter.reset()`) di `beforeEach` global, jadi jatah tidak bocor antartes dan tidak ada 429 acak. Limiter tetap aktif di tes; jangan mematikannya per berkas. Satu tes yang sengaja mengirim >`RATE_LIMIT_MAX` (100) permintaan tetap kena 429. Verifikasi 25 Nov 2026: 3 run berturut-turut 814 lulus, 20 dilewati, 0 gagal; 104 berkas.) Skrip `bun run test` (`NODE_ENV=test bun test tests`) juga ada di `package.json`; sintaks env di depan perintah belum diverifikasi di Windows, tetapi preload tetap memaksa `NODE_ENV=test`.
- Lokasi tes aktif: `tests/**/*.test.ts` (sebagian di subfolder `tests/api/`, `tests/middleware/`, dll.), pembantu di `tests/helpers/`. Import ke source relatif ke `server/` (mis. `../../server/api/app` dari `tests/api/`).
- **Basis data uji = SQLite sementara.** Preload `tests/preload.ts` (via `bunfig.toml`) memaksa `NODE_ENV=test`, mengisi `BETTER_AUTH_SECRET`/`BETTER_AUTH_URL` palsu bila kosong, dan membuat folder temp berisi `tes.db` lewat `DATABASE_FILE`; folder dihapus setelah tes selesai. Migrasi berjalan otomatis saat `server/db` dimuat. **Tidak ada PostgreSQL, RustFS, atau unduhan runtime.** Tidak ada `DATABASE_URL_TEST`, tidak ada langkah migrasi manual untuk DB tes.
- Nilai env kosong (`KEY=`) diperlakukan sebagai tidak di-set oleh `server/env.ts`.
- **Tes fitur yang dimatikan ada di `tes-dimatikan/`** (47 berkas + `README.md`; `api/file-health.test.ts` dipindah 26 Nov 2026 karena timeout tak tentu di suite penuh), di luar `tests/`, tidak dijalankan dan dikecualikan dari tsconfig. Nama folder **sengaja tanpa kata "tests"** karena `bun test tests` memfilter jalur berkas dengan pencocokan substring. **Jangan menamai folder atau berkas baru dengan jalur yang memuat substring `tests`** selain folder `tests/` yang memang dimaksud. Tes di sana memakai SQL PostgreSQL atau email+password sehingga gagal di SQLite.
- Pengguna + sesi di tes: pakai `tests/helpers/sesi.ts` (`buatPengguna`, `hapusPengguna`, `emailBaru`). Pengguna dibuat lewat `internalAdapter.createUser`, jadi hook daftar izin ikut berjalan: email harus ada di `izin_masuk` (helper menambahkannya) atau di `SUPER_ADMIN_EMAILS`.
- **Autentikasi di integration test — utamakan `spyOn`, bukan `mock.module`:** `spyOn(auth.api, 'getSession')` + `spyOn(rolesMod, 'resolveUserRole')` (dan `spyOn(izinMod, 'emailDiizinkan')`) lalu biarkan guard asli bekerja; pola ada di `tests/guard.test.ts` (override dikembalikan di `afterAll`). `mock.module` mengganti modul **secara proses-lebar tanpa jalur pemulihan** dan mock yang mengganti `resolveActor`/`guard` **bocor ke file tes lain** dalam satu run. Beberapa tes lama masih memakai `mock.module('../../server/guard', …)` (`tes-dimatikan/api/file-health.test.ts`, `logs.test.ts`, `settings.test.ts`, `settings-ops.test.ts`); untuk tes baru jangan ikuti pola itu. Factory `mock.module` tidak boleh merujuk variabel modul (hoisting) — pakai literal atau `globalThis`.
- User test ber-role `super-admin` akan **diturunkan otomatis** oleh `resolveUserRole` (sumber kebenarannya `SUPER_ADMIN_EMAILS`); seed `admin` (lewat izin `peran: 'admin'`) untuk skenario admin, atau stub `resolveUserRole`.
- Cleanup: gunakan `beforeEach`/`afterEach` untuk insert/delete row test spesifik (bukan `DELETE FROM table` global).
- Verifikasi lain (lihat plan): `bun run typecheck` (harus nol galat), `bun run lint` (Biome), `bun run build`.
- `bun run db:migrate` (`scripts/db-migrate.ts`) hanya memuat `server/db`, yang memigrasi sendiri; tidak diperlukan sebelum tes. Migrasi baru: ubah skema `server/db/schema.*.ts` lalu `bun run db:generate` (dialek sqlite, keluaran `server/db/migrations`).

### Konvensi Server (Elysia, API, error)

- **Urutan hook** di `server/api/index.ts` adalah kontrak: `apiErrorPlugin → rateLimitPlugin → maintenancePlugin → mount auth (hanya jalur auth yang sah) → appApi → derive sesi → versionApi/hello/me`. Hook hanya berlaku untuk route yang didaftarkan **setelahnya**. `derive` di route berjalan pada fase transform, **sebelum** `onBeforeHandle` global; plugin yang harus menyuntik identitas untuk route ber-`derive` memakai `onRequest`.
- **Bentuk error API wajib seragam:** `{ error, code, status, requestId }`. Handler mengembalikan `status(4xx, { error, code? })`; jangan `throw` string atau kirim stack. Error tak tertangkap otomatis jadi 500 JSON ber-`requestId` lewat `server/api-error.ts` (pesan disembunyikan di produksi). Pesan ke user dalam bahasa Indonesia yang actionable.
- **`.mount(...)` auth adalah catch-all** untuk semua `/api/*` yang tidak cocok: mount dibungkus (`isAuthPath`) agar hanya `/api/auth/*` yang sah diteruskan ke Better Auth dan sisanya 404 JSON seragam. Jalur `BLOCKED_AUTH_PATHS` (email/anonymous) ditutup di sini. Jangan menambah mount lain tanpa pembungkus serupa.
- **Scope API key:** plugin API key dimatikan, jadi aturan "route baru wajib dipetakan ke `server/api-keys/scopes.ts`" **tidak berlaku sekarang**. Aturan itu hanya relevan bila API key dihidupkan lagi.
- **Request non-halaman sebelum SSR:** probe browser (`/favicon.ico`, `/.well-known/`, `apple-touch-icon`) ditangani `server/http-probes.ts`; dokumentasi agent (`/README.md`, `/llms*.txt`) oleh `server/readme.ts`; `/robots.txt` dan `/sitemap.xml` oleh `server/seo.ts`. `dev.ts` dan `prod.ts` masih memanggil `recordVisit` (`server/middleware/visitor.ts`); apakah tabel log kunjungan masih ditulis dan dipakai di SQLite **belum diverifikasi**. Bila menambah path statis baru, daftarkan di penanganan sebelum SSR dan di daftar pengecualian `visitor.ts` dan `settings-maintenance.ts`, jangan biarkan jatuh ke React Router (menghasilkan stack trace 404).
- **README.md dilayani publik** di `/README.md` dan `/llms*.txt` (satu sumber). Jangan tulis rahasia, hostname internal, atau kredensial contoh yang valid di `README.md`; `tests/readme-endpoint.test.ts` memindainya. Perubahan kontrak publik wajib menyunting bagian README yang relevan.
- **Audit:** aksi berhak istimewa memanggil `audit()` (`server/audit.ts`) dengan aksi dari `AUDIT_ACTIONS` (mis. `izin.tambah`, `izin.hapus`); aksi baru ditambahkan ke daftar itu.
- **Error boundary:** layout area merender `AppFrame` lewat helper `Frame` yang dipakai ulang oleh `ErrorBoundary`, sehingga halaman yang gagal tetap punya sidebar. Halaman baru tidak perlu boundary sendiri; jangan hapus `ErrorBoundary` di layout. Kode status/pesan error halaman berasal dari katalog `app/lib/error-page.ts`.
- **Versi** hanya dari `package.json` (`server/app-info.ts`); jangan hardcode di tempat lain.
- **Bundle SSR ≠ proses Bun:** modul `@server/*` yang diimpor dari `app/` dibundel Vite menjadi salinan kedua di `build/server/index.js`. Singleton proses (`logger`, `logBuffer`, koneksi SQLite `__dashboardSqlite`) disimpan di `globalThis` agar kedua salinan memakai satu instance; ikuti pola itu untuk singleton baru (scheduler, cache, koneksi). `app/entry.server.tsx` melapor lewat `processLog` dari `@server/ssr-log`.
- **pino-roll v4** memakai satu objek opsi (`{ file, frequency: 'daily', size, limit, mkdir }`); `frequency: '1d'` atau bentuk `build(path, opts)` membuat server production gagal boot.
- **CHANGELOG.md**: tambahkan poin ke `## [Unreleased]` (section `Added`/`Changed`/`Fixed`/`Removed`, bahasa Indonesia, sudut pandang user) untuk perubahan yang terlihat user. Halaman `/dev/changelog` yang mem-parse berkas ini dimatikan.
- **Tanggal di SQL mentah:** aturan lama (`::timestamp`) khusus PostgreSQL dan **tidak berlaku** di SQLite. Perilaku tipe tanggal/`sql` mentah di SQLite untuk kode baru: belum diverifikasi, lebih baik pakai query builder Drizzle dan uji.

### Build & Deploy — Verifikasi

- Typecheck harus **nol** error tanpa filter apa pun: `bun run tsc --noEmit -p .` (memakai `tsc` lokal di `node_modules`). Hati-hati dengan `bunx tsc ...` dari folder lain: bunx bisa mengunduh paket npm `tsc` (bukan TypeScript) dan selalu "lulus". Deklarasi untuk modul tanpa tipe ada di `server/types/*.d.ts`; `build/server/index.js` dideklarasikan di `ssr-build.d.ts`.
- `bun run typecheck` saat ini **gagal** karena typegen react-router menolak Node 22.18 (bukan galat tipe); pakai perintah `tsc` di atas sampai Node diperbarui.
- `tools/spike-onnx/` (arsip spike 2c, punya `package.json` sendiri) dikecualikan dari typecheck (`exclude` di `tsconfig.json`) dan lint (`!tools/spike-onnx` di `biome.json`). Lihat `tools/spike-onnx/README.md`.
- `bun run lint` (Biome) bersih; `bun run build` (react-router build) berhasil (hapus folder `build/` yang dihasilkan bila hanya uji).
- **Mode produksi (SQLite) jalan sejak 25 Nov 2026:** `bun run build` lalu `bun run start` (atau `bun run server/prod.ts`), dari akar repo. Dulu gagal karena bundel SSR `build/server/index.js` (salinan kedua `server/db`) mencari migrasi di `build/server/migrations`. Kini `migrationsFolder()` di `server/db/index.ts` mencoba berurutan `<import.meta.dir>/migrations`, `<import.meta.dir>/../../server/db/migrations` (akar proyek dari `build/server`), lalu `<cwd>/server/db/migrations`, dan melempar galat jelas bila tidak ada (tes: `tests/db-folder-migrasi.test.ts`). Migrasi tidak disalin saat build; folder `server/db/migrations` harus ikut dideploy.
- `smoke:prod` (build + `scripts/smoke-server.ts` → 24 pemeriksaan black-box, termasuk alihan `/` dan `/app` ke `/login`, aset klien immutable, WebSocket live dicegat) **lulus 24/24** (25 Nov 2026). Runner memakai port acak (menolak 3005), `DATABASE_FILE` sementara (dihapus di akhir), `cwd` = akar repo, mengganti `bun` dengan `process.execPath` (shim `.ps1` di Windows tidak bisa di-spawn), dan di Windows menghentikan seluruh pohon proses (`taskkill /T`) agar server cucu dari `bun run start` tidak tertinggal. `bun scripts/smoke-server.ts bun run start` juga lulus 24/24. Jangan mengarahkan pemeriksaan apa pun ke port 3005 milik pengguna.

### Fitur makuro yang dimatikan

Dimatikan pada pemindahan ke SQLite varian "B-ringan" (19 Nov 2026; alasan dan keputusan di
`plan/2026-11-19-ui-dashboard.md`, Pertanyaan 18/20/21 dan bagian "Hasil", serta `README.md` di akar; dulu `dashboard/README.md`):

- API key (plugin, endpoint pemakaian/kelola, `me-api-keys`, rollup) dan **MCP** (`server/mcp`, `/api/mcp`)
- **Anonymous/demo** (login anonymous, `/api/demo/*`, pembatas demo, pembersihan demo, build binary demo)
- **Email + password** (Google saja; `emailAndPassword.enabled: false`)
- **Analitik** (visit, login, rate-limit) dan **retensi** log + scheduler harian
- **Audit API** (`auditApi`; fungsi `audit()` di server tetap dipakai dan mencatat ke tabel)
- **Admin API** (`adminApi`), **sessions**, **logs** (server log + SSE), **file-health**, **ops**, **settings**
  (`settingsApi`, `settingsOpsApi`), **posts**, **openapi**
- **S3/avatar** (`server/storage`, `app-avatar`, `storage-files`) dan **local-pg / local-s3** (PostgreSQL dan RustFS tertanam)
- **CLI** `init/backup/doctor/upgrade/start` yang mengandalkan PostgreSQL lokal
- **Halaman** `/dev/*` (konsol super-admin), `/dashboard` (admin), `/profile`, dan landing makuro (`routes/home.tsx`; `/` hanya mengalihkan)

Kode **tidak dihapus**, hanya tidak didaftarkan (lihat komentar di `server/api/index.ts` dan `app/routes.ts`). **Mengaktifkan kembali berarti menyesuaikan kodenya ke SQLite** (SQL PostgreSQL seperti `db.execute`, `ilike`, `::int` tidak jalan) **dan memindahkan tesnya dari `tes-dimatikan/` kembali ke `tests/`** (kedalaman folder sama, impor relatif tetap benar). Jangan mengandalkan fitur-fitur ini saat membangun fitur produk baru.

### Arsip: tidak berlaku di proyek ini

Panduan berikut berasal dari makuro-template dan **tidak berlaku** (fiturnya dimatikan saat pemindahan ke SQLite;
lihat plan). Jangan dipakai dan jangan menjalankan skrip terkait.

- **CLI & PostgreSQL lokal** (`server/cli/*`, `server/local-pg/*`): runtime PG diunduh, port `54329`, versi/hash di-pin di `local-pg/runtime.ts`, toggle `DATABASE_URL`, `drizzle.config.ts` mode embedded. `server/dev-entry.ts` dan `server/cli/start.ts` kini tidak menyalakan PG/RustFS. Berkasnya masih ada.
- **Storage S3 / RustFS lokal** (`server/storage`, `server/local-s3/*`): `Bun.S3Client`, port `54330`, `storage()`/`storageEnabled()`, `503 STORAGE_DISABLED`, aturan upload (magic bytes, tolak SVG/HTML). Tidak dipakai.
- **Skrip `package.json` yang masih ada tetapi dimatikan, jangan dijalankan:** `smoke:coldboot` (butuh PG lokal), `build:binary`, `build:binary:demo`, `build:binary:all`, `smoke:binary`, `auth:generate` (menulis `server/db/auth.schema.ts`, bukan skema yang dipakai). `smoke:prod` sudah disesuaikan SQLite dan aktif (lihat "Build & Deploy"). `bun run start` / `bun run cli start` hanya memuat `server/prod` (`server/cli/start.ts` versi SQLite) dan terverifikasi 25 Nov 2026; subperintah `cli init/backup/doctor/upgrade` mengandalkan PostgreSQL lokal, jangan dijalankan. `rebrand` dan `release-notes` masih berupa skrip bawaan template.
- **Catatan binary (`bun build --compile --asset`)**: `Bun.isStandaloneExecutable`, VFS `/$bunfs/root`, `import.meta.dir` di binary, embed `build/client`, static import bundle SSR, `scripts/build-binary.ts`. `scripts/build-binary.ts` meng-embed `server/db/migrations` sebagai `/$bunfs/root/migrations` (kandidat pertama `migrationsFolder()`). Uji 25 Nov 2026: `build:binary` menghasilkan `makuro-template.exe` (±121 MB) dan `bun scripts/smoke-server.ts ./makuro-template.exe` lulus 24/24, tetapi dijalankan dengan cwd akar repo (dulu `dashboard`), jadi cadangan `<cwd>/server/db/migrations` bisa ikut menutupi; migrasi dari VFS **belum terbukti**. Deteksi live (onnxruntime-node + Worker) di binary **belum diuji**. Skrip `smoke:binary` memanggil `./makuro-template` (tanpa `.exe`, belum dicoba di Windows). Tetap dianggap belum siap.
- **Halaman `/dev`**: aturan "lima tempat" (routes, `NAV` super, `QuickLinks`, `CONSOLE_PAGES`/`CONSOLE_PAGE_COUNT`, `sidebar-badges`), pola halaman konsol, dan catatan tooltip di `Menu.Target`. Halaman `/dev` tidak didaftarkan. (Catatan UI yang tetap berlaku: **tooltip di dalam `Menu.Target` mematikan klik** — jangan membungkus target menu dengan Tooltip.)
- **Alur rilis dan changelog dev** (`release-notes.ts`, tag `v<version>`, workflow `release`, badge `/dev/changelog`) dan **Better Auth apiKey** (`createApiKey/updateApiKey`, `api_key_usage`).
- **Migrasi PostgreSQL** (`DATABASE_URL=<url_test> bun run db:migrate`, dua DB dev dan test): tidak ada lagi; migrasi SQLite otomatis.
- Migrasi dan skema PostgreSQL ada di `server/db/arsip-pg/` (berkas `.arsip` dan `migrations/`), versi PG `server/db/index.ts` di `index.pg.ts.arsip`.
