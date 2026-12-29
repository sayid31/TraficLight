"""Ekspor bobot YOLO (.pt) ke ONNX untuk dashboard (sekali jalan, internal).

Contoh (dari root proyek):
    .\\.venv\\Scripts\\python.exe dashboard\\tools\\python\\ekspor_onnx.py --model models\\yolo26s.pt --imgsz 448 576

Tiap nilai --imgsz = TINGGI masukan; lebar tetap --lebar (bawaan 960). Hasil: <keluar>/<nama>-<tinggi>x<lebar>.onnx
beserta ringkasan JSON `ekspor.json` (masukan/keluaran dibaca dari berkas ONNX, checksum sha256, versi paket).

Kepala (`--kepala`):
  e2e  (bawaan, perilaku lama) `nms=False`: kepala bebas-NMS, keluaran [1,300,6].
  nms  `nms` tidak diisi (bawaan `.pt` Ultralytics): kepala mentah [1,4+nc,N], NMS dilakukan di TypeScript.
       Berkas berakhiran `-nms.onnx` dan ringkasan `ekspor-nms.json`, jadi model e2e lama tidak tertimpa.
Bobot dan hasil hanya untuk komputer ini (AGPL-3.0, lihat plan). Skrip ini hanya membaca bobot.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import tempfile
import time
from pathlib import Path


def sha256(jalur: Path) -> str:
    h = hashlib.sha256()
    with jalur.open("rb") as f:
        for blok in iter(lambda: f.read(1 << 20), b""):
            h.update(blok)
    return h.hexdigest()


def baca_bentuk(jalur: Path) -> dict:
    """Baca nama dan bentuk masukan/keluaran langsung dari berkas ONNX."""
    import onnx

    m = onnx.load(str(jalur))

    def dim(t):
        return [d.dim_value if d.dim_value else (d.dim_param or "?") for d in t.type.tensor_type.shape.dim]

    return {
        "masukan": [{"nama": t.name, "bentuk": dim(t)} for t in m.graph.input],
        "keluaran": [{"nama": t.name, "bentuk": dim(t)} for t in m.graph.output],
        "opset": [o.version for o in m.opset_import if o.domain in ("", "ai.onnx")],
    }


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--model", default="models/yolo26s.pt")
    p.add_argument("--imgsz", type=int, nargs="+", default=[448, 576], help="daftar tinggi masukan")
    p.add_argument("--lebar", type=int, default=960)
    p.add_argument("--keluar", default="dashboard/storage/model")
    p.add_argument("--kepala", choices=["e2e", "nms"], default=None,
                   help="e2e = bebas-NMS (nms=False; satu-satunya cara dapat keluaran end-to-end di 8.4.210); "
                        "nms = kepala mentah bawaan .pt (NMS di luar model)")
    p.add_argument("--end2end", action=argparse.BooleanOptionalAction, default=True,
                   help="lama; sama dengan --kepala e2e / --kepala nms (--no-end2end)")
    args = p.parse_args()
    kepala = args.kepala or ("e2e" if args.end2end else "nms")
    akhiran = "" if kepala == "e2e" else "-nms"

    import onnx
    import onnxruntime
    import ultralytics
    from ultralytics import YOLO

    sumber = Path(args.model).resolve()
    keluar = Path(args.keluar).resolve()
    keluar.mkdir(parents=True, exist_ok=True)
    ringkasan = {
        "model": sumber.name,
        "sha256_pt": sha256(sumber),
        "kepala": kepala,
        "versi": {"ultralytics": ultralytics.__version__, "onnx": onnx.__version__, "onnxruntime": onnxruntime.__version__},
        "ekspor": [],
    }
    for tinggi in args.imgsz:
        with tempfile.TemporaryDirectory(dir=keluar) as kerja:
            salinan = Path(kerja) / sumber.name
            shutil.copy2(sumber, salinan)
            t0 = time.time()
            hasil = Path(YOLO(str(salinan)).export(format="onnx", imgsz=[tinggi, args.lebar], dynamic=False, half=False, simplify=True, nms=False if kepala == "e2e" else None))
            detik = time.time() - t0
            tujuan = keluar / f"{sumber.stem}-{tinggi}x{args.lebar}{akhiran}.onnx"
            shutil.move(str(hasil), tujuan)
        info = baca_bentuk(tujuan)
        info.update(berkas=tujuan.name, ukuran_mb=round(tujuan.stat().st_size / 1e6, 2), sha256=sha256(tujuan), detik_ekspor=round(detik, 1))
        ringkasan["ekspor"].append(info)
        print(json.dumps(info, ensure_ascii=False))
    (keluar / f"ekspor{akhiran}.json").write_text(json.dumps(ringkasan, indent=2, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
