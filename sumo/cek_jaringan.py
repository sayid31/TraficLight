"""Cek ringkas jaringan hasil netconvert: lajur, lebar, panjang, koneksi, program lampu.

Pemakaian:
    .\\.venv\\Scripts\\python.exe sumo\\cek_jaringan.py
"""
from __future__ import annotations

import sys
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from buat_jaringan import VARIAN, daftar_koneksi  # noqa: E402
from sumo_umum import FOLDER_JARINGAN  # noqa: E402


def ringkas(net: Path) -> dict:
    akar = ET.parse(net).getroot()
    lokasi = akar.find("location")
    edge = {}
    for e in akar.findall("edge"):
        if e.get("function") == "internal":
            continue
        lajur = e.findall("lane")
        edge[e.get("id")] = {
            "lajur": len(lajur),
            "lebar": sorted({float(l.get("width", "3.2")) for l in lajur}),
            "panjang": round(float(lajur[0].get("length")), 1),
        }
    koneksi = [
        c for c in akar.findall("connection") if not c.get("from", "").startswith(":")
    ]
    tl = akar.find("tlLogic")
    fase = [(p.get("duration"), p.get("state")) for p in tl.findall("phase")]
    return {
        "lefthand": akar.get("lefthand"),
        "edge": edge,
        "koneksi": [(c.get("from"), c.get("fromLane"), c.get("to"), c.get("toLane"), c.get("linkIndex"), c.get("dir")) for c in koneksi],
        "fase": fase,
        "proj": lokasi.get("netOffset") if lokasi is not None else None,
    }


def main() -> None:
    harapan = {(k["from"], str(k["fromLane"]), k["to"], str(k["toLane"])): i for i, k in enumerate(daftar_koneksi())}
    arah_harapan = {(k["from"], str(k["fromLane"]), k["to"], str(k["toLane"])): k["arah"] for k in daftar_koneksi()}
    kode_dir = {"kiri": "l", "lurus": "s", "kanan": "r"}
    for varian in VARIAN:
        r = ringkas(FOLDER_JARINGAN / f"simpang_{varian}.net.xml")
        print(f"== {varian}: lefthand={r['lefthand']}, edge={len(r['edge'])}, koneksi={len(r['koneksi'])}, fase={len(r['fase'])}")
        for nama, e in sorted(r["edge"].items()):
            print(f"   {nama:10s} lajur={e['lajur']} lebar={e['lebar']} panjang={e['panjang']} m")
        salah = 0
        arah = {}
        for f, fl, t, tl, li, d in r["koneksi"]:
            kunci = (f, fl, t, tl)
            if kunci not in harapan or str(harapan[kunci]) != li or kode_dir[arah_harapan[kunci]] != d:
                salah += 1
            arah.setdefault(d, 0)
            arah[d] += 1
        print(f"   koneksi tak sesuai rancangan: {salah}; arah (dir SUMO): {arah}")
        siklus = sum(int(float(d)) for d, _ in r["fase"])
        print(f"   siklus={siklus} s; fase pertama: {r['fase'][0][1]} | fase kuning: {r['fase'][1][1]}")


if __name__ == "__main__":
    main()
