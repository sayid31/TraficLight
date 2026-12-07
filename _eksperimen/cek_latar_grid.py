"""Sekali pakai (Tugas A tahap 1): latar baru dikecilkan + grid koordinat asli + zona antrean, untuk cek & pilih poligon."""
import json
import sys

import cv2
import numpy as np

img = cv2.imread(sys.argv[1])
cfg = json.load(open(sys.argv[2], encoding="utf-8"))
H, W = img.shape[:2]
for z in cfg["zones"]:
    cv2.polylines(img, [np.array(z["points"], np.int32)], True, (0, 200, 255), 2)
for x in range(0, W, 50):
    cv2.line(img, (x, 0), (x, H), (255, 255, 255) if x % 100 == 0 else (120, 120, 120), 1)
for y in range(0, H, 50):
    cv2.line(img, (0, y), (W, y), (255, 255, 255) if y % 100 == 0 else (120, 120, 120), 1)
for x in range(0, W, 100):
    cv2.putText(img, str(x), (x + 2, 14), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 255), 2)
for y in range(100, H, 100):
    cv2.putText(img, str(y), (2, y - 3), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 255), 2)
s = 640 / W
cv2.imwrite(sys.argv[3], cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 85])
print(img.shape)
