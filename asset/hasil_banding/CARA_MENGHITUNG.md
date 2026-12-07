# Cara menghitung kendaraan di 20 gambar (kunci jawaban target C)

Folder `hitung/` berisi 20 gambar. Tiap gambar adalah potongan zona "antrean timur" dari satu frame video (bagian
validasi, detik 710–871), diperbesar. Garis kuning tipis = batas zona. Tidak ada kotak atau angka dari model.

## Yang dihitung

1. Hitung kendaraan **di dalam garis kuning**. Patokannya **titik tengah bagian bawah** kendaraan (kira-kira tempat
   roda menyentuh jalan, di tengah). Bila titik itu di dalam garis atau tepat di garis, hitung. Bila di luar, jangan.
2. Kelompokkan per jenis (sama seperti `asset/pedoman_label.md`):

   | Kolom | Termasuk |
   |---|---|
   | `motor` | sepeda motor apa pun (pengendara + boncengan = 1 motor) |
   | `mobil` | sedan, MPV, SUV, **pikap**, angkot, **minibus** (Elf, Hiace), **ambulans van** |
   | `bus` | bus sedang dan besar |
   | `truk` | truk barang selain pikap (engkel, box, tangki, dump), **mobil damkar** |
   | `lainnya` | sepeda, becak, bentor (becak motor), gerobak yang didorong di jalan |

3. Kendaraan yang **tertutup sebagian** (oleh kendaraan lain, tiang, pipa, pohon) tetap dihitung bila masih bisa
   dikenali sebagai kendaraan. Bila titik tengah bawahnya tertutup, perkirakan letaknya.
4. Pejalan kaki, kios, dan benda diam yang bukan kendaraan tidak dihitung. Ragu jenisnya karena kecil/buram: pilih yang
   paling mungkin (di antrean padat biasanya `motor`), lalu tulis di kolom `catatan`.

## Cara mengisi

- Buka `kunci_jawaban.csv` (Excel atau editor teks). Satu baris = satu gambar (kolom `file`).
- Isi **semua** kolom `motor, mobil, bus, truk, lainnya` dengan bilangan bulat. Bila tidak ada, tulis `0` (jangan
  dikosongkan). Kolom `catatan` boleh kosong.
- Jangan ubah kolom `file`, `frame`, `waktu_detik`.
- **Sebaiknya hitung dulu sebelum membuka `deteksi_per_frame.csv` atau `ringkasan_deteksi.csv`**, agar tidak
  terpengaruh angka model.

Setelah selesai, jalankan (dari folder `TraficLight`):

```powershell
.\.venv\Scripts\python.exe asset\banding_detektor.py evaluasi --kunci asset\hasil_banding\kunci_jawaban.csv
```

Hasilnya `evaluasi.csv`: per model, varian, ambang conf, dan jenis kendaraan: MAE (rata-rata selisih mutlak per gambar),
selisih bertanda rata-rata (negatif = model kurang hitung), WAPE (total selisih mutlak ÷ total sebenarnya), dan jumlah
sebenarnya.
