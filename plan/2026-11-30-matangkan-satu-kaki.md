# Matangkan satu kaki simpang (kamera Magelang)

Status: dikerjakan
Tanggal plan: 2026-11-30
Terakhir diperbarui: 2026-11-30 (keputusan A-E dicatat, Eksperimen 0 ditambahkan)

## Tujuan

Mematangkan SATU kaki simpang di kamera CCTV Magelang (yang sudah punya penanda + gambar latar) sampai semua fitur
dashboard (deteksi, hitung masuk/keluar, antrean masuk-keluar, kotak terkunci, warna status) bisa dipercaya, lalu
menurunkan hasilnya menjadi checklist "tambah kaki baru". Konteks riwayat: `plan/2026-11-25-dashboard-tahap-lanjut.md`
(Hasil: 8a, Hitungan sekali, Antrean masuk-keluar, Pembaruan 30 Nov).

Masalah yang ingin diselesaikan:

- (a) Kendaraan berdempetan, tertutup, atau kecil di kejauhan tidak terdeteksi (hanya ±1/3 dari jumlah sebenarnya).
- (b) Salah jenis kendaraan masih terjadi.

Pengguna ingin model dilatih dengan dataset yang lebih kaya, dari frame yang berbeda-beda.

## Keputusan hasil diskusi (pengguna, 30 Nov 2026)

- Fokus satu kaki di kamera Magelang sampai matang, baru kaki lain. Pembagian per-kaki vs umum (dasar checklist):
  - **Per kaki**: garis masuk antrean, garis berhenti, zona antrean, zona area lain, gambar latar, arah garis
    (titik sisi asal `dari`), kotak privasi, nilai ambang yang disetel pada kaki itu.
  - **Umum (satu untuk semua kaki)**: model deteksi dan resolusi masukannya, pelacak ByteTrack, dedup, logika antrean
    masuk-keluar, suara terbanyak untuk jenis, kotak terkunci (algoritma; ambangnya bisa disetel per kaki bila perlu).
- Pengguna sendiri yang merekam klip/frame CCTV Magelang. Langkahnya diberikan, pengguna yang menjalankan, menyimpan
  di LUAR `dashboard/storage`, dengan penyamaran wajah/plat bila perlu. Pengguna juga menghitung manual
  (`ground_truth.csv`) dan melabel.
- Fine-tune dilakukan di **Google Colab**. Risiko yang dicatat dan diputuskan pengguna: frame CCTV keluar dari komputer
  pengguna. Lisensi model turunan tetap AGPL-3.0. Dataset publik berlisensi CC BY 4.0 wajib dicantumkan atribusinya.
- Dataset:
  - **Data utama** = frame CCTV Magelang berlabel padat.
  - **Tambahan porsi kecil** untuk memperkaya pengenalan jenis: Indonesia Vehicle v1 (`datasets\indonesia-vehicle-v1`
    + `dashboard\dataset_baru`, pemindahannya masih terbelah), kandidat Roboflow `cctv/cctvv2`, HF Dhaka CCTV,
    UA-DETRAC (lisensi meragukan, belum boleh dipakai sebelum diperiksa).
  - Pemetaan kelas: Pickup = mobil (diputuskan, lihat keputusan A di bawah).
- Panduan pengguna dan notebook Colab dikerjakan worker lain di folder `latih/` (tidak disentuh plan ini; cukup
  dirujuk).
- Keputusan lanjutan (pengguna, 30 Nov 2026):
  - **A. Kelas**: sepeda, becak, bentor = kelas SENDIRI. Urutan id tetap: motor 0, mobil 1, bus 2, truk 3, sepeda 4,
    becak 5, bentor 6 (7 kelas). Pikap = mobil. Indonesia Vehicle v1 hanya punya 4 kelas pertama.
  - **B. Alat label**: CVAT lokal (frame tidak keluar dari komputer).
  - **C. Alat rekam/frame/dataset di UI dashboard**: disetujui; plan terpisah `plan/2026-11-30-alat-latih-ui.md`
    (dikerjakan worker lain; plan ini hanya merujuk).
  - **D. Garis hitungan manual** = garis penanda dashboard (garis masuk + garis berhenti). Arah garis berhenti Magelang
    dibetulkan dulu (editor dikerjakan worker lain).
  - **E. Pembagian 3 hari** (hari 1-2 latih; hari 3 test/val/hitungan manual) disetujui, tetapi dijalankan paralel
    sambil jalan. SEKARANG: **Eksperimen 0** = fine-tune hanya dengan dataset yang sudah ada (Indonesia Vehicle v1,
    4 kelas) untuk melihat seperti apa hasil deteksinya. Dataset ini foto dekat (±1,1 kotak/gambar, kotak median 57%
    luas gambar), jadi kemungkinan besar TIDAK memperbaiki kendaraan berdempetan/kecil di CCTV dan bisa memperburuknya.
    Gunanya: menguji alur end-to-end (Colab, ONNX, dashboard) dan melihat pengenalan jenis. Penilaian = dibandingkan
    dengan model bawaan pada `asset\clip_60s.mp4` dan live Magelang (bukti tidak langsung), bukan hanya mAP test
    dataset itu.
- Urutan kerja, dengan titik berhenti setelah tiap langkah:
  1. Uji resolusi masukan lebih besar (dikerjakan 30 Nov).
  2. Pengguna merekam klip + hitungan manual (`ground_truth.csv`).
  3. Perbaikan editor arah garis: peringatan arah terbalik, tombol "Balik arah", legenda arah. (belum)
  4. Setel ulang dedup/kotak terkunci terhadap hitungan manual.
  4b. **Eksperimen 0** (paralel, bisa kapan saja): `latih\siapkan_dataset.py --hanya-indonesia` membuat
      `latih\dataset_eks0` (+ zip), pengguna melatih di Colab (`colab_finetune.ipynb`, `PILIHAN_DATASET = "eks0"`),
      ONNX 4 kelas diuji di dashboard (butuh dukungan kelas non-COCO di dashboard, worker lain) lalu dibandingkan dengan
      model bawaan pada klip 60 detik dan live. Langkah demi langkah ada di `latih\PANDUAN.md` bagian atas. (belum
      dijalankan pengguna)
  5. Label (CVAT lokal, 7 kelas) + fine-tune di Colab dengan dataset gabungan.
  6. Checklist "tambah kaki baru".

## Langkah implementasi

1. Plan ini.
2. Uji resolusi masukan (langkah 1 urutan di atas):
   - Pastikan model/resolusi bisa dipilih lewat env. `DETEKSI_MODEL` sudah ada; ukuran masukan sebelumnya hanya
     `DETEKSI_MODEL_TINGGI` dan lebar dikunci 960. Tambah `DETEKSI_MODEL_LEBAR` dan baca `<tinggi>x<lebar>` dari nama
     berkas bila env ukuran tidak diisi. Bawaan tetap 448x960 (tidak ada perubahan perilaku).
   - Ekspor satu atau lebih model yang lebih besar dengan `tools/python/ekspor_onnx.py --kepala nms` (kepala sama
     dengan `yolo26s-448x960-nms.onnx`) ke `dashboard/storage/model/`.
   - Alat ukur `dashboard/tools/banding-resolusi.ts`: klip `asset/clip_60s.mp4` stride 3, per model: kotak per frame,
     di zona antrean, kotak kecil, per kelas, track unik, lintas masuk/keluar, ms/frame dan FPS di CPU.
   - Bila aman, satu sesi live pendek (maks 40 dtk) kamera Magelang, hanya angka.
3. Perbarui bagian Hasil, lalu berhenti.
4. (Langkah 2-6 urutan di atas dikerjakan bertahap setelah persetujuan pengguna.)

## File terdampak

- `dashboard/server/deteksi/pengelola-bawaan.ts`: ukuran masukan dari env/nama berkas (langkah 2 saja).
- `dashboard/.env.example`: dokumentasi env.
- `dashboard/tools/banding-resolusi.ts` (baru), `dashboard/tests/deteksi/` (tes ukuran dari nama berkas).
- `dashboard/storage/model/` (model baru, di-ignore git).
- Langkah berikutnya (belum): editor penanda (arah garis), `server/lalin/` (setel ulang).
- `latih/siapkan_dataset.py` (7 kelas, mode `--hanya-indonesia`), `latih/colab_finetune.ipynb`, `latih/PANDUAN.md`,
  `latih/tests/` (Eksperimen 0, 30 Nov 2026).

## Cara verifikasi

- Tes: `bun test --cwd "C:\Users\Muhamad Sayid\Documents\TraficLight\dashboard" tests`, tsc lokal
  (`bun run --cwd ... tsc --noEmit -p .`), lint (`bun run --cwd ... lint`).
- Uji klip: `bun run --cwd "...\dashboard" tools/banding-resolusi.ts` pada `asset/clip_60s.mp4`, stride 3, CPU.
  Bagian uji `videoCoba.mp4` (880,8-1258,2 dtk) tidak dipakai untuk menyetel.
- Uji live (opsional, maks 40 dtk): hanya angka; URL CCTV tidak boleh muncul di log/keluaran; tidak menyimpan
  video/frame; frame tidak dibuka di percakapan.
- Tanpa `ground_truth.csv`, semua angka deteksi = bukti TIDAK LANGSUNG, bukan akurasi.

## Risiko dan batasan

- Resolusi lebih besar menurunkan FPS di CPU; dashboard memerlukan FPS live minimal 3 (peringatan bila < 3).
- Dedup bisa menyembunyikan kendaraan nyata yang berimpit rapat; kotak terkunci juga.
- Lebih banyak kotak belum tentu lebih akurat (bisa kotak ganda atau salah jenis).
- Frame CCTV keluar dari komputer pengguna saat latih di Colab (keputusan pengguna). Model turunan tetap AGPL-3.0;
  dataset CC BY 4.0 wajib atribusi; lisensi UA-DETRAC meragukan.
- Tanpa hitungan manual tidak ada klaim akurasi.

## Pertanyaan untuk pengguna

1. ~~Pemetaan Pickup~~ dijawab: mobil (keputusan A).
2. Berapa jam/hari klip yang direkam untuk hitungan manual (disarankan beragam: siang padat, sepi, hujan/malam)?

## Hasil (diisi setelah selesai)

Langkah 2 (uji resolusi masukan) selesai 30 Nov 2026. Titik berhenti: menunggu pengguna.

**Perubahan kode**
- `DETEKSI_MODEL_LEBAR` ditambahkan. Ukuran masukan kini: env (bila valid) > nama berkas `-<tinggi>x<lebar>[-nms].onnx` >
  bawaan 448x960. Sebelumnya lebar dikunci 960. Bawaan tanpa env tidak berubah. Tes baru
  `tests/deteksi/ukuran-masukan.test.ts` (3 tes). Dokumentasi di `.env.example`.
- Model diekspor (`tools/python/ekspor_onnx.py --imgsz 576 640 --lebar 1280 --kepala nms`, kepala sama dengan 448):
  `yolo26s-576x1280-nms.onnx` (keluaran `[1,84,15120]`) dan `yolo26s-640x1280-nms.onnx` (`[1,84,16800]`) di
  `dashboard/storage/model/`. Ekspor ini menimpa `ekspor-nms.json`; entri 448x960 dan 576x960 dipulihkan dari berkas
  (sha256 cocok dengan README), `detik_ekspor` 576x960 tidak diketahui (null).
- Alat baru: `tools/banding-resolusi.ts` (klip), `tools/banding-resolusi-live.ts` (live). Hasil mentah:
  `storage/resolusi/banding.json`, `banding-live.json` (di-ignore git).

**Tabel klip** (`asset/clip_60s.mp4`, stride 3, 600 frame, CPU 8 thread, conf 0,1, dedup nyala; kamera klip 1280x574).
Kotak kecil = luas < 1145 px2 (persentil 25 kotak 448x960, ambang sama untuk semua).

| Masukan | Kotak/frame (mentah / dedup) | Di zona antrean | Kecil | Track unik | Masuk/keluar | ms/frame | FPS |
|---|---|---|---|---|---|---|---|
| 448x960 (bawaan) | 26,44 / 22,56 | 7,00 | 5,64 | 180 | 5 / 7 | 159 | 6,3 |
| 576x960 | 27,07 / 23,19 | 7,37 | 5,94 | 185 | 5 / 6 | 154 | 6,5 |
| 576x1280 (asli, tanpa pengecilan) | 26,08 / 22,33 | 6,46 | 6,46 | 178 | 3 / 6 | 219 | 4,6 |
| 640x1280 | 27,24 / 23,32 | 7,19 | 7,01 | 186 | 3 / 6 | 238 | 4,2 |

Per kelas per frame (dedup; mobil/motor/truk/bus): 448 = 5,57/11,21/5,45/0,34; 576x960 = 5,85/11,51/5,50/0,33;
576x1280 = 6,65/10,22/4,95/0,51; 640x1280 = 6,85/10,97/5,09/0,41. Kotak tanpa pasangan (IoU < 0,3) terhadap 448 per
frame: 576x960 0,77 (dan 0,12 kebalikannya); 576x1280 2,38 (2,63); 640x1280 2,95 (2,26). Artinya resolusi besar bukan
"448 + kotak tambahan": sebagian kotak berganti, mobil bertambah (+1,1 sampai +1,3) dan motor/truk berkurang atau tetap.

**Tabel live** (satu sesi 40 dtk kamera Magelang, 37 frame yang sama untuk semua model, hanya angka; sumber CCTV
640x360, penanda ada; pelacakan tidak dilaporkan karena frame jarang 1 fps). Kotak kecil = luas < 2258 px2.

| Masukan | Kotak/frame (mentah / dedup) | Di zona | Kecil | ms/frame | FPS |
|---|---|---|---|---|---|
| 448x960 | 3,32 / 3,00 | 2,16 | 0,73 | 145 | 6,9 |
| 576x960 | 3,08 / 2,86 | 2,11 | 0,62 | 184 | 5,4 |
| 576x1280 | 3,16 / 2,70 | 2,00 | 0,81 | 227 | 4,4 |
| 640x1280 | 3,38 / 2,92 | 2,14 | 0,86 | 256 | 3,9 |

**Pembacaan**
- Di klip, kotak total tidak naik berarti (+/- 3%); kotak kecil naik 13-24% pada masukan 1280 tetapi kotak di zona
  antrean justru turun (576x1280) atau sama (640x1280). Tidak ada bukti kendaraan berdempetan/jauh tertangkap lebih
  banyak; masuk turun 5 -> 3 (kemungkinan beda kotak/ID, tanpa hitungan manual tidak diketahui yang benar).
- Di live Magelang, sumber hanya 640x360: masukan 960/1280 hanya memperbesar gambar (interpolasi), tidak menambah
  informasi piksel; jumlah kotak tidak berbeda berarti. Adegan saat uji sepi (±3 kotak/frame), sehingga uji ini lemah
  untuk antrean padat.
- Catatan: 576x960 pada frame 1280x574 hanya menambah baris kosong (letterbox, skala sama 0,75 dengan 448x960): tidak
  ada gunanya. Masukan 576x1280 = ukuran asli klip. FPS di CPU turun 30-35% (576x1280) sampai 40% (640x1280) dari 448.
  Saat uji klip berjalan, `tsc` sempat dijalankan bersamaan, sehingga ms/frame 576x960 dan/atau 576x1280 bisa meleset
  beberapa persen.
- **Lebih banyak kotak belum tentu lebih akurat**: tanpa `ground_truth.csv` semua angka ini bukti TIDAK LANGSUNG.

**Rekomendasi untuk Magelang**: tetap 448x960 (bawaan). Resolusi lebih besar tidak menambah kendaraan yang terdeteksi
secara berarti pada sumber 640x360 dan memangkas FPS (640x1280 live 3,9 FPS, mendekati batas peringatan 3, belum
termasuk beban encoding/penonton). Kendala sebenarnya ada di model (kendaraan kecil/rapat tidak dikenali) dan resolusi
sumber, jadi jalur perbaikan = fine-tune (langkah 5), bukan resolusi. 576x1280 baru layak dicoba ulang untuk kamera
dengan sumber 1280 lebar dan CPU lebih kuat, setelah ada hitungan manual untuk menilainya.

**Verifikasi**: `bun test` penuh 982 lulus, 20 dilewati, 0 gagal (1002 tes, 122 berkas); tsc 0 galat; lint 0 galat,
54 peringatan lama (3 galat format di alat baru diperbaiki dengan `biome check --write`). Uji klip dan live di atas.
Tidak diuji: tampilan browser; model dengan sumber CCTV beresolusi lebih tinggi; adegan live padat. Frame tidak
disimpan dan tidak dibuka; alamat CCTV tidak dicetak.
