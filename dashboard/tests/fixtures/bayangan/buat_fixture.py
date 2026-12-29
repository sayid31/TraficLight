"""Bangkitkan fixture paritas lampu bayangan TS terhadap Python (`riset/sumo/pembungkus.py` PengendaliLampu,
`riset/sumo/algoritma/max_pressure.py`, `riset/sumo/algoritma/waktu_tetap.py`). Hanya bagian murni, tanpa SUMO.

Jalankan dari root repo (sekali, hasil di-commit; tes bun `tests/bayangan/paritas.test.ts` membandingkan):
    .venv\\Scripts\\python.exe dashboard\\tests\\fixtures\\bayangan\\buat_fixture.py

Masukan sintetis berbenih 1 Hz: tekanan (antrean_persen) per kaki, jalan acak 0-100 dengan nol sesekali (menguji
K20 "hijau kosong") dan seri (nilai dibulatkan ke kelipatan 5). Keluaran per tick: fase, tahap, lama_tahap,
lama_merah (mentah), dan perpindahan (alasan terstruktur).
"""
from __future__ import annotations

import json
import random
import sys
from pathlib import Path

AKAR = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(AKAR / "riset" / "sumo"))

from algoritma import max_pressure, waktu_tetap  # noqa: E402
from pembungkus import Algoritma, PengendaliLampu, ParamLampu  # noqa: E402
from tipe import KAKI, BacaanKaki, BacaanSimpang  # noqa: E402

N = 1800


def deret_tekanan(benih: int, n: int = N) -> list[list[float]]:
    acak = random.Random(benih)
    nilai = [acak.uniform(0, 60) for _ in KAKI]
    hasil = []
    for _ in range(n):
        for i in range(len(KAKI)):
            nilai[i] = min(100.0, max(0.0, nilai[i] + acak.gauss(0, 4)))
            if acak.random() < 0.01:
                nilai[i] = 0.0
        hasil.append([float(round(v / 5) * 5) for v in nilai])
    return hasil


def jalankan(alg: Algoritma, tekanan: list[list[float]], param: ParamLampu) -> dict:
    pg = PengendaliLampu(alg, param)
    tick = []
    for t in range(1, len(tekanan) + 1):
        p = tekanan[t - 1]

        def buat_bacaan(st, p=p, t=t):
            kaki = {
                k: BacaanKaki(k, p[i], p[i], p[i], 0, 0, 0.0, 99.0, st["lama_merah"][k])
                for i, k in enumerate(KAKI)
            }
            return BacaanSimpang(float(t), kaki, st["fase_hijau"], st["tahap"], st["lama_tahap_s"])

        pg.maju(1.0)
        n_log = len(pg.log)
        n_kep = pg.n_keputusan
        pg.langkah(float(t), buat_bacaan)
        pindah = None
        if len(pg.log) > n_log:
            e = pg.log[-1]
            alasan = e.alasan if e.alasan in ("hijau_maks", "merah_maks") else "algoritma"
            pindah = {"kaki": KAKI.index(e.kaki), "lama_hijau": e.lama_hijau_s, "alasan": alasan}
        tick.append({
            "fase": pg.fase,
            "tahap": pg.tahap,
            "lama_tahap": pg.lama_tahap,
            "lama_merah": list(pg.lama_merah),
            "dipanggil": pg.n_keputusan > n_kep,
            "pindah": pindah,
        })
    return {"tick": tick, "n_pindah_alasan": pg.n_pindah_alasan}


def main() -> None:
    keluar = Path(__file__).resolve().parent
    mp_param = max_pressure.param_awal("persen")  # ambang 10, pindah_bila_kosong True
    wt_param = waktu_tetap.param_awal()  # 20 s per kaki
    kasus = [
        ("max-pressure-benih-7", max_pressure, mp_param, ParamLampu(), 7),
        ("max-pressure-benih-11", max_pressure, mp_param, ParamLampu(), 11),
        ("max-pressure-merah-maks-60", max_pressure, mp_param, ParamLampu(merah_maks=60.0), 23),
        ("waktu-tetap", waktu_tetap, wt_param, ParamLampu(), 7),
    ]
    for nama, modul, prm, plampu, benih in kasus:
        tekanan = deret_tekanan(benih)
        alg = Algoritma(nama, modul.putuskan, modul.keadaan_awal(prm), prm)
        hasil = jalankan(alg, tekanan, plampu)
        isi = {
            "nama": nama,
            "algoritma": modul.__name__.split(".")[-1],
            "param_lampu": {
                "hijauMin": plampu.hijau_min,
                "hijauMaks": plampu.hijau_maks,
                "kuning": plampu.kuning,
                "semuaMerah": plampu.semua_merah,
                "intervalKeputusan": plampu.interval_keputusan,
                "merahMaks": plampu.merah_maks,
            },
            "ambang": getattr(prm, "ambang_histeresis", None),
            "rencana": list(getattr(prm, "hijau_s", ())),
            "tekanan": tekanan,
            **hasil,
        }
        (keluar / f"{nama}.json").write_text(json.dumps(isi, separators=(",", ":")), encoding="utf-8")
        print(nama, len(hasil["tick"]), hasil["n_pindah_alasan"])


if __name__ == "__main__":
    main()
