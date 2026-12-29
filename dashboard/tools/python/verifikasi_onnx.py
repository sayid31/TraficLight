"""Bandingkan jumlah kotak ONNX (onnxruntime) dengan .pt pada frame yang sama (tanpa menyimpan/menampilkan gambar).

    .\\.venv\\Scripts\\python.exe dashboard\\tools\\python\\verifikasi_onnx.py --pt models\\yolo26s.pt --video riset\\asset\\clip_60s.mp4 \\
        --onnx dashboard\\storage\\model\\yolo26s-448x960.onnx dashboard\\storage\\model\\yolo26s-576x960.onnx
"""

from __future__ import annotations

import argparse
import time

import cv2
import numpy as np

KELAS = (2, 3, 5, 7)  # COCO: mobil, motor, bus, truk


def letterbox(bgr: np.ndarray, h: int, w: int) -> np.ndarray:
    r = min(h / bgr.shape[0], w / bgr.shape[1])
    nh, nw = round(bgr.shape[0] * r), round(bgr.shape[1] * r)
    kecil = cv2.resize(bgr, (nw, nh), interpolation=cv2.INTER_LINEAR)
    kanvas = np.full((h, w, 3), 114, np.uint8)
    t, l = (h - nh) // 2, (w - nw) // 2
    kanvas[t : t + nh, l : l + nw] = kecil
    return kanvas


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--pt", required=True)
    p.add_argument("--video", required=True)
    p.add_argument("--onnx", nargs="+", required=True)
    p.add_argument("--frame", type=int, nargs="+", default=[0, 300])
    p.add_argument("--conf", type=float, default=0.1)
    args = p.parse_args()

    import onnxruntime as ort
    from ultralytics import YOLO

    cap = cv2.VideoCapture(args.video)
    frames = []
    for idx in args.frame:
        cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
        ok, f = cap.read()
        if ok:
            frames.append((idx, f))
    pt = YOLO(args.pt)
    ref = {}
    for idx, f in frames:
        r = pt.predict(f, imgsz=960, conf=args.conf, classes=list(KELAS), device="cpu", verbose=False)[0]
        ref[idx] = len(r.boxes)
    print("pt", ref)
    for jalur in args.onnx:
        sess = ort.InferenceSession(jalur, providers=["CPUExecutionProvider"])
        nama = sess.get_inputs()[0].name
        _, _, h, w = sess.get_inputs()[0].shape
        for idx, f in frames:
            x = letterbox(f, h, w)[:, :, ::-1].transpose(2, 0, 1)[None].astype(np.float32) / 255.0
            t0 = time.time()
            y = sess.run(None, {nama: np.ascontiguousarray(x)})[0][0]  # [300,6]: x1,y1,x2,y2,skor,kelas
            dt = (time.time() - t0) * 1000
            n = int(np.sum((y[:, 4] >= args.conf) & np.isin(y[:, 5].astype(int), KELAS)))
            print(jalur.split("\\")[-1], "frame", idx, "kotak_onnx", n, "kotak_pt", ref[idx], f"{dt:.0f} ms")


if __name__ == "__main__":
    main()
