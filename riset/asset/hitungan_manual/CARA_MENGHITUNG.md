# Cara menghitung kendaraan keluar per menit (K13)

Plan: `../../../plan/2026-11-14-riset-sumo-lampu.md`, K13. Tujuan: menghitung dengan mata kendaraan yang **keluar** dari
antrean timur ke persimpangan, per jenis, per menit, selama ±10 menit dari `riset/asset/videoCoba.mp4`.

## Guna hitungan ini

- **Kalibrasi permintaan di SUMO**: berapa kendaraan per jam yang lewat kaki timur. Tanpa hitungan ini permintaan di
  SUMO sepenuhnya asumsi.
- **Komposisi jenis**: perbandingan motor/mobil/bus/truk dari video, sebagai pembanding komposisi asumsi (K5).
- **Bisa juga jadi kunci untuk penghitung YOLO** (`yolo_traffic.py run` + `evaluate_counts.py`), lihat bagian akhir.

Yang dihitung adalah yang **keluar**, bukan yang datang. Bila antrean tidak habis saat hijau, kedatangan sebenarnya
lebih banyak. Karena itu catat juga di kolom `catatan` bila antrean **tidak habis** saat hijau di menit itu (boleh
dilewati bila repot).

## Jendela waktu

Template `template_k13.csv` sudah berisi 10 baris, satu per menit, **0–600 detik (00:00–10:00)**. Alasannya:

- Menit pertama (0–60 s) sama dengan `riset/asset/clip_60s.mp4`, klip yang biasa dipakai untuk uji YOLO. Jadi menit itu
  sekaligus bisa jadi kunci untuk memeriksa penghitung YOLO.
- Seluruhnya di bagian latih (0–704,6 s), jauh dari bagian uji, dan tidak memakai bagian validasi (710–871 s) yang
  dipakai 20 gambar kunci jawaban target C.
- Belum ada yang menonton video untuk memilih menit yang "menarik"; ini hanya pilihan sederhana.

**Boleh digeser** (mis. bila ada menit yang kameranya terganggu), asal semua tetap di **0–874,8 detik (sebelum 14:34)**.
Ubah `mulai_detik` dan `selesai_detik` di baris itu. Baris tidak boleh tumpang tindih; boleh ada celah.
**Jangan menonton bagian 880,8 detik ke atas (14:40 ke atas)**: itu bagian uji akhir. Skrip ringkasan menolak baris
di atas 874,8 detik.

| menit_ke | waktu di pemutar | menit_ke | waktu di pemutar |
|---|---|---|---|
| 1 | 00:00–01:00 | 6 | 05:00–06:00 |
| 2 | 01:00–02:00 | 7 | 06:00–07:00 |
| 3 | 02:00–03:00 | 8 | 07:00–08:00 |
| 4 | 03:00–04:00 | 9 | 08:00–09:00 |
| 5 | 04:00–05:00 | 10 | 09:00–10:00 |

## Garis "timur" dan yang dihitung

- Garis "timur" ada di **garis henti** (mulut antrean) jalur antrean timur, yaitu jalur tempat kendaraan menunggu lampu
  dan bergerak **ke bawah gambar** menuju persimpangan. Di `config.json` garisnya dari titik (715, 323) ke (1065, 375)
  pada gambar 1280×574: miring sedikit, kira-kira dari 56% ke 83% lebar gambar, sedikit di bawah tengah tinggi gambar.
- Pemutar video biasa tidak menampilkan garis ini. Untuk patokan, putar beberapa detik `riset/asset/hasil_antrean/annotated.mp4`
  (60 detik pertama; garis = kuning tebal, zona = oranye), lalu ingat benda di jalan yang segaris dengan garis itu (marka,
  tepi trotoar, tiang). Bagian garis yang dilewati kendaraan keluar (bagian kanan, di depan zona antrean) sama pada
  garis lama maupun garis yang diperpanjang.
- Hitung kendaraan saat **titik tengah bagian bawahnya** (kira-kira tempat roda menyentuh jalan, di tengah) melewati
  garis dari sisi antrean ke sisi persimpangan. Tiap kendaraan dihitung **sekali**, di menit saat titik itu melewati garis.
- **Tidak dihitung**: kendaraan di lajur kiri yang bergerak ke atas gambar (menjauhi persimpangan, ikut terpotong garis
  yang diperpanjang), kendaraan yang tidak melewati garis, pejalan kaki.

## Jenis kendaraan

Sama seperti `riset/asset/kelas.yaml` dan `riset/asset/pedoman_label.md`:

| Kolom | Termasuk |
|---|---|
| `motor` | sepeda motor apa pun (pengendara + boncengan = 1 motor) |
| `mobil` | sedan, MPV, SUV, **pikap**, angkot, **minibus** (Elf, Hiace), **ambulans van** |
| `bus` | bus sedang dan besar |
| `truk` | truk barang selain pikap (engkel, box, tangki, dump), **mobil damkar** |
| `lainnya` | sepeda, becak, bentor (becak motor), gerobak |

## Cara mengisi

1. Salin `template_k13.csv` menjadi `hitungan_k13.csv` di folder ini (template biarkan kosong).
2. Tonton satu menit, isi satu baris. Isi **semua** kolom `motor, mobil, bus, truk, lainnya` dengan bilangan bulat;
   bila tidak ada, tulis `0` (jangan dikosongkan). `catatan` boleh kosong.
3. Bisa dibuka di Excel. Bila Excel menyimpan dengan pemisah `;` (pengaturan Indonesia), skrip tetap bisa membacanya.
   Simpan sebagai CSV, bukan .xlsx.

Tip: hitung satu jenis per putaran (mis. putaran pertama motor saja, putaran kedua mobil/bus/truk/lainnya). Motor paling
banyak dan paling mudah terlewat. Penghitung tally (aplikasi HP atau coretan di kertas) membantu.

## Memutar video di waktu tertentu

- **VLC** (gratis): `Ctrl+T` lalu ketik waktu (mis. `00:03:00`) untuk lompat. `[` memperlambat, `]` mempercepat,
  `=` kembali normal. `E` maju satu frame (saat dijeda). Spasi = jeda/lanjut.
- **Media Player bawaan Windows**: geser bilah waktu ke menit yang dituju; kecepatan putar ada di menu pengaturan/
  tombol `...` (letaknya beda tiap versi).
- Putar 0,5× atau lebih lambat saat lampu hijau (banyak motor lewat sekaligus). Jeda dan mundur beberapa detik bila
  perlu. Menonton ulang satu menit berkali-kali itu wajar.

## Bila ragu

- **Ragu jenisnya** (kecil, buram, tertutup): pilih yang paling mungkin (di antrean padat biasanya `motor`), tulis di
  `catatan`, mis. `2 ragu motor/sepeda`.
- **Ragu sudah melewati garis atau belum** (tertutup kendaraan lain, tiang, pipa): hitung bila kemungkinan besar sudah
  lewat, tulis di `catatan`.
- **Tepat di batas menit**: masukkan ke menit saat titik tengah bawahnya melewati garis. Bila tidak bisa dipastikan,
  masukkan ke menit yang lebih awal dan tulis di `catatan`.
- **Bagian video terganggu** (kamera goyang, terhalang, terputus): tulis di `catatan`, atau geser baris itu ke menit lain.
- Jangan membuka hasil hitungan program (`events.csv`, `summary.json`) sebelum selesai, agar tidak terpengaruh.

## Setelah selesai

Dari folder `TraficLight`:

```powershell
.\.venv\Scripts\python.exe riset\asset\hitungan_manual\ringkas_k13.py --masukan riset\asset\hitungan_manual\hitungan_k13.csv
```

Keluarannya pendek: jumlah dan komposisi % per jenis, kend/jam rata-rata, menit puncak (kend/jam), dan PCU/jam (bobot
PCU masih placeholder). Skrip menolak sel kosong, angka bukan bilangan bulat, baris tumpang tindih, dan baris di atas
874,8 detik.

### Dipakai sebagai kunci penghitung YOLO

Format `template_k13.csv` (per menit, per jenis) **berbeda** dengan `riset/asset/ground_truth_template.csv`
(`garis,arah,jumlah`, satu angka total per garis dan arah untuk seluruh klip yang diproses `run`). Skrip bisa
menjumlahkan baris di satu rentang dan menulisnya dalam format itu, mis. untuk `clip_60s.mp4` (0–60 s):

```powershell
.\.venv\Scripts\python.exe riset\asset\hitungan_manual\ringkas_k13.py --masukan riset\asset\hitungan_manual\hitungan_k13.csv --ground-truth riset\asset\ground_truth.csv --rentang 0 60
.\.venv\Scripts\python.exe riset\asset\evaluate_counts.py --summary riset\asset\hasil_antrean\summary.json --truth riset\asset\ground_truth.csv
```

Batas `--rentang` harus sama dengan `mulai_detik`/`selesai_detik` baris dan harus sama dengan klip yang diproses YOLO.
Arah: `yolo_traffic.py` sekarang memberi label **`masuk`** pada kendaraan yang datang dari sisi antrean (titik
`"from"` di `config.json`), jadi kendaraan keluar versi K13 dibandingkan dengan `timur/masuk` di `summary.json`
(default `--arah masuk`). Bila label itu kelak dibalik (Tugas C plan MVP, ditunda), pakai `--arah keluar`.
`evaluate_counts.py` hanya membandingkan total, tidak per jenis.
