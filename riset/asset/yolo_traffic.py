#!/usr/bin/env python3
"""Hitung kendaraan dari video persimpangan dengan YOLO (Ultralytics).

Keluaran: jumlah masuk/keluar per garis, kepadatan per zona (jumlah, PCU,
okupansi %, kendaraan menunggu), panjang antrean per zona (dari gambar latar,
tanpa YOLO), video beranotasi, CSV per interval, summary.json.

Pemakaian:
  python yolo_traffic.py setup      --video video.mp4 --config config.json
  python yolo_traffic.py background --video video.mp4 --out latar.png
  python yolo_traffic.py run        --video video.mp4 --config config.json --background latar.png --out hasil
"""
import argparse
import csv
import json
import math
import os
import time
from collections import defaultdict, deque

import cv2
import numpy as np

# Kelas COCO yang dipakai: 2 mobil, 3 motor, 5 bus, 7 truk
COCO = {2: "mobil", 3: "motor", 5: "bus", 7: "truk"}
# Bobot PCU HANYA placeholder. Ganti sesuai pedoman (PKJI) sebelum dipakai di laporan.
PCU_DEFAULT = {"mobil": 1.0, "motor": 0.25, "bus": 1.2, "truk": 1.3}
COLORS = {"mobil": (255, 160, 0), "motor": (0, 200, 0), "bus": (0, 140, 255), "truk": (200, 0, 200)}
HERE = os.path.dirname(os.path.abspath(__file__))


def side(a, b, p):
    return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])


def seg_t(a, b, p):
    dx, dy = b[0] - a[0], b[1] - a[1]
    return ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)


def sign(v):
    return (v > 0) - (v < 0)


class QueueMeter:
    """Panjang antrean satu zona dari selisih frame dengan gambar latar (jalan kosong), tanpa YOLO.

    Zona dibagi menjadi `n_strips` pita sejajar garis henti, dengan tebal sama dalam piksel. Pita "terisi" bila
    fraksi piksel yang berbeda dari latar >= strip_thresh. Antrean = pita terisi berturut-turut mulai dari garis
    henti; celah sampai `gap_strips` pita kosong masih dianggap bagian antrean (jarak antarkendaraan).
    Karena perspektif, pita yang jauh dari kamera mewakili jarak jalan lebih panjang daripada pita dekat.
    """

    def __init__(self, zone_mask, stop_a, stop_b, from_sign, background, diff_thresh=30, strip_thresh=0.3,
                 n_strips=20, gap_strips=2):
        ys, xs = np.nonzero(zone_mask)
        self.x0, self.y0, self.x1, self.y1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
        self.inside = zone_mask[self.y0:self.y1, self.x0:self.x1] > 0
        L = math.dist(stop_a, stop_b)
        # Jarak tiap piksel zona dari garis henti, positif ke arah sisi datang kendaraan
        d = side(stop_a, stop_b, (xs.astype(np.float64), ys.astype(np.float64))) * from_sign / L
        d = np.clip(d, 0, None)
        span = max(d.max(), 1e-9)
        self.labels = np.full(self.inside.shape, -1, np.int32)
        self.labels[ys - self.y0, xs - self.x0] = np.minimum(n_strips - 1, (d / span * n_strips).astype(np.int32))
        self.lab = self.labels[self.inside]
        self.strip_px = np.maximum(1, np.bincount(self.lab, minlength=n_strips))
        self.n, self.gap, self.strip_thresh, self.diff_thresh = n_strips, gap_strips, strip_thresh, diff_thresh
        self.bg = self._prep(background[self.y0:self.y1, self.x0:self.x1])
        self.kernel = np.ones((3, 3), np.uint8)

    @staticmethod
    def _prep(img):
        return cv2.GaussianBlur(img, (5, 5), 0).astype(np.int16)

    def measure(self, frame):
        """Kembalikan (antrean_persen, okupansi_latar_persen, jumlah_pita_antrean, fraksi_per_pita)."""
        cur = self._prep(frame[self.y0:self.y1, self.x0:self.x1])
        diff = np.abs(cur - self.bg).max(axis=2)
        fg = ((diff > self.diff_thresh) * 255).astype(np.uint8)
        fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, self.kernel)
        fg_in = fg[self.inside] > 0
        frac = np.bincount(self.lab, weights=fg_in, minlength=self.n) / self.strip_px
        k, gap = 0, 0
        for i, f in enumerate(frac):
            if f >= self.strip_thresh:
                k, gap = i + 1, 0
            else:
                gap += 1
                if gap > self.gap:
                    break
        return 100.0 * k / self.n, 100.0 * fg_in.mean(), k, frac

    def queue_mask(self, k):
        """Mask (koordinat potongan zona) untuk pita 0..k-1, untuk digambar."""
        return (self.labels >= 0) & (self.labels < k)


class TrafficCounter:
    def __init__(self, cfg, shape_hw, eff_fps, pcu, still_sec=1.5, still_frac=0.004, anchor="bottom",
                 background=None, queue_opts=None):
        self.H, self.W = shape_hw
        self.pcu = pcu
        self.anchor = anchor
        self.still_frames = max(2, int(round(eff_fps * still_sec)))
        self.still_px = still_frac * math.hypot(self.W, self.H)
        self.lines = []
        for ln in cfg.get("lines", []):
            a, b, f = tuple(ln["a"]), tuple(ln["b"]), tuple(ln["from"])
            self.lines.append({"name": ln["name"], "a": a, "b": b, "from_sign": sign(side(a, b, f))})
        if background is not None and background.shape[:2] != (self.H, self.W):
            raise ValueError(f"Ukuran gambar latar {background.shape[1]}x{background.shape[0]} "
                             f"tidak sama dengan video {self.W}x{self.H}")
        by_name = {l["name"]: l for l in self.lines}
        self.zones = []
        for z in cfg.get("zones", []):
            poly = np.array(z["points"], np.int32)
            mask = np.zeros((self.H, self.W), np.uint8)
            cv2.fillPoly(mask, [poly], 255)
            q = None
            stop = z.get("garis_henti")
            if stop and background is not None:
                if stop not in by_name:
                    raise ValueError(f"Zona '{z['name']}': garis_henti '{stop}' tidak ada di daftar garis")
                ln = by_name[stop]
                q = QueueMeter(mask, ln["a"], ln["b"], ln["from_sign"], background, **(queue_opts or {}))
            self.zones.append({"name": z["name"], "poly": poly, "mask": mask, "area": int(np.count_nonzero(mask)),
                               "queue": q})
        self.antrean_total = {z["name"]: {"jumlah": 0.0, "maks": 0.0, "frame": 0} for z in self.zones if z["queue"]}
        self.hist = defaultdict(lambda: deque(maxlen=self.still_frames))
        # last_off: titik terakhir per track per garis yang tidak tepat di garis (side != 0)
        self.last_off, self.last_seen, self.counted = defaultdict(dict), {}, set()
        # Statistik deteksi: suara kelas per track ID dan jumlah deteksi per kelas (tidak dipangkas)
        self.cls_votes = defaultdict(lambda: defaultdict(int))
        self.det_per_cls = defaultdict(int)
        self.events = []  # (frame_idx, garis, arah, track_id, kelas) untuk tiap hitungan
        self.frame_idx = 0
        self.totals = {l["name"]: {d: defaultdict(int) for d in ("masuk", "keluar")} for l in self.lines}
        self.pcu_totals = {l["name"]: {"masuk": 0.0, "keluar": 0.0} for l in self.lines}
        self._reset_interval()
        self.last = {"dets": [], "zones": {}}

    def _reset_interval(self):
        self.iv_lines = {l["name"]: {"masuk": 0, "keluar": 0} for l in self.lines}
        self.iv_zones = {z["name"]: {"n": 0.0, "pcu": 0.0, "occ": 0.0, "wait": 0.0} for z in self.zones}
        self.iv_queue = {z["name"]: {"q": 0.0, "qmax": 0.0, "occ_bg": 0.0, "frames": 0}
                         for z in self.zones if z["queue"]}
        self.iv_frames = 0

    def _anchor(self, box):
        x1, y1, x2, y2 = box
        return ((x1 + x2) / 2.0, y2 if self.anchor == "bottom" else (y1 + y2) / 2.0)

    def _is_still(self, hist):
        if len(hist) < self.still_frames:
            return False
        return math.dist(hist[0], hist[-1]) < self.still_px

    def _check_cross(self, ln, tid, cls, p1):
        s1 = side(ln["a"], ln["b"], p1)
        if s1 == 0:
            return  # tepat di garis: putuskan saat titik berikutnya keluar dari garis
        off = self.last_off[tid]
        p0 = off.get(ln["name"])
        off[ln["name"]] = p1
        key = (ln["name"], tid)
        if p0 is None or key in self.counted:
            return
        s0 = side(ln["a"], ln["b"], p0)
        if s0 * s1 > 0:
            return
        k = s0 / (s0 - s1)
        q = (p0[0] + (p1[0] - p0[0]) * k, p0[1] + (p1[1] - p0[1]) * k)
        if not 0.0 <= seg_t(ln["a"], ln["b"], q) <= 1.0:
            return
        direction = "masuk" if sign(s0) == ln["from_sign"] else "keluar"
        self.counted.add(key)
        self.totals[ln["name"]][direction][cls] += 1
        self.pcu_totals[ln["name"]][direction] += self.pcu.get(cls, 1.0)
        self.iv_lines[ln["name"]][direction] += 1
        self.events.append((self.frame_idx, ln["name"], direction, tid, cls))

    def update(self, dets, frame=None):
        """dets: daftar (track_id, (x1, y1, x2, y2), nama_kelas). frame: BGR, hanya dipakai untuk antrean."""
        self.frame_idx += 1
        veh_mask = np.zeros((self.H, self.W), np.uint8)
        out = []
        for tid, box, cls in dets:
            p = self._anchor(box)
            self.hist[tid].append(p)
            self.last_seen[tid] = self.frame_idx
            self.cls_votes[tid][cls] += 1
            self.det_per_cls[cls] += 1
            for ln in self.lines:
                self._check_cross(ln, tid, cls, p)
            out.append((tid, box, cls, self._is_still(self.hist[tid])))
            cv2.rectangle(veh_mask, (int(box[0]), int(box[1])), (int(box[2]), int(box[3])), 255, -1)
        zstats = {}
        for z in self.zones:
            n, pcu, wait = 0, 0.0, 0
            for tid, box, cls, still in out:
                p = self._anchor(box)
                if cv2.pointPolygonTest(z["poly"], (float(p[0]), float(p[1])), False) >= 0:
                    n += 1
                    pcu += self.pcu.get(cls, 1.0)
                    wait += 1 if still else 0
            occ = 100.0 * np.count_nonzero(cv2.bitwise_and(z["mask"], veh_mask)) / z["area"] if z["area"] else 0.0
            zstats[z["name"]] = {"n": n, "pcu": pcu, "occ": occ, "wait": wait}
            for k, v in zstats[z["name"]].items():
                self.iv_zones[z["name"]][k] += v
            if z["queue"] is not None and frame is not None:
                q, occ_bg, strips, _ = z["queue"].measure(frame)
                zstats[z["name"]].update(antrean=q, occ_bg=occ_bg, strips=strips)
                iq, tq = self.iv_queue[z["name"]], self.antrean_total[z["name"]]
                iq["q"] += q
                iq["qmax"] = max(iq["qmax"], q)
                iq["occ_bg"] += occ_bg
                iq["frames"] += 1
                tq["jumlah"] += q
                tq["maks"] = max(tq["maks"], q)
                tq["frame"] += 1
        self.iv_frames += 1
        self.last = {"dets": out, "zones": zstats}
        if self.frame_idx % 300 == 0:
            old = [t for t, f in self.last_seen.items() if self.frame_idx - f > 150]
            for t in old:
                for d in (self.hist, self.last_off, self.last_seen):
                    d.pop(t, None)
        return self.last

    def flush(self, t_sec):
        f = max(1, self.iv_frames)
        row = {"waktu_detik": round(t_sec, 2)}
        for z in self.zones:
            s = self.iv_zones[z["name"]]
            row[z["name"] + "_jumlah_rata2"] = round(s["n"] / f, 2)
            row[z["name"] + "_pcu_rata2"] = round(s["pcu"] / f, 2)
            row[z["name"] + "_okupansi_persen_rata2"] = round(s["occ"] / f, 2)
            row[z["name"] + "_menunggu_rata2"] = round(s["wait"] / f, 2)
            if z["name"] in self.iv_queue:
                iq = self.iv_queue[z["name"]]
                fq = max(1, iq["frames"])
                row[z["name"] + "_antrean_persen_rata2"] = round(iq["q"] / fq, 2)
                row[z["name"] + "_antrean_persen_maks"] = round(iq["qmax"], 2)
                row[z["name"] + "_okupansi_latar_persen_rata2"] = round(iq["occ_bg"] / fq, 2)
        for l in self.lines:
            for d in ("masuk", "keluar"):
                row[f"{l['name']}_{d}_interval"] = self.iv_lines[l["name"]][d]
                row[f"{l['name']}_{d}_total"] = sum(self.totals[l["name"]][d].values())
        self._reset_interval()
        return row

    def columns(self):
        cols = ["waktu_detik"]
        for z in self.zones:
            cols += [z["name"] + s for s in ("_jumlah_rata2", "_pcu_rata2", "_okupansi_persen_rata2", "_menunggu_rata2")]
            if z["queue"] is not None:
                cols += [z["name"] + s for s in ("_antrean_persen_rata2", "_antrean_persen_maks",
                                                 "_okupansi_latar_persen_rata2")]
        for l in self.lines:
            for d in ("masuk", "keluar"):
                cols += [f"{l['name']}_{d}_interval", f"{l['name']}_{d}_total"]
        return cols

    def summary(self):
        res = {}
        for l in self.lines:
            n = l["name"]
            res[n] = {d: {"total": sum(self.totals[n][d].values()),
                          "per_kelas": dict(self.totals[n][d]),
                          "pcu": round(self.pcu_totals[n][d], 2)} for d in ("masuk", "keluar")}
        return res

    def queue_summary(self):
        return {name: {"antrean_persen_rata2": round(t["jumlah"] / max(1, t["frame"]), 2),
                       "antrean_persen_maks": round(t["maks"], 2)} for name, t in self.antrean_total.items()}

    def detection_summary(self):
        """ID unik per kelas (kelas = suara terbanyak selama dilacak) dan rata-rata deteksi per frame.
        ID unik bisa lebih besar dari jumlah kendaraan sebenarnya bila tracker berganti ID."""
        ids = defaultdict(int)
        for votes in self.cls_votes.values():
            ids[max(votes, key=votes.get)] += 1
        f = max(1, self.frame_idx)
        return {"id_unik_per_kelas": dict(ids),
                "rata2_deteksi_per_frame": {c: round(n / f, 2) for c, n in self.det_per_cls.items()}}


def draw(frame, counter):
    ov = frame.copy()
    for z in counter.zones:
        cv2.fillPoly(ov, [z["poly"]], (0, 200, 255))
    frame = cv2.addWeighted(ov, 0.18, frame, 0.82, 0)
    for z in counter.zones:
        qm, s = z["queue"], counter.last["zones"].get(z["name"], {})
        if qm is not None and s.get("strips"):
            # Arsir merah bagian zona yang terisi antrean
            roi = frame[qm.y0:qm.y1, qm.x0:qm.x1]
            m = qm.queue_mask(s["strips"])
            roi[m] = (0.55 * roi[m] + 0.45 * np.array([0, 0, 255])).astype(np.uint8)
    for z in counter.zones:
        cv2.polylines(frame, [z["poly"]], True, (0, 200, 255), 2)
        cv2.putText(frame, z["name"], tuple(int(v) for v in z["poly"][0]), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 200, 255), 2)
    for l in counter.lines:
        cv2.line(frame, tuple(int(v) for v in l["a"]), tuple(int(v) for v in l["b"]), (0, 255, 255), 3)
        cv2.putText(frame, l["name"], tuple(int(v) for v in l["a"]), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 255), 2)
    for tid, box, cls, still in counter.last["dets"]:
        x1, y1, x2, y2 = (int(v) for v in box)
        col = (0, 0, 255) if still else COLORS.get(cls, (255, 255, 255))
        cv2.rectangle(frame, (x1, y1), (x2, y2), col, 2)
        cv2.putText(frame, f"{cls} #{tid}", (x1, max(12, y1 - 4)), cv2.FONT_HERSHEY_SIMPLEX, 0.45, col, 1)
    y = 22
    for name, s in counter.last["zones"].items():
        txt = f"{name}: n={s['n']} pcu={s['pcu']:.1f} okupansi={s['occ']:.0f}% menunggu={s['wait']}"
        if "antrean" in s:
            txt += f" antrean={s['antrean']:.0f}%"
        cv2.putText(frame, txt, (10, y), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 2)
        y += 22
    for l in counter.lines:
        n = l["name"]
        cv2.putText(frame, f"{n}: masuk={sum(counter.totals[n]['masuk'].values())} keluar={sum(counter.totals[n]['keluar'].values())}",
                    (10, y), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 255, 255), 2)
        y += 22
    return frame


def run_pipeline(frames, cfg, fps, size, out_dir, interval=10.0, pcu=None, anchor="bottom",
                 still_sec=1.5, still_frac=0.004, vid_stride=1, show=False, write_video=True, meta=None,
                 background=None, queue_opts=None):
    """frames: iterator (frame_bgr, dets). Dipisah dari YOLO agar logikanya bisa diuji sendiri."""
    os.makedirs(out_dir, exist_ok=True)
    W, H = size
    eff_fps = fps / vid_stride
    counter = TrafficCounter(cfg, (H, W), eff_fps, pcu or PCU_DEFAULT, still_sec, still_frac, anchor,
                             background, queue_opts)
    writer = None
    if write_video:
        writer = cv2.VideoWriter(os.path.join(out_dir, "annotated.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), eff_fps, (W, H))
    f = open(os.path.join(out_dir, "per_interval.csv"), "w", newline="", encoding="utf-8")
    csv_w = csv.DictWriter(f, fieldnames=counter.columns())
    csv_w.writeheader()
    next_flush, t, n_frames, t0 = interval, 0.0, 0, time.time()
    for i, (frame, dets) in enumerate(frames):
        t = i * vid_stride / fps
        counter.update(dets, frame)
        n_frames += 1
        if t >= next_flush:
            csv_w.writerow(counter.flush(t))
            next_flush += interval
        if writer is not None or show:
            vis = draw(frame, counter)
            if writer is not None:
                writer.write(vis)
            if show:
                cv2.imshow("yolo-traffic (q = keluar)", vis)
                if cv2.waitKey(1) & 0xFF == ord("q"):
                    break
    if counter.iv_frames:
        csv_w.writerow(counter.flush(t))
    f.close()
    if writer is not None:
        writer.release()
    if show:
        cv2.destroyAllWindows()
    with open(os.path.join(out_dir, "events.csv"), "w", newline="", encoding="utf-8") as fh:
        ev = csv.writer(fh)
        ev.writerow(["waktu_detik", "garis", "arah", "track_id", "kelas"])
        for fi, name, d, tid, cls in counter.events:
            ev.writerow([round((fi - 1) * vid_stride / fps, 2), name, d, tid, cls])
    elapsed = max(1e-9, time.time() - t0)
    summ = {"meta": meta or {}, "frame_diproses": n_frames, "durasi_video_detik": round(t, 2),
            "fps_pemrosesan": round(n_frames / elapsed, 2), "deteksi": counter.detection_summary(),
            "garis": counter.summary(), "antrean": counter.queue_summary()}
    with open(os.path.join(out_dir, "summary.json"), "w", encoding="utf-8") as fh:
        json.dump(summ, fh, indent=2, ensure_ascii=False)
    return summ


def yolo_frames(args, W, H):
    from ultralytics import YOLO  # diimpor di sini agar bagian lain bisa diuji tanpa ultralytics
    model = YOLO(args.model)
    stream = model.track(source=args.video, stream=True, persist=True, tracker=args.tracker,
                         classes=list(COCO), conf=args.conf, imgsz=args.imgsz, device=args.device,
                         vid_stride=args.vid_stride, verbose=False)
    for r in stream:
        dets, b = [], r.boxes
        if b is not None and b.id is not None:
            ids = b.id.int().cpu().tolist()
            xyxy = b.xyxy.cpu().numpy()
            cl = b.cls.int().cpu().tolist()
            for tid, box, c in zip(ids, xyxy, cl):
                dets.append((tid, tuple(float(v) for v in box), COCO.get(c, str(c))))
        yield r.orig_img, dets


def parse_pcu(s):
    pcu = dict(PCU_DEFAULT)
    if s:
        for kv in s.split(","):
            k, v = kv.split("=")
            pcu[k.strip()] = float(v)
    return pcu


def cmd_run(args):
    with open(args.config, encoding="utf-8") as fh:
        cfg = json.load(fh)
    cap = cv2.VideoCapture(args.video)
    if not cap.isOpened():
        raise SystemExit(f"Video tidak bisa dibuka: {args.video}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    cap.release()
    background = None
    if args.background:
        background = cv2.imread(args.background)
        if background is None:
            raise SystemExit(f"Gambar latar tidak bisa dibuka: {args.background}")
    elif any(z.get("garis_henti") for z in cfg.get("zones", [])):
        print("Catatan: ada zona dengan garis_henti tetapi --background tidak diberikan; antrean tidak diukur.")
    queue_opts = {"diff_thresh": args.diff_thresh, "strip_thresh": args.strip_thresh,
                  "n_strips": args.strips, "gap_strips": args.gap_strips}
    import ultralytics
    meta = {"ultralytics": ultralytics.__version__, "video": args.video, "model": args.model, "conf": args.conf,
            "imgsz": args.imgsz, "tracker": args.tracker, "device": args.device, "vid_stride": args.vid_stride,
            "anchor": args.anchor, "still_sec": args.still_sec, "still_frac": args.still_frac,
            "pcu_placeholder": parse_pcu(args.pcu), "background": args.background, "antrean": queue_opts}
    summ = run_pipeline(yolo_frames(args, W, H), cfg, fps, (W, H), args.out, args.interval, parse_pcu(args.pcu),
                        args.anchor, args.still_sec, args.still_frac, args.vid_stride, args.show,
                        not args.no_video, meta, background, queue_opts)
    print(json.dumps(summ, indent=2, ensure_ascii=False))


def build_background(video, start=0.0, end=None, samples=120):
    """Median dari `samples` frame yang tersebar rata di [start, end] detik. Kendaraan yang lewat atau
    berhenti kurang dari separuh waktu akan hilang, tersisa jalan kosong."""
    cap = cv2.VideoCapture(video)
    if not cap.isOpened():
        raise SystemExit(f"Video tidak bisa dibuka: {video}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    f0 = int(start * fps)
    f1 = n - 1 if end is None else min(n - 1, int(end * fps))
    frames = []
    for k in np.linspace(f0, f1, samples).astype(int):
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(k))
        ok, fr = cap.read()
        if ok:
            frames.append(fr)
    cap.release()
    if not frames:
        raise SystemExit("Tidak ada frame yang terbaca.")
    return np.median(np.stack(frames), axis=0).astype(np.uint8), len(frames)


def cmd_background(args):
    bg, n = build_background(args.video, args.start, args.end, args.samples)
    cv2.imwrite(args.out, bg)
    print(f"Tersimpan: {args.out} (median {n} frame). Buka gambarnya dan pastikan zona antrean terlihat kosong.")


def cmd_setup(args):
    cap = cv2.VideoCapture(args.video)
    cap.set(cv2.CAP_PROP_POS_FRAMES, args.frame)
    ok, frame = cap.read()
    cap.release()
    if not ok:
        raise SystemExit("Tidak bisa membaca frame dari video.")
    H, W = frame.shape[:2]
    scale = min(1.0, 1280.0 / W)
    cfg = {"lines": [], "zones": []}
    if os.path.exists(args.config):
        with open(args.config, encoding="utf-8") as fh:
            cfg = json.load(fh)
    state = {"mode": None, "pts": []}

    def on_mouse(event, x, y, flags, param):
        if event == cv2.EVENT_LBUTTONDOWN and state["mode"]:
            state["pts"].append([int(x / scale), int(y / scale)])

    def render():
        img = frame.copy()
        for l in cfg["lines"]:
            cv2.line(img, tuple(l["a"]), tuple(l["b"]), (0, 255, 255), 3)
            cv2.circle(img, tuple(l["from"]), 6, (0, 255, 0), -1)
            cv2.putText(img, l["name"], tuple(l["a"]), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 255), 2)
        for z in cfg["zones"]:
            cv2.polylines(img, [np.array(z["points"], np.int32)], True, (0, 200, 255), 2)
            cv2.putText(img, z["name"], tuple(z["points"][0]), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 200, 255), 2)
        for p in state["pts"]:
            cv2.circle(img, tuple(p), 5, (0, 0, 255), -1)
        help1 = "l=garis (klik 2 titik ujung + 1 titik di SISI DATANG kendaraan)  z=zona (klik titik, Enter selesai)"
        help2 = "u=hapus terakhir  s=simpan  q=keluar   mode: " + str(state["mode"])
        cv2.putText(img, help1, (10, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)
        cv2.putText(img, help2, (10, 48), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)
        return cv2.resize(img, None, fx=scale, fy=scale) if scale < 1 else img

    win = "setup garis dan zona"
    cv2.namedWindow(win)
    cv2.setMouseCallback(win, on_mouse)
    while True:
        cv2.imshow(win, render())
        k = cv2.waitKey(30) & 0xFF
        if k == ord("l"):
            state.update(mode="line", pts=[])
        elif k == ord("z"):
            state.update(mode="zone", pts=[])
        elif k == ord("u"):
            if state["pts"]:
                state["pts"].pop()
            elif cfg["zones"] or cfg["lines"]:
                (cfg["zones"] if cfg["zones"] else cfg["lines"]).pop()
        elif k in (13, 10) and state["mode"] == "zone" and len(state["pts"]) >= 3:
            name = input(f"Nama zona [Zona{len(cfg['zones']) + 1}]: ").strip() or f"Zona{len(cfg['zones']) + 1}"
            zone = {"name": name, "points": state["pts"]}
            stop = input("Nama garis henti untuk ukur antrean (kosong = tidak diukur): ").strip()
            if stop:
                zone["garis_henti"] = stop
            cfg["zones"].append(zone)
            state.update(mode=None, pts=[])
        elif k == ord("s"):
            with open(args.config, "w", encoding="utf-8") as fh:
                json.dump(cfg, fh, indent=2, ensure_ascii=False)
            print("Tersimpan:", args.config)
        elif k == ord("q"):
            break
        if state["mode"] == "line" and len(state["pts"]) == 3:
            a, b, f = state["pts"]
            name = input(f"Nama garis [Garis{len(cfg['lines']) + 1}]: ").strip() or f"Garis{len(cfg['lines']) + 1}"
            cfg["lines"].append({"name": name, "a": a, "b": b, "from": f})
            state.update(mode=None, pts=[])
    cv2.destroyAllWindows()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("setup", help="klik garis dan zona di frame video")
    s.add_argument("--video", required=True)
    s.add_argument("--config", default="config.json")
    s.add_argument("--frame", type=int, default=0)
    s.set_defaults(func=cmd_setup)
    r = sub.add_parser("run", help="jalankan deteksi, pelacakan, dan penghitungan")
    r.add_argument("--video", required=True)
    r.add_argument("--config", default="config.json")
    r.add_argument("--out", default="hasil")
    r.add_argument("--model", default="models/yolo26s.pt", help="models/yolo26s.pt (default) jauh lebih banyak menangkap motor "
                   "daripada models/yolo26n.pt, tetapi sekitar 2,5x lebih lambat")
    r.add_argument("--tracker", default=os.path.join(HERE, "bytetrack_padat.yaml"),
                   help="default bytetrack_padat.yaml (ambang 0.1, fuse_score False); bawaan ultralytics: bytetrack.yaml")
    r.add_argument("--conf", type=float, default=0.1, help="0.1 menangkap lebih banyak motor kecil, deteksi palsu juga naik")
    r.add_argument("--imgsz", type=int, default=960)
    r.add_argument("--device", default=None, help="mis. cpu, mps (Mac), 0 (GPU NVIDIA)")
    r.add_argument("--vid-stride", type=int, default=1, help="proses tiap n frame")
    r.add_argument("--interval", type=float, default=10.0, help="detik per baris CSV")
    r.add_argument("--pcu", default="", help="mis. motor=0.25,mobil=1,bus=1.2,truk=1.3")
    r.add_argument("--anchor", choices=["bottom", "center"], default="bottom")
    r.add_argument("--still-sec", type=float, default=1.5, help="lama diam sebelum dianggap menunggu")
    r.add_argument("--still-frac", type=float, default=0.004, help="batas gerak (fraksi diagonal frame)")
    r.add_argument("--background", default=None, help="gambar latar (jalan kosong) dari perintah background; "
                   "wajib untuk ukur antrean pada zona yang punya garis_henti")
    r.add_argument("--diff-thresh", type=int, default=30, help="selisih warna (0-255) agar piksel dianggap bukan latar")
    r.add_argument("--strip-thresh", type=float, default=0.3, help="fraksi piksel bukan latar agar pita dianggap terisi")
    r.add_argument("--strips", type=int, default=20, help="jumlah pita sejajar garis henti per zona")
    r.add_argument("--gap-strips", type=int, default=2, help="pita kosong berturut-turut yang masih dianggap antrean "
                   "(ruang kosong di depan garis henti, objek yang menutupi jalan seperti pipa/kabel, jarak antarkendaraan)")
    r.add_argument("--show", action="store_true")
    r.add_argument("--no-video", action="store_true")
    r.set_defaults(func=cmd_run)
    g = sub.add_parser("background", help="buat gambar latar (median frame) untuk ukur antrean")
    g.add_argument("--video", required=True)
    g.add_argument("--out", default="latar.png")
    g.add_argument("--start", type=float, default=0.0, help="detik awal")
    g.add_argument("--end", type=float, default=None, help="detik akhir (default akhir video)")
    g.add_argument("--samples", type=int, default=120, help="jumlah frame untuk median")
    g.set_defaults(func=cmd_background)
    args = ap.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
