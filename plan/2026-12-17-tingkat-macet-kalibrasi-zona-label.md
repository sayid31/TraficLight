# Tingkat kemacetan 4 level, kalibrasi dengan penilaian manusia, marker zona dan label jenis, kerangka fine-tune Denpasar

Status: rencana (menunggu persetujuan pemilik sebelum T2)
Tanggal plan: 2026-12-17
Terakhir diperbarui: 2026-12-17

Berkas dibaca saja, belum ada yang ditulis. Penanda `[BELUM DIVERIFIKASI]` berarti saya tidak membuka kodenya atau tidak bisa memastikan. Rujukan berkas:baris dihitung 17 Des 2026 dan bisa bergeser.

## Tujuan

Permintaan pemilik 17 Des 2026 ada empat:

1. Tombol di Layar pantau untuk menampilkan marker zona dan garis di atas video.
2. Label jenis (motor, mobil, bus, truk) pada kotak deteksi. Bawaan mati, ada tombol.
3. Empat tingkat kemacetan per kaki: "lancar sekali", "normal", "sedang", "macet banget". Panjang antrean harus jelas dalam meter, supaya hasil deteksi dipakai untuk menentukan lampu (Max Pressure bayangan).
4. Mutu deteksi: label frame Denpasar dan fine-tune. Pekerjaan besar, di sini hanya kerangkanya.

Alasan: indeks macet yang ada berupa persen pita antrean, tidak punya satuan meter, dan tidak dikalibrasi terhadap penilaian manusia (`server/simpang/ringkasan.ts:5-13`). Hasil deteksi hanya sekitar 1/3 kendaraan (`CLAUDE.md` root, "Temuan penting").

## Batas fakta yang harus dibaca dulu

1. **"Pasti menentukan lampu" tidak bisa dijanjikan dari deteksi saja.** Selama recall deteksi sekitar 1/3 dan skala meter belum dikalibrasi, tingkat macet hanya bisa tampil sebagai "eksperimental, belum dikalibrasi". Keputusan lampu bayangan tidak boleh berubah sampai tiga syarat terpenuhi (bagian E).
2. **Bayangan sengaja tidak memakai antrean yang terlihat di kamera.** Keputusan pemilik 8-9 Des (`plan/2026-12-09-mode-bayangan-lampu.md:14-19`): antrean di video dipengaruhi lampu asli, jadi tidak konsisten dengan lampu simulasi. Yang dipakai adalah kedatangan (`masuk`), dan antreannya dibentuk model (`server/bayangan/mesin.ts:227-259`). Permintaan nomor 3 bertabrakan dengan keputusan itu kalau dibaca "ganti masukan MP dengan antrean meter". Bagian E menawarkan jalan tengah yang tidak membuang keputusan itu.
3. **Frame diam tidak bisa menunjukkan diam atau bergerak**, atau apakah antrean habis dalam satu siklus lampu. Penilaian per frame hanya menilai keadaan sesaat: panjang antrean terlihat dan kepadatan. Logika waktu (lantai antrean, histeresis) harus dievaluasi terpisah, idealnya dengan klip pendek (bagian C).
4. **Lencana tingkat di tile sengaja dihapus** pada 14-15 Des (`dashboard/CLAUDE.md`, "Aturan tampilan Layar pantau"). Tingkat baru tampil di Drawer dan kartu Lampu, bukan di tile, kecuali pemilik membatalkan aturan itu.

## Keadaan kode sekarang (sudah diverifikasi dari berkas)

- **Antrean dari kotak.** `PengukurAntreanKotak` membagi zona jadi 20 pita sama tebal tegak lurus garis berhenti. Keluarannya persen pita, "BUKAN meter, dan perspektif membuat pita jauh mewakili jalan lebih panjang" (`server/lalin/antrean-kotak.ts:8-10`, `:21-25`). `HasilAntreanKotak.pita` sudah tersedia (`:30`) tetapi tidak diteruskan ke kontrak live. `KakiLive` hanya membawa `antreanKotakPersen` (`server/deteksi/kontrak-live.ts:99-108`).
- **Kendaraan diam sudah ada.** `menunggu` = kotak di zona yang diam (jendela `stillSec` 1,5 dtk, `stillFrac` 0,004; `server/lalin/mesin.ts:12-13`, `:118`). `sampel_detik` menyimpan `menunggu` dan `total_di_zona` (`server/db/schema.app.ts:130-134`). Rasio diam bisa dihitung dari data tersimpan tanpa kolom baru. Kualitasnya pada deteksi sekitar 4 Hz `[BELUM DIVERIFIKASI]`.
- **Skala meter belum ada di mana pun.** Skema `KonfigKamera` hanya punya `ukuranAcuan`, kaki (zona antrean, garis berhenti, garis masuk, zona keluar), `garisLain`, `zonaLain`, `privasi`, `parameter` (`server/lalin/konfig.ts:46-91`). Tidak ada kolom jarak atau meter. Hasil pencarian "meter/skala/kalibrasi/homograf" di folder `server/lalin`, `server/penanda`, `app/lib/penanda` tidak menemukan fitur kalibrasi (hanya kata "skala" yang berarti skala gambar) `[pemeriksaan kasar]`.
- **Penanda versi.** Tabel `penanda_versi` bersifat tambah-saja, versi aktif adalah nomor terbesar (`server/db/schema.app.ts:92-112`). Alat editor: `Alat = 'pilih' | JenisGambar` (`app/lib/penanda/kanvas.ts:401`).
- **Geometri penanda sudah dikirim ke semua penonton** lewat pesan WebSocket `penanda` (`PenandaLive`, `kontrak-live.ts:56-70`). Klien punya callback `onPenanda` (`app/lib/live/klien-live.ts:63`, `:232`) dan fungsi gambar `gambarPenanda` (`app/lib/live/penanda-live.ts:89`). `KanvasLive` sudah memakainya (`app/components/live/KanvasLive.tsx:6`, `:41`). Tile simpang belum:
  - `TileVideoMse.tsx:97-122` tidak memasang `onPenanda`.
  - Kanvas MSE hanya menggambar kotak dengan `skalaContain` dan `kotakKeLayar` (`TileVideoMse.tsx:144-159`).
  - `KanvasTile` di `TileKamera.tsx:25-64` hanya menggambar kotak.
  - `KeadaanTile` tidak membawa penanda (`app/lib/live/pakai-simpang.ts:9-16`).
- **Switch "Kotak deteksi"** ada di `app/routes/app/pantau-simpang.tsx:414` (state `kotak`, `:146`). `TileKamera` menerima `kotak: boolean` (`:89`).
- **`KotakLive.kelas` sudah berupa nama jenis** (`labelKotak` memakai `${k.kelas} #${k.id}`, `app/lib/live/format.ts:240`). Pemetaan kelas model ke jenis ada di `server/deteksi/kelas-model.ts:1-10` (COCO dan model fine-tune 4 atau 7 kelas).
- **Tab Label frame.** Frame di `latih/frame/<klip>_fNNNNNN.jpg`, label YOLO di `latih/berlabel/magelang/{images,labels}` (`server/latih/galeri.ts:3`, `:56-61`). Jalurnya **terkode keras "magelang"** (`server/latih/jalur.ts:28`). Komponen: `app/components/label/EditorLabel.tsx`, `KanvasLabel.tsx`, `useSimpanLabel.tsx`. Frame punya meta kamera (`latih/frame/.meta`, `jalur.ts:27`; kamera diambil dari meta klip, `plan/2026-12-01-frame-ui-hitung-manual-simulasi.md:183`).
- **Penulis label YOLO adalah `latih/alat_ui.py`** (keputusan debat: jangan menulis ulang format YOLO di TS, plan frame-ui poin 8, baris 597). Label tingkat berformat JSON, jadi aman ditulis dari TS.
- **`.gitignore` mengabaikan `latih/frame/` dan `latih/berlabel/*/images/`**, tetapi `latih/berlabel/*/labels` tidak diabaikan (`.gitignore:35-38`). Folder baru untuk label tingkat perlu keputusan ignore.
- **Alat pembanding dengan hitungan manual** sudah ada (tab "Hitung manual", `dashboard/tools/ukur-masuk-sisi.ts`; `plan/2026-12-09-analisis-pola-lalin.md:91`). Satuannya masuk per menit per jenis, bukan antrean.
- **Pelabelan awal otomatis (`server/latih/pralabel.ts`)** ada `[BELUM DIVERIFIKASI isinya]`. Kemungkinan bisa dipakai untuk mempercepat label kotak.
- **Beban deteksi terukur** (16 Des, 4 kamera Denpasar, DML): `deteksi/s` sekitar 4,3-4,5 per kamera (`plan/2026-12-15-video-mse-dan-ringkasan-pola.md:238`). Ini batas resolusi waktu untuk kecepatan dari lacak: kecepatan piksel per detik akan berisik, jadi pakai median jendela 5 dtk atau lebih.

## Keputusan rancangan (rekomendasi, belum disepakati pemilik)

### A. Definisi empat tingkat

**Pendekatan yang direkomendasikan:** satu skor utama, **panjang antrean dalam meter**, dengan dua penjaga (rasio diam dan lantai antrean). Alasannya: ukuran luas antrean (ujung terjauh yang terisi berturut-turut dari garis berhenti) lebih tahan terhadap undercount 1/3 daripada hitungan kendaraan. Beberapa kendaraan terdeteksi di ujung antrean sudah cukup menentukan ujungnya, sedangkan jumlah kendaraan kehilangan 2/3 isinya. Kelemahannya: ujung antrean ada di kejauhan, tempat deteksi paling buruk, jadi tetap cenderung meremehkan. Itulah yang dikalibrasi (bagian B dan C).

Tiga ukuran per kaki per detik:

1. `antreanMeter` L = meter dari `pita` (dari `pitaAntrean`) lewat skala kaki (bagian skala di bawah).
2. `rasioDiam` r = `menunggu` / `totalDiZona`, dirata-rata jendela 10 dtk. Hanya bermakna bila `totalDiZona` ≥ 3 (kalau kurang, null).
3. Dari L dalam jendela W (usul 120 dtk, kira-kira satu siklus): `puncak` = persentil 90 L, `lantai` = minimum L. Lantai membedakan antrean siklik normal (turun ke nol saat hijau) dari macet (tidak pernah habis). Lampu asli tidak diketahui, jadi lantai adalah pengganti yang jujur.

Aturan tingkat (angka awal adalah **hipotesis tanpa data**, ditala di bagian C):


| Tingkat       | Kode            | Syarat awal (hipotesis)                       |
| ------------- | --------------- | --------------------------------------------- |
| Lancar sekali | `lancar-sekali` | puncak < 10 m dan r < 0,2                     |
| Normal        | `normal`        | puncak < 30 m dan lantai < 5 m                |
| Sedang        | `sedang`        | puncak 30-60 m atau lantai 5-20 m             |
| Macet banget  | `macet-banget`  | lantai ≥ 20 m dan r ≥ 0,6, atau puncak ≥ 60 m |


Bukan tingkat, tetapi status terpisah `tidak-dinilai`, dengan alasan: kamera basi atau putus, skala meter belum diisi, tidak ada penanda, atau data kurang dari W. Jangan memaksa "lancar sekali" dari nol deteksi. Nol deteksi bisa berarti sepi, tetapi juga deteksi mati atau FPS jatuh. Syarat tambahan "lancar sekali": kamera sehat (frame terbaru, memakai `statusKamera` dari `server/bayangan/mesin.ts:278`) dan ada kendaraan lewat dalam 5 menit terakhir, atau diberi label "sepi" bila tidak ada.

Tingkat dipisah dari tipe lama. Tipe `Tingkat = 'lancar'|'padat'|'macet'|'macet-parah'` (`ringkasan.ts:17`) dan `indeksMenit` (`ringkasan.ts:139`) dipakai oleh Layar pantau dan `server/analisis/pola.ts:292`. Jangan ditimpa. Tambah tipe baru `TingkatMacet` dan bagian baru `tingkatMacet` di `RingkasanKaki`. Pola per jam tetap memakai indeks lama sampai kalibrasi lulus.

**Meter dari kamera tanpa kalibrasi tahan lama.** Tiga pilihan:

- (a) Satu jarak acuan: dua titik dengan jarak meter, skala seragam. Mudah, tetapi salah di perspektif (pita jauh mewakili jalan lebih panjang).
- (b) **Tangga jarak (rekomendasi):** pada kaki, `skalaMeter = [{ pita: 0, meter: 0 }, ..., { pita: 1, meter: panjangZona }]`. Minimal dua entri: nilai wajib "panjang zona antrean (m)" dan satu titik tengah opsional. Titik tengah diklik pada sumbu garis berhenti sampai tepi jauh zona, lalu diisi meternya. Interpolasi linear per segmen. Memperbaiki perspektif satu dimensi dengan dua angka, tanpa homografi.
- (c) Homografi empat titik pada bidang jalan: paling benar, tetapi butuh empat titik dan dua ukuran meter. Ditunda sampai (b) terbukti kurang.

Sumber meter oleh pemilik: marka jalan putus-putus, zebra cross, atau ukuran dari peta satelit `[BELUM DIVERIFIKASI, pemilik yang mengukur]`.

Perubahan skema: tambah `skalaMeter` **opsional** pada `KakiSkema` (`konfig.ts:46`). Kompatibel mundur (konfigurasi lama tetap sah), disimpan dalam `penanda_versi`, tidak diekspor ke format Python (sama dengan `garisMasuk`, `konfig.ts:52`). `versi` skema bisa tetap 1 karena opsional `[BELUM DIVERIFIKASI: cek validasi/tumpang-tindih]`.

**Kamera PTZ atau bergeser.** Skala terikat ke versi penanda dan gambar acuan. Kamera yang bergerak membuat meter salah tanpa pemberitahuan. Mitigasi: catat versi penanda dan cap waktu skala di kontrak, beri peringatan bila gambar acuan diganti setelah skala diisi. Deteksi pergeseran otomatis (bandingkan frame dengan latar) tidak di lingkup ini. Plan 9 Des menyebut kamera PTZ yang belum dipastikan (`plan/2026-12-09-mode-bayangan-lampu.md:29`). Ini risiko nyata untuk Denpasar `[BELUM DIVERIFIKASI jenis kamera]`.

**Histeresis dan penghalusan.** Masukan ke aturan: L dirata-rata EMA konstanta 5 dtk. Tingkat naik bila syarat terpenuhi terus-menerus ≥ 10 dtk. Tingkat turun bila syarat tingkat bawah terpenuhi ≥ 30 dtk dengan ambang turun 80% dari ambang naik (pita ganda). Perubahan maksimal satu tingkat per langkah. Kecuali: naik langsung ke "macet banget" boleh bila lantai memenuhi syarat. Urutan tetap tingkat sebagai `URUT_TINGKAT` baru, mengikuti pola `ringkasan.ts:499`.

**Kamera putus.** Beku di tingkat terakhir paling lama 10 dtk, lalu `tidak-dinilai` dengan alasan "Data basi". Gunakan `AMBANG_BASI_MS` yang ada (`ringkasan.ts:65`). Jangan turun otomatis ke "lancar sekali" saat data hilang.

### B. Bias deteksi sekitar 1/3

Rekomendasi: **kalibrasi ujung-ke-ujung pada tingkat**, bukan koreksi hitungan. Ambang tingkat ditala langsung terhadap penilaian pemilik (bagian C). Bias deteksi per kamera otomatis terserap karena pemilik menilai apa yang dilihatnya, bukan apa yang dihitung mesin. Koreksi hitungan hanya sekunder, untuk arus yang masuk ke bayangan (bagian E).

Langkah yang jujur:

1. **Ukur recall dulu.** Jalankan detektor yang sama pada frame berlabel kotak (tab Label frame), cocokkan IoU ≥ 0,5, hitung recall dan presisi per kamera, per jenis, per ukuran kotak, dan dekat/jauh dari garis berhenti. Itu mengubah "kira-kira 1/3" menjadi angka per kamera.
2. **Faktor koreksi per kamera** f = 1 / recall, hanya bila n kotak berlabel memadai (usul ≥ 300 kotak), dibatasi ≤ 3, ditampilkan dengan selang (bootstrap per frame). Disimpan terpisah dari angka mentah, dan UI selalu menampilkan "mesin xN" bila dipakai, mengikuti pola plan bayangan (`mode-bayangan-lampu.md:21-22`: "arus dikoreksi xN").
3. **Ambang keyakinan per kamera** (`conf`) bisa dituning pada kurva presisi-recall frame berlabel. Tidak ada env `DETEKSI_CONF` di `server/` (pencarian kosong), jadi di mana ambang itu diatur `[BELUM DIVERIFIKASI, cari di server/deteksi/detektor.ts]`. Menurunkan `conf` menaikkan recall dan kotak palsu, dan bobot komputasi NMS/pelacak.
4. **Tidak ada klaim akurasi tanpa data.** Setiap kamera punya status kalibrasi: `belum`, `lulus`, `gagal`. Hanya `lulus` yang boleh menampilkan tingkat tanpa label "eksperimental". Kriteria lulus di bagian C. Konvensi proyek mewajibkan tanda "belum diuji" yang jujur (`CLAUDE.md` root, "Konvensi").

### C. Kalibrasi dengan penilaian manusia

**Tab Label frame** diberi mode baru "Nilai macet" (dua mode dalam satu tab: "Kotak" dan "Nilai macet"):

- Per frame, per kaki (zona antrean), satu pilihan dari 4 tingkat, ditambah "tidak yakin / tidak terlihat". Mantine `SegmentedControl` atau radio, pintasan keyboard 1-4 dan 0.
- Opsional: klik **ujung antrean** pada frame untuk mendapat panjang GT dalam meter lewat skala yang sama. Bila frame sudah punya label kotak, ujung antrean GT bisa dihitung otomatis dari kotak berlabel (kotak terjauh dari garis berhenti di zona). Satu sesi pelabelan menghasilkan dua GT sekaligus.
- Patokan visual: garis/zona penanda tampil samar hanya-baca (sudah begitu di tab Label frame, plan frame-ui baris 130-131), ditambah tampilan skala meter.

**Penyimpanan.** Folder baru `latih/tingkat/<kameraId>/<klip>_fNNNNNN.json` (bukan di `latih/berlabel/`, supaya tidak tercampur dengan label YOLO yang dibaca `bagi_dataset` dan `alat_ui.py`). Isi:

```json
{ "versi": 1, "kameraId": "...", "frame": "...", "penandaVersi": 3,
  "penilai": "<id>", "waktu": 0, "ulang": false,
  "kaki": [{ "nama": "...", "tingkat": "sedang", "yakin": true, "ujungAntreanM": null }] }
```

Ditulis dari TS secara atomik (tulis sementara lalu `rename`, pola yang sudah ada di `galeri.ts`). Tambah `latih/tingkat/` ke `.gitignore` (usul: berisi nama frame dan cap waktu, bukan gambar; keputusan pemilik). `jalur.ts:28` yang menetapkan `berlabel/magelang` perlu diparameterkan bila label kotak Denpasar memakai folder yang sama (bagian F).

**Jumlah frame minimal per kamera** (usulan, belum ada data untuk mengujinya):

- Minimum menilai: 80 frame per kamera, dengan target 20 per tingkat. Kurang dari ini selang kepercayaan kappa terlalu lebar untuk memutuskan lulus.
- Pengambilan bertingkat: 60% dipilih untuk menjangkau seluruh tingkat (kandidat dari `sampel_menit` per jam dan hari, supaya "macet banget" yang jarang tetap tercakup), 40% acak murni untuk memperkirakan sebaran sebenarnya. Jarak antar-frame ≥ 30 dtk, beda jam dan hari (frame berdekatan hampir sama, jadi tidak independen).
- Pisah **tala 50% / uji 50%**, dikelompokkan per tanggal-jam seperti pembagian yang sudah ada, supaya ambang tidak dinilai pada frame yang dipakai menalanya.
- **Uji ulang penilai:** 15% frame dinilai lagi setelah ≥ 1 hari (satu penilai saja, jadi tidak ada kesepakatan antar-penilai; yang diukur adalah konsistensi pemilik sendiri).

**Alat evaluasi.** Dua bagian:

1. `dashboard/tools/evaluasi-tingkat.ts`: menjalankan ONNX lokal pada frame yang dinilai (frame tidak keluar mesin, hanya angka yang disimpan), memakai `PengukurAntreanKotak` dan skala kaki, menyimpan hasil deteksi per frame ke cache JSON supaya penalaan ulang tidak menjalankan ulang model. Detektor frame tunggal tidak punya lacak, jadi **rasio diam dan lantai tidak bisa dievaluasi dari frame diam**. Evaluasi frame hanya menilai tingkat sesaat (L dan kepadatan). Ini jujur diberi label di laporan.
2. Modul murni `server/analisis/kalibrasi-tingkat.ts` (diuji dengan data sintetis): matriks kebingungan 4×4, **kappa berbobot kuadrat** (data berurutan), akurasi persis dan akurasi ±1 tingkat, korelasi Spearman, MAE meter terhadap GT, dan pencarian tiga titik potong pada L yang memaksimalkan kappa berbobot pada set tala.

Hasil di tab (tabel + kartu di ponsel sesuai aturan `dashboard/CLAUDE.md`), dan JSON ke `latih/hasil/tingkat/<kameraId>.json`. Status kalibrasi per kamera disimpan di `storage/kalibrasi/<kameraId>.json` (versi penanda, hash model, tanggal, n frame, metrik).

**Kriteria lulus (usulan, perlu disetujui):** kappa berbobot ≥ 0,6, akurasi ±1 tingkat ≥ 95%, tidak ada galat 3 tingkat (lancar sekali dinilai macet banget atau sebaliknya), recall "macet banget" ≥ 0,7, semuanya pada set uji dan bukan set tala. Lulus berlaku hanya untuk pasangan (versi penanda, model). Ganti model atau penanda berarti status kembali `belum`.

**Batas penilaian frame.** Yang dinilai manusia adalah tampilan sesaat. Tahap lanjutan (opsional): menilai klip pendek 15 dtk memakai pemutar tab Hitung manual, supaya rasio diam dan lantai ikut diuji. Itu lingkup terpisah.

**Privasi.** Frame hanya dilayani lewat endpoint super-admin yang sudah ada (`GET /api/app/kamera/:id/frame`, `dashboard/CLAUDE.md`), pemilik yang menilai, kotak hitam privasi tetap berlaku. Agent tidak melihat frame; alat evaluasi hanya mencetak angka. Mengunggah frame ke Drive/Colab untuk fine-tune (bagian F) **melanggar "tidak keluar dari mesin"**. Itu butuh keputusan pemilik secara terpisah.

### D. UI Layar pantau

- **Dua Switch baru** di baris yang sama dengan "Kotak deteksi" (`pantau-simpang.tsx:414`): "Marker zona dan garis" dan "Label jenis". Bawaan **mati** untuk keduanya, tingkat halaman (bukan per tile) supaya sederhana dan seragam di empat tile. Simpan di localStorage mengikuti konvensi kunci yang ada `[BELUM DIVERIFIKASI polanya]`. Tombol per tile bisa menyusul bila diminta.
- **Marker.** Kanvas overlay sudah ada di `TileVideoMse.tsx:202-212`. Langkah:
  1. Pasang `onPenanda` di `KlienLive` (`TileVideoMse.tsx:97`), simpan di ref.
  2. Di loop `gambar` (`:131`), bila saklar aktif panggil gambar penanda dengan transformasi contain-scale (`skalaContain`, `:147`). `gambarPenanda(g, p, ukuran, skala, kedip)` (`penanda-live.ts:89`) memakai `keVideo(t, ukuran)` dan mengasumsikan kanvas = ukuran video. Perlu adaptor offset+skala atau `g.translate/scale` sebelum memanggilnya `[BELUM DIVERIFIKASI kompatibilitas tanpa perubahan]`.
  3. Untuk jalur JPEG cadangan (`KanvasTile`, `TileKamera.tsx:25`), `KeadaanTile` perlu membawa `penanda` (`pakai-simpang.ts:9`).
- **Label jenis.** Teks pendek di atas kotak (`mtr`, `mbl`, `bus`, `trk`; 7 kelas bila model fine-tune: `sepeda`, `becak`, `bentor`). Tile lebar sekitar 400-480 px dengan puluhan kotak, jadi: chip kecil berlatar gelap berbingkai warna status kotak, melewati kotak yang lebarnya < 20 px layar, dan batas jumlah label per frame (lewati yang tumpang tindih). Hanya `kelas`, tanpa skor dan `#id`, sesuai permintaan. `kotakTampil` dan `tersembunyi` tetap berlaku (kotak terkunci tidak diberi label). Fungsi murni baru (pilih kotak berlabel, singkatan, penempatan tanpa tabrakan) di `app/lib/live/penanda-live.ts` supaya bisa diuji tanpa DOM.
- **Tingkat macet.** Di **kartu Lampu per kaki** (`PanelLampuBayangan.tsx`) dan Drawer (`DrawerKaki.tsx`), bukan di tile. Lencana berwarna **disertai teks** (teal, hijau, kuning, merah; jangan hanya warna) dengan tooltip berisi panjang antrean (m), puncak, lantai, rasio diam, status kalibrasi, dan alasan `tidak-dinilai`. Selama status kalibrasi bukan `lulus`, tampil lencana kecil "eksperimental". Bahasa Indonesia: "Lancar sekali", "Normal", "Sedang", "Macet banget".
- **Kontrak.** Tambah `tingkatMacet` di `RingkasanKaki` (`ringkasan.ts:294`) dan salinannya di `app/lib/simpang/api`. Bidang: `kode`, `label`, `antreanMeter`, `puncakMeter`, `lantaiMeter`, `rasioDiam`, `skala` (`ada`, `versiPenanda`), `kalibrasi`, `alasan`.
- Aturan UX proyek berlaku: tombol `loading`, notifikasi, `meta()` tidak berubah (tanpa halaman baru), uji lebar 375 px.

### E. Dampak ke lampu bayangan

Rekomendasi: **tidak mengubah keputusan bayangan sekarang.** Alasannya ada pada batas fakta nomor 2. Yang boleh dan tidak boleh:


| Boleh sekarang                                                                                                                         | Tidak boleh sampai syarat terpenuhi                                            |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Menampilkan tingkat dan meter berlabel "eksperimental"                                                                                 | Mengganti masukan `datang` MP dengan antrean meter                             |
| Mencatat tingkat per kaki ke log/telemetri bayangan untuk analisis offline                                                             | Memakai tingkat sebagai penentu pindah fase atau menyebutnya "keputusan lampu" |
| Menampilkan berdampingan "antrean MODEL" (`KakiBayangan.antreanModel`, `kontrak.ts:41`) dan tingkat teramati, tanpa saling memengaruhi | Klaim akurasi, atau klaim "pasti"                                              |


Tiga syarat sebelum antrean teramati boleh jadi masukan keputusan:

1. Status kalibrasi `lulus` untuk kamera itu (bagian C), dan skala meter terisi.
2. Algoritma berbasis antrean teramati diuji dulu di SUMO (`sumo/`, tempat algoritma lampu dikembangkan menurut `CLAUDE.md` root), termasuk perilaku bila antrean teramati dipengaruhi lampu asli. Konversi meter ke kendaraan butuh asumsi kepadatan jenuh (kendaraan per meter per lajur) `[ASUMSI, belum ada sumber]`.
3. Persetujuan pemilik, lewat plan terpisah. Bila lolos, tambahkan sebagai mode ketiga di samping `max-pressure` dan `timer` (`ModeBayangan`, `mesin.ts:24`), dengan env `BAYANGAN_MASUKAN=kedatangan|antrean-teramati` bawaan `kedatangan`.

Titik sambung bila kelak dipakai: `KoordinatorBayangan.catat` menerima `Pick<HitunganLive, 'masuk' | 'adaPenanda'>` (`koordinator.ts:112`). Menambah `kaki` ke Pick-nya tidak merusak apa pun. Tick berikutnya (`tick`, `:221`) mengubah masukan per detik menjadi `MasukanDetik` (`mesin.ts:409`).

Satu penggunaan teramati yang saya anggap sah tanpa menabrak keputusan 9 Des: **perbandingan pasca-fakta** pada log, yaitu "pada saat bayangan memutuskan pindah dari kaki X, tingkat teramati kaki Y sedang apa". Hanya laporan, bukan masukan.

### F. Kerangka fine-tune Denpasar (rancangan saja; plan terpisah)

- **Kelas:** pakai urutan tetap 7 kelas (`motor` 0, `mobil` 1, `bus` 2, `truk` 3, `sepeda` 4, `becak` 5, `bentor` 6; `latih/PANDUAN.md:118`). Jangan diubah. Kelas yang tidak muncul di Denpasar tetap ada, kosong. Pemuatan nama kelas dari metadata ONNX sudah ada (`kelas-model.ts:8-10`).
- **Sumber frame:** pakai pipeline frame yang sama. Apakah rekam atau snapshot sudah bisa memakai kamera Denpasar `[BELUM DIVERIFIKASI]`. `jalur.ts:28` mengunci `berlabel/magelang`, jadi harus diparameterkan per kelompok (mis. `berlabel/<kelompok>`) tanpa memecah data Magelang.
- **Jumlah label (usulan, belum diukur):**
  - Tahap 1: 150 frame (sekitar 5.000 kotak) untuk membuat kurva belajar: latih dengan 50, 100, 150 frame lalu lihat apakah recall naik. Bila naik jelas, lanjut.
  - Tahap 2: sampai sekitar 600 frame lintas empat kamera, jam, hari, dan cuaca, dengan oversampling frame berisi bus/truk (jarang).
  - Percepat dengan pralabel dari model bawaan lalu koreksi manual (`server/latih/pralabel.ts` `[BELUM DIVERIFIKASI isinya]`). Perkiraan usaha pemilik: 3-5 menit per frame pada tahap 2, yaitu puluhan jam. Ini perkiraan kasar, bukan hasil ukur.
- **Pembagian:** per tanggal-jam (grup), tiap kamera ada di latih, val, dan uji. Aturan "minimal 3 grup berlabel" sudah ada (`DatasetPanel.tsx:141`). **Bagian uji akhir Denpasar disegel** sejak awal (daftar nama frame di berkas pembagian terpisah), tidak dipakai untuk penalaan ambang tingkat atau model. Aturan "bagian uji `videoCoba.mp4` tidak boleh disentuh" tetap berlaku untuk Magelang dan tidak menyentuh Denpasar.
- **Pelatihan:** Colab T4 memakai `latih/colab_finetune.ipynb` dan `latih/siapkan_dataset.py` `[BELUM DIVERIFIKASI keduanya mendukung frame Denpasar]`, ekspor ONNX. Ukuran model s (yolo26s) dipertahankan. `imgsz` lebih besar menaikkan recall objek kecil tetapi menaikkan latensi DML, jadi perlu ukur oleh pemilik. Bobot bawaan: lisensi AGPL-3.0 (`CLAUDE.md` root).
- **Perbandingan terhadap model bawaan, pada set uji tersegel yang sama:** recall pada presisi tetap, per jenis, per ukuran kotak, dan per jarak ke garis berhenti. Error hitungan per frame (MAE, rasio). Kappa tingkat ujung-ke-ujung. Setelah ganti model, **kalibrasi tingkat harus diulang** (status kembali `belum`). Uji urut yang direkomendasikan: kalibrasi dasar tingkat dengan model bawaan lebih dulu (murah, hanya penilaian pemilik), baru fine-tune.
- **Privasi:** Colab berarti frame keluar dari mesin ke Drive. Ini bertentangan dengan bagian C kalau frame Denpasar CCTV publik dianggap sensitif. Harus diputuskan pemilik, minimal dengan kotak privasi terterapkan pada frame yang diunggah `[BELUM DIVERIFIKASI apakah ekspor menerapkannya]`.

## Langkah implementasi (tahapan kecil, bisa diuji)


| Tahap | Isi                                         | Berkas utama                                                                                                                                                                                                                                                                          | Tes                                                                                                                                                     | Usaha            |
| ----- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| T1    | Saklar marker dan label jenis (nomor 1, 2)  | `app/routes/app/pantau-simpang.tsx`, `TileKamera.tsx`, `TileVideoMse.tsx`, `app/lib/live/penanda-live.ts`, `app/lib/live/pakai-simpang.ts`                                                                                                                                            | Fungsi murni: transformasi contain untuk titik penanda, pemilihan label dan penempatan tanpa tabrakan, singkatan jenis. `tsc` nol galat, `lint`.        | 1-1,5 hari       |
| T2    | Skala meter di editor penanda               | `server/lalin/konfig.ts` (`skalaMeter` opsional), `server/lalin/skala.ts` baru, `server/lalin/penanda/validasi.ts`, `EditorPenanda.tsx` + panel kaki, `hitungDari` di `pengelola.ts:1780+` (teruskan `pita` dan `antreanMeter` ke `KakiLive`)                                         | Konversi pita ke meter (monoton, tepi, entri tak sah), kompatibilitas konfigurasi lama, validasi                                                        | 1,5-2 hari       |
| T2b   | Alat mistar skala di editor (cabang `fitur/mistar-skala`, sebelum T3) | Editor penanda: alat mistar, pemetaan perspektif satu dimensi bila titik >= 3, pita 10 m berwarna sesuai ambang tingkat, ambang bisa disetel per kaki | Belum dirinci | Belum diperkirakan |
| T3    | Ukuran dan aturan tingkat di server         | `server/simpang/tingkat.ts` baru (murni: EMA, puncak/lantai, rasio diam, histeresis, `tidak-dinilai`), migrasi `sampel_detik.antrean_meter` dan `sampel_menit.antrean_meter_rata/maks` (`schema.app.ts:119-186`, `bun run db:generate`), `ringkasan.ts` (`tingkatMacet`), muat-pantau | Seri sintetis: antrean siklik tetap `normal`, antrean tak habis jadi `macet-banget`, kamera putus tidak jadi `lancar-sekali`, histeresis tidak berkedip | 2-3 hari         |
| T4    | Tingkat di kartu kaki dan Drawer            | `PanelLampuBayangan.tsx`, `DrawerKaki.tsx`, `app/lib/simpang/api`                                                                                                                                                                                                                     | Kontrak, teks, warna disertai label                                                                                                                     | 1 hari           |
| T5    | Mode "Nilai macet" di tab Label frame       | `app/components/label/*`, endpoint baru di `server/api/latih.ts`, penyimpanan `latih/tingkat/`, `.gitignore`                                                                                                                                                                          | Simpan atomik, validasi nama frame (pola `pastikanNamaFrame`), pengambilan bertingkat                                                                   | 2-3 hari         |
| T6    | Evaluasi dan penalaan                       | `server/analisis/kalibrasi-tingkat.ts` (murni), `dashboard/tools/evaluasi-tingkat.ts`, tabel hasil di tab, `storage/kalibrasi/<kameraId>.json`                                                                                                                                        | Matriks kebingungan, kappa berbobot, pencarian titik potong dengan data sintetis yang jawabannya diketahui                                              | 2-3 hari         |
| T7    | Telemetri tingkat di bayangan (hanya catat) | `server/bayangan/koordinator.ts`, `kontrak.ts`                                                                                                                                                                                                                                        | Keputusan MP tidak berubah (tes paritas `tests/bayangan/paritas.test.ts` tetap hijau)                                                                   | 0,5 hari         |
| T8    | Fine-tune Denpasar                          | Plan terpisah                                                                                                                                                                                                                                                                         |                                                                                                                                                         | tergantung label |


**Urutan:** T1 bebas dan bisa paralel. T2 sebelum T3. T3 sebelum T4. T5 bisa paralel dengan T3 (formatnya tidak bergantung). T6 setelah T3 dan T5. Perkiraan total T1-T7: sekitar 10-14 hari kerja worker `[perkiraan kasar]`.

## Titik berhenti pemilik

1. Setelah T1: pemilik menilai tampilan marker dan label (keterbacaan di tile 4 kamera). Agent tidak boleh melihat frame.
2. Setelah T2: pemilik mengisi panjang zona (m) dan titik tengah untuk tiap kaki, lalu memeriksa apakah angka meter masuk akal terhadap benda yang ia kenal.
3. Setelah T3-T4: pemilik melihat tingkat berlabel "eksperimental". Belum ada klaim apa pun.
4. Setelah T5: sesi penilaian oleh pemilik (≥ 80 frame per kamera).
5. Setelah T6: pemilik membaca laporan dan memutuskan lulus atau tidak. Baru setelah itu bagian E (keputusan lampu) dibahas.
6. Sebelum T8: pemilik memutuskan unggah ke Colab (privasi) dan jumlah frame.

## Risiko dan batasan

- Meter dari kamera bergantung pada skala yang diisi manusia dan tidak tahan terhadap kamera yang bergeser (PTZ, ganti sudut). Tidak ada deteksi pergeseran otomatis.
- Ujung antrean ada di kejauhan, tempat deteksi paling lemah. Meter cenderung meremehkan, dan kalibrasi hanya memperbaikinya sebagian.
- Kecepatan dari lacak pada sekitar 4 Hz berisik; `menunggu` ikut terpengaruh (`mesin.ts:12-13`).
- Satu penilai: tidak ada kesepakatan antar-penilai, hanya konsistensi pribadi. Penilaian subjektif pemilik adalah "kebenaran" di sini, jadi kalibrasi mengikat ke selera satu orang.
- Frame diam tidak bisa menilai logika waktu (lantai, rasio diam).
- Perubahan model atau penanda membatalkan status `lulus`.
- Migrasi `sampel_*` menambah kolom. Data lama tidak punya meter, jadi Pola per jam tetap memakai indeks lama untuk hari-hari itu sampai ada rencana tambahan.
- Satu proses server saja yang boleh menulis `storage/app.db` (`dashboard/CLAUDE.md`).
- Bobot PCU tetap placeholder.

## Pertanyaan terbuka (dengan usulan bawaan)

1. Nama kode dan label 4 tingkat final? Usul: `lancar-sekali`, `normal`, `sedang`, `macet-banget`, label mengikuti kalimat pemilik. jawaban : pakai `lancar/padat/macet/macet-parah`
2. Tingkat baru menggantikan tingkat lama (`lancar/padat/macet/macet-parah`) di Pola per jam? Usul: tidak sampai kalibrasi lulus. Berjalan berdampingan. ya
3. Satuan "panjang antrean": meter dari pita. Setuju dengan tangga jarak (b) dan bukan homografi? Usul: (b). ya
4. Penilaian frame saja, atau ditambah klip 15 dtk? Usul: frame dulu, klip menyusul bila rasio diam perlu diuji. ya
5. Kriteria lulus (kappa ≥ 0,6, ±1 ≥ 95%, tanpa galat 3 tingkat)? Usul: dipakai apa adanya sebagai bawaan, direvisi setelah data pertama. ya
6. Tingkat di tile, atau hanya di kartu Lampu dan Drawer? Usul: kartu dan Drawer, mengikuti keputusan 14 Des. yang mana itu
7. Bawaan saklar marker dan label: mati, disimpan di browser. Setuju
8. Unggah frame Denpasar ke Colab/Drive? Usul: tunda sampai pemilik memutuskan, dengan kotak privasi terterapkan. bahas alebih lanjut lagi
9. Folder `latih/tingkat/` ikut git atau tidak? Usul: diabaikan. ikut usualan
10. Rekam frame dari kamera Denpasar sudah didukung alat Latih? `[BELUM DIVERIFIKASI]`, perlu dicek worker di T5 sebelum pemilik diminta menilai. langsugn rekam saat servernya la auto rekam

## Yang tidak bisa diuji agent

- Keterbacaan overlay dan label di tile nyata (butuh mata pemilik, dan aturan melarang agent melihat frame CCTV).
- Pengukuran jarak meter di lapangan atau peta, dan keabsahan skala.
- Penilaian tingkat oleh pemilik (inti kalibrasi) serta kriteria lulus.
- Perilaku kamera CCTV nyata (PTZ, putus, jam sibuk), dan kinerja DML dengan empat kamera.
- Pelatihan di Colab dan keputusan privasi Drive.
- Login Google nyata (`dashboard/CLAUDE.md`).

## File yang terdampak (ringkas)

Server: `dashboard/server/lalin/konfig.ts`, `server/lalin/skala.ts` (baru), `server/lalin/antrean-kotak.ts` (hanya dibaca, `pita`), `server/deteksi/kontrak-live.ts`, `server/deteksi/pengelola.ts`, `server/simpang/ringkasan.ts`, `server/simpang/tingkat.ts` (baru), `server/analisis/kalibrasi-tingkat.ts` (baru), `server/db/schema.app.ts` + migrasi, `server/api/latih.ts`, `server/latih/jalur.ts`, `server/bayangan/koordinator.ts` dan `kontrak.ts` (T7). Klien: `app/routes/app/pantau-simpang.tsx`, `app/components/simpang/{TileKamera,TileVideoMse,PanelLampuBayangan,DrawerKaki}.tsx`, `app/components/label/*`, `app/components/penanda/EditorPenanda.tsx`, `app/lib/live/{penanda-live,pakai-simpang}.ts`, `app/lib/simpang/api`. Alat: `dashboard/tools/evaluasi-tingkat.ts` (baru). Lain: `.gitignore`, `dashboard/CHANGELOG.md`, `plan/2026-12-17-tingkat-macet-kalibrasi-zona-label.md`.

## Cara verifikasi

- Tes: `bun test --cwd "<jalur>\dashboard" tests` (tes baru per tahap di atas) dan `bun run --cwd "<jalur>\dashboard" tsc --noEmit -p .` (nol galat), `bun run --cwd "<jalur>\dashboard" lint`.
- Pytest tidak perlu kecuali `latih/alat_ui.py` disentuh. Uji video bukan lingkup (perubahan di `dashboard/`, bukan deteksi di `asset/`). Untuk uji HTTP gunakan port 3077 dan `DATABASE_FILE` sementara, jangan menyentuh port 3005 milik pengguna.
- Kalibrasi: laporan `latih/hasil/tingkat/<kameraId>.json` oleh pemilik.

## Keputusan pemilik 17 Des 2026

- Urutan yang disetujui: (1) telusuri lencana "Basi" dan "menunggu kamera Utara"; (2) tombol Zona dan Label (T1);
(3) tingkat macet dan kalibrasi (T2-T7); (4) fine-tune (T8) sebagai plan terpisah. T1 boleh dikerjakan tanpa
menunggu.
- Hasil penelusuran lencana: belum ada penyebab pasti. Dugaan JPEG terbantah. Menunggu dari pemilik: JSON
`/api/app/simpang/:id/pantau` dan baris log `sampel: gagal menulis batch`.
- Pemilik siap menilai frame dan melabel motor/mobil Denpasar.
- Pertanyaan terbuka nomor 1-10 mengikuti usulan bawaan architect, kecuali:
  - (2) unggah frame ke Colab: menunggu jawaban pemilik.
  - (9) folder `latih/tingkat/` ikut git atau tidak: menunggu jawaban pemilik.
- Status plan: rencana (menunggu persetujuan pemilik sebelum T2).

## Keputusan pemilik 18 Des 2026 (jawaban pertanyaan terbuka)

| No | Pertanyaan | Jawaban pemilik | Status |
| -- | ---------- | --------------- | ------ |
| 1 | Nama 4 tingkat | "pakai lancar/padat/macet/macet-parah" | Diputuskan |
| 2 | Tingkat baru menggantikan indikator lama di Pola per jam, atau berdampingan | "ya" | Ambigu: menunggu konfirmasi pemilik |
| 3 | Tangga jarak (b) | ya | Diputuskan |
| 4 | Frame dulu, klip menyusul | ya | Diputuskan |
| 5 | Kriteria lulus (kappa berbobot >= 0,6; selisih <= 1 tingkat >= 95%; tanpa galat 3 tingkat) | ya | Diputuskan |
| 6 | Tingkat tampil di tile atau hanya di kartu Lampu dan Drawer | pemilik bertanya "yang mana itu" | Menunggu penjelasan ulang dan jawaban |
| 7 | Saklar marker/label bawaan mati, disimpan di browser | setuju | Diputuskan |
| 8 | Unggah frame Denpasar ke Colab/Drive | "bahas lebih lanjut" | Belum diputuskan; jangan unggah apa pun |
| 9 | Folder `latih/tingkat/` | ikut usulan (diabaikan git) | Diputuskan |
| 10 | Rekam frame Denpasar | "langsung rekam saat servernya lagi auto rekam" | Menunggu klarifikasi (lihat catatan) |

Catatan:

- (1) Nama ini menggantikan usulan architect (`lancar-sekali`, `normal`, `sedang`, `macet-banget`) di seluruh rencana ini. Kode: `lancar`, `padat`, `macet`, `macet-parah`. Ambang awal meter (hipotesis, bukan data): lancar < 10 m, padat 10-30 m, macet 30-60 m, macet-parah >= 60 m.
- (2) Nama tingkat kini sama dengan tipe lama di Pola per jam. Perlu diputuskan agar tidak membingungkan.
- (10) Kemungkinan maksud: frame direkam otomatis saat deteksi latar berjalan. Ini bertentangan dengan aturan saat ini (tanpa video/frame ke disk kecuali aksi Rekam eksplisit pemilik), jadi perlu klarifikasi dan keputusan terpisah.
- 18 Des 2026: pemilik memilih (a) warna pita mistar = tingkat macet (pilihan B) dan menyetujui T2b: alat mistar di editor, pemetaan perspektif satu dimensi bila >= 3 titik, pita 10 m berwarna sesuai ambang, ambang bisa disetel per kaki. Dikerjakan di cabang `fitur/mistar-skala` sebelum T3.

## Hasil (diisi setelah selesai)

Belum ada.

### Hasil T2 (17 Des 2026)

Status: kode siap; menunggu pemilik mengisi panjang zona (dan titik tengah) tiap kaki di editor penanda dan memeriksa apakah angka meter masuk akal terhadap benda yang ia kenal. Belum diuji di browser/editor nyata.

- Skema: `KakiSkema.skalaMeter` opsional (`konfig.ts`), aturan ketat di `server/lalin/skala.ts` (`galatSkala`) dan dipanggil `validasiKonfig`. Disimpan dalam JSON versi penanda: tanpa migrasi, versi skema tetap 1, konfigurasi lama sah, tidak diekspor ke Python.
- `server/lalin/skala.ts`: pita->meter, meter->pita (interpolasi linear per segmen, jepit di ujung), validasi, `ujungAntreanMeter`.
- Definisi ujung antrean: `HasilAntreanKotak.pita` = deretan pita terisi berturut-turut dari garis berhenti (celah 1 pita ikut, `pitaAntrean`); ujung = tepi jauh pita terakhir, yaitu `pita / 20` lewat skala. Null bila skala tidak ada atau pita 0 (tidak ada antrean; T3 yang memutuskan memperlakukan null ber-skala sebagai 0 m).
- Live: `LapisAntrean.antreanMeter` (skala per nama zona dari `buatLapis`), `KakiLive.antreanMeter` dibulatkan 1 desimal; tampil di `KartuKaki` (hanya bila lebih dari satu kaki, tempat antrean kaki sudah tampil).
- Editor: `PanelSkalaMeter.tsx` di tab Penanda, aksi reducer `aturSkala` (undo/redo, validasi, simpan versi baru lewat alur yang ada). Titik tengah lewat input posisi % + meter (klik di kanvas tidak dibuat).
- Perbaikan review (17 Des): (1) isian panjang dijepit sendiri lewat `bacaPanjangZona` (600 -> 500, 0,3 -> 1, dengan notifikasi). (2) `salinPenanda` membuang `skalaMeter` dan `geometriSkala` (peringatan "Skala meter tidak disalin"). (3) Field opsional `geometriSkala` (tanda tangan zona antrean + garis berhenti saat skala dipasang, disimpan di JSON versi, tanpa migrasi); bila beda, panel menampilkan "mungkin basi" dengan tombol "Skala sudah diperiksa". Skala lama tanpa field tidak ditandai. Batasan: titik tengah/panjang yang diedit menyegarkan tanda tangan; tanda tangan tidak menangkap perubahan gambar acuan atau kamera bergeser. (4) `aturSkala` tanpa perubahan = no-op (tanpa kotor/undo). (5) Pesan galat jumlah titik/rentang dari validator Indonesia (skema TypeBox dilonggarkan). (6) `antreanMeter`: 0 bila skala ada tetapi tidak ada antrean, null bila skala tidak ada.
- Skala yang diedit baru berlaku pada sesi live berikutnya: `LapisAntrean` dibuat saat sesi mulai (`buatLapis`), tidak dibangun ulang saat versi penanda disimpan.
- Ditunda: cap waktu/versi acuan skala (`skalaDiisi`) belum ada; hanya peringatan teks di panel. Deteksi pergeseran kamera tidak ada. Titik tengah lewat klik kanvas belum ada. Pita jauh tetap diremehkan oleh deteksi (recall rendah di kejauhan).
- Verifikasi (setelah perbaikan review): tsc 0 galat, biome bersih, `bun test tests` 2013 lulus, 23 dilewati, 0 gagal.

### Hasil T2b (18 Des 2026)

Status: kode siap; menunggu pemilik mengisi titik acuan (mistar) dan ambang tingkat tiap kaki di editor penanda, lalu memeriksa tampilan pita di kanvas dan di video langsung. Belum diuji di editor/browser maupun video nyata (agent tidak membuka frame/CCTV).

- Pemetaan (`server/lalin/skala.ts`): dua titik = linear; tiga titik atau lebih = proyektif 1D `m(p) = a·p/(1 + c·p)` (b = 0 karena (0,0) wajib). Dipilih tiga titik terbaik (titik (0,0) + pasangan acuan dengan galat maksimum terkecil terhadap semua titik; tanpa kuadrat terkecil supaya titik pilihan tetap tepat). Valid bila a > 0, c > -0,9 (penyebut >= 0,1 dan monoton naik di [0,1]), panjang zona perkiraan 1..500 m, dan semua titik acuan dalam toleransi max(0,5 m; 5%). Selain itu jatuh ke linear per segmen (ekstrapolasi linear dengan kemiringan segmen terakhir). `pitaKeMeter`/`meterKePita` otomatis memakainya, jadi `antreanMeter` (`ujungAntreanMeter`) ikut tanpa mengubah kontrak. Format `skalaMeter` tetap `[{ pita, meter }]`; perubahan aturan: titik terakhir boleh di pita < 1 (titik acuan terjauh; sisanya perkiraan), bentuk T2 (akhir di pita 1) tetap sah. Tes sintetis kamera perspektif dengan jawaban diketahui (ekstrapolasi ke ujung zona tepat 1e-6).
- Ambang: `KakiSkema.ambangTingkatMeter` opsional (tiga angka naik tegas, 1..500 m, bawaan 10/30/60), `server/lalin/tingkat-meter.ts` (`TingkatKode`, label Indonesia, warna hijau/kuning/oranye/merah + teks, `tingkatDariMeter`, `galatAmbang`, `ambangEfektif`), validasi di `validasiKonfig`, aksi reducer `aturAmbang`, dibuang `salinPenanda`, tidak diekspor ke Python, tanpa migrasi.
- Definisi sumbu pita yang dipakai mistar (sama dengan `PengukurAntreanKotak`): jarak tegak lurus (piksel frame) dari garis berhenti ke arah sisi `dari`, dibagi jarak terjauh sudut zona; klik diproyeksikan ke sumbu itu (`app/lib/penanda/mistar.ts`, dicocokkan dengan `indeksPita` di tes). Garis jarak = potongan zona sejajar garis berhenti di layar (perkiraan pada perspektif kuat).
- Editor: tombol "Mistar" per kaki di `PanelSkalaMeter` -> `PanelMistar.tsx` (klik kanvas, jarak awal +10 m dari titik terjauh atau interpolasi bila disisipkan, input meter, tombol "+10 m", hapus titik, input ambang + "Kembalikan bawaan" + legenda, label "eksperimental", peringatan jalan lurus/datar/kamera bergeser/garis tegak lurus sumbu); pratinjau pita 10 m berwarna di kanvas (`GambarMistar.tsx`), bagian di luar titik acuan terjauh putus-putus dan bertanda `*`. Isian persen+meter lama tetap ("Isian manual (cadangan)"). Perubahan lewat reducer (undo/redo, validasi).
- Video langsung: `PenandaLive.kaki[].skalaMeter` dan `ambangTingkatMeter` (opsional, hanya angka); `TileVideoMse` menggambar pita translusen + label meter (`app/lib/live/pita-live.ts`, di bawah transformasi contain T1) dan legenda 4 warna + rentang bila "Marker zona dan garis" menyala; kamera tanpa skala menampilkan "Skala belum diisi" (tidak menimpa "Belum ada penanda"). Jalur JPEG cadangan belum (sama seperti T1).
- Batasan: jalan harus lurus dan datar; garis jarak tegak lurus sumbu di layar = perkiraan; kamera bergeser membuat skala salah (tanda "mungkin basi" T2 tetap); skala/ambang yang diedit baru dipakai sesi live berikutnya (lapisan antrean dibuat saat sesi mulai) tetapi pesan `penanda` memakai konfigurasi aktif saat sesi dimulai; deteksi tetap meremehkan antrean jauh; ambang awal adalah hipotesis, belum dikalibrasi.
- Perbaikan review (18 Des): (P2-1) zona yang tidak menempel garis berhenti: `Sumbu.pitaMin`; bagian pita awal dijepit ke pita terdekat yang memotong zona, bagian/garis yang seluruhnya di celah dilewati, label meter tetap meter sebenarnya. (P2-2) uji kualitas pemetaan proyektif: gangguan +-5% pada tiap meter acuan tidak boleh mengubah ujung zona > 50%, dan titik acuan terjauh di pita < 0,35 dengan ujung zona > 3x titik itu ditolak; bila ditolak jatuh ke linear dan `Pemeta.kualitas = 'kasar'` (juga untuk titik terjauh di pita < 0,35 pada mode apa pun). PanelMistar menampilkan "Titik acuan terlalu dekat dengan garis berhenti: tambahkan titik yang lebih jauh agar ujung zona akurat". Batas c tetap -0,9 (kamera sintetis nyata bisa mendekati -0,8; kepekaan ditangani uji derau). (P2-3) PERUBAHAN PERILAKU EKSPLISIT: skala bentuk T2 dengan titik tengah (>= 3 titik) kini dipetakan proyektif bila lolos uji kualitas, jadi `antreanMeter` berubah dibanding T2 linear, mis. skala (0,5; 15 m), (1; 50 m): pita 0,25 = 6,25 m (T2 linear: 7,5 m); simpul tetap tepat; skala dua titik tetap linear; tes mengunci angka ini. (P3) `panjangZonaMeter` = `pitaKeMeter(1)` (satu sumber); `selisihUjung` memberi tahu bila titik di pita 1 tidak dipakai model secara pas (panel menampilkan angka model dan selisihnya). NumberInput mistar memakai pemisah desimal koma/titik, jarak yang ditolak dikembalikan ke data dengan notifikasi, ambang divalidasi sekali lewat tombol "Terapkan ambang" (atau Enter). Video langsung: "Skala belum diisi: <kaki>" per kaki; bila ambang berbeda antar kaki legenda tanpa rentang plus keterangan "ambang per kaki". Batasan dicatat: tanda skala basi (`geometriSkala`) tidak ada di pesan penanda live sehingga pita live tidak menandai skala basi; zona nonkonveks (L/U) dipotong memakai ujung kiri-kanan terjauh per pita (perkiraan, tidak diperbaiki); mistar ditutup saat kaki dihapus/Escape; pemeta di-cache per larik skala.
- Tidak diuji: interaksi klik/pointer di kanvas Konva, tampilan editor dan tile pada ponsel (375 px) dan browser, video langsung nyata, keterbacaan warna/legenda (butuh mata pemilik).
- Verifikasi: tsc 0 galat, biome bersih pada berkas diubah, `bun test tests` 2084 lulus, 23 dilewati, 0 gagal setelah perbaikan review (sebelumnya 2070; tes baru: `tests/lalin/skala-proyektif`, `tests/lalin/tingkat-meter`, `tests/penanda-mistar`, `tests/live-pita`, tambahan SSR panel).

### Hasil T3 (22 Des 2026)

Status: kode server siap; tanpa UI (T4). Belum diuji pada video/CCTV nyata (aturan di bawah adalah hipotesis, bukan hasil kalibrasi).

- Keputusan pemilik 22 Des: nama tingkat `lancar / padat / macet / macet-parah` (menggantikan nama lama `lancar-sekali/normal/sedang/macet-banget` di tabel atas); ambang bawaan meter 50/150/200 (`AMBANG_BAWAAN` di `server/lalin/tingkat-meter.ts`, sebelumnya 10/30/60), tetap bisa disetel per kaki lewat `ambangTingkatMeter`.
- `server/simpang/tingkat.ts` (murni, status dikembalikan sebagai nilai baru): EMA meter 5 dtk; jendela W = 120 dtk (lantai: jendela harus terisi >= 80% sebelum dinilai, selain itu `tidak-dinilai` alasan `data-kurang`); `puncak` = persentil 90 (nearest-rank), `lantai` = minimum; rasio diam = menunggu/totalDiZona (EMA 10 dtk, hanya bila >= 3 kendaraan). Dasar = tingkat dari `puncak` lewat ambang kaki (jadi antrean siklik yang puncaknya < 150 m tetap `lancar`/`padat`). Tak habis: lantai >= ambang pertama (50 m) DAN rasio diam >= 0,6 -> `macet-parah`.
- Di atas batas andal: kalibrasi memberi meter null di atas 150 m (`BATAS_KALIBRASI.andalM`). Aturan sederhana: pita terisi tetapi meter null -> meter dipakai = 150 (batas bawah, bukan taksiran); bila pita terisi SAMPAI UJUNG zona -> minimal `macet`, dan `macet-parah` bila rasio diam >= 0,6. Hasil membawa `penuhTanpaMeter`. Jadi tingkat atas tidak bergantung pada meter yang tidak andal; kelemahan: zona yang pendek (ujung < 150 m) tetap memakai meter biasa.
- Histeresis: naik satu tingkat bila syarat terpenuhi terus-menerus >= 10 dtk (langsung ke `macet-parah` bila tak habis); turun satu tingkat bila syarat dengan ambang x 0,8 terpenuhi >= 30 dtk. Penilaian pertama tanpa menunggu.
- `tidak-dinilai` (bukan tingkat; alasan): `skala-kosong` (skala kaki/kalibrasi belum diisi), `kalibrasi-basi`, `data-basi` (kamera putus > 10 dtk; <= 10 dtk hasil terakhir dibekukan, `beku: true`), `data-kurang`. Null vs 0: skala ada dan tidak ada pita = 0 m = `lancar`; skala kosong = `tidak-dinilai`. Putus lebih dari 10 dtk lalu pulih = mulai dari awal (jendela baru).
- Sambungan: `pengelola.ts` (`buatLapis` mencatat keadaan skala/ambang per zona, status per kaki di `hitungDari`) mengisi `KakiLive.tingkatMacet` (`kontrak-live.ts`, opsional) hanya bila frame membawa waktu. `ringkasan.ts`: `MasukanKaki.tingkatMacet` opsional diteruskan ke `RingkasanKaki.tingkatMacet`; kaki basi dipaksa `tidak-dinilai` (`tingkatUntukRingkasan`). Tipe `Tingkat` lama dan indeks tidak diubah.
- DITUNDA (tidak murah/aman sekarang): migrasi `sampel_detik.antrean_meter` dan `sampel_menit.antrean_meter_rata/maks` (menyentuh penulis sampel dan skema; tanpa kolom itu `ringkasan` belum bisa menghitung tingkat dari DB). `muat-pantau.ts` belum mengisi `MasukanKaki.tingkatMacet` (status koleksi belum membawanya); T4/T4b perlu memutuskan: lewat WS live saja, atau tambah kolom. Rencana T4/T6 yang membaca tingkat dari ringkasan bergantung pada ini.
- Risiko (review): aturan "tak habis" butuh >= 3 kendaraan di zona (rasio diam), sedangkan deteksi baru sekitar 1/3 kendaraan nyata, jadi `macet-parah` lewat jalur ini mungkin jarang terpicu; tingkat tinggi lebih sering datang dari puncak meter atau zona penuh. Kamera putus tanpa frame: `tingkatMacet` live tidak berubah sendiri; klien wajib memeriksa keadaan sesi (dicatat di `kontrak-live.ts`), ringkasan sudah memaksa `tidak-dinilai` untuk kaki basi. Zona tanpa pengukur kotak (`ak` kosong) = `tidak-dinilai` alasan `tidak-terukur`, bukan 0 m (lewat konfigurasi normal jarang terjadi karena garis berhenti wajib, jadi diuji di tingkat fungsi murni).
- Efek samping: ambang bawaan baru mengubah warna pita mistar/live tanpa ambang kaki. Teks "Ambang awal 10 / 30 / 60 m" di `PanelMistar.tsx` masih lama (UI, dibiarkan; perbarui di T4). Tes yang mengandalkan bawaan lama dipasang eksplisit 10/30/60 (`tests/live-pita.test.ts`, `tests/penanda-mistar.test.ts`) atau diperbarui (`tests/lalin/tingkat-meter.test.ts`, `tests/penanda-skala-ssr.test.ts`).
- Verifikasi: `bun test tests/simpang/tingkat.test.ts` (19 tes sintetis: siklik tetap lancar/padat, tak habis = macet-parah, kamera putus beku lalu tidak-dinilai, histeresis tidak berkedip, null vs 0), plus tes terkait ambang 223 lulus; tsc 0 galat; biome bersih pada berkas diubah. Tidak diuji: video/CCTV nyata, alur WS ujung ke ujung.

### Hasil T2c (22 Des 2026)

Status: kode siap; menunggu pemilik mengisi 4 titik kalibrasi di editor penanda lalu memeriksanya dengan kisi dan penggaris terhadap benda berukuran diketahui. Belum diuji di editor/browser maupun video nyata (agent tidak membuka frame/CCTV).

- Keputusan pemilik: satu skala PER KAMERA, dipakai semua zona (tidak diisi per kaki). Skema: `KonfigKamera.kalibrasi` opsional `{ titik[4] norm, lebarM, panjangM, ukuranAcuan }` (`konfig.ts`), tanpa migrasi (JSON `penanda_versi`), tidak diekspor ke Python, dibuang `salinPenanda` (peringatan). Definisi: titik urut 1 kiri-dekat, 2 kanan-dekat, 3 kanan-jauh, 4 kiri-jauh; sisi 1-2 = `lebarM`, sisi 2-3 = `panjangM`. Validasi `galatKalibrasi` (pesan Indonesia): titik di dalam frame (toleransi 0,02), segiempat cembung tidak segaris dan luas > 0,05% frame, 0,3..300 m, homografi bisa dihitung.
- `server/lalin/kalibrasi.ts` (murni): homografi 4 titik (solusi tertutup 8x8, normalisasi Hartley), piksel <-> meter, `jarakMeter`, `penghitungUjungKal`/`ujungAntreanMeterKal`, `bidangKaki` (garis tegak lurus sumbu di BIDANG JALAN, diproyeksikan balik lalu dipotong zona), `kisiBidang`. Keputusan desain (disetujui manajer): cakrawala yang memotong segiempat yang diklik = ditolak; cakrawala di tempat lain hanya membuat titik di atasnya tanpa meter (`null`); "mungkin basi" hanya dari `ukuranAcuan`.
- Definisi ujung antrean/sumbu (disamakan dengan `PengukurAntreanKotak`): sumbu = normal tegak lurus garis berhenti (dalam piksel) ke sisi `dari`; `span` = jarak tegak lurus terjauh sudut zona; titik ujung pita ke-k dari 20 = titik tengah garis berhenti + normal x (k/20) x span; `antreanMeter` = jarak tanah (m) dari titik tengah garis berhenti ke titik itu, k = `HasilAntreanKotak.pita`. Tes membandingkan dengan `PengukurAntreanKotak.indeksPita`.
- PRIORITAS: kamera dengan kalibrasi sah = `antreanMeter` SEMUA kaki dari homografi, `skalaMeter` kaki diabaikan (panel skala per kaki memberi keterangan "tidak dipakai"); tanpa kalibrasi (atau tak sah) perilaku T2/T2b persis. `ambangTingkatMeter` per kaki tetap. PERUBAHAN NILAI: bila kalibrasi diisi, `antreanMeter` berubah dari nilai skala kaki (mis. 4,5 m pada tes) menjadi jarak tanah homografi; perspektif membuat pita jauh bernilai lebih banyak meter. Pesan `penanda` live membawa `kalibrasi` (angka saja, opsional, tanpa ukuranAcuan/URL).
- Pita/garis jarak: dengan kalibrasi, `rencanaKalibrasi` (`app/lib/penanda/pita-kalibrasi.ts`) menggantikan `rencanaMistar` di editor (`GambarMistar`) dan video langsung (`pita-live.ts`); bentuk keluaran sama sehingga gambar dipakai ulang. Warna tingkat dari ambang kaki. Jalur T2b tanpa kalibrasi tidak diubah.
- Editor: `PanelKalibrasi.tsx` (di atas panel Skala meter): tombol "Kalibrasi"/"Ulangi 4 titik" (klik berurutan dengan nomor + petunjuk), titik bisa digeser (seret satu = satu undo), input Lebar/Panjang (koma atau titik), pilihan cepat panjang marka 8 m dan 13 m (bersumber PM 34/2014, berlabel "asumsi, periksa di lokasi"), lebar lajur TANPA angka bawaan, "Hapus kalibrasi" (konfirmasi), Kisi 1 m/10 m, Penggaris, peringatan (jalan datar, empat klik, kamera bergeser, kisi/penggaris tidak membuktikan), tanda "Mungkin basi". Aksi reducer baru `aturKalibrasi` (undo/redo, validasi). Alat kalibrasi dan penggaris hanya aktif di mode edit.
- Video langsung: "Skala belum diisi" kini menghitung kalibrasi ATAU skala kaki >= 2 titik; teks per kaki: "Skala belum diisi: <kaki>. Isi kalibrasi kamera atau skala kaki di editor penanda."
- Galat meter akibat derau klik +-2 px (tes sintetis `tests/lalin/kalibrasi.test.ts`: kamera tinggi 8 m, miring 14 derajat, F=800 px, bingkai 1280x574, persegi acuan 3,5 x 13 m mulai 14 m, 400 percobaan, jalan lurus): median 0,6% / 1,0% / 4,0% dan P95 1,7% (0,17 m) / 2,8% (0,56 m) / 10,4% (5,2 m) untuk jarak 10 / 20 / 50 m. Tanpa derau galat < 1e-5 m. Makin jauh dari persegi acuan makin peka: untuk antrean jauh pakai persegi acuan yang panjang (>= 13 m). Ini sintetis (jalan datar sempurna); galat nyata lebih besar bila jalan tidak datar atau kamera berdistorsi lensa (distorsi lensa tidak dimodelkan).
- Batasan: jalan harus datar; hasil bergantung empat klik; kamera bergeser/zoom membuat meter salah tanpa pemberitahuan (deteksi basi hanya dari ukuran frame acuan); distorsi lensa tidak dikoreksi; kalibrasi yang diedit baru dipakai sesi live berikutnya (`buatLapis` dibuat saat sesi mulai, seperti skala); jalur JPEG cadangan tanpa pita; kisi dan penggaris hanya di mode edit; zona nonkonveks dipotong dengan ujung terjauh per garis (perkiraan seperti T2b).
- Perbaikan review (22 Des): (P1) zona di dekat cakrawala tidak lagi membekukan editor/tile: `pikselKeMeter` memberi null untuk titik > 150 m dari pusat persegi acuan (`BATAS_KALIBRASI.andalM`, juga di atas cakrawala), ujung sumbu dicari dengan bagi-dua (waktu tetap), `rencanaKalibrasi` membatasi `ujungM` <= 200 m dan garis/bagian <= 400; tes sisi jauh 1e-3/1e-5/1e-7 px dari cakrawala selesai < 50 ms. (P2) satu definisi jarak untuk antrean dan pita: sepanjang normal garis berhenti dari titik tengahnya (`jarakMaks` pita = `antreanMeter` pita penuh); sudut zona yang miring tidak lagi memperpanjang pita; tes zona miring: garis pada d = `antreanMeter(k)` melewati titik sumbu pita k. (P3) rasio aspek frame stream beda > 2% dari `ukuranAcuan` kalibrasi = basi: server `antreanMeter` null untuk semua kaki (skala kaki juga tidak dipakai), klien tidak menggambar pita dan menampilkan "Kalibrasi basi" (`penandaEfektif`); pesan `penanda` membawa `ukuranAcuan`. (P4) batas andal 150 m didokumentasikan di panel (peringatan) dan di sini: antrean yang ujungnya melewati batas = null. (P5) `bacaMeter` hanya menerima desimal polos ("1e2", "0x10", tanda, spasi ditolak); isian Lebar/Panjang diterapkan saat kolom kehilangan fokus dan lewat pilihan cepat, perbandingan sebagai angka ("8.0" = 8, tanpa tombol Terapkan palsu), peringatan "belum diterapkan" bila beda atau tak sah; penggaris dan kisi bisa dipakai di mode lihat; kisi melebar sampai zona antrean terjauh (dibatasi 150 m dan 60 garis per arah).
- Tidak diuji: klik/seret/penggaris di kanvas Konva, tampilan ponsel 375 px, video langsung dengan kalibrasi nyata, kalibrasi pada gambar CCTV nyata.
- Verifikasi: tsc 0 galat, biome check bersih pada berkas diubah, tes baru `tests/lalin/kalibrasi.test.ts`, `tests/lalin/kalibrasi-konfig.test.ts`, `tests/penanda-kalibrasi.test.ts`; hasil `bun test tests` penuh dicatat di laporan worker.

### Hasil T1 (17 Des 2026)

Status: kode siap, menunggu uji browser pemilik (keterbacaan marker dan label di tile 4 kamera; agent tidak melihat frame).

- Dua Switch di `pantau-simpang.tsx`, bawaan mati, disimpan lewat `useLocalStorage` Mantine dengan pembaca/penulis murni `uraiSaklar`/`tulisSaklar` (kunci `makuro:pantau-marker`, `makuro:pantau-label`). "Label jenis" nonaktif (dengan tooltip) bila Kotak deteksi mati.
- `TileVideoMse.tsx`: `onPenanda` disimpan di variabel efek, digambar dengan `gambarPenanda` di bawah `translate/scale` contain; label chip digambar setelah kotak. Petunjuk "Belum ada penanda" bila server mengirim penanda null.
- Fungsi murni baru `app/lib/live/label-kotak.ts` (+ `tests/label-kotak.test.ts`): transformasi contain, adaptor, singkatan jenis, `susunLabel` (lebar min 20 px, tersembunyi dilewati, anti tabrakan, maks 40).
- Batasan: jalur JPEG cadangan (`KanvasTile`) belum memakai marker maupun label (butuh `penanda` di `KeadaanTile`); Switch memberi keterangan "Video langsung saja". Lebar chip diperkirakan (5,6 px/huruf), bukan diukur.
- Perbaikan review: tes adaptor diganti (pillarbox, letterbox, skala null, konteks kanvas palsu yang memeriksa hasil `gambarPenanda`), chip memakai alpha kotak, chip dijepit ke y=0, urutan label stabil (lebar lalu id), kanvas dihapus saat tile dijeda, alasan Switch Label nonaktif juga di `description`, tes SSR `TileKamera`.
- Verifikasi: tsc 0 galat, biome bersih, `bun test tests` 1974 lulus, 23 dilewati, 0 gagal.


### Hasil T4 (22 Des 2026)

Status: selesai (kode); belum dilihat di browser maupun video nyata. Cabang `fitur/tingkat-macet-ui`.

A. Lencana tingkat
- `app/lib/simpang/tingkat-ui.ts` (murni): tingkat per kamera dari tile (`frame.hitungan.kaki[].tingkatMacet`, hanya WS live, tanpa DB/migrasi): kaki terberat yang dinilai; frame tile lebih tua dari 10 dtk atau belum ada = `tidak-dinilai` (data basi); alasan Indonesia dari `ALASAN_TIDAK_DINILAI`. Warna: hijau/kuning/oranye/merah, abu untuk tidak dinilai.
- `LencanaTingkat.tsx`: teks + warna + "eksperimental" + alasan. Dipakai di kartu Lampu (`PanelLampuBayangan`, prop `tile`, satu baris per kaki) dan Drawer (`BarisKaki`). Tidak ada di tile.
- Tidak ada indikator macet lama di kartu Lampu/Drawer (sudah dihapus 15 Des), jadi tidak ada yang digantikan. "Pola per jam" (`NAMA_TINGKAT` lama di `api.ts`, butuh data DB) TIDAK diubah: dicatat, menunggu migrasi `antreanMeter` ke DB (lihat Hasil T3).
- Teks panel Mistar diperbaiki menjadi 50 / 150 / 200 m.

B. Pita/zona
- Zona antrean tanpa isian biru: garis tepi tipis `WARNA_TEPI_ZONA` (`kanvas.ts`) di video live, editor, dan legenda. Di editor isian hampir transparan (2%) dipertahankan agar zona tetap bisa diklik/diseret.
- Video live: garis pembagi tiap pita; hanya pita terisi (`dariM < antreanMeter`; `penuhTanpaMeter` = sampai batas andal 150 m, `isiPitaDariKaki`) diwarnai menurut jarak pita (ambang kaki bila ada), alfa 0,35; pita kosong hanya garis. Isian dibuang saat sesi tersambung ulang/putus.
- Kalibrasi: pita digambar sampai min(ambang tertinggi, 150 m andal, 200 m) melewati tepi zona (`garisLuar` di `bidangKaki`, `server/lalin/kalibrasi.ts`: lebar jalan tepi jauh zona diteruskan; hanya gambar, perhitungan antrean tidak berubah). Batas ≤400 garis/≤200 m tetap.
- Label meter jarang: tiap 10 m sampai 50 m lalu tiap 50 m, label yang berdekatan di layar (<14 px) dibuang (`labelMeterTampil`, `labelTanpaTumpang` di `mistar.ts`), di video dan editor.
- Batasan: jalur skala per kaki tanpa kalibrasi (`rencanaMistar`) TIDAK diperpanjang melewati zona (tidak ada perspektif untuk ekstrapolasi); pita editor tetap berwarna per jarak (alfa lebih ringan) sebagai pratinjau ambang karena tidak ada data antrean di editor. Jalur JPEG cadangan tidak memakai pita.
- Verifikasi: tes terarah 97 lulus (`tingkat-ui`, `live-pita`, `penanda-kalibrasi`, `penanda-mistar`, `pantau-komponen-ssr`, `penanda-ssr`, `penanda-skala-ssr`, `pantau-simpang-ssr`) dan `tests/lalin` + `penanda-*` 395 lulus; tsc 0 galat; biome bersih berkas diubah. Suite penuh tidak dijalankan.

Perbaikan review T4 (22 Des 2026):
- Lebar pita di luar zona kini dari potongan zona di 0,9 x `jarakMaks` (`FRAKSI_LEBAR_TEPI`, `server/lalin/kalibrasi.ts`), bukan 0,999, supaya zona segitiga/tepi miring tidak menghasilkan sliver (tes di `tests/penanda-kalibrasi.test.ts`).
- BATASAN (tidak diubah): jalur skala per kaki tanpa kalibrasi (`rencanaMistar`) tidak diperpanjang melewati tepi zona; pemetaan Mistar hanya memotong garis dengan zona dan tidak punya lebar jalan di luar zona, jadi ekstrapolasi tidak murah/aman.
- BATASAN: pita dibatasi batas andal 150 m, sehingga tingkat merah (>= 200 m dengan ambang bawaan) tidak pernah tergambar sebagai pita; merah hanya muncul bila ambang kaki disetel di bawah 150 m. Tingkat macet-parah tetap tampil di lencana (tidak bergantung pada pita).
- Drawer menampilkan bagian "Tingkat macet per kaki" juga saat lampu simulasi tidak aktif; warna tepi zona `#ffd43b`; alfa pita editor dikembalikan ke 0,42/0,22; `dashboard/CLAUDE.md` diperbarui.


Perbaikan tampilan label pita (22 Des 2026, cabang `fitur/label-pita-menempel`): label berpusat di titik tengah garis pita (`jangkarLabel`), tanpa kotak dan tanpa offset ke atas; huruf 9-14 px menurut jarak layar ke garis tetangga (`ukuranHurufPerspektif`); label < 14 px dari label tampil sebelumnya disembunyikan (`rencanaLabelPita`, menggantikan `labelTanpaTumpang`); aturan label jarang tetap. Berlaku di video langsung (`gambarPitaLive`), editor (`GambarMistar`), dan label ukuran kalibrasi (`GambarKalibrasi`). Garis pita kalibrasi sudah garis di bidang jalan (`bidangKaki.garisPada`/`garisLuar`); tes baru memeriksa semuanya sejajar garis berhenti di meter. Jalur skala tanpa kalibrasi (`rencanaMistar`) tetap sejajar di layar (perkiraan, tidak diubah). Pita > 150 m tidak diubah. Belum dilihat di browser/video nyata. Tes: tingkat-ui, penanda-kalibrasi, live-pita, penanda-*, tests/lalin, SSR pantau 407 lulus; tsc 0 galat; biome bersih.


### Hasil fase 1 marka cat jalan (22 Des 2026, cabang `fitur/marka-cat-jalan`)

Status: kode selesai; BELUM dilihat di browser maupun video nyata; perlu penilaian pemilik. Fase 2 (oklusi kendaraan) menyusul, belum dikerjakan.

- `dashboard/app/lib/live/cat-jalan.ts` (murni + gambar lapisan): lebar meter -> persegi di bidang jalan -> piksel lewat `pikselKeMeter`/`meterKePiksel` (kalibrasi), garis masuk dipotong putus-putus dalam meter, grain deterministik sebagai lubang `destination-out`, blur kecil. Lapisan statis di-cache (bitmap per penanda/ukuran video/ukuran kanvas/dpr/contain), kotak dan label tetap dinamis.
- Saklar "Gaya cat jalan" (localStorage `makuro:pantau-cat`, bawaan mati, aktif hanya bila Marker menyala) di `pantau-simpang.tsx`; `TileKamera` -> `TileVideoMse` menerima `cat`. `gambarPenanda` mendapat parameter `tanpaMarka` (panah, area lain, zona keluar tetap). Editor penanda tidak diubah.
- ASUMSI (belum dikonfirmasi pemilik): garis berhenti putih 0,30 m; garis masuk putih 0,20 m, segmen 1,0 m celah 1,0 m; tepi zona kuning 0,12 m; alfa 0,7.
- Cadangan gaya lama bila: tanpa kalibrasi sah, kalibrasi basi, atau SATU titik penanda tanpa meter/piksel (di luar batas andal 150 m dari persegi acuan atau di cakrawala). Semua-atau-tidak: zona yang meluas jauh akan memicu cadangan untuk seluruh video.
- Pita tingkat macet tetap lapisan terpisah di atas cat. Tidak memakai CSS mix-blend-mode. Blur memakai `ctx.filter` (Safari lama tanpa blur: tepi tajam saja).
- Belum diuji: tampilan nyata, beban CPU/GPU rebuild bitmap saat ukuran berubah, perilaku Safari.


### Hasil bug lencana "Data basi" dan zona dari kalibrasi (23 Des 2026, cabang `fitur/zona-dari-kalibrasi`)

Status: kode selesai dan tes terarah lulus; BELUM diuji di browser maupun video nyata.

- Bug A, penyebab: pada tile video MSE `usePakaiSimpang` tidak membuka soket JPEG (`pantau-simpang.tsx`, `videoTile` memberi `frame: null, terakhirMs: null`), sedangkan `tingkatKameraDariTile` memakai `tile[kameraId]` itu. Hitungan (`hitungan.kaki[].tingkatMacet`) di mode MSE hanya tiba lewat pesan `deteksi` ke `TileVideoMse` (`onDeteksi`) dan tidak pernah naik ke induk, jadi selalu `data-basi`. Perbaikan: `TileVideoMse` memanggil `onHitungan` (lewat `OpsiVideoMse`), `pantau-simpang.tsx` menyimpan hitungan terbaru per kamera (maks 1 pembaruan/dtk) dan menimpanya di atas tile JPEG (`tileTingkat`) untuk kartu Lampu dan Drawer. `tingkatKameraDariTile` menerima `SumberTingkat`; alasan server (mis. "skala kosong") dipertahankan.
- Fitur B: `app/lib/penanda/zona-dari-kalibrasi.ts` (murni: `zonaDariKalibrasi`, `pasangZonaKalibrasi`), aksi reducer `zonaDariKalibrasi` (ikut undo/redo), tombol dan isian di `PanelKalibrasi` (konfirmasi Mantine bila mengganti kaki yang ada). Zona di tengah lebar kalibrasi, mulai dari sisi 1-2; panjang bawaan 40 m hanya usulan, maks 150 m. Tanpa perubahan skema.
- Tes: tests/penanda-zona-kalibrasi.test.ts (baru), tingkat-ui, penanda-kalibrasi, penanda-ssr, pantau-komponen-ssr, live-penanda: 85 lulus; `tsc --noEmit` 0 galat; biome bersih berkas diubah.
- Belum diuji: tampilan panel, dialog konfirmasi, hasil zona pada gambar kamera nyata, tile MSE dengan server nyata, zona 40 m pada kalibrasi pendek (bisa ditolak karena cakrawala).
