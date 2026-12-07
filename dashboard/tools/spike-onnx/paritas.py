"""SPIKE 2c: deteksi mentah (tanpa pelacak) ONNX di Python (cv2 letterbox + onnxruntime) pada 20 frame fixture.
Keluaran: hasil/paritas-py-<H>.json = {indeks: [[x1,y1,x2,y2,skor,kelas],...]}. Dibandingkan oleh paritas.ts."""
import json
import os
import sys

import cv2
import numpy as np
import onnxruntime as ort

H = int(sys.argv[1])
akar = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
fx = os.path.join(akar, "dashboard", "storage", "fixture")
meta = json.load(open(os.path.join(fx, "meta.json")))
w, h = meta["lebar"], meta["tinggi"]
sess = ort.InferenceSession(os.path.join(akar, "dashboard", "storage", "model", f"yolo26s-{H}x960.onnx"),
                            providers=["CPUExecutionProvider"])
hasil = {}
for b in meta["bingkai_mentah"]:
    rgb = np.fromfile(os.path.join(fx, b["berkas"]), dtype=np.uint8).reshape(h, w, 3)
    r = min(H / h, 960 / w)
    nw, nh = int(round(w * r)), int(round(h * r))
    dw, dh = (960 - nw) / 2, (H - nh) / 2
    kecil = cv2.resize(rgb, (nw, nh), interpolation=cv2.INTER_LINEAR)
    atas, bawah = int(round(dh - 0.1)), int(round(dh + 0.1))
    kiri, kanan = int(round(dw - 0.1)), int(round(dw + 0.1))
    x = cv2.copyMakeBorder(kecil, atas, bawah, kiri, kanan, cv2.BORDER_CONSTANT, value=(114, 114, 114))
    x = x.transpose(2, 0, 1)[None].astype(np.float32) / 255.0
    out = sess.run(None, {"images": np.ascontiguousarray(x)})[0][0]
    d = []
    for o in out:
        if o[4] < 0.1 or int(round(o[5])) not in (2, 3, 5, 7):
            continue
        x1 = min(max((o[0] - kiri) / r, 0), w)
        y1 = min(max((o[1] - atas) / r, 0), h)
        x2 = min(max((o[2] - kiri) / r, 0), w)
        y2 = min(max((o[3] - atas) / r, 0), h)
        d.append([float(x1), float(y1), float(x2), float(y2), float(o[4]), int(round(o[5]))])
    hasil[str(b["indeks"])] = d
os.makedirs(os.path.join(os.path.dirname(__file__), "hasil"), exist_ok=True)
json.dump(hasil, open(os.path.join(os.path.dirname(__file__), "hasil", f"paritas-py-{H}.json"), "w"))
print("ok", len(hasil), "frame; rata kotak", np.mean([len(v) for v in hasil.values()]))
