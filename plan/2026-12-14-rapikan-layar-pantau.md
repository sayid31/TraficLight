# Rapikan Layar pantau

Status: dikerjakan (kode selesai dan lulus tes; uji visual di browser menunggu pemilik)
Tanggal plan: 2026-12-14
Terakhir diperbarui: 2026-12-14 (implementasi)

Berkas plan ini dibuat atas permintaan pemilik: "buat plan dulu, jangan langsung implementasi".

## Tujuan
Merapikan Layar pantau (`/app/pantau` dan `/app/pantau/:simpangId`) setelah keluhan pemilik pada 14 Des 2026:

1. Daftar `/app/pantau` hanya perlu menampilkan persimpangan, bukan per kamera.
2. Halaman `/app/pantau/:simpangId` memanjang ke bawah, berantakan, dan sulit dipahami. Tampilannya perlu grid yang rapi.

## Keluhan pemilik (anotasi tangkapan layar, 14 Des 2026)
1. Daftar `/app/pantau`: "pada layar pantau ini kan hanya dipakai untuk memantau di persimpangannya jadi cukup simpang itu saja, tidak perlu per kamera karena itu sudah ada di menu sidebar Kamera. Isinya hanya card persimpangan seperti 'Simpang sample' itu saja; untuk seterusnya jika diklik muncul seperti yang sudah berjalan."
2. Halaman `/app/pantau/:simpangId`: "perbaiki bagian tampilan ini supaya tidak memanjang ke bawah karena sangat berantakan dan susah dipahami; buat grid yang rapi dan mudah dipahami dan lebih rapi, tidak berantakan ke bawah. Jangan langsung implementasi, buat plan dulu."

## Keputusan hasil diskusi
Berikut rancangan arsitek. Lima keputusan terbuka di bagian akhir menunggu persetujuan pemilik.

### Keluhan 1: daftar hanya simpang
- Hapus tab "Per kamera". Tab itu memakai `usePantau`, `PantauPerKamera`, `IsiPantau`, `Angka`, dan `BadgeStatus` di `app/routes/app/pantau.tsx`. Semuanya hanya dipakai tab itu.
- Fungsi per kamera sudah ada di `/app` (home) dan `/app/kamera/:id`. Yang hilang hanya rotasi angka besar 15 dtk (mode TV). Kodenya dapat dipulihkan dari git.
- Tautan `/app/briefing` ke `/app/pantau`, tombol di `home.tsx`, dan `KameraBerkelompok.tsx` tetap.
- Daftar berisi grid card simpang saja. Tiap card memuat nama, daerah, lencana arah, "N kamera · M hidup", dan tombol Pantau. Seluruh kartu bisa diklik.
- Filter daerah disembunyikan bila daerah kurang dari 2.
- `pantau.tsx` menjadi judul dan `PilihSimpangPantau` tanpa Tabs.
- Rekomendasi: hapus UI dan klien. Endpoint server `GET /api/app/pantau` boleh ditinggal sementara sebagai kode mati dan dicatat.

### Keluhan 2: akar masalah
- `PanelRingkasan` menaruh `KartuKaki` dalam `SimpleGrid` 2 kolom di dalam kolom kanan span 5/12. Tiap kartu berisi 6 metrik dalam 3 kolom (sekitar 90 px), sehingga label KENDARAAN/JAM dan PCU/JAM bertumpuk.
- Catatan "Persen pita, bukan meter" memecah kolom.
- Komposisi berkalimat panjang, Alert catatan, dan `PanelLampuBayangan` (diagram, `BarisKaki`, 3 paragraf) membuat kolom kanan jauh lebih tinggi daripada kolom kiri (tile).

### Prinsip rancangan
- Kartu kaki menjadi satu `Table` padat, satu baris per kaki.
- Detail (PCU/jam, total jam ini dan cakupan menit, komposisi, celah rekaman) masuk `Popover` per baris (ikon i).
- Semua catatan dan ambang menjadi satu baris footer plus `Popover` "Ambang dan catatan".
- Keadaan kosong atau basi diringkas dalam satu baris. Sel kosong berisi "—" tanpa tooltip per metrik.

### Denah desktop (>= md, sekitar 1280 px, 4 kaki tanpa scroll berarti)
```
< Semua simpang   Simpang sample   [Live berjalan][Maks 2 FPS]   [Kotak deteksi] [Hentikan live]
(alert galat/FPS hanya bila ada; satu baris)
+-------------- kiri, span 8 ---------------+ +------- kanan, span 4 -------------+
| +-------Utara·ATCS-----+ +--Timur·...----+ | | KPI simpang: [Tingkat][Kend/jam]   |
| |[Lancar][2 FPS][Basi] | |               | | |              [Indeks][Lama macet]  |
| |      gambar 16:9     | |               | | |  0 dari 4 kaki berdata             |
| +----------------------+ +---------------+ | +------------------------------------+
| +-------Barat----------+ +--Selatan------+ | | Lampu bayangan [SIMULASI][Timer]   |
| |                      | |               | | |   diagram salib (maks 280 px)      |
| +----------------------+ +---------------+ | |   U Merah 12s  T Hijau 8-20s ...   |
+---------------------------------------------+ +------------------------------------+
Tabel kaki, lebar penuh (satu baris per kaki)
| Kaki (arah·kamera) | Tingkat | Kend/jam | Antrean | Indeks | Lama macet | Status | (i) |
Footer (satu baris, kecil): Simulasi, hitungan mesin. PCU placeholder. Antrean = persen pita, bukan meter. [Ambang]
Footer privasi: area privasi ditutup; jangan dibagikan.
```

### Tile kamera
- Overlay di dalam gambar: lencana tingkat di kiri atas, "Basi"/"Gambar tertahan" di kiri atas, FPS di kanan atas, dengan latar semi-transparan.
- Label arah satu baris tanpa wrap.
- Tile yang belum live berukuran kecil (`aspectRatio` 21/9) dengan teks satu baris "Live belum dimulai".
- Tabel lebar penuh memakai `Table.ScrollContainer` untuk layar sekitar 1024 px.

### Denah mobile (< sm)
Satu kolom, berurutan:
1. Tombol Mulai/Hentikan dan Kotak.
2. `SegmentedControl` U|T|S|B (sudah ada).
3. Tile terpilih (overlay).
4. KPI 2x2.
5. Kaki sebagai kartu mini (judul dan 3 angka Tingkat/Kend/Antrean). Tabel hanya tampil di >= sm, sesuai aturan CLAUDE.md untuk tabel dengan 4 kolom atau lebih.
6. Lampu bayangan: diagram dan baris kaki di `Accordion` "Detail lampu" yang tertutup.
7. Footer catatan satu baris plus Detail.

Mobile tetap hanya mengalirkan satu kamera (`idTileDialirkan`).

### Jumlah kaki dinamis
- 3 kaki: tile ketiga sendirian di baris 2, tanpa kotak kosong.
- Kaki tanpa arah tidak punya tile, tetapi masuk tabel dengan label "Tanpa arah".

### Keputusan terbuka (usulan arsitek, menunggu pemilik)
1. Hapus endpoint `GET /api/app/pantau` bersama UI? Usul: hapus UI dan klien sekarang, endpoint ditinggal.
2. Layar < 1280 px: usul >= lg grid 8/4, md satu kolom penuh.
3. Detail per kaki: Popover atau baris dibuka? Usul: Popover.
4. Filter daerah disembunyikan bila hanya 1 daerah? Usul: ya.
5. Footer satu baris plus Popover? Usul: ya.

## Langkah implementasi
Urutan kerja:
1. Fungsi murni di `app/lib/simpang/layar.ts` plus tes: `barisKaki(kaki[])` (urut U/T/S/B, kaki tanpa arah di akhir, status tunggal basi/celah/gagal/ok) dan `ringkasKosong(data)`.
2. `PanelRingkasan.tsx` baru: `KpiSimpang` 2x2, `TabelKaki` (desktop `Table`, mobile kartu mini), `FooterCatatan`. `KartuKaki` dan blok komposisi per kartu dihapus. `CATATAN_PCU` tetap diekspor.
3. `TileKamera.tsx` (lencana ke overlay, `LencanaTingkat` per tile, placeholder pendek) dan `PanelLampuBayangan.tsx` (diagram `maxWidth` 280, `BarisKaki` ke `Accordion` "Detail per kaki" tertutup, tiga paragraf catatan ke `Popover`; lencana SIMULASI tetap tampil).
4. `pantau-simpang.tsx`: Grid 7/5 menjadi tile plus panel kanan, tabel kaki, dan footer. Header disatukan. Logika poll, live, dan modal tidak berubah.
5. Pangkas `pantau.tsx` (judul plus `PilihSimpangPantau` tanpa Tabs), kecilkan `PilihSimpangPantau.tsx`, hapus `app/lib/pantau.ts` dan tesnya. Sebelum menghapus endpoint (bila diputuskan), cek apakah `server/sampel/ringkasan.ts` dipakai oleh `/simpang/:id/pantau`.
6. Perbarui dokumen (`dashboard/CLAUDE.md`, `CHANGELOG.md`) dan uji browser.

## File yang terdampak
- `app/routes/app/pantau-simpang.tsx`: Grid 7/5 menjadi tile dan panel kanan, tabel kaki, footer. Header disatukan. Logika poll/live/modal tetap.
- `app/routes/app/pantau.tsx`: dipangkas menjadi judul dan `PilihSimpangPantau` tanpa Tabs. `usePantau`, `PantauPerKamera`, `IsiPantau`, `Angka`, dan `BadgeStatus` dihapus.
- `PilihSimpangPantau.tsx`: card simpang saja, filter daerah disembunyikan bila daerah < 2.
- `TileKamera.tsx`: lencana ke overlay, `LencanaTingkat` per tile, placeholder pendek.
- `PanelRingkasan.tsx`: ubah besar (`KpiSimpang` 2x2, `TabelKaki`, `FooterCatatan`). `KartuKaki` dan komposisi per kartu dihapus. `CATATAN_PCU` tetap diekspor.
- `PanelLampuBayangan.tsx`: diagram `maxWidth` 280, `BarisKaki` ke Accordion, tiga paragraf catatan ke Popover. Lencana SIMULASI tetap.
- `app/lib/simpang/layar.ts`: fungsi murni baru `barisKaki` dan `ringkasKosong`.
- `app/lib/pantau.ts` dan `tests/pantau.test.ts`: dihapus.
- `tests/pantau-simpang-ssr.test.ts`: diubah. Baris 66-78 sekarang mengharapkan teks "Per kamera" dan wajib diubah.
- `server/api/pantau.ts` (didaftarkan di `server/api/app.ts`): ditinggal sementara sebagai kode mati (keputusan terbuka 1). Bila dihapus, `tests/pantau.test.ts` dan `client-server-imports.test.ts` perlu disisir.
- `dashboard/CLAUDE.md` dan `CHANGELOG.md`: dicatat.
- Tidak berubah: `server/*` (kontrak `RingkasanPantau` dan bayangan), `usePakaiSimpang`, `susunTileDesktop`, `idTileDialirkan`, `DiagramSimpang`, aturan live.

## Cara verifikasi
- Tes: `bun test`.
  - `simpang-layar`: tes `barisKaki` dan `ringkasKosong` untuk 3 kaki, 4 kaki, tanpa arah, dan kosong/basi.
  - `pantau-simpang-ssr`: diubah. Tes SSR baru memastikan tabel punya `overflowX` dan teks "Per kamera" tidak ada.
- `bun run tsc --noEmit -p .`, lint, dan build harus bersih.
- Uji browser (tanpa uji video, karena hanya tampilan). Jalankan di port selain 3005 (mis. 3077) dengan DB sementara. Ukuran 1366x768, 1920x1080, dan 375x667, pada tiga keadaan: belum live, live 4 kaki, live 3 kaki. Periksa bahwa tidak ada teks bertumpuk dan tidak ada overflow horizontal. Periksa hanya angka dan status; jangan melihat isi frame CCTV.

## Risiko dan batasan
- Tabel padat di sekitar 1024 px butuh `Table.ScrollContainer`.
- `useMediaQuery` sebelum hidrasi menyebabkan kedipan di ponsel. Dikurangi dengan `getInitialValueInEffect`.
- Overlay di atas gambar terang perlu latar semi-transparan.
- Menghapus endpoint menyisir `tests/pantau.test.ts` dan `client-server-imports.test.ts`.
- Rotasi angka besar 15 dtk (mode TV) hilang. Dapat dipulihkan dari git.
- Tidak ada perubahan perilaku deteksi, penghitungan, atau lampu. Tidak ada uji video.

## Hasil (14 Des 2026)
Keputusan terbuka memakai usulan arsitek: (1) endpoint `GET /api/app/pantau` ditinggal (kode mati, `tests/pantau.test.ts` bagian server dipertahankan); (2) grid 8/4 mulai >= lg (1200 px), di bawahnya satu kolom; (3) detail kaki via Popover; (4) filter daerah disembunyikan bila daerah < 2; (5) footer satu baris plus Popover.

Yang diubah (semua di `dashboard/`):
- `app/lib/simpang/layar.ts`: `barisKaki`, `ringkasKosong`, `tampilkanFilterDaerah`, `teksAmbang` (fungsi murni).
- `app/components/simpang/PanelRingkasan.tsx`: `KpiSimpang` 2x2, `TabelKaki` (Table.ScrollContainer di >= sm, kartu mini < sm), `FooterCatatan`; `KartuKaki` dan blok komposisi dihapus; `CATATAN_PCU` tetap diekspor.
- `TileKamera.tsx` (overlay tingkat/basi/gagal/FPS, label satu baris, placeholder 21/9 "Live belum dimulai"), `PanelLampuBayangan.tsx` (diagram maks 280 px, BarisKaki di Accordion tertutup, catatan di Popover, lencana SIMULASI tetap), `PilihSimpangPantau.tsx` (seluruh kartu klik, filter daerah bersyarat).
- `app/routes/app/pantau-simpang.tsx` (tata letak tile + panel kanan, tabel lebar penuh, footer; urutan ponsel: tile, KPI, kaki, lampu; logika poll/sewa/modal/idTileDialirkan tidak berubah), `pantau.tsx` (judul + daftar simpang).
- Dihapus: `app/lib/pantau.ts`, bagian klien `tests/pantau.test.ts`. Diubah: `tests/pantau-simpang-ssr.test.ts`. Baru: `tests/pantau-tabel-kaki-ssr.test.ts`; tes baru di `tests/simpang-layar.test.ts`.
- `dashboard/CLAUDE.md`, `dashboard/CHANGELOG.md` diperbarui.

Verifikasi: `bun run tsc --noEmit -p .` 0 galat; biome bersih untuk berkas yang diubah (4 galat lint lama di berkas lain, tidak disentuh); `bun test tests` penuh sekali: 1825 lulus, 23 dilewati, 0 gagal; `bun run build` berhasil lalu `build/` dihapus.
Belum diuji: tampilan visual di browser (1366x768, 1920x1080, 375x667), keadaan live 3/4 kaki, kedipan `useMediaQuery` di ponsel, uji dengan CCTV nyata. Tidak ada tangkapan layar yang diambil.
