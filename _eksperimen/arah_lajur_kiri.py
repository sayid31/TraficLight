"""Sekali pakai (12 Nov 2026, Tugas A tahap 2): arah gerak di sekitar lajur kiri zona antrean timur.

Optical flow Farneback antara frame t dan t+3 (0,1 s) pada titik waktu tiap 5 detik di bagian latih (0-698,6 s) saja.
Cetak grid rata-rata dy (piksel per 0,1 s) per sel 20x20 px untuk piksel yang bergerak (|v| > 1 px), dan jumlah sampel.
dy < 0 = bergerak ke atas gambar = menjauhi garis henti/persimpangan.
Juga membuat 1 gambar crop latar (<= 640 px) dengan grid, zona, garis, dan panah arah per sel.
"""
import json
import os
import sys

import cv2
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "asset"))
import alat_data as ad  # noqa: E402

X0, Y0, X1, Y1 = 700, 140, 1000, 400  # area analisis
SEL = 20


def main():
    pemb = ad.baca_pembagian()
    video = os.path.join(ROOT, "asset", "videoCoba.mp4")
    cap = cv2.VideoCapture(video)
    fps = cap.get(cv2.CAP_PROP_FPS)
    waktu = np.arange(0, 698.6 - 1, 5.0)
    gy, gx = (Y1 - Y0) // SEL, (X1 - X0) // SEL
    sdy = np.zeros((gy, gx)); sdx = np.zeros((gy, gx)); n = np.zeros((gy, gx))
    naik = np.zeros((gy, gx)); turun = np.zeros((gy, gx))
    for t in waktu:
        ad.tolak_uji(t + 1, pemb, dengan_penyangga=True)
        idx = int(round(t * fps))
        cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
        ok0, f0 = cap.read()
        cap.read(); cap.read()
        ok1, f1 = cap.read()
        if not (ok0 and ok1):
            continue
        g0 = cv2.cvtColor(f0[Y0:Y1, X0:X1], cv2.COLOR_BGR2GRAY)
        g1 = cv2.cvtColor(f1[Y0:Y1, X0:X1], cv2.COLOR_BGR2GRAY)
        fl = cv2.calcOpticalFlowFarneback(g0, g1, None, 0.5, 3, 15, 3, 5, 1.2, 0)
        mag = np.hypot(fl[..., 0], fl[..., 1])
        gerak = mag > 1.0
        for i in range(gy):
            for j in range(gx):
                m = gerak[i * SEL:(i + 1) * SEL, j * SEL:(j + 1) * SEL]
                if m.sum() < 20:
                    continue
                v = fl[i * SEL:(i + 1) * SEL, j * SEL:(j + 1) * SEL][m]
                sdx[i, j] += v[:, 0].mean(); sdy[i, j] += v[:, 1].mean(); n[i, j] += 1
                naik[i, j] += v[:, 1].mean() < -0.5
                turun[i, j] += v[:, 1].mean() > 0.5
    cap.release()
    mdy = np.where(n > 0, sdy / np.maximum(n, 1), np.nan)
    mdx = np.where(n > 0, sdx / np.maximum(n, 1), np.nan)
    print(f"{len(waktu)} titik waktu (0-{waktu[-1]:.0f} s). Baris = y awal sel, kolom = x awal sel.")
    print("Rata-rata dy (px/0,1 s) sel bergerak; '.' = < 5 sampel")
    print("     " + "".join(f"{X0 + j * SEL:>5d}" for j in range(gx)))
    for i in range(gy):
        print(f"{Y0 + i * SEL:>4d} " + "".join(f"{mdy[i, j]:>5.1f}" if n[i, j] >= 5 else "    ." for j in range(gx)))
    print("Fraksi naik (dy<-0,5) di antara sampel bergerak, %:")
    print("     " + "".join(f"{X0 + j * SEL:>5d}" for j in range(gx)))
    for i in range(gy):
        print(f"{Y0 + i * SEL:>4d} " + "".join(f"{100 * naik[i, j] / n[i, j]:>5.0f}" if n[i, j] >= 5 else "    ."
                                              for j in range(gx)))

    # Gambar cek: crop latar + grid + zona + garis + panah
    with open(os.path.join(ROOT, "asset", "config.json"), encoding="utf-8") as fh:
        cfg = json.load(fh)
    bg = cv2.imread(os.path.join(ROOT, "asset", "latar.png"))
    cx0, cy0, cx1, cy1 = 640, 120, 1120, 460
    img = bg.copy()
    for z in cfg["zones"]:
        cv2.polylines(img, [np.array(z["points"], np.int32)], True, (0, 200, 255) if "antrean" in z["name"]
                      else (255, 0, 255), 1)
    for l in cfg["lines"]:
        cv2.line(img, tuple(l["a"]), tuple(l["b"]), (0, 255, 255), 1)
    for i in range(gy):
        for j in range(gx):
            if n[i, j] >= 5:
                c = (X0 + j * SEL + SEL // 2, Y0 + i * SEL + SEL // 2)
                e = (int(c[0] + 2 * mdx[i, j]), int(c[1] + 2 * mdy[i, j]))
                cv2.arrowedLine(img, c, e, (0, 0, 255) if mdy[i, j] < 0 else (0, 255, 0), 1, tipLength=0.4)
    crop = img[cy0:cy1, cx0:cx1].copy()
    s = 640 / crop.shape[1]
    crop = cv2.resize(crop, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    for x in range(cx0, cx1 + 1, 40):
        xx = int((x - cx0) * s)
        cv2.line(crop, (xx, 0), (xx, crop.shape[0]), (255, 255, 255), 1)
        cv2.putText(crop, str(x), (xx + 1, 10), cv2.FONT_HERSHEY_SIMPLEX, 0.3, (255, 255, 255), 1)
    for y in range(cy0, cy1 + 1, 40):
        yy = int((y - cy0) * s)
        cv2.line(crop, (0, yy), (crop.shape[1], yy), (255, 255, 255), 1)
        cv2.putText(crop, str(y), (1, yy - 2), cv2.FONT_HERSHEY_SIMPLEX, 0.3, (255, 255, 255), 1)
    out = os.path.join(ROOT, "_eksperimen", "cek_lajur_kiri.jpg")
    cv2.imwrite(out, crop, [cv2.IMWRITE_JPEG_QUALITY, 90])
    print("Gambar:", out, crop.shape[1], "x", crop.shape[0])


if __name__ == "__main__":
    main()
