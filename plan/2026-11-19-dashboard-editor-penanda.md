# Editor penanda dashboard (rincian Tahap 5)

Status: rencana (urutan kerja diubah 20 Nov 2026: editor penanda DULU, lalu hubungkan CCTV; lihat "Keputusan 20 Nov 2026")
Tanggal plan: 2026-11-19
Terakhir diperbarui: 2026-11-20

Rincian dari Tahap 5 di `plan/2026-11-19-ui-dashboard.md` (plan induk). Plan ini TIDAK bergantung pada deteksi, jadi
bisa dikerjakan paralel dengan Tahap 2 dan 3. Belum ada kode yang ditulis.

Tanda tingkat klaim: `[dibaca: berkas]` = terbaca langsung dari berkas proyek. `[perkiraan]` = pengetahuan penulis
(batas Januari 2026), belum dicek. WebFetch/WebSearch tidak dipakai, jadi versi paket eksternal (react-konva, konva)
semuanya `[perkiraan]` sampai sub-tahap E0.

## Tujuan

Admin bisa menggambar dan mengatur penanda per kamera langsung di atas gambar (frame acuan), menyimpannya sebagai
versi baru, dan melihat riwayat serta mengembalikan versi lama. Hasilnya adalah konfigurasi penanda yang setara dengan
`asset/config.json` (garis, zona, titik sisi asal) supaya nanti bisa dipakai pekerja deteksi (Tahap 3) tanpa
mengubah bentuk datanya.

Yang TIDAK dikerjakan di plan ini:

- Deteksi YOLO, pelacak, penghitungan, antrean (Tahap 2 dan 3). Lapis kotak deteksi hanya disiapkan (komponen kosong).
- Video HLS nyata atau pemutar (Tahap 4). Editor memakai SATU gambar diam, bukan video.
- Lampu lalu lintas / SUMO. `asset/` dan `sumo/` tidak diubah (hanya dibaca untuk acuan format).
- Mengedit lingkaran privasi dan parameter antrean (`parameter`, `privasi`). Keduanya dibawa apa adanya saat simpan
(lingkaran privasi digambar sebagai penanda baca-saja di kanvas).
- Mengganti halaman daftar kamera / halaman kamera yang masih data contoh (Tahap 4). Hanya `penanda.tsx` yang menjadi
nyata.

## Keputusan hasil diskusi

Dari permintaan pengguna (19 Nov 2026), diterima sebagai keputusan:

1. Menggambar di atas video/frame yang dijeda; dua lapis kanvas: penanda (react-konva, hanya klien) dan kotak
 deteksi (kanvas biasa, hanya disiapkan).
2. Jenis penanda per kaki simpang: zona antrean (poligon); garis berhenti = keluar antrean (garis + titik sisi asal +
 panah arah); garis masuk antrean di tepi atas zona; zona pembanding "area lain"; opsional zona jalan keluar.
3. Setelah digambar bisa digeser: seret titik; seret tepi memindahkan seluruh penanda (zona hanya lewat tepi); tambah
 titik di tengah sisi; ubah nama; hapus (dengan confirm Mantine); undo/redo untuk semua perubahan.
4. Validasi sama saat menggambar dan menggeser; bila gagal, kembali ke posisi sebelumnya + notifikasi.
5. Koordinat dinormalisasi 0..1. Mode kunci (tidak bisa tergeser) terpisah dari mode edit yang punya tombol Simpan.

Keputusan teknis (diputuskan penulis plan, dengan alasan):


| #   | Keputusan                                                                                                                                                                                                                                       | Alasan                                                                                                                                                                                                                                                                                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | Versi bersifat tambah-saja (append-only). Versi aktif = nomor terbesar. Rollback = membuat versi BARU berisi salinan versi lama (`dariVersi` dicatat).                                                                                          | Tidak ada penunjuk "aktif" yang bisa tidak sinkron; riwayat tidak pernah hilang; rollback ikut tercatat di audit.                                                                                                                                                                            |
| T2  | Simpan memakai penguncian optimis: klien kirim `versiDasar`; bila server sudah punya versi lebih baru, jawab 409 `VERSI_BENTROK`.                                                                                                               | Dua admin tidak diam-diam saling menimpa.                                                                                                                                                                                                                                                    |
| T3  | Satu modul murni (tanpa API Node/Bun, tanpa React) di `dashboard/server/lalin/penanda/` dipakai klien (lewat alias `@server/...`, pola sama dengan `@server/guard`) dan server. Reducer undo/redo di `dashboard/app/lib/penanda/` (juga murni). | Validasi sama persis di dua tempat dan bisa diuji `bun test`. Folder `server/lalin/` sesuai usulan plan induk.                                                                                                                                                                               |
| T4  | Koordinat disimpan sebagai angka desimal penuh (tidak dibulatkan saat simpan). Piksel dihitung dengan pembulatan setengah-ke-genap (`bulatGenap`), sama dengan `round()` Python.                                                                | `Math.round` membulatkan .5 ke atas, Python ke genap; beda bisa menggeser piksel. Untuk piksel bulat, `px / lebar * lebar` jatuh dalam 1 ulp dari bilangan bulat, jadi bolak-balik tepat. Arah sebaliknya (normalisasi -&gt; piksel -&gt; normalisasi) memang tidak dijamin dan TIDAK diuji. |
| T5  | Kaki WAJIB lengkap saat simpan (punya zona antrean dan garis berhenti). Saat menggambar, draf boleh belum lengkap. Tidak ada draf di server.                                                                                                    | Python butuh keduanya untuk menghitung. Draf lokal (localStorage) hanya kemudahan opsional di E7.                                                                                                                                                                                            |
| T6  | `panah` dihapus dari model: arahnya turunan dari titik `dari` (panah digambar dari tengah garis menjauhi sisi `dari`).                                                                                                                          | Satu sumber kebenaran; menghindari panah dan `dari` yang bertentangan.                                                                                                                                                                                                                       |
| T7  | Gambar acuan disimpan sebagai berkas di `dashboard/storage/frame/<kameraId>/<idFrame>.jpg`, bukan blob di SQLite. Tabel hanya menyimpan metadata + sha256.                                                                                      | Basis data tetap kecil; `storage/` sudah di `.gitignore` `[dibaca: plan induk, bagian Hasil]`.                                                                                                                                                                                               |
| T8  | State editor memakai `useReducer` dengan reducer murni, bukan Zustand.                                                                                                                                                                          | Satu halaman, satu pemilik state; paling mudah diuji.                                                                                                                                                                                                                                        |
| T9  | Di layar kecil (di bawah breakpoint `sm`) editor dibuat BACA-SAJA (mode kunci, tombol Edit nonaktif dengan alasan). Tablet ke atas boleh edit.                                                                                                  | Menggambar presisi di ponsel tidak layak; CLAUDE.md dashboard hanya mewajibkan "tidak rusak di mobile".                                                                                                                                                                                      |
| T10 | Panel properti punya kolom angka (X, Y dalam piksel acuan) untuk tiap titik.                                                                                                                                                                    | Aksesibilitas (kanvas tidak bisa dibaca pembaca layar), presisi, dan mudah diuji tanpa kanvas.                                                                                                                                                                                               |
| T11 | Ekspor ke `config.json` mengabaikan `zonaKeluar` (Python tidak mengenalnya). Kolom tambahan `kaki`/`peran` ditulis pada garis dan zona untuk menjaga pengelompokan.                                                                             | Python membaca kunci dengan `["..."]` / `.get()` (`asset/yolo_traffic.py` baris 121, 483-530 `[dibaca: berkas]`), jadi kunci tambahan seperti `catatan` yang sudah ada diperkirakan tidak masalah. Dicek di E2 (baca-saja, tanpa menjalankan Python bila bisa).                              |


## Keputusan 20 Nov 2026 (versi terbaru; menggantikan urutan lama bila bertentangan)

Urutan baru: BANGUN EDITOR PENANDA DULU, lalu hubungkan CCTV ke UI. Pekerja deteksi (3d) dan uji kesetaraan (3e) tetap
di rencana tetapi DITUNDA atas keputusan pengguna. Spike 2c sudah GO (448x960, Bun worker thread, 12 thread; satu
kamera 6-9 FPS). Tiap langkah berhenti, lalu worker memberi cara membukanya. Label pengguna dan padanannya di plan ini:

| Label | Isi | Padanan |
| ----- | --- | ------- |
| E1 (pengguna) | Penanda per kaki di editor: zona antrean (poligon), garis berhenti (= keluar antrean), garis masuk antrean. Gambar dan geser (seret titik; seret tepi memindahkan seluruh penanda; zona hanya lewat tepinya), titik dijepit ke dalam frame, validasi (zona tidak bersilangan; titik sisi asal tidak terlalu dekat garis; gagal -> kembali + pesan), undo/redo, ubah nama, tambah titik di tengah sisi, hapus, mode edit terpisah dari mode lihat, tombol Simpan, catatan opsional 200 karakter, riwayat versi dengan nama pengguna dan waktu. Koordinat 0..1. Gambar acuan dari klip uji (`asset/clip_60s.mp4`, satu frame lewat ffmpeg). | E0-E4 (logika murni, validasi, reducer, tabel + endpoint + audit) + E6/E7 (kanvas + halaman) |
| E1b | Zona pembanding "area lain" (`zonaLain`) dan zona jalan keluar: opsional di model; UI-nya dibangun sesudah tiga penanda inti. | tambahan E6/E7 |
| K1 | Hubungkan CCTV: daftar kamera dari `dashboard/storage/cctv-pilihan.json` dengan status hidup/mati, dan satu gambar diam (snapshot) dari kamera yang dipilih pengguna, dengan area privasi diburamkan bila kamera itu punya `privasi` (pengguna: kemungkinan tidak ada karena jalan raya; tanpa area berarti tidak ada blur). | sebagian E5 + bagian dari 2b/2b-2 plan deteksi |
| E2 (pengguna) | Editor memakai snapshot kamera live sebagai gambar acuan; penanda disimpan untuk kamera itu (bukan kamera lain). | E6/E7 + E5 |
| K2 | Tampilan live (kotak deteksi, jumlah per kelas, antrean, hitungan masuk/keluar bila penanda kamera itu ada, tombol cepat kembali ke mode rekaman). Rincian dan ketergantungan: plan deteksi. | di luar plan ini |

Catatan penting:

- Model selaras `dashboard/server/lalin/konfig.ts` (`kaki[]`, `garisLain`, `zonaLain`). Nama `zonaPembanding` diganti
  `zonaLain` (bagian "Model data" dan tabel E1/E5 sudah dirapikan).
- Penanda yang digambar pada klip uji TIDAK berlaku untuk kamera CCTV mana pun; tiap kamera CCTV butuh penanda sendiri.
- Wajah/plat bisa tampak di frame CCTV. Gambar acuan hanya terlihat super-admin dan disimpan lokal di
  `dashboard/storage/frame/` (tidak ikut git).

Keputusan editor:

1. Hanya super-admin yang boleh menambah atau menghapus admin (masuk task peran). Editor dan endpoint penanda hanya
   super-admin; user hanya melihat video; admin melihat video dan menambah user biasa.
2. Area privasi diburamkan otomatis pada gambar acuan yang disimpan BILA kamera punya area privasi.
3. Salin penanda antar kamera boleh sebagai titik awal, dengan peringatan "Periksa dan sesuaikan".

Izin pemakaian siaran CCTV: lihat bagian "Izin pemakaian siaran CCTV" di `plan/2026-11-19-dashboard-deteksi.md`
(hanya baca; tanpa menyimpan video; alamat tidak sampai ke browser; satu kamera aktif pada satu waktu). Snapshot untuk
gambar acuan mengikuti batasan itu.

## Model data

Berkas: `dashboard/server/lalin/penanda/model.ts` (dibuat pertama, dibekukan sebelum sub-tahap lain mulai; lihat E1).
Menyempurnakan usulan di plan induk (bagian "Model data penanda").

```ts
export type Titik = readonly [number, number];            // 0..1, relatif ukuranAcuan

export interface Garis {
  id: string; nama: string;
  a: Titik; b: Titik;                                     // ujung garis
  dari: Titik;                                            // titik sisi asal ("from" di Python)
}
export interface Zona { id: string; nama: string; titik: Titik[] }   // poligon, >= 3 titik

export interface Kaki {
  id: string; nama: string;
  zonaAntrean: Zona;
  garisBerhenti: Garis;           // = keluar antrean; dari = sisi antrean
  garisMasuk?: Garis;             // = masuk antrean; dari = sisi LUAR zona; dekat tepi atas zona
  zonaKeluar?: Zona;              // opsional, jalan keluar
}
// Diselaraskan 20 Nov 2026 dengan `dashboard/server/lalin/konfig.ts`: "area lain" BUKAN per kaki; ada di tingkat
// KonfigKamera sebagai `zonaLain: Zona[]` (zona pembanding) dan `garisLain: Garis[]` (garis yang bukan garis henti),
// plus `catatan?` opsional. Nama lama `zonaPembanding` diganti `zonaLain`.

export interface KonfigKamera {
  skema: 1;                       // untuk migrasi bentuk di masa depan
  kameraId: string;
  ukuranAcuan: { lebar: number; tinggi: number };   // piksel, mis. 1280 x 574
  kaki: Kaki[];                   // 1..8
  garisLain: Garis[];             // garis non-henti (selaras konfig.ts)
  zonaLain: Zona[];               // "area lain" / zona pembanding (selaras konfig.ts)
  catatan?: string;               // opsional
  privasi: { lingkaranWajah: { pusat: Titik; jari2: number }[] };  // jari2 relatif lebar; dibawa apa adanya
  parameter: Record<string, unknown>;  // parameter antrean/menunggu; dibawa apa adanya (bentuk final: Tahap 3)
}
```

- Nomor versi, penulis, waktu, dan catatan BUKAN bagian `KonfigKamera`; itu metadata baris versi di basis data.
- Draf editor: tipe `KakiDraf` (semua bagian `zonaAntrean`/`garisBerhenti` boleh `null`), hanya di klien.
- ID: `crypto.randomUUID()` dipendekkan (mis. 8 karakter heksa dengan awalan `k-`, `z-`, `g-`), unik dalam satu konfigurasi.
- Batas: maks 8 kaki, maks 64 titik per zona, nama 1..60 karakter, JSON maks 64 KB (tolak di server).

### Dampak dari hasil gelombang 1 (19 Nov 2026)

Menurut laporan worker (belum semua diverifikasi ulang orkestrator):

- Implementasi `KonfigKamera` di `dashboard/server/lalin/konfig.ts` memakai `kaki[]` ditambah `garisLain` dan `zonaLain`
  serta `catatan` opsional. `zonaPembanding` TIDAK dipakai ("area lain" masuk `zonaLain`). Model di atas SUDAH
  diselaraskan dengan `konfig.ts` (20 Nov 2026): E1 memakai tipe yang sudah ada, bukan membuat tipe baru.
- `bulatGenap` sudah ada di modul itu; round-trip `config.json` sudah terbukti sama persis.
- Editor harus menjepit titik ke 0..lebar-1 dan 0..tinggi-1, karena `fillPoly` menyimpang untuk titik di luar frame.
- Keputusan pengguna terbaru yang belum tercermin di model di atas: satu kamera = satu kaki simpang (simpang
  mengelompokkan beberapa kamera; perlu id simpang + arah); editor dan endpoint penanda khusus super-admin; frame acuan
  dari HLS nyata (butuh ffmpeg dan sumber 2b; disimpan lokal `storage/frame`, hanya terlihat super-admin).
- Belum diputuskan: apakah admin boleh menambah admin, blur wajah/plat, dan tombol "salin penanda dari kamera lain"
  (jawaban P3: tiap kamera baru butuh penanda sendiri).

### Konversi dengan `asset/config.json`

Berkas: `dashboard/server/lalin/penanda/konversi-config.ts`. Format Python (`lines`: name, a, b, from; `zones`: name,
points, garis_henti; `privasi.lingkaran_wajah`; `margin_abu_px`) `[dibaca: asset/config.json]`.

- `dariConfigPython(cfg, ukuran) -> KonfigKamera`: piksel dibagi lebar/tinggi.
  - Zona ber-`garis_henti` -&gt; `zonaAntrean` satu kaki; garis bernama itu -&gt; `garisBerhenti`. Nama kaki = nama garis
  ("timur"). Zona tanpa `garis_henti` -&gt; `zonaLain` (tingkat konfigurasi, bukan per kaki; bila banyak kaki, pakai kolom
  `kaki` jika ada, kalau tidak jadi galat impor yang jelas). Garis lain berperan "masuk" bila punya `peran: "masuk"`.
  - Config bawaan hanya punya 1 garis dan 2 zona, jadi hasilnya 1 kaki: antrean timur + garis timur + area lain.
- `keConfigPython(konfig) -> cfg`: kebalikan, dengan `piksel = bulatGenap(nilai * ukuran)` per sumbu.
  - Zona antrean memakai `garis_henti` = nama garis berhenti kakinya; garis masuk jadi baris `lines` tambahan
  bernama `"<nama kaki> masuk"` dengan `peran: "masuk"`; `zonaKeluar` tidak diekspor (T11).
  - `margin_abu_px`, `privasi` dibawa/dikonversi; kunci `catatan` dipertahankan bila ada saat impor.
- Aturan uji bolak-balik: `keConfigPython(dariConfigPython(c, u), u)` harus menghasilkan semua koordinat piksel SAMA
PERSIS dengan `c` (garis a/b/from, semua titik zona, pusat dan jari-jari privasi, margin) untuk
`asset/config.json` (1280x574). Urutan titik dan nama dipertahankan.
- Fungsi `bulatGenap(x)`: bila `x` tepat di tengah dua bilangan bulat, pilih yang genap; selain itu `Math.round`.

## Geometri dan validasi (sama di klien dan server)

Berkas: `dashboard/server/lalin/penanda/geometri.ts` dan `validasi.ts`. Semua jarak dihitung dalam PIKSEL ACUAN
(normalisasi dikalikan `ukuranAcuan`), supaya tidak melar karena rasio 1280x574. Konstanta ada di satu objek
`BATAS` (mudah disetel), nilai awal `[usulan, disetel saat uji dengan config.json]`:


| Aturan                                                                                                                                                                           | Jenis                     | Nilai awal     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | -------------- |
| Koordinat terhingga dan di dalam 0..1                                                                                                                                            | galat                     | -              |
| Zona: 3..64 titik, tidak ada dua titik berurutan lebih dekat dari `JARAK_MIN_TITIK`                                                                                              | galat                     | 6 px           |
| Zona tidak bersilangan sendiri (uji potong antar-sisi tak bersebelahan; sisi segaris yang saling menimpa dihitung bersilangan)                                                   | galat                     | -              |
| Luas zona minimal                                                                                                                                                                | galat                     | 400 px kuadrat |
| Garis: panjang minimal                                                                                                                                                           | galat                     | 20 px          |
| Titik `dari`: jarak tegak lurus ke garis (diperpanjang) minimal; tidak boleh tepat di garis (Python: `side() == 0` ditunda)                                                      | galat                     | 15 px          |
| Zona antrean dan zona pembanding satu kaki tidak boleh tumpang tindih (sisi berpotongan atau satu titik di dalam yang lain). `asset/config.json` memberi jarak 2 px; harus LOLOS | galat                     | -              |
| Nama tidak kosong, maks 60 karakter, unik per kaki jenis yang sama; ID unik                                                                                                      | galat                     | -              |
| Kaki lengkap saat simpan (zona antrean + garis berhenti)                                                                                                                         | galat (hanya saat simpan) | -              |
| `dari` garis berhenti berada di sisi yang sama dengan pusat zona antrean                                                                                                         | peringatan                | -              |
| Garis masuk dekat tepi atas zona antrean; garis berhenti menyentuh/memotong zona                                                                                                 | peringatan                | -              |
| Zona antar kaki berbeda tumpang tindih                                                                                                                                           | peringatan                | -              |


Keluaran: `{ galat: Masalah[], peringatan: Masalah[] }`, tiap `Masalah` punya `kode`, `pesan` (Indonesia, jelas),
dan `rujukan` (id penanda/indeks titik) agar UI bisa menyorot. Peringatan tidak menahan simpan.

Perilaku gagal saat menggeser/menggambar: reducer menolak perubahan (state tetap yang lama = "kembali ke posisi
sebelumnya"), UI menampilkan notifikasi Mantine berisi `pesan` galat pertama. Selama seretan berlangsung, validasi
ringan dijalankan tiap gerak untuk mewarnai merah (pratinjau); keputusan akhir diambil saat lepas (`dragend`).

## Skema SQLite (Drizzle) dan endpoint

Skema saat ini: `dashboard/server/db/schema.app.ts` memakai `sqliteTable` + `bun:sqlite`, migrasi di
`server/db/migrations` `[dibaca: berkas, schema.app.ts]`. Tabel kamera dan penanda BELUM ada (plan induk, bagian Hasil).

Tabel baru (menambah ke `schema.app.ts`, migrasi dibuat `drizzle-kit generate`):

- `kamera`: `id` (teks, PK, mis. `cam-timur`), `nama`, `lebar_acuan`, `tinggi_acuan`, `frame_acuan_id` (nullable),
`dibuat_pada`, `diubah_pada`. Seed lewat migrasi: satu baris `cam-timur` (1280x574, nama dari
`app/lib/mock-kamera.ts`). Catatan koordinasi: Tahap 4 nantinya memperluas tabel ini (sumber HLS, dll.); siapa pun
yang lebih dulu hanya membuat kolom minimal di atas.
- `penanda_versi`: `id` (UUID), `kamera_id` (FK, cascade), `nomor` (integer; unik bersama `kamera_id`), `konfig`
(JSON teks), `ditulis_oleh` (id pengguna), `ditulis_email`, `dibuat_pada`, `catatan` (nullable, maks 200),
`dari_versi` (nullable; terisi untuk rollback), `frame_acuan_id` (nullable, FK).
- `frame_acuan`: `id` (UUID), `kamera_id` (FK), `lebar`, `tinggi`, `mime`, `berkas` (jalur relatif di `storage/`),
`sha256`, `sumber` (`klip` | `unggah` | `hls`), `dibuat_oleh`, `dibuat_pada`.

Endpoint di `dashboard/server/api/app.ts` (atau berkas rute terpisah yang didaftarkan di sana bila terlalu panjang),
prefix `/api/app`; otomatis 401 tanpa sesi. SEMUA khusus admin: peran `user` (viewer) mendapat 403
`{ error, code: 'FORBIDDEN' }`. Bentuk galat `{ error, code, status, requestId }` (handler mengisi `error` dan `code`,
plugin galat makuro menambah `status` dan `requestId`; tes memeriksa keempat kolom).


| Metode dan jalur                       | Fungsi                                                                                                                               | Galat khas                                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `GET /kamera/:id/penanda`              | Versi aktif: `{ nomor, konfig, ditulisOleh, dibuatPada, catatan, frameAcuan }`; bila belum ada versi: `{ nomor: 0, konfig: kosong }` | 404 `KAMERA_TIDAK_ADA`                                                                             |
| `PUT /kamera/:id/penanda`              | Simpan = versi baru. Body `{ konfig, versiDasar, catatan? }`                                                                         | 400 `PENANDA_TIDAK_VALID` (berisi daftar masalah), 409 `VERSI_BENTROK`, 413 `KONFIG_TERLALU_BESAR` |
| `GET /kamera/:id/penanda/riwayat`      | Daftar `{ nomor, ditulisOleh, dibuatPada, catatan, dariVersi, ringkasan }` (terbaru dulu, maks 100)                                  | -                                                                                                  |
| `GET /kamera/:id/penanda/versi/:nomor` | Isi satu versi (untuk pratinjau)                                                                                                     | 404 `VERSI_TIDAK_ADA`                                                                              |
| `POST /kamera/:id/penanda/rollback`    | Body `{ nomor }`; membuat versi baru = salinan                                                                                       | 404 `VERSI_TIDAK_ADA`, 409 `VERSI_BENTROK`                                                         |
| `GET /kamera/:id/frame`                | Gambar acuan (JPEG) dari berkas; jalur sama dengan yang dirujuk plan induk                                                           | 404 `FRAME_TIDAK_ADA`                                                                              |


- Server memvalidasi ulang dengan modul murni yang sama (jangan percaya klien) dan menolak simpan bila ada galat.
- Penomoran versi dan cek `versiDasar` dalam satu transaksi SQLite.
- Audit: tambah `AUDIT_ACTIONS.PENANDA_SIMPAN = 'penanda.simpan'` dan `PENANDA_ROLLBACK = 'penanda.rollback'`, serta
`'kamera'` di `AuditTargetType` (`server/audit.ts` `[dibaca: berkas]`). `meta`: nomor versi, `dariVersi`, jumlah kaki.
Konfigurasi penuh TIDAK dimasukkan ke log audit.
- Cek `server/api-keys/scopes.ts` dan tes pemetaan scope sesuai aturan `dashboard/CLAUDE.md`. Fitur API key dimatikan,
tetapi pemetaan jalur baru tetap harus konsisten (dikerjakan bila tes pemetaan masih aktif; bila tesnya ada di
`tes-dimatikan/`, catat saja).

## Sumber gambar acuan

Tanpa deteksi dan tanpa CCTV nyata, editor butuh satu gambar diam. Opsi:

- A. **Frame JPEG dari `asset\clip_60s.mp4` lewat ffmpeg sekali** (skrip `dashboard/tools/ekstrak-frame.ts` atau
perintah terdokumentasi), dengan blur kotak menutupi lingkaran `privasi` dari `asset/config.json` (pusat
(1066,76), jari-jari 80 px; kotak yang menutupinya, dipotong ke batas gambar). Hasil disimpan sebagai
`frame_acuan` bersumber `klip`. Video tidak disimpan di dashboard. (Usulan.)
- B. **Unggah gambar oleh admin** (`POST /kamera/:id/frame`, multipart). Perlu cek tipe dari magic bytes (bukan
`Content-Type`), batas ukuran (mis. 3 MB) dan dimensi, hanya JPEG/PNG. Tidak ada blur otomatis: privasi jadi
tanggung jawab admin dan metadata EXIF tidak dibuang (tanpa pustaka gambar).
- C. **Frame dari HLS nyata** (`sumber = hls`): menunggu Tahap 2/4; bentuk tabel sudah siap.

Usulan: A untuk MVP (E5). B hanya bila pengguna menjawab perlu (Pertanyaan 5), C ditunda. Kamera `cam-timur` memakai
ukuran acuan 1280x574, sama dengan `videoCoba.mp4`. Catatan: pemilihan frame dilakukan dengan memeriksa paling banyak
3 gambar kecil (CLAUDE.md); bagian uji `videoCoba.mp4` (880,8-1258,2 detik) tidak dipakai. Ketersediaan ffmpeg di
mesin ini belum diperiksa.

Privasi: gambar acuan bisa memuat wajah dan plat nomor. Mitigasi di plan ini: wajah di area `privasi` diburamkan saat
ekstraksi (A); plat tidak diburamkan (sama dengan keputusan bawaan plan induk, Pertanyaan 15); gambar hanya
dilayani ke admin lewat guard; satu gambar per kamera (bukan video); email penulis ada di tabel versi dan audit
(data pribadi: akses dibatasi admin). Frame yang dirujuk versi lama tidak dihapus (agar rollback utuh).

## Rencana UI

Berkas: `dashboard/app/routes/app/penanda.tsx` (diganti dari kerangka) dan komponen baru di
`dashboard/app/components/penanda/`. Mengikuti aturan makuro: Mantine untuk semua kontrol, `meta()` bertitle
`Editor Penanda — Traffic Light` (sudah ada), `requireAnyRole(admin, super-admin)` di loader (sudah ada), loader +
`toJson` + react-query `initialData` untuk data (pola halaman konsol), teks UI Indonesia.

Tata letak (desktop, md ke atas):

```
Judul + Select kamera + lencana "Versi 3 · oleh x · 19 Nov 14:02"          [Kunci | Edit]
Toolbar:  [Pilih] [Zona antrean] [Garis berhenti] [Garis masuk] [Zona pembanding] [Zona keluar] | [Undo] [Redo] | [Batal] [Simpan]
+-------------------------------------------+  +-----------------------------+
| Kanvas (frame acuan + penanda)            |  | Tab: Penanda | Properti | Riwayat |
| rasio mengikuti ukuranAcuan               |  | daftar per kaki, pilih/hapus |
+-------------------------------------------+  | nama, X/Y tiap titik, kaki   |
Peringatan/galat validasi (daftar, klik = sorot)  | riwayat versi + Pratinjau/Kembalikan |
```

- Mode kunci (bawaan saat halaman dibuka): penanda hanya tampil dan dipilih; tidak ada seret; toolbar gambar dan
Simpan nonaktif. Tombol "Edit penanda" masuk mode edit. Keluar mode edit dengan perubahan belum disimpan -&gt; confirm
Mantine ("Perubahan belum disimpan akan dibuang"). Pindah halaman/kamera/tutup tab dengan perubahan -&gt; penjaga
navigasi (`useBlocker` React Router `[perkiraan]` + `beforeunload`) memakai confirm yang sama.
- Simpan: tombol `loading`, kolom catatan opsional (modal kecil), sukses -&gt; notifikasi + versi baru tampil; 409 -&gt;
notifikasi "Ada versi lebih baru (oleh ...). Muat ulang dulu" dengan tombol muat ulang (perubahan lokal tidak ditimpa
diam-diam); 400 -&gt; daftar masalah dari server ditampilkan.
- Menggambar: klik per titik; selesai dengan klik titik pertama / dobel klik / tombol Enter; Esc membatalkan. Garis:
klik titik a, klik titik b, lalu klik titik `dari` (tampil panah arah). Tiap gambar baru ditempel ke kaki terpilih
(atau membuat kaki baru bila belum ada); bila jenis itu sudah ada di kaki, tanya ganti (confirm).
- Mengedit: pegangan titik (lingkaran, area sentuh diperbesar), tepi bisa diseret untuk memindahkan seluruh
penanda (garis: a, b, dan `dari` ikut; zona: hanya lewat tepi, isi zona tidak menggeser agar klik di dalam tidak
tergeser tak sengaja), pegangan "+" di tengah sisi menambah titik, titik zona dihapus lewat tombol/Delete
(minimal 3 titik tersisa), penanda dihapus lewat tombol + confirm Mantine ("Zona antrean timur akan dihapus dari
konfigurasi. Anda masih bisa Undo sebelum menyimpan."). Ganti nama lewat panel properti (Undo ikut).
- Undo/redo: tombol dan Ctrl+Z / Ctrl+Shift+Z (atau Ctrl+Y). Satu seretan = satu langkah (digabung saat lepas). Batas
100 langkah. Mencakup gambar, geser, tambah/hapus titik, ubah nama, hapus. Simpan tidak menghapus riwayat undo;
setelah simpan, "belum disimpan" dihitung dari konfigurasi yang terakhir disimpan.
- Lapis (z-order, bawah ke atas): (1) gambar frame (elemen gambar biasa); (2) `KanvasKotak` = kanvas HTML biasa,
disiapkan sebagai komponen dengan props `kotak?: Kotak[]` yang belum dipakai (tidak menerima data di plan ini);
(3) `Stage` react-konva transparan yang menangani penunjuk. Ukuran Stage mengikuti lebar wadah lewat
`ResizeObserver`; skala = lebar wadah / `ukuranAcuan.lebar`. Koordinat normalisasi tidak terpengaruh skala.
- SSR: react-konva butuh `window`. Komponen kanvas dimuat dengan `import()` / `React.lazy` hanya setelah mount
(`useEffect` menyalakan bendera klien); server dan hidrasi awal merender kerangka (skeleton Mantine) berukuran sama
agar tidak melompat. Impor `konva`/`react-konva` tidak boleh ada di modul yang ikut paket SSR. Kemungkinan perlu
`ssr.external`/`noExternal` di konfigurasi Vite bila build SSR mengeluh (`konva` di sisi Node dapat mencari paket
`canvas`) `[perkiraan]`; diputuskan di E0 dengan `bun run build`.
- Mobile (T9): di bawah `sm`, halaman tampil baca-saja: kanvas lebar penuh (rasio dijaga), daftar penanda dan
riwayat dalam akordeon/tab di bawah kanvas, tombol "Edit penanda" nonaktif dengan teks "Editor memerlukan layar
lebih lebar" (Tooltip/teks, bukan hanya warna). Header halaman memakai `wrap="wrap"`, padding
`p={{ base: 'sm', md: 'md' }}`, tidak ada lebar tetap melebihi 375 px, tabel riwayat memakai kartu di mobile.
- Aksesibilitas dasar: tiap tombol toolbar punya `aria-label` Indonesia dan Tooltip; fokus terlihat; semua
operasi penting punya jalur non-kanvas (daftar penanda + panel properti dengan kolom X/Y, tombol hapus, Undo/Redo
bisa dengan papan ketik); jenis penanda dibedakan bentuk garis (putus-putus vs penuh) dan label teks di kanvas,
tidak hanya warna; status berubah diumumkan lewat `aria-live` (area teks tersembunyi). Kanvas sendiri diberi
`role="img"` + deskripsi ringkas ("Frame acuan dengan N kaki"). Pembaca layar penuh untuk kanvas tidak dijanjikan.
- Empty state: kamera belum punya versi -&gt; "Belum ada penanda untuk kamera ini" + tombol "Mulai menggambar" (masuk
mode edit); frame acuan belum ada -&gt; pesan jelas + (admin) petunjuk cara membuatnya; riwayat kosong -&gt; pesan.
- Loading: skeleton saat kanvas dimuat malas; semua tombol async (`Simpan`, `Kembalikan`, `Muat ulang`) punya
`loading`; pesan galat jaringan actionable ("Gagal menyimpan. Coba lagi.").
- Rollback di UI: tab Riwayat, tiap baris punya "Pratinjau" (menampilkan versi itu di kanvas, mode kunci dan
spanduk "Pratinjau versi N") dan "Kembalikan versi ini" (confirm Mantine: "Dibuat versi baru yang sama dengan
versi N"). Bergantung jawaban Pertanyaan 4.

## Sub-tahap implementasi (bisa diserahkan ke worker terpisah)

Semua perkiraan KASAR, satuan hari kerja worker AI termasuk uji, belum termasuk menunggu tinjauan pengguna.


| Sub-tahap                            | Isi                                                                                                                                                                                                                                | Perkiraan | Bisa paralel dengan                                                                                         |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------- |
| **E0** Spike dependensi              | `bun add react-konva konva` (dan `@types` bila perlu); halaman uji kecil yang memuat Stage setelah mount; `bun run build` + `typecheck` lulus; putuskan konfigurasi SSR; catat versi terpasang                                     | 0,5-1     | E1 (mulai bersamaan), lalu E2-E5                                                                            |
| **E1** Kontrak tipe (memakai `konfig.ts`: `kaki[]`, `garisLain`, `zonaLain`) | `model.ts`, tipe `Masalah`, `BATAS`, tipe draf, ukuran/ID, fixture `tests/fixtures/config-timur.json` (salinan `asset/config.json`, hanya dibaca). Dibekukan sebelum E2-E5 dimulai                                                 | 0,5       | E0                                                                                                          |
| **E2** Geometri, validasi, konversi  | `geometri.ts`, `validasi.ts`, `konversi-config.ts`, `bulatGenap`; tes (lihat Cara verifikasi)                                                                                                                                      | 1,5-2,5   | E3, E4, E5                                                                                                  |
| **E3** Reducer editor                | `app/lib/penanda/reducer.ts` + aksi (gambar, geser, titik, nama, hapus, undo, redo, simpan-ditandai, batal); memanggil `validasi` untuk menolak perubahan; tes                                                                     | 1-1,5     | E2, E4, E5 (memakai validasi nyata setelah E2 selesai; sebelum itu `valid()` tiruan)                        |
| **E4** Basis data + endpoint + audit | tabel, migrasi (HANYA worker ini yang menjalankan `drizzle-kit generate`), endpoint, audit, tes API + otorisasi; integrasi validasi E2 di akhir                                                                                    | 2-3       | E2, E3, E5                                                                                                  |
| **E5** Frame acuan (20 Nov: sebagian dikerjakan lewat K1 = snapshot kamera terpilih + blur bila `privasi` ada) | ekstraksi frame (opsi A) + blur privasi, simpan berkas + baris `frame_acuan`, `GET /kamera/:id/frame`; (opsional B) unggah                                                                                                         | 0,5-1,5   | E2, E3, E4 (berbagi berkas rute `app.ts` dengan E4: koordinasikan, atau E5 menaruh rute di berkas terpisah) |
| **E6** Kanvas                        | komponen `KanvasPenanda` (react-konva), `KanvasKotak` kosong, pegangan, seret, tambah titik, alat gambar, skala/ukuran, pesan galat dari reducer; dengan data dari adaptor tiruan                                                  | 3-5       | E4, E5 (setelah E0, E1, E2, E3 selesai)                                                                     |
| **E7** Halaman dan integrasi         | `penanda.tsx` nyata: toolbar, daftar, properti, riwayat, Simpan/Batal/Undo/Redo, mode kunci/edit, penjaga navigasi, confirm, notifikasi, loading/empty state, mobile baca-saja, aksesibilitas; sambung ke endpoint E4 dan frame E5 | 1,5-2,5   | - (menunggu E4, E5, E6)                                                                                     |
| **E8** Verifikasi akhir + dokumen    | `bun test`, typecheck, lint, build; uji HTTP admin/viewer; tangkapan layar (jika ada alat); perbarui README dashboard, CHANGELOG, plan ini dan plan induk                                                                          | 0,5-1     | -                                                                                                           |


Urutan: E0 + E1 -&gt; (E2, E3, E4, E5 paralel) -&gt; E6 -&gt; E7 -&gt; E8. Total kerja sekitar 11-19 hari kerja worker; bila
E2-E5 benar-benar paralel, rentang kalender sekitar 6-10 hari kerja (sesuai perkiraan Tahap 5 di plan induk) `[perkiraan]`.

Titik berhenti untuk ringkasan ke pengguna: setelah E1 + E2 (kontrak dan validasi, agar aturan bisa ditinjau), setelah
E6 (kanvas bisa dicoba tanpa penyimpanan), dan setelah E8.

Ketergantungan dengan tahap lain: tidak bergantung pada Tahap 2-3 (deteksi, HLS, antrean). Tahap 3 nanti memakai
`KonfigKamera` dan `keConfigPython` dari plan ini. Tahap 4 memperluas tabel `kamera` dan bisa mengganti sumber
`GET /kamera/:id/frame` ke HLS. Titik rawan tabrakan antar worker (pekerjaan paralel): `server/api/app.ts`,
`server/db/schema.app.ts`, folder migrasi (nomor/jurnal Drizzle), `server/audit.ts`, `package.json` dan `bun.lock`,
`app/routes/app/penanda.tsx` (hanya E7 yang menyentuh).

## File yang terdampak

Baru (semua di `dashboard/`):

- `server/lalin/penanda/model.ts`, `geometri.ts`, `validasi.ts`, `konversi-config.ts`
- `app/lib/penanda/reducer.ts` (+ tipe aksi), `app/lib/penanda/api.ts` (klien Eden)
- `app/components/penanda/*` (KanvasPenanda, KanvasKotak, Toolbar, DaftarPenanda, PanelProperti, PanelRiwayat)
- `server/db/migrations/<baru>` (hasil `drizzle-kit generate`), `tools/ekstrak-frame.ts` atau skrip setara
- `storage/frame/...` (berkas runtime, tidak masuk repositori)
- `tests/penanda/*.test.ts`, `tests/api/penanda.test.ts`, `tests/fixtures/config-timur.json`

Diubah:

- `server/db/schema.app.ts` (tabel `kamera`, `penanda_versi`, `frame_acuan`)
- `server/api/app.ts` (endpoint penanda dan frame) dan `server/audit.ts` (aksi baru, tipe target `kamera`)
- `app/routes/app/penanda.tsx` (dari kerangka menjadi editor nyata); `app/lib/mock-kamera.ts` tetap (halaman kamera lain
masih memakainya)
- `package.json`, `bun.lock` (react-konva, konva), konfigurasi Vite bila perlu (SSR)
- `README.md` dan `CHANGELOG.md` dashboard; `plan/2026-11-19-ui-dashboard.md` (satu baris rujukan di Hasil)

TIDAK diubah: `asset/**`, `sumo/**`, `CLAUDE.md` root, plan lain.

## Cara verifikasi

Perintah dari root (`TraficLight`), memakai pola plan induk `[dibaca: plan induk, bagian Hasil]`:

- `bun test --cwd dashboard tests` harus tetap lulus penuh (basis sebelum plan ini: 484 lulus, 18 skip, 0 gagal);
tes baru ditambahkan:
  - Geometri/validasi (`tests/penanda/validasi.test.ts`): zona bersilangan (bentuk "dasi"), zona valid, titik terlalu
  dekat, luas kecil, garis terlalu pendek, `dari` terlalu dekat garis atau tepat di garis, zona antrean vs
  pembanding tumpang tindih, `asset/config.json` (fixture) LOLOS tanpa galat, nama kembar, kaki tidak lengkap,
  peringatan tidak menahan simpan, input bukan angka/di luar 0..1.
  - Bolak-balik (`tests/penanda/konversi.test.ts`): `keConfigPython(dariConfigPython(c))` = `c` piksel demi piksel
  untuk fixture; kasus `bulatGenap` (0,5 -&gt; 0; 1,5 -&gt; 2; 2,5 -&gt; 2; nilai negatif dan di luar rentang); skala
  ukuran lain; kunci tambahan tidak merusak; zonaKeluar tidak diekspor; impor config tanpa kunci tambahan
  dengan satu kaki. Tes opsional yang membandingkan dengan `asset/config.json` hidup bila berkasnya ada (dilewati
  bila tidak).
  - Undo/redo (`tests/penanda/reducer.test.ts`): satu seretan = satu langkah, undo/redo bolak-balik tepat sama,
  redo terhapus setelah aksi baru, batas 100 langkah, perubahan tidak valid ditolak dan state tidak berubah,
  hapus + undo mengembalikan, ubah nama, "belum disimpan" benar setelah simpan.
  - Endpoint (`tests/api/penanda.test.ts`, memakai `tests/helpers/sesi.ts`): tanpa sesi 401; viewer 403 di SEMUA
  endpoint (GET, PUT, riwayat, versi, rollback, frame); admin 200; PUT valid membuat versi 1, 2, ...; PUT tidak
  valid 400 dengan daftar masalah; `versiDasar` kedaluwarsa 409; rollback membuat versi baru yang isinya sama dan
  `dariVersi` benar; versi/kamera tidak ada 404; konfigurasi terlalu besar 413; bentuk galat memuat
  `error, code, status, requestId`; baris audit `penanda.simpan`/`penanda.rollback` tercatat.
- `bun run typecheck` nol galat; `bun run lint` bersih; `bun run build` berhasil (membuktikan react-konva tidak merusak
SSR). `bun run smoke:prod` bila menyentuh `server/` (aturan `dashboard/CLAUDE.md`); catat bila tidak dijalankan.
- Uji HTTP (pola Tahap 1): server pengembangan di port sendiri dengan basis data sementara; admin ke
`/app/penanda/cam-timur` 200, viewer 302 ke `/app`, anonim 302 ke `/login`.
- Uji visual: bila ada alat (mis. Playwright terpasang), maksimal 3 tangkapan layar kecil: mode kunci, mode edit
dengan zona terpilih, tampilan sempit (375 px). Bila tidak ada alat, tulis "tidak diuji visual". Interaksi seret
Konva tidak punya tes otomatis di rencana ini; yang diuji hanya logika murni di belakangnya (reducer, validasi).
- Untuk kesetaraan format dengan Python: tidak menjalankan pytest `asset\tests` (asset/ tidak diubah). Menjalankan
`asset/yolo_traffic.py` dengan config hasil ekspor TIDAK diwajibkan di plan ini; itu bagian uji kesetaraan Tahap 3.
Yang diverifikasi di sini hanya: struktur dan koordinat hasil ekspor sama dengan `asset/config.json`.

## Risiko dan batasan (urut dampak)

1. **Penanda tergeser tak sengaja / perubahan hilang.** Mitigasi: mode kunci bawaan, mode edit eksplisit, Simpan
 eksplisit, zona hanya digeser lewat tepi, validasi + kembali ke posisi lama, undo/redo, versi + rollback, penjaga
 navigasi, penguncian optimis. Sisa risiko: admin menyimpan penanda yang valid tapi salah letak; tidak ada cara
 otomatis tahu benar/salah (hanya peringatan).
2. **Kompleksitas interaksi Konva** (pegangan titik, seret tepi vs titik, tambah titik, sentuh vs mouse, skala,
 urutan tumpukan). Mitigasi: semua logika di reducer murni; kanvas tipis; panel properti sebagai jalur cadangan;
 E6 diberi waktu terbesar. Interaksi seret tidak teruji otomatis.
3. **SSR react-konva** (`window`, kemungkinan `canvas` Node). Mitigasi: muat malas setelah mount, skeleton, E0 spike
 dengan `bun run build` sebelum membangun E6. Versi paket belum diverifikasi.
4. **Validasi ganda klien/server menyimpang.** Mitigasi: satu modul murni yang diimpor kedua sisi (T3), tes yang sama
 dijalankan terhadap keduanya, server selalu validasi ulang.
5. **Kesetaraan dengan `config.json`**: pembulatan, urutan titik, nama, kunci tambahan, `zonaKeluar` tidak
 terwakili, kemungkinan Python menolak kunci tambahan (belum diuji). Mitigasi: tes bolak-balik piksel; dugaan
 Python menerima kunci asing berasal dari bacaan `.get()`/`["..."]`, bukan dari uji jalan.
6. **Aturan validasi terlalu ketat/longgar** (ambang px adalah usulan). Mitigasi: konstanta di satu tempat; config
 asli harus lolos; uji coba menggambar kaki nyata oleh pengguna (kebutuhan dari plan induk Tahap 5).
7. **Privasi**: frame acuan bisa memuat wajah/plat; blur hanya area `privasi` dan plat tidak diburamkan; opsi
 unggah (B) tanpa blur otomatis. Akses dibatasi admin.
8. **Tabrakan antar worker paralel** pada skema, migrasi, `app.ts`, `package.json` (lihat Ketergantungan). Mitigasi:
 satu pemilik per berkas bersama; migrasi hanya oleh E4.
9. **Editor tidak untuk ponsel** (T9): admin di ponsel hanya bisa melihat.
10. **Ketersediaan ffmpeg** untuk E5 belum diperiksa; cadangan: admin memberikan gambar (opsi B) atau worker memakai
 ekstraksi lain yang tersedia.
11. Peran admin di produk ini baru bisa diberikan lewat daftar izin saat akun dibuat (plan induk, Hasil); itu di luar
 plan ini tetapi menentukan siapa bisa mengedit.

## Pertanyaan untuk pengguna

Hanya soal alur dan fitur. Jawab di bawah tiap butir; bila dikosongkan, usulan bawaan dipakai. Tanggapan dari saya
ditulis di tempat yang sama (versi terbaru saja).

1. **Berapa kaki per simpang, dan apakah satu kamera = satu simpang?** Usulan bawaan: satu kamera melihat satu  
 simpang dan memuat 1 sampai 4 kaki (batas teknis 8); satu kamera tidak dibagi ke beberapa simpang; kamera yang  
 melihat bagian simpang yang sama dengan kamera lain dianggap terpisah (penggabungan antar-kamera ditunda).  
 Jawaban: satu kamera 1 kaki simpang
 Tanggapan: dicatat. Satu kamera = satu kaki. Satu simpang nanti dibentuk dari beberapa kamera (ada id simpang dan arah
 kaki); modelnya disesuaikan di E1.
2. **Siapa boleh mengedit penanda, dan siapa boleh melihatnya?** Usulan bawaan: hanya admin yang boleh mengedit dan  
 melihat editor/riwayat (viewer 403). Viewer nantinya melihat penanda sebagai garis/zona di halaman kamera (Tahap  
 4), bukan lewat editor. Admin pertama dan peran admin lainnya diatur lewat daftar izin.  
 Jawaban: yang bisa mengedit penanda hanya superadmin/developer, alurnya gini user hanya bisa melihat video, adamin bisa melihat video dan menambha user, terus superadmin bisa melakukan semuanya
 Tanggapan: dicatat. Editor dan endpoint penanda hanya untuk super-admin; admin bisa melihat video dan menambah user;
 user hanya melihat video. Belum diputuskan: apakah admin boleh menambah admin.
3. **Apakah satu penanda boleh dipakai bersama beberapa kaki** (mis. satu zona "area lain" untuk semua kaki)?
 Usulan bawaan: tidak; tiap kaki punya zona pembanding sendiri (lebih sederhana, sama dengan `config.json` saat ini  
 yang hanya punya satu kaki). Bila Anda butuh satu zona bersama, katakan agar model diubah sebelum dibangun.  
 Jawaban: jiak seperti ini kedepannya setiap menambah kamera dan persimpangan berarti harus melakukan penadaaan lagi dong
 Tanggapan: benar, tiap kamera baru butuh penanda sendiri (satu kamera = satu kaki). Opsi tombol "salin penanda dari
 kamera lain" bisa mempercepat, tetapi hasil salinan tetap harus diperiksa dan digeser; belum diputuskan.
 Tanggapan (20 Nov 2026): terjawab lewat keputusan pengguna. Salin penanda antar kamera BOLEH sebagai titik awal,
 dengan peringatan "Periksa dan sesuaikan"; tiap kamera tetap harus diperiksa.
4. **Perlu riwayat versi dan rollback di UI, atau cukup menyimpan versi di belakang layar?** Usulan bawaan: perlu  
 (tab Riwayat dengan Pratinjau dan Kembalikan), karena penanda yang salah akan merusak hitungan dan antrean.  
 Jawaban: setuju
5. **Dari mana gambar acuan untuk editor?** (A) satu frame dari `asset\clip_60s.mp4` yang diekstrak sekali, wajah di  
 area privasi diburamkan; (B) admin mengunggah gambar sendiri (tanpa blur otomatis); (C) nanti dari HLS nyata.  
 Usulan bawaan: A sekarang, C setelah HLS tersedia, B tidak dibuat dulu.  
 Jawaban: dari hls nyata
 Tanggapan: dicatat, frame acuan dari HLS nyata (butuh ffmpeg dan sumber video 2b, yang sudah selesai; HLS live nyata
 belum diuji). Frame disimpan lokal di `storage/frame` dan hanya terlihat super-admin. Belum diputuskan: blur wajah/plat.
6. **Apakah perlu menandai penanda dengan catatan saat menyimpan** (mis. "geser garis setelah kamera diputar")?  
 Usulan bawaan: ya, kolom catatan opsional maks 200 karakter, tampil di riwayat.  
 Jawaban: setuju
7. **Apakah zona jalan keluar (opsional) perlu diekspor ke konfigurasi hitung?** Saat ini Python tidak  
 memakainya. Usulan bawaan: hanya digambar dan disimpan di dashboard, belum dipakai menghitung.  
 Jawaban: setuju
8. **Apakah editor harus bisa dipakai di ponsel?** Usulan bawaan: tidak; di layar kecil hanya melihat (baca-saja),  
 mengedit di tablet atau komputer.  
 Jawaban: tidak

## Komentar pengguna

sebelum itu coba lakukan anallisis lagi mengenai worker yang kamu jalankan kenapa dia boros banget di token

## Hasil (diisi setelah selesai)

Status (20 Nov 2026): E1, E1b, dan E2 dikerjakan (menurut laporan worker; tes penuh diverifikasi orkestrator: 774 lulus,
20 dilewati, 0 gagal, `FFMPEG_PATH` diset). Urutan kerja: editor, K1, E2, K2; 3d minimal selesai lewat K2, 3e ditunda.

- **E1 selesai**: logika murni `server/lalin/penanda/{validasi,operasi}.ts` dan reducer `app/lib/penanda/reducer.ts`.
  Ambang: jarak titik `dari` ke garis min 5 px acuan (plan awal 15), luas zona min 400 px², garis min 10 px, maks 8 kaki.
  `KakiSkema` kini punya `garisMasuk?` dan `zonaKeluar?`. Tabel `penanda_versi` + endpoint
  `/api/app/kamera/:id/penanda` (simpan, riwayat, versi, rollback; 409 `VERSI_BENTROK`, 422 `KONFIG_TIDAK_VALID`, 413)
  khusus super-admin + audit `PENANDA_SIMPAN/ROLLBACK`. UI react-konva (react-konva 19.2.7, konva 10.9.1) di
  `/app/penanda/:id?` dengan gambar acuan `storage/frame/<id>/acuan.jpg`; diuji di browser headless oleh worker UI
  (seret titik, undo/redo, simpan, riwayat, 375 px baca-saja).
- **E1b**: zona area lain (`zonaLain` global) dan jalan keluar per kaki bisa digambar/diedit; hanya diuji tes unit
  (browser TIDAK diuji).
- **E2**: `POST/GET /api/app/cctv/:id/acuan` menulis atomik `storage/frame/<id>/acuan.jpg` + `acuan.json` (audit
  `CCTV_ACUAN`); UI "Jadikan gambar acuan"; editor memuat acuan kamera CCTV. Seluruh UI E2 tidak diuji di browser.
  Catatan: id penanda (huruf kecil, maks 64) lebih ketat daripada id CCTV (maks 120, huruf besar/titik); semua id di
  `cctv-pilihan.json` saat ini lolos. Tes E2 mematikan pembatas laju sementara; akar masalah 429 (tes berbagi satu
  pembatas laju) belum dibereskan.
- Belum: uji browser E1b/E2; impor penanda `klip-uji` dari `asset/config.json` ke basis data.
- 25 Nov 2026: pengguna mencoba UI di browser (editor E1/E1b, gambar acuan E2, daftar kamera K1, video live K2): sesuai.
  Video live kini fMP4/MSE (tampil 25-30 fps sumber) + overlay kotak terinterpolasi, DETEKSI_FPS_MAKS bawaan 8. Temuan
  uji headless pada satu sesi CCTV (video 10 fps, deteksi 2,7/dtk, selisih 4,7 dtk) belum terjelaskan dan tidak tampak
  pada uji pengguna.
- Status task PM (25 Nov 2026): 23, 24 CLOSED 100%; 25 IN_PROGRESS 50% (UI kelola pengguna/izin belum ada).