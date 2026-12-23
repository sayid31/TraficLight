# Pemantauan otomatis adaptif

Status: rencana (aturan kapasitas menunggu konfirmasi pemilik)
Tanggal plan: 2026-12-23
Terakhir diperbarui: 2026-12-23

## Tujuan
Begitu server menyala, simpang yang muat kapasitas langsung dideteksi dan bayangan Max Pressure berjalan sendiri,
tanpa tombol "Mulai live simpang" dan tanpa halaman dibuka. Membuka halaman hanya memasang video penonton (MSE);
deteksi tetap berjalan. Berlaku untuk SEMUA simpang ke depan, bukan hanya satu. Prasyarat untuk
`plan/2026-12-23-mvp-max-pressure-kamera.md`.

## Keadaan kode sekarang
- Sesi live berhenti sekitar 2,5 menit setelah halaman ditutup: sewa jangkar 2 menit
  (`SEWA_SIMPANG_MS`, `dashboard/server/deteksi/koleksi-live.ts:40`) ditambah 30 detik tanpa klien (`koleksi-live.ts:25-28`).
- Hanya satu simpang aktif (`koleksi-live.ts:7`, penolakan `SIMPANG_LAIN_AKTIF`); maksimal `DETEKSI_KAMERA_MAKS`
  kamera (bawaan DML 4, CPU 1; `koleksi-live.ts:12-14`, `koleksi-bawaan.ts:36`).
- Anggaran FPS `DETEKSI_FPS_TOTAL` (bawaan DML 20, CPU 4) dibagi rata; di bawah 3 FPS per kamera = peringatan
  (`LANTAI_FPS_KAMERA = 3`, `koleksi-live.ts:41`).
- Bayangan hanya satu simpang (`dashboard/server/bayangan/koordinator.ts`). Satu `PengelolaLive` per kamera
  (`dashboard/server/deteksi/pengelola.ts:397`); `KoleksiLive` per simpang.

## Keputusan hasil diskusi
Keputusan pemilik 23 Des 2026: tanpa centang/kolom "dipantau". Sistem menyesuaikan sendiri; bila komputer tidak
mampu, sebagian simpang otomatis tidak dijalankan.

Aturan usulan manajer (**menunggu konfirmasi pemilik**):
1. Satu simpang utuh atau tidak sama sekali (Max Pressure butuh semua kaki; bukan per kamera).
2. Prioritas tetap: simpang yang sedang dibuka pengguna diutamakan; sisanya urutan tetap (mis. paling awal
   terdaftar). Tanpa menyala-mati bergantian.
3. Kapasitas dari anggaran nyata: minimal 3 deteksi/dtk per kamera. DML sekitar 18-20 deteksi/dtk total (kira-kira
   6 kamera, atau 1 simpang 4 kamera). Bila terukur <3 selama 1 menit, simpang berprioritas terendah dihentikan dan
   tidak dicoba lagi selama 10 menit.
4. Status jujur di UI: "Tidak berjalan: kapasitas penuh", bukan "BASI".
- Pengecualian opsional di Kelola simpang (bawaan tidak ada) untuk simpang uji atau kamera yang tak boleh dipantau
  terus.
- "Rekam" = catat angka, bukan video. Tombol "Hentikan" tetap ada untuk admin.
- Hubungan dengan rancangan arsitek 16 Des (`plan/2026-12-15-video-mse-dan-ringkasan-pola.md`, tahap 0-6, sekitar
  13-16 hari kerja untuk multi-simpang penuh): ini versi lebih sederhana, tanpa kolom `dipantau`, perkiraan 2-3 hari.
  Ditunda: tampilan kapasitas rapi, simpang kedua, uji ketahanan 24 jam, bayangan multi-simpang. Konteks bayangan:
  `plan/2026-12-09-mode-bayangan-lampu.md`.

## Langkah implementasi
1. Penjadwal kapasitas (logika murni, tanpa ONNX/ffmpeg): menerima daftar simpang berprioritas, anggaran FPS, dan
   ukuran nyata; mengeluarkan simpang yang dijalankan/dihentikan sesuai aturan 1-3.
2. Mulai otomatis saat server menyala lewat `KoleksiLive`, tanpa bergantung pada `perpanjang` dari halaman; jangkar
   internal tetap menjaga sesi.
3. Izinkan lebih dari satu simpang aktif sesuai penjadwal (ubah aturan satu simpang di `koleksi-live.ts`).
4. Sambung ulang otomatis bila kamera putus.
5. Hubungkan bayangan Max Pressure ke simpang yang berjalan otomatis.
6. UI: status "Tidak berjalan: kapasitas penuh"; tombol "Hentikan" admin; pengecualian opsional di Kelola simpang.

## File yang terdampak
- `dashboard/server/deteksi/koleksi-live.ts`, `koleksi-bawaan.ts`, `pengelola.ts` (jalur diperiksa dengan grep).
- `dashboard/server/bayangan/koordinator.ts`.
- `dashboard/server/api/live-simpang.ts`, `dashboard/server/deteksi/gerbang-live.ts`.
- Penjadwal baru di `dashboard/server/deteksi/`; komponen status di `dashboard/app/components/simpang/`.
- `dashboard/CLAUDE.md` baris aturan CCTV ("satu simpang aktif pada satu waktu, maksimal 4 kamera"): perlu diubah
  bila langkah 3 dipakai. Ini keputusan yang **butuh persetujuan pemilik**; steward yang mengubahnya.

## Cara verifikasi
- Tes: `bun test --cwd "<jalur>\dashboard" tests` dengan tes sintetis penjadwal kapasitas (prioritas, ambang <3 selama
  1 menit, jeda 10 menit, simpang utuh); typecheck `tsc --noEmit` nol galat; lint.
- Uji manual: server menyala, tanpa halaman dibuka, 1 jam; simpang berjalan dan bayangan aktif; buka halaman hanya
  memasang video.

## Risiko dan batasan
- Beban 24 jam belum diuji.
- Kamera putus harus tersambung ulang otomatis.
- Syarat layanan pengelola CCTV untuk pemantauan terus-menerus belum diperiksa.
- Aturan CCTV tetap: hanya baca; tanpa video ke disk; URL tidak boleh sampai ke browser, log, atau pesan galat; semua
  tampilan belum diuji di browser/CCTV nyata.
- Di CPU kapasitas hanya 1 kamera, jadi simpang 4 kaki tidak muat (butuh DML).

## Hasil (diisi setelah dikerjakan)
- (kosong)
