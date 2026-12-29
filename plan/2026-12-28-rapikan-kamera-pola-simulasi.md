# Rapikan menu Kamera dan Pola per jam

Status: dikerjakan (tahap 1 dan 2 selesai di kode 28 Des 2026, belum diuji visual)
Tanggal plan: 2026-12-28
Terakhir diperbarui: 2026-12-28

## Tujuan

Merapikan dua bagian UI dashboard hasil diskusi pemilik (28 Des 2026): menu Kamera dan kartu Pola per jam. Bagian
menu Simulasi dibatalkan atas keputusan pemilik. Ini perubahan UI di luar syarat MVP; kriteria MVP 1-4 tetap
prioritas. Semua path di bawah relatif terhadap `dashboard/`.

Urutan kerja: 1) menu Kamera, 2) Pola per jam.

## Dasar (hasil telaah kode, belum diuji di browser)

1. Menu Kamera: daftar di `app/routes/app/home.tsx`, halaman satu kamera `app/routes/app/kamera.tsx` (lencana status,
   "Periksa ulang", "Atur penanda" untuk super-admin, `PanelLive`, `GrafikSampel`, PanelSnapshot, PanelAcuan,
   PanelLatar; accordion "Pengaturan kamera" di `app/components/cctv/KameraCctvUi.tsx:208-222`).
   - Capture bertabrakan dengan live: snapshot hanya satu per waktu (409 `KAMERA_SIBUK`,
     `server/cctv/snapshot.ts:257-262`); gambar latar ditolak bila live simpang aktif, live di kamera lain, atau kunci
     kamera dipegang (`server/cctv/latar.ts:683-711`). Alasan: satu mesin CPU hanya mampu satu sumber kamera tiap saat.
   - Padanan di menu Latih: "Jadikan gambar acuan" ada di `GaleriFrame.tsx:209` (dari frame klip); rekam klip di
     `RekamKlip.tsx`. Snapshot langsung dan gambar latar antrean tidak punya padanan (fitur latar antrean dibekukan).
2. Pola per jam: kartu di `app/routes/app/pantau-simpang.tsx:589`, komponen `app/components/analisis/PolaSimpang.tsx`
   (`BatangJam`, `StripMacet`, `KomposisiJam`), data `GET /api/app/simpang/:id/pola` (`server/analisis/pola.ts`, tabel
   `sampel_menit`), rentang 7/14/30 hari, Gabungan atau per kaki.
   - Tiga grafik berbeda satuan: kend/jam (median antarhari, pita P25-P75), % hari macet per jam, % komposisi jenis.
   - Enam lencana/alert muncul sebelum grafik. Sumbu Y tanpa label angka (satuan hanya di popover, `BatangJam.tsx:95`).
   - Mode Gabungan menampilkan jam berdata sebagian dengan garis putus-putus; angkanya lebih rendah dari arus sebenarnya.
   - Komposisi butuh >= 200 kendaraan dan data per jenis baru ada sejak 15 Des, jadi sering kosong.
   - Ruang kosong: `maxHeight` 220 (`BatangJam.tsx:32`) dan 90 (`StripMacet.tsx:25`); `SimpleGrid` dua kolom
     (`PolaSimpang.tsx:205`) membuat kolom Jam macet jauh lebih pendek; Grid atas `align="stretch"`
     (`pantau-simpang.tsx:577`) membuat kartu Lampu mengikuti tinggi tile.
3. Menu Simulasi (`/app/simulasi`, `app/components/simulasi/HalamanSimulasi.tsx`): simulator SUMO, bukan bayangan
   Max Pressure di kartu Lampu. Tidak diubah (lihat keputusan).

## Keputusan pemilik (28 Des 2026, "setuju")

1. Menu Kamera dipangkas menjadi daftar kamera + status, ditambah "Periksa ulang" dan tautan "Atur penanda"
   (`/app/penanda/:id`). Snapshot, Gambar acuan, dan Gambar latar dihapus dari menu Kamera karena capture sudah ada di
   menu Latih dan tidak boleh memaksa live dimatikan. Yang dihapus hanya UI; endpoint dan server tidak dihapus,
   cukup ditandai belum dipakai UI. Perhatikan editor penanda yang memakai gambar acuan.
2. `PanelLive`: dipertahankan sebagai pratinjau kecil di halaman satu kamera.
3. `GrafikSampel`: dipindah ke halaman simpang; tempat paling cocok dicek dulu (lihat langkah).
4. Hilangnya Snapshot langsung diterima. Gantinya: rekam klip lalu pilih frame di menu Latih. Capture tidak boleh
   mensyaratkan live dimatikan.
5. Pola per jam:
   - satu grafik utama: batang kendaraan masuk per jam, sumbu Y berlabel angka dan satuan, warna batang menandai jam padat;
   - warna jam padat memakai ambang relatif: jam di atas 75% dari jam tersibuk;
   - satu kalimat ringkasan di atas grafik, mis. "Paling padat jam 07-08 dan 16-17, rata-rata N kend/jam";
   - enam lencana diganti satu ikon info;
   - komposisi jenis disembunyikan sampai datanya cukup (>= 200 kendaraan);
   - mode Gabungan hanya menampilkan jam yang datanya lengkap dari semua kaki;
   - tata letak tanpa kolom pendek di samping kolom panjang dan tanpa ruang kosong (hapus `maxHeight` kaku / sesuaikan `align`);
   - angka hitungan mesin tetap ditandai eksperimental.
6. Menu Simulasi: DIBIARKAN SEPERTI SEKARANG. Usulan menyembunyikannya dibatalkan atas keputusan pemilik.

Masih perlu dicek sebelum implementasi: isi `home.tsx`, `PanelAcuan`, `GrafikSampel`, apakah rekam klip juga ditolak
saat live aktif, pemakaian gambar acuan oleh editor penanda, tempat paling cocok untuk `GrafikSampel` di halaman
simpang, dan nama berkas tes pola.

## Langkah implementasi

Tahap 1 - Menu Kamera

1. Cek dulu (perlu dicek sebelum implementasi): isi `home.tsx`, `PanelAcuan`, `GrafikSampel`, dan apakah rekam klip
   juga ditolak saat live aktif (memengaruhi apakah menu Latih benar-benar pengganti yang bebas tabrakan).
2. Cek siapa lagi yang memakai gambar acuan (editor penanda `/app/penanda/:id`) agar tetap bisa dibuat/dipilih dari
   Latih (`GaleriFrame.tsx:209`).
3. Di `kamera.tsx`, hapus PanelSnapshot, PanelAcuan, PanelLatar; kecilkan `PanelLive` jadi pratinjau; keluarkan
   `GrafikSampel`. Rapikan accordion di `KameraCctvUi.tsx` bila terkait.
4. Cek tempat paling cocok untuk `GrafikSampel` di halaman simpang (mulai dari `pantau-simpang.tsx`), lalu
   pindahkan. Data sampel per kamera atau per simpang perlu dicek.
5. Tandai endpoint snapshot/acuan/latar (tanpa menghapus) sebagai belum dipakai UI.
6. Tes: perbarui tes yang menyebut panel yang dihapus; tambah tes rute/komponen bila ada pola tes yang sama.

Tahap 2 - Pola per jam

1. Di `PolaSimpang.tsx`: sisakan satu grafik utama (`BatangJam`) dengan label sumbu Y dan satuan; tambah kalimat
   ringkasan (dihitung dari data pola, fungsi murni agar bisa dites).
2. Ganti enam lencana dengan satu ikon info (isi lencana pindah ke popover).
3. `KomposisiJam`: render hanya bila data >= 200 kendaraan; `StripMacet` sesuai keputusan (sisakan/gabung/sembunyi;
   perlu dicek, ringkasan di atas hanya menyebut satu grafik utama).
4. Mode Gabungan: tampilkan hanya jam dengan data lengkap dari semua kaki (di `server/analisis/pola.ts` bila perlu
   penyaringan jam, atau di UI). Warna batang: jam di atas 75% dari jam tersibuk.
5. Layout: hapus `maxHeight` kaku (`BatangJam.tsx:32`, `StripMacet.tsx:25`), ubah `SimpleGrid` (`PolaSimpang.tsx:205`)
   dan `align` (`pantau-simpang.tsx:577`) supaya tidak ada kolom pendek/ruang kosong.
6. Pertahankan penanda eksperimental untuk angka hitungan mesin.

Tahap 3 - Menu Simulasi: batal atas keputusan pemilik (28 Des 2026). Tidak ada perubahan.

## File yang terdampak

- Tahap 1: `app/routes/app/kamera.tsx`, `app/routes/app/home.tsx` (bila perlu), `app/components/cctv/KameraCctvUi.tsx`,
  `PanelSnapshot`/`PanelAcuan`/`PanelLatar` (UI saja), `app/routes/app/pantau-simpang.tsx` (tempat baru `GrafikSampel`,
  bisa lain setelah dicek), tes terkait; `server/cctv/snapshot.ts`, `server/cctv/latar.ts` hanya diberi catatan.
- Tahap 2: `app/components/analisis/PolaSimpang.tsx`, `BatangJam.tsx`, `StripMacet.tsx`, `KomposisiJam`,
  `app/routes/app/pantau-simpang.tsx`, bila perlu `server/analisis/pola.ts`; tes baru untuk ringkasan.
- Tahap 3: tidak ada (batal).
- Catatan perubahan: `dashboard/CLAUDE.md` dan `CHANGELOG.md` bila perlu.

## Cara verifikasi

- Tes terarah (dari `dashboard/`): `bun test ./tests/app-routes.test.ts`, tes pola yang ada/baru (mis.
  `./tests/analisis/`; nama berkas perlu dicek), tes cctv yang menyentuh snapshot/latar bila diubah;
  `bun run tsc --noEmit -p .` dan `biome check` pada berkas yang diubah.
- Cek tampilan di browser oleh pemilik (tanpa gambar kamera): halaman Kamera tanpa panel yang dihapus dan dengan
  pratinjau kecil; Pola per jam di layar lebar dan ponsel, tanpa ruang kosong, dengan data penuh, data sebagian, dan
  data kosong; `GrafikSampel` di halaman simpang; menu Simulasi tetap seperti sekarang.
- Tidak perlu uji video (tidak ada perubahan deteksi di `asset/`).

## Risiko dan batasan

- Menghapus Snapshot langsung menghilangkan cara melihat kamera sesaat; penggantinya lebih lambat (belum diuji).
- Editor penanda bisa bergantung pada gambar acuan; belum dicek.
- Endpoint yang tidak dipakai UI tetap ada dan bisa membingungkan; ditandai, dihapus di plan lain bila disetujui.
- Warna batang memakai aturan baru (75% dari jam tersibuk); belum diuji pada data nyata.
- Mode Gabungan yang hanya menampilkan jam lengkap bisa membuat grafik berlubang bila satu kaki sering tanpa data.
- Fakta dasar berasal dari telaah, bukan dari run; baris kode bisa bergeser.
- Rekam klip di Latih ditolak (409 `KAMERA_SIBUK`) saat live jalan; rancangan perbaikan: `2026-12-28-rekam-menumpang-live.md` (status rencana).
- Live satu kamera di menu Kamera ditolak (`SIMPANG_AKTIF`) saat live simpang aktif; rancangan perbaikan: `2026-12-28-live-kamera-bersamaan-simpang.md` (status rencana).

## Hasil (diisi setelah selesai)

Tahap 1 (Menu Kamera): dikerjakan 28 Des 2026 di cabang `fitur/rapikan-kamera` (belum di-commit; belum diuji visual).
Tahap 2 (Pola per jam): dikerjakan 28 Des 2026 di cabang `fitur/rapikan-pola` (belum di-commit; belum diuji visual).
- `app/lib/simpang/pola.ts`: fungsi murni `analisisPola` (ambang `AMBANG_PADAT` 0,75 dari jam tersibuk di antara jam
  berdata lengkap; kalimat "Paling padat jam 07–08 dan 16–17, rata-rata N kend/jam."; alasan satu kalimat bila < 6 jam
  lengkap atau < 2 hari). Server `pola.ts` tidak diubah (penanda `penuh` sudah ada).
- `BatangJam.tsx`: grafik utama dengan sumbu Y berlabel + "kend/jam", batang oranye = padat, garis merah tipis di bawah
  tiap batang = frekuensi macet (StripMacet digabung, berkas `StripMacet.tsx` dihapus), jam sebagian kaki berpola garis
  (bukan batang), tanpa `maxHeight`. `KomposisiJam` hanya dirender bila total >= 200 kendaraan.
- `PolaSimpang.tsx`: enam lencana + Alert + Accordion catatan diganti satu ikon info (`InfoPola`, Popover: hitungan mesin,
  indeks macet eksperimental, zona waktu, catatan server); `SimpleGrid` dibuang (satu kolom). Data kurang: hanya satu
  kalimat, tanpa grafik. `pantau-simpang.tsx`: `align` Grid atas tidak berubah (lihat perbaikan di bawah).
- Tes: `tests/pola-komponen-ssr.test.ts` (ringkasan, ambang 75%, keadaan kosong, jam sebagian, komposisi),
  `tests/pantau-komponen-ssr.test.ts` disesuaikan.
- Perbaikan temuan reviewer (28 Des 2026, belum dilihat di browser):
  - Semua jam lengkap bernilai 0: `cukup:false`, "Belum ada kendaraan tercatat pada jam-jam ini.", tanpa grafik.
  - Arus merata (>= 20 jam padat atau semua jam lengkap padat): "Arus merata sepanjang hari (sekitar N kend/jam).",
    tanpa warna padat. Jendela padat lewat tengah malam digabung (mis. "23–02"). Zona waktu ikut di kalimat (WIB/WITA/WIT)
    dan di bawah grafik.
  - Gerbang komposisi = `komposisi.some(k => k.persen !== null)` (sama dengan server: persen hanya terisi bila jam
    itu >= 200 kendaraan); total tersebar tidak lagi memunculkan grafik penuh garis.
  - Ukuran: `BatangJam` `maxWidth` 760 (tinggi ±220) dengan dua viewBox (batang 20 / 13 unit pada <= 36em lewat
    `useMediaQuery`) agar teks sumbu terbaca di ponsel dan tidak membengkak di layar lebar; `KomposisiJam` `maxWidth` 520
    (±170). Konsekuensi: di layar sangat lebar grafik rata kiri dan sisi kanan kartu kosong; dipilih daripada teks
    raksasa. Sumbu Y memakai angka bulat (`batasSumbu`), tanpa label ganda.
  - Penanda "Hitungan mesin, belum dikoreksi" satu baris di bawah grafik; jam padat juga bertepi tebal (bukan hanya
    warna) dan legenda diperbarui.
  - `align` Grid atas `pantau-simpang.tsx` DIKEMBALIKAN ke `stretch`: dengan `flex-start` kartu Lampu (`h="100%"`)
    lebih pendek dari tile dan meninggalkan celah kosong di bawahnya di luar bingkai; dengan `stretch` bingkai kedua
    kartu sama tinggi. Belum bisa dipastikan apakah isi kartu Lampu penuh; perlu dicek pemilik di browser.

Tahap 1 - perubahan (path relatif `dashboard/`):
- `app/routes/app/kamera.tsx`: PengaturanKamera dan GrafikSampel dihapus; `PanelLive` dibungkus `Box maw={720}` sebagai
  pratinjau (pilihan paling sederhana; PanelLive sendiri tidak diubah). "Periksa ulang", "Atur penanda" dan lencana
  penanda tetap, hanya super-admin.
- `app/components/cctv/KameraCctvUi.tsx`: PanelSnapshot, PanelAcuan, PanelLatar, PengaturanKamera, PratinjauGambar
  dihapus (tak ada pemakai lain, dicek grep; tidak ada tes yang merujuknya). Tersisa LencanaStatus, infoWaktu,
  LencanaPenanda (dipakai kamera.tsx dan `KameraBerkelompok.tsx`). Event `acuan-diperbarui` dibuang (hanya dikirim
  PanelSnapshot); lencana dimuat saat halaman dibuka. Teks lencana: "Belum ada gambar acuan (buat di Latih)".
- `app/routes/app/home.tsx`: tidak berubah (tidak memuat panel yang dihapus).
- GrafikSampel pindah ke halaman simpang: komponen baru `app/components/simpang/RiwayatKamera.tsx`, dipasang di
  `pantau-simpang.tsx` tepat di bawah `PolaSimpang`. Alasan: GrafikSampel per kamera (bukan per simpang), padat (dua
  grafik + catatan), dan memakai polling; jadi Accordion tertutup (tanpa ruang kosong, tanpa kolom pendek), dengan
  pilihan kaki bila >1 kamera, grafik baru dimuat saat dibuka. Simpang tanpa kamera: teks kosong informatif;
  kamera tanpa data: "Belum ada data" bawaan GrafikSampel.
- `server/cctv/snapshot.ts`, `server/cctv/latar.ts`: hanya komentar "UI dipindah/dihapus, endpoint belum dipakai UI".
- `dashboard/CLAUDE.md` (daftar rute) dan `dashboard/CHANGELOG.md` diperbarui. Tes baru
  `tests/kamera-ui-pangkas.test.ts` (5 tes, pembacaan sumber; lulus bersama `app-routes` dan `cctv-ui-validasi-ulang`: 19 lulus; biome bersih; tsc nol galat).

Perbaikan temuan reviewer (28 Des 2026):
- P1: Alert "Gambar acuan belum ada" di editor penanda diekstrak ke `app/components/penanda/AlertAcuanKosong.tsx`;
  teks kini "Rekam klip di Latih, pilih satu frame, lalu Jadikan Gambar Acuan" dengan tautan ke `/app/latih`. Grep
  `app/` untuk snapshot/gambar acuan/gambar latar/halaman kamera: tak ada teks usang lain (sisanya komentar, log
  server, atau teks Latih/GrafikSampel yang benar).
- P2: `tests/kamera-ui-pangkas.test.ts` ditulis ulang: tes render (`renderToStaticMarkup`) untuk RiwayatKamera
  (tertutup tanpa "Angka tersimpan"; `kaki=[]` terbuka menampilkan keadaan kosong; prop `bukaAwal` hanya untuk tes) dan
  AlertAcuanKosong (tautan Latih, tanpa kata snapshot); tes sumber hanya untuk komponen yang dihapus.
- P3: `GrafikSampel` prop opsional `tanpaBingkai` (dipakai RiwayatKamera; pemakaian lain tak berubah), SVG
  `maxHeight: 220`; lencana penanda boleh membungkus teks (`whiteSpace: normal`).

Temuan pengecekan (server tidak diubah):
- (a) Gambar acuan: editor penanda tetap bisa dapat gambar acuan lewat Latih "Jadikan gambar acuan"
  (`app/components/latih/GaleriFrame.tsx:209`, konfirmasi menyebut editor penanda). Endpoint acuan tetap ada.
- (b) Rekam klip TIDAK memeriksa `adaLiveAktif`, tetapi `server/latih/rekam.ts:337-341` memakai `ambilKunci(kameraId,
  PEMILIK_REKAM)` -> 409 KAMERA_SIBUK bila ada pemegang kunci lain yang tak cocok (`server/deteksi/kunci-kamera.ts:
  44-47`, `cocok` baris 36-39): live simpang/pantau otomatis (kunci bergrup) menolak rekam kamera mana pun; live satu
  kamera lain menolak; live satu kamera yang SAMA lolos kunci. Juga ditolak bila snapshot aktif (`rekam.ts:331-335`)
  atau tugas Latih lain berjalan (`rekam.ts:319-324`). Jadi rekam masih mensyaratkan live simpang dimatikan (pantau
  otomatis aktif -> hampir selalu ditolak). Latar (`server/cctv/latar.ts:683-711`) dan snapshot
  (`snapshot.ts:257-262`) serupa.
- Usulan perubahan server terpisah: rekam klip menumpang sesi live yang sedang berjalan (ambil frame dari aliran
  yang sudah dibuka, seperti mode `menumpang-live` di `latar.ts`), tanpa membuka sambungan kedua dan tanpa mematikan
  live; perlu jalur ambil frame dari `pengelola`/`aliran-mse` untuk kamera kaki simpang. Belum dikerjakan.
