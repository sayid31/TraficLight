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

### S4 (10 Des 2026, cabang `fitur/simpang-live`; belum di-commit)
Status: dikerjakan (kode + tes sintetis). Belum diuji: CCTV nyata, DML di Bun Windows, beban 4 stream, browser.

Berkas baru: `server/deteksi/koleksi-live.ts`, `koleksi-bawaan.ts`, `detektor-bersama.ts`, `live-aktif.ts`,
`server/api/live-simpang.ts`; tes `tests/deteksi/koleksi-live.test.ts`, `detektor-bersama.test.ts`,
`validasi-alamat-s4.test.ts`, `tests/live-simpang-api.test.ts`.

Keputusan desain (rancangan worker, belum dikonfirmasi pemilik):
- `PengelolaLive` tidak dipecah: koleksi membuat satu instans per kamera dengan opsi baru `kunci` (pemilik
  `simpang:<kameraId>`, grup `simpang:<simpangId>`) dan `fpsMaksDinamis`. Live satu kamera (`pengelolaLive()`) tetap
  singleton terpisah dan tidak berubah perilakunya.
- `kunci-kamera.ts`: pemegang bergrup. Satu grup boleh banyak kamera; pemegang tanpa grup (live satu kamera, rekam,
  latar) tidak bisa menyela grup, walau kameranya sama, dan sebaliknya.
- Mode satu kamera ditolak `SIMPANG_AKTIF` (dep `periksaAwal`) selagi simpang aktif; simpang ditolak
  `LIVE_KAMERA_AKTIF` selagi live satu kamera (termasuk rekaman uji) berjalan.
- Kamera melebihi batas: kaki pertama menurut `urutan` dipakai, sisanya `dilewati` (`BATAS_KAMERA`). Bergilir belum
  dibuat. Dengan `kameraIds`: harus kaki berarah simpang itu, tidak melebihi batas.
- Alamat SEMUA kamera divalidasi dulu (paralel, `HOST_DILARANG`), lalu sesi dimulai. Semua-atau-tidak HANYA
  untuk penolakan SAAT MULAI (kunci kamera, gerbang tugas berat, kamera tidak ada): kamera yang sempat mulai
  dihentikan. Kegagalan per kamera SETELAH berjalan (sumber, privasi, model) TIDAK menghentikan kamera lain; kamera
  itu tampil `keadaan: 'galat'`, `gagal: true`, `berhenti: true` (+ `galat.kode`) di status, dan anggaran FPS dibagi
  ulang ke kamera yang masih berjalan.
- `ganti` (super-admin): pilihan kamera dan validasi alamat simpang BARU dilakukan SEBELUM simpang lama dihentikan;
  bila ditolak, simpang lama tetap berjalan. Penolakan yang baru muncul saat sesi dimulai (mis. kunci rekam) terjadi
  setelah simpang lama berhenti (diterima sebagai batasan).
- Sesi kamera dijaga "penonton jangkar" internal (tanpa gambar) selama sewa 2 menit. Sewa HANYA diperpanjang
  `GET /live-simpang` (semua peran yang boleh melihat = semua peran login); `POST` bergabung tanpa memperpanjang.
  Setelah sewa habis jangkar dilepas; `perpanjang` memasang lagi jangkar pada sesi yang masih berjalan, sesi yang
  sudah berhenti tidak dihidupkan (status `berhenti`, atau `aktif: false` bila semua berhenti). Jumlah `penonton`
  di status tidak menghitung jangkar. Tanpa pembaca: berhenti sendiri ±2,5 menit (sewa + 30 detik).
- Izin (keputusan koordinator): mulai/bergabung = semua peran login, sama seperti live satu kamera (WebSocket live
  terbuka untuk semua peran login); `ganti` hanya super-admin (sama seperti `ganti` live satu kamera); henti =
  super-admin atau pemulai. Pesan `LIVE_KAMERA_AKTIF` memuat nama/id kamera hanya untuk super-admin.
- Tidak pernah macet: frame bersama punya batas tunggu `DETEKSI_BATAS_FRAME_MS` (bawaan 10 detik); kolam kosong
  setelah pembuatan ulang gagal dicoba muat paling banyak 2 kali, lalu frame ditolak "detektor tidak tersedia";
  mulai/henti berurutan dengan batas 120 detik (macet = `LIVE_SIBUK`, rantai tetap jalan; operasi yang macet
  membawa token batal: setelah validasi dan di tiap langkah mulai ia berhenti dan menghentikan apa yang sudah ia buat,
  jadi tidak ada grup ganda/ffmpeg yatim); henti macet >75 detik (di atas batas muat Worker 60 detik, supaya muat DML
  pertama tidak memicu pembersihan palsu) = pembersihan paksa (kolam Worker ditutup paksa termasuk pemuatan yang
  macet, generasi kolam naik sehingga pegangan lama tidak bisa menutup kolam sesi baru; kunci grup dilepas; pemilik
  kunci unik per sesi).
- Latar ditolak `KAMERA_SIBUK` selama ada kunci live simpang (kamera mana pun); `setKameraLiveAktif` tidak menimpa
  selagi ada pemegang bergrup (mengembalikan false).
- Anggaran FPS hanya untuk live simpang (live satu kamera tetap `DETEKSI_FPS_MAKS`). Per kamera =
  min(DETEKSI_FPS_MAKS, total/n), n = kamera yang sedang bersesi; dibaca ulang tiap frame. Di bawah 3 =
  `peringatanAnggaran`. Kamera yang sudah berjalan tidak diputus saat batas turun (kolam pindah ke CPU).
- Sumber ffmpeg tiap kamera dibuka pada laju `DETEKSI_FPS_MAKS` (bukan anggaran), dan laju deteksi diatur pacing
  pengelola (frame berlebih dibuang antrean 'terbaru'). Dipilih karena paling sederhana dan aman saat anggaran naik
  (tanpa membuka ulang ffmpeg); biayanya dekode sedikit lebih banyak per kamera (belum diukur).
- Kolam: DML 2 Worker, CPU 1 Worker (CPU tidak bertambah cepat dengan proses tambahan). Satu slot antre per kamera
  (frame baru mengganti yang lama, `GalatFrameDibuang` dilewati pengelola), FIFO antarkamera = bergiliran. Worker DML
  mati/habis waktu = seluruh kolam dibuat ulang di CPU dan frame dicoba sekali lagi.
- Simpang live tanpa video langsung (`mse`): sumber rgb saja (lebih ringan); tile JPEG kecil di S5/S6.
- `status.provider` diisi dari detektor dan hanya dikirim ke penonton super-admin; status koleksi juga hanya untuk
  super-admin.
- Validasi alamat (SSRF) kini juga sebelum ffmpeg di `latar` (sambungan sendiri) dan `rekam` (kode `HOST_DILARANG`).
  Rekam: batal selama validasi = ffmpeg tidak dijalankan (`dibatalkan`); audit `latih.rekam` ditulis setelah
  validasi lolos.
- Model diganti saat simpang aktif: semua kamera simpang dimulai ulang (`koleksiLive().mulaiUlang`).
- `liveAktif` di pra-label, banding hitung, model, simulasi, dan Layar pantau memakai `live-aktif.ts` (satu kamera
  ATAU simpang).

Belum dibuat: bergilir kamera di atas batas, `klip-uji-1..4` untuk uji beban, `mulai.gambar=false` untuk WebSocket
(S5/S6), latar menumpang sesi simpang (latar untuk kamera simpang ditolak `KAMERA_SIBUK` selama simpang aktif),
audit khusus mulai/henti simpang (audit `live.mulai/henti` per kamera tetap tercatat).

### S5 (10 Des 2026, cabang `fitur/simpang-ringkasan`; belum di-commit)
Status: dikerjakan (API + tes sintetis). Belum diuji: data CCTV nyata, browser, nilai ambang terhadap data nyata.

Berkas: `server/simpang/ringkasan.ts` (logika murni), `server/simpang/muat-pantau.ts` (kueri + cache 1 detik),
`server/api/simpang.ts` (`GET /:id/pantau`), `server/api/live-simpang.ts` (`koleksiApi` diekspor), klien
`app/lib/simpang/api.ts` (`apiSimpang.pantau`, tipe `RingkasanPantau`); tes `tests/simpang/ringkasan.test.ts`,
`tests/simpang-pantau-api.test.ts`.

Keputusan (rancangan worker, belum dikonfirmasi pemilik):
- Hanya membaca status koleksi (`status(false)`, tanpa provider); TIDAK memperpanjang sewa (itu `GET /live-simpang`).
- Arus: jendela 15 menit (plan menyebut 5 menit; 15 lebih stabil), `masuk x 3600000 / rentang data`; null bila rentang
  < 1 menit, data basi, atau tanpa data. PCU/jam = kendaraan/jam x bobot PCU rata-rata menurut komposisi di zona
  (PERKIRAAN, bobot placeholder). Total jam ini = jumlah masuk `sampel_detik` sejak awal jam UTC + cakupan menitnya.
- Komposisi: dari `perKelas` 5 menit = kendaraan SESAAT di zona (bukan melintas). Masuk per jenis tidak direkam
  (A1 plan analisis belum ada): `masukPerJenis: null` + alasan. Tanpa migrasi (perekaman per jenis ditunda, itu A1).
- Indeks 0-100 per kaki = persen pita antrean (kotak, cadangan latar), rata-rata 30 detik. Rasio keluar/masuk
  dilaporkan terpisah, tidak masuk indeks (hitungan garis bias). Ambang eksperimental: padat 30, macet 50, parah 75.
  "Macet" butuh >= 3 menit berturut-turut (dari `sampel_menit`, celah > 2 menit memutus), kurang dari itu "padat";
  "macet parah" = indeks >= 75 atau macet >= 10 menit. Indeks simpang = maksimum kaki berdata.
- Basi: live kaki tidak hidup, atau sampel terakhir > 30 detik, atau tanpa data. Saat basi arus null, lama macet 0,
  indeks tetap menampilkan nilai terakhir dengan alasan.

Kontrak respons: lihat `RingkasanPantau` di `app/lib/simpang/api.ts` (`waktuServer`, `live`, `ambang`, `catatan`,
`arus`, `indeks`, `kaki[]` dengan `live`, `basi`, `arus`, `komposisi`, `antrean`, `indeks`). Galat: 401, 404
`SIMPANG_TIDAK_ADA`.

Perbaikan review S5 (10 Des 2026):
- Lama macet: baris menit terakhir harus berumur <= 3 menit dari sekarang, jika tidak episode lama tidak ikut (setelah
  live menyala ulang lama = 1 menit berjalan, tingkat "padat").
- Arus: tiap sampel mewakili satu selang 1 detik (durasi = n selang, bukan terakhir - pertama). Selang antar sampel
  > 5 detik dianggap celah rekaman: tidak dihitung ke durasi, `arus.adaCelah`/`arus.celahDetik` terisi dan `alasan`
  memberi catatan (perkiraan kasar). Tipe klien diperbarui.
- Indeks, tingkat, kaki macet parah, dan lama macet simpang hanya dari kaki tidak basi; bila semua basi dipakai nilai
  basi dan `basi: true`.
- Cache 1 detik: `waktuServer` dan `usiaDetik` dihitung ulang saat disajikan; `basi` dan angka lain bisa tertinggal
  sampai 1 detik (diterima).
- `perKelas` rusak (string JSON, JSON rusak, null, array, nilai bukan angka positif) diabaikan (`petaKelas`).
- Verifikasi: tsc 0 galat, biome bersih, `bun test tests` 1713 lulus, 23 dilewati, 0 gagal.

### S6 (10 Des 2026, cabang `fitur/layar-pantau`; belum di-commit)
Status: dikerjakan (kode + tes sintetis + SSR). Belum diuji: browser desktop/ponsel, 4 stream CCTV nyata, beban
encode tile, bandwidth nyata per penonton.

Berkas baru: `app/routes/app/pantau-simpang.tsx` (rute `/app/pantau/:simpangId`), `app/lib/simpang/layar.ts`
(logika murni), `app/lib/live/pakai-simpang.ts` (hook tile), `app/components/simpang/TileKamera.tsx`,
`PanelRingkasan.tsx`, `PilihSimpangPantau.tsx`; tes `tests/simpang-layar.test.ts`,
`tests/deteksi/tile-simpang.test.ts`, `tests/pantau-simpang-ssr.test.ts`. Diubah: `server/deteksi/pengelola.ts`
(mode tile), `koleksi-live.ts` (`tonton`), `gerbang-live.ts` + `gerbang-live-node.ts` (rute `simpangId`),
`kontrak-live.ts`, `server/dev.ts`, `server/prod.ts`, `app/lib/live/klien-live.ts`, `app/routes/app/pantau.tsx`
(tab Simpang/Per kamera), `app/components/simpang/KameraBerkelompok.tsx` (tombol "Pantau simpang"), `app/routes.ts`,
README, CHANGELOG.

Keputusan (rancangan worker, belum dikonfirmasi pemilik):
- Tile = penonton WebSocket live biasa dengan `simpangId` di pesan `mulai`. Hanya bergabung ke sesi kamera simpang
  yang sudah berjalan (`KoleksiLive.tonton`), tidak pernah memulai. Satu WebSocket per kamera (sesuai plan D).
- Server: pengode JPEG tile TERPISAH dan malas (dibuat hanya bila ada penonton tile), filter = privasi di resolusi
  asli lalu `scale` ke lebar 480 (tinggi genap), `-q` 7; paling cepat satu gambar per 500 ms per sesi (bukan per
  penonton), di-encode paralel dengan deteksi pada frame yang sama. Deteksi tidak bertambah; pengode resolusi penuh
  tidak dibuat bila tidak ada penonton biasa. Kotak diskalakan ke ukuran tile (kontrak: piksel JPEG yang dikirim).
- Penonton tile TIDAK memperpanjang sewa: pembungkus `KlienTile` dianggap putus begitu sewa habis/simpang berganti,
  sehingga hanya `GET /live-simpang` yang menjaga live. Henti/tutup tile = `lepas` (tidak pernah menghentikan sesi).
  Klien menyambung ulang tile yang galat sementara/basi > 15 detik (penjaga 5 detik).
- `/app/pantau` menjadi tab "Simpang" (bawaan) + "Per kamera" (tampilan lama dipertahankan, hanya dirender saat
  tabnya dibuka). Kartu simpang tidak menampilkan "sedang live" (membaca `GET /live-simpang` akan memperpanjang sewa
  simpang lain).
- Tata letak desktop 2x2 searah jarum jam: U kiri atas, T kanan atas, S kanan bawah, B kiri bawah; arah tanpa kamera
  (Cacaban: Utara) = kotak keterangan. Ponsel (< 48em): satu kolom, SegmentedControl arah, HANYA kamera terpilih yang
  dialirkan (hemat data; kamera lain tidak membuka WebSocket, bukan `gambar=false`). `gambar=false` tidak dibuat.
- Poll: ringkasan `/pantau` tiap 3 detik; penjaga sewa `GET /live-simpang` tiap 30 detik HANYA bila simpang ini
  aktif (supaya tidak memperpanjang simpang lain). Keduanya lewat `PenjadwalPoll`: berhenti saat tab tersembunyi,
  langsung satu putaran saat terlihat lagi, berhenti saat keluar halaman. Tile ditutup saat tab tersembunyi.
- Tombol: Mulai (semua peran), Hentikan (berkonfirmasi; server menolak bila bukan super-admin/pemulai -> teks
  FORBIDDEN), "Ganti ke simpang ini" (super-admin, berkonfirmasi) bila simpang lain aktif; peran lain melihat Mulai
  nonaktif dengan tooltip. Penyedia (CPU/DML) hanya untuk super-admin dari status GET.
- Kotak deteksi tampil bawaan (saklar). Kotak `tersembunyi` tidak digambar; warna mengikuti status kotak.
- Lampu: slot "Lampu simulasi belum aktif (menyusul)" + label "SIMULASI, bukan lampu sebenarnya" (S7).
- Tidak ada tabel >= 4 kolom: per kaki memakai kartu (desktop dan ponsel).

Verifikasi: lihat bagian "Hasil verifikasi S6" di bawah.

Hasil verifikasi S6 (10 Des 2026):
- `bun run tsc --noEmit -p .`: 0 galat. Biome berkas S6 (20 berkas): bersih.
- Tes baru: `tests/deteksi/tile-simpang.test.ts` 8 lulus, `tests/simpang-layar.test.ts` 29 lulus,
  `tests/pantau-simpang-ssr.test.ts` 2 lulus; kontrak (`app-contracts`, `app-routes`, `client-server-imports`) lulus.
- `bun test tests` penuh sekali sendirian: 1753 lulus, 23 dilewati, 0 gagal (1776 tes, 178 berkas, 95 detik). Catatan:
  setelah ringkasan tercetak, pembungkus proses di WSL tidak segera selesai; proses bun.exe sudah tidak ada saat
  diperiksa, pembungkus dihentikan manual. Belum diketahui apakah ini perilaku lama.
- `bun run build` berhasil (folder `build/` dihapus lagi). Tidak ada server dijalankan; tidak ada CCTV dipakai.
- Belum diuji: tampilan browser desktop/ponsel, tile dengan stream nyata, ukuran JPEG/bandwidth nyata, beban encode
  tile 4 kamera, perilaku Ganti/Henti dengan dua penonton nyata.

Perbaikan review S6 (10 Des 2026):
- Encode tile gagal tidak menggagalkan sesi kamera: dicatat aman, pengode tile ditutup, `buatTile` dikosongkan
  (dibuat lagi saat sumber tersambung ulang); deteksi dan penonton lain tetap jalan.
- ffmpeg tile ditutup begitu penonton tile terakhir pergi, dibuat lagi saat ada penonton tile baru.
- `tonton` menolak `SIMPANG_TIDAK_AKTIF` setelah sewa habis (ekor sebelum sesi berhenti); penonton tile yang dilepas
  `ketuk` menerima status `diam`.
- Desktop hanya membuka WebSocket untuk kamera yang benar-benar digambar dan bersesi (`idTileDialirkan`).
- `GET/POST /live-simpang` memuat `bolehHenti` (super-admin atau pemulai; identitas pemulai tidak dikirim). Tombol
  Hentikan hanya untuk mereka; peran lain melihat lencana "Dipantau" bertooltip.
- `SambunganLive` memberi nomor urut tiap pesan: hasil `mulai` satu kamera yang basi dilepas bila niat terakhir tile,
  henti, atau tutup (satu soket tidak bisa berada di dua sesi); galat permintaan basi tidak dikirim.
- Tes tambahan: encode tile gagal, penutupan/pembuatan ulang ffmpeg tile, mse + penonton penuh + tile (tile tanpa
  video/biner/deteksi/frame penuh), ekor sewa + sambung ulang setelah perpanjang, mulaiUlang dengan tile, urutan
  pesan SambunganLive, `bolehHenti`, `idTileDialirkan`.
- Verifikasi: tsc 0 galat, biome bersih, `bun test tests` penuh sekali sendirian 1764 lulus, 23 dilewati, 0 gagal
  (1787 tes, 178 berkas, 95 detik); kali ini proses keluar normal (EXIT 0), jadi tidak dibandingkan dengan `main`.

### S7 (10 Des 2026, cabang `fitur/lampu-bayangan`; belum di-commit)
Status: dikerjakan (kode + tes sintetis + paritas Python). Belum diuji: browser desktop/ponsel, CCTV nyata, server
berjalan. Rincian keputusan, parameter, dan sumbernya: `plan/2026-12-09-mode-bayangan-lampu.md` bagian Hasil.

Berkas baru: `server/bayangan/mesin.ts` (logika murni), `konfig.ts` (env `BAYANGAN_*`), `kontrak.ts` (bentuk
`bayangan` + teks), `koordinator.ts` (instans per simpang, `teeSampel`), `index.ts` (singleton);
`app/lib/simpang/bayangan.ts`, `app/components/simpang/PanelLampuBayangan.tsx`; tes `tests/bayangan/mesin.test.ts`,
`koordinator.test.ts`, `paritas.test.ts` + `tests/fixtures/bayangan/*` (generator Python + 4 fixture),
`tests/simpang-bayangan-klien.test.ts`. Diubah: `server/api/simpang.ts` (`bayangan` di `GET /:id/pantau`, tidak
di-cache), `server/deteksi/koleksi-bawaan.ts` (kait sampel diteruskan ke bayangan), `app/lib/simpang/layar.ts`
(`susunTileDesktop` hanya kaki yang ada + `baris`/`kolom`, `jumlahKolom`), `app/routes/app/pantau-simpang.tsx`,
`app/components/simpang/TileKamera.tsx` (kotak arah kosong dihapus), `app/components/simulasi/DiagramSimpang.tsx`
(`TATA`, `WARNA`, `Lampu`, `Lencana` diekspor untuk dipakai ulang), `app/lib/simpang/api.ts` (`bayangan?`),
`tests/simpang-layar.test.ts`, `tests/simpang-pantau-api.test.ts`, `.env.example`, `CHANGELOG.md`.

Keputusan tampilan (worker, belum dikonfirmasi pemilik):
- Tile = tepat sebanyak kaki berarah; posisi mengikuti arah pada grid 2x2, baris/kolom kosong dirapatkan (3 kaki
  T/S/B = T kanan atas, B kiri bawah, S kanan bawah, satu sel kosong tanpa kotak). Ponsel tetap satu kolom + pemilih.
- Panel Lampu (kolom kanan, di atas ringkasan): lencana mode (Max Pressure/Timer) + label wajib, spanduk mode timer,
  diagram salib (hanya kaki yang ada; garis putus = kaki tanpa data; lencana = hitung mundur), kartu per kaki (warna,
  hitung mundur, datang kend/mnt, antrean model, lencana sumber bertooltip alasan), keputusan terakhir, catatan, dan
  parameter. Hitung mundur lokal diperbarui tiap detik antara poll 3 detik.

Hasil verifikasi (10 Des 2026):
- `bun run tsc --noEmit -p .` (dashboard): 0 galat. Biome 20 berkas yang disentuh: bersih.
- Tes baru: `tests/bayangan/paritas.test.ts` 5 lulus (4 fixture x 1800 tick, cocok per tick dengan Python),
  `mesin.test.ts` 18 lulus (17 tes, satu dibangkitkan untuk 3 dan 4 kaki), `koordinator.test.ts` 12 lulus, `tests/simpang-bayangan-klien.test.ts` 4 lulus,
  `tests/simpang-pantau-api.test.ts` +1 tes bayangan (6 lulus), `tests/simpang-layar.test.ts` diperbarui.
- `bun test tests` penuh sekali sendirian: 1806 lulus, 23 dilewati, 0 gagal (1829 tes, 182 berkas, 90 detik), EXIT 0.
- Fixture dibangkitkan dengan `python3` WSL (bukan `.venv` Windows; logika murni sama). `sumo/` tidak diubah, jadi
  pytest `sumo/tests` tidak dijalankan.
- Tidak ada server dijalankan, tidak ada CCTV dipakai, tidak ada tile/frame dilihat.
- Belum diuji: tampilan browser desktop/ponsel, live simpang nyata dengan 3-4 kamera, kamera putus sungguhan,
  beban tick 1 Hz di server.

Perbaikan review S7 (10 Des 2026): timer dipakai langsung pada titik keputusan berikutnya saat kamera putus (hijau
minimum dihormati; kembali ke MP tetap di batas fase); kaki yang tidak dijalankan batas kamera tampil "Tidak dijalankan"
dan memblokir MP; keadaan kamera dibuang saat instans mulai/berakhir; simpang tanpa kaki berarah tidak memicu jadwal
ulang; hitung mundur hijau MP = waktu ke keputusan berikut; env `BAYANGAN_*` didokumentasikan di `dashboard/README.md`
(`.env.example` diabaikan git, tidak diubah). Cakupan paritas: lihat Hasil plan bayangan. Verifikasi: lihat di bawah.


Verifikasi setelah perbaikan review S7 (10 Des 2026): `bun run tsc --noEmit -p .` 0 galat; Biome berkas yang
disentuh bersih; `bun test tests` penuh sekali sendirian 1815 lulus, 23 dilewati, 0 gagal (1838 tes, 182 berkas, 94
detik), EXIT 0. Masih belum diuji: browser, CCTV nyata, server berjalan.

Tindak lanjut A1 (14 Des 2026, plan `plan/2026-12-09-analisis-pola-lalin.md`): `komposisi.masukPerJenis` kini terisi dari
kolom `masuk_jenis` (null + alasan bila data lama), `arus.pcuPerJam` dari komposisi masuk per jenis (`arus.sumberPcu`
`per-jenis`, bobot placeholder), dan `arus.sumberPcu` baru. Entri S5 di atas ("masukPerJenis: null", "tanpa migrasi")
adalah keadaan 10 Des.
