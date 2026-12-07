"""Sekali pakai (Tugas A tahap 1): gambar konfirmasi zona "area lain" (draf), lingkaran wajah, dan area abu-abu.

Pemakaian (dari root TraficLight):
  .\\.venv\\Scripts\\python.exe _eksperimen\\buat_konfirmasi_area_lain.py --frame 9000
Frame harus di bagian latih/setel (dicek dengan penjaga di alat_data).
"""
import argparse
import json
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "asset"))
import alat_data as ad  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--video", default="asset/videoCoba.mp4")
ap.add_argument("--config", default="asset/config.json")
ap.add_argument("--frame", type=int, default=9000)
ap.add_argument("--out", default="asset/hasil_konfirmasi/konfirmasi_area_lain.jpg")
ap.add_argument("--lebar", type=int, default=640)
a = ap.parse_args()

pemb = ad.baca_pembagian()
ad.tolak_uji(a.frame / pemb["fps"], pemb, dengan_penyangga=True)
cfg = json.load(open(a.config, encoding="utf-8"))
img = ad.buramkan_privasi(ad.baca_frame(a.video, a.frame), cfg)
H, W = img.shape[:2]

# Area yang akan diabu-abukan: diarsir tipis (bukan diabu-abukan penuh) agar isinya tetap terlihat
m = ad.masker_zona(img.shape, [z["points"] for z in cfg["zones"]], int(cfg.get("margin_abu_px", 0)))
luar = m == 0
vis = img.copy()
vis[luar] = (0.6 * vis[luar] + 0.4 * ad.ABU).astype(np.uint8)
arsir = np.zeros((H, W), np.uint8)
for k in range(-H, W, 14):
    cv2.line(arsir, (k, 0), (k + H, H), 255, 1)
sel = luar & (arsir > 0)
vis[sel] = (0.5 * vis[sel] + 0.5 * np.array([60, 60, 60])).astype(np.uint8)
cnt, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
cv2.drawContours(vis, cnt, -1, (200, 200, 200), 1)  # batas margin abu-abu

warna = {"antrean timur": (0, 200, 255), "area lain": (80, 255, 80)}
for z in cfg["zones"]:
    cv2.polylines(vis, [np.array(z["points"], np.int32)], True, warna.get(z["name"], (255, 255, 255)), 3)
for ln in cfg["lines"]:
    cv2.line(vis, tuple(ln["a"]), tuple(ln["b"]), (0, 255, 255), 4)
for pusat, r in ad.lingkaran_privasi(cfg):
    cv2.circle(vis, tuple(int(v) for v in pusat), int(r), (255, 0, 255), 3)

s = a.lebar / W
vis = cv2.resize(vis, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
legenda = [((0, 200, 255), "zona antrean timur"), ((80, 255, 80), "zona area lain (DRAF)"),
           ((0, 255, 255), "garis timur"), ((255, 0, 255), "lingkaran wajah (diburamkan)"),
           ((200, 200, 200), f"arsir = diabu-abukan (margin {cfg.get('margin_abu_px', 0)} px)")]
x0, y0 = 6, 6
cv2.rectangle(vis, (x0, y0), (x0 + 250, y0 + 14 * len(legenda) + 8), (0, 0, 0), -1)
for i, (c, t) in enumerate(legenda):
    y = y0 + 14 + 14 * i
    cv2.rectangle(vis, (x0 + 5, y - 8), (x0 + 15, y), c, -1)
    cv2.putText(vis, t, (x0 + 20, y), cv2.FONT_HERSHEY_SIMPLEX, 0.38, (255, 255, 255), 1, cv2.LINE_AA)
cv2.putText(vis, f"frame {a.frame} (t={a.frame / pemb['fps']:.1f} s, bagian latih)", (x0, vis.shape[0] - 6),
            cv2.FONT_HERSHEY_SIMPLEX, 0.38, (255, 255, 255), 1, cv2.LINE_AA)
os.makedirs(os.path.dirname(a.out), exist_ok=True)
cv2.imwrite(a.out, vis, [cv2.IMWRITE_JPEG_QUALITY, 88])
print("Tersimpan:", a.out, vis.shape[1], "x", vis.shape[0])
