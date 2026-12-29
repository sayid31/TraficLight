#!/usr/bin/env python3
"""Diagnosis: catat semua deteksi di awal video dan posisinya terhadap tiap garis.

Untuk mencari tahu kenapa kendaraan tidak terhitung: tidak terdeteksi, ID berganti,
atau melintas di luar ujung garis. Tidak mengubah logika penghitungan.

Pemakaian:
  python diagnose_tracks.py --video clip_60s.mp4 --config config.json --seconds 5 --out diag.csv
"""
import argparse
import csv
import json
import os
from collections import defaultdict

from yolo_traffic import COCO, HERE, seg_t, side


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--video", required=True)
    ap.add_argument("--config", required=True)
    ap.add_argument("--model", default="models/yolo26s.pt")
    ap.add_argument("--tracker", default=os.path.join(HERE, "bytetrack_padat.yaml"))
    ap.add_argument("--conf", type=float, default=0.1, help="sengaja rendah untuk melihat deteksi lemah")
    ap.add_argument("--imgsz", type=int, default=960)
    ap.add_argument("--vid-stride", type=int, default=3)
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--seconds", type=float, default=5.0)
    ap.add_argument("--margin", type=float, default=80.0, help="piksel di sekitar garis yang dicatat")
    ap.add_argument("--out", default="diag.csv")
    args = ap.parse_args()

    import cv2
    from ultralytics import YOLO

    with open(args.config, encoding="utf-8") as fh:
        cfg = json.load(fh)
    cap = cv2.VideoCapture(args.video)
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    cap.release()
    lines = cfg.get("lines", [])

    model = YOLO(args.model)
    stream = model.track(source=args.video, stream=True, persist=True, tracker=args.tracker, classes=list(COCO),
                         conf=args.conf, imgsz=args.imgsz, device=args.device, vid_stride=args.vid_stride,
                         verbose=False)
    rows = []
    for i, r in enumerate(stream):
        t = i * args.vid_stride / fps
        if t > args.seconds:
            break
        b = r.boxes
        if b is None or len(b) == 0:
            continue
        ids = b.id.int().cpu().tolist() if b.id is not None else [-1] * len(b)
        for tid, box, c, cf in zip(ids, b.xyxy.cpu().numpy(), b.cls.int().cpu().tolist(), b.conf.cpu().tolist()):
            x1, y1, x2, y2 = (float(v) for v in box)
            p = ((x1 + x2) / 2.0, y2)
            for ln in lines:
                a, bb = ln["a"], ln["b"]
                L = ((bb[0] - a[0]) ** 2 + (bb[1] - a[1]) ** 2) ** 0.5
                dist = side(a, bb, p) / L  # jarak bertanda ke garis (piksel)
                tt = seg_t(a, bb, p)       # 0..1 = di antara kedua ujung garis
                if abs(dist) > args.margin or not -0.5 <= tt <= 1.5:
                    continue
                from_sign = 1 if side(a, bb, ln["from"]) > 0 else -1
                rows.append({"frame": i, "t": round(t, 2), "garis": ln["name"], "tid": tid,
                             "kelas": COCO.get(c, str(c)), "conf": round(cf, 2),
                             "ax": round(p[0], 1), "ay": round(p[1], 1),
                             "sisi": "asal" if dist * from_sign > 0 else "tujuan",
                             "jarak_px": round(abs(dist), 1), "posisi_sepanjang_garis": round(tt, 2)})
    with open(args.out, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]) if rows else ["frame"])
        w.writeheader()
        w.writerows(rows)

    # Ringkasan per track: kelas, conf, sisi awal -> akhir, apakah melintas di dalam ujung garis
    tracks = defaultdict(list)
    for r in rows:
        tracks[(r["garis"], r["tid"])].append(r)
    print(f"{'garis':<8}{'tid':>5}  {'t_awal':>6}{'t_akhir':>8}  {'kelas':<16}{'conf':>10}  {'sisi':<16}{'posisi':>12}  n")
    for (g, tid), rs in sorted(tracks.items(), key=lambda kv: kv[1][0]["t"]):
        kel = "/".join(sorted({r["kelas"] for r in rs}))
        cf = f"{min(r['conf'] for r in rs):.2f}-{max(r['conf'] for r in rs):.2f}"
        sisi = f"{rs[0]['sisi']}->{rs[-1]['sisi']}"
        pos = f"{min(r['posisi_sepanjang_garis'] for r in rs):.2f}-{max(r['posisi_sepanjang_garis'] for r in rs):.2f}"
        print(f"{g:<8}{tid:>5}  {rs[0]['t']:>6}{rs[-1]['t']:>8}  {kel:<16}{cf:>10}  {sisi:<16}{pos:>12}  {len(rs)}")
    print(f"\nDetail per frame: {args.out} ({len(rows)} baris)")


if __name__ == "__main__":
    main()
