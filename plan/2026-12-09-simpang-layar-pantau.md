# Simpang dan Layar pantau

Status: rencana
Tanggal plan: 2026-12-09
Terakhir diperbarui: 2026-12-09

## Tujuan
Layar pantau per **simpang**: semua kaki (kamera) satu simpang dilihat live berbarengan. Menu Kamera tetap per kamera,
ditambah pengelompokan simpang dan "Tambah CCTV" lewat UI. Simpang pertama: Simpang Cacaban Magelang, dengan kamera
`magelang-atcs-cctv-simpang-cacaban-timur`, `-selatan`, `-barat`, dan `-ptz`.

Permintaan pemilik 9 Des 2026: Layar pantau menampilkan, per kaki:
- kondisi lampu simulasi ("hijau sekian detik, merah sekian detik"),
- arus kendaraan per jam, komposisi kendaraan, indeks kemacetan, dan apakah macet parah atau tidak.

Layar ini hanya untuk simpang dan pengguna bisa memilih daerah/simpang. Halaman Latih tetap per kamera. Data dan
skenario tetap di Simulasi. Tombol "Pantau" pada simpang membuka semua kameranya.

## Keputusan hasil diskusi
- Semua poin di bawah adalah rancangan arsitek dan usulan. Hanya permintaan pemilik di bagian Tujuan yang sudah
  disampaikan langsung. Yang lain **diasumsikan mengikuti usulan, belum dikonfirmasi** (lihat Pertanyaan terbuka).
- Kondisi kamera Cacaban:
  - Penanda baru ada untuk Timur. Selatan dan Barat belum punya penanda.
  - PTZ belum dicek: arah tetap atau tidak, dan apakah melihat kaki Utara.
  - Kaki Utara tanpa kamera adalah hipotesis.
- Akses: semua peran login boleh melihat. Hanya super-admin yang mengubah algoritma, mengatur simpang, dan menambah
  CCTV.
- Tampilan kamera memakai JPEG kecil lewat WebSocket live yang sudah ada. Snapshot berkala ditolak. Alasan di bagian D.
- Istilah: "kaki" di modul simpang = lengan simpang = satu kamera. `KakiLive` (`kontrak-live.ts` ±46, 82, 123) =
  zona antrean pada satu kamera dan **tidak diganti nama**.

### Fakta ukur (9 Des 2026)
Mesin Ryzen 7 7735HS (8 inti/16 thread) dengan iGPU Radeon, Windows, Bun 1.4.4 Windows. Model
`yolo26s-448x960.onnx` (masukan tetap [1,3,448,960]); yang diukur hanya `session.run`.

| Mode | Hasil ukur |
|------|------------|
| CPU bawaan (intra 8) | ±9 FPS total; menambah proses tidak menambah total |
| DirectML (DML) | ±30 FPS total; 2 proses 13,8 FPS masing-masing; 4 proses ±7,4 FPS masing-masing |
| DML, kolam K=2 Worker | 2 proses 27,6 FPS total; 4 proses 29,6 FPS total |

- DML tersedia di onnxruntime-node 1.31.1 dan hanya jalan di Bun Windows (bukan WSL).
- Belum termasuk letterbox, NMS, decode ffmpeg, dan pelacakan. Akurasi dan paritas DML terhadap CPU **belum diuji**.
  Kecepatan dengan data nyata bisa berbeda.
- Perkiraan kamera yang muat (dari angka di atas, belum diuji end-to-end):

| Mode | 5 FPS per kamera | 10 FPS per kamera |
|------|------------------|-------------------|
| CPU | 1-2 kamera | tidak dihitung |
| DML | 5-6 kamera | 2-3 kamera |

## Langkah implementasi
Urutan kasar dalam hari kerja worker. S0, S1, S2 bisa paralel. S3 menunggu kontrak tipe S1/S2. S4 menunggu S0 dan FPS
nyata. S6 menunggu S4 dan S5.

| Langkah | Isi | Perkiraan |
|---------|-----|-----------|
| S0 | Cabang `fitur/ort-dml`: provider dan fallback, alat paritas | 1-1,5 hari |
| S1 | Skema simpang, repo, API, seed Cacaban | 1,5 hari |
| S2 | Tambah CCTV backend, SSRF, tabel, merge | 2 hari |
| S3 | Klien: menu Kamera dikelompokkan, form Tambah CCTV, kelola simpang | 2 hari |
| S4 | Koleksi live, `DetektorBersama`, anggaran, kunci, `gambar=false` | 3-4 hari |
| S5 | Ringkasan simpang (API dan tes) | 1,5 hari |
| S6 | Layar pantau | 3 hari |
| S7 | Lampu simulasi di panel, bergantung pada L1-L3 plan bayangan | belum diperkirakan |

Titik berhenti:
- Setelah S0: pemilik mengukur FPS nyata di live.
- Setelah S2: pemilik menambah satu kamera uji dan memeriksa audit.
- Setelah S3: uji tampilan oleh pemilik.
- Setelah S6: uji dengan 4 stream nyata di desktop dan ponsel.

### A. Data simpang (S1)
- Tabel `simpang`: id (slug), nama, daerah, dibuat_pada, dibuat_oleh.
- Tabel `simpang_kaki`: simpang_id (FK, cascade), arah (U/T/S/B atau null), kamera_id (rujukan lunak), urutan, zona
  (nullable). Unik (simpang_id, arah) dan unik kamera_id.
- Skema di `dashboard/server/db/schema.app.ts` dan migrasi drizzle (`bun run db:generate`).
- Modul `server/simpang/` (`repo.ts`, `validasi.ts`) dan `server/api/simpang.ts`. Baca untuk semua peran login, tulis
  untuk super-admin, dengan audit `simpang.buat`, `simpang.ubah`, `simpang.hapus`.
- Seed `tools/seed-simpang-cacaban.ts`, idempoten.
- Kamera PTZ dengan arah null tidak masuk anggaran live dan tidak masuk diagram.
- Menghapus kamera yang masih tertaut ke simpang ditolak.
- Penanda, sampel, dan latar tetap per `kameraId`. Ringkasan per simpang digabung lewat `simpang_kaki`.
- Skenario memakai arah U/T/S/B (`server/simulasi/validasi.ts` ±8, 85-87).
- Pola id penanda `^[a-z0-9][a-z0-9_-]{0,63}$` (`schema.app.ts` ±87-90) lebih ketat daripada `ID_CCTV_RE`
  (`server/cctv/daftar.ts` ±24). Id dari UI harus memenuhi pola yang ketat.

### B. Tambah CCTV lewat UI (S2, klien di S3)
Data dan penyimpanan:
- Tabel `cctv_tambahan`: id (slug, unik), nama, lokasi/daerah, url, aktif, dibuat_oleh, dibuat_pada.
- URL hanya dibaca lewat satu fungsi server dan tidak pernah di-SELECT untuk daftar.
- `DaftarCctv` (`daftar.ts` ±26-31, 52) menerima sumber ketiga `tambahan`. CSV menang bila id bentrok, dan UI menolak
  id yang sudah ada. `KameraCctv.asal: 'berkas' | 'ui'`, tanpa URL.
- Penyimpanan polos: kolom tidak dienkripsi, setingkat CSV. Dicatat di README. URL dari UI tidak masuk git (`storage/`
  dan `urlcctv.csv` ada di `.gitignore`).
- Batas: 5 permintaan per menit dan maksimal 50 kamera tambahan.

Form (super-admin): nama, alamat HLS (lewat PasswordInput, autocomplete off), daerah, simpang dan arah (opsional).
Hapus memakai `modals.openConfirmModal`.

Validasi URL (`server/cctv/validasi-url.ts`, baru), pencegahan SSRF:
- Hanya http/https, tanpa userinfo, port dari daftar putih.
- Tolak `localhost`, nama tanpa titik, `.local`, `.internal`.
- Resolve DNS lalu tolak loopback, privat (10/8, 172.16/12, 192.168/16), link-local, CGNAT (100.64/10), multicast,
  ULA, dan IPv4-mapped.
- Redirect manual maksimal 3, tiap hop divalidasi ulang. Timeout 8 detik dan batas 256 KB.
- Playlist harus terurai, dan alamat absolut di dalamnya diperiksa.
- Perluas `periksaDaftarPutar` (`tools/pilih-cctv.ts` ±260-292) dengan opsi redirect dan penjaga host, tanpa mengubah
  perilaku bawaan.
- Validasi ulang sebelum sesi live (`pengelola-bawaan.ts` ±155).
- Sisa risiko yang diakui: DNS rebinding dan playlist yang berubah belakangan. Karena itu hanya super-admin yang boleh
  menambah.

Tanpa kebocoran URL:
- Jangan pakai skema `t.Object` Elysia untuk badan ini (galat validasi bisa memantulkan nilai). Terima `unknown`, lalu
  validasi manual.
- Balasan hanya kode kategori: `URL_TIDAK_VALID`, `HOST_DILARANG`, `TIDAK_HIDUP`.
- Log hanya id dan kategori, lewat `server/cctv/penyamaran.ts` (±53-64).
- Tes bahwa respons dan log tidak memuat host URL uji.
- Audit `CCTV_TAMBAH`, `CCTV_UBAH`, `CCTV_HAPUS` di `server/audit.ts` (±11), tanpa host.

### C. Live multi-kamera (S0 dan S4)
Kondisi sekarang:
- `PengelolaLive` hanya satu sesi (`server/deteksi/pengelola.ts` ±292, 388-406, 591-601). `fpsMaks` bersifat
  readonly (±298, 312).
- `kunci-kamera.ts` ±24-29: satu kamera per pemilik.
- `DetektorWorker` menolak panggilan bersamaan (`detektor.ts` ±130).
- `mesin-ort.ts` ±323: `executionProviders: ['cpu']`.

Rancangan:
- `server/deteksi/koleksi-live.ts`: Map `kameraId` ke `PengelolaLive`, satu instans per kamera. Aturan:
  - Kamera yang sama bergabung.
  - Kamera lain di simpang yang sama boleh sampai `DETEKSI_KAMERA_MAKS` (DML 4, CPU 1).
  - Simpang lain ditolak dengan `SIMPANG_LAIN_AKTIF`.
  - Super-admin dengan `ganti` menggantikan seluruh grup.
  - Menggantikan `KAMERA_LAIN_AKTIF`. Fasad di `pengelola-bawaan.ts` ±289. Sesuaikan `pantau.ts` ±71,
    `server/cctv/latar.ts` ±680, dan `app/lib/live/format.ts` ±107.
- `kunci-kamera.ts` menjadi himpunan pemilik|kameraId.
- `DetektorBersama implements Detektor` di atas kolam K=2 Worker.
- Anggaran `DETEKSI_FPS_TOTAL`, bawaan 20 (DML) dan 4 (CPU). FPS maksimal per kamera = min(fpsMaks, total/N), dibaca
  ulang tiap iterasi (`pengelola.ts` ±968).
- Kebijakan saat FPS turun: turunkan FPS per kamera sampai lantai 3 (`AMBANG_PERINGATAN_FPS` ±80), lalu beri
  peringatan. Bergilir hanya bila jumlah kamera melebihi `DETEKSI_KAMERA_MAKS`.
- Gerbang tugas berat tidak berubah.
- Penyedia: `OpsiMesin.provider` bernilai `'dml'` atau `'cpu'`, dari env `DETEKSI_PROVIDER`.
  - Bawaan `cpu` sampai uji paritas lulus dan pemilik setuju.
  - Sesi dicoba dengan `['dml','cpu']`, lalu fallback `['cpu']` dengan log.
  - Pesan `siap` (`pekerja-ort.ts` ±13) memuat provider aktual, hanya dikirim ke super-admin.
  - Bila Worker DML mati, kolam dibuat ulang di CPU dan anggaran turun.
- Alat paritas `tools/banding-provider.ts` memakai frame dari `asset/clip_60s.mp4` (bukan CCTV). Usulan toleransi
  (belum disepakati):
  - selisih jumlah deteksi ≤1 pada ≥95% frame,
  - IoU rata-rata pasangan ≥0,95,
  - hitungan masuk/keluar klip dalam ±1 atau ±5%.
- DML mungkin memakai fp16 di iGPU (belum diuji).
- `mulai.gambar=false` untuk penonton yang hanya butuh angka.
- Uji beban tanpa CCTV memakai id rekaman semu `klip-uji-1..4`.

### D. Layar pantau (S5 dan S6)
Rute dan akses:
- `/app/pantau`: pemilih daerah (Select) dan kartu simpang (nama, status kamera, tombol Pantau).
- `/app/pantau/:simpangId`: detail. Keduanya memakai `requireUser`.
- Tombol Pantau juga ada di grup simpang pada menu Kamera.

Desktop, dua kolom:
- Kiri: grid 2x2 tile kamera dengan label arah.
- Kanan: `DiagramSimpang` (pakai ulang `app/components/simulasi/DiagramSimpang.tsx`) dengan lampu dan hitung mundur,
  dihitung di klien dari `fase_mulai` dan offset jam server. Di bawahnya tabel per kaki: arus per jam, komposisi,
  indeks kemacetan, lencana macet parah.
- Label wajib dan tidak bisa ditutup: "SIMULASI, bukan lampu sebenarnya".

Ponsel, satu kolom:
- Diagram lampu dulu, lalu kartu per kaki.
- SegmentedControl U/T/S/B memilih satu kamera. Tile lain memakai `gambar=false`.
- Tabel dengan ≥4 kolom diganti kartu.

Tampilan kamera:
- JPEG kecil (lebar ±480, ±2 FPS) dari frame yang sudah didekode untuk deteksi, lewat WebSocket yang ada. Satu
  WebSocket per kamera. Hook baru `app/lib/live/pakai-simpang.ts` membungkus N sesi. Tanpa koneksi HLS kedua, dan URL
  tidak keluar dari server.
- Snapshot berkala ditolak: membuka ffmpeg tiap permintaan, dikunci 409 saat live (`server/cctv/layanan.ts` ±60-71),
  dan hanya untuk super-admin.
- Mode mse hanya untuk satu kamera layar penuh, tanpa area privasi.
- Perkiraan beban (belum diukur): JPEG 480 px ±15-25 KB, 4 kamera x 2 FPS ≈ 1,2-1,6 Mbps per penonton, satu ffmpeg per
  kamera.

Data per simpang:
- `GET /api/app/simpang/:id/pantau` (no-store, polling 1-2 detik) dari `server/simpang/ringkasan.ts`.
- Arus = masuk 5 menit x 12 (kendaraan/jam). Komposisi dari `perKelas` 5 menit.
- Indeks dari A3 plan analisis. Sebelum A3 jadi: tampil antrean persen dengan catatan "indeks menyusul".
- Lampu simulasi dari koordinator bayangan (plan mode bayangan). Lewat REST poll, bukan WebSocket.

## File yang terdampak
- `dashboard/server/db/schema.app.ts` dan migrasi drizzle: tabel `simpang`, `simpang_kaki`, `cctv_tambahan`.
- Baru: `server/simpang/` (`repo.ts`, `validasi.ts`, `ringkasan.ts`), `server/api/simpang.ts`,
  `tools/seed-simpang-cacaban.ts`.
- `server/cctv/daftar.ts`, `server/cctv/penyamaran.ts`, `server/cctv/layanan.ts`, `server/cctv/latar.ts`; baru:
  `server/cctv/validasi-url.ts`.
- `tools/pilih-cctv.ts` (`periksaDaftarPutar`), `server/audit.ts`.
- `server/deteksi/`: `pengelola.ts`, `pengelola-bawaan.ts`, `kunci-kamera.ts`, `detektor.ts`, `mesin-ort.ts`,
  `pekerja-ort.ts`, `pantau.ts`; baru: `koleksi-live.ts`, `DetektorBersama`.
- Baru: `tools/banding-provider.ts`.
- `server/simulasi/validasi.ts`: arah U/T/S/B tetap dipakai.
- Klien: menu Kamera, form Tambah CCTV, kelola simpang, `app/routes.ts`, halaman `/app/pantau` dan
  `/app/pantau/:simpangId`, `app/lib/live/pakai-simpang.ts`, `app/lib/live/format.ts`,
  `app/components/simulasi/DiagramSimpang.tsx` (dipakai ulang).
- README dashboard (catatan penyimpanan polos) dan `CHANGELOG`.
- `dashboard/CLAUDE.md`, bagian Konteks: aturan "satu kamera aktif" diubah menjadi "satu simpang aktif, maksimal 4
  kamera". Dilakukan terpisah saat S4, bukan oleh plan ini.
- Plan terkait yang direvisi: `plan/2026-12-09-analisis-pola-lalin.md` dan `plan/2026-12-09-mode-bayangan-lampu.md`.

## Cara verifikasi
- Tes bun dengan data sintetis (detektor palsu, DNS palsu, `fetchFn` palsu). Tes wajib:
  - SSRF: IPv6, IPv4-mapped, dan redirect ke host privat.
  - Galat validasi tidak memantulkan URL, dan log tidak memuat host URL uji.
  - Koleksi menolak kamera di luar grup simpang.
  - Anggaran FPS terbagi rata.
- Migrasi: `bun run db:generate`, lalu cek pada `DATABASE_FILE` sementara.
- Paritas DML terhadap CPU: `tools/banding-provider.ts` pada `asset/clip_60s.mp4` (belum dijalankan).
- Uji beban tanpa CCTV dengan `klip-uji-1..4`. Frame CCTV tidak dibuka di percakapan.
- Tidak bisa diuji agent: lihat Risiko dan batasan. Status "belum diuji" ditulis jujur di bagian Hasil.

## Risiko dan batasan
Tidak bisa diuji agent (diuji pemilik pada titik berhenti):
- Tampilan browser dan ponsel.
- Stream HLS Magelang nyata, termasuk kuota ATCS.
- Beban empat stream sekaligus.
- Paritas DML-CPU pada driver Radeon.
- Panas/termal saat berjalan terus.

Risiko lain:
- Kamera PTZ bisa bergeser. Rencana lencana "pandangan bergeser" lewat kemiripan terhadap gambar acuan
  (`server/cctv/acuan.ts`) tanpa melihat frame. Belum dibuat dan belum diuji.
- Empat proses ffmpeg ditambah encode JPEG bisa menekan loop utama (belum diukur).
- DML dan Worker belum teruji di bundel produksi (binary belum siap).
- Fakta ukur hanya `session.run`; FPS end-to-end dengan data nyata belum diketahui.
- Kaki Utara tanpa kamera dan arah PTZ adalah hipotesis sampai pemilik memastikan.
- Aturan CCTV tetap berlaku: frame tidak dilihat di percakapan, URL tidak ke browser atau log, tanpa video ke disk.
- Bobot PCU masih placeholder. Hitungan arus adalah hitungan mesin (deteksi ±1/3 di antrean padat).
- Penyimpanan URL CCTV tambahan polos (tidak dienkripsi).

## Pertanyaan terbuka
Semua jawaban: diasumsikan mengikuti usulan, belum dikonfirmasi.

| No | Pertanyaan | Usulan (diasumsikan) | Jawaban |
|----|------------|----------------------|---------|
| 1 | Ubah aturan "satu kamera aktif" di `dashboard/CLAUDE.md`? | Jadi "satu simpang aktif, maks 4 kamera" (saat S4) | |
| 2 | Arah di nama kamera = arah datang ke simpang? | Ya; Utara tanpa kamera; PTZ bukan kaki dulu | |
| 3 | Penyedia bawaan? | `cpu` sampai paritas lulus | |
| 4 | Toleransi paritas? | Usulan di bagian C | |
| 5 | Akses video Layar pantau? | Semua peran login; area privasi tetap ditutup | |
| 6 | Siapa membuat simpang dan kamera? | Hanya super-admin | |
| 7 | Hapus kamera yang tertaut simpang? | Ditolak | |
| 8 | Perekaman analisis? | Dijadwalkan jam tertentu, bukan 24/7 empat kamera | |
| 9 | Tampilan lampu sebelum Max Pressure jadi? | "Lampu simulasi belum aktif" | |
| 10 | Definisi macet parah? | Ditentukan setelah ada data | |

## Hasil (diisi setelah selesai)
- Belum dikerjakan.
