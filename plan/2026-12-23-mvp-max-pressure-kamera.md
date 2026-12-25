# MVP Max Pressure dari kamera (satu simpang, 4 kamera)

Status: rencana (kriteria menunggu konfirmasi pemilik)
Tanggal plan: 2026-12-23
Terakhir diperbarui: 2026-12-23

## Tujuan
Keputusan pemilik 23 Des 2026: untuk satu simpang 4 kaki dengan 4 kamera, sistem membaca kondisi lalu lintas dari
kamera dan memilih fase hijau berikutnya dengan Max Pressure. Hasilnya tampil sebagai rekomendasi berlabel
**SIMULASI** (tidak mengendalikan lampu sebenarnya). Dalam uji nyata, rekomendasi harus masuk akal: kaki yang
mendapat hijau = kaki dengan kendaraan menunggu terbanyak. Target selesai: 25 Des 2026.

## Keputusan hasil diskusi
- SUMO (target A/B/C): hasil lama disimpan. Fuzzy tidak lagi syarat MVP, karena simulasi lalu lintas buatan di UI
  (mode bayangan) sudah ada.
- Klaim "lebih baik dari waktu tetap" masih bertumpu pada hasil SUMO lama (+11% s/d +43%, 5 seed, sensor ideal) dan
  model antrean bayangan buatan sendiri dengan arus jenuh 5100 kend/jam, yang berupa **asumsi**. Jangan diklaim
  sebagai bukti.
- DIBEKUKAN (sudah jadi, tidak dikembangkan, bukan syarat MVP): kalibrasi panjang antrean dalam meter, tingkat macet
  T5-T8, marka cat jalan, zona dari kalibrasi, deteksi latar multi-simpang versi lama.
- Masukan Max Pressure = jumlah kendaraan (kendaraan masuk dan di zona antrean per kaki), bukan meter. Satuan
  kendaraan; PCU menyusul (bobot PCU masih placeholder).
- "Rekam" = catat angka (hitungan, keputusan) ke database. Video/frame ke disk tetap dilarang tanpa aksi Rekam
  eksplisit.
- Keputusan lama 9 Des tetap: bayangan memakai kedatangan `masuk`; antrean teramati hanya boleh jadi masukan setelah
  evaluasi dan persetujuan pemilik. Bila MVP memakai "kendaraan di zona" sebagai tambahan, itu perlu dikonfirmasi
  pemilik dan diuji (lihat pertanyaan terbuka).

## Kriteria selesai (terukur; menunggu konfirmasi pemilik)
1. Satu simpang 4 kamera berjalan >=1 jam tanpa halaman dibuka; bayangan Max Pressure aktif (bukan mode timer)
   >=90% waktu.
2. Tiap keputusan tercatat di log: waktu, hitungan per kaki, fase dipilih, tekanan.
3. Pemilik memeriksa 20 titik keputusan; target >80% cocok. Ini uji awal sampel kecil, bukan klaim akurasi umum.
4. Perbandingan sederhana pada log yang sama: kendaraan menunggu rata-rata Max Pressure vs waktu tetap di model
   bayangan (berlabel asumsi).
5. Laporan 2-3 halaman di `laporan/` yang jujur: terbukti vs asumsi.

## Langkah implementasi
1. L1: pemantauan otomatis adaptif (prasyarat), lihat `plan/2026-12-23-pantau-otomatis-adaptif.md`.
2. L2: log keputusan bayangan yang bisa dibaca dan diekspor.
3. L3: alasan pilihan (tekanan per kaki) di kartu Lampu.
4. L4: stabilitas 4 kamera: tidak jatuh ke mode timer.
5. L5: skrip ringkasan untuk kriteria 3 dan 4.
6. L6: laporan.

## File yang terdampak
- `dashboard/server/bayangan/` (`koordinator.ts`, `mesin.ts`, `konfig.ts`, `kontrak.ts`): log keputusan, tekanan per kaki.
- `dashboard/app/components/simpang/PanelLampuBayangan.tsx`: alasan pilihan di kartu Lampu.
- Tabel/migrasi log keputusan di `dashboard/server/db/` (bila perlu); skrip ringkasan baru; `laporan/`.
- Jalur L1 ada di plan pemantauan otomatis.

## Cara verifikasi
- Tes: `bun test --cwd "<jalur>\dashboard" tests` (tes baru untuk pencatatan keputusan dan ringkasan); typecheck
  `tsc --noEmit` nol galat; lint.
- Uji manual pemilik: uji live >=1 jam, lalu periksa 20 titik keputusan.
- Waktu pemilik: sekitar 1-2 jam uji live ditambah memeriksa 20 titik keputusan.

## Risiko dan batasan
- Deteksi baru menangkap sekitar 1/3 motor di antrean padat (belum fine-tune).
- Di CPU, bayangan 4 kaki selalu mode timer (butuh DML).
- Keputusan hanya simulasi; belum ada klaim akurasi; hanya satu simpang.
- Semua tampilan belum diuji di browser/CCTV nyata.
- Isu terbuka (di luar MVP): marka/zona Surabi di live meleset. Analisis 23 Des: penyebab kemungkinan sesi live
  memakai penanda lama, atau lebar/panjang kalibrasi tertukar. Perlu data pemilik.

## Pertanyaan terbuka untuk pemilik
- Konfirmasi kriteria di atas.
- Masukan "kendaraan di zona" boleh dipakai, atau hanya `masuk`?
- Syarat layanan pengelola CCTV Denpasar untuk pemantauan terus-menerus.

## Hasil (diisi setelah dikerjakan)
### L2 dan L3 (25 Des 2026, cabang `fitur/log-keputusan-bayangan`; belum diuji di CCTV nyata)
- L2 (log): tabel `bayangan_keputusan` (migrasi 0008; kolom: id, simpang_id, waktu, detik_simulasi, mode, jenis,
  fase_prev, fase_dipilih, lama_hijau_s, tekanan JSON, masukan JSON, alasan). Dicatat SATU baris tiap hijau berakhir
  (pindah fase), bukan per frame dan bukan tiap titik keputusan "pertahankan" (pilihan paling sederhana). Penyangga
  ditulis per batch tiap 30 dtk (sisa saat instans berhenti); galat tulis dicatat tanpa isi/URL dan tidak mengganggu
  live. Retensi 30 hari (bersih sekali ±1 menit setelah mulai, lalu tiap jam). Endpoint:
  `GET /api/app/simpang/:id/bayangan/keputusan?dari=&sampai=&batas=&format=json|csv` (bawaan 24 jam terakhir, batas
  500, maks 5000 = yang terbaru) dan `.../keputusan/ringkasan?dari=&sampai=` (jumlah, persen waktu mode, distribusi
  fase, pemicu). Semua peran login; 401 tanpa sesi.
- Batasan jujur: "tekanan" = antrean MODEL per kaki (kendaraan), dan di mode timer hanya info. Fase dipilih = fase
  berikutnya urutan tetap (U,T,S,B), bukan "kaki bertekanan terbesar"; alasan menyebut kaki terbesar dan ambang.
  Persen waktu mode (kriteria 1) dihitung dari LAMA HIJAU tiap baris (kuning/semua merah tidak dihitung), jadi
  perkiraan; periode live mati tidak masuk. Sampel tekanan saat "pertahankan" tidak dicatat.
- L3 (kartu Lampu): mode (+ alasan timer), hijau sekarang, "Dipilih karena ..." (field baru opsional `pilihan` di
  `bayangan` pada `/pantau`; kompatibel mundur), batang tekanan per kaki (angka kendaraan). Label SIMULASI tetap.
- Verifikasi: bun test terarah (bayangan, API keputusan, SSR kartu, klien bayangan) 81+ lulus; `tsc --noEmit` 0
  galat; biome bersih berkas diubah. DB sementara (preload); `storage/app.db` tidak disentuh.
- Belum diuji: tampilan di browser, live dengan CCTV nyata, migrasi pada `storage/app.db` (jalan otomatis saat
  server dimulai), beban tulis berjam-jam, suite penuh.
