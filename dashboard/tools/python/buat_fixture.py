#!/usr/bin/env python3
"""Buat fixture kesetaraan Python <-> TypeScript (Tahap 3c, plan 2026-11-19-dashboard-deteksi).

HANYA MEMBACA `riset/asset/`: mengimpor `TrafficCounter`, `QueueMeter`, `yolo_frames` dari
`riset/asset/yolo_traffic.py` dan membaca `riset/asset/config.json`, `riset/asset/latar.png`,
`riset/asset/bytetrack_padat.yaml`, `riset/asset/clip_60s.mp4`. Tidak ada
berkas di `riset/asset/` yang diubah atau ditulis (bytecode dimatikan).

Video yang dipakai HANYA `riset/asset/clip_60s.mp4` (bukan bagian uji `videoCoba.mp4`). Keluaran default ke
`dashboard/storage/fixture/` (di-ignore git):

  deteksi.jsonl          per frame: {"i", "dets": [[id, x1, y1, x2, y2, kelas], ...]}   (masukan logika TS)
  keluaran_python.jsonl  per frame: hasil TrafficCounter (jumlah per zona dan kelas, menunggu, antrean %,
                         okupansi, total kumulatif per garis/arah/kelas, peristiwa lintas)
  meta.json              parameter, ukuran, kotak potong zona antrean, daftar frame mentah terpilih + antrean Python
  frame_<i>.rgb          frame mentah terpilih (rgb24, lebar*tinggi*3 byte) - 20 frame merata
  latar.rgb              gambar latar (rgb24)
  blur_<i>.bin / fg_<i>.bin / blur_latar.bin   potongan zona antrean: hasil blur (uint8, HxWx3, urutan RGB)
                         dan mask depan setelah buka morfologi (uint8 0/255), untuk mengukur selisih blur/morfologi

Angka = jumlah kotak yang dideteksi YOLO; BUKAN akurasi. Antrean % = persen pita (bukan meter) dan tidak
membedakan kendaraan diam dan bergerak.

Pemakaian (dari root proyek):
  .venv\\Scripts\\python.exe -I -B dashboard\\tools\\python\\buat_fixture.py
  .venv\\Scripts\\python.exe -I -B dashboard\\tools\\python\\buat_fixture.py --maks-frame 30 --out <folder sementara>
Satu zona antrean saja yang didukung untuk berkas blur_/fg_ (config.json memang hanya punya satu).
"""
import argparse
import json
import math
import os
import sys
from types import SimpleNamespace

sys.dont_write_bytecode = True

AKAR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
ASSET = os.path.join(AKAR, "riset", "asset")
KELUAR_DEFAULT = os.path.join(AKAR, "dashboard", "storage", "fixture")
JUMLAH_FRAME_MENTAH = 20


def indeks_terpilih(n_total, jumlah=JUMLAH_FRAME_MENTAH):
    """Indeks frame (0-based) merata dari awal sampai akhir, tanpa duplikat."""
    if n_total <= 0:
        return []
    if n_total <= jumlah:
        return list(range(n_total))
    return sorted({(k * (n_total - 1)) // (jumlah - 1) for k in range(jumlah)})


def tulis_jsonl(path, baris):
    """Tulis iterable dict sebagai JSON-lines (UTF-8, tanpa spasi berlebih). Mengembalikan jumlah baris."""
    n = 0
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        for b in baris:
            fh.write(json.dumps(b, ensure_ascii=False, separators=(",", ":")) + "\n")
            n += 1
    return n


def baca_jsonl(path):
    with open(path, encoding="utf-8") as fh:
        return [json.loads(s) for s in fh if s.strip()]


def tulis_biner(path, arr):
    """Tulis array numpy C-contiguous apa adanya. Mengembalikan jumlah byte."""
    import numpy as np

    data = np.ascontiguousarray(arr)
    with open(path, "wb") as fh:
        fh.write(data.tobytes())
    return data.nbytes


def ringkas_total(counter):
    """Total kumulatif {garis: {masuk: {kelas: n}, keluar: {...}}} (salinan biasa, dapat di-JSON)."""
    return {n: {d: dict(k) for d, k in arah.items()} for n, arah in counter.totals.items()}


def jumlah_per_zona_kelas(counter, keluaran_update):
    """Jumlah kotak per zona per kelas (titik acuan di poligon, tepi termasuk), memakai fungsi yang sama dengan
    TrafficCounter."""
    import cv2

    hasil = {}
    for z in counter.zones:
        per_kelas = {}
        for tid, box, cls, still in keluaran_update["dets"]:
            p = counter._anchor(box)
            if cv2.pointPolygonTest(z["poly"], (float(p[0]), float(p[1])), False) >= 0:
                per_kelas[cls] = per_kelas.get(cls, 0) + 1
        hasil[z["name"]] = per_kelas
    return hasil


def langkah_antrean(meter, frame):
    """Ulangi QueueMeter.measure langkah demi langkah (kode sama) agar blur/mask dapat disimpan."""
    import cv2
    import numpy as np

    crop = frame[meter.y0:meter.y1, meter.x0:meter.x1]
    blur = cv2.GaussianBlur(crop, (5, 5), 0)
    cur = blur.astype(np.int16)
    diff = np.abs(cur - meter.bg).max(axis=2)
    fg = ((diff > meter.diff_thresh) * 255).astype(np.uint8)
    fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, meter.kernel)
    return blur, fg


def poligon_acak(jumlah=4, lebar=1280, tinggi=574, seed=7, dalam=False):
    """Poligon uji acak (deterministik) berkoordinat bulat. `dalam=False`: sebagian melewati tepi gambar;
    `dalam=True`: semua titik di dalam gambar (0..lebar-1, 0..tinggi-1)."""
    import numpy as np

    rng = np.random.default_rng(seed)
    pad = 0 if dalam else 30
    hasil = []
    for _ in range(jumlah):
        n = int(rng.integers(3, 8))
        pts = [[int(rng.integers(-pad, lebar + pad - (1 if dalam else 0))),
                int(rng.integers(-pad, tinggi + pad - (1 if dalam else 0)))] for _ in range(n)]
        hasil.append(pts)
    return hasil


def tulis_mask_uji(out, cfg, lebar, tinggi):
    """Tulis mask `cv2.fillPoly` untuk zona config + poligon acak (uji port `fillPoly` TS). Mask = uint8 0/255."""
    import cv2
    import numpy as np

    os.makedirs(out, exist_ok=True)
    daftar = [(f"zona:{z['name']}", z["points"]) for z in cfg.get("zones", [])]
    daftar += [(f"acak:{k}", p) for k, p in enumerate(poligon_acak(lebar=lebar, tinggi=tinggi))]
    daftar += [(f"acak-dalam:{k}", p) for k, p in enumerate(poligon_acak(12, lebar, tinggi, seed=11, dalam=True))]
    isi = []
    for k, (nama, pts) in enumerate(daftar):
        mask = np.zeros((tinggi, lebar), np.uint8)
        cv2.fillPoly(mask, [np.array(pts, np.int32)], 255)
        berkas = f"mask_{k}.bin"
        tulis_biner(os.path.join(out, berkas), mask)
        isi.append({"nama": nama, "titik": pts, "berkas": berkas, "piksel": int(np.count_nonzero(mask))})
    with open(os.path.join(out, "mask_uji.json"), "w", encoding="utf-8") as fh:
        json.dump({"lebar": lebar, "tinggi": tinggi, "daftar": isi}, fh, ensure_ascii=False)
    return len(isi)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--video", default=os.path.join(ASSET, "clip_60s.mp4"))
    ap.add_argument("--config", default=os.path.join(ASSET, "config.json"))
    ap.add_argument("--background", default=os.path.join(ASSET, "latar.png"))
    ap.add_argument("--tracker", default=os.path.join(ASSET, "bytetrack_padat.yaml"))
    ap.add_argument("--model", default=os.path.join(AKAR, "models", "yolo26s.pt"))
    ap.add_argument("--conf", type=float, default=0.1)
    ap.add_argument("--imgsz", type=int, default=960)
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--vid-stride", type=int, default=3)
    ap.add_argument("--out", default=KELUAR_DEFAULT)
    ap.add_argument("--maks-frame", type=int, default=0, help="batasi jumlah frame (0 = semua; untuk uji cepat)")
    ap.add_argument("--hanya-mask", action="store_true",
                    help="hanya tulis mask uji fillPoly (tanpa YOLO); tidak menyentuh berkas lain di --out")
    a = ap.parse_args()

    if os.path.basename(a.video).lower() == "videocoba.mp4":
        raise SystemExit("Dilarang memakai videoCoba.mp4 (bagian uji). Pakai riset\\asset\\clip_60s.mp4.")

    sys.path.insert(0, ASSET)
    import cv2
    import numpy as np
    import yolo_traffic as yt  # hanya dibaca

    with open(a.config, encoding="utf-8") as fh:
        cfg = json.load(fh)
    cap = cv2.VideoCapture(a.video)
    if not cap.isOpened():
        raise SystemExit(f"Video tidak bisa dibuka: {a.video}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    n_asli = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    cap.release()
    n_total = math.ceil(n_asli / a.vid_stride) if n_asli > 0 else 0
    if a.maks_frame:
        n_total = min(n_total, a.maks_frame)
    latar = cv2.imread(a.background)
    if latar is None:
        raise SystemExit(f"Gambar latar tidak bisa dibuka: {a.background}")

    if a.hanya_mask:
        n = tulis_mask_uji(a.out, cfg, W, H)
        print(f"Selesai: {n} mask uji -> {a.out}")
        return

    eff_fps = fps / a.vid_stride
    queue_opts = {"diff_thresh": 30, "strip_thresh": 0.3, "n_strips": 20, "gap_strips": 2}
    counter = yt.TrafficCounter(cfg, (H, W), eff_fps, yt.PCU_DEFAULT, 1.5, 0.004, "bottom", latar, queue_opts)
    terpilih = set(indeks_terpilih(n_total))

    os.makedirs(a.out, exist_ok=True)
    args_yolo = SimpleNamespace(model=a.model, video=a.video, tracker=a.tracker, conf=a.conf, imgsz=a.imgsz,
                                device=a.device, vid_stride=a.vid_stride)
    zona_antrean = [z for z in counter.zones if z["queue"] is not None]

    baris_deteksi, baris_keluaran, bingkai_meta = [], [], []
    peristiwa_lalu = 0
    for i, (frame, dets) in enumerate(yt.yolo_frames(args_yolo, W, H)):
        if a.maks_frame and i >= a.maks_frame:
            break
        hasil = counter.update(dets, frame)
        baris_deteksi.append({"i": i, "dets": [[tid, *map(float, box), cls] for tid, box, cls in dets]})
        zona = {}
        for nama, s in hasil["zones"].items():
            zona[nama] = {"n": s["n"], "pcu": s["pcu"], "menunggu": s["wait"], "okupansi": s["occ"]}
            if "antrean" in s:
                zona[nama].update(antrean=s["antrean"], okupansi_latar=s["occ_bg"], pita=s["strips"])
        baru = counter.events[peristiwa_lalu:]
        peristiwa_lalu = len(counter.events)
        baris_keluaran.append({
            "i": i,
            "zona": zona,
            "zona_kelas": jumlah_per_zona_kelas(counter, hasil),
            "diam": [tid for tid, _b, _c, still in hasil["dets"] if still],
            "total": ringkas_total(counter),
            "peristiwa": [[ln, d, tid, cls] for _fi, ln, d, tid, cls in baru],
        })
        if i in terpilih:
            rgb = np.ascontiguousarray(frame[:, :, ::-1])
            info = {"indeks": i, "berkas": f"frame_{i:04d}.rgb", "zona": {}}
            tulis_biner(os.path.join(a.out, info["berkas"]), rgb)
            for z in zona_antrean:
                m = z["queue"]
                q, occ_bg, k, frac = m.measure(frame)
                blur, fg = langkah_antrean(m, frame)
                tulis_biner(os.path.join(a.out, f"blur_{i:04d}.bin"), blur[:, :, ::-1])
                tulis_biner(os.path.join(a.out, f"fg_{i:04d}.bin"), fg)
                info["zona"][z["name"]] = {"antrean": q, "okupansi_latar": occ_bg, "pita": k,
                                           "fraksi": [float(x) for x in frac]}
            bingkai_meta.append(info)
        if (i + 1) % 100 == 0:
            print(f"  frame {i + 1}/{n_total or '?'}", flush=True)

    # Latar dan blur latar (potongan zona) untuk pengukuran selisih blur
    tulis_biner(os.path.join(a.out, "latar.rgb"), np.ascontiguousarray(latar[:, :, ::-1]))
    zona_meta = {}
    for z in zona_antrean:
        m = z["queue"]
        blur_latar = cv2.GaussianBlur(latar[m.y0:m.y1, m.x0:m.x1], (5, 5), 0)
        tulis_biner(os.path.join(a.out, "blur_latar.bin"), blur_latar[:, :, ::-1])
        zona_meta[z["name"]] = {"x0": int(m.x0), "y0": int(m.y0), "x1": int(m.x1), "y1": int(m.y1),
                                "garis_henti": z.get("garis_henti")}
    for z in cfg.get("zones", []):
        if z["name"] in zona_meta:
            zona_meta[z["name"]]["garis_henti"] = z.get("garis_henti")

    tulis_mask_uji(a.out, cfg, W, H)
    n1 = tulis_jsonl(os.path.join(a.out, "deteksi.jsonl"), baris_deteksi)
    n2 = tulis_jsonl(os.path.join(a.out, "keluaran_python.jsonl"), baris_keluaran)
    meta = {
        "video": os.path.basename(a.video), "lebar": W, "tinggi": H, "fps": fps, "vid_stride": a.vid_stride,
        "fps_efektif": eff_fps, "jumlah_frame": n1, "model": os.path.basename(a.model), "conf": a.conf,
        "imgsz": a.imgsz, "tracker": os.path.basename(a.tracker),
        "parameter": {"antrean": queue_opts, "menunggu": {"stillSec": 1.5, "stillFrac": 0.004}, "anchor": "bottom"},
        "zona_antrean": zona_meta, "bingkai_mentah": bingkai_meta,
        "catatan": "Angka = jumlah kotak, bukan akurasi. Antrean % = persen pita, bukan meter.",
    }
    with open(os.path.join(a.out, "meta.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, indent=2, ensure_ascii=False)
    ringkas = ringkas_total(counter)
    print(f"Selesai: {n1} frame deteksi, {n2} baris keluaran, {len(bingkai_meta)} frame mentah -> {a.out}")
    print(f"Total garis (Python): {json.dumps(ringkas, ensure_ascii=False)}")


if __name__ == "__main__":
    main()
