# Diagram ringkas untuk halaman Simulasi

Status: dikerjakan (S1-S4 selesai; menunggu uji tampilan browser/ponsel oleh pengguna; 2 tes kontrak mobile gagal, lihat Hasil)
Tanggal plan: 2026-12-07
Terakhir diperbarui: 2026-12-07 (S4)

## Tujuan
Halaman Simulasi (bagian G di `plan/2026-12-01-frame-ui-hitung-manual-simulasi.md`) kini hanya menampilkan tabel
hasil. Bagi orang awam tabel kurang menarik. Tujuannya menambah diagram ringkas tanpa kendaraan bergerak: kartu
banding algoritma, diagram simpang dengan lampu per fase yang bisa diputar, dan grafik antrean per kaki.

## Keputusan hasil diskusi
- Pengguna (7 Des 2026) memilih pilihan 2, yaitu diagram ringkas tanpa kendaraan bergerak.
- Pilihan 1 (replay animasi kendaraan) menyusul kemudian bila diminta pengguna. Tidak dikerjakan di plan ini.
- Pertanyaan terbuka berikut diasumsikan mengikuti usulan arsitek dan **belum dikonfirmasi** pengguna:
  - Data deret waktu diambil tiap 5 detik, hanya untuk seed pertama.
  - Kartu banding memakai metrik gabungan 4 kaki, ditambah baris khusus kaki kamera.
  - Pemutar berupa slider, dengan tombol putar/jeda x10.
  - Hasil lama (tanpa deret) tampil tanpa diagram, dengan teks "jalankan ulang".

## Rancangan (arsitek)
### Data
- Saat ini hanya agregat per run yang tersedia: `sumo/simulasi_ui.py` (`ringkas_run` ~220-241, `rangkum_algoritma`
  ~251-265) dan `server/simulasi/simpan.ts` (`petakanHasilPython` ~212-245, membuang `per_seed`). Fase lampu hanya
  tercatat sebagai log awal kuning di `sumo/pembungkus.py` (~94, 127). Antrean per detik dihitung di loop `jalankan`
  (~544-547) tetapi tidak disimpan.
- Tambah parameter aditif `catat_deret=False` di `pembungkus.jalankan` yang mengisi `h["deret"]`:
  - `fase`: daftar `[t, fase, tahap]`, hanya saat berubah, termasuk entri awal pada t = pemanasan. Titik catat
    saat `pengendali.langkah` bernilai True (~524).
  - `antrean_m`: `{kaki: [...]}` tiap 5 detik selama masa ukur, dibulatkan 0,1.
  - `langkah_s` = 5 dan `t0` = pemanasan. Waktu relatif terhadap awal masa ukur.
  - Ukuran perkiraan 6-12 KB per run.
- `simulasi_ui.jalankan_semua` (~359) memanggil dengan `catat_deret=(s == m.seed[0])`. `rangkum_algoritma`
  meneruskan `deret` seed pertama ke tingkat algoritma dan membuangnya dari `per_seed`.
- Server: `deret?` di `HasilAlgoritma`, divalidasi (maks 2000 titik per kaki, non-finite jadi null, fase 0-3, tahap
  dari himpunan yang dikenal). Bentuk camelCase: `deret: {langkahS, t0, fase: [{t, fase, tahap}],
  antreanM: {U, T, S, B}}`. Tanpa endpoint baru karena `GET /hasil/:hid` sudah mengirim semua. Hasil lama tanpa
  `deret` tetap jalan (kartu memakai agregat).

### Klien
SVG sendiri, tanpa dependensi baru, di `app/components/simulasi/`:
- `DiagramSimpang.tsx`: viewBox 360x360, lampu hijau/kuning/merah dengan teks. Kaki hipotesis berupa garis putus
  dengan lencana "hipotesis". Kaki kamera berlencana "data kamera".
- `PemutarFase.tsx`: Slider, putar/jeda x10, tombol fase berikut/sebelum.
- `GrafikAntrean.tsx`: polyline per kaki, garis vertikal mengikuti slider, SegmentedControl algoritma, ringkasan
  teks, atribut aria.
- `KartuBanding.tsx`: kartu per algoritma berisi tundaan rata-rata (utama), antrean terpanjang, lolos/jam, dan mutu.
  Metrik gabungan 4 kaki, ditambah baris kaki kamera.
- `DiagramHasil.tsx`: perangkai komponen di atas.
- Logika murni `app/lib/simulasi/diagram.ts`: `tahapPada`, `warnaLampu`, `titikPolyline`, `ringkasKartu`,
  `kakiBerlabel`.
- Perluas `DetailHasil` di `app/lib/simulasi/api.ts`.
- Integrasi di `HalamanSimulasi.tsx` bagian "3. Hasil": kartu, lalu diagram+pemutar (kiri) dan grafik (kanan), lalu
  `TabelHasil`.
- Ubah teks `PERINGATAN_HASIL` di `format.ts`: ini ilustrasi, bukan bukti; hanya kaki kamera yang berdasar data
  nyata; grafik hanya satu seed.

## Langkah implementasi
1. S1 (coder Python): `sumo/pembungkus.py`, `sumo/simulasi_ui.py`, tes di `sumo/tests` dengan pengendali sintetis.
   Keluaran saat `catat_deret` mati harus identik dengan sebelumnya.
2. S2 (coder server): `server/simulasi/simpan.ts`, tes, dengan Python palsu.
3. S3 (coder klien): komponen dan `diagram.ts` (setelah tipe dari S2 tersedia).
4. S4 (integrasi): uji nyata 4 algoritma x 1 seed x ukur 600 lewat API (`SIMULASI_NYATA=1`), lalu `CHANGELOG`.
5. Titik berhenti: uji tampilan di browser dan ponsel oleh pengguna.

## File yang terdampak
- `sumo/pembungkus.py`: parameter `catat_deret`, pengisian `h["deret"]`.
- `sumo/simulasi_ui.py`: `jalankan_semua`, `rangkum_algoritma`.
- `sumo/tests/`: tes baru dengan pengendali sintetis.
- `dashboard/server/simulasi/simpan.ts` dan tesnya: tipe `deret`, validasi, pemetaan camelCase.
- `dashboard/app/lib/simulasi/api.ts`, `diagram.ts` (baru), `format.ts`.
- `dashboard/app/components/simulasi/`: `DiagramSimpang`, `PemutarFase`, `GrafikAntrean`, `KartuBanding`,
  `DiagramHasil` (semua baru), `HalamanSimulasi.tsx`.
- `CHANGELOG`.

## Cara verifikasi
- Tes: `.\.venv\Scripts\python.exe -m pytest sumo\tests -q` (tes `catat_deret` aktif dan keluaran bawaan-mati
  identik), tes server, dan tes logika murni `diagram.ts`.
- Uji SUMO singkat: 2 algoritma, ukur 600, dengan `--izinkan-uji`.
- Uji nyata lewat API: 4 algoritma x 1 seed x ukur 600 (`SIMULASI_NYATA=1`). Tidak boleh ada `sumo.exe` tersisa
  sesudahnya.
- Uji video tidak berlaku (tidak ada perubahan deteksi di `asset/`).
- Uji browser/ponsel oleh pengguna (agent tidak bisa menguji tampilan).

## Risiko dan batasan
- Tampilan browser/ponsel tidak bisa diuji agent.
- `pembungkus.py` dipakai riset. Karena itu parameter bawaan mati dan ada tes keluaran identik.
- Grafik satu seed berbeda sedikit dari tabel rata-rata antarseed. Dicatat di UI.
- Kaki hipotesis bisa tampak seperti data nyata. Dibedakan dengan lencana dan garis putus.
- Hasil lama tidak punya diagram, hanya teks "jalankan ulang".
- Bobot PCU masih placeholder.

## Hasil (diisi setelah selesai)
S1 sampai S3 (7 Des 2026): selesai oleh coder masing-masing (Python `catat_deret`/`PerekamDeret`; server `deret` di `simpan.ts`;
klien `DiagramHasil` dkk. dan `diagram.ts`). Tes unit masing-masing lulus.

S4 (7 Des 2026), uji nyata lewat API (in-process seperti `tests/simulasi/nyata.test.ts`, bukan lewat port; dir sementara,
`SIMULASI_NYATA=1`, tes probe sementara sudah dihapus): `POST /jalankan` 4 algoritma (waktu_tetap, teraktuasi, max_pressure,
hibrida) x 1 seed, pemanasan 600 (baku), ukur 1800. Selesai dalam ±36 dtk.
- `GET /hasil/:hid` memuat `deret` untuk keempat algoritma: `langkahS` 5, `t0` 600, antrean 360 titik per kaki (U/T/S/B),
  fase 298-361 entri; tahap yang muncul: hijau, kuning, semua_merah (semua tahap ada di tiap algoritma). `deret` ±15,6-17,9 KB
  per algoritma; JSON seluruh hasil ±77 KB.
- Hasil lama (salinan `h667643d6eab4`, tanpa `deret`) tetap terbuka (200, `deret` tidak ada).
- 0 `sumo.exe` tersisa; dir sementara dibersihkan.
- Penyimpangan dari brief: pemanasan 300 dan ukur 600 tidak bisa lewat API karena server memaksa pemanasan 600 dan ukur
  1800/3600 (`validasi.ts`); dipakai nilai baku (ukur 1800). Uji pemanasan/ukur pendek hanya lewat `--izinkan-uji` di Python.

Verifikasi akhir (7 Des 2026): `pytest sumo\tests -q` 255 lulus; `bunx tsc --noEmit` 0 galat; `bun test tests` penuh
1443 lulus, 23 dilewati, **2 gagal**: `mobile blockers > every table has a horizontal scroll wrapper` dan `tables with
>=4 columns have a mobile card view` (`tests/app-contracts.test.ts`), karena `components/simulasi/GrafikAntrean.tsx`
terdeteksi memuat tabel tanpa pembungkus scroll/kartu ponsel (kemungkinan tabel teks alternatif grafik). Belum diperbaiki
(di luar wewenang S4); perlu perbaikan di S3. Pada run penuh pertama, 2 tes lain di `tests/simulasi/simulasi.test.ts` (deret
dipotong; deret rusak) sempat gagal, tetapi lulus saat file dijalankan sendiri dan pada run penuh berikutnya (dugaan: berkas
masih diedit saat itu).

Belum diuji: tampilan browser dan ponsel (diagram, pemutar, grafik, kartu); uji ukur 600 / pemanasan 300 lewat API;
beberapa seed (grafik hanya seed pertama). Asumsi pertanyaan terbuka (5 dtk, seed pertama, kartu gabungan 4 kaki, slider
x10, hasil lama tanpa diagram) belum dikonfirmasi pengguna.
