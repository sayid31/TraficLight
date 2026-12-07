import json, sys, cv2, numpy as np
sys.path.insert(0, "asset")
from yolo_traffic import TrafficCounter
cfg = json.load(open("asset/config.json", encoding="utf-8"))
bg = cv2.imread("asset/latar.png")
cap = cv2.VideoCapture("asset/videoCoba.mp4")
for t in (382, 1148):
    cap.set(cv2.CAP_PROP_POS_FRAMES, int(t * 30)); ok, fr = cap.read()
    for d in (30,):
        c = TrafficCounter(cfg, fr.shape[:2], 10, {}, background=bg, queue_opts={"diff_thresh": d})
        q, occ, k, frac = c.zones[0]["queue"].measure(fr)
        print(f"t={t:<5} diff={d}: q={q:.0f} pita0..19 =", " ".join(f"{f:.2f}" for f in frac))
