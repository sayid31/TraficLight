# MVP Max Pressure dari kamera (satu simpang, 4 kamera)

Status: kode MVP selesai (27 Des 2026); uji nyata belum; bukti nyata 0 dari 5 kriteria
Tanggal plan: 2026-12-23
Terakhir diperbarui: 2026-12-27

## Status 27 Des 2026
Ringkasan: kode MVP selesai dan sudah di-merge ke `main` lokal. Bukti nyata: 0 dari 5 kriteria. Belum pernah diuji di
CCTV dan DML nyata. `main` lokal belum di-push (`origin/main` masih `6c8243f`, jauh di belakang).
Tes terakhir pada `f084d91`: 2326 lulus, 23 dilewati, 0 gagal; biome bersih; typecheck lulus. Ini tes sintetis, bukan
bukti uji nyata.

Langkah implementasi:

| Langkah | Isi | Kode | Diuji nyata | Merge ke `main` lokal |
| --- | --- | --- | --- | --- |
| L1 | Pemantauan otomatis adaptif | selesai | belum | `67bc5a0`; perbaikan jeda `f9ab33d` |
| L2 | Log keputusan bayangan | selesai | belum | `60e160c` |
| L3 | Alasan pilihan di kartu Lampu | selesai | belum | `60e160c` |
| L4 | Stabilitas 4 kamera (tidak jatuh ke mode timer) | tidak ada commit khusus; diukur lewat uji nyata | belum | belum diverifikasi |
| L5 | Skrip ringkasan kriteria 3 dan 4 | selesai | belum (belum dijalankan pada log nyata) | `f084d91` |
| L6 | Laporan | kerangka saja; hasil uji kosong | belum | `f084d91` |

Pendukung: Max Pressure memilih fase `45d1656`; tombol Unduh log keputusan (CSV) dan Ringkasan `4cf8efa`; CLAUDE.md
MVP baru `e2390d7`; plan awal `7de70b4`.

Kriteria selesai:

| Kriteria | Kode | Diuji nyata |
| --- | --- | --- |
| 1. >=1 jam tanpa halaman dibuka; Max Pressure >=90% waktu | selesai (L1) | belum |
| 2. Tiap keputusan tercatat di log | selesai (L2) | belum |
| 3. 20 titik diperiksa pemilik, target >80% cocok | alat selesai (`45d1656`, `4cf8efa`, `f084d91`) | belum |
| 4. Max Pressure vs waktu tetap di model bayangan | skrip selesai (`f084d91`) | belum |
| 5. Laporan 2-3 halaman | kerangka selesai (`f084d91`) | belum; menunggu hasil uji |

## Langkah konkret berikutnya
Urutan wajib. Langkah rinci uji ada di `plan/uji.md` (ada checklist di paling atas). Pelaku: Pemilik atau
Manajer/worker.

| No | Pelaku | Perkiraan waktu | Langkah | Selesai bila | Bergantung pada |
| --- | --- | --- | --- | --- | --- |
| P1 | Pemilik | 5 mnt | Salin `dashboard/storage/app.db` sebagai cadangan (server harus mati). Lihat `plan/uji.md` A langkah 6. | Berkas salinan ada di `storage/`. | Tidak ada |
| P2 | Pemilik | 10 mnt | Di PowerShell, dari folder `dashboard`: `$env:DETEKSI_PROVIDER="dml"`, lalu `bun run dev` (DB biasa; jangan isi `DATABASE_FILE`). | Baris `pantau otomatis: simpang dinyalakan` muncul di log. | P1 |
| P3 | Pemilik | 60-70 mnt | Uji 1 jam pemantauan otomatis (`plan/uji.md` B). Catat FPS tiap 10-15 mnt. Tutup tab 10 mnt di tengah uji. | Tabel catatan B terisi; tercatat berapa menit simpang jalan tanpa putus. | P2 |
| P4 | Pemilik | 10 mnt | Periksa mode bayangan lewat tombol Ringkasan di kartu Lampu (`plan/uji.md` C). Target Max Pressure >=90% waktu. | Tabel catatan C terisi; persen Max Pressure tertulis. | P3 (jalan bersamaan) |
| P5 | Pemilik | 40-60 mnt | Klik "Unduh log keputusan (CSV)"; pilih 20 titik dengan aturan tetap; isi tabel penilaian (`plan/uji.md` D). | 20 baris terisi (atau semua baris bila kurang dari 20); persen cocok tercatat. | P3 |
| P6 | Pemilik | 5 mnt | Simpan CSV log dan CSV penilaian dalam satu folder. Pakai `dashboard/storage/uji-mvp/` (`dashboard/storage/` ada di `.gitignore`, baris 32). `_eksperimen/uji-mvp/` TIDAK diabaikan git (hanya `_eksperimen/pm-*`), jadi jangan di-commit bila dipakai. Lalu dari folder `dashboard`: `bun tools/ringkas-uji-mvp.ts kriteria3 --log <log.csv> --penilaian <penilaian.csv>` dan `bun tools/ringkas-uji-mvp.ts kriteria4 --log <log.csv>`. | Kedua perintah mencetak ringkasan tanpa galat. | P5 |
| P7 | Pemilik | 5 mnt | Kirim hasil ke manajer sebagai angka atau teks saja (tabel B, C, D, keluaran skrip). Tanpa gambar kamera, tanpa URL CCTV. | Manajer menerima semua tabel. | P6 |
| M1 | Manajer + writer | 30 mnt | Isi tabel hasil di `laporan/2026-12-mvp-max-pressure-kamera.md`; periksa ulang angka yang bersumber dari manajer. | Laporan memisahkan "terbukti" dan "asumsi"; tiap angka punya sumber. | P7 |
| M2 | Releaser (atas perintah pemilik) | belum diperkirakan | Commit dokumen hasil. | Commit ada di cabang dok, lalu merge `--no-ff`. | M1 |
| M3 | Manajer (HANYA atas perintah pemilik) | belum diperkirakan | Push ke GitHub. Gerbang rahasia dulu: tidak ada `.env`, `urlcctv.csv`, atau host CCTV di yang akan di-push. | Gerbang rahasia lulus; push berhasil. | M2 + perintah pemilik |
| M4 | Manajer | belum diperkirakan | Perbarui PM dashboard (task 49-54 dan task baru MVP). Cadangkan dulu. | Status task sesuai plan ini. | M2 |
| M5 | Manajer -> debugger | bila uji gagal | Kirim log (baris `pantau otomatis:` dan `live simpang:`), nilai `DETEKSI_PROVIDER`, dan JSON `/api/app/live-simpang/pantau-otomatis` ke debugger. Penyetelan ambang (2 kendaraan, 120 dtk, 10-60 dtk) hanya setelah ada data nyata. | Penyebab kegagalan tercatat. | P3, P4, atau P5 gagal |

## Keputusan dan isu terbuka
- Marka Surabi meleset di live (dibekukan, bukan syarat MVP). Hipotesis: sesi live memakai penanda lama, atau
  lebar/panjang kalibrasi tertukar. Belum terbukti; butuh data pemilik (`plan/uji.md` E).
- Deteksi baru menangkap sekitar 1/3 motor di antrean padat.
- Tekanan berasal dari antrean MODEL, bukan antrean kamera. Bobot PCU masih placeholder.
- Multi-simpang bersamaan ditunda (`maksSimpang = 1`).
- Fine-tune Denpasar (T8) menunggu keputusan Colab dan privasi.
- Task 47 (deteksi latar versi lama) digantikan plan pantau otomatis adaptif.
- Syarat layanan pengelola CCTV Denpasar perlu dicek pemilik.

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

### Hasil L5 (27 Des 2026): skrip ringkasan kriteria 3 dan 4

- Skrip `dashboard/tools/ringkas-uji-mvp.ts` (bun, tanpa dependensi baru, tidak membaca `storage/app.db`; input hanya CSV
  hasil unduhan). Perintah: `kriteria3 --log <log.csv> --penilaian <penilaian.csv>` dan `kriteria4 --log <log.csv>`,
  opsi `--format md|json` (bawaan md). Galat masukan (berkas hilang, kolom kurang, CSV rusak, isian `cocok` selain
  ya/tidak) memberi pesan Indonesia dan kode keluar 1.
- Kriteria 3: jumlah titik, persen cocok menurut pemilik (target > 80%), rincian per jenis (tekanan, pengaman-tunggu,
  hijau-maks, hijau-kosong), dan persen "kaki dipilih = tekanan terbesar di log" (titik dinilai dan seluruh log).
  Titik dicocokkan ke log lewat `waktu` (waktu_iso atau waktu_ms, toleransi 1 dtk). Berlabel uji awal sampel kecil.
- Kriteria 4: mesin bayangan (`server/bayangan/mesin.ts`, parameter bawaan `konfig.ts`) dijalankan dua kali pada deret
  kedatangan yang sama: Max Pressure (urutan `tekanan`, pengaman tunggu 120 dtk) vs waktu tetap (mode timer, hijau 20
  dtk). Keluaran: rata-rata dan p95 antrean model per kaki dan total, selisih persen, tunggu maksimum per kaki, jumlah
  pemakaian pengaman tunggu. Berlabel model buatan sendiri, arus jenuh 5100 kend/jam asumsi.
- Batasan: kedatangan direkonstruksi dari `masuk_per_menit` tiap baris (konstan sampai baris berikutnya; log hanya
  mencatat saat pergantian fase), jadi perkiraan kasar; model mulai dari antrean kosong; log yang melewati restart
  server (detik_simulasi turun) ditolak; "waktu tetap" saya artikan mode timer (bukan Max Pressure urutan tetap);
  angka "= tekanan terbesar" pada jenis `tekanan` hampir tautologi (aturannya memang memilih yang terbesar), ukuran yang
  berarti adalah kolom cocok dari pemilik. Belum dijalankan pada log CCTV nyata.
- Verifikasi: `bun test tests/tools/ringkas-uji-mvp.test.ts` 11 lulus (CSV sintetis dibuat dengan `keCsv` asli);
  `tsc --noEmit -p .` 0 galat; biome bersih untuk berkas diubah. Suite penuh tidak dijalankan.
