"""Bangkitkan sumo/detektor.add.xml: detektor E2 (zona antrean) dan E1 (garis henti) per lajur masuk.

- E2 per lajur masuk, dari garis henti (ujung lajur) ke hulu, dua panjang zona (K6):
    e2_kamera_<kaki>_<lajur> : panjang zona kamera contoh (ASUMSI, lihat PANJANG_ZONA_KAMERA)
    e2_ideal_<kaki>_<lajur>  : "kamera ideal" 200 m
- E1 per lajur masuk, 0,1 m sebelum garis henti: e1_<kaki>_<lajur> (hitungan keluar, celah untuk teraktuasi).
  Kendaraan dihitung "keluar" saat meninggalkan E1 ke arah simpang (lihat sumo/sensor.py), bukan saat masuk,
  karena kendaraan pertama yang berhenti di garis henti sudah menutupi E1 saat lampu merah.

Panjang lajur dibaca dari berkas .net.xml. Keluaran berkas detektor dibuang (file="NUL"); sensor membaca lewat TraCI.

Pemakaian:
    .\\.venv\\Scripts\\python.exe sumo\\buat_detektor.py [--kamera 30] [--ideal 200]
"""
from __future__ import annotations

import argparse
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from buat_jaringan import JUMLAH_LAJUR, URUTAN_KAKI, edge_masuk  # noqa: E402
from sumo_umum import FOLDER_JARINGAN, FOLDER_SUMO  # noqa: E402

# ASUMSI (K6): diperkirakan dari 1 frame bagian latih (asset/hasil_banding/cek/panjang_zona.jpg): zona antrean timur
# kira-kira sepanjang 4-5 mobil berbaris x 6,5 m per mobil ~ 30 m (motor ±8-9 baris). Kasar, BUKAN diukur.
PANJANG_ZONA_KAMERA = 30.0  # m
PANJANG_ZONA_IDEAL = 200.0  # m (K6)
JARAK_E1_DARI_GARIS = 0.1  # m sebelum garis henti
BERKAS_DETEKTOR = FOLDER_SUMO / "detektor.add.xml"
JENIS_ZONA = ("kamera", "ideal")


def lajur_masuk() -> list[str]:
    return [f"{edge_masuk(k)}_{i}" for k in URUTAN_KAKI for i in range(JUMLAH_LAJUR)]


def id_e2(jenis: str, kaki: str, lajur: int) -> str:
    return f"e2_{jenis}_{kaki}_{lajur}"


def id_e1(kaki: str, lajur: int) -> str:
    return f"e1_{kaki}_{lajur}"


def panjang_lajur(net: Path) -> dict[str, float]:
    """Panjang tiap lajur (bukan lajur internal) dari .net.xml."""
    hasil = {}
    for lane in ET.parse(net).getroot().iter("lane"):
        lid = lane.get("id", "")
        if not lid.startswith(":"):
            hasil[lid] = float(lane.get("length"))
    return hasil


def teks_detektor(panjang: dict[str, float], kamera: float = PANJANG_ZONA_KAMERA,
                  ideal: float = PANJANG_ZONA_IDEAL) -> str:
    """Isi detektor.add.xml (fungsi murni, diuji tanpa SUMO)."""
    zona = {"kamera": kamera, "ideal": ideal}
    baris = ['<?xml version="1.0" encoding="UTF-8"?>',
             f"<!-- dibuat oleh buat_detektor.py: zona kamera {kamera:g} m (ASUMSI), zona ideal {ideal:g} m -->",
             "<additional>"]
    for kaki in URUTAN_KAKI:
        for i in range(JUMLAH_LAJUR):
            lane = f"{edge_masuk(kaki)}_{i}"
            L = panjang[lane]
            for jenis in JENIS_ZONA:
                awal = max(0.0, L - zona[jenis])
                baris.append(
                    f'    <laneAreaDetector id="{id_e2(jenis, kaki, i)}" lane="{lane}" pos="{awal:.2f}" '
                    f'endPos="{L:.2f}" period="86400" file="NUL"/>'
                )
            baris.append(
                f'    <inductionLoop id="{id_e1(kaki, i)}" lane="{lane}" pos="{L - JARAK_E1_DARI_GARIS:.2f}" '
                f'period="86400" file="NUL"/>'
            )
    baris.append("</additional>")
    return "\n".join(baris) + "\n"


def tulis(net: Path | None = None, out: Path = BERKAS_DETEKTOR, kamera: float = PANJANG_ZONA_KAMERA,
          ideal: float = PANJANG_ZONA_IDEAL) -> Path:
    net = net or FOLDER_JARINGAN / "simpang_ikut_lampu.net.xml"
    out.write_text(teks_detektor(panjang_lajur(net), kamera, ideal), encoding="utf-8")
    return out


def main() -> None:
    p = argparse.ArgumentParser(description="Bangkitkan detektor E2/E1 untuk simpang SUMO")
    p.add_argument("--kamera", type=float, default=PANJANG_ZONA_KAMERA, help="panjang zona kamera (m), ASUMSI")
    p.add_argument("--ideal", type=float, default=PANJANG_ZONA_IDEAL, help="panjang zona kamera ideal (m)")
    p.add_argument("--net", type=Path, default=None)
    p.add_argument("--out", type=Path, default=BERKAS_DETEKTOR)
    a = p.parse_args()
    out = tulis(a.net, a.out, a.kamera, a.ideal)
    print(f"{out}: E2 kamera {a.kamera:g} m, E2 ideal {a.ideal:g} m, E1 di garis henti; {len(lajur_masuk())} lajur")


if __name__ == "__main__":
    main()
