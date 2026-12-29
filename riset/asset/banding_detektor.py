#!/usr/bin/env python3
"""Perbandingan kasar model deteksi (target C, plan/2026-11-14-riset-sumo-lampu.md).

Frame: 20 frame bagian VALIDASI dari `dataset/frame_latih.csv` (710,6-870,6 s), dibaca utuh dari `videoCoba.mp4` per
indeks (tidak diabu-abukan, sama seperti `yolo_traffic.py run`). Bagian uji ditolak penjaga `alat_data.tolak_uji`.
Semua model memakai bobot COCO bawaan (tanpa melatih); kelas COCO dipetakan ke `kelas.yaml` menurut nama kelas COCO.
Kendaraan dihitung di zona "antrean timur" menurut titik tengah bawah kotak (`cv2.pointPolygonTest >= 0`, aturan yang
sama dengan `yolo_traffic.TrafficCounter` dan `ekspor_frame.hitung_di_poligon`).

Subperintah (dari root TraficLight):
  siapkan  : gambar potongan zona untuk dihitung pengguna (`hasil_banding/hitung/`) + template `kunci_jawaban.csv`
  deteksi  : jalankan model, tulis `deteksi_per_frame.csv`, `ringkasan_deteksi.csv`, `meta_model.json`
  cek      : satu gambar kecil berisi kotak deteksi 2 model pada 1 frame (`hasil_banding/cek/`)
  potong   : potongan zona (latar | frame) dikecilkan, untuk perkiraan panjang zona (K6)
  evaluasi : bandingkan deteksi dengan `kunci_jawaban.csv` (MAE, selisih bertanda, WAPE), tulis `evaluasi.csv`

Contoh:
  .\\.venv\\Scripts\\python.exe riset\\asset\\banding_detektor.py siapkan
  .\\.venv\\Scripts\\python.exe riset\\asset\\banding_detektor.py deteksi --model yolo26n_640 --frame-maks 2
  .\\.venv\\Scripts\\python.exe riset\\asset\\banding_detektor.py deteksi
  .\\.venv\\Scripts\\python.exe riset\\asset\\banding_detektor.py evaluasi --kunci riset\\asset\\hasil_banding\\kunci_jawaban.csv

Bagian logika (pemetaan, hitung zona, ubin, NMS, kunci, metrik) tidak bergantung pada ultralytics/transformers/rfdetr
dan diuji di `tests/test_banding_detektor.py`.
"""
import argparse
import csv
import json
import math
import os
import sys
import time
from collections import defaultdict

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))  # akar repo
DIR_MODEL = os.path.join(ROOT, "models")
sys.path.insert(0, HERE)
import alat_data as ad  # noqa: E402
import ekspor_frame as ef  # noqa: E402  (hanya logika; ultralytics diimpor di dalam fungsi)

VIDEO = os.path.join(HERE, "videoCoba.mp4")
CONFIG = os.path.join(HERE, "config.json")
LATAR = os.path.join(HERE, "latar.png")
FRAME_CSV = os.path.join(HERE, "dataset", "frame_latih.csv")
KELUARAN = os.path.join(HERE, "hasil_banding")
ZONA = "antrean timur"
MARGIN = 40  # piksel di sekitar kotak batas zona untuk potongan
LEBAR_HITUNG = 800  # lebar gambar untuk dihitung pengguna

# Nama kelas COCO -> id COCO 80 kelas (urutan ultralytics); id ini yang dipakai `kelas.yaml` (pemetaan_coco).
# Model yang memakai id lain (Hugging Face, RF-DETR dengan id COCO 1-90) dipetakan lewat nama kelasnya.
# Sinonim gaya VOC dipakai sebagian kartu model Hugging Face (mis. PekingU/rtdetr_v2_r18vd: id 3 = "motorbike").
COCO80_DARI_NAMA = {"bicycle": 1, "car": 2, "motorcycle": 3, "motorbike": 3, "bus": 5, "truck": 7}

KOLOM_DETEKSI = ["file", "frame", "waktu_detik", "model", "varian", "conf", "motor", "mobil", "bus", "truk", "lainnya",
                 "total", "ms_per_frame"]
KOLOM_KUNCI = ["file", "frame", "waktu_detik", "motor", "mobil", "bus", "truk", "lainnya", "catatan"]

# Model dan varian. Kunci = nama yang dipakai di --model.
MODEL = {
    "yolo26n_640": dict(model="yolo26n", varian="utuh_imgsz640", jenis="ultralytics", bobot="yolo26n.pt", imgsz=640,
                        mode="utuh"),
    "yolo26s_640": dict(model="yolo26s", varian="utuh_imgsz640", jenis="ultralytics", bobot="yolo26s.pt", imgsz=640,
                        mode="utuh"),
    "yolo26s_960": dict(model="yolo26s", varian="utuh_imgsz960", jenis="ultralytics", bobot="yolo26s.pt", imgsz=960,
                        mode="utuh"),  # pembanding: imgsz default `yolo_traffic.py run`
    "yolo26s_1280": dict(model="yolo26s", varian="utuh_imgsz1280", jenis="ultralytics", bobot="yolo26s.pt",
                         imgsz=1280, mode="utuh"),
    "yolo26s_potong": dict(model="yolo26s", varian="potong_zona_3x_imgsz864", jenis="ultralytics", bobot="yolo26s.pt",
                           imgsz=864, mode="potong", skala=3.0),
    "yolo26s_ubin": dict(model="yolo26s", varian="ubin320_tumpang0.2_imgsz640+utuh640_nms_ios0.5", jenis="ultralytics",
                         bobot="yolo26s.pt", imgsz=640, mode="ubin", ubin=320, tumpang=0.2, ambang_nms=0.5),
    "rtdetr-l_640": dict(model="rtdetr-l", varian="utuh_imgsz640", jenis="ultralytics", bobot="rtdetr-l.pt",
                         imgsz=640, mode="utuh"),
    "hf_rtdetr_v2_r18vd": dict(model="PekingU/rtdetr_v2_r18vd", varian="utuh_640x640", jenis="hf",
                               hf_id="PekingU/rtdetr_v2_r18vd"),
    "rfdetr_small": dict(model="rfdetr-small", varian="utuh_res512", jenis="rfdetr", kelas_rf="RFDETRSmall"),
    "rfdetr_medium": dict(model="rfdetr-medium", varian="utuh_res576", jenis="rfdetr", kelas_rf="RFDETRMedium"),
}

# Lisensi (dicek 14 Nov 2026; sumber di kolom kedua).
LISENSI = {
    "ultralytics": ("AGPL-3.0", "METADATA ultralytics-8.4.210 (License: AGPL-3.0); bobot yolo26*/rtdetr-l dari rilis "
                                "ultralytics/assets, AGPL-3.0 menurut README ultralytics (dari ingatan, tidak dibaca "
                                "ulang)"),
    "hf": ("Apache-2.0", "kartu model Hugging Face PekingU/rtdetr_v2_r18vd (license: apache-2.0); transformers "
                         "Apache-2.0 (METADATA)"),
    "rfdetr": ("Apache-2.0", "METADATA rfdetr-1.12.1 (License: Apache License 2.0) dan ModelConfig.license "
                             "'Apache-2.0' untuk ukuran small/medium"),
}


class KunciError(ValueError):
    """Kunci jawaban kosong, tidak lengkap, atau tidak cocok dengan deteksi."""


# ---------------------------------------------------------------------------------------------------------------------
# Frame
# ---------------------------------------------------------------------------------------------------------------------
def frame_validasi(path_csv, pemb, bagian="validasi"):
    """Daftar dict (nama, frame, waktu) dari daftar frame paket latih untuk `bagian` (default validasi).

    Tiap frame dijaga: bagian dari indeks frame harus sama dengan kolom `bagian`, dan waktunya tidak boleh di bagian
    uji atau penyangganya (`alat_data.tolak_uji(..., dengan_penyangga=True)` melempar BagianUjiError)."""
    hasil = []
    with open(path_csv, newline="", encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            idx = int(r["frame"])
            t = idx / pemb["fps"]
            ad.tolak_uji(t, pemb, dengan_penyangga=True)
            if ad.bagian_dari_frame(idx, pemb) != r["bagian"]:
                raise ValueError(f"{r['nama']}: kolom bagian '{r['bagian']}' tidak cocok dengan frame {idx}")
            if r["bagian"] == bagian:
                hasil.append({"nama": r["nama"], "frame": idx, "waktu": t})
    return hasil


def kotak_potongan(poligon, margin, W, H):
    """(x0, y0, x1, y1) kotak batas poligon diperlebar `margin`, dipotong ke gambar W×H (x1/y1 eksklusif)."""
    p = np.asarray(poligon, np.float64)
    x0 = max(0, int(math.floor(p[:, 0].min())) - margin)
    y0 = max(0, int(math.floor(p[:, 1].min())) - margin)
    x1 = min(W, int(math.ceil(p[:, 0].max())) + margin + 1)
    y1 = min(H, int(math.ceil(p[:, 1].max())) + margin + 1)
    return x0, y0, x1, y1


def poligon_zona(cfg, nama=ZONA):
    for z in cfg.get("zones", []):
        if z["name"] == nama:
            return z["points"]
    raise KeyError(f"zona '{nama}' tidak ada di config")


# ---------------------------------------------------------------------------------------------------------------------
# Pemetaan kelas dan hitung di zona
# ---------------------------------------------------------------------------------------------------------------------
def coco80_dari_nama(nama):
    """Id COCO-80 untuk nama kelas COCO (mis. 'motorcycle' -> 3), atau None bila tidak dipakai."""
    return COCO80_DARI_NAMA.get(str(nama).strip().lower())


def hitung_per_kelas(dets, kelas, poligon):
    """dets: daftar (id_coco80, conf, (x1, y1, x2, y2)). Jumlah per kelas `kelas.yaml` yang titik tengah bawahnya di
    poligon (`cv2.pointPolygonTest >= 0`, tepi poligon ikut). Kelas COCO yang tidak dipetakan diabaikan."""
    poly = np.asarray(poligon, np.float32)
    n = {k: 0 for k in kelas["nama"]}
    for cid, _, box in dets:
        if cid is None:
            continue
        nama = ad.kelas_dari_coco(kelas, cid)
        if nama is None:
            continue
        x, y = ef.titik_bawah(box)
        if cv2.pointPolygonTest(poly, (float(x), float(y)), False) >= 0:
            n[nama] += 1
    return n


def petakan_balik(dets, skala, x0, y0):
    """Kotak dari gambar potongan yang diperbesar `skala` kembali ke koordinat frame asli."""
    return [(c, s, (b[0] / skala + x0, b[1] / skala + y0, b[2] / skala + x0, b[3] / skala + y0)) for c, s, b in dets]


# ---------------------------------------------------------------------------------------------------------------------
# Ubin (gaya SAHI) dan penggabungan NMS
# ---------------------------------------------------------------------------------------------------------------------
def _posisi(panjang, ukuran, langkah):
    if panjang <= ukuran:
        return [0]
    pos = list(range(0, panjang - ukuran + 1, langkah))
    if pos[-1] != panjang - ukuran:
        pos.append(panjang - ukuran)
    return pos


def ubin(W, H, ukuran, tumpang):
    """Daftar (x0, y0, x1, y1) ubin persegi `ukuran` yang bertumpang tindih `tumpang` (0..<1) dan menutup W×H.
    Ubin terakhir tiap baris/kolom digeser agar rata dengan tepi gambar."""
    if not 0 <= tumpang < 1:
        raise ValueError("tumpang harus 0 <= tumpang < 1")
    langkah = max(1, int(round(ukuran * (1 - tumpang))))
    return [(x, y, min(W, x + ukuran), min(H, y + ukuran))
            for y in _posisi(H, ukuran, langkah) for x in _posisi(W, ukuran, langkah)]


def tumpang_kotak(a, b, metrik="ios"):
    """IoU atau IoS (irisan / luas kotak yang lebih kecil, seperti SAHI) dua kotak (x1, y1, x2, y2)."""
    iw = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    ih = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    irisan = iw * ih
    la = max(0.0, a[2] - a[0]) * max(0.0, a[3] - a[1])
    lb = max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])
    if metrik == "iou":
        pembagi = la + lb - irisan
    elif metrik == "ios":
        pembagi = min(la, lb)
    else:
        raise ValueError(f"metrik tidak dikenal: {metrik}")
    return irisan / pembagi if pembagi > 0 else 0.0


def gabung_nms(dets, ambang=0.5, metrik="ios", per_kelas=True):
    """NMS serakah: urutkan menurut conf, buang kotak yang tumpangnya > `ambang` dengan kotak yang sudah dipilih
    (hanya kelas yang sama bila `per_kelas`). dets: (id, conf, box). Urutan hasil = conf menurun."""
    dipilih = []
    for d in sorted(dets, key=lambda d: -d[1]):
        if any((not per_kelas or k[0] == d[0]) and tumpang_kotak(k[2], d[2], metrik) > ambang for k in dipilih):
            continue
        dipilih.append(d)
    return dipilih


# ---------------------------------------------------------------------------------------------------------------------
# Kunci jawaban dan metrik
# ---------------------------------------------------------------------------------------------------------------------
def _nilai(s):
    s = (s or "").strip()
    if s == "":
        return None
    v = float(s.replace(",", "."))
    if v < 0 or v != int(v):
        raise KunciError(f"jumlah harus bilangan bulat >= 0, didapat '{s}'")
    return int(v)


def baca_kunci(path, nama_kelas, pemb, izinkan_sebagian=False):
    """dict file -> {kelas: jumlah}. Ditolak (KunciError) bila semua baris kosong, ada baris terisi sebagian, atau
    (tanpa `izinkan_sebagian`) ada baris kosong. Frame di bagian uji/penyangga ditolak (BagianUjiError)."""
    kunci, kosong, sebagian = {}, [], []
    with open(path, newline="", encoding="utf-8-sig") as fh:
        for r in csv.DictReader(fh):
            ad.tolak_uji(int(r["frame"]) / pemb["fps"], pemb, dengan_penyangga=True)
            v = {k: _nilai(r.get(k)) for k in nama_kelas}
            isi = [x is not None for x in v.values()]
            if not any(isi):
                kosong.append(r["file"])
            elif not all(isi):
                sebagian.append(r["file"])
            else:
                kunci[r["file"]] = v
    if not kunci:
        raise KunciError(f"{path}: kunci jawaban kosong (belum ada baris yang diisi)")
    if sebagian:
        raise KunciError(f"{path}: baris terisi sebagian (isi 0 bila tidak ada): {', '.join(sebagian)}")
    if kosong and not izinkan_sebagian:
        raise KunciError(f"{path}: {len(kosong)} baris belum diisi (mis. {kosong[0]}); isi semua atau pakai "
                         f"--izinkan-sebagian")
    return kunci


def metrik(deteksi, sebenarnya):
    """(MAE, selisih bertanda rata-rata, WAPE %) untuk daftar jumlah per frame. Selisih = deteksi - sebenarnya
    (negatif = kurang hitung). WAPE = Σ|selisih| / Σ sebenarnya × 100; None bila Σ sebenarnya = 0."""
    if len(deteksi) != len(sebenarnya) or not deteksi:
        raise ValueError("panjang daftar harus sama dan > 0")
    selisih = [d - t for d, t in zip(deteksi, sebenarnya)]
    mae = sum(abs(s) for s in selisih) / len(selisih)
    bias = sum(selisih) / len(selisih)
    jumlah = sum(sebenarnya)
    wape = 100.0 * sum(abs(s) for s in selisih) / jumlah if jumlah > 0 else None
    return mae, bias, wape


def evaluasi(baris_deteksi, kunci, nama_kelas):
    """Baris evaluasi per (model, varian, conf) × kelas (+ 'total'). `baris_deteksi`: dict seperti kolom
    `deteksi_per_frame.csv`. Hanya file di kunci yang dipakai; file kunci yang tidak punya deteksi -> KunciError."""
    grup = defaultdict(dict)
    for r in baris_deteksi:
        if r["file"] in kunci:
            grup[(r["model"], r["varian"], str(r["conf"]))][r["file"]] = r
    hasil = []
    for (model, varian, conf), per_file in grup.items():
        hilang = sorted(set(kunci) - set(per_file))
        if hilang:
            raise KunciError(f"{model} {varian} conf {conf}: tidak ada deteksi untuk {', '.join(hilang[:3])}")
        files = sorted(kunci)
        for k in list(nama_kelas) + ["total"]:
            if k == "total":
                t = [sum(kunci[f].values()) for f in files]
                d = [sum(int(per_file[f][c]) for c in nama_kelas) for f in files]
            else:
                t = [kunci[f][k] for f in files]
                d = [int(per_file[f][k]) for f in files]
            mae, bias, wape = metrik(d, t)
            hasil.append({"model": model, "varian": varian, "conf": conf, "kelas": k, "n_frame": len(files),
                          "jumlah_sebenarnya": sum(t), "jumlah_deteksi": sum(d), "mae": round(mae, 3),
                          "selisih_rata2": round(bias, 3), "wape_persen": "" if wape is None else round(wape, 1),
                          "catatan": "WAPE tak terdefinisi (jumlah sebenarnya 0)" if wape is None else ""})
    return hasil


def ringkas(baris_deteksi, nama_kelas, meta):
    """Rata-rata per (model, varian, conf): per kelas per frame, total, ms/frame, plus lisensi/versi dari meta."""
    grup = defaultdict(list)
    for r in baris_deteksi:
        grup[(r["model"], r["varian"], str(r["conf"]))].append(r)
    hasil = []
    for (model, varian, conf), rs in grup.items():
        m = meta.get(f"{model}|{varian}", {})
        b = {"model": model, "varian": varian, "conf": conf, "n_frame": len(rs)}
        for k in list(nama_kelas) + ["total"]:
            b[f"rata2_{k}"] = round(sum(float(r[k]) for r in rs) / len(rs), 2)
        b["ms_per_frame"] = round(sum(float(r["ms_per_frame"]) for r in rs) / len(rs), 1)
        b["lisensi"] = m.get("lisensi", "")
        b["versi_paket"] = m.get("versi_paket", "")
        hasil.append(b)
    return hasil


# ---------------------------------------------------------------------------------------------------------------------
# CSV
# ---------------------------------------------------------------------------------------------------------------------
def tulis_csv(path, baris, kolom):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=kolom)
        w.writeheader()
        for r in baris:
            w.writerow({k: r.get(k, "") for k in kolom})


def baca_csv(path):
    with open(path, newline="", encoding="utf-8-sig") as fh:
        return list(csv.DictReader(fh))


# ---------------------------------------------------------------------------------------------------------------------
# Detektor (impor paket berat di dalam kelas)
# ---------------------------------------------------------------------------------------------------------------------
class DetUltralytics:
    def __init__(self, spec, device):
        import ultralytics
        if spec["bobot"].startswith("rtdetr"):
            from ultralytics import RTDETR as Kelas
        else:
            from ultralytics import YOLO as Kelas
        self.spec, self.device = spec, device
        self.model = Kelas(os.path.join(DIR_MODEL, spec["bobot"]))
        self.versi = f"ultralytics {ultralytics.__version__}"
        self.names = self.model.names

    def _pred(self, imgs, conf, imgsz):
        res = self.model.predict(imgs, conf=conf, imgsz=imgsz, device=self.device, verbose=False)
        out = []
        for r in res:
            b = r.boxes
            out.append([(coco80_dari_nama(self.names[int(c)]), float(s), tuple(float(v) for v in xyxy))
                        for xyxy, c, s in zip(b.xyxy.cpu().numpy(), b.cls.cpu().numpy(), b.conf.cpu().numpy())])
        return out

    def __call__(self, img, conf, cfg):
        s = self.spec
        if s["mode"] == "utuh":
            return self._pred([img], conf, s["imgsz"])[0]
        if s["mode"] == "potong":
            H, W = img.shape[:2]
            x0, y0, x1, y1 = kotak_potongan(poligon_zona(cfg), MARGIN, W, H)
            crop = img[y0:y1, x0:x1]
            besar = cv2.resize(crop, None, fx=s["skala"], fy=s["skala"], interpolation=cv2.INTER_LINEAR)
            return petakan_balik(self._pred([besar], conf, s["imgsz"])[0], s["skala"], x0, y0)
        if s["mode"] == "ubin":
            H, W = img.shape[:2]
            kotak = ubin(W, H, s["ubin"], s["tumpang"])
            potongan = [np.ascontiguousarray(img[y0:y1, x0:x1]) for x0, y0, x1, y1 in kotak]
            semua = list(self._pred([img], conf, s["imgsz"])[0])
            for (x0, y0, _, _), dets in zip(kotak, self._pred(potongan, conf, s["imgsz"])):
                semua += petakan_balik(dets, 1.0, x0, y0)
            return gabung_nms(semua, ambang=s["ambang_nms"], metrik="ios", per_kelas=True)
        raise ValueError(s["mode"])


class DetHF:
    def __init__(self, spec, device):
        import torch
        import transformers
        from transformers import AutoImageProcessor, AutoModelForObjectDetection
        self.torch = torch
        self.proc = AutoImageProcessor.from_pretrained(spec["hf_id"])
        self.model = AutoModelForObjectDetection.from_pretrained(spec["hf_id"]).eval().to(device)
        self.device = device
        self.versi = f"transformers {transformers.__version__}, torch {torch.__version__}"
        self.names = self.model.config.id2label

    def __call__(self, img, conf, cfg):
        rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
        with self.torch.no_grad():
            x = self.proc(images=rgb, return_tensors="pt").to(self.device)
            out = self.model(**x)
            r = self.proc.post_process_object_detection(out, threshold=conf, target_sizes=[img.shape[:2]])[0]
        return [(coco80_dari_nama(self.names[int(c)]), float(s), tuple(float(v) for v in b))
                for s, c, b in zip(r["scores"].tolist(), r["labels"].tolist(), r["boxes"].tolist())]


class DetRFDETR:
    def __init__(self, spec, device):
        import rfdetr
        from PIL import Image
        self.Image = Image
        self.model = getattr(rfdetr, spec["kelas_rf"])(device=device)
        from importlib.metadata import version
        self.versi = f"rfdetr {version('rfdetr')}"
        try:
            from rfdetr.assets.coco_classes import COCO_CLASSES
        except ImportError:  # versi lama
            from rfdetr.util.coco_classes import COCO_CLASSES
        self.coco = COCO_CLASSES

    def __call__(self, img, conf, cfg):
        pil = self.Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
        d = self.model.predict(pil, threshold=conf)
        nama = d.data.get("class_name") if getattr(d, "data", None) else None
        hasil = []
        for i, (b, c, s) in enumerate(zip(d.xyxy, d.class_id, d.confidence)):
            n = nama[i] if nama is not None else self.coco.get(int(c))
            hasil.append((coco80_dari_nama(n), float(s), tuple(float(v) for v in b)))
        return hasil


def buat_detektor(spec, device):
    return {"ultralytics": DetUltralytics, "hf": DetHF, "rfdetr": DetRFDETR}[spec["jenis"]](spec, device)


# ---------------------------------------------------------------------------------------------------------------------
# Perintah
# ---------------------------------------------------------------------------------------------------------------------
def _muat_frame(daftar):
    out = []
    for f in daftar:
        img = ad.baca_frame(VIDEO, f["frame"])
        out.append((f, img))
    return out


def _gambar_zona_diperbesar(img, cfg, lebar):
    """Potongan zona + MARGIN dari img, diperbesar ke `lebar`, dengan batas zona 1 px. Kembalikan (gambar, skala)."""
    H, W = img.shape[:2]
    x0, y0, x1, y1 = kotak_potongan(poligon_zona(cfg), MARGIN, W, H)
    crop = img[y0:y1, x0:x1]
    sk = lebar / crop.shape[1]
    besar = cv2.resize(crop, None, fx=sk, fy=sk, interpolation=cv2.INTER_CUBIC)
    pts = np.round((np.asarray(poligon_zona(cfg), np.float64) - (x0, y0)) * sk).astype(np.int32)
    cv2.polylines(besar, [pts], True, (0, 255, 255), 1, cv2.LINE_AA)
    return besar, sk, (x0, y0)


def cmd_siapkan(a):
    pemb, cfg = ad.baca_pembagian(), json.load(open(CONFIG, encoding="utf-8"))
    daftar = frame_validasi(FRAME_CSV, pemb)
    path_kunci = os.path.join(a.keluaran, "kunci_jawaban.csv")
    if os.path.exists(path_kunci):
        terisi = any(any((r.get(k) or "").strip() for k in ("motor", "mobil", "bus", "truk", "lainnya"))
                     for r in baca_csv(path_kunci))
        if terisi:
            raise SystemExit(f"{path_kunci} sudah berisi hitungan; tidak ditimpa")
    os.makedirs(os.path.join(a.keluaran, "hitung"), exist_ok=True)
    baris = []
    for f, img in _muat_frame(daftar):
        img = ad.buramkan_privasi(img, cfg)  # potongan mengenai lingkaran wajah (y 125-156)
        besar, _, _ = _gambar_zona_diperbesar(img, cfg, LEBAR_HITUNG)
        cv2.imwrite(os.path.join(a.keluaran, "hitung", f["nama"]), besar, [cv2.IMWRITE_JPEG_QUALITY, 95])
        baris.append({"file": f["nama"], "frame": f["frame"], "waktu_detik": f"{f['waktu']:.2f}"})
    tulis_csv(path_kunci, baris, KOLOM_KUNCI)
    print(f"{len(baris)} gambar di {os.path.join(a.keluaran, 'hitung')}; template {path_kunci}")


def _versi_torch():
    try:
        import torch
        return f"torch {torch.__version__} ({torch.get_num_threads()} thread)"
    except ImportError:
        return ""


def cmd_deteksi(a):
    pemb, cfg, kelas = ad.baca_pembagian(), json.load(open(CONFIG, encoding="utf-8")), ad.baca_kelas()
    nama_kelas = kelas["nama"]
    poly = poligon_zona(cfg)
    daftar = frame_validasi(FRAME_CSV, pemb)[: a.frame_maks or None]
    frames = _muat_frame(daftar)
    kunci_model = list(MODEL) if a.model == "semua" else [m.strip() for m in a.model.split(",")]
    confs = [float(c) for c in a.conf.split(",")]
    path_det = os.path.join(a.keluaran, a.nama_csv)
    path_meta = os.path.join(a.keluaran, "meta_model.json")
    baris = baca_csv(path_det) if a.tambah and os.path.exists(path_det) else []
    meta = json.load(open(path_meta, encoding="utf-8")) if a.tambah and os.path.exists(path_meta) else {}
    for km in kunci_model:
        spec = MODEL[km]
        kunci_meta = f"{spec['model']}|{spec['varian']}"
        lis, sumber = LISENSI[spec["jenis"]]
        print(f"== {km}: {spec['model']} {spec['varian']}", flush=True)
        try:
            t0 = time.perf_counter()
            det = buat_detektor(spec, a.device)
            t_muat = time.perf_counter() - t0
            det(frames[0][1], confs[0], cfg)  # pemanasan, tidak diukur
            baru = []
            for conf in confs:
                for f, img in frames:
                    t0 = time.perf_counter()
                    d = det(img, conf, cfg)
                    ms = 1000.0 * (time.perf_counter() - t0)
                    n = hitung_per_kelas(d, kelas, poly)
                    r = {"file": f["nama"], "frame": f["frame"], "waktu_detik": f"{f['waktu']:.2f}",
                         "model": spec["model"], "varian": spec["varian"], "conf": conf,
                         "total": sum(n.values()), "ms_per_frame": round(ms, 1), **n}
                    baru.append(r)
                tot = [r["total"] for r in baru if r["conf"] == conf]
                ms_r = [r["ms_per_frame"] for r in baru if r["conf"] == conf]
                print(f"   conf {conf}: rata2 total di zona {sum(tot) / len(tot):.2f}, "
                      f"{sum(ms_r) / len(ms_r):.0f} ms/frame", flush=True)
            baris = [r for r in baris if not (r["model"] == spec["model"] and r["varian"] == spec["varian"])] + baru
            meta[kunci_meta] = {"status": "berhasil", "lisensi": lis, "sumber_lisensi": sumber,
                                "versi_paket": f"{det.versi}; {_versi_torch()}", "detik_muat_model": round(t_muat, 1),
                                "spec": spec, "n_frame": len(frames), "device": a.device}
        except Exception as e:  # catat dan lanjut ke model berikutnya
            print(f"   GAGAL: {type(e).__name__}: {e}", flush=True)
            meta[kunci_meta] = {"status": f"gagal: {type(e).__name__}: {str(e)[:300]}", "lisensi": lis,
                                "sumber_lisensi": sumber, "spec": spec}
        tulis_csv(path_det, baris, KOLOM_DETEKSI)
        with open(path_meta, "w", encoding="utf-8") as fh:
            json.dump(meta, fh, ensure_ascii=False, indent=2)
        kol_r = ["model", "varian", "conf", "n_frame"] + [f"rata2_{k}" for k in nama_kelas + ["total"]] + \
                ["ms_per_frame", "lisensi", "versi_paket"]
        tulis_csv(os.path.join(a.keluaran, a.nama_ringkasan), ringkas(baris, nama_kelas, meta), kol_r)


def cmd_cek(a):
    """Satu gambar: kotak deteksi 2 model (kiri | kanan) pada 1 frame validasi, potongan zona, lebar total ≤ 800 px."""
    pemb, cfg, kelas = ad.baca_pembagian(), json.load(open(CONFIG, encoding="utf-8")), ad.baca_kelas()
    f = next(x for x in frame_validasi(FRAME_CSV, pemb) if x["nama"] == a.file)
    img = ad.baca_frame(VIDEO, f["frame"])
    panel = []
    for km in a.model.split(","):
        det = buat_detektor(MODEL[km], a.device)
        d = det(img, a.conf_cek, cfg)
        gam = ad.buramkan_privasi(img, cfg)
        besar, sk, (x0, y0) = _gambar_zona_diperbesar(gam, cfg, 400)
        for cid, _, b in d:
            nama = ad.kelas_dari_coco(kelas, cid) if cid is not None else None
            if nama is None:
                continue
            p1 = (int((b[0] - x0) * sk), int((b[1] - y0) * sk))
            p2 = (int((b[2] - x0) * sk), int((b[3] - y0) * sk))
            cv2.rectangle(besar, p1, p2, kelas["warna"][nama], 1)
        cv2.putText(besar, km, (5, 15), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 255, 255), 1, cv2.LINE_AA)
        panel.append(besar)
    h = min(p.shape[0] for p in panel)
    out = np.hstack([p[:h] for p in panel])
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    cv2.imwrite(a.out, out, [cv2.IMWRITE_JPEG_QUALITY, 85])
    print(f"{a.out} {out.shape[1]}x{out.shape[0]}")


def cmd_potong(a):
    """Potongan zona dari latar dan dari 1 frame (bukan bagian uji), berdampingan, lebar total ≤ 800 px (K6)."""
    pemb, cfg = ad.baca_pembagian(), json.load(open(CONFIG, encoding="utf-8"))
    ad.tolak_uji(a.frame / pemb["fps"], pemb, dengan_penyangga=True)
    img = ad.buramkan_privasi(ad.baca_frame(VIDEO, a.frame), cfg)
    latar = ad.buramkan_privasi(cv2.imread(LATAR), cfg)
    kiri, _, _ = _gambar_zona_diperbesar(latar, cfg, 400)
    kanan, _, _ = _gambar_zona_diperbesar(img, cfg, 400)
    out = np.hstack([kiri, kanan])
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    cv2.imwrite(a.out, out, [cv2.IMWRITE_JPEG_QUALITY, 85])
    print(f"{a.out} {out.shape[1]}x{out.shape[0]} (kiri latar, kanan frame {a.frame})")


def cmd_evaluasi(a):
    pemb, kelas = ad.baca_pembagian(), ad.baca_kelas()
    kunci = baca_kunci(a.kunci, kelas["nama"], pemb, izinkan_sebagian=a.izinkan_sebagian)
    hasil = evaluasi(baca_csv(a.deteksi), kunci, kelas["nama"])
    kolom = ["model", "varian", "conf", "kelas", "n_frame", "jumlah_sebenarnya", "jumlah_deteksi", "mae",
             "selisih_rata2", "wape_persen", "catatan"]
    tulis_csv(a.out, hasil, kolom)
    print(f"{len(kunci)} frame berkunci, {len(hasil)} baris -> {a.out}")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("siapkan", help="gambar untuk dihitung + template kunci_jawaban.csv")
    p.add_argument("--keluaran", default=KELUARAN)
    p.set_defaults(fn=cmd_siapkan)
    p = sub.add_parser("deteksi", help="jalankan model dan tulis CSV")
    p.add_argument("--model", default="semua", help=f"semua atau daftar dipisah koma: {', '.join(MODEL)}")
    p.add_argument("--conf", default="0.1,0.25")
    p.add_argument("--device", default="cpu")
    p.add_argument("--frame-maks", type=int, default=0, help="hanya N frame pertama (uji cepat); 0 = semua")
    p.add_argument("--tambah", action="store_true", help="gabung dengan CSV yang ada (ganti baris model yang sama)")
    p.add_argument("--keluaran", default=KELUARAN)
    p.add_argument("--nama-csv", default="deteksi_per_frame.csv")
    p.add_argument("--nama-ringkasan", default="ringkasan_deteksi.csv")
    p.set_defaults(fn=cmd_deteksi)
    p = sub.add_parser("cek", help="gambar kotak deteksi 2 model pada 1 frame validasi")
    p.add_argument("--file", required=True)
    p.add_argument("--model", required=True, help="dua kunci model dipisah koma")
    p.add_argument("--conf-cek", type=float, default=0.1)
    p.add_argument("--device", default="cpu")
    p.add_argument("--out", default=os.path.join(KELUARAN, "cek", "cek_kotak.jpg"))
    p.set_defaults(fn=cmd_cek)
    p = sub.add_parser("potong", help="potongan zona latar | frame untuk perkiraan panjang zona (K6)")
    p.add_argument("--frame", type=int, required=True)
    p.add_argument("--out", default=os.path.join(KELUARAN, "cek", "panjang_zona.jpg"))
    p.set_defaults(fn=cmd_potong)
    p = sub.add_parser("evaluasi", help="bandingkan deteksi dengan kunci_jawaban.csv")
    p.add_argument("--kunci", required=True)
    p.add_argument("--deteksi", default=os.path.join(KELUARAN, "deteksi_per_frame.csv"))
    p.add_argument("--out", default=os.path.join(KELUARAN, "evaluasi.csv"))
    p.add_argument("--izinkan-sebagian", action="store_true", help="lewati baris kunci yang kosong seluruhnya")
    p.set_defaults(fn=cmd_evaluasi)
    a = ap.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
