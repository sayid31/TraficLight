"""Pengukuran awal di SUMO: arus jenuh, lama satu simulasi, kekekalan kendaraan, teleport.

Subperintah:
    arus-jenuh : semua kaki lewat jenuh, program waktu tetap uji (hijau 25 s). Kendaraan yang melewati garis henti
                 dihitung per fase hijau (hanya fase yang antreannya masih ada di akhir hijau).
    lama       : 70 menit (10 pemanasan + 60) pada kejenuhan X, waktu tetap, sublane; tanpa TraCI dan dengan TraCI.

Contoh:
    .\\.venv\\Scripts\\python.exe sumo\\ukur.py arus-jenuh
    .\\.venv\\Scripts\\python.exe sumo\\ukur.py lama --kejenuhan 0.9 --arus-jenuh 3000

Hasil ringkas (JSON) ditulis ke sumo/hasil/.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
import time
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import buat_permintaan as bp  # noqa: E402
from buat_jaringan import HIJAU_UJI, KUNING, SEMUA_MERAH, URUTAN_KAKI  # noqa: E402
from sumo_umum import FOLDER_JARINGAN, FOLDER_SUMO, perintah_sumo, siapkan_path_sumo  # noqa: E402

FOLDER_HASIL = FOLDER_SUMO / "hasil"
LAJUR_MASUK = [f"{k}_masuk_{i}" for k in URUTAN_KAKI for i in (0, 1)]
PCU_CADANGAN = {"motor": 0.25, "mobil": 1.0, "bus": 1.2, "truk": 1.3}


def baca_pcu() -> dict[str, float]:
    """Bobot PCU placeholder dari asset/kelas.yaml (hanya dibaca)."""
    try:
        import yaml

        data = yaml.safe_load((FOLDER_SUMO.parent / "asset" / "kelas.yaml").read_text(encoding="utf-8"))
        kelas = data.get("kelas", data)
        return {k: float(kelas[k]["pcu"]) for k in PCU_CADANGAN}
    except Exception:  # noqa: BLE001
        return dict(PCU_CADANGAN)


def tipe_kendaraan(rute: Path) -> dict[str, str]:
    return {v.get("id"): v.get("type") for v in ET.parse(rute).getroot().iter("vehicle")}


# ----------------------------------------------------------------- arus jenuh
def ukur_arus_jenuh(arus_kaki: float, lama: float, pemanasan: float, seed: int, resolusi: float, buang_awal: float) -> dict:
    siapkan_path_sumo()
    import traci

    net = FOLDER_JARINGAN / "simpang_ikut_lampu.net.xml"
    with tempfile.TemporaryDirectory() as tmp:
        rute = Path(tmp) / "jenuh.rou.xml"
        bp.buat(arus_tetap={k: arus_kaki for k in URUTAN_KAKI}, seed=seed, durasi=lama, out=rute)
        tipe = tipe_kendaraan(rute)
        traci.start(perintah_sumo(net, rute, akhir=lama, resolusi_lateral=resolusi, seed=seed))
        sebelum: dict[str, str] = {}  # id -> lajur
        lewat = []  # (waktu, kaki, lajur, kelas)
        hijau_mulai = {k: [] for k in URUTAN_KAKI}
        antre_akhir = {}  # (kaki, waktu_mulai_hijau) -> jumlah berhenti di akhir hijau
        fase_lalu = -1
        t = 0.0
        while t < lama:
            traci.simulationStep()
            t = traci.simulation.getTime()
            fase = traci.trafficlight.getPhase("C")
            if fase != fase_lalu and fase % 3 == 0:
                hijau_mulai[URUTAN_KAKI[fase // 3]].append(t)
            if fase_lalu % 3 == 0 and fase != fase_lalu and fase_lalu >= 0:
                kaki = URUTAN_KAKI[fase_lalu // 3]
                berhenti = sum(traci.lane.getLastStepHaltingNumber(f"{kaki}_masuk_{i}") for i in (0, 1))
                antre_akhir[(kaki, hijau_mulai[kaki][-1])] = berhenti
            fase_lalu = fase
            sekarang = {}
            for lajur in LAJUR_MASUK:
                for v in traci.lane.getLastStepVehicleIDs(lajur):
                    sekarang[v] = lajur
            for v, lajur in sebelum.items():
                if v not in sekarang:
                    lewat.append((t, lajur.split("_")[0], int(lajur[-1]), tipe.get(v, "?")))
            sebelum = sekarang
        traci.close()

    pcu = baca_pcu()
    hasil_kaki = {}
    semua = {"n_stabil": 0, "pcu_stabil": 0.0, "n_kotor": 0, "pcu_kotor": 0.0, "fase": 0, "lajur": [0, 0]}
    jendela_stabil = HIJAU_UJI - buang_awal
    for kaki in URUTAN_KAKI:
        r = {"n_stabil": 0, "pcu_stabil": 0.0, "n_kotor": 0, "pcu_kotor": 0.0, "fase": 0, "lajur": [0, 0], "kelas": {}}
        for g0 in hijau_mulai[kaki]:
            if g0 < pemanasan or g0 + HIJAU_UJI + KUNING + SEMUA_MERAH > lama:
                continue
            if antre_akhir.get((kaki, g0), 0) < 2:
                continue  # antrean habis sebelum hijau berakhir: bukan kondisi jenuh
            r["fase"] += 1
            for (tl, kk, lj, kelas) in lewat:
                if kk != kaki:
                    continue
                if g0 < tl <= g0 + HIJAU_UJI + KUNING + SEMUA_MERAH:
                    r["n_kotor"] += 1
                    r["pcu_kotor"] += pcu.get(kelas, 1.0)
                if g0 + buang_awal < tl <= g0 + HIJAU_UJI:
                    r["n_stabil"] += 1
                    r["pcu_stabil"] += pcu.get(kelas, 1.0)
                    r["lajur"][lj] += 1
                    r["kelas"][kelas] = r["kelas"].get(kelas, 0) + 1
        if r["fase"]:
            jam_stabil = r["fase"] * jendela_stabil / 3600.0
            jam_hijau = r["fase"] * HIJAU_UJI / 3600.0
            r["arus_jenuh_kend_jam"] = r["n_stabil"] / jam_stabil
            r["arus_jenuh_pcu_jam"] = r["pcu_stabil"] / jam_stabil
            r["arus_jenuh_per_lajur_kend_jam"] = [n / jam_stabil for n in r["lajur"]]
            r["lepas_per_jam_hijau_kend"] = r["n_kotor"] / jam_hijau
            r["lepas_per_jam_hijau_pcu"] = r["pcu_kotor"] / jam_hijau
        for k in ("n_stabil", "pcu_stabil", "n_kotor", "pcu_kotor", "fase"):
            semua[k] += r[k]
        semua["lajur"] = [a + b for a, b in zip(semua["lajur"], r["lajur"])]
        hasil_kaki[kaki] = r
    jam_stabil = semua["fase"] * jendela_stabil / 3600.0
    jam_hijau = semua["fase"] * HIJAU_UJI / 3600.0
    ringkas = {
        "keterangan": (
            "arus jenuh = kendaraan lewat garis henti per jam hijau, jendela stabil = detik "
            f"{buang_awal:.0f}-{HIJAU_UJI} hijau; lepas_per_jam_hijau = semua yang lewat selama hijau+kuning+semua-merah "
            "dibagi hijau tampil. Hanya fase yang antreannya masih ada di akhir hijau. Tergantung parameter motor asumsi."
        ),
        "arus_masuk_per_kaki": arus_kaki, "lama_s": lama, "pemanasan_s": pemanasan, "seed": seed,
        "resolusi_lateral": resolusi, "bobot_pcu": pcu,
        "fase_dihitung": semua["fase"],
        "arus_jenuh_kaki_kend_jam": semua["n_stabil"] / jam_stabil if jam_stabil else None,
        "arus_jenuh_kaki_pcu_jam": semua["pcu_stabil"] / jam_stabil if jam_stabil else None,
        "arus_jenuh_per_lajur_kend_jam": [n / jam_stabil for n in semua["lajur"]] if jam_stabil else None,
        "lepas_per_jam_hijau_kend": semua["n_kotor"] / jam_hijau if jam_hijau else None,
        "lepas_per_jam_hijau_pcu": semua["pcu_kotor"] / jam_hijau if jam_hijau else None,
        "per_kaki": hasil_kaki,
    }
    return ringkas


# ----------------------------------------------------------------- lama simulasi
def baca_statistik(path: Path) -> dict:
    akar = ET.parse(path).getroot()
    hasil = {}
    for tag in ("vehicles", "teleports", "safety", "vehicleTripStatistics"):
        el = akar.find(tag)
        if el is not None:
            hasil[tag] = dict(el.attrib)
    return hasil


def ukur_lama(kejenuhan: float, arus_jenuh: float, seed: int, resolusi: float, akhir: float, varian: str) -> dict:
    siapkan_path_sumo()
    import traci

    net = FOLDER_JARINGAN / f"simpang_{varian}.net.xml"
    FOLDER_HASIL.mkdir(parents=True, exist_ok=True)
    hasil: dict = {"kejenuhan": kejenuhan, "arus_jenuh_kaki": arus_jenuh, "seed": seed, "resolusi_lateral": resolusi,
                   "akhir_s": akhir, "varian": varian, "cpu_logis": os.cpu_count()}
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        rute = tmp / "lama.rou.xml"
        _, n_kendaraan, info = bp.buat(kejenuhan=kejenuhan, seed=seed, durasi=akhir, arus_jenuh=arus_jenuh, out=rute)
        hasil["kendaraan_dibangkitkan"] = n_kendaraan
        hasil["arus_kaki_kend_jam"] = info["arus_kaki"]

        # (a) tanpa TraCI
        stat_a = tmp / "stat_a.xml"
        trip_a = tmp / "trip_a.xml"
        cmd = perintah_sumo(net, rute, akhir, resolusi, seed, ["--statistic-output", str(stat_a), "--tripinfo-output", str(trip_a)])
        t0 = time.perf_counter()
        jalan = subprocess.run(cmd, capture_output=True, text=True)
        hasil["detik_tanpa_traci"] = time.perf_counter() - t0
        if jalan.returncode != 0:
            raise RuntimeError(jalan.stderr[-2000:])
        hasil["statistik_tanpa_traci"] = baca_statistik(stat_a)

        # (b) dengan TraCI, langkah 1 s, baca 8 lajur + fase tiap langkah (perkiraan beban algoritma)
        stat_b = tmp / "stat_b.xml"
        trip_b = tmp / "trip_b.xml"
        cmd = perintah_sumo(net, rute, akhir, resolusi, seed, ["--statistic-output", str(stat_b), "--tripinfo-output", str(trip_b)])
        t0 = time.perf_counter()
        traci.start(cmd)
        berangkat = tiba = teleport = tabrakan = 0
        t = 0.0
        while t < akhir:
            traci.simulationStep()
            t = traci.simulation.getTime()
            for lajur in LAJUR_MASUK:
                traci.lane.getLastStepHaltingNumber(lajur)
                traci.lane.getLastStepVehicleNumber(lajur)
            traci.trafficlight.getPhase("C")
            berangkat += traci.simulation.getDepartedNumber()
            tiba += traci.simulation.getArrivedNumber()
            teleport += traci.simulation.getStartingTeleportNumber()
            tabrakan += traci.simulation.getCollidingVehiclesNumber()
        t_akhir = traci.simulation.getTime()
        di_jaringan = traci.vehicle.getIDCount()
        belum_masuk = len(traci.simulation.getPendingVehicles())
        traci.close()
        hasil["detik_dengan_traci"] = time.perf_counter() - t0
        hasil["statistik_dengan_traci"] = baca_statistik(stat_b)
        # kendaraan dengan depart di langkah terakhir (t_akhir-1, t_akhir] belum sempat dicoba masuk oleh SUMO
        berangkat_rute = [float(v.get("depart")) for v in ET.parse(rute).getroot().iter("vehicle")]
        dicoba = sum(1 for d in berangkat_rute if d <= t_akhir - 1.0)
        hasil["kekekalan_traci"] = {
            "dibangkitkan": n_kendaraan, "dibangkitkan_sampai_langkah_akhir": dicoba,
            "depart_di_langkah_terakhir": n_kendaraan - dicoba, "berangkat": berangkat, "tiba": tiba,
            "di_jaringan": di_jaringan, "belum_masuk": belum_masuk,
            "selisih": dicoba - (tiba + di_jaringan + belum_masuk),
            "teleport": teleport, "tabrakan_langkah": tabrakan, "t_akhir": t_akhir,
        }
        # tundaan berangkat (departDelay) dari tripinfo, ringkas
        tunda = [float(e.get("departDelay", 0)) for e in ET.parse(trip_b).getroot().iter("tripinfo")]
        hasil["tripinfo_selesai"] = len(tunda)
        hasil["departDelay_rata_s"] = sum(tunda) / len(tunda) if tunda else None
    return hasil


def main() -> None:
    p = argparse.ArgumentParser(description="Pengukuran awal SUMO")
    sub = p.add_subparsers(dest="perintah", required=True)
    a = sub.add_parser("arus-jenuh")
    a.add_argument("--arus-kaki", type=float, default=2000.0, help="arus masuk per kaki (kend/jam), harus lewat jenuh")
    a.add_argument("--lama", type=float, default=2700.0)
    a.add_argument("--pemanasan", type=float, default=600.0)
    a.add_argument("--buang-awal", type=float, default=5.0, help="detik awal hijau yang dibuang (hilang awal)")
    a.add_argument("--seed", type=int, default=0)
    a.add_argument("--resolusi", type=float, default=0.8)
    b = sub.add_parser("lama")
    b.add_argument("--kejenuhan", type=float, default=0.9)
    b.add_argument("--arus-jenuh", type=float, default=bp.ARUS_JENUH_KAKI)
    b.add_argument("--seed", type=int, default=0)
    b.add_argument("--resolusi", type=float, default=0.8)
    b.add_argument("--akhir", type=float, default=4200.0)
    b.add_argument("--varian", default="ikut_lampu", choices=("ikut_lampu", "jalan_terus"))
    args = p.parse_args()
    FOLDER_HASIL.mkdir(parents=True, exist_ok=True)
    if args.perintah == "arus-jenuh":
        r = ukur_arus_jenuh(args.arus_kaki, args.lama, args.pemanasan, args.seed, args.resolusi, args.buang_awal)
        out = FOLDER_HASIL / f"arus_jenuh_res{args.resolusi}_s{args.seed}.json"
        out.write_text(json.dumps(r, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"fase dihitung: {r['fase_dihitung']}")
        print(f"arus jenuh per kaki: {r['arus_jenuh_kaki_kend_jam']:.0f} kend/jam = {r['arus_jenuh_kaki_pcu_jam']:.0f} PCU/jam")
        print("per lajur (kend/jam):", [round(x) for x in r["arus_jenuh_per_lajur_kend_jam"]])
        print(f"lepas per jam hijau tampil: {r['lepas_per_jam_hijau_kend']:.0f} kend/jam = {r['lepas_per_jam_hijau_pcu']:.0f} PCU/jam")
        for k, v in r["per_kaki"].items():
            if v["fase"]:
                print(f"  {k}: fase={v['fase']} s={v['arus_jenuh_kend_jam']:.0f} kend/jam {v['arus_jenuh_pcu_jam']:.0f} PCU/jam kelas={v['kelas']}")
        print("tersimpan:", out)
    else:
        r = ukur_lama(args.kejenuhan, args.arus_jenuh, args.seed, args.resolusi, args.akhir, args.varian)
        out = FOLDER_HASIL / f"lama_x{args.kejenuhan}_{args.varian}_res{args.resolusi}_s{args.seed}.json"
        out.write_text(json.dumps(r, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"kendaraan dibangkitkan: {r['kendaraan_dibangkitkan']}; arus/kaki: {[round(v) for v in r['arus_kaki_kend_jam'].values()]}")
        print(f"tanpa TraCI: {r['detik_tanpa_traci']:.1f} s; dengan TraCI: {r['detik_dengan_traci']:.1f} s")
        print("kekekalan (TraCI):", r["kekekalan_traci"])
        print("statistik tanpa TraCI:", {k: r["statistik_tanpa_traci"].get(k) for k in ("vehicles", "teleports", "safety")})
        print(f"tripinfo selesai: {r['tripinfo_selesai']}; departDelay rata: {r['departDelay_rata_s']:.1f} s")
        print("tersimpan:", out)


if __name__ == "__main__":
    main()
