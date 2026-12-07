import json, cv2, numpy as np
from ultralytics import YOLO
cfg = json.load(open("asset/config.json", encoding="utf-8"))
poly = np.array(cfg["zones"][0]["points"], np.int32)
def inzone(bb): return cv2.pointPolygonTest(poly, (float((bb[0]+bb[2])/2), float(bb[3])), False) >= 0
m = YOLO("yolo26s.pt")
tot = f = 0
for i, r in enumerate(m.predict("asset/clip_60s.mp4", stream=True, classes=[2,3,5,7], conf=0.1, imgsz=960, vid_stride=3, device="cpu", verbose=False)):
    if i >= 200: break
    f += 1; tot += sum(inzone(bb) for bb in r.boxes.xyxy.cpu().numpy())
print(f"predict conf=0.1: rata2 di zona={tot/f:.2f}", flush=True)
m = YOLO("yolo26s.pt")
tot = f = 0
for i, r in enumerate(m.track("asset/clip_60s.mp4", stream=True, persist=True, tracker="_eksperimen/bt_c.yaml", classes=[2,3,5,7], conf=0.1, imgsz=960, vid_stride=3, device="cpu", verbose=False)):
    if i >= 200: break
    f += 1
    if r.boxes.id is not None: tot += sum(inzone(bb) for bb in r.boxes.xyxy.cpu().numpy())
print(f"track bt_c (match 0.9, fuse off): rata2 di zona={tot/f:.2f}", flush=True)
