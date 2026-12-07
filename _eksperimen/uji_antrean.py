import json, sys, cv2, numpy as np
sys.path.insert(0, "asset")
from yolo_traffic import TrafficCounter, draw
diff = int(sys.argv[1]) if len(sys.argv) > 1 else 30
st = float(sys.argv[2]) if len(sys.argv) > 2 else 0.3
cfg = json.load(open("asset/config.json", encoding="utf-8"))
bg = cv2.imread("asset/latar.png")
cap = cv2.VideoCapture("asset/videoCoba.mp4")
n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
tiles, vals = [], []
for k in np.linspace(0, n - 1, 24).astype(int):
    cap.set(cv2.CAP_PROP_POS_FRAMES, int(k)); ok, fr = cap.read()
    c = TrafficCounter(cfg, fr.shape[:2], 10, {}, background=bg, queue_opts={"diff_thresh": diff, "strip_thresh": st})
    s = c.update([], fr)["zones"]["antrean timur"]
    vis = draw(fr, c)[125:406, 852:1102].copy()
    cv2.rectangle(vis, (0, 0), (250, 22), (0, 0, 0), -1)
    cv2.putText(vis, f"t={k/30:.0f}s q={s['antrean']:.0f}% occ={s['occ_bg']:.0f}%", (3, 16), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
    tiles.append(vis); vals.append(round(s['antrean']))
rows = [np.hstack(tiles[i:i+6]) for i in range(0, 24, 6)]
cv2.imwrite("_eksperimen/antrean_grid.jpg", np.vstack(rows))
print(vals)
