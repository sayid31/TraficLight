# Live halaman Kamera tetap bisa jalan saat live simpang aktif

Status: tahap 1 (server, langkah 0-5) dan tahap 2 (klien, langkah 6; dokumen langkah 7 kecuali `dashboard/CLAUDE.md`)
dikerjakan 29 Des 2026, lulus tes terarah; `dashboard/CLAUDE.md` belum (pekerja lain); belum di-commit
Tanggal plan: 2026-12-28
Terakhir diperbarui: 2026-12-28

Catatan: semua fakta kode di bawah berasal dari rancangan arsitek (path relatif `dashboard/`), belum diperiksa ulang.
Tandai "dari rancangan arsitek, perlu dicek saat implementasi"; nomor baris bisa bergeser. Belum ada yang diuji.

## Tujuan
Live satu kamera di menu Kamera harus bisa dipakai walau live simpang aktif. Pantau otomatis membuat live simpang hampir
selalu hidup, sehingga live satu kamera sekarang praktis tidak pernah bisa dipakai. Plan terkait:
`plan/2026-12-28-rapikan-kamera-pola-simulasi.md` (menu Kamera dipangkas) dan `plan/2026-12-28-rekam-menumpang-live.md`
(pola serupa untuk rekam klip).

## Masalah (dari rancangan arsitek, perlu dicek saat implementasi)
- `server/deteksi/gerbang-live.ts:186-188` memanggil `pengelola.mulai`.
- `periksaAwal` di `server/deteksi/pengelola-bawaan.ts:165-171` melempar `SIMPANG_AKTIF` bila `liveSimpangAktif()`,
  untuk kamera apa pun.
- Kunci kamera bergrup (`kunci-kamera.ts:9-12,35-38`, `pengelola.ts:626,633`) menjadi lapis kedua: `SESI_SIBUK`.
- UI: `PanelLive.tsx:231-241` dan `format.ts:109`.
- Jalur bergabung sudah ada: WebSocket `/api/app/live/ws` pesan `mulai` dengan `simpangId` (`klien-live.ts:114-119`).
  `KoleksiLive.tonton` (`koleksi-live.ts:343-368`) hanya menambah penonton. Berhenti menonton = `lepasTile` →
  `pengelola.lepas`. Simpang hanya berhenti lewat `DELETE /live-simpang/:id` (`live-simpang.ts:132`).
- Mode MSE hanya satu koneksi ke sumber: ffmpeg B (deteksi) dan C (privasi) membaca stdin dari A
  (`aliran-mse.ts:1-12,561-565`). Sesi tambahan = +1 koneksi hulu.

## Keputusan hasil diskusi (pemilik, 28 Des 2026)
- A. Kamera yang bagian dari simpang live: halaman Kamera MENONTON sesi simpang (bergabung, tanpa sesi baru). Tombol
  menjadi "Berhenti menonton"; hanya melepas penonton, tidak menghentikan simpang.
- B. Kamera di luar simpang live: live satu kamera boleh berjalan bersamaan. Risiko koneksi, CPU, dan 403 sudah
  diketahui pemilik.
- B1 (ditolak): sesi penuh dengan detektor sendiri di luar kolam (`pengelola-bawaan.ts:269`). Tidak masuk anggaran FPS;
  di CPU bisa menjatuhkan simpang di bawah 3 FPS dan memicu henti simpang (`pantau-otomatis.ts:251-260`).
- B2 (dipilih): "video saja", tanpa detektor RGB. Butuh MSE; tanpa MSE (JPEG) ditolak `VIDEO_BUTUH_MSE`.
- Sumber `rekaman` tetap ditolak `SIMPANG_AKTIF`.
- Tanpa endpoint baru dan tanpa memperpanjang sewa.
- Simpang mati saat menonton: tampil Alert dan tombol "Lanjut live satu kamera"; tanpa fallback otomatis.

## Perubahan aturan yang perlu persetujuan
`dashboard/CLAUDE.md` memuat aturan CCTV bahwa live satu kamera tidak boleh berjalan bersama live simpang (kalimat
persisnya perlu dicari saat implementasi; baris belum diperiksa). Kalimat itu perlu diganti: live satu kamera BOLEH
berjalan bersama live simpang bila kameranya di luar simpang itu, dalam mode video saja (tanpa deteksi, tanpa menulis ke
disk, tanpa sambungan tambahan selain satu koneksi hulu); kamera yang bagian dari simpang live hanya boleh ditonton lewat
sesi simpang; sumber `rekaman` tetap ditolak. Komentar `server/deteksi/koleksi-live.ts:10-11` ikut diperbarui. Perubahan
menunggu persetujuan pemilik; jangan diubah sebelum perintah mulai.

## Pertanyaan terbuka
1. B memakai "video saja" (tanpa kotak dan hitungan)? Rekomendasi: ya.
2. KEPUTUSAN PEMILIK (29 Des 2026): "simpang tetap jalan". Sesi video-saja tidak menunda simpang (kunci ringan cocok
   dengan kunci bergrup pada kamera lain); kamera sama = sesi video-saja dicabut dan penontonnya dialihkan jadi
   penonton tile simpang; supervisor tidak menunggu sesi satu kamera. Dikerjakan di tahap 1 (lihat "Hasil").
   Teks di bawah adalah pertanyaan awal (riwayat). Rancangan arsitek: simpang yang akan menyala DITUNDA bila ada sesi satu kamera aktif (`koleksi-live.ts:583,647`).
   Ini bertentangan dengan tujuan "live simpang selalu hidup". Rekomendasi manajer (menunggu keputusan pemilik):
   - simpang boleh menyala saat ada sesi video-saja untuk kamera berbeda (kunci ringan cocok);
   - bila kamera sama, sesi satu kamera dialihkan otomatis menjadi penonton simpang;
   - supervisor tidak menunggu sesi satu kamera.
   Dampak bila rekomendasi dipakai: langkah 2 (sesi video-saja harus bisa dialihkan/dilepas oleh pengelola), langkah 3
   (aturan kunci ringan juga berlaku saat simpang mulai, bukan hanya saat sesi satu kamera mulai), langkah 4 (cek
   tunda simpang di `koleksi-live.ts:583,647` dan supervisor dihapus/dilonggarkan), langkah 5 (pengalihan otomatis
   butuh pesan `status` ke klien). Bila rekomendasi ditolak: simpang tetap ditunda dan tujuan plan hanya tercapai saat
   simpang sudah menyala lebih dulu.

## Langkah implementasi
Urutan berurutan (satu pekerja per tempat kerja): langkah 0, server (1-4), koleksi/gerbang (5), klien (6), dokumen (7).

0. Kontrak `server/deteksi/kontrak-live.ts:190`: pesan `status` + `tanpaDeteksi?: boolean` dan
   `simpang?: { id, nama }` (tanpa URL).
1. `aliran-mse.ts`: opsi `tanpaFrame` (tidak menjalankan proses deteksi, `:562`), diteruskan lewat `pengelola.ts:210-215`
   dan `pengelola-bawaan.ts:234-264`.
2. `pengelola.ts`: `periksaAwal` (`:200`) boleh mengembalikan `{ tanpaDeteksi?: true }`; wajib MSE (`:624`); `jalankan`
   (`:1132-1224`) melewati detektor, latar, mesin, dan `prosesFrame`; sesi `berjalan` saat init video diterima
   (`kirimVideo`, `:1627`); `pesanStatus` (`:1030`) memuat `tanpaDeteksi`; FPS 0; `ambilKunci(..., ringan=true)`.
3. `kunci-kamera.ts`: `Pegangan.ringan`; parameter ke-4; peminta ringan cocok bila `lain.grup !== null` dan
   `lain.kameraId !== kameraId`.
4. `pengelola-bawaan.ts:165` (`periksaAwal`): kamera di simpang live → `SIMPANG_AKTIF`; sumber rekaman →
   `SIMPANG_AKTIF`; env mati → `SIMPANG_AKTIF`; selain itu `{ tanpaDeteksi: true }`. `periksa` (`:173`) melewati cek
   model. Perbarui komentar `koleksi-live.ts:10-11`.
5. `koleksi-live.ts`: metode baca-saja baru `simpangDenganKamera(kameraId)`; `KlienTile.kirim` (`:154`) menyisipkan
   `simpang: { id, nama }` pada `status`. `gerbang-live.ts:186`: bila ada simpang untuk kamera itu, panggil `tonton`
   dengan `niat='tile'`; bila tidak, sesi satu kamera.
6. Klien: `klien-live.ts`, `pakai-live.ts`, `PanelLive.tsx`:
   - badge "Menonton live simpang <nama>"; tombol "Berhenti menonton" (`:167`);
   - bila `tanpaDeteksi`: Alert info "Video saja: deteksi dimatikan selagi simpang berjalan"; sembunyikan saklar kotak,
     `KanvasLive`, `KartuHitungan`, dan badge FPS;
   - JPEG tile: "Tampilan ringan";
   - simpang mati saat menonton: Alert + tombol "Lanjut live satu kamera";
   - `format.ts:109`: judul galat `VIDEO_BUTUH_MSE`.
7. Dokumen: `dashboard/CLAUDE.md` (aturan CCTV, setelah disetujui), `README.md`, `CHANGELOG.md`.

## File yang terdampak
- Diubah (path relatif `dashboard/`): `server/deteksi/{kontrak-live,aliran-mse,pengelola,pengelola-bawaan,kunci-kamera,
  koleksi-live,gerbang-live}.ts`, `klien-live.ts`, `pakai-live.ts`, `PanelLive.tsx`, `format.ts` (lokasi pasti dicek
  saat implementasi), `tests/deteksi/koleksi-live.test.ts`, `CLAUDE.md`, `README.md`, `CHANGELOG.md`.
- Baru: tes untuk kunci ringan, sesi tanpa deteksi, dan gerbang (nama berkas ditentukan saat implementasi).
- Perkiraan: ±2-2,5 hari, ±380 baris kode, ±290 baris tes.

## Cara verifikasi
- Tes sintetis (`bun test <berkas>`):
  - kunci ringan + bergrup beda kamera lolos; kamera sama ditolak;
  - `periksaAwal` (perbarui regresi `tests/deteksi/koleksi-live.test.ts:204-215`);
  - sesi `tanpaDeteksi` tidak memanggil `fabrikDetektor`;
  - gerbang: `mulai` tanpa `simpangId` untuk kamera simpang jadi tile, kamera lain sesi satu kamera;
  - `status.simpang` hanya lewat `KlienTile`;
  - `format.ts`.
- `bun run tsc --noEmit -p .` nol galat; `biome check` pada berkas yang diubah.
- Uji pemilik di mesin nyata (belum diuji):
  1. Simpang 4 kamera jalan, buka kamera di luar simpang; pantau CPU dan FPS minimum simpang 10 menit (privasi diuji
     terpisah).
  2. Pantau log 403 selama 10 menit.
  3. Tonton kamera simpang di mode MSE dan JPEG (penonton ke-4).
  4. Hentikan simpang saat menonton.
  5. Browser tanpa MSE.

## Risiko dan batasan
- 403 dari sumber: +1 koneksi hulu per sesi tambahan; belum diukur.
- CPU encode privasi bertambah; FPS simpang bisa turun; belum diukur.
- Tanpa keputusan pertanyaan terbuka 2, simpang tidak bisa menyala selama ada sesi satu kamera yang kameranya ada di
  simpang itu.
- Belum diverifikasi: jumlah probe ffmpeg awal; perilaku `statusDiam` saat simpang dihentikan.
- Semua fakta kode berasal dari rancangan arsitek dan perlu dicek saat implementasi.

## Rollback
- Set `DETEKSI_LIVE_SATU_BERSAMA=0` lalu restart server (perilaku lama), atau revert merge.

## Catatan mulai kerja
Plan ini hanya mencatat rancangan. Implementasi dimulai setelah pemilik memerintahkan; ikuti alur git di `CLAUDE.md`
(cabang `fitur/live-kamera-bersamaan` dari `main`, merge `--no-ff` oleh releaser atas perintah pemilik).

## Hasil (diisi setelah selesai)

### Tahap 2: klien (29 Des 2026) - selesai, belum di-commit
- `klien-live.ts`: status `tanpaDeteksi`, `simpang`, `simpangBerhenti`; opsi `tutupBilaSimpangBerhenti` (hanya hook
  halaman Kamera; tile Layar pantau tidak berubah): status `diam` bertanda simpang = sesi ditutup tanpa sambung ulang.
  `pakai-live.ts`: opsi itu menyala + reset tampilan. `video` baru sudah ditangani `onVideo` (pemutar dibangun ulang,
  tanpa aksi pengguna). `format.ts`: judul `VIDEO_BUTUH_MSE`, teks badge/alert. `PanelLive.tsx`: badge "Menonton live
  simpang <nama>", "Tampilan ringan" (JPEG tile), tombol "Berhenti menonton" (hanya `henti`), Alert video saja (saklar,
  kanvas, legenda, `KartuHitungan`, FPS disembunyikan), Alert "Live simpang berhenti" + "Lanjut live satu kamera".
- Tes: `tests/live-bersamaan-klien.test.ts` (klien dengan soket palsu + teks; PanelLive hanya tes sumber karena status
  hook tak bisa diset di render statis). Dokumen: `README.md`, `CHANGELOG.md`.
- Tidak diuji: tampilan di browser, MSE nyata, CCTV nyata. Penyimpangan: mode JPEG gagal-MSE (`kembaliKeJpeg`) pada
  sesi video-saja menghasilkan galat `VIDEO_BUTUH_MSE` dan `mseNonaktif` tetap sampai halaman dimuat ulang.

### Tahap 1: server (29 Des 2026) - selesai, belum di-commit
- Kunci: `kunci-kamera.ts` parameter `ringan`; `liveSatuBersamaAktif()` (env `DETEKSI_LIVE_SATU_BERSAMA`, `0` = lama).
  Ringan cocok dengan bergrup kamera lain (dua arah); kamera sama ditolak.
- Sesi video-saja: `pengelola.ts` (`Sesi.tanpaDeteksi`, `periksaAwal` boleh mengembalikan `{tanpaDeteksi:true}`, wajib
  mse `VIDEO_BUTUH_MSE`, tanpa detektor/latar/mesin/`prosesFrame`, berjalan saat init video, FPS 0, status memuat
  `tanpaDeteksi`); `aliran-mse.ts` opsi `tanpaFrame` (tanpa ffmpeg B); `pengelola-bawaan.ts` `periksaAwal`/`periksa`.
- Kontrak: status `tanpaDeteksi?`, `simpang?:{id,nama}` (hanya lewat `KlienTile`, `koleksi-live.ts`).
- Gerbang: `mulai` tanpa `simpangId` untuk kamera simpang live = tile (`simpangDenganKamera`, baca-saja); lain = sesi satu.
- Keputusan 2: `koleksi-live.ts` tidak menolak simpang karena sesi video-saja; kamera sama dicabut
  (`PengelolaLive.cabutPenonton`) lalu penonton dipasang sebagai tile; `KlienLive.saatDialihkan` memberi tahu
  `SambunganLive` agar `henti`/tutup melepasnya. Pengalihan = klien menerima `video` baru + status berisi `simpang`
  (tanpa tutup/mulai ulang dari klien). Klien tahap 2 harus menangani `video` baru dan `simpang` pada status.
- Tes: `tests/deteksi/satu-bersama.test.ts` (13 awal, kini 18). Tes lain terarah lulus; `tsc` nol galat; biome bersih.

### Perbaikan temuan review (29 Des 2026) - selesai, belum di-commit
- P2-1 `koleksi-live.ts`: `mulaiSerial` = pembungkus + `nyalakan`; gagal/batal sesudah `cabutPenonton` (termasuk
  `dibatalkan()` di luar `try`) mengirim galat `LIVE_DIALIHKAN_GAGAL` + `kirimDiam` ke penonton yang dicabut.
- P2-2: field `menyalakan` diisi sebelum `await` cabut/henti grup lama; `aktif` memakainya, sehingga sesi satu kamera
  penuh baru di jendela itu ditolak `SIMPANG_AKTIF` (kamera lain tetap video saja).
- P2-3: `latar.ts`/`latar-bawaan.ts` menolak sesi `tanpaDeteksi` dengan 409 `KAMERA_SIBUK`; teks Alert "Video saja:
  deteksi dimatikan". P2-4: judul/pesan `VIDEO_BUTUH_MSE` + tombol "Muat ulang halaman" di `PanelLive.tsx`.
- P3: getter `tanpaDeteksi` tidak bergantung `dihentikan`; `saatDialihkan` (`gerbang-live.ts`) melepas tile bila niat
  `henti`/`tutup`.
- Tes baru di `satu-bersama.test.ts`: gagal setelah cabut, pembatalan lewat `batasOperasiMs`, jendela menyalakan
  simpang (henti grup lama macet terkontrol), getter saat berhenti, henti/tutup di tengah pengalihan; `latar.test.ts`
  (409 video saja); `live-bersamaan-klien.test.ts` (7).
- Verifikasi: 18 berkas tes terarah lulus dua kali (satu-bersama 18, live-bersamaan-klien 7, latar 29, kunci-kamera 5,
  koleksi-live 24, pengelola 36, pengelola-mse 5, simpang-mse 18, nonton-bareng 10, tile-simpang 16, pantau-otomatis
  33, live-ws 14, live-mse 17, live-simpang-api 13, live-kartu 5, rekam-tap 17 + integrasi 3, app-routes 10); biome
  bersih pada 17 berkas diubah; `tsc --noEmit -p .` nol galat. Tidak diuji: browser, MSE/CCTV nyata, suite penuh.
- Penyimpangan: berkas di luar daftar milik diubah seperlunya: `koleksi-bawaan.ts` (dep `liveSatuAktif` + `pengelolaSatu`).
  `pantau-otomatis.ts`/`live-aktif.ts` TIDAK diubah (supervisor tidak merujuk sesi satu kamera; penundaan hanya di
  `koleksi-live.ts`). `periksaAwal` memakai `liveSimpangAktif().kameraIds` (bukan `simpangDenganKamera`) agar tanpa impor melingkar.
- Tidak diuji: CCTV nyata, ffmpeg nyata (`tanpaFrame` hanya lewat sumber palsu; jalur spawn tanpa proses B belum
  dijalankan), beban CPU, 403, `dashboard/CLAUDE.md` belum diubah (menunggu persetujuan).
