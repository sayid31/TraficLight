import json, sys, cv2, numpy as np
sys.path.insert(0, "asset")
from yolo_traffic import QueueMeter, TrafficCounter
cfg = json.load(open("asset/config.json", encoding="utf-8"))
bg = cv2.imread("asset/latar.png")
cap = cv2.VideoCapture("asset/videoCoba.mp4")
n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
frames = []
for k in np.linspace(0, n - 1, 24).astype(int):
    cap.set(cv2.CAP_PROP_POS_FRAMES, int(k)); frames.append(cap.read()[1])
print("t      :", " ".join(f"{int(k/30):>4}" for k in np.linspace(0, n - 1, 24).astype(int)))
for d in (30, 25):
    for st in (0.3, 0.25):
        for g in (1, 2, 3):
            c = TrafficCounter(cfg, frames[0].shape[:2], 10, {}, background=bg, queue_opts={"diff_thresh": d, "strip_thresh": st, "gap_strips": g})
            qm = c.zones[0]["queue"]
            print(f"d{d} s{st} g{g}:", " ".join(f"{qm.measure(f)[0]:>4.0f}" for f in frames))
