# Mode bayangan lampu

Status: dikerjakan (Max Pressure + mode timer di Layar pantau simpang, 10 Des 2026; teraktuasi/hibrida, PCU, dan uji nyata belum)
Tanggal plan: 2026-12-09
Terakhir diperbarui: 2026-12-10 (direvisi 10 Des; Hasil implementasi 10 Des)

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
- (direvisi 10 Des: lihat keputusan 4) Kaki sintetis (direvisi): hanya untuk kaki tanpa kamera, yaitu Utara Cacaban sampai kamera PTZ dipastikan
  (arah tetap atau kaki Utara; belum dicek). Kaki Utara tanpa kamera adalah hipotesis.
- (direvisi 10 Des: perluasan dua fase tidak dipakai, lihat keputusan 2) Dengan empat kaki penuh, perluasan dua fase tidak diperlukan dan paritas Python berlaku utuh. Perluasan dua fase
  hanya relevan bila simpang punya kaki kurang dari empat.
- Satu instans bayangan per simpang, dijalankan di koordinator (bukan per sesi kamera).
- Pemetaan zona ke kaki pindah dari `storage/bayangan/<kameraId>.json` ke kolom `simpang_kaki.zona`.
- Keluaran (direvisi): pesan WebSocket bayangan diganti REST poll `/simpang/:id/pantau`. `PanelBayangan` menjadi
  bagian halaman Pantau.
- Kebijakan data hilang (usulan baru): satu kamera putus lebih dari 5 detik tidak membekukan seluruh bayangan.
  Dipakai laju kedatangan terakhir selama 60 detik dengan lencana "data lama", lalu beralih ke hipotesis. (direvisi 10 Des: beralih ke mode timer, lihat keputusan 7)
- Bayangan tetap tidak mengambil gerbang tugas berat.

## Keputusan 10 Des (jawaban pemilik)
Rujukan: kolom Jawaban di "Pertanyaan terbuka". Isi lama tidak dihapus; yang berubah ditandai "(direvisi 10 Des)".
1. Kamera (direvisi 10 Des): di Cacaban hanya kamera Timur yang bisa dipakai (sudah dicek pemilik). Bayangan memakai
   **simpang uji gabungan**: kaki-kaki diambil dari kamera simpang berbeda (mis. Cacaban Timur Magelang dan kamera
   Denpasar yang stabil, seperti Puputan dan Surabi), masing-masing ditetapkan sebagai Utara/Timur/Selatan/Barat.
   Daftar kamera final belum dipilih (menunggu pemilik).
   - Batasan: arus antarkaki tidak saling terkait (bukan simpang nyata); zona waktu WIB/WITA berbeda sehingga jam
     sibuk bergeser; kualitas kamera berbeda.
   - Tiap kamera perlu penanda (garis masuk/zona). Saat ini hanya Cacaban Timur yang punya.
   - Satu kamera hanya boleh di satu simpang. Kamera Cacaban Timur harus dilepas dari simpang Cacaban, atau simpang
     Cacaban dihapus.
   - Label UI: "Simpang uji gabungan, bukan simpang nyata".
2. Fase (direvisi 10 Des): 4 fase bergantian, tiap kaki hijau sendiri. Perluasan dua fase tidak dipakai.
3. Satuan: jumlah kendaraan dulu; PCU menyusul setelah perekaman masuk per jenis (A1 plan analisis). Status: usulan
   orkestrator, menunggu konfirmasi pemilik.
4. Kaki tanpa kamera (direvisi 10 Des): tidak ada; semua kaki dari kamera simpang lain (lihat 1). Kaki sintetis dari
   skenario hanya cadangan bila kamera kurang dari 4.
5. Akses: semua yang bisa membuka Layar pantau boleh melihat; hanya super-admin mengubah algoritma/pengaturan.
6. Menyala otomatis bersama live simpang, mati bersamanya.
7. Kamera putus (direvisi 10 Des): bila salah satu kamera putus lebih dari 5 detik (toleransi sambung ulang singkat),
   seluruh simpang beralih ke **mode timer** (waktu tetap) dengan spanduk "Mode timer: kamera <arah> putus". Kembali ke
   Max Pressure setelah semua kamera sehat terus-menerus 30 detik; pergantian hanya di batas fase. (direvisi 10 Des:
   timer dipakai pada titik keputusan berikutnya, hijau minimum tetap dihormati; kembali ke Max Pressure tetap hanya
   di batas fase.) Durasi timer dari
   rencana waktu tetap di `sumo/` (atau skenario simulasi). Menggantikan usulan lama "pakai laju terakhir 60 detik".
8. Algoritma (direvisi 10 Des): Max Pressure dulu; waktu tetap dipakai sebagai mode cadangan (poin 7); teraktuasi dan
   hibrida menyusul.
- Catatan untuk ditinjau: "Satu kamera aktif" (langkah 4) dan ambang beku 5 detik (frame) belum dicocokkan dengan
  poin 1 dan 7. Belum diputuskan pemilik.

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
   - (direvisi 10 Des: cadangan saja bila kamera kurang dari 4, lihat keputusan 4) Kaki sintetis di `server/bayangan/sintetis.ts`: tiba Poisson berbenih dari skenario
     `storage/simulasi/skenario/<id>.json` (PCU placeholder), berlabel hipotesis.
   - (direvisi 10 Des: empat fase bergantian, lihat keputusan 2) Dua kaki berhadapan dengan dua fase bergiliran. Ini perluasan TS n kaki di luar Python (yang hanya 4 kaki) dan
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
   - (direvisi 10 Des: perlu ditinjau, lihat catatan di Keputusan 10 Des) Satu kamera aktif. Bayangan menumpang sesi live dan tidak mengambil gerbang tugas berat.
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

### Langkah yang dikerjakan (10 Des 2026, menggantikan L1-L3 untuk mode simpang)
Rancangan di atas (WebSocket, panel di samping live satu kamera, kaki sintetis, dua fase) tidak dipakai untuk versi
ini. Yang dikerjakan mengikuti Keputusan 10 Des dan brief orkestrator 10 Des:
- B1 logika murni `dashboard/server/bayangan/mesin.ts`: pengendali tahap n kaki (port `PengendaliLampu`), Max
  Pressure (port `max_pressure.putuskan`, bawaan Python `pindah_bila_kosong=True`, `tahan_bila_mengalir=False`),
  waktu tetap (port `waktu_tetap.putuskan`), model antrean, histeresis timer <-> Max Pressure, perkiraan sisa waktu.
- B2 paritas: `dashboard/tests/fixtures/bayangan/buat_fixture.py` membangkitkan 4 fixture (MP benih 7 dan 11, MP
  merah terlama 60, waktu tetap; 1800 tick) dari kode Python asli; `tests/bayangan/paritas.test.ts` membandingkan per
  tick. `sumo/` tidak diubah (pengganti `sumo/ekspor_paritas.py` + tes drift pytest yang direncanakan).
- B3 koordinator `server/bayangan/koordinator.ts` + perakitan `server/bayangan/index.ts`: satu instans per simpang
  live, kait sampel `teeSampel` di `koleksi-bawaan.ts`, tick 1 Hz.
- B4 keluaran REST: bagian `bayangan` di `GET /api/app/simpang/:id/pantau` (`server/bayangan/kontrak.ts`).
- B5 klien: `app/components/simpang/PanelLampuBayangan.tsx`, `app/lib/simpang/bayangan.ts`; tile Layar pantau hanya
  kaki yang ada (`app/lib/simpang/layar.ts`).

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
Diasumsikan mengikuti usulan, belum dikonfirmasi. Kolom Jawaban diisi 10 Des (jawaban pemilik); kolom Usulan dibiarkan sebagai riwayat.

| No | Pertanyaan | Usulan (diasumsikan) | Jawaban |
|----|------------|----------------------|---------|
| 1 | Kamera, zona kaki kamera, dan arah kaki sintetis? | Kamera Magelang; pemilik yang tahu zona dan arah | Simpang uji gabungan (direvisi 10 Des): kaki dari kamera simpang berbeda, daftar kamera final menunggu pemilik. Lihat Keputusan 10 Des poin 1 |
| 2 | Jumlah fase? | Dua fase bergiliran | 4 fase bergantian, tiap kaki hijau sendiri; perluasan dua fase tidak dipakai (10 Des) |
| 3 | Satuan kedatangan? | Kendaraan atau PCU per jenis (belum diputuskan) | Jumlah kendaraan dulu; PCU menyusul setelah perekaman per jenis (10 Des). Usulan orkestrator, menunggu konfirmasi pemilik |
| 4 | Sumber arus kaki sintetis? | Skenario simulasi yang sudah ada | Tidak ada kaki tanpa kamera; skenario hanya cadangan bila kamera kurang dari 4 (10 Des) |
| 5 | Akses? | Peran yang bisa menonton boleh melihat; super-admin mengubah | Semua yang bisa membuka Layar pantau melihat; hanya super-admin mengubah algoritma/pengaturan (10 Des) |
| 6 | Menyala otomatis atau manual? | Belum diputuskan | Menyala otomatis bersama live simpang, mati bersamanya (10 Des) |
| 7 | Ambang beku dan reset? | Beku 5 detik, reset 60 detik | Belum dijawab eksplisit (10 Des). Kamera putus > 5 dtk mengikuti keputusan 7 (mode timer, direvisi 10 Des); ambang beku frame belum dicocokkan |
| 8 | Urutan algoritma? | Max Pressure dulu, tiga lain menyusul | Max Pressure dulu; waktu tetap sebagai mode cadangan; teraktuasi dan hibrida menyusul (10 Des) |

## Hasil (diisi setelah selesai)
### 10 Des 2026, cabang `fitur/lampu-bayangan` (belum di-commit)
Status: dikerjakan (kode + tes sintetis). Belum diuji: browser desktop/ponsel, CCTV nyata, server berjalan, perilaku
dengan deteksi kurang.

Keputusan dan asumsi (worker; nilai dan sumbernya):
- Kaki = kaki simpang berarah U/T/S/B (Kelola simpang), urut fase U -> T -> S -> B, fase = jumlah kaki (1-4).
  Simpang uji pemilik: Utara Gempol, Timur Cacaban Timur, Selatan Kenyeri, Barat Puputan.
- Parameter lampu (env `BAYANGAN_*`, `server/bayangan/konfig.ts`): hijau min 10, maks 60, kuning 3, semua merah 2,
  keputusan tiap 5 dtk, merah terlama 150 dtk (`sumo/pembungkus.py` `ParamLampu`, K9).
- Ambang Max Pressure 2 kendaraan (`max_pressure.AMBANG_AWAL["pcu"]`; Python utama memakai 10 % zona, di sini antrean
  model dalam kendaraan). Usulan, belum disetel.
- Mode timer: hijau 20 dtk per kaki (`waktu_tetap.param_awal()`: Webster X=0,75 simetris, 18,3 dtk dibulatkan ke 20).
- Model antrean: arus jenuh 5100 kend/jam per kaki (`buat_permintaan.ARUS_JENUH_KAKI`, = 1978 PCU/jam di plan pada
  komposisi utama SUMO); waktu hilang awal 3 dtk dan tetap melepas selama kuning (asumsi Python
  `WAKTU_HILANG_FASE = kuning + semua merah`, hijau efektif = lama hijau). Antrean model, bukan antrean kamera.
- Masukan: selisih `hitungan.masuk` kumulatif per frame (sesi baru = nilai baru), hanya kamera berpenanda. Satuan
  kendaraan; PCU menyusul (A1 plan analisis). Kaki tanpa penanda/sampel = "tanpa data" (kedatangan 0; Max Pressure
  memberinya hijau min saat kaki lain berisi, hijau tetap dijamin oleh merah terlama).
- Kamera: sehat bila frame terakhir <= 5 dtk; "belum" (belum pernah ada frame), "putus", dan "dilewati" (koleksi
  live tidak menjalankan kamera itu, mis. `BATAS_KAMERA`; dibaca dari status koleksi) sama-sama memicu mode timer.
  Instans mulai di mode timer dan baru ke Max Pressure setelah 30 dtk semua sehat.
- (direvisi 10 Des, review S7) Ke timer: waktu tetap LANGSUNG dipakai pada titik keputusan berikutnya (hijau berjalan
  berakhir di titik keputusan pertama >= max(hijau min, 20 dtk), atau titik berikutnya bila sudah lewat; hijau min,
  kuning, semua merah tidak pernah dipotong; jeda terukur di tes <= max(hijau min, 20) dtk). Mode resmi berganti di
  batas fase; `riwayat` mencatat algoritma yang benar-benar memutuskan tiap hijau. Ke Max Pressure: hanya di batas
  fase. Tampilan `mode` = mode efektif (timer begitu target timer).
- Kaki dilewati: alasan per kaki "Tidak dijalankan: batas kamera server N ..." dan spanduk "Mode timer: kamera <arah>
  tidak dijalankan: batas kamera server N; Max Pressure butuh semua kaki".
- Keadaan kamera dibuang saat instans dibuat/berakhir (live mulai lagi = "belum", bukan sisa "sehat"); cap mulai live
  ikut tanda instans; kamera di luar instans diabaikan. Simpang live tanpa kaki berarah diingat (tick tidak
  dijadwalkan ulang tiap frame); potret memeriksa ulang kaki.
- Paritas (cakupan jujur): hanya logika pengendali tahap + keputusan Max Pressure/waktu tetap, 4 kaki, dengan tekanan
  sintetis (% zona, ambang 10 seperti Python). TIDAK diparitaskan (tidak ada padanan Python): model antrean,
  pergantian mode timer <-> MP, simpang 1-3 kaki, dan satuan ambang (di sini 2 kendaraan antrean model, Python 10 %
  zona). Bagian itu hanya diuji dengan tes sintetis TS.
- Hitung mundur: timer pasti; Max Pressure: kaki hijau = waktu ke titik keputusan berikut (maks = hijau maks), kaki
  merah rentang [min, maks] (hijau berikut diperkirakan dengan mode target, dibatasi merah terlama). Waktu dasar
  dikunci ke potret (tanpa lompatan satu frame). Jam dari server (tick 1 Hz; tick terlewat saat loop sibuk tidak dikejar, kedatangan
  tetap terkumpul); klien hanya mengurangi detik lokal sejak respons.
- Satu instans di proses server, menyala saat simpang live (dari kait sampel atau poll pantau), mati saat live simpang
  berhenti (dicek tiap tick); kaki simpang diubah saat live = instans baru. Tanpa gerbang tugas berat, tanpa audit
  (tidak ada aksi pengguna), tanpa pengaturan di UI (env saja; bila nanti ada, khusus super-admin).
- Batasan dari koleksi live: dengan CPU `DETEKSI_KAMERA_MAKS` bawaan 1, kaki lain tidak bersesi sehingga simpang
  4 kaki selalu mode timer ("menunggu kamera ... tersambung"). Perlu DML atau batas kamera >= jumlah kaki.

Verifikasi: lihat "Hasil verifikasi" di bawah.

Hasil verifikasi (10 Des 2026):
- `bun run tsc --noEmit -p .` (dashboard): 0 galat. Biome 20 berkas yang disentuh: bersih.
- Tes baru: `tests/bayangan/paritas.test.ts` 5 lulus (4 fixture x 1800 tick, cocok per tick dengan Python),
  `mesin.test.ts` 18 lulus (17 tes, satu dibangkitkan untuk 3 dan 4 kaki), `koordinator.test.ts` 12 lulus, `tests/simpang-bayangan-klien.test.ts` 4 lulus,
  `tests/simpang-pantau-api.test.ts` +1 tes bayangan (6 lulus), `tests/simpang-layar.test.ts` diperbarui.
- `bun test tests` penuh sekali sendirian: 1806 lulus, 23 dilewati, 0 gagal (1829 tes, 182 berkas, 90 detik), EXIT 0.
- Fixture dibangkitkan dengan `python3` WSL (bukan `.venv` Windows; logika murni sama). `sumo/` tidak diubah, jadi
  pytest `sumo/tests` tidak dijalankan.
- Tidak ada server dijalankan, tidak ada CCTV dipakai, tidak ada tile/frame dilihat.
- Perbaikan review S7 (10 Des): lihat butir "(direvisi 10 Des, review S7)" dan sesudahnya di atas.
- Belum diuji: tampilan browser desktop/ponsel, live simpang nyata dengan 3-4 kamera, kamera putus sungguhan,
  beban tick 1 Hz di server.

Verifikasi setelah perbaikan review S7 (10 Des 2026): `bun run tsc --noEmit -p .` 0 galat; Biome berkas yang
disentuh bersih; `bun test tests` penuh sekali sendirian 1815 lulus, 23 dilewati, 0 gagal (1838 tes, 182 berkas, 94
detik), EXIT 0. Masih belum diuji: browser, CCTV nyata, server berjalan.
