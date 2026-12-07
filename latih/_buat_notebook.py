"""Pembangkit colab_finetune.ipynb (jalankan ulang bila isi sel diubah)."""
import json
import os

C = []


def md(t):
    C.append({"cell_type": "markdown", "metadata": {}, "source": t.strip("\n").splitlines(True)})


def kode(t):
    C.append({"cell_type": "code", "metadata": {}, "execution_count": None, "outputs": [], "source": t.strip("\n").splitlines(True)})


md("""
# Fine-tune yolo26s untuk satu kaki simpang (CCTV Magelang)
Jalankan sel dari atas ke bawah. Runtime: GPU (Runtime > Change runtime type > T4 GPU).
Dataset: zip dari `latih/siapkan_dataset.py` (struktur `images|labels/{train,val,test}` + `data.yaml`). Dua pilihan di sel pengaturan:
`eks0` (Eksperimen 0: hanya Indonesia Vehicle v1, 4 kelas) atau `gabungan` (frame Magelang, 7 kelas: motor, mobil, bus, truk, sepeda, becak, bentor).
Jumlah dan nama kelas dibaca dari `data.yaml`, tidak ditulis tetap di sel.
Peringatan: frame CCTV diunggah ke Google Drive/Colab (privasi) dan model turunan Ultralytics berlisensi AGPL-3.0. Lihat `PANDUAN.md`.
""")
kode("""
# ====== Pengaturan (ubah di sini saja) ======
PILIHAN_DATASET = "eks0"   # "eks0" = Eksperimen 0 (Indonesia Vehicle v1 saja) atau "gabungan" (Magelang + tambahan)
DATASET_ZIP = {"eks0": "dataset_eks0.zip", "gabungan": "dataset.zip"}
DRIVE_DATASET = "/content/drive/MyDrive/latih/" + DATASET_ZIP[PILIHAN_DATASET]   # zip dari siapkan_dataset.py
DRIVE_HASIL = f"/content/drive/MyDrive/latih/hasil_{PILIHAN_DATASET}"            # folder keluaran (best.pt, metrik, ONNX)
MODEL = "yolo26s.pt"
IMGSZ = 960        # 960 atau 1280 (objek kecil). Frame asli +-640x360, jadi 1280 = diperbesar 2x; coba 960 dulu
EPOCHS = 100
BATCH = 16         # turunkan ke 8 bila kehabisan memori GPU (CUDA OOM); -1 = otomatis
PATIENCE = 30
SEED = 42
NAMA_LARI = f"{PILIHAN_DATASET}_s"
# Ukuran ONNX untuk dashboard: tinggi x lebar HARUS sama dengan yang dipakai dashboard
# (saat ini 448x960 dan 576x960; lihat dashboard/storage/model/ekspor-nms.json)
EKSPOR_TINGGI = [448, 576]
EKSPOR_LEBAR = 960
""")
kode("""
!pip -q install ultralytics==8.4.210 onnx onnxruntime onnxslim
import ultralytics; print("ultralytics", ultralytics.__version__)
""")
kode("""
from google.colab import drive
drive.mount("/content/drive")
import os
os.makedirs(DRIVE_HASIL, exist_ok=True)
""")
kode("""
import torch
ada_gpu = torch.cuda.is_available()
print("GPU:", torch.cuda.get_device_name(0) if ada_gpu else "TIDAK ADA - ganti runtime ke GPU, jangan lanjut melatih di CPU")
assert ada_gpu, "GPU tidak aktif"
""")
kode("""
import zipfile, shutil
D = "/content/dataset"
shutil.rmtree(D, ignore_errors=True)
with zipfile.ZipFile(DRIVE_DATASET) as z:
    z.extractall(D)
# bila zip berisi satu folder induk, turunkan satu tingkat
isi = os.listdir(D)
if "data.yaml" not in isi and len(isi) == 1 and os.path.isdir(f"{D}/{isi[0]}"):
    D = f"{D}/{isi[0]}"
print("dataset di", D, "->", os.listdir(D))
""")
kode("""
# Cek cepat dataset (angka ringkas saja)
import glob, yaml
from collections import Counter
d = yaml.safe_load(open(f"{D}/data.yaml"))
nama = d["names"] if isinstance(d["names"], list) else [d["names"][k] for k in sorted(d["names"])]
NC = len(nama)
assert d["nc"] == NC and NC in (4, 7), f"jumlah kelas tidak cocok: nc={d['nc']}, nama={nama}"
print("kelas:", NC, nama)
for s in ("train", "val", "test"):
    gam = glob.glob(f"{D}/images/{s}/*")
    lab = glob.glob(f"{D}/labels/{s}/*.txt")
    c, kotak, kosong, buruk = Counter(), 0, 0, 0
    for f in lab:
        baris = [l.split() for l in open(f) if l.strip()]
        kosong += not baris
        for t in baris:
            if len(t) != 5 or not (0 <= int(t[0]) < NC) or any(not (0 <= float(v) <= 1) for v in t[1:]):
                buruk += 1
            else:
                c[int(t[0])] += 1; kotak += 1
    rata = kotak / max(1, len(gam))
    print(f"{s:5s} gambar={len(gam):5d} label={len(lab):5d} kotak={kotak:6d} rata2/gambar={rata:5.1f} kosong={kosong} baris_rusak={buruk}",
          {nama[i]: c[i] for i in range(NC)})
    assert len(gam) == len(lab) and len(gam) > 0, f"jumlah gambar dan label tidak cocok di {s}"
    assert buruk == 0, f"ada baris label rusak di {s}"
""")
kode("""
from ultralytics import YOLO
model = YOLO(MODEL)
hasil = model.train(
    data=f"{D}/data.yaml", imgsz=IMGSZ, epochs=EPOCHS, batch=BATCH, patience=PATIENCE, seed=SEED, deterministic=True,
    project="/content/runs", name=NAMA_LARI, exist_ok=True, device=0, workers=2, cache=False,
    # frame CCTV: kamera tetap, jangan flip vertikal; mosaik membantu kotak kecil/padat
    fliplr=0.5, flipud=0.0, mosaic=1.0, close_mosaic=10, plots=True,
)
LARI = f"/content/runs/{NAMA_LARI}"
print("selesai:", LARI)
""")
kode("""
# Validasi di split test (frame hari/jam yang tidak dipakai melatih)
best = YOLO(f"{LARI}/weights/best.pt")
m = best.val(data=f"{D}/data.yaml", split="test", imgsz=IMGSZ, batch=BATCH, conf=0.001, iou=0.6, plots=False)
print(f"test: mAP50={m.box.map50:.3f} mAP50-95={m.box.map:.3f} presisi={m.box.mp:.3f} recall={m.box.mr:.3f}")
for i, n in enumerate(nama):
    if i in m.box.ap_class_index:
        j = list(m.box.ap_class_index).index(i)
        print(f"  {n:6s} AP50={m.box.ap50[j]:.3f} AP50-95={m.box.ap[j]:.3f}")
    else:
        print(f"  {n:6s} tidak ada contoh di test")
""")
kode("""
import json
shutil.copy2(f"{LARI}/weights/best.pt", f"{DRIVE_HASIL}/best.pt")
for f in ("results.csv", "results.png", "confusion_matrix.png", "args.yaml"):
    if os.path.exists(f"{LARI}/{f}"):
        shutil.copy2(f"{LARI}/{f}", f"{DRIVE_HASIL}/{f}")
metrik = {"map50_test": float(m.box.map50), "map50_95_test": float(m.box.map), "presisi": float(m.box.mp), "recall": float(m.box.mr),
          "imgsz_latih": IMGSZ, "epochs": EPOCHS, "batch": BATCH, "seed": SEED, "model_dasar": MODEL,
          "ultralytics": ultralytics.__version__, "kelas": nama, "dataset": PILIHAN_DATASET}
json.dump(metrik, open(f"{DRIVE_HASIL}/metrik.json", "w"), indent=2)
print("tersimpan di", DRIVE_HASIL, os.listdir(DRIVE_HASIL))
""")
md("""
## Ekspor ONNX untuk dashboard
Catatan: ukuran masukan dan jenis kepala HARUS sama dengan yang dibaca dashboard. Ekspor dashboard saat ini
(`dashboard/tools/python/ekspor_onnx.py --kepala nms`): `format="onnx"`, `imgsz=[tinggi, 960]`, `dynamic=False`, `half=False`,
`simplify=True`, `nms` bawaan (kepala mentah, NMS dikerjakan di luar model). Dengan 4 kelas (eks0) bentuk keluaran `[1, 8, N]`, dengan 7 kelas (gabungan) `[1, 11, N]` (4 kotak + jumlah kelas),
bukan `[1, 84, N]` seperti model COCO. Dashboard harus disesuaikan (dikerjakan worker lain), dan
urutan kelas bukan id COCO: motor, mobil, bus, truk (+ sepeda, becak, bentor bila 7 kelas).
Versi onnx/onnxruntime di Colab bisa berbeda dari `ekspor-nms.json`; cek ulang dengan `dashboard/tools/python/verifikasi_onnx.py` di komputer sendiri.
""")
kode("""
import hashlib
ekspor = []
for tinggi in EKSPOR_TINGGI:
    salinan = f"/content/export_{tinggi}/best.pt"
    os.makedirs(os.path.dirname(salinan), exist_ok=True)
    shutil.copy2(f"{LARI}/weights/best.pt", salinan)
    hasil = YOLO(salinan).export(format="onnx", imgsz=[tinggi, EKSPOR_LEBAR], dynamic=False, half=False, simplify=True)
    tujuan = f"{DRIVE_HASIL}/{PILIHAN_DATASET}-{tinggi}x{EKSPOR_LEBAR}-nms.onnx"
    shutil.copy2(hasil, tujuan)
    sha = hashlib.sha256(open(tujuan, "rb").read()).hexdigest()
    ekspor.append({"berkas": os.path.basename(tujuan), "tinggi": tinggi, "lebar": EKSPOR_LEBAR, "sha256": sha})
    print(tujuan, round(os.path.getsize(tujuan) / 1e6, 1), "MB")
import onnxruntime as ort
for e in ekspor:
    s = ort.InferenceSession(f"{DRIVE_HASIL}/{e['berkas']}", providers=["CPUExecutionProvider"])
    print(e["berkas"], "masukan", s.get_inputs()[0].shape, "keluaran", s.get_outputs()[0].shape)
json.dump({"kelas": nama, "dataset": PILIHAN_DATASET, "ekspor": ekspor}, open(f"{DRIVE_HASIL}/ekspor-{PILIHAN_DATASET}.json", "w"), indent=2)
""")
md("Selesai. Unduh `best.pt`, `metrik.json`, dan berkas ONNX dari folder hasil di Drive ke `latih\\hasil\\` (lihat `PANDUAN.md`, bagian hasil).")

nb = {"cells": C, "metadata": {"accelerator": "GPU", "colab": {"provenance": []},
      "kernelspec": {"display_name": "Python 3", "name": "python3"}, "language_info": {"name": "python"}},
      "nbformat": 4, "nbformat_minor": 5}
for i, c in enumerate(C):
    c["id"] = f"sel{i:02d}"
tujuan = os.path.join(os.path.dirname(os.path.abspath(__file__)), "colab_finetune.ipynb")
json.dump(nb, open(tujuan, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
print("ok", len(C), "sel")
