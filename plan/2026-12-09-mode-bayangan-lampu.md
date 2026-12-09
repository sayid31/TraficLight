# Mode bayangan lampu

Status: rencana (tahap lanjutan setelah `plan/2026-12-09-analisis-pola-lalin.md`)
Tanggal plan: 2026-12-09
Terakhir diperbarui: 2026-12-09

## Tujuan
Simulasi merah/hijau yang digerakkan oleh **kedatangan** kendaraan dari kamera live, ditampilkan di samping tampilan
live. Mode ini **tidak mengendalikan lampu nyata**.

## Keputusan hasil diskusi
- Keputusan pemilik 8-9 Des 2026: tidak menunggu E. Yang dipakai dari video live hanya arus kendaraan yang datang,
  untuk menjalankan simulasi dengan algoritma lampu.
- Koreksi atas rancangan awal arsitek: masukan algoritma adalah kedatangan (masuk per jenis menjadi PCU), **bukan**
  antrean yang terlihat di kamera. Antrean di video dipengaruhi lampu asli sehingga tidak konsisten dengan lampu
  buatan. Antrean dibentuk model simulasi sendiri.
  - Model antrean ringan: kedatangan menambah, hijau menguras dengan arus jenuh 1978 PCU/jam setelah waktu hilang
    awal. Tick bilangan bulat 1 Hz, bukan jam dinding.
  - Dengan begitu perbandingan algoritma adil pada arus nyata yang sama.
- Tetap berlabel dan tanpa klaim akurasi. Arus kamera adalah hitungan mesin (bisa lebih rendah dari kenyataan).
  Faktor koreksi dari E dipakai belakangan; bila dipakai, tampilkan "arus dikoreksi xN".
- SUMO sungguhan dari kamera live **tidak dipilih** (berat, bertabrakan dengan gerbang tugas berat). Tetap opsi masa
  depan.

## Revisi 9 Des (Simpang)
Rujukan: `plan/2026-12-09-simpang-layar-pantau.md`. Isi lama di bawah tidak dihapus. Yang berubah ditandai
"(direvisi)". Semua poin di bagian ini masih usulan, belum disepakati.
- Masukan (direvisi): kedatangan per kaki dari empat kamera satu simpang.
- Kaki sintetis (direvisi): hanya untuk kaki tanpa kamera, yaitu Utara Cacaban sampai kamera PTZ dipastikan
  (arah tetap atau kaki Utara; belum dicek). Kaki Utara tanpa kamera adalah hipotesis.
- Dengan empat kaki penuh, perluasan dua fase tidak diperlukan dan paritas Python berlaku utuh. Perluasan dua fase
  hanya relevan bila simpang punya kaki kurang dari empat.
- Satu instans bayangan per simpang, dijalankan di koordinator (bukan per sesi kamera).
- Pemetaan zona ke kaki pindah dari `storage/bayangan/<kameraId>.json` ke kolom `simpang_kaki.zona`.
- Keluaran (direvisi): pesan WebSocket bayangan diganti REST poll `/simpang/:id/pantau`. `PanelBayangan` menjadi
  bagian halaman Pantau.
- Kebijakan data hilang (usulan baru): satu kamera putus lebih dari 5 detik tidak membekukan seluruh bayangan.
  Dipakai laju kedatangan terakhir selama 60 detik dengan lencana "data lama", lalu beralih ke hipotesis.
- Bayangan tetap tidak mengambil gerbang tugas berat.

## Langkah implementasi
Rancangan arsitek (ringkas):

1. Algoritma di-port ke TypeScript di `dashboard/server/bayangan/` (pengendali, max-pressure, teraktuasi, waktu
   tetap/Webster, hibrida). Berjalan di proses server bersama sesi live (`server/deteksi/pengelola.ts` ±291 dan
   1016-1062), lewat kait aman galat seperti `dep.sampel?.catat`.
   - Sumber Python (bagian murni, tanpa SUMO): `sumo/pembungkus.py` `PengendaliLampu` (±82-176) dan `ParamLampu`
     (±49); `putuskan` di `sumo/algoritma/max_pressure.py` ±90; `teraktuasi.py` ±38; `waktu_tetap.py` ±137;
     `hibrida.py`.
   - Aturan: hijau min 10 dan maks 60, kuning 3, semua-merah 2, keputusan tiap 5 detik setelah hijau min, pindah
     paksa karena merah terlama 150 detik dengan pandangan ke depan d=1..3, fase i = kaki i (U, T, S, B).
   - Tes paritas: `sumo/ekspor_paritas.py` membangkitkan deret masukan sintetis berbenih 1 Hz 1800 detik. Keluaran per
     tick (fase, tahap, lama_tahap, lama_merah, keputusan terstruktur) disimpan di
     `dashboard/tests/fixtures/bayangan/*.json`. Tes pytest drift di `sumo/tests/` dan tes bun
     `tests/bayangan/paritas-*.test.ts`. Keputusan dibandingkan sebagai struktur; teks disusun di TS.
   - Jebakan: seri pada `max(key=(p[j],-j))`, eps 1e-9, dan `(g-hijau_min) % interval` pada float.
2. Masukan live. `kontrak-live.ts` `HitunganLive` (±83-102) berisi `kaki[]` (antreanKotakPersen, antreanIo{total,
   perKelas, masuk, keluar, awal, selisihBesar, masukMacet}), fps, latensiMs, keluarBaru.
   - Kedatangan = selisih `antreanIo.masuk` per jenis, dipetakan ke `BacaanKaki` (`sumo/tipe.py` ±18).
   - Kaki sintetis di `server/bayangan/sintetis.ts`: tiba Poisson berbenih dari skenario
     `storage/simulasi/skenario/<id>.json` (PCU placeholder), berlabel hipotesis.
   - Dua kaki berhadapan dengan dua fase bergiliran. Ini perluasan TS n kaki di luar Python (yang hanya 4 kaki) dan
     ditandai tidak punya padanan paritas.
   - Pemetaan zona ke kaki di `storage/bayangan/<kameraId>.json`.
3. Keluaran lewat WebSocket live yang ada: pesan `{t:'bayangan'}` 1 Hz, `{t:'bayangan-riwayat'}` 300 titik, dan klien
   `{t:'bayangan-atur'}`. Panel `app/components/live/PanelBayangan.tsx` dan `app/lib/live/bayangan.ts` di samping
   `PanelLive.tsx`:
   - Lampu per kaki dengan lencana data kamera/hipotesis, timer fase, grafik antrean simulasi 5 menit (SVG), satu
     baris alasan keputusan, pemilih algoritma (super-admin), FPS efektif, dan hitungan terdeteksi.
   - Teks wajib, tidak bisa ditutup: "Simulasi bayangan, tidak mengendalikan lampu sebenarnya. Lampu asli di video
     bisa berbeda. Kaki lain hipotesis. Arus kamera = hitungan mesin, bukan akurasi."
   - Tanpa metrik kinerja yang mengklaim kontrafaktual berlebihan.
4. Batasan operasi:
   - Satu kamera aktif. Bayangan menumpang sesi live dan tidak mengambil gerbang tugas berat.
   - Beku bila tidak ada frame lebih dari 5 detik (jam bayangan ikut beku, ditandai, tanpa mengarang). Reset setelah
     beku lebih dari 60 detik. `awal=null` berarti menyiapkan. FPS di bawah 3 hanya peringatan.
   - Melihat panel: peran yang boleh menonton live. Mengubah: super-admin dengan audit `bayangan.atur`.
   - Tidak ada keluaran ke perangkat dan tidak ada video.
5. Langkah kerja:
   - L0: baca `antrean-kotak.ts`, `ekspor_paritas.py`, dan tes drift (0,5 hari).
   - L1: port server dan tes paritas Max Pressure (2 hari).
   - L2: kait pengelola dan kontrak WebSocket (1 hari; tipe kontrak dulu agar klien bisa paralel).
   - L3: panel klien (2 hari). Titik berhenti: uji tampilan.
   - L4: port tiga algoritma lain (1,5 hari).
   - L5: integrasi, uji nyata port 3077 (sumber rekaman klip-uji, klien WebSocket berupa skrip yang hanya mencetak
     angka, tanpa membuka frame, termasuk uji putus stream), CHANGELOG.
   - Perkiraan ±8-9 hari kerja worker. Max Pressure bisa dipakai setelah L3 (±5 hari).

## File yang terdampak
- Baru: `dashboard/server/bayangan/` (pengendali, algoritma, `sintetis.ts`), `storage/bayangan/<kameraId>.json`.
- `dashboard/server/deteksi/pengelola.ts`: kait bayangan dan pesan WebSocket.
- `kontrak-live.ts`: tipe pesan baru.
- Baru: `app/components/live/PanelBayangan.tsx`, `app/lib/live/bayangan.ts`; `PanelLive.tsx` disesuaikan.
- `sumo/ekspor_paritas.py`, `sumo/tests/` (tes drift), `dashboard/tests/fixtures/bayangan/*.json`,
  `tests/bayangan/paritas-*.test.ts`.
- `CHANGELOG` dan audit `bayangan.atur`.

## Cara verifikasi
- Tes paritas: pytest drift di `sumo/tests/` dan tes bun `tests/bayangan/paritas-*.test.ts` terhadap fixture.
- Tes bun untuk model antrean, kedatangan per jenis, beku/reset, dan peta zona ke kaki (data sintetis).
- Uji nyata (L5): port 3077, sumber rekaman klip-uji, klien WebSocket skrip yang mencetak angka saja; termasuk uji
  putus stream. Frame tidak dibuka di percakapan.
- Tidak bisa diuji agent (belum diuji): tampilan browser/ponsel; kesesuaian dengan lampu asli; kualitas keputusan
  saat deteksi kurang.

## Risiko dan batasan
- Tampilan browser/ponsel dan kesesuaian dengan lampu asli tidak bisa diuji agent.
- Kualitas keputusan saat deteksi kurang (hanya ±1/3 kendaraan di antrean padat) belum diketahui.
- Ambang 10% disetel untuk sensor SUMO, bukan kotak YOLO.
- Drift Python-TS tanpa tes drift; karena itu tes drift wajib.
- Kaki sintetis dan perluasan dua fase adalah hipotesis, tanpa padanan paritas.
- Bobot PCU masih placeholder. Arus kamera = hitungan mesin.
- Aturan proyek: dashboard hanya mendeteksi/memutuskan lewat angka; frame CCTV tidak dilihat di percakapan; alamat
  CCTV tidak boleh sampai browser atau log.

## Pertanyaan terbuka
Diasumsikan mengikuti usulan, belum dikonfirmasi.

| No | Pertanyaan | Usulan (diasumsikan) | Jawaban |
|----|------------|----------------------|---------|
| 1 | Kamera, zona kaki kamera, dan arah kaki sintetis? | Kamera Magelang; pemilik yang tahu zona dan arah | |
| 2 | Jumlah fase? | Dua fase bergiliran | |
| 3 | Satuan kedatangan? | Kendaraan atau PCU per jenis (belum diputuskan) | |
| 4 | Sumber arus kaki sintetis? | Skenario simulasi yang sudah ada | |
| 5 | Akses? | Peran yang bisa menonton boleh melihat; super-admin mengubah | |
| 6 | Menyala otomatis atau manual? | Belum diputuskan | |
| 7 | Ambang beku dan reset? | Beku 5 detik, reset 60 detik | |
| 8 | Urutan algoritma? | Max Pressure dulu, tiga lain menyusul | |

## Hasil (diisi setelah selesai)
- Belum dikerjakan.
