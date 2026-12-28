# Rekam klip di Latih menumpang live

Status: tahap 1 (server, kelompok A + B + tes) dikerjakan 28 Des 2026; tahap 2 (UI, README, CHANGELOG) dikerjakan 28 Des 2026
Tanggal plan: 2026-12-28
Terakhir diperbarui: 2026-12-28

Catatan: semua fakta kode di bawah berasal dari rancangan arsitek (path relatif `dashboard/`), belum saya periksa ulang.
Tandai "dari rancangan arsitek, perlu dicek saat implementasi"; nomor baris bisa bergeser. Belum ada yang diuji.

## Tujuan
Rekam klip di Latih (`server/latih/rekam.ts`) harus bisa jalan saat live simpang atau pantau otomatis aktif, tanpa
mematikan live. Pemilik (28 Des 2026) menyetujui plan ini dan menetapkan bahwa capture/rekam tidak boleh mensyaratkan
live dimatikan. Plan terkait: `plan/2026-12-28-rapikan-kamera-pola-simulasi.md` (menu Kamera dipangkas; capture
dipindah ke Latih).

## Masalah (dari rancangan arsitek, perlu dicek saat implementasi)
- `rekam.ts` tidak memeriksa `adaLiveAktif`, tetapi ditolak 409 `KAMERA_SIBUK`: `rekam.ts:337-341` memanggil
  `ambilKunci` dan menolak bila pemegang kunci lain tidak cocok (`server/deteksi/kunci-kamera.ts:35-47`). Live
  simpang/pantau otomatis (kunci bergrup) menolak rekam kamera mana pun.
- Ditolak juga saat snapshot aktif (`rekam.ts:331-335`) atau ada tugas Latih lain (`rekam.ts:319-324`).
- Pantau otomatis membuat live hampir selalu jalan, jadi capture praktis memaksa live dimatikan.

## Temuan (dari rancangan arsitek, perlu dicek saat implementasi)
- Satu kamera live hanya punya 1 koneksi ke sumber: ffmpeg "hulu" membaca URL (`aliran-mse.ts:521`); ffmpeg deteksi
  membaca `pipe:0` (`:130-150`).
- Hulu menyalin video asli ke fMP4 (`-c copy`, `aliran-mse.ts:101-127`) dengan fps/resolusi asli. Rekam klip yang ada
  sudah `-c copy`, atau `drawbox` + libx264 bila ada privasi (`rekam.ts:56-69`), jadi kualitas klip dari aliran hulu
  setara.
- Frame RGB tidak layak untuk klip (dibatasi deteksi ±1 fps/kamera untuk 4 kamera, `koleksi-live.ts:300-316`).
- Sesi simpang memakai `sesiMse` dan `enkodeMalas` (`koleksi-bawaan.ts:106-107`).

## Keputusan hasil diskusi
- Opsi A (dipilih, direkomendasikan): rekam menumpang aliran fMP4 hulu yang sudah berjalan. Nol koneksi baru, live tidak
  terganggu.
- Opsi B (ditolak): koneksi ketiga ke sumber. Melanggar batas koneksi/CPU dan memperbesar risiko 403 dari sumber.
- Opsi C (ditolak): jeda pantau otomatis saat rekam. Menghilangkan data sampel, lampu simulasi, dan bayangan 1-5 menit;
  bertentangan dengan fitur utama.
- Aturan CCTV: live dan deteksi tetap tidak menulis ke disk. Hanya Latih yang menulis klip, seperti sekarang. Alamat
  CCTV tidak ikut ke jalur ini (mode menumpang tidak memakai URL).
- Bila kamera tidak punya aliran salin: tetap ditolak dengan alasan jelas, tanpa jeda otomatis.

## Perubahan aturan yang perlu persetujuan
`dashboard/CLAUDE.md:20,26` menyebut Latih/rekam sebagai pengecualian di luar mode simpang. Kalimat itu perlu
diperbarui agar mencatat bahwa rekam di Latih boleh menumpang aliran live yang sedang berjalan (tanpa sambungan baru ke
sumber, live tetap tidak menulis ke disk, hanya Latih yang menulis klip). Pengubahan kalimat itu menunggu persetujuan
pemilik; jangan diubah sebelum perintah mulai.

## Langkah implementasi
Urutan: kunci `server/deteksi/tap-hulu.ts` dan kontraknya dulu; lalu kelompok A, B, C paralel (berkas terpisah); lalu
tes integrasi.

0. Kontrak: `server/deteksi/tap-hulu.ts` (baru, hanya tipe): `TapHulu { init(Uint8Array); fragmen(Uint8Array); selesai() }`.
1. Kelompok A, `server/deteksi/*`:
   - `aliran-mse.ts`: tambah `pasangTapHulu?` pada `SumberMse`; `SumberFfmpegMse` menyimpan tap, memanggil
     `tap.init/fragmen` dalam try/catch setelah `pisahHulu.push(c)` (baris ~626), dan `tap.selesai()` di `finally`
     (~645).
   - `pengelola.ts`: `pasangTapHulu(kameraId, t)` mengembalikan pelepas atau null (hanya sesi cctv, kamera sama, belum
     berhenti, `s.mse`; pola `dengarFrame` `:551`).
   - `koleksi-live.ts`: `pengelolaKamera(kameraId)` (`:282`).
   - `live-aktif.ts`: `pasangTapHuluLive` (pola globalThis, tanpa impor ONNX).
   - Tes: `tests/deteksi/tap-hulu.test.ts`.
2. Kelompok B, `server/latih/*`:
   - `rekam-tap.ts` (baru): kelas `TapRekam implements TapHulu`. Simpan init; lewati fragmen sampai keyframe
     (`fmp4.ts:124`); tulis ke stdin ffmpeg tanpa membuang potongan; bila tertunda berlebih, rekam diakhiri
     `terpotong`; `selesai()` menutup stdin.
   - `rekam.ts`: `OpsiArgsRekam.dariPipa` (`-f mp4 -i pipe:0`, tanpa `-protocol_whitelist`/`-rw_timeout`, `-threads 2`
     bila privasi); `ProsesRekam.tulis/akhiriMasukan`; `DepRekam.pasangTap/kameraSedangLive` (opsional agar tes lama
     tetap hijau); `StatusTugas.mode: 'menumpang' | 'sendiri'`. Di `mulai()` (`:330-342`), bila ada pelepas tap: mode
     menumpang, lewati `snapshotAktif`, `ambilKunci`, `validasiAlamat`. Kode galat baru `LIVE_TANPA_VIDEO` (live kamera
     itu JPEG/belum siap) dan `LIVE_KAMERA_LAIN` (kamera bukan bagian live berjalan) menggantikan `KAMERA_SIBUK`
     generik. Pelepas tap dipanggil di `.finally` (`:413`). Klip `terpotong` bila live berhenti/sambung ulang di
     tengah (diterima bila >= 50% durasi).
   - `layanan.ts` (`buatLayananLatihNyata`, `:1181`): suntik dep; env `LATIH_REKAM_MENUMPANG=0` mematikan fitur.
   - Tes: `tests/latih/rekam-tap.test.ts`.
3. Kelompok C, `app/*` dan dokumen:
   - `app/lib/latih/api.ts`: `mode` di `TugasRekam`; pesan `LIVE_KAMERA_LAIN`: "Rekam hanya untuk kamera yang sedang
     dipantau. Hentikan pantau dulu, atau pilih kamera yang sedang live."; pesan `LIVE_TANPA_VIDEO`: "Live kamera ini
     memakai tampilan gambar (JPEG) sehingga rekaman tidak bisa menumpang. Hentikan pantau simpang ini, lalu coba
     lagi."
   - `app/components/latih/RekamKlip.tsx`: ganti teks konfirmasi (baris ~108-111) menjadi: rekaman diambil dari aliran
     live yang sama tanpa sambungan baru, live tetap jalan; tampilkan alert "Merekam dari live yang sedang berjalan"
     bila mode menumpang; klip terpotong menampilkan alasan.
   - Dokumen: `dashboard/CLAUDE.md:20,26` (setelah disetujui, lihat bagian di atas), `README.md`, `CHANGELOG.md`.
   - Opsional: endpoint cek-awal agar tombol Rekam dinonaktifkan beserta alasannya.
4. Tes integrasi `tests/latih/rekam-tap-integrasi.test.ts`: sumber jenis `berkas` dari salinan H.264 `clip_60s.mp4`;
   dilewati bila ffmpeg tidak ada.

## File yang terdampak
- Baru: `server/deteksi/tap-hulu.ts`, `server/latih/rekam-tap.ts`, `tests/deteksi/tap-hulu.test.ts`,
  `tests/latih/rekam-tap.test.ts`, `tests/latih/rekam-tap-integrasi.test.ts`.
- Diubah: `server/deteksi/{aliran-mse,pengelola,koleksi-live,live-aktif}.ts`, `server/latih/{rekam,layanan}.ts`,
  `app/lib/latih/api.ts`, `app/components/latih/RekamKlip.tsx`, `dashboard/CLAUDE.md`, `README.md`, `CHANGELOG.md`.
- Ukuran perkiraan: sedang, ±450 baris kode dan ±400 baris tes.

## Cara verifikasi
- Tes sintetis tanpa CCTV/supervisor nyata: tes baru di atas.
- Regresi harus tetap hijau: `tests/latih/rekam.test.ts`, `tests/latih/rekam-galat.test.ts`,
  `tests/deteksi/kunci-kamera.test.ts`, `tests/deteksi/koleksi-live.test.ts` (jalankan dengan `bun test <berkas>`).
- `bun run tsc --noEmit -p .` nol galat; `biome check` pada berkas yang diubah.
- Uji pemilik (mesin nyata, belum diuji):
  1. Rekam 1 menit saat simpang live (4 kamera), dengan dan tanpa area privasi, sambil memantau FPS dan stabilitas
     live.
  2. Putar klip dan cek area privasi tertutup.
  3. Tekan "Hentikan pantau" di tengah rekam: klip harus berstatus `terpotong`.
  4. Rekam kamera di luar simpang yang live: harus muncul pesan `LIVE_KAMERA_LAIN`.

## Risiko dan batasan
- Encode privasi (libx264) menambah CPU saat rekam dan bisa menurunkan FPS deteksi. Mitigasi `-threads 2`; belum
  diukur.
- Sumber sambung ulang di tengah rekam: klip terpotong.
- Membuang potongan merusak klip, sehingga rekam diakhiri (bukan dilanjutkan).
- Cakupan terbatas: kamera di luar `DETEKSI_SIMPANG_MSE_MAKS`, `DETEKSI_SIMPANG_VIDEO=rgb`, atau live satu kamera
  bermode JPEG tidak punya aliran salin. Live satu kamera yang sama tetap lewat jalur lama. Kamera tanpa aliran salin
  ditolak dengan alasan jelas.
- Semua fakta kode berasal dari rancangan arsitek dan perlu dicek saat implementasi.

## Rollback
- Set `LATIH_REKAM_MENUMPANG=0` lalu restart server, atau revert merge (perubahan bersifat tambahan).

## Catatan mulai kerja
Plan ini hanya mencatat rancangan. Implementasi dimulai setelah pemilik memerintahkan; ikuti alur git di
`CLAUDE.md` (cabang `fitur/rekam-menumpang-live` dari `main`, merge `--no-ff` oleh releaser atas perintah pemilik).

## Hasil tahap 1 (28 Des 2026, path relatif `dashboard/`)
Dikerjakan: `server/deteksi/{tap-hulu (baru), aliran-mse, pengelola, koleksi-live, live-aktif}.ts`,
`server/latih/{rekam, rekam-tap (baru), layanan}.ts`; tes baru `tests/deteksi/tap-hulu.test.ts`,
`tests/latih/rekam-tap.test.ts`, `tests/latih/rekam-tap-integrasi.test.ts` (ffmpeg nyata, sumber `berkas`),
pembantu `tests/helpers/fmp4-palsu.ts`. Fakta kode rancangan arsitek cocok dengan kenyataan (baris bergeser).

Penyimpangan dari rancangan:
- `DepRekam.kameraSedangLive` dilebur ke hasil `pasangTap` (`{ ok, lepas }` atau `{ ok:false, sebab }` dengan
  `tidak-live` | `kamera-lain` | `tanpa-video`).
- Hanya live SIMPANG yang ditumpangi; live satu kamera tetap jalur lama (kunci kamera yang sama sudah lolos).
- `pasangTapHulu` pada sumber mengembalikan null bila init belum diterima (jadi `LIVE_TANPA_VIDEO`).
- `tap.selesai()` dipanggil di `finally` pembaca hulu (bukan baris ~645 lama); tap yang melempar dilepas (`jumlahTapGalat`).
- Tulis ke ffmpeg gagal (pipa putus) tidak menandai `terpotong`; keutuhan dinilai dari kode keluar + durasi.
- Tap dilepas begitu ffmpeg rekam berakhir, supaya selesainya live sesudahnya tidak menandai klip terpotong.
- Batal di mode menumpang menutup stdin (bukan "q"). Pesan klip terpotong ada di `status.pesan`; `status.mode` dan
  `mode` di meta audit ditambahkan.

Verifikasi (28 Des 2026, urutan: tes, biome, tes ulang, tsc): `bun test` per berkas lulus semua: tap-hulu 9,
rekam-tap 13, rekam-tap-integrasi 2, rekam 13, rekam-galat 15, kunci-kamera 5, koleksi-live 24, pengelola 36,
pengelola-mse 5, simpang-mse 18; `biome check` 12 berkas bersih; `bun run tsc --noEmit -p .` nol galat.
Tidak diuji: CCTV nyata, beban CPU encode privasi (`-threads 2`) terhadap FPS deteksi, rekam menumpang dengan
simpang live nyata (uji pemilik poin 1-4 di atas masih berlaku).

## Hasil tahap 2 (28 Des 2026, path relatif `dashboard/`)
Dikerjakan: `app/lib/latih/api.ts` (`mode` di `TugasRekam`, pesan `LIVE_KAMERA_LAIN` dan `LIVE_TANPA_VIDEO`),
`app/components/latih/RekamKlip.tsx` (teks konfirmasi baru, keterangan "Merekam dari live yang sedang berjalan",
alasan klip terpotong dari `status.pesan`), `DaftarKlip.tsx` (keterangan pada lencana Terpotong), README, CHANGELOG;
tes baru `tests/latih/rekam-klip-ssr.test.ts` (6 tes). Verifikasi: tes terarah (41 lulus, termasuk app-routes), biome
4 berkas, tes ulang, `bun run tsc --noEmit -p .` nol galat. Tidak diuji: tampilan di browser, klik tombol/konfirmasi
(hanya render server), CCTV nyata.

## Temuan review dan perbaikannya (28 Des 2026)
- Sesi MSE ada tetapi init belum diterima (menyambung/sambung ulang) kini `LIVE_BELUM_SIAP` (409, "Live kamera ini
  sedang menyambung. Coba lagi beberapa saat."), bukan `LIVE_TANPA_VIDEO`. `PengelolaLive.pasangTapHulu` mengembalikan
  `'belum-siap'`; sebab baru `belum-siap` di `HasilPasangTap`. API `server/api/latih.ts` meneruskan `code` galat
  `GalatCctv` apa adanya (tanpa pemetaan baru); pesan UI di `app/lib/latih/api.ts`.
- Tes integrasi dengan area privasi (drawbox + libx264 + `-threads 2` dari pipa) ditambahkan.
- Env `LATIH_REKAM_MENUMPANG`: `0`, `false`, `off`, `no` (tanpa peka huruf besar-kecil) mematikan fitur
  (`menumpangMati`, `server/latih/layanan.ts`); nilai lain/kosong = hidup.
- `filterPrivasi` dihitung sebelum tap/kunci/`aktif` dipasang di `PerekamKlip.mulai`, jadi galatnya tidak membocorkan tap.
- Belum dikerjakan (saran opsional): cek-awal yang menonaktifkan tombol Rekam beserta alasannya.

## Hasil (diisi setelah selesai seluruh plan)
