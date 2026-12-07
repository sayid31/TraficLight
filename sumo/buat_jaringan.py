"""Bangkitkan jaringan simpang 4 kaki (lalu lintas kiri) untuk SUMO.

Keluaran di sumo/jaringan/:
- simpang.nod.xml, simpang.edg.xml               : sumber bersama
- simpang_<varian>.con.xml, simpang_<varian>.tll.xml : koneksi + program lampu per varian
- simpang_<varian>.net.xml                       : hasil netconvert --lefthand

Varian belok kiri (K4):
- ikut_lampu  : belok kiri dikendalikan lampu (utama, sesuai UU 22/2009 Pasal 112 ayat 3, isi dari ingatan).
- jalan_terus : belok kiri tidak ikut lampu. Ditiru dengan status 'g' (hijau minor, wajib mengalah) di semua fase
                kecuali fase kakinya sendiri ('G'). Algoritma lampu tidak mengatur gerakan ini.

Fase (K3/K11): bergiliran per kaki U -> T -> S -> B; satu kaki hijau semua gerakan, kaki lain merah.
Tiap fase: hijau, kuning 3 s, semua-merah 2 s. Program waktu tetap sementara (hijau 25 s) hanya untuk uji.

Pemakaian:
    .\\.venv\\Scripts\\python.exe sumo\\buat_jaringan.py [--hijau 25]
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sumo_umum import FOLDER_JARINGAN, cari_biner  # noqa: E402

# ---------------------------------------------------------------- parameter jaringan (asumsi, K3)
PANJANG_KAKI = 500.0  # m, dari pusat simpang ke ujung kaki
JUMLAH_LAJUR = 2  # lajur masuk dan lajur keluar per kaki
LEBAR_LAJUR = 3.5  # m
KECEPATAN_MAKS = 13.89  # m/s (50 km/jam, batas kecepatan jalan perkotaan; asumsi)
KUNING = 3  # s (K9; belum dicek dengan aturan APILL Kemenhub)
SEMUA_MERAH = 2  # s
HIJAU_UJI = 25  # s, program waktu tetap sementara
ID_SIMPANG = "C"
URUTAN_KAKI = ("U", "T", "S", "B")  # urutan fase tetap (K11)
VARIAN = ("ikut_lampu", "jalan_terus")

# arah koordinat tiap kaki (x, y) dalam satuan PANJANG_KAKI
ARAH_KAKI = {"U": (0, 1), "T": (1, 0), "S": (0, -1), "B": (-1, 0)}


def edge_masuk(kaki: str) -> str:
    return f"{kaki}_masuk"


def edge_keluar(kaki: str) -> str:
    return f"{kaki}_keluar"


def tujuan_belok(kaki: str, arah: str) -> str:
    """Kaki tujuan untuk gerakan `arah` (kiri/lurus/kanan) dari `kaki`, lalu lintas kiri.

    Datang dari Utara (menuju selatan), kiri = Timur. Jadi kiri = kaki berikutnya dalam urutan U,T,S,B,
    lurus = kaki seberang, kanan = kaki sebelumnya.
    """
    i = URUTAN_KAKI.index(kaki)
    geser = {"kiri": 1, "lurus": 2, "kanan": 3}[arah]
    return URUTAN_KAKI[(i + geser) % 4]


def daftar_koneksi() -> list[dict]:
    """Koneksi per kaki, urutan = linkIndex lampu.

    Lajur 0 = lajur tepi (kiri pada lalu lintas kiri): kiri + lurus. Lajur 1 = lajur dalam: lurus + kanan.
    """
    koneksi = []
    for kaki in URUTAN_KAKI:
        for arah, dari_lajur, ke_lajur in (("kiri", 0, 0), ("lurus", 0, 0), ("lurus", 1, 1), ("kanan", 1, 1)):
            koneksi.append(
                {
                    "kaki": kaki,
                    "arah": arah,
                    "from": edge_masuk(kaki),
                    "to": edge_keluar(tujuan_belok(kaki, arah)),
                    "fromLane": dari_lajur,
                    "toLane": ke_lajur,
                }
            )
    return koneksi


def daftar_fase(varian: str, hijau: int = HIJAU_UJI) -> list[tuple[int, str]]:
    """Fase (durasi, state) bergiliran per kaki. State mengikuti urutan daftar_koneksi()."""
    if varian not in VARIAN:
        raise ValueError(f"varian tidak dikenal: {varian}")
    koneksi = daftar_koneksi()
    fase = []
    for kaki_hijau in URUTAN_KAKI:
        for durasi, sinyal in ((hijau, "G"), (KUNING, "y"), (SEMUA_MERAH, "r")):
            state = []
            for k in koneksi:
                if k["kaki"] == kaki_hijau:
                    s = sinyal
                else:
                    s = "r"
                if varian == "jalan_terus" and k["arah"] == "kiri":
                    s = "G" if (k["kaki"] == kaki_hijau and sinyal == "G") else "g"
                state.append(s)
            fase.append((durasi, "".join(state)))
    return fase


def tulis_nod(path: Path) -> None:
    baris = ['<?xml version="1.0" encoding="UTF-8"?>', "<nodes>"]
    baris.append(f'    <node id="{ID_SIMPANG}" x="0.00" y="0.00" type="traffic_light" tl="{ID_SIMPANG}"/>')
    for kaki, (ax, ay) in ARAH_KAKI.items():
        baris.append(
            f'    <node id="{kaki}" x="{ax * PANJANG_KAKI:.2f}" y="{ay * PANJANG_KAKI:.2f}" type="priority"/>'
        )
    baris.append("</nodes>")
    path.write_text("\n".join(baris) + "\n", encoding="utf-8")


def tulis_edg(path: Path) -> None:
    baris = ['<?xml version="1.0" encoding="UTF-8"?>', "<edges>"]
    for kaki in URUTAN_KAKI:
        for id_edge, dari, ke in ((edge_masuk(kaki), kaki, ID_SIMPANG), (edge_keluar(kaki), ID_SIMPANG, kaki)):
            baris.append(
                f'    <edge id="{id_edge}" from="{dari}" to="{ke}" numLanes="{JUMLAH_LAJUR}" '
                f'width="{LEBAR_LAJUR}" speed="{KECEPATAN_MAKS}" priority="1"/>'
            )
    baris.append("</edges>")
    path.write_text("\n".join(baris) + "\n", encoding="utf-8")


def tulis_con(path: Path) -> None:
    baris = ['<?xml version="1.0" encoding="UTF-8"?>', "<connections>"]
    for k in daftar_koneksi():
        baris.append(
            f'    <connection from="{k["from"]}" to="{k["to"]}" fromLane="{k["fromLane"]}" toLane="{k["toLane"]}"/>'
        )
    baris.append("</connections>")
    path.write_text("\n".join(baris) + "\n", encoding="utf-8")


def tulis_tll(path: Path, varian: str, hijau: int) -> None:
    baris = ['<?xml version="1.0" encoding="UTF-8"?>', "<tlLogics>"]
    baris.append(f'    <tlLogic id="{ID_SIMPANG}" type="static" programID="waktu_tetap_uji" offset="0">')
    for durasi, state in daftar_fase(varian, hijau):
        baris.append(f'        <phase duration="{durasi}" state="{state}"/>')
    baris.append("    </tlLogic>")
    for i, k in enumerate(daftar_koneksi()):
        baris.append(
            f'    <connection from="{k["from"]}" to="{k["to"]}" fromLane="{k["fromLane"]}" '
            f'toLane="{k["toLane"]}" tl="{ID_SIMPANG}" linkIndex="{i}"/>'
        )
    baris.append("</tlLogics>")
    path.write_text("\n".join(baris) + "\n", encoding="utf-8")


def bangun(hijau: int = HIJAU_UJI, folder: Path = FOLDER_JARINGAN) -> list[Path]:
    folder.mkdir(parents=True, exist_ok=True)
    nod, edg = folder / "simpang.nod.xml", folder / "simpang.edg.xml"
    tulis_nod(nod)
    tulis_edg(edg)
    hasil = []
    netconvert = cari_biner("netconvert")
    for varian in VARIAN:
        con = folder / f"simpang_{varian}.con.xml"
        tll = folder / f"simpang_{varian}.tll.xml"
        net = folder / f"simpang_{varian}.net.xml"
        tulis_con(con)
        tulis_tll(tll, varian, hijau)
        perintah = [
            netconvert,
            "--node-files", str(nod),
            "--edge-files", str(edg),
            "--connection-files", str(con),
            "--tllogic-files", str(tll),
            "--lefthand", "true",
            "--no-turnarounds", "true",
            "--default.lanewidth", str(LEBAR_LAJUR),
            "--output-file", str(net),
            "--no-warnings", "false",
        ]
        jalan = subprocess.run(perintah, capture_output=True, text=True)
        if jalan.returncode != 0:
            raise RuntimeError(f"netconvert gagal ({varian}):\n{jalan.stderr[-2000:]}")
        peringatan = [b for b in jalan.stderr.splitlines() if b.strip()]
        print(f"{varian}: {net.name} dibuat; peringatan netconvert: {len(peringatan)}")
        for b in peringatan[:5]:
            print("   ", b[:200])
        hasil.append(net)
    return hasil


def main() -> None:
    parser = argparse.ArgumentParser(description="Bangkitkan jaringan simpang 4 kaki untuk SUMO")
    parser.add_argument("--hijau", type=int, default=HIJAU_UJI, help="hijau program uji (s)")
    args = parser.parse_args()
    bangun(args.hijau)


if __name__ == "__main__":
    main()
