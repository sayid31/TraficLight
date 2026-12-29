#!/usr/bin/env python3
"""Pembantu Python untuk uji kesetaraan 3e tingkat 2 (`dashboard/tools/kesetaraan-3e.ts`).

HANYA MEMBACA `riset/asset/` (bytecode dimatikan). Video HANYA `riset/asset/clip_60s.mp4` (bukan bagian uji videoCoba.mp4).
Keluaran ke `dashboard/storage/kesetaraan/` (di-ignore git).

Subperintah:
  mentah  YOLO `.pt` (predict, TANPA pelacak) pada klip stride 3 -> `mentah_pt.jsonl` (`--nms-bebas`: kepala
          bebas-NMS seperti ONNX dashboard -> `mentah_pt_e2e.jsonl`, `lacak_py_pt_e2e.jsonl`)
          per frame {"i", "dets": [[x1, y1, x2, y2, skor, kelas], ...]} (kotak sebelum pelacak, dengan skor).
          Sekaligus menjalankan BYTETracker Ultralytics pada deteksi itu persis seperti `model.track`
          (`trackers/track.py`: update tiap frame, keluaran dipotong ke ukuran frame) -> `lacak_py_pt.jsonl`
          (format sama dengan fixture `deteksi.jsonl`), untuk memeriksa bahwa jalur ini = fixture.
  lacak   BYTETracker Ultralytics (bytetrack_padat.yaml) pada berkas deteksi mentah apa pun (mis. hasil ONNX TS)
          -> berkas deteksi berpelacak format fixture {"i", "dets": [[id, x1, y1, x2, y2, kelas], ...]}.
  bingkai YOLO `.pt` predict pada 20 frame mentah fixture (`storage/fixture/frame_XXXX.rgb`) -> JSON
          {"<indeks>": [[x1, y1, x2, y2, skor, kelas_coco], ...]} (`--nms-bebas` seperti di atas). Dipakai
          `tools/banding-kepala.ts`.

Pemakaian (dari root proyek):
  .venv\\Scripts\\python.exe -I -B dashboard\\tools\\python\\kesetaraan_3e.py mentah
  .venv\\Scripts\\python.exe -I -B dashboard\\tools\\python\\kesetaraan_3e.py lacak --masuk <mentah.jsonl> --keluar <lacak.jsonl>
Angka = jumlah kotak yang dideteksi; BUKAN akurasi.
"""
import argparse
import json
import os
import sys
import time

sys.dont_write_bytecode = True

AKAR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
ASSET = os.path.join(AKAR, "riset", "asset")
KELUAR_DEFAULT = os.path.join(AKAR, "dashboard", "storage", "kesetaraan")
COCO = {2: "mobil", 3: "motor", 5: "bus", 7: "truk"}
NAMA_KE_ID = {v: k for k, v in COCO.items()}


def tulis_jsonl(path, baris):
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        for b in baris:
            fh.write(json.dumps(b, ensure_ascii=False, separators=(",", ":")) + "\n")


def baca_jsonl(path):
    with open(path, encoding="utf-8") as fh:
        return [json.loads(s) for s in fh if s.strip()]


def buat_pelacak(jalur_yaml):
    from ultralytics.trackers.byte_tracker import BYTETracker
    from ultralytics.utils import YAML, IterableSimpleNamespace

    cfg = IterableSimpleNamespace(**YAML.load(jalur_yaml))
    return BYTETracker(args=cfg)


def lacak_satu(pelacak, data, lebar, tinggi):
    """Satu frame: `data` = array float32 (N, 6) [x1, y1, x2, y2, skor, kelas_coco]. Meniru
    `on_predict_postprocess_end` + `Results.update` (kotak keluaran dipotong ke [0, W] x [0, H])."""
    import numpy as np
    from ultralytics.engine.results import Boxes

    det = Boxes(data, (tinggi, lebar))
    tracks = pelacak.update(det, None)
    hasil = []
    if len(tracks) == 0:
        return hasil
    t = np.asarray(tracks[:, :-1], dtype=np.float32)
    t[:, 0] = t[:, 0].clip(0, lebar)
    t[:, 2] = t[:, 2].clip(0, lebar)
    t[:, 1] = t[:, 1].clip(0, tinggi)
    t[:, 3] = t[:, 3].clip(0, tinggi)
    for baris in t:
        hasil.append([int(baris[4]), float(baris[0]), float(baris[1]), float(baris[2]), float(baris[3]),
                      COCO.get(int(baris[6]), str(int(baris[6])))])
    return hasil


def array_mentah(dets):
    import numpy as np

    if not dets:
        return np.zeros((0, 6), dtype=np.float32)
    return np.asarray([[d[0], d[1], d[2], d[3], d[4], NAMA_KE_ID[d[5]]] for d in dets], dtype=np.float32)


def cmd_mentah(a):
    if os.path.basename(a.video).lower() == "videocoba.mp4":
        raise SystemExit("Dilarang memakai videoCoba.mp4 (bagian uji). Pakai riset\\asset\\clip_60s.mp4.")
    import cv2
    from ultralytics import YOLO

    cap = cv2.VideoCapture(a.video)
    lebar, tinggi = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    cap.release()
    os.makedirs(a.out, exist_ok=True)
    model = YOLO(a.model)
    pelacak = buat_pelacak(a.tracker)
    t0 = time.time()
    mentah, lacak = [], []
    # nms=None (bawaan yolo_traffic.py/fixture): kepala one2many + NMS luar. nms=False: kepala bebas-NMS (one2one),
    # sama dengan ONNX dashboard (diekspor nms=False).
    opsi_nms = {"nms": False} if a.nms_bebas else {}
    imgsz = a.imgsz[0] if len(a.imgsz) == 1 else list(a.imgsz)
    stream = model.predict(source=a.video, stream=True, classes=list(COCO), conf=a.conf, imgsz=imgsz,
                           device=a.device, vid_stride=a.vid_stride, verbose=False, **opsi_nms)
    for i, r in enumerate(stream):
        data = r.boxes.data.cpu().numpy().astype("float32")
        dets = [[float(x[0]), float(x[1]), float(x[2]), float(x[3]), float(x[4]), COCO[int(x[5])]] for x in data]
        mentah.append({"i": i, "dets": dets})
        lacak.append({"i": i, "dets": lacak_satu(pelacak, data, lebar, tinggi)})
        if (i + 1) % 100 == 0:
            print(f"  frame {i + 1}", flush=True)
    akhiran = "_e2e" if a.nms_bebas else ""
    tulis_jsonl(os.path.join(a.out, f"mentah_pt{akhiran}.jsonl"), mentah)
    tulis_jsonl(os.path.join(a.out, f"lacak_py_pt{akhiran}.jsonl"), lacak)
    print(f"Selesai: {len(mentah)} frame, {time.time() - t0:.1f} dtk -> {a.out}")


def cmd_bingkai(a):
    """YOLO `.pt` predict (tanpa pelacak) pada 20 frame mentah fixture (`frame_XXXX.rgb`, RGB24)."""
    import numpy as np
    from ultralytics import YOLO

    with open(os.path.join(a.fixture, "meta.json"), encoding="utf-8") as fh:
        meta = json.load(fh)
    lebar, tinggi = meta["lebar"], meta["tinggi"]
    model = YOLO(a.model)
    opsi_nms = {"nms": False} if a.nms_bebas else {}
    imgsz = a.imgsz[0] if len(a.imgsz) == 1 else list(a.imgsz)
    hasil = {}
    for b in meta["bingkai_mentah"]:
        rgb = np.fromfile(os.path.join(a.fixture, b["berkas"]), dtype=np.uint8).reshape(tinggi, lebar, 3)
        bgr = np.ascontiguousarray(rgb[:, :, ::-1])
        r = model.predict(bgr, classes=list(COCO), conf=a.conf, imgsz=imgsz, device=a.device, verbose=False,
                          **opsi_nms)[0]
        data = r.boxes.data.cpu().numpy().astype("float32")
        hasil[str(b["indeks"])] = [[float(x[0]), float(x[1]), float(x[2]), float(x[3]), float(x[4]), int(x[5])]
                                   for x in data]
    with open(a.keluar, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(hasil, fh, separators=(",", ":"))
    print(f"Selesai: {len(hasil)} frame -> {a.keluar}")


def cmd_lacak(a):
    baris = baca_jsonl(a.masuk)
    pelacak = buat_pelacak(a.tracker)
    t0 = time.time()
    keluar = [{"i": b["i"], "dets": lacak_satu(pelacak, array_mentah(b["dets"]), a.lebar, a.tinggi)}
              for b in baris]
    tulis_jsonl(a.keluar, keluar)
    print(f"Selesai: {len(keluar)} frame dilacak, {time.time() - t0:.1f} dtk -> {a.keluar}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="perintah", required=True)
    m = sub.add_parser("mentah")
    m.add_argument("--video", default=os.path.join(ASSET, "clip_60s.mp4"))
    m.add_argument("--model", default=os.path.join(AKAR, "models", "yolo26s.pt"))
    m.add_argument("--tracker", default=os.path.join(ASSET, "bytetrack_padat.yaml"))
    m.add_argument("--conf", type=float, default=0.1)
    m.add_argument("--imgsz", type=int, nargs="+", default=[960], help="960 untuk .pt; 448 960 untuk ONNX statis")
    m.add_argument("--device", default="cpu")
    m.add_argument("--vid-stride", type=int, default=3)
    m.add_argument("--out", default=KELUAR_DEFAULT)
    m.add_argument("--nms-bebas", action="store_true",
                   help="kepala bebas-NMS (nms=False, seperti ONNX dashboard) -> berkas berakhiran _e2e")
    m.set_defaults(fungsi=cmd_mentah)
    lk = sub.add_parser("lacak")
    lk.add_argument("--masuk", required=True)
    lk.add_argument("--keluar", required=True)
    lk.add_argument("--tracker", default=os.path.join(ASSET, "bytetrack_padat.yaml"))
    lk.add_argument("--lebar", type=int, default=1280)
    lk.add_argument("--tinggi", type=int, default=574)
    lk.set_defaults(fungsi=cmd_lacak)
    bk = sub.add_parser("bingkai")
    bk.add_argument("--fixture", default=os.path.join(AKAR, "dashboard", "storage", "fixture"))
    bk.add_argument("--keluar", required=True)
    bk.add_argument("--model", default=os.path.join(AKAR, "models", "yolo26s.pt"))
    bk.add_argument("--conf", type=float, default=0.1)
    bk.add_argument("--imgsz", type=int, nargs="+", default=[960], help="960 untuk .pt; 448 960 untuk ONNX statis")
    bk.add_argument("--device", default="cpu")
    bk.add_argument("--nms-bebas", action="store_true")
    bk.set_defaults(fungsi=cmd_bingkai)
    a = ap.parse_args()
    a.fungsi(a)


if __name__ == "__main__":
    main()
