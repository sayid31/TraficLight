# Video MSE di Layar pantau simpang dan ringkasan pola

Status: rencana (menunggu persetujuan pemilik); Tahap 0 dan 1 dikerjakan (lihat Hasil)
Tanggal plan: 2026-12-15
Terakhir diperbarui: 2026-12-15

Rujukan: `plan/2026-12-09-simpang-layar-pantau.md` (Layar pantau simpang), `plan/2026-12-09-analisis-pola-lalin.md`
(A3/A4 dipakai ulang), `plan/2026-12-14-rapikan-layar-pantau.md` (tata letak lama yang diubah di sini).

## Tujuan
- Mengganti tile JPEG (±2 FPS ke kanvas) di Layar pantau simpang dengan video MSE yang lebih mulus, dengan kotak
  deteksi digambar sebagai overlay.
- Mengukur dulu penyebab FPS deteksi tidak rata antarkamera (Puputan 1,1 vs Kenyeri 5,9) sebelum memperbaikinya.
- Merapikan tata letak Layar pantau.
- Mengganti isi ringkasan simpang dari kondisi 15 menit menjadi pola: jam macet/padat, profil arus per jam, dan
  komposisi jenis kendaraan per jam.

## Keputusan hasil diskusi (15 Des 2026)
- Pemilik memilih **MSE**, bukan HLS sungguhan. Alasan: HLS menambah delay 6-10 detik dan menulis segmen, padahal ada
  aturan tanpa video ke disk. MSE menunda ±1-2 detik, hanya di memori, dan jalurnya sudah ada untuk live satu kamera.
- **Ukur dulu** sebelum memperbaiki FPS tidak rata (Puputan 1,1 vs Kenyeri 5,9). Perbaikannya masuk plan lanjutan
  setelah laporan tahap 0.
- Layout dirapikan (tahap 1).
- Ringkasan **tetap ditampilkan**, tetapi isinya diganti menjadi pola (jam macet, komposisi per jam). Isi lama
  (kondisi 15 menit: indeks eksperimental, antrean persen pita, kend/jam yang undercount) dianggap tidak sesuai
  kebutuhan.
- Data pola baru (per jenis) ada sejak A1 (15 Des 2026), jadi awalnya tampil "data belum cukup".

### Temuan kode
- Jalur MSE ada untuk live satu kamera: `server/deteksi/aliran-mse.ts` (ffmpeg A salin ke fMP4; B dekode rgb24 +
  showinfo; C x264 hanya bila privasi aktif atau kodek bukan H.264), `fmp4.ts`, klien `app/lib/live/mse.ts`
  (`PemutarMse`, `deteksiUntukTampil` tunda 0,7 dtk, loncat ke tepi live, buffer dibatasi). `pengelola.ts` menyimpan GOP
  dan `umumkanJpeg` sebagai fallback.
- Penghalang di simpang: penonton tile mengabaikan mse (`mintaMse && !tile`, `pengelola.ts` ±711); sesi simpang memakai
  penonton jangkar tanpa video; `koleksi-bawaan.ts` belum memberi `buatSumberMse`.
- Tile sekarang: satu WebSocket per kamera (`pakai-simpang.ts`), JPEG ~2 FPS ke kanvas (`TileKamera.tsx`).
- Zona waktu belum ada (`simpang.daerah` berupa teks bebas).
- Indeks, ambang, dan episode macet sudah ada di `server/simpang/ringkasan.ts` (`tingkatSesaat`, `lamaMacetMenit`,
  `bacaAmbang`, env `PANTAU_*`) dan dipakai ulang.

## Langkah implementasi

Urutan dan titik berhenti: 0 Ukur (Berhenti 0: pemilik menjalankan dan melapor; tahap 2 dan seterusnya menunggu
laporan) → 1 Layout (Berhenti 1: pemilik menilai di browser dan ponsel) → 2 MSE 1 kamera (Berhenti 2a) → 3 MSE 2
kamera (Berhenti 2b: angka CPU/bandwidth) → 4 MSE 4 kamera (Berhenti 2c: angka dan keputusan privasi) → 5 Ringkasan
pola (Berhenti 3). Tahap 1 dan 5 boleh berjalan paralel dengan tahap lain.

### Tahap 0 - Ukur (usaha 0,5-1 hari)
Env `DETEKSI_UKUR=1` (bawaan mati; tidak mengubah perilaku). Log per kamera tiap 10 detik, tanpa URL dan tanpa frame:
- Sumber (`aliran-mse.ts`, `sumber.ts`): frame sumber diterima/detik, resolusi sumber, frame dibuang antrean "terbaru".
- `pengelola.ts`: waktu tunggu antre kolam, waktu `session.run` (diukur di Worker `pekerja-ort.ts` lalu dikirim
  balik), waktu pelacakan, waktu siarkan (rata-rata dan p95).
- `detektor-bersama.ts`: provider aktual (termasuk turun ke CPU), jumlah dilayani/dibuang kolam, panjang antrean.
- `koleksi-live.ts`: anggaran FPS per kamera dan jumlah kamera bersesi.
- Satu baris global: lag event loop (`monitorEventLoopDelay` atau selisih `setInterval`) dan CPU proses.

Hipotesis: (a) resolusi Puputan lebih besar, sehingga dekode ffmpeg B (satu thread, pipa rgb24) jadi penyempit;
(b) frame sumber bergelombang (HLS PTZ); (c) FIFO kolam tidak adil (2 Worker DML untuk 4 kamera); (d) anggaran FPS
dinamis menekan kamera tertentu; (e) model/ukuran masukan berbeda per kamera.

Cara pemilik (Bun Windows, DML): set `DETEKSI_UKUR=1` di lingkungan server sendiri, restart `bun run dev`; jalankan
simpang Denpasar 3 menit tanpa membuka video; ulangi dengan Puputan saja, Kenyeri saja, lalu 4 kamera bila ada; salin
6 baris log terakhir per kamera, CPU dari Task Manager, dan kombinasi kamera yang dipakai.

### Tahap 1 - Layout (usaha 1 hari)
- Desktop: kiri span 8 berisi grid tile 2x2; kanan span 4 berisi kartu Lampu sejajar tile (tidak ada ruang kosong di
  bawah tile).
- Tombol "Detail per kaki" di kartu Lampu membuka Drawer sisi kanan (bukan accordion ke bawah).
- Baris penuh di bawah untuk ringkasan pola; sebelum tahap 5 tampil "Pola segera hadir".
- Ponsel satu kolom: satu tile terpilih, kartu Lampu, tombol Detail, pola.
- Dihapus dari UI: tabel kaki, KPI 15 menit (Tingkat, Kend/jam, Indeks, Lama macet), Popover per baris di
  `PanelRingkasan.tsx`; footer catatan diperpendek.
- `server/simpang/muat-pantau.ts` dan `ringkasan.ts` **tidak dihapus** (masih dipakai badge tile dan lampu
  bayangan). Worker wajib memeriksa pemakai sebelum menghapus apa pun.

### Tahap 2-4 - MSE bertingkat (1 kamera 1-1,5 hari; 2 kamera 0,5 hari; 4 kamera 1 hari termasuk penyetelan)
Server (`koleksi-bawaan.ts`, `koleksi-live.ts`, `pengelola.ts`, `aliran-mse.ts`):
- Opsi video `mse` atau `rgb` per sesi simpang lewat env `DETEKSI_SIMPANG_VIDEO` (bawaan `rgb` sampai tahap 2 lulus).
- `koleksi-bawaan` mengisi `buatSumberMse` dengan filter privasi per kamera.
- Penonton tile yang meminta mse diizinkan hanya bila sesi bermode mse.
- Encode privasi (ffmpeg C) malas: hanya jalan bila ada penonton MSE untuk kamera itu.
- Batas penonton MSE per kamera; tolak tegas bila melebihi `DETEKSI_KAMERA_MAKS`.
- Statistik `fpsSumber`, `kbpsKlien`, `encodeUlang` di status super-admin.

Klien (`pakai-simpang.ts`, `TileKamera.tsx`, baru `TileVideoMse.tsx`):
- `<video muted playsInline>` + `PemutarMse`.
- Overlay kanvas terpisah, digambar lewat `requestAnimationFrame` dari `deteksiUntukTampil` (pesan deteksi seq+pts),
  mengikuti `currentTime`; hanya tile yang terlihat digambar.
- Tab tersembunyi: jeda dan buang antrean; saat kembali, loncat ke tepi live.
- Skala `object-fit: contain` dihitung dari ukuran elemen dan `videoWidth/Height`.
- Fallback ke tile JPEG bila server menjawab mode jpeg, browser tak mendukung, pemutar galat, atau buffer macet
  > 8 detik (sambung ulang sebagai penonton tile, tanpa restart sesi), dengan lencana kecil "JPEG".
- Ponsel: hanya satu kamera terpilih yang memegang MSE.

Bertingkat lewat env `DETEKSI_SIMPANG_MSE_MAKS` (1, 2, 4). Ukur di tiap tingkat: CPU proses + ffmpeg
(`DETEKSI_UKUR`), bandwidth keluar per kamera dan total (`kbpsKlien`), FPS deteksi sebelum/sesudah, serta dari
browser: loncat/tahan, depan (detik buffer), `selisihMs` kotak.

### Tahap 5 - Ringkasan pola (server 1,5 + UI 1,5 + tes 0,5 = ±3,5 hari)
Server: `server/analisis/pola.ts` (fungsi murni; API hanya membungkus).
- Sumber: `sampel_menit` per kaki simpang; rentang hari 7/14/30 (bawaan 7, batas atas 90).
- Zona waktu: kolom baru `simpang.zona_waktu` (IANA: Asia/Jakarta, Asia/Makassar, Asia/Jayapura) lewat migrasi
  drizzle. Isi awal dari daerah (Denpasar jadi Asia/Makassar, lainnya Asia/Jakarta); super-admin bisa mengubah. Jam
  lokal dihitung dengan `Intl.DateTimeFormat` pada zona itu (bukan jam server atau `localtime` SQLite). Respons memuat
  `zonaWaktu`; UI menampilkan "WITA" dan sejenisnya.
- Sel = (hari lokal, jam lokal, kaki); valid bila >= 30 menit berdata. Menit berdata = ada baris `sampel_menit`; celah
  bukan nol.
- (a) Profil arus per jam 0-23: kendaraan/jam = jumlah masuk / menit berdata x 60 (PCU/jam dari `masuk_jenis` sebagai
  pilihan berlabel placeholder). Agregat antarhari memakai median (rata-rata ikut dikembalikan); jam berprofil bila
  >= 2 hari valid; respons memuat `jumlahHari` per jam. Gabungan simpang = jumlah profil kaki; jam penuh hanya bila
  semua kaki berdata, selain itu "sebagian kaki".
- (b) Jam macet/padat (label eksperimental): indeks menit memakai fungsi indeks yang sama dengan `ringkasan.ts`
  (diekstrak jadi fungsi murni bersama), ambang `bacaAmbang` (`PANTAU_*`). Episode macet = menit berturut-turut >=
  ambang macet selama minimal `menitMacet`; celah > 2 menit memutus. Per jam: frekuensi macet (% hari valid yang
  punya episode), rata-rata menit macet/hari, durasi episode median dan terpanjang. Jam puncak digabung menjadi
  jendela, diurut menurut frekuensi lalu arus. Catatan di UI: arus saat macet bisa turun karena deteksi tertinggal
  (sekitar 1/3 kendaraan terdeteksi), sehingga profil arus dan jam macet bisa tampak bertentangan.
- (c) Komposisi per jam: persen motor/mobil/bus/truk/lain dari `masuk_jenis` pada menit yang kolomnya tidak null; per
  jam disertakan jumlah menit berdata jenis dan total hitungan; < 200 kendaraan tercatat berarti tanpa persen. Catatan:
  data per jenis ada sejak 15 Des 2026, dan deteksi motor/truk bias.
- (d) Kalimat otomatis berbasis aturan, mis. "Puncak arus 07 sampai 08 dan 16 sampai 17; macet paling sering 16
  sampai 17 (eksperimental); motor mendominasi." Tiap klausa hanya muncul bila syaratnya terpenuhi: puncak arus >= 6
  jam valid dan >= 2 hari; macet >= 3 hari data dan >= 1 episode; jenis dominan bila komposisi cukup.
- (e) Data belum cukup: "Baru N dari 24 jam punya data (M hari)"; jam kosong dikosongkan, bukan nol; tanpa kalimat
  bila syarat tak terpenuhi; alasan "Data hanya terkumpul saat live menyala". Median dipakai; P25-P75 hanya bila >= 5
  hari.
- Endpoint `GET /api/app/simpang/:id/pola?hari=7&kaki=<kameraId opsional>`: semua peran login; `no-store`; cache
  memori 5 menit per (simpang, hari, kaki); validasi hari dalam {7, 14, 30}; simpang tidak ada menjawab 404 seragam;
  tanpa URL kamera dan tanpa frame.

UI:
- `app/components/analisis/PolaSimpang.tsx` (kartu baris penuh di bawah Layar pantau), `BatangJam.tsx` (24 batang SVG
  sendiri, jam kosong berpola garis), `StripMacet.tsx` (strip warna frekuensi macet), `KomposisiJam.tsx` (batang
  bertumpuk).
- Kontrol Segmented "Gabungan | tiap kaki" dan 7/14/30 hari; label "hitungan mesin, belum dikoreksi" dan "indeks
  macet eksperimental"; ponsel satu kolom; Popover per batang; tanpa dependensi grafik.
- Dipakai ulang oleh `/app/analisis` nanti: modul `pola.ts` = awal A3, komponen SVG = A4. Plan analisis diberi
  catatan: versi penuh menambah peta panas jam x hari dan daftar episode tanpa menggandakan agregasi; versi mini
  hanya marginal per jam.

## File yang terdampak
- Tahap 0: `server/deteksi/aliran-mse.ts`, `sumber.ts`, `pengelola.ts`, `detektor-bersama.ts`, `pekerja-ort.ts`,
  `koleksi-live.ts`; baru `server/deteksi/ukur.ts`, `tests/deteksi/ukur.test.ts`.
- Tahap 1: `pantau-simpang.tsx`, `PanelRingkasan.tsx`, `PanelLampuBayangan.tsx`, `TileKamera.tsx`; baru
  `DrawerKaki.tsx`; pembantu `layar.ts`.
- Tahap 2-4: `koleksi-bawaan.ts`, `koleksi-live.ts`, `pengelola.ts`, `aliran-mse.ts`, `pakai-simpang.ts`,
  `TileKamera.tsx`; baru `TileVideoMse.tsx`; `tests/deteksi/koleksi-live.test.ts`, `tests/live-mse.test.ts`, tes
  `pakai-simpang`.
- Tahap 5: baru `server/analisis/pola.ts`, rute API pola, migrasi drizzle `simpang.zona_waktu`, ekstraksi fungsi
  indeks dari `server/simpang/ringkasan.ts`, `PolaSimpang.tsx`, `BatangJam.tsx`, `StripMacet.tsx`,
  `KomposisiJam.tsx`, tes baru; catatan di `plan/2026-12-09-analisis-pola-lalin.md`.

## Cara verifikasi
- Tes: `bun test` penuh hijau (baseline dicatat sebelum dan sesudah tiap tahap); `tsc --noEmit -p .` 0 galat; lint;
  build.
- Tes sintetis tahap 5: jam lokal WIB/WITA termasuk tengah malam; normalisasi menit berdata, sel valid, median;
  episode macet dan celah; komposisi dengan `masuk_jenis` campuran null/terisi; kalimat untuk tiap keadaan
  kecukupan; endpoint (200, 404, validasi hari); migrasi `zona_waktu`.
- Tes tahap 1: pembantu `layar.ts`. Tahap 2-4: sesi mse/rgb, encode malas, fallback.
- Uji server hanya di port lain (mis. 3077) dengan `DATABASE_FILE` sementara, tanpa membuka frame CCTV.
- Uji browser dan ponsel dilakukan pemilik di tiap titik berhenti. Tahap 2-4 tidak bisa diuji agent (butuh CCTV dan
  DML). Uji video nyata hanya oleh pemilik.
- Hasil ditulis jujur di bagian Hasil, termasuk yang tidak diuji.

## Risiko dan batasan
1. CPU 4x x264 bila ada privasi (terbesar di tahap 4). Mitigasi: encode malas, skala turun sebelum encode. Privasi
   tidak boleh ditutup di klien. Alternatif: kurangi jumlah kamera MSE, atau kamera berprivasi tetap tile JPEG;
   diputuskan di Berhenti 2c.
2. Bandwidth mode salin ±1-4 Mbps per kamera x penonton. Ukur `kbpsKlien`; ada opsi skala turun di server.
3. Sinkron overlay (pts showinfo, tunda 0,7 dtk); deteksi bisa terlambat saat CPU penuh. Pantau `selisihMs`.
4. Deteksi turun karena MSE berebut CPU; tahap 0 menjadi garis dasar.
5. Browser: banyak dekoder dan batas buffer; ponsel hanya satu video.
6. Data pola belum cukup atau bias karena hanya terkumpul saat live menyala (penjadwal A2 belum ada).
7. Bias deteksi motor/truk; makin macet, hitungan makin kecil.
8. Zona waktu salah (kolom baru). Mitigasi: label zona di UI dan bisa diubah super-admin.
9. Indeks macet eksperimental; ambang belum disepakati.

## Pertanyaan terbuka (dengan usulan)
1. Isi Drawer "Detail per kaki": usul status kamera per kaki (live, FPS, basi, resolusi) dan pola per kaki; tanpa KPI
   15 menit.
2. Lencana tingkat di tile: usul dihapus (kondisi 15 menit); lencana galat/basi dan FPS tetap.
3. Kolom `simpang.zona_waktu`, Denpasar jadi WITA, bisa diubah super-admin: usul ya.
4. Pola dilihat semua peran login (versi mini); `/app/analisis` penuh tetap super-admin.
5. Satuan arus: kendaraan/jam (PCU berlabel placeholder sebagai pilihan).
6. Syarat cakupan: jam valid >= 30 menit, profil >= 2 hari, kalimat >= 6 jam valid; disesuaikan setelah melihat data.
7. Rentang bawaan 7 hari, pilihan 14 dan 30.
8. Bila privasi membuat 4x x264 terlalu berat: (a) kurangi kamera MSE, (b) kamera berprivasi tetap JPEG, (c)
   turunkan resolusi. Usul (b) lalu (c), diputuskan setelah angka tahap 4.
9. `DETEKSI_UKUR` bawaan mati: usul ya.
10. Perbaikan FPS antarkamera masuk plan lanjutan setelah laporan tahap 0.

Usaha total ±9-11 hari kerja worker, belum termasuk jeda titik berhenti dan 1-2 hari cadangan penyetelan CPU.

## Hasil (diisi setelah selesai)

### Tahap 0 - Ukur (15 Des 2026) - status: dikerjakan (kode selesai; pengukuran oleh pemilik belum dilakukan)
- Berkas: baru `dashboard/server/deteksi/ukur.ts`, `dashboard/tests/deteksi/ukur.test.ts`, `ukur-kolam.test.ts`; instrumentasi
  tipis di `pengelola.ts`, `detektor-bersama.ts`, `detektor.ts` (`HasilDetektor.praMs/pascaMs` opsional; Worker `pekerja-ort.ts`
  sudah mengirim `pra/infer/pasca`, tidak diubah), `koleksi-live.ts`. Dokumen: `.env.example`, `dashboard/README.md`, `CHANGELOG.md`.
- Keputusan: saklar `DETEKSI_UKUR=1` dibaca sekali; mati = `ukurKamera()` null, tanpa timer/log/alokasi per frame. Frame sumber/dtk
  dan frame dibuang sumber dihitung di pengelola dari `FrameMentah.seq` dan `sumber.info.dibuang` (tanpa menyentuh `aliran-mse.ts`/
  `sumber.ts`). `infer` = praolah + `session.run` (diukur di Worker); `pasca` = NMS. Lag loop: `monitorEventLoopDelay` (ada di Bun
  1.4.4), cadangan selisih `setInterval` 100 ms. CPU = `process.cpuUsage` (Worker ikut, ffmpeg anak TIDAK). Log lewat `console.log`
  (satu baris, mudah disalin), hanya id kamera dan angka; id/label disaring (tes memastikan tanpa `://`, `@`, `?`).
- Perintah dan hasil (Bun 1.4.4 Windows): `bun run tsc --noEmit -p .` 0 galat; `biome check server/deteksi tests/deteksi` bersih;
  `bun test tests/deteksi` 222 lulus, 2 dilewati, 0 gagal (sebelum tes kolam baru); `bun test tests` penuh sekali sendirian: 1854 lulus,
  23 dilewati, 0 gagal (tes pengelola/koleksi lama tidak diubah, tetap hijau dengan saklar mati).
- Uji nyata tanpa CCTV: `tests/deteksi/live-nyata.test.ts` (sesi `PengelolaLive` mode rekaman, model asli, ffmpeg asli) dengan
  `DETEKSI_UKUR=1 LIVE_UJI_NYATA=1 LIVE_UJI_DETIK=35 DETEKSI_KLIP=<latih/rekaman/magelang_20261204-1505.mp4>`, DB sementara dari preload,
  frame tidak dilihat. Baris tercetak tanpa URL, mis. `fpsSumber=7.9 res=640x360 deteksi/s=7.8 infer=111ms(p95 119) pasca=3.1ms
  lacak=1-2ms siar=0.6ms jpeg=5.5ms dibuang=0/0 anggaran=8` dan `global lagLoop=1ms(maks 4-14) cpu=49%(inti 790%)`. Angka masuk akal
  (deteksi/s mengikuti anggaran 8).
- Belum diuji: kolam bersama (`antreKolam`, `provider`, `dibuang` kolam) hanya lewat tes worker palsu, bukan sesi simpang nyata
  (mode satu kamera memakai detektor sendiri sehingga kolom itu `-`); DML; CCTV/HLS/MSE nyata; `tile` (hanya saat ada penonton tile);
  `kameraBersesi` hanya muncul di sesi simpang. Pengukuran pemilik (Denpasar, Puputan, Kenyeri, 4 kamera) belum dijalankan.
- Cara pemilik: lihat `dashboard/README.md` bagian "Pengukuran kinerja deteksi".

### Tahap 0b - Ukur lanjutan (16 Des 2026) - status: dikerjakan (kode dan tes selesai; pengukuran ulang oleh pemilik belum dilakukan)
- Latar: ukur nyata pemilik (4 kamera Denpasar, DML): `fpsSumber` 7-8, tahap terukur ~100 ms, tetapi `deteksi/s` 0,5-1, CPU 1,7%, lag loop 1,7 ms,
  dibuang 66-70 per 10 dtk. Hipotesis: H1 frame HLS tiba berombongan per segmen dan antrean `terbaru` (kapasitas 1) membuang hampir semuanya;
  H2 latensi `postMessage` Worker di luar infer; H3 `it.next()` kosong lama.
- Berkas: `server/deteksi/ukur.ts` (selang, gelombang, ringkasan, kolom baru), `sumber.ts` (`AntreanBingkai.pantauMasuk`, `SumberVideo.pasangPantauMasuk?`
  opsional), `ffmpeg.ts` dan `aliran-mse.ts` (meneruskan kait ke antrean), `pengelola.ts` (tungguFrame/tidur/putaran/semuaDeteksi/rttWorker/umurFrame),
  `detektor.ts` (`kirimMs`, hanya bila `ukurAktif()`), `detektor-bersama.ts` (`antreMs` ke hasil), `tests/deteksi/ukur.test.ts`, `dashboard/README.md`, `CHANGELOG.md`.
- Keputusan: selang diukur di `AntreanBingkai.push` (sebelum membuang); kait `null` bila mati (satu pemeriksaan null per frame, tanpa alokasi). `gelombang` =
  >= 2 frame berturut-turut dengan selang < 50 ms. `rttWorker` memakai waktu janji `detektor.deteksi` (bukan `Promise.all`) dikurangi antre+kirim+pra+infer+pasca,
  agar encode JPEG tidak mengotori; `semuaDeteksi` tetap `Promise.all` penuh. Perilaku deteksi/pacing/anggaran/sumber tidak diubah.
- Perintah dan hasil: tsc 0 galat; biome bersih pada berkas yang diubah; `bun test tests/deteksi` 232 lulus, 2 dilewati, 0 gagal; `bun test tests` penuh sekali
  sendirian 1856 lulus, 23 dilewati, 0 gagal. Uji nyata klip lokal (live-nyata, `DETEKSI_UKUR=1`, 35 dtk, tanpa CCTV): mis. `selang<10ms=0 selang>500ms=0
  selangMax=163ms selangMed=126ms gelombang=0(rata 0,maks 0) tungguFrame=0.1ms(p95 0.2) tidur=6.3ms putaran=127.1ms(p95 135.2) semuaDeteksi=117.4ms kirim=0.3ms
  rttWorker=0.8ms umurFrame=371.4ms(p95 384)` (aliran rata, jadi bukan H1; `umurFrame` tinggi karena adapter berkas memakai antrean berurutan).
- Belum diuji: HLS/CCTV nyata, DML, kolam bersama nyata (di klip lokal `antreKolam=-`), MSE.
- Cara pemilik: lihat `dashboard/README.md` bagian "Pengukuran kinerja deteksi" (kolom Tahap 0b dan cara membaca).

### Tahap 0c - Pacing HLS (16 Des 2026) - status: selesai, BAWAAN AKTIF
- Latar: ukur 0b membuktikan frame HLS tiba berombongan per segmen (±2 dtk); antrean `terbaru` kapasitas 1 membuang hampir semua, `deteksi/s` 0,6-1,4.
- Perubahan (awalnya di balik `DETEKSI_HLS_PACING=1`; sejak hasil ukur di bawah bawaan AKTIF, `DETEKSI_HLS_PACING=0` mematikan dengan argumen lama identik): `sumber.ts` (`pacingHlsAktif`, `pilihModePacing`, opsi `pacingHls` pada `bangunArgsFfmpeg`: `-re` atau `-readrate 1` lalu `-live_start_index -1` sebelum `-i`), `ffmpeg.ts` (`modePacingHls`: deteksi versi lewat `-version`, cache, gagal = `-re`), `aliran-mse.ts` (`hlsTepiLive`: `-live_start_index -1` saja; `-re` sudah ada), `tests/deteksi/hls-pacing.test.ts`, `.env.example`, `README.md`, `CHANGELOG.md`.
- Hasil (ukur pemilik 16 Des 2026, 4 kamera Denpasar, DML, `DETEKSI_UKUR=1`): `deteksi/s` naik dari 0,6-1,4 ke 4,3-4,5 pada keempat kamera, gelombang frame hilang, `tungguFrame` 2-15 ms, CPU bun 4,8%.
- Keputusan pemilik: pacing kini BAWAAN AKTIF (`pacingHlsAktif`: hanya `DETEKSI_HLS_PACING=0`/false/off/no yang mematikan; nilai kosong/aneh = aktif). Hanya jenis hls terpengaruh; berkas lokal/rekaman tidak.

### Tahap 1 - Layout (15 Des 2026) - status: dikerjakan (kode dan tes selesai; uji visual oleh pemilik belum dilakukan)
- Berkas: baru `dashboard/app/components/simpang/DrawerKaki.tsx` (Drawer kanan; ponsel penuh lebar; isi `IsiDrawerKaki` = lampu simulasi
  per kaki + status kamera per kaki, tanpa KPI) dan `PolaSegera.tsx` (placeholder "Pola per jam segera hadir"); ubah `pantau-simpang.tsx`
  (Grid span 8/4 `align="stretch"`, ponsel satu kolom, Drawer, placeholder), `PanelLampuBayangan.tsx` (tombol "Detail per kaki"
  menggantikan Accordion; `BarisKaki` dan `useLewatDetik` diekspor; kartu `h="100%"`), `PanelRingkasan.tsx` (tinggal `FooterCatatan` satu
  baris; Popover "Catatan" hanya bila server mengirim catatan), `TileKamera.tsx` (lencana tingkat dihapus; FPS dan basi/galat tetap),
  `layar.ts` (hapus `barisKaki`, `ringkasKosong`, `nilai`, `persen`, `lamaMacet`, `teksKomposisi`, `warnaTingkat`, `teksAmbang`, tipe
  terkait; baru `statusKameraKaki`). Tes: `simpang-layar.test.ts` diperbarui; `pantau-tabel-kaki-ssr.test.ts` dihapus dan diganti
  `pantau-komponen-ssr.test.ts`; `pantau-simpang-ssr.test.ts` tidak berubah (lulus). Dokumen: `CHANGELOG.md`, `dashboard/CLAUDE.md`.
- Keputusan: pertanyaan terbuka 1 dan 2 dijalankan sesuai usul (Drawer berisi status kamera dan lampu per kaki; lencana tingkat tile
  dihapus). "Pola per kaki" di Drawer belum ada (menunggu Tahap 5). Breakpoint ponsel diubah dari 48em ke 62em (md) sesuai brief; antara
  62em dan 75em tile 2x2 lebar penuh dengan kartu Lampu di bawahnya. `muat-pantau.ts`, `ringkasan.ts`, `server/api/pantau.ts`, `NAMA_TINGKAT`
  di `api.ts` dibiarkan (masih dipakai server/tes atau tipe API).
- Perintah dan hasil: `bun run tsc --noEmit -p .` 0 galat; `biome check --write` pada berkas yang diubah bersih; `bun test tests/pantau-komponen-ssr.test.ts
  tests/simpang-layar.test.ts tests/pantau-simpang-ssr.test.ts` 42 lulus; `bun test tests` penuh sekali sendirian: 1848 lulus, 23 dilewati, 0 gagal.
- Belum diuji: tampilan di browser (tinggi kartu Lampu sejajar tile, Drawer, ponsel), `bun run build` (dilewati supaya `build/` pemilik
  tidak tertimpa), halaman penuh dengan data (SSR hanya keadaan memuat; komponen diuji terpisah), CCTV nyata.
- Uji browser pemilik: buka `/app/pantau/<simpang>` lalu (1) 1366x768 dan 1920x1080: tile 2x2 di kiri, kartu Lampu setinggi tile di kanan tanpa
  ruang kosong di bawah tile, placeholder pola satu baris di bawah; (2) klik "Detail per kaki": Drawer dari kanan berisi lampu per kaki dan status
  kamera (live, FPS, basi, resolusi, galat), tutup dengan Esc/klik luar; (3) 375x667: satu tile + pilihan U/T/S/B, kartu Lampu, tombol Detail
  membuka Drawer penuh lebar, tanpa gulir horizontal; (4) tombol Mulai/Henti/Ganti, toggle kotak deteksi, dan lencana FPS/basi di tile masih bekerja.

### Tahap 2 - MSE satu kamera di simpang (16 Des 2026) - status: kode siap, menunggu uji browser/ukur pemilik
- Berkas server: `server/deteksi/aliran-mse.ts` (opsi `enkodeMalas`, `perluVideo`, statistik `encodeAktif`), `pengelola.ts` (opsi `sesiMse`, `enkodeMalas`, `batasPenontonMse`, `tundaMatiVideoMs`; penonton tile boleh `mse`; `infoVideo`), `koleksi-live.ts` (`mseMaksEfektif`, kamera MSE = kamera pertama, status `video`/`statistikVideo`, `tonton(..., {mse})`, `KlienTile.kirimBiner`), `koleksi-bawaan.ts` (env, `buatSumberMse` hanya untuk kamera MSE), `gerbang-live.ts` + `kontrak-live.ts` (pesan tile membawa `mse`), `ukur.ts` (kolom `mseFps`, `mseKbps`, `mseEnkode`). Klien: baru `app/components/simpang/TileVideoMse.tsx`, `app/lib/live/video-simpang.ts`; ubah `TileKamera.tsx`, `app/routes/app/pantau-simpang.tsx`, `klien-live.ts` (tile meneruskan `mse`). Dokumen: `.env.example`, `README.md`, `CHANGELOG.md`, `dashboard/CLAUDE.md`.
- Keputusan: (1) env `DETEKSI_SIMPANG_VIDEO=rgb|mse` (bawaan `rgb` = perilaku lama; nol perubahan), `DETEKSI_SIMPANG_MSE_MAKS` dibaca tetapi dibatasi 1 (`MSE_MAKS_TAHAP`), `DETEKSI_SIMPANG_MSE_PENONTON` (bawaan 3). (2) Kamera MSE ditetapkan server saat live dimulai (kamera pertama dalam urutan kaki berarah) dan diumumkan lewat `video: 'mse'|'jpeg'` di status; klien tidak memilih sendiri. Di ponsel hanya kamera terpilih yang memakai MSE, dan hanya bila itu kamera MSE yang ditetapkan server (kamera lain tetap JPEG). (3) Privasi: kamera berprivasi TETAP boleh MSE karena encode x264 (ffmpeg C, sudah ada) malas: dinyalakan saat ada penonton mse (mulai dari init + keyframe berikutnya), dimatikan 5 dtk setelah yang terakhir; pada mode malas aliran asli tidak pernah diteruskan ke klien (ada tes ffmpeg asli pada klip lokal). Pilihan "kamera berprivasi tetap JPEG" tidak dipakai karena tidak diperlukan; keputusan beban CPU tetap di Berhenti 2a. (4) Penonton jangkar tetap tanpa video; sesi MSE dibuat lewat opsi `sesiMse` pengelola. Penonton tile yang meminta mse diizinkan hanya bila sesi mse dan slot penonton ada; selain itu server mengirim `video` mode `jpeg` dan tile tetap menerima JPEG kecil. (5) Tab tersembunyi: soket dan pemutar ditutup (video dijeda), saat terlihat sambung baru dari tepi live (GOP terakhir). Fallback ke JPEG + lencana "JPEG": server jawab jpeg, browser tak dukung MSE, pemutar galat, video macet > 8 dtk. (6) URL CCTV tidak ada di pesan, status, maupun log baru; tidak ada video ke disk.
- Perintah dan hasil (Bun 1.4.4 Windows via WSL): `bun run tsc --noEmit -p .` 0 galat; `biome check --write` pada berkas yang diubah bersih (2 peringatan lama di `tests/helpers/cctv-simpang.ts`, tidak disentuh); tes baru `tests/deteksi/simpang-mse.test.ts` (sesi rgb/mse, izin penonton, batas slot, jawaban jpeg, klien tanpa biner, encode malas, status per peran), `tests/video-simpang.test.ts` (pembantu klien murni), `tests/live-klien.test.ts` (tile mengirim `mse`), `tests/deteksi/aliran-nyata.test.ts` (encode malas dengan ffmpeg asli pada `asset/clip_60s.mp4`, tanpa CCTV; frame tidak dilihat). `bun test tests` penuh sekali sendirian: 1884 lulus, 23 dilewati, 0 gagal (dua tes lama diperbarui karena tile kini meneruskan `mse`: `tile-simpang.test.ts` parsePesanKlien dan `simpang-layar.test.ts`).
- Belum diuji: browser nyata (pemutaran, overlay kotak, lencana JPEG, ponsel, tab tersembunyi), CCTV/HLS nyata, DML, beban CPU x264 dengan privasi, bandwidth `kbpsKlien` nyata, banyak penonton, sinkron overlay (`selisihMs`) di tile.
- Uji browser/ukur pemilik (Bun Windows, DML), PowerShell dari `dashboard`: `$env:DETEKSI_SIMPANG_VIDEO="mse"; $env:DETEKSI_UKUR="1"; $env:DETEKSI_PROVIDER="dml"; $env:DETEKSI_HLS_PACING="1"; bun run dev` lalu: (1) mulai live simpang Denpasar; tile kamera pertama berupa video halus (bukan JPEG patah) dengan kotak mengikuti kendaraan; tiga tile lain tetap JPEG; (2) buka lalu tutup tab/geser tile keluar layar: soket tile ditutup, saat kembali video lanjut dekat tepi live; (3) ponsel 375x667: pilih kaki lain, tile JPEG; pilih kamera MSE, video; (4) simulasi fallback: browser tanpa MSE atau set `DETEKSI_VIDEO=jpeg` -> lencana "JPEG" dan tile tetap tampil; (5) ukur 3 menit: salin baris `[ukur]` kamera MSE (kolom `mseFps`, `mseKbps`, `mseEnkode`) dan `deteksi/s` kamera lain, bandingkan dengan mode `rgb`; CPU dari Task Manager; super-admin: `statistikVideo` di `GET /api/app/live-simpang`; (6) bila kamera MSE berprivasi: catat CPU saat `mseEnkode=ya` dan setelah tab ditutup 5 dtk (`mati`). Berhenti 2a: pemilik menilai kehalusan, CPU, dan bandwidth sebelum tahap 3 (2 kamera).

### Tahap 3-4 - MSE semua kamera simpang (16 Des 2026) - status: kode siap, menunggu ukur pemilik (4 kamera)
- Keputusan pemilik: video live simpang memakai MSE untuk SEMUA kamera simpang yang sedang dibuka (hanya simpang yang dibuka aktif; maks 4 kamera MSE per simpang). Kaki baru otomatis ikut. JPEG tetap fallback.
- Perubahan: bawaan `DETEKSI_SIMPANG_VIDEO=mse` (`rgb` = lama persis; `DETEKSI_VIDEO=jpeg` tetap mematikan); `DETEKSI_SIMPANG_MSE_MAKS` bawaan 4 (<1/tak valid = 4; `MSE_MAKS_TAHAP` diganti `MSE_MAKS_BAWAAN`), kamera sesi sampai batas bermode mse, sisanya JPEG + lencana. Server: encode malas per kamera tetap, batas penonton tetap, `statistikVideo` untuk semua kamera MSE, baru `kbpsKlienTotal` (super-admin) dan `mseKbpsTotal` di baris global `[ukur]` (`koleksi-live.ts`, `koleksi-bawaan.ts`, `ukur.ts`). Klien: `pilihKameraMse` mengembalikan semua kamera MSE, `pantau-simpang.tsx` memakai `Set` (kegagalan satu kamera hanya menurunkan tile itu); ponsel hanya memasang tile terpilih (tersembunyi dijeda, kembali dari tepi live; cleanup MediaSource/URL di `PemutarMse.tutup`). Dokumen: README, CHANGELOG, `dashboard/CLAUDE.md`, `.env.example`.
- Tes: `simpang-mse.test.ts` (bawaan, 3 dan 4 kamera mse, kamera ke-5 jpeg, mseMaks 2, kaki baru, kegagalan satu kamera tidak mengganggu lain, encode malas independen, henti menutup semua sumber, status total kbps), `pabrik-mse-asli.test.ts` (env bawaan/rgb/jpeg/MSE_MAKS tak valid), `video-simpang.test.ts`, `ukur.test.ts`. `bun run tsc --noEmit -p .` 0 galat; biome bersih; `bun test tests` penuh sendirian 1899 lulus, 23 dilewati, 0 gagal (setelah perbaikan review).
- Belum diuji: browser nyata (4 `<video>` bersamaan, kebocoran memori, ponsel), CCTV/HLS nyata, DML, beban CPU 4x x264 dengan privasi, bandwidth nyata, proses ffmpeg yatim pada proses nyata (hanya tes sumber palsu dan tes ffmpeg asli tahap 2).
- Ukur pemilik (4 kamera, `DETEKSI_UKUR=1`): CPU ffmpeg dan bun (Task Manager), `kbpsKlien` per kamera dan `mseKbpsTotal`, `deteksi/s` per kamera, bandingkan dengan `DETEKSI_SIMPANG_VIDEO=rgb`. Menurunkan beban: `DETEKSI_SIMPANG_MSE_MAKS=2` (sisanya JPEG) atau `DETEKSI_SIMPANG_VIDEO=rgb`. Berhenti 4: pemilik menilai angka.
- Perbaikan review (16 Des 2026): fallback JPEG per tile tidak lagi permanen. Alasan sementara (`buffer-macet`, `pemutar-galat`, termasuk batas tunggu init) mencoba MSE lagi setelah 45 dtk, berlipat (45/90/180 dtk), maks 3 percobaan lalu menetap JPEG sampai live ulang; `tak-didukung` dan `server-jpeg` permanen. Pembantu murni di `app/lib/live/video-simpang.ts` (`catatGagalMse`, `mulaiCobaLagiMse`, `jadwalCobaLagiMse`, `gagalMse`); `pantau-simpang.tsx` mereset peta saat id simpang/live berganti dan membersihkan timer saat unmount. `TileVideoMse.tsx` melaporkan `STATUS_AWAL` saat dijeda (badge tidak "berjalan"). Tes baru: isolasi antar tile, jadwal/jeda berlipat/maks, rgb tanpa `buatSumberMse`, 4 kamera x 1 penonton. Belum diuji di browser.

### Hasil tahap 5-6 - Ringkasan pola (16 Des 2026) - status: kode siap, menunggu uji pemilik
- Permintaan pemilik 16 Des: UI tabel/grafik analisis per jam di halaman simpang supaya hasil deteksi terlihat. Keputusan "diasumsikan sesuai usulan": satuan kendaraan/jam; PCU opsional berlabel placeholder; lencana "hitungan mesin, belum dikoreksi" dan "indeks macet eksperimental".
- Server: baru `dashboard/server/analisis/pola.ts` (murni: jam lokal `Intl`, sel valid >= 30 menit berdata, median/P25-P75 (>= 5 hari), episode macet dengan celah > 2 menit memutus, komposisi (< 200 kendaraan = tanpa persen), kalimat otomatis per klausa, status kecukupan), `muat-pola.ts` (pemuat + cache 5 menit), `demo-pola.ts` (data sintetis + penolak jalur app.db). `server/simpang/ringkasan.ts`: fungsi `indeksMenit` diekstrak dan dipakai `lamaMacetMenit` (perilaku sama; tes ringkasan lama hijau), `CELAH_MENIT_MS` diekspor. Skema `simpang.zona_waktu` + migrasi `0007_loving_maestro.sql` (ADD COLUMN bawaan Asia/Jakarta, UPDATE Denpasar = Asia/Makassar; TIDAK diterapkan ke `storage/app.db`). `SimpangLengkap.zonaWaktu`. Endpoint `GET /api/app/simpang/:id/pola` di `server/api/simpang.ts`.
- UI: `app/components/analisis/` (`PolaSimpang.tsx`, `BatangJam.tsx`, `StripMacet.tsx`, `KomposisiJam.tsx`, `GrafikDasar.tsx`; SVG sendiri, Popover per batang, Segmented 7/14/30 dan Gabungan/kaki), `app/lib/simpang/pola.ts`; dipasang di `pantau-simpang.tsx`; `PolaSegera.tsx` dihapus. Alat pratinjau `dashboard/tools/seed-pola-demo.ts` (DB sementara saja).
- Tes: `tests/analisis/pola.test.ts` (35), `tests/simpang-pola-api.test.ts` (14: endpoint 401/200/404/400, cache, zona, migrasi 0007 dengan migrator asli, penolak app.db), `tests/pola-komponen-ssr.test.ts`, `tests/pantau-komponen-ssr.test.ts` diperbarui. Hasil perintah penuh dicatat di laporan pekerja (tsc 0 galat, biome bersih, `bun test tests` penuh).
- Belum diuji: tampilan di browser dan ponsel (Popover per batang, ukuran SVG, Segmented di layar sempit), data nyata (data per jenis baru ada sejak 15 Des 2026, sebagian besar jam kemungkinan masih kosong), migrasi pada `storage/app.db` pemilik, UI ubah zona waktu.
- Langkah pemilik: cadangkan `storage/app.db`, restart `bun run dev` (migrasi 0007 otomatis), buka `/app/pantau/<simpang>`, lihat kartu "Pola per jam"; pratinjau data sintetis: lihat `dashboard/README.md` bagian "Pola per jam".
- Perbaikan review (16 Des 2026): (1) penolak `app.db` diperkuat (`realpath`, banding inode untuk symlink/hardlink/nama 8.3, huruf besar-kecil, akhiran titik/spasi, `::$DATA`, berkas -wal/-shm) dan seed menolak DB yang berisi data selain data demo (`periksaIsiDbDemo`; hanya DB kosong atau berpenanda `seed-pola-demo`); (2) hari macet dihitung dari episode sah (>= menitMacet), satu menit di atas ambang bukan macet; (3) jendela/kalimat macet mengabaikan jam dengan < 3 hari valid; (4) episode dari sel tidak valid tidak dihitung, episode lintas jam: menit dibagi per jam, durasi utuh di jam mulai (terdokumentasi); (5) kunci cache memuat ambang PANTAU_*, zona, dan daftar kaki; (6) UI membuang data lama saat simpang/rentang/kaki berganti, kalimat deteksi dibuat umum; (7) zona waktu tak sah jatuh ke Asia/Jakarta dengan catatan (bukan 500). Verifikasi: tsc 0 galat, biome bersih, `bun test tests` penuh sendirian 1953 lulus, 23 dilewati, 0 gagal.
