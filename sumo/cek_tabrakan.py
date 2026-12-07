"""Ringkas keluaran tabrakan SUMO (collision-output) per jenis, lajur, dan pasangan vType.

Pemakaian:
    .\\.venv\\Scripts\\python.exe sumo\\cek_tabrakan.py --kejenuhan 0.9 --akhir 1800 [--mingap-faktor 0]
"""
from __future__ import annotations

import argparse
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import buat_permintaan as bp  # noqa: E402
from sumo_umum import FOLDER_JARINGAN, perintah_sumo  # noqa: E402


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--kejenuhan", type=float, default=0.9)
    p.add_argument("--akhir", type=float, default=1800.0)
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--resolusi", type=float, default=0.8)
    p.add_argument("--mingap-faktor", type=float, default=None, help="--collision.mingap-factor (default SUMO: 1 = minGap)")
    p.add_argument("--varian", default="ikut_lampu")
    a = p.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        rute = tmp / "r.rou.xml"
        bp.buat(kejenuhan=a.kejenuhan, seed=a.seed, durasi=a.akhir, out=rute)
        tipe = {v.get("id"): v.get("type") for v in ET.parse(rute).getroot().iter("vehicle")}
        out = tmp / "tabrakan.xml"
        tambahan = ["--collision-output", str(out)]
        if a.mingap_faktor is not None:
            tambahan += ["--collision.mingap-factor", str(a.mingap_faktor)]
        cmd = perintah_sumo(FOLDER_JARINGAN / f"simpang_{a.varian}.net.xml", rute, a.akhir, a.resolusi, a.seed, tambahan)
        subprocess.run(cmd, capture_output=True, text=True, check=True)
        catatan = list(ET.parse(out).getroot().iter("collision"))
    jenis = Counter(c.get("type") for c in catatan)
    lajur = Counter(c.get("lane", "?").rsplit("_", 1)[0] if not c.get("lane", "").startswith(":") else "simpang" for c in catatan)
    pasangan = Counter(f"{tipe.get(c.get('collider'), '?')}->{tipe.get(c.get('victim'), '?')}" for c in catatan)
    unik = len({(c.get("collider"), c.get("victim")) for c in catatan})
    print(f"tabrakan: {len(catatan)} (pasangan unik {unik}); mingap-faktor={a.mingap_faktor}")
    print("jenis:", dict(jenis))
    print("lokasi:", dict(lajur.most_common(6)))
    print("pasangan vType:", dict(pasangan.most_common(6)))


if __name__ == "__main__":
    main()
