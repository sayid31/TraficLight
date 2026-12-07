import json, sys, cv2, numpy as np
from ultralytics import YOLO
cfg = json.load(open("asset/config.json", encoding="utf-8"))
poly = np.array(cfg["zones"][0]["points"], np.int32)
for tracker, conf in (("bytetrack.yaml", 0.25), ("bytetrack.yaml", 0.1), ("_eksperimen/bt_0.15.yaml", 0.1), ("_eksperimen/bt_0.1.yaml", 0.1)):
    m = YOLO("yolo26s.pt")
    tot = f = 0; ids = set()
    for i, r in enumerate(m.track("asset/clip_60s.mp4", stream=True, persist=True, tracker=tracker, classes=[2,3,5,7], conf=conf, imgsz=960, vid_stride=3, device="cpu", verbose=False)):
        if i >= 200: break
        f += 1
        b = r.boxes
        if b.id is None: continue
        for tid, bb in zip(b.id.int().tolist(), b.xyxy.cpu().numpy()):
            if cv2.pointPolygonTest(poly, (float((bb[0]+bb[2])/2), float(bb[3])), False) >= 0:
                tot += 1; ids.add(tid)
    print(f"{tracker:<26} conf={conf}: rata2 di zona={tot/f:.2f}, id unik di zona={len(ids)}", flush=True)
