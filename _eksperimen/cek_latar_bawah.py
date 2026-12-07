"""Sekali pakai (Tugas A tahap 1): potongan bawah latar baru (y 200-574), grid 50 px berlabel koordinat asli."""
import sys

import cv2

img = cv2.imread(sys.argv[1])
H, W = img.shape[:2]
y0 = 200
for x in range(0, W, 50):
    cv2.line(img, (x, y0), (x, H), (255, 255, 255) if x % 100 == 0 else (150, 150, 150), 1)
for y in range(y0, H, 50):
    cv2.line(img, (0, y), (W, y), (255, 255, 255) if y % 100 == 0 else (150, 150, 150), 1)
for x in range(0, W, 100):
    cv2.putText(img, str(x), (x + 2, y0 + 16), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 0, 255), 2)
for y in range(y0 + 50, H, 50):
    cv2.putText(img, str(y), (2, y - 3), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 0, 255), 2)
crop = img[y0:H]
s = 960 / W
cv2.imwrite(sys.argv[2], cv2.resize(crop, None, fx=s, fy=s, interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 85])
