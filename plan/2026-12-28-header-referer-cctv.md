# Header Referer/Origin per sumber CCTV

Status: selesai (kode dan tes sintetis; belum diuji CCTV nyata)
Tanggal plan: 2026-12-28
Terakhir diperbarui: 2026-12-28

## Tujuan
4 kamera Denpasar (`denpasar-atcs-a045-surabi`, `-a041-gemitir`, `-a017-puputan`, `-a034-kenyeri`) memberi 403 bila
permintaan tanpa header; dengan `Referer` dan `Origin` = `https://atcs.denpasarkota.go.id` memberi 200 (UA browser
tidak perlu). Aplikasi belum pernah mengirim header itu, sehingga live gagal ("Ditolak server kamera (403)" di menu
Server log). Perbaikan: kirim header per sumber di semua jalur, dan jangan menghantam server dengan percobaan ulang
cepat saat 403.

## Keputusan hasil diskusi
- Pemilik memerintahkan "kerjakan" (28 Des 2026).
- Tabel bawaan di kode per awalan id kamera; hanya domain situs publik, bukan host aliran video. Ditambah/ditimpa
  lewat env `CCTV_HEADER_SUMBER` (JSON, divalidasi; rusak = diabaikan dengan peringatan tanpa nilai).
- Kamera tanpa entri tidak mengirim header tambahan.
- Jeda 403 beruntun: 5, 10, lalu 30 menit (tidak naik lagi); galat lain tetap 2..60 dtk; reset saat berhasil.
- Dipasang di jalur sambung ulang di dalam sumber (`ffmpeg.ts`, `aliran-mse.ts`) dan di `pengelola.ts`, karena sambung
  ulang sehari-hari terjadi di dalam sumber, bukan di pengelola.

## Langkah implementasi
1. `server/cctv/header-sumber.ts`: `headerSumber`, `argsHeaderFfmpeg`, `headerFetch`, `uraiEnvHeaderSumber`.
2. Opsi `kameraId` mengalir ke `bangunArgsFfmpeg`, `argsHulu`, `probeStderr`, `argsSnapshot`, `periksaDaftarPutar`,
   `probeDaftarPutar`; id diisi dari `pengelola-bawaan.ts`, `snapshot.ts`, `layanan.ts`, `status.ts`, `tambahan.ts`.
3. `jedaSambungSebab` di `sumber.ts`; dipakai `ffmpeg.ts`, `aliran-mse.ts`, `pengelola.ts`.
4. Tes, CHANGELOG, bagian singkat di `dashboard/CLAUDE.md`.

## File yang terdampak
- Baru: `dashboard/server/cctv/header-sumber.ts`, `dashboard/tests/cctv/header-sumber.test.ts`.
- Diubah: `server/deteksi/{sumber,ffmpeg,aliran-mse,pengelola,pengelola-bawaan}.ts`, `server/cctv/{snapshot,validasi-url,layanan,status,tambahan}.ts`,
  `tools/pilih-cctv.ts`, `tests/deteksi/{sumber,pengelola}.test.ts`.

## Cara verifikasi
- Tes: `bun test ./tests/cctv/header-sumber.test.ts` dan tes terarah lain (lihat Hasil); `bun run tsc --noEmit -p .`; biome.
- Uji CCTV nyata: belum (hanya tes sintetis). Setelah restart, cek menu Server log: 403 harus hilang untuk 4 kamera.

## Risiko dan batasan
- Opsi ffmpeg `-headers` dianggap ikut ke playlist/segmen HLS lanjutan (perilaku ffmpeg); belum dibuktikan di CCTV nyata.
- Jalur lain yang memanggil ffmpeg/fetch tanpa id kamera (probe ukuran `hitung/probe.ts`, `model/nyata.ts`,
  `latih/rekam.ts`, `latih/relay-hls.ts`) belum diberi header; bukan jalur kamera Denpasar langsung.
- Probe "uji URL" untuk alamat yang belum disimpan (belum punya id) tidak membawa header.
- Dengan 403 kini jeda 5 menit, pemulihan setelah perbaikan sisi server bisa tertunda sampai 30 menit (restart sesi
  atau "Hentikan lalu Mulai" membangunkan lebih cepat).

## Perbaikan setelah review (28 Des 2026)
- P2 diperbaiki: penonton yang bergabung ke sesi yang tidur karena 403 membangunkannya (`gabung` di `pengelola.ts`),
  paling sering sekali per 60 dtk; hitungan 403 direset saat dibangunkan.
- P3 diperbaiki: `this.galat` direset di awal tiap putaran (`ffmpeg.ts`, `aliran-mse.ts`); pesan status jeda 403
  menyebut "mencoba lagi dalam N menit" (tanpa URL/header).
- `SumberFfmpegMse` punya opsi uji `pemijah` dan `tidur` (bawaan: `Bun.spawn` dan jeda nyata; perilaku produksi sama).
- P3 redirect (header ikut ke host redirect): risiko DITERIMA; nilai header hanya domain situs publik.
- Cakupan header BELUM ada di `server/hitung/probe.ts`, `server/model/nyata.ts`, `server/latih/rekam.ts`,
  `server/latih/relay-hls.ts` (tidak memegang id kamera); bukan jalur live kamera Denpasar.

## Hasil (diisi setelah selesai)
- Status akhir: selesai di kode dan tes sintetis; belum diuji ke CCTV nyata. Tes tambahan: `tests/deteksi/aliran-mse-403.test.ts`
  (jeda 5/10/30/30 menit, reset saat ada frame, reset galat), tes reset galat di `sumber.test.ts`, tes bangun/pulih/pesan di
  `pengelola.test.ts`.
- Tes terarah lulus: header-sumber (9), tests/log (38), cctv-api (12), cctv-logika (27), cctv-validasi-url (75),
  cctv-tambahan (16), deteksi/pengelola (34), sumber (13), hls-pacing (6), pengelola-mse (5), pilih-cctv (21),
  koleksi-live (24), pabrik-mse-asli (2), tests/cctv (47). `tsc --noEmit` nol galat; biome bersih.
- Tes lama `pengelola.test.ts` "sumber gagal ... 403" menunggu percobaan kedua cepat; diubah menjadi memeriksa tidak ada
  percobaan kedua (jeda 5 menit).
- Tidak diuji: CCTV nyata.
