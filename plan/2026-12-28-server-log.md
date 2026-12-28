# Server log (tahap 1 dari 2: backend data log)

Status: selesai (tahap 1 dan 2; tampilan belum dilihat di browser)
Tanggal plan: 2026-12-28
Terakhir diperbarui: 2026-12-28

## Tujuan
Pemilik memerintahkan "buat menu server log supaya terbaca jelas error yang terjadi": live CCTV Denpasar gagal dan
status kamera MATI tanpa alasan yang terlihat. Tahap 1 (dokumen ini) menyiapkan semua data: penyamaran alamat di
semua log, bentuk baris log yang terbaca, level log yang benar, dan alasan galat CCTV yang rinci. Tahap 2 (worker
lain, nanti) membuat API dan UI menu Server log.

## Keputusan hasil diskusi
- Pakai ulang `logBuffer` (ring buffer, `server/mcp/log-buffer.ts`, kapasitas naik 1000 -> 2000) yang sudah menerima
  semua log lewat `server/logger.ts`. Tanpa tabel SQLite.
- Di mode dev, log warn ke atas juga ditulis ke `dashboard/logs/app.log` (sudah di `.gitignore`; di prod sudah ada)
  agar tahan restart. Di `NODE_ENV=test` tidak ada berkas.
- Alamat CCTV tidak boleh bocor ke log: hook pino menyamarkan msg, string di meta (kedalaman 3), dan Error (hanya
  `Nama: pesan`, tanpa stack) memakai registri rahasia turunan alamat; pola `skema://` selalu aktif.
- Alasan galat CCTV baru: `http-403`, `http-429`, `dns` (selain `http-4xx`, `http-5xx`, `batas-waktu`, `jaringan`).
- `waktu` pada `BarisLog` berupa ISO 8601 (UTC), dari `time` pino.

## Langkah implementasi
1. T0 `server/log/format.ts`: tipe `BarisLog`, `ModulLog`, `JenisGalat`, `klasifikasiGalat`, `keBaris`, label jenis.
2. T1 penyamaran: `daftarkanRahasia`/`samarkanLog` (registri maks 5000, regex gabungan ter-cache, varian ter-encode)
   di `server/cctv/penyamaran.ts`; hook di `server/logger.ts`; `urlUntuk` di `server/cctv/layanan.ts` mendaftarkan.
3. T2 status CCTV: alasan rinci di `tools/pilih-cctv.ts` dan `server/cctv/validasi-url.ts` (`GalatUrl.sebab`,
   `HasilProbe.sebab`); `kodeHttp` di `server/cctv/status.ts` dan `GET /api/app/cctv`; label di `app/lib/cctv/api.ts`.
4. T3 level: `server/log/catat.ts` (`catatModul`) dipasang di pengelola/koleksi/latar/bayangan/sampel/cctv;
   `live: sumber gagal` membawa `jenis`, `kodeHttp`, `galatTerakhir`; pesan status live menyebut jenis galat.

## File yang terdampak
- Baru: `server/log/format.ts`, `server/log/catat.ts`, `tests/log/{format,penyamaran-log,catat-modul}.test.ts`.
- Diubah: `server/logger.ts`, `server/mcp/log-buffer.ts`, `server/cctv/{penyamaran,layanan,status,validasi-url,latar-bawaan}.ts`,
  `server/api/cctv.ts`, `server/deteksi/{pengelola,pengelola-bawaan,koleksi-bawaan}.ts`, `server/bayangan/index.ts`,
  `server/sampel/index.ts`, `tools/pilih-cctv.ts`, `app/lib/cctv/api.ts`, tes `cctv-logika`, `cctv-validasi-url`,
  `cctv-api`, `deteksi/pengelola`.

## Cara verifikasi
- `bun test ./tests/log/`, `./tests/cctv-logika.test.ts`, `./tests/cctv-validasi-url.test.ts`,
  `./tests/cctv-api.test.ts`, `./tests/deteksi/pengelola.test.ts` (tes kebocoran memakai URL palsu).
- `bun run tsc --noEmit -p .` (nol galat), `biome check` pada berkas yang diubah.

## Risiko dan batasan
- Bentuk `code` galat fetch Bun untuk DNS belum terverifikasi di mesin nyata (hanya objek galat sintetis dan port
  localhost tertutup); bila beda, galat DNS tampil sebagai `jaringan`.
- `klasifikasiGalat` dan `levelUntuk` memakai kata kunci (heuristik); pesan baru yang tidak mengandung kata kunci
  tetap berlevel info (atau pakai `meta.level`).
- Registri rahasia memotong turunan pendek (host, jalur >= 6, kueri >= 4 karakter); kata umum yang sama dengan nama
  parameter (mis. "token") ikut tersamar di log setelah alamat didaftarkan.
- UI tahap 2 belum dilihat di browser/ponsel; auto-segarkan menggantikan daftar (halaman "log lebih lama" yang sudah dimuat ikut hilang saat segar).

## Tahap 2 (API read-only + UI): selesai 28 Des 2026
- T4: `server/api/log-server.ts` (`GET /api/app/log-server`, `/ringkas`, `/unduh`; super-admin saja; filter level minimum, modul, kamera, sejak, sampai, q, limit maks 500 bawaan 200, sebelum; unduh maks 2000 NDJSON; penyamaran ganda lewat `samarkanLog`), mount di `server/api/app.ts`. Tes `tests/api/log-server.test.ts` (6).
- T5: `app/routes/app/server-log.tsx`, `app/lib/server-log/api.ts`, `app/components/server-log/{FilterLog,TabelLog,DetailLog}.tsx`; `app/routes.ts`, `layout.tsx` (NAV "Server log" `FiTerminal`, `KHUSUS_SUPER_ADMIN`); `tests/app-routes.test.ts` (regex bersama + kasus baru); `dashboard/CLAUDE.md`, `CHANGELOG.md`.
- Tidak ada berkas tahap 1 yang diubah.
- Verifikasi: `bun test ./tests/api/log-server.test.ts` 6 lulus; `./tests/app-routes.test.ts` 10 lulus; `./tests/log/` 35 lulus; `bun run tsc --noEmit -p .` nol galat; `biome check` berkas diubah bersih.
- Belum diuji: tampilan di browser/ponsel, auto-segarkan nyata, unduh dari browser.

## Perbaikan temuan reviewer (28 Des 2026)
- P1: `turunanLog` (penyamaran.ts) hanya mendaftarkan URL utuh, host, jalur/kueri utuh, dan potongan acak (>= 8 berdigit atau >= 16 alfanumerik); kata umum tidak lagi didaftarkan. Regex registri berbatas kata. `logger.ts` tidak menyamarkan `modul`, `jenis`, `level`, `kodeHttp` di tingkat atas.
- P2: registri LRU per alamat dengan hitung rujukan, batas 1500 string; UI memakai nomor permintaan (yang terbaru menang).
- P3: objek non-polos di meta disamarkan; `Object.hasOwn` untuk level; `?q=a&q=b` memakai nilai pertama; `keBaris` memetakan `alasan` ke `jenis`; baris/kartu bisa dipakai keyboard.
- Tes: `./tests/log/` 38, `./tests/api/log-server.test.ts` 6, `./tests/app-routes.test.ts` 10, `cctv-logika` 27, `cctv-api` 12, `deteksi/pengelola` 34 lulus; tsc nol galat; biome bersih.

## Hasil
- Tahap 1 dan 2 selesai; status keseluruhan: selesai pada tingkat kode dan tes, tampilan belum dilihat.
