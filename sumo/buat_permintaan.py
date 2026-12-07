"""Permintaan lalu lintas untuk simpang SUMO: vType, komposisi, arus per kaki, kedatangan acak ber-seed.

Bagian atas berkas berisi fungsi murni (tanpa SUMO, diuji di sumo/tests/):
- normalisasi_komposisi, komposisi_dengan_motor
- rencana_webster, arus_dari_kejenuhan, interpolasi_profil
- bangkitkan_kedatangan (Poisson ber-seed, laju boleh berubah terhadap waktu)

Bagian bawah menulis berkas rute .rou.xml.

SEMUA parameter kendaraan dan arah belok di sini ASUMSI, BELUM DIKALIBRASI.

Pemakaian (contoh):
    .\\.venv\\Scripts\\python.exe sumo\\buat_permintaan.py --kejenuhan 0.9 --seed 0
    .\\.venv\\Scripts\\python.exe sumo\\buat_permintaan.py --jam-sibuk --skema utama2x --komposisi motor70 --seed 3
"""
from __future__ import annotations

import argparse
import random
from pathlib import Path
from typing import Callable, Mapping, Sequence

URUTAN_KAKI = ("U", "T", "S", "B")

# ---------------------------------------------------------------- komposisi (K5)
# Data populasi kendaraan (sumber menyusul dari pengguna). Jumlah 100,1% -> dinormalkan.
KOMPOSISI_MENTAH = {"motor": 84.0, "mobil": 12.0, "truk": 3.6, "bus": 0.5}

# ---------------------------------------------------------------- arah belok (ASUMSI)
PEMBAGIAN_BELOK = {"lurus": 0.60, "kanan": 0.20, "kiri": 0.20}

# ---------------------------------------------------------------- waktu lampu bersama (K9)
KUNING = 3.0
SEMUA_MERAH = 2.0
WAKTU_HILANG_FASE = KUNING + SEMUA_MERAH  # s per fase (asumsi: hilang awal hijau ~ manfaat kuning)
JUMLAH_FASE = 4
SIKLUS_ACUAN = 120.0  # s, siklus acuan untuk definisi derajat kejenuhan (= program uji 4 x (25+3+2))

# Arus jenuh per kaki (2 lajur), kendaraan/jam, komposisi utama, sublane 0,8.
# Diukur 14 Nov 2026 dengan `sumo/ukur.py arus-jenuh` (69 fase jenuh, seed 0, tau motor 1,0): 5100 kend/jam
# = 1978 PCU/jam (bobot placeholder kelas.yaml). Tergantung parameter motor asumsi.
ARUS_JENUH_KAKI = 5100.0

# Profil jam sibuk (detik, derajat kejenuhan): sepi -> macet -> sepi. 0-600 s = pemanasan.
PROFIL_JAM_SIBUK = (
    (0.0, 0.5),
    (900.0, 0.5),
    (1800.0, 1.05),
    (2700.0, 1.05),
    (3600.0, 0.5),
    (4200.0, 0.5),
)

# ---------------------------------------------------------------- vType (ASUMSI, BELUM DIKALIBRASI)
VTYPE = {
    "motor": {
        "vClass": "motorcycle", "length": "2.0", "width": "0.8", "minGap": "0.5",
        "accel": "3.0", "decel": "5.0", "emergencyDecel": "8.0", "sigma": "0.5", "tau": "1.0",
        "maxSpeed": "16.67", "speedDev": "0.1",
        "latAlignment": "arbitrary", "minGapLat": "0.3", "maxSpeedLat": "1.5",
        "lcSublane": "1.0", "lcPushy": "0.5", "lcAssertive": "2.0",
        "guiShape": "motorcycle", "color": "0,200,0",
    },
    "mobil": {
        "vClass": "passenger", "length": "4.5", "width": "1.8", "minGap": "2.0",
        "accel": "2.6", "decel": "4.5", "emergencyDecel": "9.0", "sigma": "0.5", "tau": "1.0",
        "maxSpeed": "16.67", "speedDev": "0.1",
        "latAlignment": "center", "minGapLat": "0.5", "maxSpeedLat": "1.0",
        "guiShape": "passenger", "color": "255,160,0",
    },
    "bus": {
        "vClass": "bus", "length": "12.0", "width": "2.5", "minGap": "2.5",
        "accel": "1.2", "decel": "4.0", "emergencyDecel": "7.0", "sigma": "0.5", "tau": "1.2",
        "maxSpeed": "13.89", "speedDev": "0.05",
        "latAlignment": "center", "minGapLat": "0.5", "maxSpeedLat": "0.8",
        "guiShape": "bus", "color": "0,140,255",
    },
    "truk": {
        "vClass": "truck", "length": "8.0", "width": "2.4", "minGap": "2.5",
        "accel": "1.3", "decel": "4.0", "emergencyDecel": "7.0", "sigma": "0.5", "tau": "1.2",
        "maxSpeed": "13.89", "speedDev": "0.05",
        "latAlignment": "center", "minGapLat": "0.5", "maxSpeedLat": "0.8",
        "guiShape": "truck", "color": "200,0,200",
    },
}


# ================================================================= fungsi murni
def normalisasi_komposisi(komposisi: Mapping[str, float]) -> dict[str, float]:
    """Bagi tiap porsi dengan jumlahnya sehingga total 1. Porsi negatif atau total 0 ditolak."""
    if any(v < 0 for v in komposisi.values()):
        raise ValueError("porsi komposisi tidak boleh negatif")
    total = float(sum(komposisi.values()))
    if total <= 0:
        raise ValueError("jumlah komposisi harus > 0")
    return {k: v / total for k, v in komposisi.items()}


def komposisi_dengan_motor(porsi_motor: float, dasar: Mapping[str, float] = KOMPOSISI_MENTAH) -> dict[str, float]:
    """Komposisi dengan porsi motor tertentu; kelas lain mengisi sisanya dengan rasio antar-kelas dari `dasar`."""
    if not 0.0 <= porsi_motor <= 1.0:
        raise ValueError("porsi_motor harus 0..1")
    lain = normalisasi_komposisi({k: v for k, v in dasar.items() if k != "motor"})
    hasil = {k: v * (1.0 - porsi_motor) for k, v in lain.items()}
    hasil["motor"] = porsi_motor
    return hasil


def komposisi_bernama(nama: str) -> dict[str, float]:
    """'utama' = K5 dinormalkan; 'motor70' = motor 70%, sisa sebanding."""
    if nama == "utama":
        return normalisasi_komposisi(KOMPOSISI_MENTAH)
    if nama == "motor70":
        return komposisi_dengan_motor(0.70)
    raise ValueError(f"komposisi tidak dikenal: {nama}")


def bobot_skema(skema: str) -> dict[str, float]:
    """Bobot relatif arus per kaki (K8): 'simetris' atau 'utama2x' (Timur-Barat 2x Utara-Selatan)."""
    if skema == "simetris":
        return {k: 1.0 for k in URUTAN_KAKI}
    if skema == "utama2x":
        return {"U": 1.0, "T": 2.0, "S": 1.0, "B": 2.0}
    raise ValueError(f"skema tidak dikenal: {skema}")


def rencana_webster(
    arus: Mapping[str, float],
    arus_jenuh: Mapping[str, float] | float,
    waktu_hilang_fase: float = WAKTU_HILANG_FASE,
    hijau_min: float | None = None,
    hijau_maks: float | None = None,
) -> dict:
    """Rencana waktu tetap Webster untuk fase bergiliran (satu fase per kaki).

    y_i = q_i / s_i, Y = sum(y_i), L = n * waktu_hilang_fase,
    C0 = (1,5 L + 5) / (1 - Y), hijau efektif total = C0 - L, dibagi sebanding y_i.
    Dengan waktu_hilang_fase = kuning + semua-merah, hijau tampil = hijau efektif (asumsi).
    Bila hijau_min/hijau_maks diberikan, hijau dipotong ke batas itu dan siklus dihitung ulang (= jumlah hijau + L).
    """
    if not arus:
        raise ValueError("arus kosong")
    if isinstance(arus_jenuh, (int, float)):
        arus_jenuh = {k: float(arus_jenuh) for k in arus}
    y = {}
    for k, q in arus.items():
        s = arus_jenuh[k]
        if s <= 0 or q < 0:
            raise ValueError("arus jenuh harus > 0 dan arus >= 0")
        y[k] = q / s
    Y = sum(y.values())
    if Y >= 1.0:
        raise ValueError(f"Y = {Y:.3f} >= 1: simpang lewat jenuh, rumus Webster tidak berlaku")
    if Y <= 0:
        raise ValueError("Y = 0: tidak ada arus")
    L = waktu_hilang_fase * len(arus)
    C0 = (1.5 * L + 5.0) / (1.0 - Y)
    efektif = C0 - L
    hijau = {k: efektif * y[k] / Y for k in arus}
    dipotong = False
    if hijau_min is not None or hijau_maks is not None:
        for k, g in hijau.items():
            g2 = g
            if hijau_min is not None:
                g2 = max(g2, hijau_min)
            if hijau_maks is not None:
                g2 = min(g2, hijau_maks)
            if g2 != g:
                dipotong = True
            hijau[k] = g2
    siklus = sum(hijau.values()) + L if dipotong else C0
    return {"siklus": siklus, "siklus_webster": C0, "hijau": hijau, "y": y, "Y": Y, "L": L, "dipotong": dipotong}


def arus_dari_kejenuhan(
    kejenuhan: float,
    arus_jenuh: float = ARUS_JENUH_KAKI,
    bobot: Mapping[str, float] | None = None,
    siklus: float = SIKLUS_ACUAN,
    waktu_hilang_fase: float = WAKTU_HILANG_FASE,
) -> dict[str, float]:
    """Arus per kaki (kendaraan/jam) untuk derajat kejenuhan simpang X.

    Definisi: X = Y * C / (C - L) (rasio arus kritis, fase bergiliran), dengan C = siklus acuan dan
    L = jumlah fase x waktu hilang per fase. Jadi Y = X (C - L) / C, lalu Y dibagi ke kaki sebanding bobot,
    q_i = s * y_i. Bila hijau dibagi sebanding y_i (Webster) pada siklus C, tiap kaki punya x_i = X.
    """
    if kejenuhan < 0:
        raise ValueError("kejenuhan harus >= 0")
    if bobot is None:
        bobot = {k: 1.0 for k in URUTAN_KAKI}
    L = waktu_hilang_fase * len(bobot)
    if siklus <= L:
        raise ValueError("siklus harus > waktu hilang total")
    Y = kejenuhan * (siklus - L) / siklus
    total_bobot = sum(bobot.values())
    return {k: arus_jenuh * Y * b / total_bobot for k, b in bobot.items()}


def interpolasi_profil(t: float, titik: Sequence[tuple[float, float]]) -> float:
    """Interpolasi linear nilai profil pada waktu t; di luar rentang dipakai nilai ujung."""
    if not titik:
        raise ValueError("profil kosong")
    if t <= titik[0][0]:
        return titik[0][1]
    for (t0, v0), (t1, v1) in zip(titik, titik[1:]):
        if t <= t1:
            if t1 == t0:
                return v1
            return v0 + (v1 - v0) * (t - t0) / (t1 - t0)
    return titik[-1][1]


def bangkitkan_kedatangan(
    laju_per_jam: Callable[[float], float] | float,
    durasi: float,
    seed: int,
    komposisi: Mapping[str, float],
    pembagian_belok: Mapping[str, float] = PEMBAGIAN_BELOK,
    laju_maks_per_jam: float | None = None,
) -> list[tuple[float, str, str]]:
    """Kedatangan Poisson satu kaki: daftar (waktu_s, kelas, arah) urut waktu.

    `laju_per_jam` boleh konstanta atau fungsi waktu (kendaraan/jam). Laju berubah memakai penipisan
    (thinning) dengan `laju_maks_per_jam` sebagai batas atas. Seed sama -> hasil sama.
    """
    rng = random.Random(seed)
    if callable(laju_per_jam):
        fungsi = laju_per_jam
        if laju_maks_per_jam is None:
            raise ValueError("laju_maks_per_jam wajib untuk laju berubah")
        lmaks = laju_maks_per_jam
    else:
        konst = float(laju_per_jam)
        fungsi = lambda _t: konst  # noqa: E731
        lmaks = konst
    if lmaks <= 0 or durasi <= 0:
        return []
    kelas = list(komposisi.keys())
    bobot_kelas = [komposisi[k] for k in kelas]
    arah = list(pembagian_belok.keys())
    bobot_arah = [pembagian_belok[a] for a in arah]
    laju_maks_detik = lmaks / 3600.0
    hasil = []
    t = 0.0
    while True:
        t += rng.expovariate(laju_maks_detik)
        if t >= durasi:
            break
        terima = rng.random() * lmaks
        laju_t = fungsi(t)
        if laju_t > lmaks + 1e-9:
            raise ValueError(f"laju {laju_t} melebihi laju_maks {lmaks} pada t={t}")
        if terima >= laju_t:
            continue
        hasil.append((t, rng.choices(kelas, bobot_kelas)[0], rng.choices(arah, bobot_arah)[0]))
    return hasil


def tujuan_belok(kaki: str, arah: str) -> str:
    """Sama dengan buat_jaringan.tujuan_belok (lalu lintas kiri): kiri = kaki berikutnya U,T,S,B."""
    i = URUTAN_KAKI.index(kaki)
    return URUTAN_KAKI[(i + {"kiri": 1, "lurus": 2, "kanan": 3}[arah]) % 4]


def bangkitkan_semua_kaki(
    arus_kaki: Mapping[str, float] | Callable[[float], Mapping[str, float]],
    durasi: float,
    seed: int,
    komposisi: Mapping[str, float],
    pembagian_belok: Mapping[str, float] = PEMBAGIAN_BELOK,
    arus_maks_kaki: Mapping[str, float] | None = None,
) -> list[tuple[float, str, str, str]]:
    """Kedatangan semua kaki: daftar (waktu, kaki, kelas, arah) urut waktu. Tiap kaki seed turunan sendiri."""
    semua = []
    for i, kaki in enumerate(URUTAN_KAKI):
        seed_kaki = seed * 1000 + i
        if callable(arus_kaki):
            laju = lambda t, kaki=kaki: arus_kaki(t)[kaki]  # noqa: E731
            lmaks = arus_maks_kaki[kaki] if arus_maks_kaki else None
        else:
            laju = arus_kaki.get(kaki, 0.0)
            lmaks = None
        for t, kelas, arah in bangkitkan_kedatangan(laju, durasi, seed_kaki, komposisi, pembagian_belok, lmaks):
            semua.append((t, kaki, kelas, arah))
    semua.sort(key=lambda x: x[0])
    return semua


# ================================================================= penulisan berkas rute
def teks_vtype() -> list[str]:
    baris = []
    for nama, atribut in VTYPE.items():
        isi = " ".join(f'{k}="{v}"' for k, v in atribut.items())
        baris.append(f'    <vType id="{nama}" {isi}/>')
    return baris


def tulis_rute(kedatangan: Sequence[tuple[float, str, str, str]], path: Path, keterangan: str = "") -> int:
    baris = ['<?xml version="1.0" encoding="UTF-8"?>']
    if keterangan:
        baris.append(f"<!-- {keterangan} -->")
    baris.append("<routes>")
    baris.append("    <!-- parameter vType: ASUMSI, BELUM DIKALIBRASI -->")
    baris.extend(teks_vtype())
    for kaki in URUTAN_KAKI:
        for arah in ("kiri", "lurus", "kanan"):
            baris.append(f'    <route id="{kaki}_{arah}" edges="{kaki}_masuk {tujuan_belok(kaki, arah)}_keluar"/>')
    for n, (t, kaki, kelas, arah) in enumerate(kedatangan):
        lat = "random" if kelas == "motor" else "center"
        baris.append(
            f'    <vehicle id="{kaki}{n}" type="{kelas}" route="{kaki}_{arah}" depart="{t:.2f}" '
            f'departLane="best" departSpeed="max" departPosLat="{lat}"/>'
        )
    baris.append("</routes>")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(baris) + "\n", encoding="utf-8")
    return len(kedatangan)


def buat(
    kejenuhan: float | None = 0.9,
    jam_sibuk: bool = False,
    skema: str = "simetris",
    komposisi: str = "utama",
    seed: int = 0,
    durasi: float = 4200.0,
    arus_jenuh: float = ARUS_JENUH_KAKI,
    arus_tetap: Mapping[str, float] | None = None,
    out: Path | None = None,
) -> tuple[Path, int, dict]:
    """Bangkitkan dan tulis satu berkas rute. Kembalikan (path, jumlah kendaraan, info)."""
    bobot = bobot_skema(skema)
    komp = komposisi_bernama(komposisi)
    if arus_tetap is not None:
        arus = dict(arus_tetap)
        kedatangan = bangkitkan_semua_kaki(arus, durasi, seed, komp)
        label = "arus_tetap"
        info = {"arus_kaki": arus}
    elif jam_sibuk:
        def arus_t(t: float) -> dict[str, float]:
            return arus_dari_kejenuhan(interpolasi_profil(t, PROFIL_JAM_SIBUK), arus_jenuh, bobot)

        xmaks = max(v for _, v in PROFIL_JAM_SIBUK)
        kedatangan = bangkitkan_semua_kaki(arus_t, durasi, seed, komp, arus_maks_kaki=arus_dari_kejenuhan(xmaks, arus_jenuh, bobot))
        label = "jamsibuk"
        info = {"profil": PROFIL_JAM_SIBUK}
    else:
        arus = arus_dari_kejenuhan(float(kejenuhan), arus_jenuh, bobot)
        kedatangan = bangkitkan_semua_kaki(arus, durasi, seed, komp)
        label = f"x{kejenuhan:.2f}"
        info = {"arus_kaki": arus}
    if out is None:
        from sumo_umum import FOLDER_RUTE

        out = FOLDER_RUTE / f"permintaan_{label}_{skema}_{komposisi}_s{seed}.rou.xml"
    ket = (
        f"dibuat oleh buat_permintaan.py: {label}, skema={skema}, komposisi={komposisi}, seed={seed}, "
        f"durasi={durasi:.0f} s, arus_jenuh_kaki={arus_jenuh:.0f} kend/jam"
    )
    n = tulis_rute(kedatangan, out, ket)
    return out, n, info


def _urai_arus(teks: str) -> dict[str, float]:
    hasil = {}
    for bagian in teks.split(","):
        k, v = bagian.split("=")
        hasil[k.strip()] = float(v)
    return hasil


def main() -> None:
    p = argparse.ArgumentParser(description="Bangkitkan berkas rute (.rou.xml) untuk simpang SUMO")
    p.add_argument("--kejenuhan", type=float, default=0.9, help="derajat kejenuhan simpang X (K15)")
    p.add_argument("--jam-sibuk", action="store_true", help="profil sepi -> macet -> sepi")
    p.add_argument("--arus", type=_urai_arus, default=None, help='arus tetap per kaki, mis. "U=600,T=600,S=0,B=0"')
    p.add_argument("--skema", choices=("simetris", "utama2x"), default="simetris")
    p.add_argument("--komposisi", choices=("utama", "motor70"), default="utama")
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--durasi", type=float, default=4200.0, help="lama pembangkitan (s), 70 menit = 4200")
    p.add_argument("--arus-jenuh", type=float, default=ARUS_JENUH_KAKI, help="arus jenuh per kaki (kend/jam)")
    p.add_argument("--out", type=Path, default=None)
    a = p.parse_args()
    path, n, info = buat(a.kejenuhan, a.jam_sibuk, a.skema, a.komposisi, a.seed, a.durasi, a.arus_jenuh, a.arus, a.out)
    ringkas = {k: (round(v) if isinstance(v, float) else v) for k, v in info.get("arus_kaki", {}).items()}
    print(f"{path.name}: {n} kendaraan; arus per kaki (kend/jam): {ringkas or 'berubah (jam sibuk)'}")


if __name__ == "__main__":
    import sys

    sys.path.insert(0, str(Path(__file__).resolve().parent))
    main()
