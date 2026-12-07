"""Bandingkan deteksi di zona: frame penuh vs crop zona yang diperbesar."""
import json, sys
import cv2, numpy as np
from ultralytics import YOLO

video, config, out_dir = sys.argv[1], sys.argv[2], sys.argv[3]
COCO = {2: "mobil", 3: "motor", 5: "bus", 7: "truk"}
cfg = json.load(open(config, encoding="utf-8"))
poly = np.array(cfg["zones"][0]["points"], np.int32)
cap = cv2.VideoCapture(video)
fps = cap.get(cv2.CAP_PROP_FPS)
x, y, w, h = cv2.boundingRect(poly)
m = 40
x1, y1 = max(0, x - m), max(0, y - m)
for t in (5, 15, 25, 40):
    cap.set(cv2.CAP_PROP_POS_FRAMES, int(t * fps))
    ok, fr = cap.read()
    H, W = fr.shape[:2]
    x2, y2 = min(W, x + w + m), min(H, y + h + m)
    crop = fr[y1:y2, x1:x2]
    for mdl in ("yolo26n.pt", "yolo26s.pt"):
        model = YOLO(mdl)
        res = {}
        for mode, img, sz, off in (("penuh960", fr, 960, (0, 0)), ("crop640", crop, 640, (x1, y1))):
            for conf in (0.25, 0.1):
                r = model.predict(img, imgsz=sz, conf=conf, classes=list(COCO), verbose=False)[0]
                n = 0; kel = {}
                for b, c in zip(r.boxes.xyxy.cpu().numpy(), r.boxes.cls.int().tolist()):
                    ax, ay = (b[0] + b[2]) / 2 + off[0], b[3] + off[1]
                    if cv2.pointPolygonTest(poly, (float(ax), float(ay)), False) >= 0:
                        n += 1; kel[COCO[c]] = kel.get(COCO[c], 0) + 1
                res[f"{mode}@{conf}"] = (n, kel)
                if mdl == "yolo26s.pt" and mode == "crop640" and conf == 0.25:
                    vis = r.plot()
                    cv2.imwrite(f"{out_dir}/crop_t{t}.png", cv2.resize(vis, None, fx=2, fy=2))
        print(f"t={t:>2}s {mdl:<11}", res, flush=True)
    if t == 25:
        cv2.imwrite(f"{out_dir}/zona_t{t}.png", cv2.resize(crop, None, fx=2, fy=2))
