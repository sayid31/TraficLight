# Sinkron kartu hitungan live

Status: selesai (kode dan tes); tampilan browser dan uji live belum diuji
Tanggal plan: 2026-12-01
Terakhir diperbarui: 2026-12-01

## Tujuan
Diagnosa live Magelang (1 Des 2026) menunjukkan kartu hitungan membingungkan dan angkanya tidak sejalan: garis masuk
penanda di tepi atas frame (masuk ~0, antrean masuk − keluar hanya turun dari nilai awal), ID sering berganti di dalam
zona (32/66 track lahir di zona, 24 hilang di zona), 5 dari 10 kendaraan keluar zona lewat sisi lain (bukan garis
berhenti), antrean % berbasis latar jarang terisi (rata ±1,6%) padahal kotak terdeteksi rata ±21% pita, jendela
"Menunggu" memakai `fpsMaks` 8 padahal live ±5,4 fps (diagnosa: 2,1 fps), kartu punya angka ganda, dan nilai awal
antrean IO tidak tampil. Tujuan: kartu jujur dan konsisten, antrean % yang tidak butuh latar, dan hitungan masuk yang
tidak bergantung pada satu garis saja. Garis penanda digeser pengguna sendiri (bukan bagian plan ini).

## Keputusan hasil diskusi (pengguna, 1 Des 2026, "kerjakan")
- B. UI `KartuHitungan`: angka utama sementara = "Terlihat di zona" + "Menunggu". Antrean (masuk − keluar) tetap
  tampil dengan rumus jelas ("6 = awal 8 + masuk 0 − keluar 2"), angka ganda dihapus, masuk/keluar di kartu konsisten
  dengan antrean IO, peringatan bila masuk 0 lebih dari 2 menit padahal ada yang keluar (arahkan ke Editor penanda).
- C1. Editor penanda memberi peringatan bila garis masuk/berhenti berada < 5% tinggi/lebar frame dari tepi.
- C2. Jendela "Menunggu" dan kotak terkunci memakai fps terukur sesi (bukan `fpsMaks`), setara ±1,5 dtk.
- C3. Antrean IO juga menghitung "masuk" untuk track yang masuk zona lewat sisi lain (melintas batas zona dari luar),
  tetap sekali per track, tidak untuk track nilai awal; track lahir dekat tepi masuk dipertimbangkan (lihat Hasil).
  Ganti ID di tengah zona TIDAK boleh menambah masuk.
- D. Antrean % baru dari kotak (tanpa latar): zona antrean dibagi 20 pita dari garis berhenti ke arah garis masuk
  (pembagian pita sama dengan `PengukurAntrean`); pita terisi bila ada titik bawah-tengah kotak di dalamnya; SEMUA kotak
  di zona ikut; antrean % = pita terisi berturut-turut dari garis berhenti, toleransi celah 1 pita kosong. Jadi antrean %
  utama live; antrean % latar tetap dihitung sebagai pembanding bila latar ada. DB, grafik, dan Layar pantau memakai yang
  baru; keduanya disimpan (kolom baru, data lama tidak diubah). Jalur keluaran yang dibandingkan kesetaraan 3e
  (`DETEKSI_DEDUP=0`) tidak diubah; angka baru = bidang tambahan.

## Langkah implementasi
1. Modul murni `server/lalin/antrean-kotak.ts` (D) dan tes sintetis.
2. `AntreanIo` (C3): masuk lewat batas zona + lahir dekat tepi masuk, hitungan masuk/keluar/penyesuaian sejak nilai awal,
   peringatan `masukMacet`; `LapisAntrean` memasok geometri dan antrean % kotak.
3. `MesinLalin.aturFpsEfektif` dan `PenyaringTerkunci.aturFpsEfektif` (C2); pengelola mengukur fps sesi live
   (hanya sumber `cctv`) lalu menerapkannya.
4. Kontrak `HitunganLive`/`KakiLive`/`AntreanIoLive` (bidang tambahan opsional); pengelola mengisi.
5. Sampel: migrasi kolom `antrean_kotak` (detik) dan `antrean_kotak_rata/maks` (menit); penulis, penyimpanan, ringkasan,
   grafik, Layar pantau.
6. UI `KartuHitungan` + `format.ts` (B). Peringatan tepi di editor (C1, `server/lalin/penanda/tepi.ts`).
7. Tes, tsc, lint, build, kesetaraan 3e, ukur klip sebelum/sesudah.

## File yang terdampak (semua di `dashboard/`)
- `server/lalin/antrean-kotak.ts` (baru), `server/lalin/antrean-io.ts`, `server/lalin/mesin.ts` (hanya
  `aturFpsEfektif`), `server/lalin/penanda/tepi.ts` (baru).
- `server/deteksi/kontrak-live.ts`, `server/deteksi/pengelola.ts`.
- `server/db/schema.app.ts`, migrasi baru, `server/sampel/{penulis,penyimpanan,ringkasan}.ts`.
- `app/components/live/KartuHitungan.tsx`, `app/lib/live/format.ts`, `app/components/penanda/EditorPenanda.tsx`,
  `app/components/sampel/GrafikSampel.tsx`, `app/routes/app/pantau.tsx`.
- `tools/ukur-antrean-io.ts`, `.env.example` (opsi baru).
- Tes baru/diubah di `tests/`.

## Cara verifikasi
- `bun test --cwd "<dashboard>" tests` (terakhir 1066 lulus, 20 dilewati), tsc lokal, lint (54 peringatan lama), build
  (hapus `build/`).
- Kesetaraan 3e `DETEKSI_DEDUP=0` tetap selisih 0 (`tools/kesetaraan-3e.ts`).
- `tools/ukur-antrean-io.ts` (clip_60s, garis masuk sintetis): angka sebelum/sesudah.
- Uji live singkat opsional (maks 1 sesi 60 dtk, hanya angka) bila tidak ada sesi live pengguna.
- Tampilan browser tidak diuji agent; cara uji pengguna ada di Hasil.

## Risiko dan batasan
- Antrean % kotak tidak membedakan kendaraan diam/bergerak dan = persen pita (bukan meter); kendaraan yang tidak
  terdeteksi tidak mengisi pita.
- "Masuk lewat sisi" dan "lahir dekat tepi" bisa menghitung ganda bila ID berganti dekat tepi; dimitigasi (butuh
  terlihat di luar zona dulu, atau lahir dekat tepi tanpa pendahulu yang baru hilang di dekatnya), tidak dihapus.
- Keluar lewat sisi zona (selain garis berhenti) belum dihitung (tidak diminta).
- Semua angka = jumlah kotak/track, bukan akurasi (tanpa hitungan manual).

## Hasil (diisi setelah selesai)
### Keputusan desain
- C3 (masuk lewat sisi, `AntreanIo.masukBatas`): dihitung bila track PERTAMA kali terlihat di luar zona lalu berada di
  dalam poligon dengan umur >= 3 frame. Track yang lahir di dalam zona tidak pernah dihitung lewat aturan ini, walau
  titiknya sempat goyang keluar-masuk batas, sehingga ID yang berganti di tengah zona tidak menambah masuk.
- C3 (lahir dekat tepi masuk): track lahir di dalam zona dihitung masuk bila <= 0,04 x diagonal dari garis masuk (atau dari
  batas zona di separuh jauh dari garis berhenti), tanpa tumpukan dengan track lain di zona, dan tanpa track yang baru
  hilang (<= 2 dtk) dalam 0,6 x diagonal kotak di dekatnya (dianggap lanjutan). Risiko: ID yang berganti dekat tepi masih
  bisa lolos jika pendahulunya hilang lebih dari 2 dtk atau jauh. Tiap track sekali per kaki (garis, sisi, atau tepi:
  yang lebih dulu menang). Bisa dimatikan: `ANTREAN_MASUK_SISI=0`, `ANTREAN_MASUK_LAHIR_TEPI=0`.
- Konsistensi kartu: masuk/keluar di kartu = jumlah masuk/keluar antrean IO (sejak nilai awal yang sama dengan rumus
  per kaki), bukan kumulatif mesin. Rumus selalu tepat: total = awal + masuk − keluar + penyesuaian (penyesuaian =
  koreksi otomatis/pembulatan ke 0). `hitungan.masuk/keluar` di kontrak dan tabel sampel TIDAK diubah (kumulatif mesin,
  tetap selisih per detik di DB), jadi masuk/keluar tersimpan bisa beda dari kartu. Tanpa garis masuk: kartu cara lama.
- Peringatan masuk macet dihitung di server (`masukMacet`: masuk 0 selama >= 120 dtk sejak nilai awal padahal ada keluar).
- C2: `MesinLalin.aturFpsEfektif` dan `PenyaringTerkunci.aturFpsEfektif`; pengelola mengukur fps sesi (tiap 15 frame
  setelah 3 dtk, hanya sumber `cctv`, diterapkan bila selisih >= 20%) dan memakainya juga saat mesin dibuat ulang.
  Rekaman tetap fps video / stride. Jalur 3e tidak memanggilnya.
- D: kolom baru `antrean_kotak` (detik) dan `antrean_kotak_rata/maks` (menit), migrasi `0004_breezy_mathemanic`; kolom
  lama `antrean_persen` tetap = latar. Kotak yang dihitung = track yang diteruskan ke mesin (kotak terkunci tidak ikut),
  titik acuan = anchor penanda (bawaan bawah-tengah). Grafik/Layar pantau memakai kotak bila ada, selain itu latar.
- C1: `server/lalin/penanda/tepi.ts`: peringatan bila KEDUA ujung garis berada <= 5% dari satu tepi (garis yang hanya satu
  ujungnya menyentuh tepi tidak diperingatkan). Hanya peringatan; penanda tersimpan tidak diubah.

### Verifikasi (1 Des 2026)
- Tes penuh: 1094 lulus, 20 dilewati, 0 gagal (sebelumnya 1066; +28 tes baru: `tests/lalin/antrean-kotak-sisi.test.ts`
  22, `tests/live-kartu.test.ts` 5, sampel 1, pengelola +asersi). tsc 0 galat, lint 0 galat (54 peringatan lama), build
  berhasil (folder `build/` dihapus).
- Kesetaraan 3e `DETEKSI_DEDUP=0 ... --kepala nms --tanpa-python` (hasil ONNX tersimpan): semua baris varian D selisih 0
  (masuk 8, keluar 8, antrean timur 8,08, area lain 12,62, total 20,7, antrean % 91,39). `MesinLalin` hanya ditambah
  `aturFpsEfektif`; keluaran tidak berubah.
- Ukur klip `tools/ukur-antrean-io.ts` (`clip_60s`, 600 frame, garis masuk SINTETIS di tepi atas zona timur), sebelum
  (tanpa masuk sisi/tepi) -> sesudah: antrean IO min 2 / maks 6 / rata 5,24 -> 2 / 11 / 6,33; terlihat di zona 3 / 12 /
  6,75 (sama); selisih rata IO − terlihat −1,51 -> −0,42; masuk IO sejak awal 4 -> 10 (garis+sisi saja 5, garis+tepi saja 9,
  semuanya 10), keluar 4; penyesuaian 1 -> 0; masuk macet tidak muncul. Antrean % dari kotak min 0 / maks 65 / rata
  20,25 vs antrean % latar rata 91,39 (latar `asset/latar.png` untuk klip ini hampir selalu penuh; keduanya bukan
  akurasi). Lonjakan masuk didominasi aturan "lahir dekat tepi" (+5 dari +6): paling berisiko menghitung ganda; tanpa
  hitungan manual belum bisa dinilai benar/salahnya.

### Belum diuji
- Tampilan browser (kartu, peringatan masuk macet, peringatan tepi di editor, grafik, Layar pantau).
- Uji live singkat TIDAK dijalankan (tidak ada jaminan tanpa sesi live pengguna; butuh CCTV nyata).
- Pengaruh fps terukur pada live nyata (hanya diuji pada mesin/penyaring sintetis dan bagian pengelola kompil/tes lama).
- Keluar lewat sisi zona (selain garis berhenti) belum dihitung (di luar permintaan); antrean IO tetap hanya turun lewat garis berhenti.

### Cara uji pengguna di browser
1. Restart `bun run dev` (migrasi `0004` jalan otomatis), buka kamera berpenanda, Mulai pantau.
2. Kartu: "Terlihat di zona antrean" dan "Menunggu" di baris pertama; "Antrean (% pita, dari kotak)" terisi tanpa latar;
   kartu kaki menampilkan rumus "N = awal A + masuk M − keluar K".
3. Biarkan >2 menit dengan garis masuk di tepi frame: harus muncul peringatan masuk macet bila ada yang keluar.
4. Editor penanda: letakkan garis masuk di tepi atas frame -> peringatan "Garis dekat tepi frame".

