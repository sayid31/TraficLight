"""Alat bantu data MVP (plan/2026-11-12-mvp-deteksi-yolo.md, Tugas A).

Isi: baca `kelas.yaml` dan `pembagian.yaml` (PyYAML), tentukan bagian (latih/validasi/uji) dari waktu atau indeks frame, penjaga
yang menolak bagian uji untuk keperluan penyetelan, baca frame per indeks, buramkan lingkaran overlay wajah, dan
abu-abukan area di luar zona (hanya untuk data latih/label; `run` memproses frame utuh).

Tidak bergantung pada ultralytics, jadi bisa diuji dengan data sintetis.
"""
import math
import os
import re

import cv2
import numpy as np
import yaml  # PyYAML (pip install pyyaml)

HERE = os.path.dirname(os.path.abspath(__file__))
KELAS_DEFAULT = os.path.join(HERE, "kelas.yaml")
PEMBAGIAN_DEFAULT = os.path.join(HERE, "pembagian.yaml")
ABU = 114  # nilai abu-abu yang sama dengan isian letterbox YOLO
EPS = 1e-6  # toleransi pembulatan waktu (detik)


# ---------------------------------------------------------------------------------------------------------------------
# YAML
# ---------------------------------------------------------------------------------------------------------------------
def muat_yaml(path):
    """Baca file YAML dengan PyYAML (`yaml.safe_load`). File kosong menjadi dict kosong."""
    with open(path, encoding="utf-8") as fh:
        return yaml.safe_load(fh) or {}


# ---------------------------------------------------------------------------------------------------------------------
# Kelas
# ---------------------------------------------------------------------------------------------------------------------
def baca_kelas(path=KELAS_DEFAULT):
    """Kembalikan dict: nama (list urut id), pcu, warna (BGR), coco (id COCO -> nama), min_contoh."""
    d = muat_yaml(path)
    kelas = d["kelas"]
    urut = sorted(kelas.items(), key=lambda kv: int(kv[1]["id"]))
    ids = [int(v["id"]) for _, v in urut]
    if ids != list(range(len(ids))):
        raise ValueError(f"{path}: id kelas harus 0..{len(ids) - 1} tanpa celah, didapat {ids}")
    nama = [str(k) for k, _ in urut]
    coco = {int(k): str(v) for k, v in (d.get("pemetaan_coco") or {}).items()}
    salah = sorted(set(coco.values()) - set(nama))
    if salah:
        raise ValueError(f"{path}: pemetaan_coco menunjuk kelas yang tidak ada: {salah}")
    return {
        "nama": nama,
        "pcu": {k: float(v["pcu"]) for k, v in urut},
        "warna": {k: tuple(int(c) for c in v.get("warna_bgr", (255, 255, 255))) for k, v in urut},
        "coco": coco,
        "min_contoh": int(d.get("min_contoh", 50)),
    }


def kelas_dari_coco(kelas, coco_id):
    """Nama kelas MVP untuk id COCO, atau None bila kelas COCO itu tidak dipakai."""
    return kelas["coco"].get(int(coco_id))


# ---------------------------------------------------------------------------------------------------------------------
# Pembagian waktu
# ---------------------------------------------------------------------------------------------------------------------
class BagianUjiError(ValueError):
    """Waktu/frame di bagian uji (atau penyangganya) dipakai untuk keperluan penyetelan."""


def baca_pembagian(path=PEMBAGIAN_DEFAULT):
    """Kembalikan dict: fps, jumlah_frame, penyangga, bagian = [(nama, mulai, selesai)] urut waktu."""
    d = muat_yaml(path)
    bagian = sorted(((str(k), float(v["mulai"]), float(v["selesai"])) for k, v in d["bagian"].items()),
                    key=lambda b: b[1])
    for (n0, _, s0), (n1, m1, _) in zip(bagian, bagian[1:]):
        if abs(s0 - m1) > EPS:
            raise ValueError(f"{path}: bagian '{n0}' selesai {s0} tidak sama dengan mulai '{n1}' {m1}")
    if bagian[0][1] != 0.0:
        raise ValueError(f"{path}: bagian pertama harus mulai di 0")
    if "uji" not in [b[0] for b in bagian]:
        raise ValueError(f"{path}: tidak ada bagian 'uji'")
    return {"fps": float(d["fps"]), "jumlah_frame": int(d.get("jumlah_frame", 0)),
            "penyangga": float(d.get("penyangga_detik", 0.0)), "bagian": bagian}


def bagian_dari_waktu(t, pemb):
    """Nama bagian untuk waktu t (detik). Tiap bagian [mulai, selesai); waktu setelah bagian terakhir ikut bagian
    terakhir. Waktu yang selisihnya < 1e-6 detik dari batas dianggap tepat di batas (masuk bagian sesudahnya)."""
    if t < -EPS:
        raise ValueError(f"waktu negatif: {t}")
    nama = pemb["bagian"][0][0]
    for n, mulai, _ in pemb["bagian"]:
        if t >= mulai - EPS:
            nama = n
    return nama


def bagian_dari_frame(idx, pemb):
    """Nama bagian untuk indeks frame (0-based). Batas frame = round(mulai × fps), mis. validasi mulai frame 21138."""
    if idx < 0:
        raise ValueError(f"indeks frame negatif: {idx}")
    nama = pemb["bagian"][0][0]
    for n, mulai, _ in pemb["bagian"]:
        if idx >= int(round(mulai * pemb["fps"])):
            nama = n
    return nama


def batas_dalam(pemb):
    """Waktu batas antarbagian (tanpa 0 dan akhir video)."""
    return [b[1] for b in pemb["bagian"][1:]]


def langgar_penyangga(t, pemb):
    """True bila t berjarak < penyangga dari batas antarbagian (jarak tepat = penyangga masih boleh)."""
    return any(abs(t - b) < pemb["penyangga"] - EPS for b in batas_dalam(pemb))


def mulai_uji(pemb):
    return next(m for n, m, _ in pemb["bagian"] if n == "uji")


def batas_setel(pemb):
    """Waktu terakhir yang boleh dipakai untuk menyetel: mulai uji dikurangi penyangga (874,8 detik)."""
    return mulai_uji(pemb) - pemb["penyangga"]


def tolak_uji(t, pemb, dengan_penyangga=False):
    """Penjaga untuk skrip penyetelan: lempar BagianUjiError bila t di bagian uji. Dengan `dengan_penyangga`, waktu
    di penyangga sebelum uji (> 874,8 detik) juga ditolak. Mengembalikan t bila aman."""
    if bagian_dari_waktu(t, pemb) == "uji":
        raise BagianUjiError(f"waktu {t:.2f} detik ada di bagian uji (>= {mulai_uji(pemb)}); tidak boleh untuk menyetel")
    if dengan_penyangga and t > batas_setel(pemb) + EPS:
        raise BagianUjiError(f"waktu {t:.2f} detik ada di penyangga sebelum bagian uji (> {batas_setel(pemb):.1f})")
    return t


def tolak_rentang_uji(mulai, selesai, pemb):
    """Penjaga rentang [mulai, selesai] untuk penyetelan (mis. latar): seluruhnya harus <= batas_setel."""
    if selesai is None:
        raise BagianUjiError("rentang tanpa akhir mencakup bagian uji; beri waktu akhir")
    tolak_uji(mulai, pemb, dengan_penyangga=True)
    tolak_uji(selesai, pemb, dengan_penyangga=True)
    return mulai, selesai


_POLA_NAMA = re.compile(r"f(\d+)_t(\d+(?:\.\d+)?)")


def waktu_dari_nama(nama, fps=None):
    """(indeks_frame, waktu_detik) dari nama file seperti `f021150_t0705.00.jpg`, atau None bila tidak cocok.

    Bila fps diberikan, waktu dihitung dari indeks frame (lebih tepat) dan dicek sama dengan waktu di nama (±0,05 s)."""
    m = _POLA_NAMA.search(os.path.basename(nama))
    if not m:
        return None
    idx, t = int(m.group(1)), float(m.group(2))
    if fps:
        t_frame = idx / fps
        if abs(t_frame - t) > 0.05:
            raise ValueError(f"{nama}: waktu di nama ({t}) tidak cocok dengan frame {idx} / {fps} fps = {t_frame:.2f}")
        t = t_frame
    return idx, t


def nama_frame(idx, fps):
    """Nama dasar standar untuk frame yang diekspor, mis. `f021150_t0705.00`."""
    return f"f{idx:06d}_t{idx / fps:07.2f}"


# ---------------------------------------------------------------------------------------------------------------------
# Frame dan privasi
# ---------------------------------------------------------------------------------------------------------------------
def baca_frame(video, idx):
    """Baca satu frame (BGR) dari video menurut indeks (0-based)."""
    cap = cv2.VideoCapture(video)
    if not cap.isOpened():
        raise FileNotFoundError(f"Video tidak bisa dibuka: {video}")
    try:
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(idx))
        ok, fr = cap.read()
    finally:
        cap.release()
    if not ok:
        raise ValueError(f"Frame {idx} tidak terbaca dari {video}")
    return fr


def buramkan_lingkaran(img, pusat, jari2, blok=8):
    """Kembalikan salinan img dengan isi lingkaran (pusat, jari2) dipikselkan (blok `blok`×`blok` per diameter) lalu
    diburamkan, sehingga wajah tidak bisa dikenali. Lingkaran boleh terpotong tepi gambar."""
    out = img.copy()
    H, W = img.shape[:2]
    cx, cy, r = int(round(pusat[0])), int(round(pusat[1])), int(math.ceil(jari2))
    x0, y0, x1, y1 = max(0, cx - r), max(0, cy - r), min(W, cx + r + 1), min(H, cy + r + 1)
    if x0 >= x1 or y0 >= y1:
        return out
    roi = out[y0:y1, x0:x1]
    h, w = roi.shape[:2]
    kecil = cv2.resize(roi, (max(1, w * blok // (2 * r + 1)), max(1, h * blok // (2 * r + 1))),
                       interpolation=cv2.INTER_AREA)
    pix = cv2.resize(kecil, (w, h), interpolation=cv2.INTER_NEAREST)
    k = max(3, (r // 4) | 1)
    pix = cv2.GaussianBlur(pix, (k, k), 0)
    m = np.zeros((h, w), np.uint8)
    cv2.circle(m, (cx - x0, cy - y0), r, 255, -1)
    roi[m > 0] = pix[m > 0]
    return out


def lingkaran_privasi(cfg):
    """Daftar (pusat, jari2) dari `cfg["privasi"]["lingkaran_wajah"]`."""
    return [(tuple(c["pusat"]), float(c["jari2"])) for c in (cfg.get("privasi") or {}).get("lingkaran_wajah", [])]


def buramkan_privasi(img, cfg):
    """Buramkan semua lingkaran overlay wajah dari config."""
    for pusat, r in lingkaran_privasi(cfg):
        img = buramkan_lingkaran(img, pusat, r)
    return img


def masker_zona(shape_hw, poligon, margin_px=0):
    """Masker uint8 (255 = dipertahankan) gabungan poligon, diperlebar `margin_px` piksel ke segala arah."""
    m = np.zeros(shape_hw[:2], np.uint8)
    for p in poligon:
        cv2.fillPoly(m, [np.asarray(p, np.int32)], 255)
    if margin_px > 0:
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * margin_px + 1, 2 * margin_px + 1))
        m = cv2.dilate(m, k)
    return m


def abu_abukan(img, masker, nilai=ABU):
    """Salinan img dengan piksel di luar masker diganti abu-abu `nilai`."""
    out = img.copy()
    out[masker == 0] = nilai
    return out


def siapkan_frame_label(img, cfg):
    """Pra-proses frame untuk data latih/label: buramkan overlay wajah, lalu abu-abukan area di luar semua zona
    (diperlebar `cfg["margin_abu_px"]`). Tidak dipakai saat `run` (inferensi memakai frame utuh)."""
    img = buramkan_privasi(img, cfg)
    m = masker_zona(img.shape, [z["points"] for z in cfg.get("zones", [])], int(cfg.get("margin_abu_px", 0)))
    return abu_abukan(img, m)
