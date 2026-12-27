# Pemantauan otomatis adaptif

Status: kode selesai, uji nyata belum (27 Des 2026). Merge ke `main` lokal: L1 `67bc5a0`, perbaikan jeda `f9ab33d`.
Tanggal plan: 2026-12-23
Terakhir diperbarui: 2026-12-27

## Tujuan
Begitu server menyala, simpang yang muat kapasitas langsung dideteksi dan bayangan Max Pressure berjalan sendiri,
tanpa tombol "Mulai live simpang" dan tanpa halaman dibuka. Membuka halaman hanya memasang video penonton (MSE);
deteksi tetap berjalan. Berlaku untuk SEMUA simpang ke depan, bukan hanya satu. Prasyarat untuk
`plan/2026-12-23-mvp-max-pressure-kamera.md`.

## Keadaan kode sekarang
- Sesi live berhenti sekitar 2,5 menit setelah halaman ditutup: sewa jangkar 2 menit
  (`SEWA_SIMPANG_MS`, `dashboard/server/deteksi/koleksi-live.ts:40`) ditambah 30 detik tanpa klien (`koleksi-live.ts:25-28`).
- Hanya satu simpang aktif (`koleksi-live.ts:7`, penolakan `SIMPANG_LAIN_AKTIF`); maksimal `DETEKSI_KAMERA_MAKS`
  kamera (bawaan DML 4, CPU 1; `koleksi-live.ts:12-14`, `koleksi-bawaan.ts:36`).
- Anggaran FPS `DETEKSI_FPS_TOTAL` (bawaan DML 20, CPU 4) dibagi rata; di bawah 3 FPS per kamera = peringatan
  (`LANTAI_FPS_KAMERA = 3`, `koleksi-live.ts:41`).
- Bayangan hanya satu simpang (`dashboard/server/bayangan/koordinator.ts`). Satu `PengelolaLive` per kamera
  (`dashboard/server/deteksi/pengelola.ts:397`); `KoleksiLive` per simpang.

## Keputusan hasil diskusi
Keputusan pemilik 23 Des 2026: tanpa centang/kolom "dipantau". Sistem menyesuaikan sendiri; bila komputer tidak
mampu, sebagian simpang otomatis tidak dijalankan.

Aturan usulan manajer (**menunggu konfirmasi pemilik**):
1. Satu simpang utuh atau tidak sama sekali (Max Pressure butuh semua kaki; bukan per kamera).
2. Prioritas tetap: simpang yang sedang dibuka pengguna diutamakan; sisanya urutan tetap (mis. paling awal
   terdaftar). Tanpa menyala-mati bergantian.
3. Kapasitas dari anggaran nyata: minimal 3 deteksi/dtk per kamera. DML sekitar 18-20 deteksi/dtk total (kira-kira
   6 kamera, atau 1 simpang 4 kamera). Bila terukur <3 terus-menerus selama 3 menit SETELAH masa tenggang warm-up
   (3 menit), simpang berprioritas terendah dihentikan dan tidak dicoba lagi selama 5 menit (diubah 25 Des 2026;
   semula 1 menit / 10 menit, lihat "Perbaikan jeda").
4. Status jujur di UI: "Tidak berjalan: kapasitas penuh", bukan "BASI".
- Pengecualian opsional di Kelola simpang (bawaan tidak ada) untuk simpang uji atau kamera yang tak boleh dipantau
  terus.
- "Rekam" = catat angka, bukan video. Tombol "Hentikan" tetap ada untuk admin.
- Hubungan dengan rancangan arsitek 16 Des (`plan/2026-12-15-video-mse-dan-ringkasan-pola.md`, tahap 0-6, sekitar
  13-16 hari kerja untuk multi-simpang penuh): ini versi lebih sederhana, tanpa kolom `dipantau`, perkiraan 2-3 hari.
  Ditunda: tampilan kapasitas rapi, simpang kedua, uji ketahanan 24 jam, bayangan multi-simpang. Konteks bayangan:
  `plan/2026-12-09-mode-bayangan-lampu.md`.

## Langkah implementasi
1. Penjadwal kapasitas (logika murni, tanpa ONNX/ffmpeg): menerima daftar simpang berprioritas, anggaran FPS, dan
   ukuran nyata; mengeluarkan simpang yang dijalankan/dihentikan sesuai aturan 1-3.
2. Mulai otomatis saat server menyala lewat `KoleksiLive`, tanpa bergantung pada `perpanjang` dari halaman; jangkar
   internal tetap menjaga sesi.
3. Izinkan lebih dari satu simpang aktif sesuai penjadwal (ubah aturan satu simpang di `koleksi-live.ts`).
4. Sambung ulang otomatis bila kamera putus.
5. Hubungkan bayangan Max Pressure ke simpang yang berjalan otomatis.
6. UI: status "Tidak berjalan: kapasitas penuh"; tombol "Hentikan" admin; pengecualian opsional di Kelola simpang.

## File yang terdampak
- `dashboard/server/deteksi/koleksi-live.ts`, `koleksi-bawaan.ts`, `pengelola.ts` (jalur diperiksa dengan grep).
- `dashboard/server/bayangan/koordinator.ts`.
- `dashboard/server/api/live-simpang.ts`, `dashboard/server/deteksi/gerbang-live.ts`.
- Penjadwal baru di `dashboard/server/deteksi/`; komponen status di `dashboard/app/components/simpang/`.
- `dashboard/CLAUDE.md` baris aturan CCTV ("satu simpang aktif pada satu waktu, maksimal 4 kamera"): perlu diubah
  bila langkah 3 dipakai. Ini keputusan yang **butuh persetujuan pemilik**; steward yang mengubahnya.

## Cara verifikasi
- Tes: `bun test --cwd "<jalur>\dashboard" tests` dengan tes sintetis penjadwal kapasitas (prioritas, ambang <3 selama
  3 menit setelah tenggang, jeda 5 menit, simpang utuh); typecheck `tsc --noEmit` nol galat; lint.
- Uji manual: server menyala, tanpa halaman dibuka, 1 jam; simpang berjalan dan bayangan aktif; buka halaman hanya
  memasang video.

## Risiko dan batasan
- Beban 24 jam belum diuji.
- Kamera putus harus tersambung ulang otomatis.
- Syarat layanan pengelola CCTV untuk pemantauan terus-menerus belum diperiksa.
- Aturan CCTV tetap: hanya baca; tanpa video ke disk; URL tidak boleh sampai ke browser, log, atau pesan galat; semua
  tampilan belum diuji di browser/CCTV nyata.
- Di CPU kapasitas hanya 1 kamera, jadi simpang 4 kaki tidak muat (butuh DML).

## Hasil L1 (24 Des 2026, cabang `fitur/pantau-otomatis-adaptif`, belum di-commit)
Keputusan pemilik 24 Des (final): simpang utuh; prioritas tetap; minimal 3 deteksi/dtk/kamera, <3 selama 60 dtk =
simpang berprioritas terendah dihentikan + jeda 10 menit; status "Tidak berjalan: kapasitas penuh"; env
`DETEKSI_PANTAU_OTOMATIS` (bawaan aktif, hanya 0/false/off/no mematikan); "rekam" = angka ke DB, tanpa video ke disk;
pengecualian simpang ditunda.
- Penjadwal murni `dashboard/server/deteksi/penjadwal-pantau.ts` (`rencanaPantau`), supervisor
  `dashboard/server/deteksi/pantau-otomatis.ts` (tick 30 dtk: nyalakan lewat `KoleksiLive.mulai` dengan aktor null,
  jaga jangkar lewat `perpanjang`, hentikan bila lambat), singleton + `mulaiPantauOtomatis()` di `koleksi-bawaan.ts`,
  dipanggil dari `server/prod.ts` dan `server/dev.ts`. Anggaran memakai `fpsTotal()`/`kameraMaks()` koleksi dan
  `LANTAI_FPS_KAMERA` yang sudah ada.
- Bayangan: koordinator mengikuti simpang aktif koleksi, jadi simpang yang dipantau otomatis ikut berbayangan tanpa
  perubahan `koordinator.ts`.
- API: `GET /api/app/live-simpang/pantau-otomatis`; henti manual (`DELETE`) menjeda simpang itu 10 menit supaya tidak
  langsung dinyalakan lagi. UI: `pantau-simpang.tsx` (tombol Mulai diganti lencana "Dipantau otomatis", Hentikan
  tetap), `PilihSimpangPantau.tsx` (lencana status), `TileKamera.tsx` (teks status menggantikan "Live belum dimulai"
  dan lencana Basi saat tidak berjalan).
- Tes: `dashboard/tests/deteksi/pantau-otomatis.test.ts` (19 tes sintetis; koleksi palsu). `tests/preload.ts` memaksa
  `DETEKSI_PANTAU_OTOMATIS=0`, dan supervisor juga mati saat `NODE_ENV=test`.
- Verifikasi: tes terarah (tests/deteksi, live-simpang-api, pantau-simpang-ssr, pantau-komponen-ssr, tile-simpang)
  300 lulus 0 gagal; `tsc --noEmit` 0 galat; biome bersih pada berkas yang diubah.

Batasan (jujur):
- `KoleksiLive` masih SATU simpang aktif (`maksSimpang = 1`). Simpang lain yang sebenarnya muat anggaran tampil
  "kapasitas penuh". Multi-simpang bersamaan dan bayangan multi-simpang belum dibuat.
- Kamera putus: yang ada hanya sambung ulang per sesi kamera di `pengelola` plus tick supervisor yang menyalakan
  ulang bila seluruh sesi berhenti (maks 30 dtk). Tidak dibangun mekanisme baru.
- Simpang yang dibuka pengguna tetapi tidak muat tidak dijaga jangkar (berhenti sendiri bila tak ditonton).
- Judul "Live berjalan/Live tidak berjalan" dan Layar pantau tidak diuji di browser; tidak ada tes UI baru.
- `dashboard/CLAUDE.md` sudah diperbarui; syarat layanan pengelola CCTV belum diperiksa.

Perbaikan review (24 Des): jeda diset SEBELUM henti (dibatalkan bila henti gagal); jeda henti manual 60 menit
(`JEDA_HENTI_MANUAL_MS`); FPS terukur = minimum kamera, kamera fps 0 dihitung lambat setelah tenggang awal 30 dtk
(`TENGGANG_AWAL_MS`); simpang yang live-nya aktif tidak ditandai "kapasitas penuh" (status mengikuti kenyataan) dan
lencana oranye tidak tampil saat live aktif.
Dampak: selama simpang dipantau otomatis, tugas berat yang butuh `adaLiveAktif` (pra-label, hitung, ganti model,
simulasi) tertolak. Cara menjeda: tombol Hentikan (jeda 60 menit) atau env `DETEKSI_PANTAU_OTOMATIS=0`.

Belum diuji: jalan nyata di CCTV/DML, uji manual 1 jam oleh pemilik (server menyala tanpa halaman dibuka; simpang
berjalan, bayangan aktif; buka halaman hanya memasang video; matikan dengan env), beban 24 jam, tampilan browser.

## Perbaikan jeda (25 Des 2026, cabang `perbaikan/pantau-otomatis-jeda`, belum di-commit)
Regresi di mesin pemilik: live "Dijeda sementara" dan tidak jalan. Akar: tenggang 30 dtk dihitung dari `mulaiMs` sebelum model selesai dimuat (DML sampai 60 dtk), satu kamera lambat mematikan keempatnya (<3 FPS 60 dtk = henti + jeda 10 menit); tombol Mulai tampil karena `berjalanOtomatis` hanya benar untuk status `berjalan`; `rendahSejak` tidak direset saat jeda.
- Tenggang warm-up `TENGGANG_AWAL_MS` = 180 dtk, dihitung sejak frame pertama masuk (tanpa frame: sejak sesi mulai, jadi minimal 180 dtk sejak mulai). Selama tenggang FPS tidak diukur. Hitungan "rendah" memakai satu objek `Pantauan` yang dibuang saat sesi/simpang berganti, saat jeda, dan saat simpang berhenti.
- FPS rendah hanya status "lambat" (`lambat` di `GET /pantau-otomatis`, lencana kuning "Dipantau otomatis (lambat ...)"). Henti otomatis hanya bila minimum <3 FPS terus-menerus >= 180 dtk setelah tenggang (`BATAS_RENDAH_MS`); jeda 5 menit (`JEDA_ULANG_MS`).
- Ringkasan memuat `jeda[simpang] = {alasan: manual|fps-rendah, sisaDetik}`; UI: "Dijeda (FPS rendah), sisa 5 menit" + tombol Lanjutkan. `POST /api/app/live-simpang/:simpangId/lanjutkan` (semua peran login, seperti Mulai) membatalkan jeda dan memicu tick; 409 `PANTAU_MATI` bila env mematikan. Mulai manual juga membatalkan jeda. Tidak ada `audit()` (endpoint live lain juga tidak memakainya); hanya log info tanpa identitas.
- Tombol "Mulai live simpang" dihapus dari UI saat pemantauan otomatis aktif; tampil hanya bila `aktif=false` (env `DETEKSI_PANTAU_OTOMATIS=0`) lewat komponen `AksiLiveSimpang.tsx`. "Ganti ke simpang ini" (super-admin) tetap.
- Klik Mulai/Lanjutkan yang menggantung: `KoleksiLive.serial` memasang POST di belakang `mulai` supervisor (sampai `LIVE_SIBUK` 120 dtk). Kini supervisor menandai `sedangMenyalakan()`; POST Mulai dan Lanjutkan saat itu langsung 409 `PANTAU_MENYALAKAN` ("Server sedang menyalakan ... Tunggu sebentar"). DELETE (Hentikan) tidak diubah dan masih bisa antre.
- Tes: pantau-otomatis (warm-up lambat, rendah sebentar, henti hanya setelah 180 dtk, jeda habis tidak langsung henti, Lanjutkan), live-simpang-api (lanjutkan, PANTAU_MENYALAKAN, Mulai membatalkan jeda), pantau-komponen-ssr (tombol Mulai/Lanjutkan per status). Belum diuji di CCTV/DML nyata dan browser.

## Ringkasan 27 Des 2026
- Perbaikan jeda sudah di-merge ke `main` lokal (`f9ab33d`): tenggang 180 dtk, tombol Mulai dihapus saat pemantauan
  otomatis aktif, tombol Lanjutkan, tombol "Coba nyalakan". L1 sendiri di `67bc5a0`.
- Uji nyata belum ada. Langkah: `plan/uji.md` bagian B (1 jam, DML, tanpa tombol Mulai, tutup halaman 10 menit di
  tengah). Jadwal dan urutan: bagian "Langkah konkret berikutnya" di `plan/2026-12-23-mvp-max-pressure-kamera.md`.
