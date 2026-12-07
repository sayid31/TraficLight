import cv2, numpy as np
cap = cv2.VideoCapture("asset/videoCoba.mp4")
n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)); fr = []
for k in np.linspace(0, n - 1, 120).astype(int):
    cap.set(cv2.CAP_PROP_POS_FRAMES, int(k)); ok, f = cap.read()
    if ok: fr.append(f)
bg = np.median(np.stack(fr), axis=0).astype(np.uint8)
cv2.imwrite("_eksperimen/bg_full.png", bg)
cv2.imwrite("_eksperimen/bg_zona.png", cv2.resize(bg[125:406, 852:1102], None, fx=2, fy=2))
