# sumo/ — simulasi simpang untuk riset algoritma lampu

Bagian dari plan `plan/2026-11-14-riset-sumo-lampu.md` (langkah 1–3: alat, jaringan, permintaan, ukuran awal;
langkah 4: sensor dan pembungkus TraCI; langkah 5: algoritma; langkah 6: pelari eksperimen; langkah 7: uji singkat
per algoritma, lihat bagian "Pelari eksperimen"). Matriks A dan B penuh **belum dijalankan**. 16 Nov (putaran 6):
K20 dan varian MP K23 (b, c) ditambahkan; penyetelan `setel_mp` → `setel_hibrida` → A penuh, **dijalankan pengguna
sendiri** (lihat "Penyetelan"). 17 Nov: isi zona disamakan dengan `QueueMeter` (D2) dan celah teraktuasi bisa disetel
(D3); preset `setel_mp_d2`, `setel_teraktuasi` belum dijalankan.

## Versi alat (dicek 14 Nov 2026)

- Eclipse SUMO 1.28.0 (`sumo.exe`, `netconvert.exe`), `SUMO_HOME = C:\Program Files (x86)\SUMO\`.
- `traci` dan `sumolib` dari `%SUMO_HOME%\tools` **bisa** diimpor dari `.venv` (Python 3.14.2) tanpa memasang paket.
- `libsumo` **tidak bisa**: `_libsumo.pyd` dibangun untuk Python 3.11 (`python311.dll`), galat
  `DLL load failed while importing _libsumo`. Semua skrip memakai `traci` (lebih lambat dari libsumo).

## Isi

| Berkas | Isi |
| --- | --- |
| `sumo_umum.py` | lokasi folder, cari biner SUMO, baris perintah standar (`perintah_sumo`) |
| `cek_alat.py` | cek impor traci/sumolib/libsumo |
| `buat_jaringan.py` | membangkitkan `jaringan/*.nod/.edg/.con/.tll.xml` lalu `netconvert --lefthand` |
| `cek_jaringan.py` | ringkasan jaringan: lajur, lebar, panjang, koneksi, fase |
| `buat_permintaan.py` | vType, komposisi, Webster, arus dari kejenuhan, kedatangan Poisson ber-seed, tulis `.rou.xml` |
| `ukur.py` | `arus-jenuh` dan `lama` (lama satu simulasi + kekekalan + teleport); hasil JSON ke `hasil/` |
| `cek_tabrakan.py` | ringkasan `--collision-output` per jenis, lokasi, pasangan vType |
| `tipe.py` | kontrak data sensor ↔ algoritma: `KAKI`, `BacaanKaki` (16 Nov: + `isi_zona_persen`, `isi_zona_meter`), `BacaanSimpang`, `Aksi` |
| `buat_detektor.py` | membangkitkan `detektor.add.xml` (E2 zona kamera/ideal + E1 garis henti per lajur masuk) |
| `detektor.add.xml` | hasil `buat_detektor.py` (zona kamera 30 m ASUMSI, ideal 200 m) |
| `sensor.py` | lapisan sensor: antrean, keluar, celah, kedatangan per kaki; model galat (target B); `PembacaTraci` |
| `pembungkus.py` | `PengendaliLampu` (hijau min/maks, kuning, semua-merah, merah terlama) + `jalankan` satu simulasi TraCI |
| `uji_singkat.py` | uji singkat pembungkus + sensor (algoritma uji `pindah_tiap_hijau_min` atau dari `algoritma/`); `--gui` = tonton di sumo-gui |
| `algoritma/` | waktu tetap, teraktuasi, Max Pressure, hibrida (fungsi murni) |
| `jalankan_eksperimen.py` | pelari matriks algoritma × permintaan × varian × galat × seed, paralel, bisa dilanjutkan |
| `jaringan/` | `simpang_ikut_lampu.net.xml` (utama), `simpang_jalan_terus.net.xml` (varian K4) + sumbernya |
| `rute/` | berkas rute hasil `buat_permintaan.py` (dibuat saat dibutuhkan, juga oleh pelari) |
| `hasil/` | `arus_jenuh_*.json`, `lama_*.json`; `uji_pembungkus/`; `<nama_eksperimen>/` dari pelari |
| `tests/` | tes sintetis tanpa SUMO |

## Perintah (dari akar repo `TraficLight`)

```powershell
.\.venv\Scripts\python.exe riset\sumo\cek_alat.py
.\.venv\Scripts\python.exe riset\sumo\buat_jaringan.py            # --hijau 25 (program uji)
.\.venv\Scripts\python.exe riset\sumo\cek_jaringan.py
.\.venv\Scripts\python.exe riset\sumo\buat_permintaan.py --kejenuhan 0.9 --seed 0
.\.venv\Scripts\python.exe riset\sumo\buat_permintaan.py --jam-sibuk --skema utama2x --komposisi motor70 --seed 3
.\.venv\Scripts\python.exe riset\sumo\ukur.py arus-jenuh          # ±12 menit
.\.venv\Scripts\python.exe riset\sumo\ukur.py lama --kejenuhan 0.9
.\.venv\Scripts\python.exe riset\sumo\buat_detektor.py            # --kamera 30 --ideal 200
.\.venv\Scripts\python.exe riset\sumo\uji_singkat.py --akhir 900   # algoritma uji, sensor ideal, zona kamera
.\.venv\Scripts\python.exe riset\sumo\uji_singkat.py --akhir 900 --galat --p-motor 0.33 --derau 20
.\.venv\Scripts\python.exe riset\sumo\uji_singkat.py --akhir 900 --algoritma waktu_tetap --zona ideal
.\.venv\Scripts\python.exe riset\sumo\uji_singkat.py --gui --jeda 100 --algoritma hibrida --akhir 1800 --seed 100   # sumo-gui
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --preset A_utama --kering     # daftar sel + perkiraan waktu
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --preset uji_singkat --proses 4
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --ringkas-saja --nama uji_singkat   # tanpa SUMO: CSV + banding
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --preset setel_mp --proses 4        # penyetelan tahap 1 (K23)
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --preset setel_hibrida --proses 4   # tahap 2 (K19), lihat "Penyetelan"
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --preset setel_mp_d2 --proses 4      # D2: (c) isi zona setara kamera
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --preset setel_teraktuasi --proses 4 # D3: celah 2/3/4 s
.\.venv\Scripts\python.exe -m pytest riset\sumo\tests -q
# menjalankan manual satu simulasi (sublane, teleport mati):
sumo --net-file riset\sumo\jaringan\simpang_ikut_lampu.net.xml --route-files riset\sumo\rute\permintaan_x0.90_simetris_utama_s0.rou.xml `
     --end 4200 --step-length 1 --lateral-resolution 0.8 --time-to-teleport -1 --collision.action warn --tripinfo-output trip.xml
```

## Menonton algoritma di sumo-gui (16 Nov 2026)

**Belum diuji dengan layar oleh worker; pengguna yang menjalankan.** Yang sudah dicek hanya tes sintetis
(`tests/test_gui.py`: baris perintah, argumen, teks status, penutupan koneksi dengan objek tiruan).

```powershell
.\.venv\Scripts\python.exe riset\sumo\uji_singkat.py --gui --jeda 100 --algoritma waktu_tetap  --akhir 1800 --seed 100
.\.venv\Scripts\python.exe riset\sumo\uji_singkat.py --gui --jeda 100 --algoritma teraktuasi   --akhir 1800 --seed 100
.\.venv\Scripts\python.exe riset\sumo\uji_singkat.py --gui --jeda 100 --algoritma max_pressure --akhir 1800 --seed 100
.\.venv\Scripts\python.exe riset\sumo\uji_singkat.py --gui --jeda 100 --algoritma hibrida      --akhir 1800 --seed 100 --kejenuhan 1.05
```

- Lampu di layar sekarang dikendalikan **algoritma kita** lewat TraCI (bukan program `waktu_tetap_uji` di jaringan).
  Pembungkus menahan fase dengan durasi 1e6 s, jadi sisa waktu fase yang tampil di sumo-gui tidak bermakna.
- `--jeda` = jeda antar-langkah simulasi dalam milidetik (opsi `--delay` sumo-gui; satu langkah = 1 detik simulasi).
  Bawaan 100 ms (paling cepat ±10× waktu nyata); 1000 = kira-kira waktu nyata; 0 = secepatnya. Jeda juga bisa
  diubah di kotak "Delay" sumo-gui saat berjalan.
- Opsi yang dipasang: `--start true` (langsung berjalan tanpa tombol play), `--quit-on-end false` (jendela tetap
  terbuka di akhir), `--delay <jeda>`. Opsi ini tercantum di `docs/userdoc/sumo-gui.html` SUMO 1.28, tetapi belum
  dicoba di layar.
- Menonton lambat: pakai `--akhir` pendek (mis. 1800 s; pemanasan 600 s tetap dibuang dari metrik). Hasil berlabel
  akhiran `_gui` di `hasil/uji_pembungkus/` (tidak menimpa hasil tanpa layar).
- Seed: 100–104 untuk mencoba-coba/menyetel; 0–9 disimpan untuk evaluasi (jangan dipakai untuk menyetel).
- Hibrida: pada uji singkat seed 0 mode macet baru muncul di 1210 s (X 1,05) dan 1885 s (X 0,9); seed 100–104 belum
  diketahui. Bila sampai 1800 s belum masuk macet, coba `--akhir 2400`.
- Konsol: tiap perpindahan fase dicetak satu baris (waktu, kaki yang selesai hijau dan lamanya, kaki hijau berikutnya,
  alasan; hibrida: `hibrida[normal]`/`hibrida[macet]`, atau `mode ...` bila pindah paksa). Tanpa `--gui` tidak ada
  keluaran tambahan.
- Di akhir simulasi jendela tetap terbuka; ringkasan baru dihitung dan dicetak **setelah jendela ditutup** (Python
  menunggu proses sumo-gui selesai). `detik_nyata` di JSON ikut menghitung lama menunggu itu.
- Bila jendela ditutup di tengah run: koneksi TraCI ditutup, tercetak `jendela ditutup, run dihentikan di detik t;
  metrik tidak ditulis`, tidak ada JSON/CSV yang ditulis, kode keluar 1. Penanganan ini hanya diuji dengan objek
  tiruan.
- Hanya `uji_singkat.py` yang punya `--gui`; pelari `jalankan_eksperimen.py` (paralel) sengaja tidak.

### Tampilan kendaraan (16 Nov 2026, **belum dicek di layar**)

- Bentuk dan warna per kelas (`guiShape`, `color` di `VTYPE`, `buat_permintaan.py`; sudah tertulis di semua
  `rute/*.rou.xml`):

  | Kelas | guiShape | Warna (RGB) |
  | --- | --- | --- |
  | motor | `motorcycle` | hijau `0,200,0` |
  | mobil | `passenger` | oranye `255,160,0` |
  | bus | `bus` | biru `0,140,255` |
  | truk | `truck` | ungu/magenta `200,0,200` |

- Kedua atribut ini hanya untuk gambar di sumo-gui (dokumentasi SUMO: "a vehicle shape for drawing"); perilaku dan
  hasil tidak berubah. Tes `tests/test_tampilan.py` menjaga atribut perilaku vType tetap sama dan memastikan baris
  kendaraan di berkas rute sama persis dengan/tanpa atribut kosmetik.
- Kelas pikap/minibus dan sepeda tidak ada di permintaan sekarang. Bila nanti ditambah (mengubah komposisi dan
  perilaku, perlu plan): pikap/minibus `passenger/van` atau `delivery`, sepeda `bicycle`.
- Saat `--gui`, pembungkus memasang skema tampilan `real world` (`traci.gui.setSchema` di semua view, biasanya
  `View #0`). Nama skema dari `docs/userdoc/sumo-gui.html` dan `docs/userdoc/TraCI/GUI_Value_Retrieval.html` SUMO 1.28.
  Bila gagal (skema tidak ada / tidak terpasang), tercetak satu baris `peringatan: skema tampilan ...` dan run lanjut
  dengan skema bawaan. Tanpa `--gui` tidak ada panggilan `traci.gui`.
- `guiShape` hanya dipakai bila bentuk kendaraan di View Settings → Vehicles = "simple shapes". Belum dicek apakah skema
  `real world` memilih itu; bila kendaraan masih tampil segitiga, pilih manual "simple shapes" di View Settings.

## Jaringan (K3, K4)

- Simpang 4 kaki terisolasi `C`, kaki U/T/S/B 500 m dari pusat (lajur 489 m setelah ruang simpang), lalu lintas kiri.
- Tiap kaki 2 lajur masuk (`X_masuk`) + 2 lajur keluar (`X_keluar`), lebar 3,5 m, batas 50 km/jam (asumsi).
- Lajur 0 = lajur tepi (kiri): belok kiri + lurus; lajur 1 = lajur dalam: lurus + belok kanan. Tanpa putar balik.
  Dari Utara: kiri → Timur, lurus → Selatan, kanan → Barat.
- Lampu `C`: 16 linkIndex (4 per kaki, urutan U, T, S, B), 12 fase: tiap kaki hijau 25 s (program uji
  `waktu_tetap_uji`, siklus 120 s), kuning 3 s, semua-merah 2 s. Satu kaki hijau, tiga lainnya merah.
- Varian `jalan_terus`: belok kiri berstatus `g` (boleh jalan, wajib mengalah) di semua fase, `G` saat fase kakinya.

## Permintaan

- Komposisi utama (K5): motor 84 / mobil 12 / truk 3,6 / bus 0,5 dinormalkan (jumlah 100,1 → 1). `motor70`: motor 70%,
  sisanya dengan rasio mobil:truk:bus yang sama.
- Arah belok: lurus 60%, kanan 20%, kiri 20% — **asumsi**.
- Kedatangan: Poisson per kaki, seed turunan `seed*1000 + indeks kaki`; laju berubah (jam sibuk) dengan penipisan.
- Derajat kejenuhan X (K15): X = Y·C/(C − L), C = 120 s (siklus acuan), L = 4 × 5 s = 20 s. Jadi Y = X·100/120 dan
  q_kaki = s · Y · bobot_kaki / Σ bobot. Dengan pembagian hijau sebanding y pada C = 120, tiap kaki x = X.
- Skema: `simetris` (keempat kaki sama) atau `utama2x` (Timur–Barat 2× Utara–Selatan, K8).
- Jam sibuk: X 0,5 (0–900 s, termasuk pemanasan 0–600) → naik ke 1,05 (1800 s) → tetap (sampai 2700 s) → turun ke 0,5
  (3600 s) → 0,5 sampai 4200 s.
- Webster: C₀ = (1,5L + 5)/(1 − Y), hijau efektif C₀ − L dibagi sebanding y; waktu hilang per fase = kuning + semua-merah
  = 5 s, sehingga hijau tampil ≈ hijau efektif (asumsi). Opsi batas hijau min/maks.

## Parameter vType — ASUMSI, BELUM DIKALIBRASI

| vType | vClass | panjang | lebar | minGap | accel/decel | sigma | tau | lateral |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| motor | motorcycle | 2,0 m | 0,8 m | 0,5 m | 3,0 / 5,0 | 0,5 | 1,0 | latAlignment arbitrary, minGapLat 0,3, maxSpeedLat 1,5, lcPushy 0,5, lcAssertive 2, berangkat posisi lateral acak |
| mobil | passenger | 4,5 m | 1,8 m | 2,0 m | 2,6 / 4,5 | 0,5 | 1,0 | center, minGapLat 0,5 |
| bus | bus | 12 m | 2,5 m | 2,5 m | 1,2 / 4,0 | 0,5 | 1,2 | center, minGapLat 0,5 |
| truk | truck | 8 m | 2,4 m | 2,5 m | 1,3 / 4,0 | 0,5 | 1,2 | center, minGapLat 0,5 |

Simulasi: `--lateral-resolution 0.8` (sublane), `--step-length 1`, `--time-to-teleport -1` (teleport mati),
`--collision.action warn` (tabrakan dicatat, kendaraan tidak dihapus).

Catatan: `tau` motor semula 0,8 s. Karena lebih kecil dari langkah 1 s, model Krauss tidak lagi bebas tabrakan:
1125 tabrakan dalam 30 menit (284 tumpang tindih nyata dengan `--collision.mingap-factor 0`), hampir semua motor→motor.
Dengan `tau` 1,0 s: 0 tabrakan dalam 30 menit X = 0,9. Aturan: `tau` ≥ `--step-length`. Cek dengan `cek_tabrakan.py`.

## Hasil ukur awal (14 Nov 2026)

Lihat bagian di bawah; angka lengkap di `hasil/*.json`.

### Arus jenuh (`ukur.py arus-jenuh`, varian ikut_lampu, seed 0)

- Semua kaki diberi 2000 kend/jam (lewat jenuh), 2700 s, 600 s pertama dibuang; hanya fase yang antreannya masih ada
  di akhir hijau (69 fase). Jendela stabil = detik 5–25 hijau.
- **Arus jenuh per kaki (2 lajur): ±5100 kend/jam = ±1980 PCU/jam** (bobot placeholder `riset/asset/kelas.yaml`); per lajur:
  lajur 0 (kiri+lurus) ±2260, lajur 1 (lurus+kanan) ±2840 kend/jam. Antar-kaki 4740–5520 kend/jam (1910–2010 PCU/jam).
- Lepas per jam hijau tampil (hijau + kuning + semua-merah dibagi hijau 25 s): ±4970 kend/jam = ±1940 PCU/jam.
- Pembanding kasar (dari ingatan, belum dicek): MKJI 1997 S₀ = 600 × lebar efektif ≈ 4200 smp/jam untuk 7 m, jadi PCU/jam
  simulasi ±setengahnya. Nilai ini **sangat tergantung parameter motor asumsi** dan bobot PCU placeholder.
- Dipakai sebagai `ARUS_JENUH_KAKI = 5100` di `buat_permintaan.py` (komposisi utama). Untuk `motor70` arus jenuh dalam
  kend/jam lebih rendah dan **belum diukur**; sementara X untuk `motor70` dihitung dengan 5100 (jadi kejenuhan nyatanya
  lebih tinggi dari label).
- (Ukuran pertama dengan `tau` motor 0,8: 4900 kend/jam = 1950 PCU/jam, dibuang karena tabrakan.)
- Lama ukur ±9 menit waktu nyata (lewat jenuh berat lambat karena antrean panjang).

### Lama satu simulasi (`ukur.py lama`, 70 menit, waktu tetap uji, sublane 0,8, seed 0, 16 CPU logis)

| Skenario | Kendaraan | Tanpa TraCI | Dengan TraCI (langkah 1 s, 17 bacaan/langkah) |
| --- | --- | --- | --- |
| X 0,9 simetris, ikut_lampu | 4460 | 16,7 s | 31,7 s |
| X 0,9 simetris, jalan_terus | 4460 | 16,1 s | 30,0 s |
| X 1,05 simetris, ikut_lampu | 5176 | 33,9 s | 51,5 s |
| jam sibuk utama2x motor70 (program 25 s rata, T/B lewat jenuh) | 3622 | 80,6 s | belum diukur |

- Kekekalan (TraCI, akhir 4200 s): dibangkitkan (depart ≤ langkah terakhir) = tiba + di jaringan + belum masuk, selisih
  0 di ketiga run TraCI. 1–2 kendaraan dengan depart di detik terakhir belum sempat dicoba SUMO (dicatat terpisah).
- Teleport: 0 (teleport dimatikan). Belum masuk di akhir: 0. `departDelay` rata 0,5 s (pembulatan langkah).
- Tabrakan (`collision.action warn`): 3 (X 0,9), 5 (jalan_terus), 12 (X 1,05; semuanya motor→motor, juga 12 dengan
  `mingap-factor 0`), 4 (jam sibuk). Kecil dibanding ±4500–5200 kendaraan, tetapi dicatat.
- Perkiraan total (algoritma akan menambah bacaan TraCI; dipakai 30–55 s per run, lebih lama bila lewat jenuh berat):
  A ±450–600 run ≈ 4–9 jam berurutan; B ±600 run ≈ 5–9 jam berurutan. Dengan 4 proses paralel ±1–2,5 jam masing-masing
  (belum diuji paralel). Skenario lewat jenuh berat (mis. jam sibuk dengan rencana yang tidak cocok) bisa 2–3× lebih lama.
- `libsumo` (lebih cepat) tidak bisa dipakai di Python 3.14.

## Sensor dan pembungkus TraCI (plan langkah 4, 16 Nov 2026)

### Detektor (`buat_detektor.py` → `detektor.add.xml`, K6)

- Per lajur masuk (8 lajur): E2 `e2_kamera_<kaki>_<lajur>` dan `e2_ideal_<kaki>_<lajur>` dari garis henti ke hulu, E1
  `e1_<kaki>_<lajur>` 0,1 m sebelum garis henti. Keluaran berkas detektor dibuang (`file="NUL"`); dibaca lewat TraCI.
- **Zona kamera 30 m = ASUMSI kasar**: dari 1 frame (`riset/asset/hasil_banding/cek/panjang_zona.jpg`) zona antrean timur
  kira-kira sepanjang 4–5 mobil berbaris × 6,5 m (±8–9 baris motor). Bukan diukur. Bisa diubah: `--kamera <m>`.
- Zona ideal 200 m (K6). Lajur 489 m, jadi antrean sebenarnya bisa lebih panjang dari kedua zona.

### Lapisan sensor (`sensor.py`)

Algoritma hanya membaca `BacaanSimpang` dari sensor, tidak dari TraCI. Definisi (ASUMSI):

- Antrean satu lajur: jarak garis henti → ujung belakang kendaraan berhenti (< 1,39 m/s) terjauh dalam rantai kendaraan
  berhenti berjarak ≤ 10 m, mulai dari kendaraan berhenti terdekat ke garis henti (ambang = default E2 SUMO). Hanya
  kendaraan yang bagian depannya di dalam zona; mentok di panjang zona. Saat hijau, kendaraan depan yang sudah bergerak
  tidak memutus antrean (yang diukur ujung belakang antrean).
- Antrean kaki: meter dan % zona = **maksimum** antar-lajur (kamera melihat kaki sebagai satu zona); PCU = **jumlah**
  antar-lajur (bobot placeholder `riset/asset/kelas.yaml`).
- Keluar = kendaraan meninggalkan E1 (bukan saat masuk, karena kendaraan pertama yang berhenti sudah menutupi E1 saat
  merah). Celah = detik sejak E1 kaki itu terakhir ditempati kendaraan (terdeteksi).
- Kedatangan per menit = (perubahan jumlah kendaraan di zona + keluar) dalam jendela 60 s; batas bawah saat zona penuh;
  nilai negatif (akibat galat) dipotong 0.
- `lama_merah_s`, `fase_hijau`, `tahap`, `lama_tahap_s` diisi dari pengendali lampu.
- **Isi zona** (K23 c; field `isi_zona_persen`, `isi_zona_meter`): **semua** kendaraan dihitung (berhenti maupun
  bergerak). Sejak 17 Nov 2026 (D2) bawaannya **setara `QueueMeter` kamera** (`sensor.pita_isi`, aturan ditiru dari
  `riset/asset/yolo_traffic.py`, `riset/asset/` tidak diubah):
  - zona dibagi pita sepanjang `isi_pita_m` = **1,5 m** (zona kamera 30 m / 20 pita bawaan `--strips`); zona 200 m:
    panjang pita sama → 133 pita (pilihan: celah antar-kendaraan bermakna dalam meter, jadi meter per pita dan celah
    dibuat sama; 20 pita × 10 m akan membuat celah boleh 20 m);
  - pita terisi bila tertutup kendaraan ≥ 0,3 bagian (`--strip-thresh`) di **salah satu lajur** (selang kendaraan per
    lajur digabung, tumpang tindih tidak dihitung dua kali; lajur tidak dijumlah) — kamera melihat semua lajur kaki
    sebagai satu zona (ASUMSI; fraksi piksel kamera juga dipengaruhi lebar dan tinggi kendaraan);
  - isi = pita terisi bersambung dari garis henti; celah sampai round(`isi_celah_m` / lebar pita) pita kosong
    (**3 m = 2 pita**, `--gap-strips`) masih bersambung; pita kosong di depan garis henti ikut hitungan celah yang sama
    (QueueMeter tidak punya aturan "pita pertama" tersendiri);
  - dilaporkan sebagai pita terisi ÷ jumlah pita (% dan meter); mentok 100 %.
  - Pita kamera sama tebal dalam piksel, jadi pita jauh sebenarnya lebih panjang dalam meter (perspektif); di SUMO
    semua pita dianggap sama panjang (belum dikalibrasi).
  - Definisi lama (16 Nov 2026, dipakai `setel_mp` dan `setel_hibrida`): `isi_pita_m=0` + `isi_celah_m=10`: rantai
    kontinu per lajur (kendaraan pertama ≤ 10 m dari garis henti, berikutnya ≤ 10 m dari ujung rantai), per kaki =
    maksimum antar-lajur. Saat arus renggang definisi baru membaca lebih rendah (tes
    `test_definisi_baru_lebih_rendah_saat_arus_renggang`).
  - Galat sama seperti antrean %: derau (aliran acak sendiri, `derau-isi-<seed>`), potong 0..100, pita, dan
    `antrean_dari_deteksi`; dengan definisi pita, pembulatan sesudah derau memakai pita isi zona sendiri (30 m: 20).
  - Parameter `Sensor(..., isi_celah_m=3.0, isi_pita_m=1.5, ambang_pita_isi=0.3)`; `pembungkus.jalankan(opsi_isi=...)`;
    JSON run mencatat `zona.isi_celah_m`, `zona.isi_pita_m`, `zona.isi_jumlah_pita`. `uji_singkat.py` memakai bawaan
    baru. Tes: `tests/test_isi_zona_d2.py` (300 deretan acak = aturan `QueueMeter` yang ditulis ulang di tes, celah tepat
    di batas, pita depan kosong, kendaraan bergerak, mentok 100 %, gabung lajur, definisi lama).

**Perubahan kontrak 16 Nov 2026:** `BacaanKaki` mendapat dua field di **akhir** dengan nilai bawaan 0
(`isi_zona_persen`, `isi_zona_meter`). Kode/tes lama yang membuat `BacaanKaki` tanpa field ini tetap jalan (nilainya 0).
Algoritma yang memakai satuan `isi_persen` harus diberi bacaan dari `sensor.py` versi ini.

Model galat (`ModelGalat`, target B; `galat=None` = sensor ideal, bacaan detektor apa adanya, tanpa pita):

- Deteksi per kendaraan: rantai Markov 2 keadaan per kendaraan, peluang stasioner p per kelas (`p_kelas`), motor boleh
  berbeda per kaki (`p_motor_per_kaki`, bias antar-kaki). `tau_s` = rata-rata lama satu episode (terdeteksi atau
  terlewat digabung): lama terdeteksi 2·τ·p, terlewat 2·τ·(1−p); τ bawaan 10 s (**ASUMSI**). Bila peluang pindah per
  langkah > 1, keduanya diskalakan sama (p tetap tepat, episode lebih panjang). Bukan acak per langkah.
- Kendaraan terlewat tidak dihitung keluar, tidak menutup celah, tidak masuk jumlah zona (kedatangan) dan PCU.
- Antrean meter/% secara bawaan **tidak** dipengaruhi deteksi, karena `QueueMeter` memakai selisih piksel dengan latar,
  bukan YOLO. `antrean_dari_deteksi=True` membuat antrean hanya dari kendaraan terdeteksi (varian).
- Derau antrean: Gaussian ber-seed (`derau_persen`, % zona), bebas per langkah (bawaan) atau AR(1) (`tau_derau_s`),
  dipotong 0..100, lalu dibulatkan ke pita seperti `QueueMeter` (20 pita, pita terisi bila tertutup ≥ 0,3).
- Seed galat (`seed`) terpisah dari seed permintaan/SUMO. Sensor mati tidak dimodelkan (K7).

### Pembungkus (`pembungkus.py`)

- Program lampu dikendalikan sendiri lewat `setPhase` + `setPhaseDuration(1e6)` pada 12 fase jaringan: hijau kaki i =
  fase 3i, kuning 3i+1, semua-merah 3i+2 (varian `jalan_terus` tetap memakai state `g` belok kiri dari jaringan).
- `PengendaliLampu` (murni): hijau min 10, maks 60, kuning 3, semua-merah 2, keputusan tiap 5 s (algoritma dipanggil
  saat hijau = 10, 15, 20, … s), merah terlama 150 s (`ParamLampu`). Algoritma: `Algoritma(nama, putuskan,
  keadaan_awal, param)` atau `algoritma_dari_modul(algoritma.<modul>)`.
- Merah terlama, perilaku sederhana yang dipilih: setelah hijau min, pindah paksa bila ada kaki merah ke-d berikutnya
  dalam urutan yang lama merahnya + 5 s + (d−1) × (hijau min + 5 s) ≥ 150 s. Urutan tetap tidak diubah; dalam urutan
  tetap kaki paling lama merah memang selalu kaki berikutnya, jadi tidak ada bentrok. Pandangan ke depan (d > 1) perlu
  di siklus pertama, saat semua kaki mulai merah bersamaan di t = 0. Hijau min menang atas merah terlama.
- Alasan perpindahan dihitung per `hijau_maks`, `merah_maks`, `algoritma`; teks alasan lengkap di `fase_<label>.csv`.
- Keluaran per run (`run_<label>.json`), metrik hanya setelah pemanasan (bawaan 600 s, K15/K16):
  - tundaan rata-rata per kendaraan = `timeLoss + departDelay` dari tripinfo (termasuk kendaraan yang belum tiba,
    `--tripinfo-output.write-unfinished`) dan `akhir − depart` untuk kendaraan belum masuk jaringan; kendaraan dengan
    depart rencana di [pemanasan, akhir − 1];
  - waktu tunggu persentil 95 = `waitingTime + departDelay` (definisi sama untuk yang belum masuk);
  - antrean terpanjang sebenarnya (seluruh lajur 489 m, definisi antrean di atas, bukan dari sensor);
  - kendaraan lolos per jam (melewati garis henti, dari perpindahan lajur kendaraan);
  - teleport, tabrakan (`--statistic-output`), kekekalan seperti `ukur.py`, ringkasan lampu, diagnosa sensor
    (selisih antrean sensor vs sebenarnya terpotong zona; rasio keluar sensor/sebenarnya).
  - (16 Nov 2026) `metrik_per_kaki` per kaki asal U/T/S/B (dari edge pertama rute kendaraan): `kendaraan_dinilai`,
    `kendaraan_tanpa_data`, `tundaan_rata_s`, `tunggu_p95_s`, `tunggu_rata_s` (definisi sama persis dengan metrik total,
    hanya kendaraan kaki itu), `antrean_terpanjang_m` (sama dengan `antrean_terpanjang_per_kaki_m`, setelah pemanasan),
    `merah_terlama_teramati_s` (sepanjang run termasuk pemanasan, sama seperti `lampu.merah_terlama_teramati_s`; maksimum
    antar-kaki = nilai total). `keadilan_kaki`: `kaki_terburuk`, `tundaan_kaki_terburuk_s`, `kaki_terbaik`,
    `tundaan_kaki_terbaik_s`, `rasio_tundaan_kaki` (terburuk/terbaik; kosong bila terbaik 0 s), `kendaraan_tanpa_kaki`
    (harus 0). Metrik total tidak berubah. **Baru terisi di run yang dijalankan setelah 16 Nov 2026** (run uji singkat
    yang ada belum punya field ini).
- Pembacaan TraCI memakai langganan (subscription): satu panggilan per jenis per langkah.
- Pilihan tambahan `jalankan` (16 Nov, untuk pelari): `label_traci` (label koneksi; port dipilih otomatis oleh
  `traci.start` dan dicoba port lain bila gagal), `fase_log` (`csv` bawaan / `gz` / `tidak`), `tulis_json` (False =
  pemanggil menulis JSON sendiri). `lampu` di hasil kini juga berisi `hijau_min_teramati_s` dan `hijau_maks_teramati_s`.

### Uji singkat (16 Nov 2026, X 0,9 simetris, seed 0, ikut_lampu, sublane 0,8, hasil di `hasil/uji_pembungkus/`)

| Run | Lama nyata | Tundaan rata | Tunggu p95 | Antrean terpanjang | Lolos/jam | Teleport | Tabrakan | Kekekalan |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 900 s, algoritma uji (hijau 10 s), sensor ideal, zona kamera | 7,8 s | 61,2 s | 112 s | 81 m | 3444 | 0 | 1 | selisih 0 |
| 900 s, algoritma uji, galat p motor 0,33, τ 10 s, derau 20 %, pita 20 | 8,2 s | 61,2 s | 112 s | 81 m | 3444 | 0 | 1 | selisih 0 |
| 4200 s, `waktu_tetap` (worker algoritma), sensor ideal, zona kamera | 39,1 s | 70,8 s | 122 s | 87 m | 3792 | 0 | 3 | selisih 0 |

- Metrik 900 s hanya dari 300 s setelah pemanasan (311 kendaraan): **uji jalan, bukan hasil**. Algoritma uji selalu
  pindah sehingga galat sensor tidak mengubah lampu (metrik sama persis, seperti seharusnya).
- Galat bekerja: rasio keluar terdeteksi 0,31–0,48 per kaki (harapan 0,84 × 0,33 + 0,16 ≈ 0,44); selisih antrean
  sensor vs sebenarnya 2,9–4,3 m rata-rata (zona 30 m). Sensor ideal: selisih ≈ 0, rasio keluar 1,0 (900 s);
  run 15 menit `max_pressure` zona ideal memberi rasio 0,98–1,01 (beda waktu di batas pemanasan dan kendaraan
  sublane yang tercatat di dua lajur, belum diselidiki lebih jauh).
- Tidak ada galat TraCI. Lama 70 menit dengan sensor + pengendali ±39 s (mirip `ukur.py lama` dengan TraCI).

### Belum diuji / batasan

- Zona kamera 30 m dan τ deteksi 10 s adalah asumsi; derau antrean nyata belum diketahui (MVP Tugas D).
- Definisi antrean (rantai kendaraan berhenti) belum dibandingkan dengan `jamLengthInMeters` E2 SUMO.
- Algoritma uji hanya untuk pembungkus; kinerja algoritma sungguhan dan sapuan B belum dijalankan.
- Interval keputusan 5 s membuat hijau waktu tetap dibulatkan ke kelipatan 5 s setelah hijau min.
- Jalan paralel, X 1,05, dan jam sibuk sudah dijalankan lewat pelari (lihat "Pelari eksperimen").

## Algoritma (`algoritma/`, plan langkah 5, 16 Nov 2026)

Fungsi murni tanpa TraCI: `putuskan(bacaan: BacaanSimpang, keadaan, param) -> (Aksi, keadaan_baru)` (kontrak di
`tipe.py`). Dipanggil pembungkus tiap 5 s hanya saat hijau dan hijau ≥ hijau min; `Aksi.pindah=True` = akhiri hijau,
lanjut ke fase berikutnya (urutan tetap U → T → S → B). Hijau min 10 / maks 60, kuning 3, semua-merah 2, merah terlama
150 s ditegakkan pembungkus, bukan algoritma. Tiap modul punya `Param`, `param_awal()`, `keadaan_awal(param)`,
`putuskan()`; daftar modul di `algoritma.ALGORITMA`. Deterministik (tanpa acak/waktu sistem; kaki diiterasi menurut
`KAKI`, bukan urutan dict). Uji SUMO baru uji singkat 1 seed (lihat "Pelari eksperimen"); belum ada hasil A.

| Berkas | Aturan | Param (nilai awal) | Keadaan |
| --- | --- | --- | --- |
| `waktu_tetap.py` | pindah bila lama hijau ≥ hijau rencana fase itu | rencana Webster dari `buat_permintaan.rencana_webster`, dibulatkan ke kelipatan 5 s | tidak ada |
| `teraktuasi.py` | pertahankan selama `celah_s` kaki hijau < celah, pindah bila ≥ celah | `celah_maks_s` 3 (pelari: `celah_teraktuasi_s`, D3) | tidak ada |
| `max_pressure.py` | (1) bila `tahan_bila_mengalir`: pertahankan selama `celah_s` kaki hijau < 3 s; (2) bila `pindah_bila_kosong`: pindah bila tekanan fase hijau kosong (≤ 0) dan ada fase lain > 0; (3) pertahankan selama (tekanan terbesar fase lain − tekanan fase berjalan) ≤ ambang; tekanan fase = antrean kaki itu (isi hilir = 0) | `satuan` persen/meter/pcu/isi_persen; `ambang_histeresis` 10 % / 10 m / 2 PCU / 10 % isi (**usulan, belum disetel**); `belok_kiri_ikut_lampu`; `pindah_bila_kosong` True (K20); `tahan_bila_mengalir` False (K23 b) | tidak ada |
| `hibrida.py` | normal = waktu tetap, macet = Max Pressure | X 80 %, Y 50 % (**usulan**), jeda 120 s, `macet_per_kaki` | `Keadaan` (mode, pencacah) |

Rencana waktu tetap bawaan (`param_awal`): permintaan sedang = **X 0,75 (asumsi)**, s = 5100 kend/jam/kaki.

| Skema | Hijau Webster (s) | Hijau dibulatkan (s) | Siklus (s) |
| --- | --- | --- | --- |
| simetris X 0,75 | 18,33 tiap kaki (C₀ 93,3) | 20 / 20 / 20 / 20 | 100 |
| utama2x X 0,75 | U/S 12,22, T/B 24,44 | 10 / 25 / 10 / 25 | 90 |
| simetris X 0,9 (pembanding) | 30 tiap kaki (C₀ 140) | 30 / 30 / 30 / 30 | 140 |

Pembulatan: ke kelipatan 5 s terdekat, setengah ke atas, lalu dipotong ke 10–60 s; hijau sebelum pembulatan dan
selisihnya ada di `Param.hijau_mentah_s` / `Param.pembulatan_s`. Bila jadwal panggilan pembungkus tidak sejajar
dengan awal hijau, hijau nyata = keputusan pertama yang ≥ rencana.

Hibrida:

- Masuk macet: `antrean_persen` ≥ X selama ≥ 120 s berturut-turut. Bawaan: kaki yang **sama** harus terus ≥ X
  (`macet_per_kaki=True`); `False` = antrean terbesar kaki mana saja (boleh berganti kaki).
- Keluar ke normal: semua kaki < Y selama ≥ 120 s berturut-turut. Pencacah memakai `bacaan.waktu`; satu bacaan yang
  tidak memenuhi syarat mengulang pencacah. Di antara bacaan (kuning, semua-merah, awal hijau ±15 s) kondisi dianggap
  sama dengan bacaan terakhir.
- Syarat terpenuhi → `mode_tertunda` (tetap berlaku walau kondisi lalu berubah), diterapkan pada keputusan pertama
  fase hijau berikutnya. Hijau yang berjalan diselesaikan dengan mode lamanya. Saat mode berganti, pencacah syarat
  keluar mulai dari nol.
- Kembali ke normal: waktu tetap melanjutkan dari fase berjalan dengan hijau rencana fase itu; siklus tidak diulang
  dari U.

Keterbatasan:

- Teraktuasi: celah hanya diperiksa tiap 5 s; celah ≥ 3 s di antara dua keputusan bisa terlewat.
- Max Pressure: `belok_kiri_ikut_lampu=False` **belum berpengaruh**, karena sensor hanya memberi antrean per kaki,
  bukan per gerakan (porsi belok kiri tidak dikarang). Di jaringan jalan terus belok kiri sebagian besar tidak ikut
  mengantre, jadi antrean terukur sudah sebagian besar tanpa belok kiri.
- Max Pressure: bila semua antrean hampir sama, hijau dipertahankan sampai hijau maks. Sejak 16 Nov 2026 (K20,
  `pindah_bila_kosong=True` bawaan): fase hijau "kosong" = tekanan ≤ 0 dalam satuan yang dipakai (toleransi 1e-9);
  bila kosong dan ada fase lain > 0 → pindah walau selisih < ambang. Bila **semua** fase kosong → pertahankan (tidak
  ada yang menunggu; pindah hanya membuang 5 s kuning + semua-merah; hijau maks tetap berlaku). `False` = perilaku
  lama (sebelum 16 Nov: hijau kosong dipertahankan bila fase lain kalah < ambang). Berlaku juga di MP dalam hibrida.
- Max Pressure varian K23 (16 Nov 2026), dipilih di penyetelan: (b) `tahan_bila_mengalir=True`: hijau tidak dipotong
  selama kendaraan masih lewat garis henti (`celah_s` kaki hijau < 3 s, sama dengan teraktuasi), diperiksa **sebelum**
  K20 dan aturan tekanan; hijau maks dan merah terlama tetap ditegakkan pembungkus (dites). (c) `satuan="isi_persen"`:
  tekanan = isi zona (berhenti + bergerak). Hibrida: syarat mode tetap dari `antrean_persen`, apa pun satuan MP-nya.
- Max Pressure urutan bebas (K11, bila sempat) belum bisa dinyatakan dengan `Aksi` (hanya "pindah ke fase
  berikutnya"); `max_pressure.fase_tekanan_tertinggi()` disediakan untuk bila kontrak diperluas.

Tes: `tests/test_algoritma_waktu_tetap.py` (Webster hitungan tangan, pembulatan, teraktuasi),
`tests/test_algoritma_max_pressure.py` (tekanan, histeresis tepat/di bawah/di atas ambang, satuan PCU/meter; 16 Nov:
K20 pindah/semua kosong/False, K23 b tahan < 3 s dan tunduk hijau maks di `PengendaliLampu`, K23 c isi zona),
`tests/test_algoritma_hibrida.py` (pencacah 119/120 s, tidak pindah mode di tengah hijau, kembali normal, simulasi mini,
determinisme semua algoritma). Simulator mini di `tests/bantu_algoritma.py` hanya meniru pembungkus untuk tes.

## Pelari eksperimen (`jalankan_eksperimen.py`, plan langkah 6, 16 Nov 2026)

Memakai ulang `pembungkus.jalankan`, `sensor.ModelGalat`, `algoritma/`, `buat_permintaan.buat`. Logika algoritma tidak
diubah; pelari hanya membentuk `Param` dari kunci sel.

### Matriks

- Satu **sel** = semua dimensi kecuali seed (`Sel`): `algoritma`, `permintaan` (`x0.50` / `x0.75` / `x0.90` / `x1.05` /
  `jamsibuk`), `belok_kiri` (`ikut_lampu` / `jalan_terus`, K4), `zona` (`kamera` / `ideal`, K6), `skema` (`simetris` /
  `utama2x`, K8), `komposisi` (`utama` / `motor70`, K5), `satuan` (`persen` / `meter` / `pcu` / `isi_persen`, K10/K23;
  MP dan hibrida), `pindah_bila_kosong` (K20, bawaan True) dan `tahan_bila_mengalir` (K23 b, bawaan False) untuk MP dan
  hibrida,
  parameter yang belum diputuskan pengguna: `wt_kejenuhan` (rencana waktu tetap dari X ini, bawaan 0,75, K18),
  `macet_per_kaki` (hibrida, bawaan True, K19), `ambang_histeresis` (MP/hibrida; kosong = 10 % / 10 m / 2 PCU),
  `hibrida_x` / `hibrida_y` (80 / 50 %), dan galat sensor untuk B: `p_motor`, `derau_persen`, `bias_kaki` (kosong =
  p_motor di semua kaki; mis. `T` = p_motor hanya di kaki T, kaki lain 1,0), `tau_deteksi_s` (10 s).
- (17 Nov 2026) `isi_celah_m` (bawaan 3,0) dan `isi_pita_m` (bawaan 1,5; 0 = tanpa pita): definisi isi zona (D2), hanya
  untuk MP/hibrida dengan `satuan=isi_persen` (sel lain: kosong). `celah_teraktuasi_s` (bawaan 3,0; D3): ambang celah
  teraktuasi, hanya untuk teraktuasi. Label `varian`: `MP (c) isi zona % (pita 1.5 m, celah 3 m), ...` atau
  `... (lama: celah 10 m, tanpa pita) ...`; `teraktuasi, celah 2 s`.
- Dimensi yang tidak berlaku dikosongkan (mis. `satuan` untuk waktu tetap), jadi sel yang sama tidak terhitung dua kali.
  `id_sel` = nama terbaca + 8 karakter hash semua kunci; `id_run` = `id_sel` + `_s<seed>`. Tanda nama baru: `tahan`,
  `isi_persen`.
- Field yang ditambah 16 Nov (`pindah_bila_kosong`, `tahan_bila_mengalir`) tidak ikut hash bila bernilai "perilaku
  lama" (None/False), jadi id run lama tetap sama (dicek: 13 JSON di `hasil/` cocok). JSON lama tanpa field ini dibaca
  sebagai perilaku lama: MP/hibrida lama = `pindah_bila_kosong=False` (run lama memang tanpa K20). Akibatnya MP/hibrida
  dengan bawaan baru (K20 True) mendapat id baru dan dijalankan ulang; `--atur pindah_bila_kosong=false` memakai lagi
  run lama.
- Sama untuk field 17 Nov: `isi_celah_m` = 10 dan `isi_pita_m` = 0 (definisi isi zona lama) dan `celah_teraktuasi_s` =
  3 tidak ikut hash; JSON lama tanpa field ini dibaca sebagai nilai lama (dicek: 148 JSON di `hasil/` cocok id-nya;
  `--ringkas-saja` untuk `uji_singkat`, `uji_singkat_tambahan`, `setel_mp`, `setel_hibrida` jalan, angka tidak berubah,
  label `varian` sel isi zona kini berakhiran "(lama: celah 10 m, tanpa pita)", teraktuasi "teraktuasi, celah 3 s").
  Dampak: sel (c) / hibrida isi zona dengan bawaan baru mendapat **id baru**. Menjalankan ulang `setel_mp` atau
  `setel_hibrida` ke folder lama akan menambah sel definisi baru sebagai sel terpisah (id dan label beda, tidak
  tercampur dalam satu baris `per_sel`), tetapi sebaiknya pakai folder sendiri (`setel_mp_d2`). Mengulang hasil lama:
  `--atur isi_celah_m=10 --atur isi_pita_m=0`. Teraktuasi celah 3 s tetap id lama (perilaku sama).
- Rencana waktu tetap dan hibrida = Webster untuk `wt_kejenuhan` dan skema sel itu (utama2x mendapat rencana utama2x).
- Preset: `uji_singkat` (9 run), `A_utama` (4 algoritma × 5 permintaan × seed 0–9 = 200 run), `A_varian` (X 0,9 dan
  1,05 × seed 0–9: jalan terus 4 algoritma, zona ideal MP + hibrida, utama2x 4 algoritma, PCU MP + hibrida, motor70 4
  algoritma = 320 run). MP urutan bebas (K11) tidak ada karena kontrak `Aksi` belum mendukung (K21). Penyetelan (16 Nov):
  `setel_mp` (90 run) dan `setel_hibrida` (45 run); 17 Nov: `setel_mp_d2` (45 run) dan `setel_teraktuasi` (60 run),
  lihat "Penyetelan".
- Berkas konfigurasi (YAML/JSON) dengan bentuk sama dengan preset, contoh:

```yaml
nama: setel_mp
blok:
  - algoritma: [max_pressure, hibrida]
    permintaan: [x0.90, x1.05]
    ambang_histeresis: [5, 10, 20]
    seed: 100-104
```

- Seed evaluasi 0–9 dan penyetelan 100–104 tidak boleh dicampur dalam satu eksperimen, juga tidak boleh ditambahkan ke
  folder yang dibuat dengan jenis seed lain (`--izinkan-campur-seed` bila disengaja). Seed lain ditolak.
- `--seed` mengganti seed semua blok; `--atur kunci=nilai` menimpa dimensi di semua sel (mis. `--atur wt_kejenuhan=0.9`,
  `--atur macet_per_kaki=false`), termasuk nilai yang ditulis di blok; `--batas N` hanya menjalankan N run yang belum
  selesai.
- `--bawaan kunci=nilai` (16 Nov) mengganti nilai **bawaan** saja: menimpa `bawaan_blok` preset, tetapi kalah dari
  nilai yang ditulis di blok. Urutan: bawaan `Sel` < `bawaan_blok` < `--bawaan` < blok < `--atur`. Contoh: di
  `A_varian`, `--bawaan satuan=isi_persen` membuat semua MP/hibrida memakai isi zona kecuali blok PCU (tetap PCU),
  sedangkan `--atur satuan=isi_persen` akan menimpa blok PCU juga.
- Seed run dipakai untuk permintaan (rute), SUMO, dan galat sensor (aliran acak masing-masing terpisah).

### Menjalankan

- `--kering`: cetak jenis seed, jumlah sel/run, yang sudah selesai, rute yang perlu dibuat, tabel run per algoritma ×
  permintaan, daftar sel (bila ≤ 40), dan perkiraan lama (dari `PERKIRAAN_DETIK`, kasar). Tidak menjalankan SUMO.
- Rute dibangkitkan di proses utama sebelum simulasi bila belum ada atau vType-nya tidak sama dengan `VTYPE` sekarang.
  Sejak 16 Nov hanya atribut perilaku yang dibandingkan (urutan atribut bebas); atribut tampilan `guiShape`, `color`,
  `imgFile` diabaikan, jadi perubahan warna/bentuk di sumo-gui tidak membuat rute dibangkitkan ulang.
- **Lanjutkan:** run yang `runs/<id_run>.json`-nya ada dan utuh dilewati. JSON ditulis atomik (berkas `.tmp` lalu
  ganti nama), jadi pelari boleh dihentikan (Ctrl+C) lalu perintah yang sama dijalankan lagi. Folder ditolak bila
  `akhir`/`pemanasan` berbeda dengan `matriks.json`.
- **Paralel:** `--proses N` (bawaan 4) proses Python, masing-masing satu SUMO; label TraCI per proses, port dipilih
  `traci.start` (dicoba port lain bila gagal). Diuji dengan 4 dan 2 proses. Komputer ini 16 CPU logis; lebih dari 4
  proses belum diuji.
- Run yang gagal ditulis ke `gagal.csv` dan dicoba lagi saat pelari dijalankan ulang.

### Keluaran (`hasil/<nama>/`)

| Berkas | Isi |
| --- | --- |
| `matriks.json` | definisi, jenis seed, akhir, pemanasan, daftar run |
| `runs/<id_run>.json` | hasil pembungkus (±4 KB) + `sel` + `pelari` (pergantian mode hibrida: waktu, kaki; detik mode macet; keputusan saat antrean kaki hijau 0 dan berapa yang dipertahankan) |
| `runs/fase_<id_run>.csv.gz` | log perpindahan fase (±0,6–3 KB; `--fase-log tidak` untuk mematikan) |
| `per_run.csv` | satu baris per run: kunci sel, seed, tundaan rata, tunggu p95/rata, antrean terpanjang, lolos/jam, teleport, tabrakan, selisih kekekalan, perpindahan per alasan, hijau min/maks teramati, merah terlama, ganti mode, lama nyata |
| `per_sel.csv` | satu baris per sel: n seed, rata-rata, simpangan baku, setengah lebar selang 95 % (distribusi t, df = n − 1), batas bawah/atas untuk tundaan rata, tunggu p95, antrean terpanjang, lolos/jam; total teleport, tabrakan rata, selisih kekekalan maks, lama nyata rata; (16 Nov) LOS acuan, keadilan antar-kaki, rata-rata per kaki |
| `banding_waktu_tetap.csv` | (16 Nov) banding berpasangan tiap sel algoritma terhadap waktu tetap, satu baris per sel × metrik (lihat "Cara menilai hasil") |

`per_run.csv`, `per_sel.csv`, dan `banding_waktu_tetap.csv` dibangun ulang dari **semua** `runs/*.json` di folder itu
tiap pelari selesai, atau tanpa SUMO dengan `--ringkas-saja --nama <folder>`. Kuantil t dihitung sendiri (beta tak
lengkap + bagi dua), dicek terhadap tabel dan `scipy` di tes.

Kolom baru (16 Nov 2026; kolom lama tidak berubah nilai maupun urutannya, kolom baru ditambahkan di belakang):

- `per_run.csv`: `los_hcm_acuan`, `tundaan_kaki_terburuk_s`, `kaki_terburuk`, `rasio_tundaan_kaki`, dan per kaki
  `kaki_<U|T|S|B>_tundaan_rata_s`, `_tunggu_p95_s`, `_kendaraan_dinilai`, `_merah_terlama_s`, `_antrean_terpanjang_m`.
  Run lama tanpa `metrik_per_kaki`: kolom kosong, kecuali `kaki_*_antrean_terpanjang_m` (sudah ada di run lama).
  Resume tetap menganggap run lama selesai.
- `per_sel.csv`: `los_hcm_acuan` (dari `tundaan_rata_s_rata`), `tundaan_kaki_terburuk_s_*` dan `rasio_tundaan_kaki_*`
  (rata/sb/ci95/bawah/atas), `kaki_terburuk_sebaran` (mis. `B:7;T:3` = kaki B terburuk di 7 seed),
  `kaki_<K>_tundaan_rata_s_rata`, `kaki_<K>_tunggu_p95_s_rata`, `kaki_<K>_antrean_terpanjang_m_rata`,
  `kaki_<K>_merah_terlama_s_maks`.
- (16 Nov 2026, putaran 6) `varian` = label yang bisa dibaca, **disisipkan setelah `id_sel`** di `per_run.csv`,
  `per_sel.csv`, `banding_waktu_tetap.csv` (pengecualian dari aturan "kolom baru di belakang", agar banding mudah
  dibaca). Contoh: `MP (a) antrean berhenti %, zona 30 m, K20`, `MP (b+c) isi zona %, zona 30 m, tahan selama
  mengalir, K20`, `hibrida macet kaki mana saja; MP (a) ...`, `waktu tetap, rencana X 0.75`. Huruf (a)–(d), (b+c) =
  pilihan K23 di plan. Kolom `pindah_bila_kosong`, `tahan_bila_mengalir` (kunci sel) dan `pindah_k20` (berapa keputusan
  setelah pemanasan pindah karena aturan K20), `tahan_mengalir` (berapa dipertahankan karena K23 b) ditambahkan di
  belakang kolom sel / sesudah `tahan_hijau_kosong`; kosong untuk run lama.

Tes: `tests/test_jalankan_eksperimen.py` (normalisasi sel, id stabil, preset 9/200/320 run, gabungan blok tanpa
duplikat, konfigurasi YAML, `--atur`, urai seed, tolak campur seed/folder, resume dengan berkas rusak, cek vType rute,
kuantil t df 1/2/4/9/30/1000, selang 95 % hitungan tangan, agregasi per sel, pelacak mode, Param dan galat dari sel;
16 Nov: field baru, id run lama tetap, preset penyetelan 90/45 run, `--bawaan`, label varian, pasangan waktu tetap
untuk semua varian `setel_mp`, JSON lama, pelacak K20/K23 b, cek vType mengabaikan atribut kosmetik; 17 Nov: field
`isi_celah_m`/`isi_pita_m`/`celah_teraktuasi_s`, id run `setel_mp`/`setel_hibrida` lama tetap, JSON lama = definisi
lama, `opsi_isi`, preset `setel_mp_d2` 45 run dan `setel_teraktuasi` 60 run). `tests/test_tampilan.py`: `opsi_isi`
diteruskan `jalankan` ke `Sensor`.
`tests/test_banding.py` (16 Nov): pemasangan (kunci, seed, waktu tetap dikecualikan, zona/galat diabaikan), selang
berpasangan hitungan tangan, arah % perbaikan termasuk lolos/jam, semua kesimpulan, LOS acuan, run lama tanpa per kaki,
pembanding dari folder lain, `--ringkas-saja`. Metrik per kaki dari tripinfo sintetis di `tests/test_pembungkus.py`.

## Cara menilai hasil (16 Nov 2026)

Urutan membaca hasil satu eksperimen (`riset/sumo/hasil/<nama>/`):

### 1. Cek sah dulu (bila gagal, angka lain jangan dipakai)

Di `per_sel.csv` (atau `per_run.csv` per run):

- `teleport_total` = 0. Teleport menyembunyikan tundaan (teleport dimatikan, jadi seharusnya selalu 0).
- `kekekalan_selisih_maks_abs` = 0: semua kendaraan yang dibangkitkan tercatat (tiba + di jaringan + belum masuk).
- `tabrakan_rata`: dicatat saja (SUMO `collision.action warn`, umumnya motor→motor). Sejauh ini 0–20 per run dari
  ±4500 kendaraan. Bila satu algoritma jauh lebih banyak dari yang lain, periksa dengan `cek_tabrakan.py`.
- Batas lampu (per run): `hijau_min_teramati_s` ≥ 10, `hijau_maks_teramati_s` ≤ 60, `merah_terlama_teramati_s` ≤ 150
  (juga per kaki `kaki_<K>_merah_terlama_s`). `pindah_merah_maks` besar = algoritma sering dipaksa penjaga merah
  terlama (bukan pelanggaran, tetapi tanda algoritma menahan hijau terlalu lama).
- `kendaraan_tanpa_kaki` di JSON run harus 0.

### 2. `per_sel.csv`: seberapa bagus tiap algoritma

- Satu baris = satu sel (algoritma + skenario), dirata-rata antar-seed. `n_seed` harus ≥ 2 (protokol: 10).
- Metrik utama `tundaan_rata_s_rata` (detik per kendaraan, termasuk menunggu di luar jaringan). `_ci95` = setengah
  lebar selang 95 %; `_bawah`/`_atas` = batasnya. Pendukung: `tunggu_p95_s_*` (95 % kendaraan menunggu kurang dari
  ini), `antrean_terpanjang_m_*`, `lolos_per_jam_*` (lebih besar lebih baik).
- Selang dua sel yang tumpang tindih **belum** berarti tidak beda: karena seed sama memberi kedatangan sama, banding
  berpasangan (berkas berikut) lebih peka. Untuk "lebih baik dari waktu tetap atau tidak", pakai `banding_waktu_tetap.csv`.

### 3. `banding_waktu_tetap.csv`: lebih baik dari waktu tetap atau tidak

- Pasangan = run algoritma dan run `waktu_tetap` dengan **seed sama** dan skenario sama (`permintaan`, `belok_kiri`,
  `skema`, `komposisi`). Zona dan galat sensor tidak ikut kunci, karena waktu tetap tidak membaca sensor (run waktu
  tetap dengan zona/galat apa pun sama persis); jadi MP zona ideal atau galat sensor tetap dibandingkan dengan waktu
  tetap yang sama. Bila folder berisi beberapa rencana waktu tetap (`wt_kejenuhan` 0,75 dan 0,9), tiap rencana jadi
  baris sendiri (`wt_kejenuhan_pembanding`).
- Satu baris = satu sel × satu metrik. Kolom penting:
  - `metrik`, `peran` (`utama` = tundaan rata-rata; `pendukung`; `keadilan` = tundaan kaki terburuk), `arah`;
  - `n_pasangan`, `seed_pasangan`; `rata_algoritma`, `rata_waktu_tetap`;
  - `selisih_rata` = algoritma − waktu tetap (rata-rata per seed), `selisih_bawah`/`selisih_atas` = selang 95 %
    selisih berpasangan (distribusi t, df = n − 1);
  - `perbaikan_persen`: **positif = lebih baik dari waktu tetap** (tundaan/antrean turun, atau lolos/jam naik);
  - `kesimpulan`:
    - `lebih baik` / `lebih buruk`: selang selisih tidak memuat 0 (beda nyata pada tingkat 95 %, arah sesuai metrik);
    - `tidak beda nyata`: selang memuat 0 (beda yang terlihat bisa hanya karena acak antar-seed);
    - `belum bisa dinilai (n<2)`: hanya satu seed berpasangan (lihat `perbaikan_persen` saja, sebagai petunjuk);
    - `belum bisa dinilai (data kosong)`: metrik itu tidak ada di run (mis. tundaan kaki terburuk pada run lama);
    - `tanpa pembanding`: tidak ada run waktu tetap dengan skenario dan seed yang sama.
  - `sumber_pembanding`: kosong = folder ini; selain itu nama folder lain (`--pembanding-dari`).
- Dengan 10 seed dan 5 metrik per sel, beberapa "beda nyata" bisa muncul hanya karena kebetulan (uji ganda, tanpa
  koreksi). Putuskan dari metrik utama dulu; metrik pendukung untuk menjelaskan.
- Membuat ulang tanpa SUMO (juga bisa memakai run waktu tetap dari folder lain dengan akhir/pemanasan sama):

```powershell
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --ringkas-saja --nama A_utama
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --ringkas-saja --nama uji_singkat --pembanding-dari uji_singkat_tambahan
```

  Pelari yang dijalankan ulang menulis ulang `banding_waktu_tetap.csv` tanpa `--pembanding-dari`.

### 4. Keadilan antar-kaki

- Rata-rata total bisa bagus walau satu kaki dikorbankan. Lihat `tundaan_kaki_terburuk_s_rata` dan
  `rasio_tundaan_kaki_rata` di `per_sel.csv` (rasio 1 = semua kaki sama; 2 = kaki terburuk menunggu 2× kaki terbaik),
  `kaki_terburuk_sebaran` (kaki mana yang paling sering terburuk), dan baris `tundaan_kaki_terburuk_s` di
  `banding_waktu_tetap.csv`.
- Di skema `simetris` keempat kaki sama ramai, jadi rasio jauh di atas 1 berarti algoritma tidak adil (atau acak satu
  seed). Di `utama2x` kaki T/B memang lebih ramai; bandingkan rasionya dengan waktu tetap skema yang sama.
- Kolom `kaki_<K>_*` memberi tundaan, tunggu p95, antrean terpanjang, merah terlama per kaki.

### 5. LOS acuan (`los_hcm_acuan`)

- Huruf dari tundaan rata-rata dengan ambang HCM simpang bersinyal: A ≤ 10, B ≤ 20, C ≤ 35, D ≤ 55, E ≤ 80, F > 80
  s/kendaraan. **Ambang dari ingatan, belum dicek** dengan dokumen HCM.
- Hanya acuan kasar: definisi tundaan kita (`timeLoss + departDelay` seluruh perjalanan, rata-rata semua kendaraan
  termasuk motor, seluruh simpang) tidak persis sama dengan control delay HCM (per kelompok lajur/kaki, kendaraan
  campuran Indonesia tidak dicakup HCM). Jangan dipakai sebagai klaim mutu layanan simpang nyata; pembanding Indonesia
  (MKJI/PKJI) belum dipakai.

### 6. Batas

- SUMO memberi **peringkat antar-algoritma pada skenario permintaan asumsi** (kedatangan Poisson, komposisi, parameter
  motor dan zona kamera 30 m semuanya asumsi, belum dikalibrasi). Angka mutlak (detik, meter) bukan ramalan untuk
  simpang nyata.
- Kesimpulan "lebih baik" hanya berlaku untuk sel itu (permintaan, varian, galat sensor tertentu).

### Banding uji singkat yang ada (16 Nov 2026, 1 seed, dibuat ulang tanpa SUMO)

Semua kesimpulan `belum bisa dinilai (n<2)` (tundaan kaki terburuk: `data kosong`, run dibuat sebelum metrik per kaki).
`% perbaikan` tundaan rata-rata terhadap waktu tetap (positif = lebih baik), hanya petunjuk:

| Algoritma | X 0,9 | X 1,05 | Jam sibuk |
| --- | --- | --- | --- |
| teraktuasi | −7,1 % | +46,1 % | +12,8 % |
| max_pressure | −62,3 % | −49,8 % | −23,5 % |
| hibrida (`macet_per_kaki=True`) | −21,3 % | −47,3 % | 0,0 % (sama persis) |
| hibrida (`macet_per_kaki=False`) | | | −28,3 % |

Jam sibuk `macet_per_kaki=True` (di `uji_singkat`) dipasangkan dengan waktu tetap dari `uji_singkat_tambahan`
(`--pembanding-dari`). `per_run.csv`/`per_sel.csv` kedua folder ikut dibangun ulang: nilai kolom lama tidak berubah
(dicek), kolom baru ditambahkan di belakang.

### Uji singkat algoritma (16 Nov 2026, plan langkah 7)

Parameter: 70 menit (pemanasan 600 s dibuang), seed 0, sensor ideal, zona kamera 30 m, simetris, ikut_lampu, komposisi
utama, sublane 0,8, param algoritma bawaan (waktu tetap rencana X 0,75 = hijau 20 s/kaki, siklus 100 s; MP persen,
ambang 10 %; hibrida X 80 / Y 50 %, `macet_per_kaki=True`). Perintah:

```powershell
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --preset uji_singkat --proses 4          # hasil/uji_singkat/
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --konfig <berkas sementara> --proses 2   # hasil/uji_singkat_tambahan/
```

Tambahan (`uji_singkat_tambahan`, konfigurasi sementara di luar proyek, isinya tercatat di `matriks.json`): waktu tetap,
teraktuasi, MP di jam sibuk, dan hibrida jam sibuk dengan `macet_per_kaki=False`.

| Algoritma | Permintaan | Tundaan rata (s) | Tunggu p95 (s) | Antrean terpanjang (m) | Lolos/jam | Lama nyata (s) | Tabrakan |
| --- | --- | --- | --- | --- | --- | --- | --- |
| waktu_tetap | X 0,9 | 70,8 | 122 | 87 | 3792 | 45,0 | 3 |
| teraktuasi | X 0,9 | 75,9 | 138 | 101 | 3813 | 47,6 | 6 |
| max_pressure | X 0,9 | 115,0 | 167 | 110 | 3786 | 58,1 | 6 |
| hibrida | X 0,9 | 85,9 | 139 | 94 | 3792 | 48,3 | 6 |
| waktu_tetap | X 1,05 | 186,8 | 288 | 169 | 4283 | 105,4 | 10 |
| teraktuasi | X 1,05 | 100,6 | 166 | 155 | 4417 | 66,2 | 7 |
| max_pressure | X 1,05 | 279,7 | 460 | 288 | 4064 | 154,1 | 12 |
| hibrida | X 1,05 | 275,2 | 402 | 230 | 4081 | 146,6 | 20 |
| waktu_tetap | jam sibuk | 82,3 | 149 | 102 | 3284 | 38,7 | 5 |
| teraktuasi | jam sibuk | 71,7 | 144 | 126 | 3284 | 34,8 | 8 |
| max_pressure | jam sibuk | 101,6 | 186 | 104 | 3290 | 41,7 | 9 |
| hibrida (`macet_per_kaki=True`) | jam sibuk | 82,3 | 149 | 102 | 3284 | 37,9 | 5 |
| hibrida (`macet_per_kaki=False`) | jam sibuk | 105,6 | 221 | 156 | 3285 | 45,2 | 0 |

**Satu seed: ini uji jalan dan kewajaran, bukan hasil A** (tanpa selang kepercayaan).

- Semua 13 run: teleport 0, selisih kekekalan 0, belum masuk di akhir 0, tidak ada run gagal. Tabrakan 0–20 per run
  (dicatat, `collision.action warn`).
- Lama dinding: 9 run dengan 4 proses 252 s (jumlah lama per run 709 s; per run 35–154 s, ±15 % lebih lambat dari satu
  proses: waktu tetap X 0,9 45 s vs 39 s); 4 run jam sibuk dengan 2 proses 89 s. X 1,05 dengan MP/hibrida paling lama
  (±150 s) karena antrean panjang. Resume dicek: menjalankan ulang preset yang sama melewati 9 run dalam < 1 s.
- Batas keselamatan: hijau teramati selalu 10–60 s; merah terlama ≤ 150 s (teraktuasi tepat 150 s: penjaga merah
  terlama memaksa pindah 27–71 kali per run; algoritma lain 77–87 s). Waktu tetap hijau 20 s tiap kaki seperti rencana.
- Max Pressure **tidak** mentok di hijau maks (0 kali; hijau terpanjang 40–45 s). Masalahnya kebalikan: hijau rata
  11–15 s, karena antrean diukur sebagai kendaraan **berhenti** di zona 30 m. Begitu kaki hijau mulai bergerak, antreannya
  turun ke ±0 %, sedangkan kaki merah sudah penuh 100 %, jadi MP pindah di 10–15 s. Banyak pergantian = banyak waktu
  hilang (5 s per fase), sehingga MP paling buruk di X 1,05. Bukan bug (sesuai spesifikasi); masalah desain, lihat K23
  di plan.
- Hijau dipertahankan saat antrean kaki hijau 0 (K20): MP 0 kali dari 52 (X 0,9), 58 (X 1,05), 128 (jam sibuk)
  keputusan dengan antrean kaki hijau 0. Aturan K20 tidak akan mengubah run ini; hanya berpengaruh bila semua kaki lain
  < 3 m (permintaan sangat rendah, X 0,5 belum diuji). Run ini dibuat **tanpa** K20 (sekarang bawaan True, 16 Nov);
  di `per_run.csv` tercatat `pindah_bila_kosong=False`.
- Hibrida `macet_per_kaki=True` **tidak pernah** masuk macet di jam sibuk (hasil sama persis dengan waktu tetap): kaki
  yang sama harus ≥ 80 % di tiap bacaan selama 120 s, padahal tiap siklus (100 s) kaki itu dapat hijau dan zona 30 m-nya
  kosong. Di X 0,9 dan 1,05 tetap masuk macet sekali (1885 s kaki B; 1210 s kaki U) lalu tidak kembali normal.
  `macet_per_kaki=False` di jam sibuk: masuk macet 1885 s (kaki B, saat X naik ke 1,05), kembali normal 3940 s (kaki U,
  setelah X turun), 2 kali ganti mode, 2055 s mode macet; tetapi tundaannya lebih buruk (105,6 s) karena MP-nya lemah
  (lihat atas). Bahan K19 dan K23.
- Teraktuasi terbaik di X 1,05 dan jam sibuk pada seed ini (hijau rata ±40 s di X 1,05).
- Bug yang ditemukan: tidak ada.

### Penyetelan (16 Nov 2026, seed 100–104; tahap 1 dan tahap 2 dijalankan pengguna 17 Nov)

**Hasil tahap 1 `setel_mp` (17 Nov, 90 run, semua sukses).** Hanya MP (c) `satuan=isi_persen` yang tundaan ratanya
lebih baik dari waktu tetap di ketiga permintaan (jam sibuk 62,1 vs 73,9 s; X 0,9 55,3 vs 62,0 s; X 1,05 95,7 vs
167,1 s); (a) lebih buruk di ketiganya. (c) untuk tahap 2 dan A penuh, (c) dipilih pengguna 17 Nov. Tabel
lengkap dan batasan (5 seed, sensor ideal) di plan `plan/2026-11-14-riset-sumo-lampu.md`, bagian "Hasil" dan K23.

**Hasil tahap 2 `setel_hibrida` (17 Nov, (c), 45 run, teleport 0).** Tundaan rata hibrida `macet_per_kaki=False` lebih
baik dari waktu tetap di ketiga permintaan (60,1/54,7/95,0 vs 73,9/62,0/167,1 s) dan dari True (66,8/58,4/99,3 s),
tetapi di X 0,9 dan X 1,05 seluruh jam di mode macet, jadi ≈ MP (c) murni. False disetujui pengguna 17 Nov
(D4 di `plan/2026-11-17-arah-model-algoritma.md`). Tabel dan catatan di plan aktif, bagian "Hasil" dan K19.

**D2 dan D3 (17 Nov, kode + tes selesai; belum dijalankan, dijalankan pengguna).** Sebelum A penuh (plan
`plan/2026-11-17-arah-model-algoritma.md`):

| Preset | Isi | Run | Perkiraan (`--kering`, 4 proses) |
| --- | --- | --- | --- |
| `setel_mp_d2` | waktu tetap + MP (c) + hibrida (c) `macet_per_kaki=False`, isi zona **setara QueueMeter** (pita 1,5 m, celah 3 m) | 3 × 3 × 5 = 45 | ±0,25 jam (0,85 jam berurutan) |
| `setel_teraktuasi` | waktu tetap + teraktuasi `celah_teraktuasi_s` 2 / 3 / 4 s | 4 × 3 × 5 = 60 | ±0,33 jam (1,14 jam berurutan) |

- Keduanya: X 0,9, X 1,05, jam sibuk, seed 100–104, sensor ideal, zona 30 m, folder sendiri. Hibrida False ikut di
  `setel_mp_d2` karena murah (15 run) dan dipakai di A penuh sebagai catatan (D4); definisi isi zona hanya mengubah MP
  di dalamnya (syarat mode tetap dari `antrean_persen`).
- Teraktuasi hanya membaca `celah_s` E1, jadi definisi isi zona dan zona tidak berpengaruh. Celah 3 s = id run lama.
- Membaca: `hasil/setel_mp_d2/banding_waktu_tetap.csv` dibandingkan dengan (c) lama di `hasil/setel_mp/` (label
  "(lama: ...)"); `hasil/setel_teraktuasi/banding_waktu_tetap.csv`, kolom `varian` "teraktuasi, celah N s".

```powershell
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --preset setel_mp_d2 --proses 4        # ±15 menit
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --preset setel_teraktuasi --proses 4   # ±20 menit
```

Urutan (plan K19, K23): tahap 1 `setel_mp` → pilih varian MP → tahap 2 `setel_hibrida` dengan varian itu → pilih
`macet_per_kaki` → (17 Nov) `setel_mp_d2` + `setel_teraktuasi` → A penuh dengan pilihan itu. Semua: sensor ideal, simetris, ikut_lampu, komposisi utama, X 0,9,
X 1,05, jam sibuk; waktu tetap (rencana X 0,75) sebagai pembanding berpasangan. Folder sendiri (`hasil/setel_mp/`,
`hasil/setel_hibrida/`), jadi seed penyetelan tidak tercampur dengan seed evaluasi.

| Preset | Isi | Run | Perkiraan (`--kering`, 4 proses) |
| --- | --- | --- | --- |
| `setel_mp` | waktu tetap + MP (a) antrean berhenti zona 30 m, (b) `tahan_bila_mengalir`, (c) `satuan=isi_persen`, (d) zona 200 m, (b+c); semua K20 | 6 × 3 × 5 = 90 | ±0,5 jam (1,7 jam berurutan) |
| `setel_hibrida` | waktu tetap + hibrida `macet_per_kaki` True/False; MP di dalamnya dari `--atur` (bawaan (a)) | 3 × 3 × 5 = 45 | ±0,25 jam (0,85 jam berurutan) |

Perkiraan dari `PERKIRAAN_DETIK` (kasar; varian b/c belum pernah diukur). Rute seed 100–104 dibuat pelari saat mulai
(14 berkas, ±beberapa detik per berkas).

```powershell
# tahap 1
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --preset setel_mp --kering
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --preset setel_mp --proses 4
# tahap 2: --atur sesuai varian MP terpilih (tanpa --atur = varian a)
#   (b) --atur tahan_bila_mengalir=true   (c) --atur satuan=isi_persen   (d) --atur zona=ideal
#   (b+c) --atur satuan=isi_persen --atur tahan_bila_mengalir=true
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --preset setel_hibrida --atur satuan=isi_persen --proses 4
# A penuh dengan pilihan (contoh: varian c dan macet kaki mana saja). Isi zona = bawaan baru (D2) kecuali diatur;
# celah teraktuasi terpilih dari setel_teraktuasi: tambah --atur celah_teraktuasi_s=<2|3|4> (hanya berlaku teraktuasi)
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --preset A_utama --atur satuan=isi_persen --atur macet_per_kaki=false --proses 4
.\.venv\Scripts\python.exe riset\sumo\jalankan_eksperimen.py --preset A_varian --bawaan satuan=isi_persen --bawaan macet_per_kaki=false --proses 4
```

- Membaca hasil: `hasil/setel_mp/banding_waktu_tetap.csv`, baris `metrik = tundaan_rata_s`, kolom `varian`,
  `perbaikan_persen`, `kesimpulan` (atau ringkasan yang dicetak di akhir run); lalu `per_sel.csv` untuk rata-rata dan
  selang 95 %, `per_run.csv` kolom `pindah_k20`, `tahan_mengalir`, `hijau_maks_teramati_s`. Hanya 5 seed: selang lebar.
- `A_varian` sudah punya blok zona ideal dan PCU; pakai `--bawaan` (bukan `--atur`) untuk `satuan`/`zona` agar blok itu
  tidak tertimpa. Bila varian (d) zona 200 m yang terpilih, blok "zona ideal" di `A_varian` sama dengan bawaan (sel
  ganda dibuang otomatis) dan perbandingan zona 30 m vs 200 m hilang; putuskan dulu.
- `--atur zona=ideal` di `setel_hibrida` juga mengubah zona run waktu tetap; tidak berpengaruh (waktu tetap tidak
  membaca sensor), hanya id-nya beda.

## `simulasi_ui.py` (antarmuka dashboard, 4 Des 2026)

Dipanggil `server/simulasi/*` untuk halaman Simulasi. Semua keluaran stdout berupa JSON satu baris (JSONL);
jalur absolut tidak dicetak. Tes: `riset\sumo\tests` (sintetis, tanpa SUMO).

```powershell
.\.venv\Scripts\python.exe riset\sumo\simulasi_ui.py periksa
.\.venv\Scripts\python.exe riset\sumo\simulasi_ui.py rencana --masukan s.json
.\.venv\Scripts\python.exe riset\sumo\simulasi_ui.py jalankan --masukan s.json --keluar hasil.json --kerja kerja
```

- `periksa`: `{"ok", "sumo", "traci", "versi_sumo"}`.
- `rencana`: Y per kaki, Y total, siklus, dan hijau per kaki dari Webster, tanpa SUMO.
- `jalankan`: tiap run mencetak baris `{"jenis": "progres", "run", "total", "algoritma", "seed", "t_sim", "t_akhir"}`
(tiap 60 detik simulasi); hasil akhir ditulis ke `--keluar` (JSON versi 1: per algoritma, metrik per kaki dengan rata dan
selang 95%, mutu teleport/tabrakan/kekekalan, hijau rata-rata, dan hasil per seed), lalu `{"ok": true}`. `--kerja` =
folder berkas sementara (bawaan: folder sementara sistem; pemanggil yang membersihkan).
- Masukan versi 1: per kaki U/T/S/B arus kend/jam per jenis (motor, mobil, bus, truk), belok % (kiri, lurus, kanan),
sumber (manual/hipotesis/kamera); algoritma (`waktu_tetap`, `teraktuasi`, `max_pressure`, `hibrida`); 1-5 seed;
`pemanasan_s` 600; `ukur_s` 1800 atau 3600. Nilai lain hanya dengan `--izinkan-uji` atau env `SIMULASI_UJI=1`.
- Y per kaki = q_PCU / 1978 (PCU placeholder, jadi perkiraan). Y total >= 1 ditolak `LEWAT_JENUH` (baris galat
membawa `y` per kaki). Arus 0 per kaki boleh (simpang T) asal total > 0, tetapi kaki berarus 0 tetap mendapat hijau
minimum 10 dtk per siklus.
- Kode keluar: `MASUKAN_TIDAK_SAH`, `LEWAT_JENUH`, `ALGORITMA_TIDAK_DIKENAL` = 2; `SUMO_TIDAK_ADA`, `TRACI_TIDAK_ADA` = 3;
`SUMO_GALAT` = 4; `PYTHON_GALAT` = 1.
- Tambahan opsional di `pembungkus.jalankan`: `kemajuan` (callback `kemajuan(t_sim)` tiap 60 detik simulasi) dan
`catat_berhenti` (menambah `berhenti_rata` per kaki dari tripinfo). Tanpa keduanya keluaran sama seperti sebelumnya;
`jalankan_eksperimen.py` tidak diubah.
- Uji nyata 4 Des 2026 (1 seed, ukur 600 dtk, arus contoh): lihat bagian G di
`plan/2026-12-01-frame-ui-hitung-manual-simulasi.md`. Bukan kinerja nyata.

### Perkiraan lama matriks A (dari lama terukur, 4 proses)

`--kering` memakai `PERKIRAAN_DETIK` (x0,90 50 s, x1,05 115 s, jam sibuk 40 s; x0,50 30 s dan x0,75 38 s **belum
diukur**) dibagi jumlah proses × 1,15:

- A utama 200 run: ±3,0 jam berurutan, **±0,9 jam dengan 4 proses**.
- A varian 320 run: ±7,3 jam berurutan, **±2,1 jam dengan 4 proses** (utama2x/motor70 di X 1,05 bisa lebih lama).
- Total A ±3 jam dengan 4 proses; bisa lebih cepat dengan 6–8 proses (belum diuji).
