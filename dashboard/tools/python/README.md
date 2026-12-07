# tools/python: ekspor dan verifikasi ONNX

Hanya untuk komputer ini (prototipe internal). Bobot dan hasil ekspor TIDAK didistribusikan (Ultralytics AGPL-3.0, lisensi ditunda; lihat plan `2026-11-19-dashboard-deteksi.md`). Hasil ada di `dashboard/storage/model/` (di-ignore git).

## Perintah (dari root proyek `TraficLight`)

```powershell
.\.venv\Scripts\python.exe dashboard\tools\python\ekspor_onnx.py --model yolo26s.pt --keluar dashboard\storage\model
.\.venv\Scripts\python.exe dashboard\tools\python\verifikasi_onnx.py --pt yolo26s.pt --video asset\clip_60s.mp4 --onnx dashboard\storage\model\yolo26s-448x960.onnx dashboard\storage\model\yolo26s-576x960.onnx
```

Prasyarat: `pip install onnx onnxslim onnxruntime` ke `.venv` (wheel cp314 tersedia; tidak perlu Python 3.12).

## Versi (19 Nov 2026)

ultralytics 8.4.210, onnx 1.23.2, onnxruntime 1.32.0, onnxslim 0.1.99, opset 18. Daftar lengkap dan sha256 ada di `storage/model/ekspor.json`.

## Hasil ekspor yolo26s (static, tanpa half, simplify)

| Berkas | Masukan `images` | Keluaran `output0` | Ukuran | sha256 |
|---|---|---|---|---|
| `yolo26s-448x960.onnx` | `[1,3,448,960]` float32 RGB 0..1 | `[1,300,6]` | 38,3 MB | `0bb74b0d7675c766abc1719801003d89728cb26f4e4e1d57943c211954ae1e79` |
| `yolo26s-576x960.onnx` | `[1,3,576,960]` | `[1,300,6]` | 38,35 MB | `dd8155ac782ac46d19b79463495fa007cd5dbc865bdf48cc0478c09c469607bf` |

sha256 `yolo26s.pt`: `646f8bc3fe0a656803d95c294f7852321748cb29d13466a1af8862e2db384a1b`.

## Kepala mentah + NMS TypeScript (25 Nov 2026, plan 2026-11-25 pertanyaan 8 opsi a)

Versi sama (ultralytics 8.4.210, onnx 1.23.2, onnxruntime 1.32.0, onnxslim 0.1.99, opset 18). Perintah (dari root):

```powershell
.\.venv\Scripts\python.exe -I dashboard\tools\python\ekspor_onnx.py --model yolo26s.pt --imgsz 448 576 --kepala nms --keluar dashboard\storage\model
```

Ringkasan di `storage/model/ekspor-nms.json`; model e2e lama tidak tertimpa.

| Berkas | Masukan `images` | Keluaran `output0` (dibaca dari berkas) | Ukuran | sha256 |
|---|---|---|---|---|
| `yolo26s-448x960-nms.onnx` | `[1,3,448,960]` | `[1,84,8820]` | 38,29 MB | `1b268a88abf00ea50448170d4f5673ae2d3af4b5dfce9dae47ea537d3fc4277d` |
| `yolo26s-576x960-nms.onnx` | `[1,3,576,960]` | `[1,84,11340]` | 38,34 MB | `8547526d6e9244f1f04a9cc91d285dec1d83f5127007f4598cf010819954b596` |

Keluaran = per anchor `cx, cy, w, h` (piksel masukan) + 80 skor kelas (sudah sigmoid). Pascaolah di
`server/deteksi/nms.ts` meniru perilaku bawaan predict `.pt` (dibaca dari kode Ultralytics sebagai acuan, bukan
disalin): argmax semua kelas, skor > conf, filter kelas 2/3/5/7 setelah argmax, NMS per kelas IoU > 0,5, maks 300.
Dua perbaikan pada kedua kepala ditemukan saat uji ini: (1) praolah `mesin-ort.ts` kini bit-sama dengan LetterBox +
`cv2.resize` INTER_LINEAR (titik-tetap 11 bit, posisi float32; dulu 10,8% nilai tensor beda 1/255); (2) skala balik
kotak per sumbu `nw/w`, `nh/h` seperti `scale_boxes` (dulu `r` = 0,75 untuk y, padahal 430/574; y bergeser
hingga ~0,5 piksel dan membuat "masuk timur" 5 vs 8). Dashboard memilih kepala lewat `DETEKSI_KEPALA` (bawaan `nms`;
lihat `server/deteksi/detektor.ts`).

Kesetaraan kotak 20 frame mentah fixture (conf 0,1; % kotak Python yang punya pasangan TS berkelas sama, IoU >= 0,9;
`tools/banding-kepala.ts`, acuan dari `kesetaraan_3e.py bingkai`): kepala nms vs `.pt` 100% (523/523 kotak);
kepala e2e vs `.pt` 65,6% (500 vs 523 kotak); e2e vs `.pt nms=False` 100%. Klip 60 dtk stride 3
(`tools/kesetaraan-3e.ts --ulang --kepala nms`, ringkasan `storage/kesetaraan/ringkasan-3e_nms.json`): kotak ONNX
nms = `.pt` di 600/600 frame (IoU rata 1), semua baris tingkat 2 dalam toleransi (selisih 0). Ini kesetaraan, BUKAN
akurasi.

Kecepatan worker thread 448x960, 8 thread, 60 frame fixture setelah 3 pemanasan, berurutan pada kondisi yang sama
(proses lain mungkin berjalan, angka berderau): e2e infer median 98,6 ms, pasca 0 ms, pulang-pergi 113 ms (8,9 FPS);
nms infer 99,8 ms, pasca (dekode + NMS) median 3,8 ms / maks 5,8 ms, pulang-pergi 117 ms (8,5 FPS).
576x960-nms diekspor tetapi belum diukur.

## Temuan penting

- Ekspor bawaan (`export(format="onnx")`) menghasilkan kepala MENTAH `[1,84,N]` (N = 8820 untuk 448x960, 11340 untuk 576x960): butuh NMS di TypeScript. Kepala end-to-end tanpa NMS HANYA didapat dengan `nms=False` (skrip ini memakainya secara bawaan; `--no-end2end` untuk mentah). Ini sesuai perilaku kode `exporter.py` (`model.end2end = args.nms is False`), bukan tebakan.
- Keluaran end-to-end `[1,300,6]` = baris `x1,y1,x2,y2,skor,kelas` dalam piksel masukan (setelah letterbox), diurutkan menurun menurut skor; baris tak terpakai berskor rendah. Skala balik: kurangi pad, bagi rasio.
- Kelas COCO yang dipakai (sama dengan `asset/yolo_traffic.py`): 2 mobil, 3 motor, 5 bus, 7 truk.
- Python memakai `imgsz=960` pada video 1280x574: 448x960 (rect) adalah padanan terdekat; 576x960 diekspor sebagai pembanding kecepatan/hasil (2c, 3e).

## Verifikasi (frame 0 dan 300 dari `asset\clip_60s.mp4`, conf 0,1, kelas 2/3/5/7, letterbox sederhana di skrip)

| Frame | `.pt` | ONNX 448x960 | ONNX 576x960 |
|---|---|---|---|
| 0 | 21 | 23 | 24 |
| 300 | 35 | 30 | 29 |

Selisih kecil (letterbox dan pembulatan skrip berbeda dari Ultralytics, tanpa pengaturan setara penuh). Ini jumlah kotak, BUKAN akurasi. Waktu inferensi onnxruntime CPU (1 frame, termasuk pemanasan awal): 139-213 ms; ukur ulang dengan benar di spike 2c.
