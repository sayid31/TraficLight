"""Uji SUMO singkat pembungkus + sensor (bukan eksperimen).

Algoritma uji `pindah_tiap_hijau_min` hanya untuk menguji pembungkus: selalu minta pindah, jadi tiap hijau = hijau min.
BUKAN pengganti algoritma sungguhan (sumo/algoritma/). Pilihan --algoritma <nama> memakai sumo/algoritma bila ada.

Contoh:
    .\\.venv\\Scripts\\python.exe sumo\\uji_singkat.py --akhir 900
    .\\.venv\\Scripts\\python.exe sumo\\uji_singkat.py --akhir 900 --galat --p-motor 0.33 --derau 20
    # tonton algoritma di sumo-gui (hasil berlabel ..._gui; jendela tetap terbuka di akhir, tutup untuk ringkasan):
    .\\.venv\\Scripts\\python.exe sumo\\uji_singkat.py --gui --jeda 100 --algoritma hibrida --akhir 1800 --seed 100
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import buat_permintaan as bp  # noqa: E402
from pembungkus import Algoritma, JendelaDitutup, ParamLampu, algoritma_dari_modul, jalankan  # noqa: E402
from sensor import ModelGalat  # noqa: E402
from sumo_umum import FOLDER_RUTE, FOLDER_SUMO  # noqa: E402
from tipe import Aksi  # noqa: E402


def pindah_tiap_hijau_min(bacaan, keadaan, param):
    """Algoritma UJI: selalu pindah saat dipanggil (= tiap hijau min)."""
    return Aksi(True, "uji"), (keadaan or 0) + 1


ALGORITMA_UJI = Algoritma("uji_pindah_tiap_hijau_min", pindah_tiap_hijau_min, 0, None)


def buat_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Uji singkat pembungkus TraCI + sensor")
    p.add_argument("--akhir", type=float, default=900.0)
    p.add_argument("--pemanasan", type=float, default=600.0)
    p.add_argument("--kejenuhan", type=float, default=0.9)
    p.add_argument("--seed", type=int, default=0, help="seed permintaan dan SUMO")
    p.add_argument("--zona", choices=("kamera", "ideal"), default="kamera")
    p.add_argument("--varian", choices=("ikut_lampu", "jalan_terus"), default="ikut_lampu")
    p.add_argument("--algoritma", default="uji", help="'uji' atau nama di sumo/algoritma (waktu_tetap, ...)")
    p.add_argument("--galat", action="store_true", help="pakai model galat sensor")
    p.add_argument("--p-motor", type=float, default=0.33)
    p.add_argument("--tau", type=float, default=10.0)
    p.add_argument("--derau", type=float, default=20.0, help="simpangan baku derau antrean, %% zona")
    p.add_argument("--seed-galat", type=int, default=0)
    p.add_argument("--label", default=None)
    p.add_argument("--gui", action="store_true", help="tonton di sumo-gui (label hasil diberi akhiran _gui)")
    p.add_argument("--jeda", type=float, default=100.0,
                   help="jeda antar-langkah sumo-gui dalam ms (bawaan 100; 0 = secepatnya); hanya dengan --gui")
    return p


def buat_label(a: argparse.Namespace) -> str:
    """Label hasil; dengan --gui diberi akhiran _gui agar tidak menimpa hasil tanpa layar."""
    label = a.label or (f"{a.algoritma}_x{a.kejenuhan}_{a.zona}_{'galat' if a.galat else 'ideal'}"
                        f"_s{a.seed}_{a.akhir:.0f}s")
    if a.gui and not label.endswith("_gui"):
        label += "_gui"
    return label


def main() -> None:
    p = buat_parser()
    a = p.parse_args()
    if a.jeda < 0:
        p.error("--jeda harus >= 0")

    rute =FOLDER_RUTE / f"permintaan_x{a.kejenuhan:.2f}_simetris_utama_s{a.seed}.rou.xml"
    if not rute.exists():
        bp.buat(kejenuhan=a.kejenuhan, seed=a.seed, out=rute)
    if a.algoritma == "uji":
        alg = ALGORITMA_UJI
    else:
        from algoritma import ALGORITMA

        alg = algoritma_dari_modul(ALGORITMA[a.algoritma])
    galat = None
    if a.galat:
        galat = ModelGalat(p_kelas={"motor": a.p_motor, "mobil": 1.0, "bus": 1.0, "truk": 1.0}, tau_s=a.tau,
                           derau_persen=a.derau, seed=a.seed_galat)
    label = buat_label(a)
    try:
        r = jalankan(alg, rute, label, varian=a.varian, akhir=a.akhir, pemanasan=a.pemanasan, seed_sumo=a.seed,
                     jenis_zona=a.zona, galat=galat, param_lampu=ParamLampu(),
                     folder_hasil=FOLDER_SUMO / "hasil" / "uji_pembungkus", gui=a.gui, jeda_ms=a.jeda)
    except JendelaDitutup as e:
        print(f"{label}: {e}")
        sys.exit(1)
    m, k, l = r["metrik"], r["kekekalan"], r["lampu"]
    print(f"{label}: {r['detik_nyata']} s nyata")
    print(f"  tundaan rata {m['tundaan_rata_s']:.1f} s, tunggu p95 {m['tunggu_p95_s']:.1f} s, "
          f"antrean terpanjang {m['antrean_terpanjang_m']:.0f} m, lolos {m['lolos_per_jam']:.0f} kend/jam, "
          f"dinilai {m['kendaraan_dinilai']}")
    print(f"  teleport {m['teleport']}, tabrakan {m['tabrakan_statistik']}, kekekalan selisih {k['selisih']} "
          f"(tiba {k['tiba']}, di jaringan {k['di_jaringan']}, belum masuk {k['belum_masuk']})")
    print(f"  perpindahan {l['perpindahan']}, alasan {l['pindah_per_alasan']}, merah terlama {l['merah_terlama_teramati_s']:.0f} s")
    print(f"  diagnosa sensor: {r['diagnosa_sensor']['selisih_antrean_rata_m']} | rasio keluar {r['diagnosa_sensor']['rasio_keluar_sensor']}")


if __name__ == "__main__":
    main()
