"""Tes logika penghitungan tanpa YOLO (deteksi sintetis)."""
import csv
import json
import os

import numpy as np
import pytest

from yolo_traffic import TrafficCounter, run_pipeline

W = H = 300
# Garis horizontal y=100 dari x=50 sampai x=250; kendaraan "datang" dari atas (y kecil)
LINE = {"name": "L", "a": [50, 100], "b": [250, 100], "from": [150, 20]}


def box_at(x, y):
    """Kotak 20x20 yang titik jangkar bawahnya (x, y)."""
    return (x - 10, y - 20, x + 10, y)


def make(cfg=None, eff_fps=10.0, still_sec=1.5):
    return TrafficCounter(cfg or {"lines": [LINE], "zones": []}, (H, W), eff_fps,
                          {"mobil": 1.0, "motor": 0.25}, still_sec=still_sec)


def totals(c, d):
    return c.summary()["L"][d]


def test_menyilang_dari_kedua_arah():
    c = make()
    c.update([(1, box_at(150, 90), "mobil"), (2, box_at(120, 110), "motor")])
    c.update([(1, box_at(150, 110), "mobil"), (2, box_at(120, 90), "motor")])
    assert totals(c, "masuk")["total"] == 1
    assert totals(c, "masuk")["per_kelas"] == {"mobil": 1}
    assert totals(c, "keluar")["total"] == 1
    assert totals(c, "keluar")["per_kelas"] == {"motor": 1}
    assert totals(c, "keluar")["pcu"] == pytest.approx(0.25)


def test_menyilang_berkali_kali_dihitung_sekali():
    c = make()
    for y in (90, 110, 90, 110, 90):
        c.update([(1, box_at(150, y), "mobil")])
    assert totals(c, "masuk")["total"] == 1
    assert totals(c, "keluar")["total"] == 0


def test_titik_tepat_di_garis_tetap_dihitung():
    c = make()
    for y in (98, 100, 102):  # frame tengah tepat di garis
        c.update([(1, box_at(150, y), "mobil")])
    assert totals(c, "masuk")["total"] == 1
    c = make()
    for y in (98, 100, 98):  # menyentuh garis lalu kembali: bukan menyilang
        c.update([(1, box_at(150, y), "mobil")])
    assert totals(c, "masuk")["total"] == 0


@pytest.mark.parametrize("x", [30, 280])
def test_di_luar_ujung_garis_tidak_dihitung(x):
    c = make()
    c.update([(1, box_at(x, 90), "mobil")])
    c.update([(1, box_at(x, 110), "mobil")])
    assert totals(c, "masuk")["total"] == 0
    assert totals(c, "keluar")["total"] == 0


def test_kendaraan_diam_dihitung_menunggu():
    zone = {"name": "Z", "points": [[0, 150], [299, 150], [299, 299], [0, 299]]}
    c = make({"lines": [], "zones": [zone]}, eff_fps=10.0, still_sec=1.5)  # 15 frame diam
    for i in range(15):
        st = c.update([(1, box_at(100, 200), "mobil"), (2, box_at(20 + 5 * i, 260), "motor")])
        z = st["zones"]["Z"]
        assert z["n"] == 2
        assert z["wait"] == (1 if i == 14 else 0)  # yang bergerak tidak pernah menunggu


def test_okupansi_zona():
    zone = {"name": "Z", "points": [[0, 0], [99, 0], [99, 99], [0, 99]]}  # 100x100 piksel
    c = make({"lines": [], "zones": [zone]})
    half = (0, 0, 49, 99)  # 50x100 piksel = separuh zona
    st = c.update([(1, half, "mobil")])
    assert st["zones"]["Z"]["occ"] == pytest.approx(50.0)
    # Kotak yang bertumpuk tidak dihitung dua kali; kotak di luar zona tidak menambah okupansi
    st = c.update([(1, half, "mobil"), (2, half, "motor"), (3, (200, 200, 250, 250), "mobil")])
    assert st["zones"]["Z"]["occ"] == pytest.approx(50.0)
    assert st["zones"]["Z"]["n"] == 2


def test_kelas_per_id_memakai_suara_terbanyak():
    c = make({"lines": [], "zones": []})
    for cls in ("mobil", "mobil", "motor", "mobil"):
        c.update([(1, box_at(100, 100), cls)])
    c.update([(2, box_at(200, 200), "motor")])
    d = c.detection_summary()
    assert d["id_unik_per_kelas"] == {"mobil": 1, "motor": 1}
    assert d["rata2_deteksi_per_frame"] == {"mobil": 0.6, "motor": 0.4}


def antrean_setup(**opts):
    """Zona x 100..200, y 0..200 dengan garis henti di y=200; kendaraan datang dari atas (y kecil)."""
    line = {"name": "H", "a": [100, 200], "b": [200, 200], "from": [150, 50]}
    zone = {"name": "Z", "garis_henti": "H", "points": [[100, 0], [199, 0], [199, 199], [100, 199]]}
    bg = np.full((H, W, 3), 80, np.uint8)  # jalan abu-abu polos
    c = TrafficCounter({"lines": [line], "zones": [zone]}, (H, W), 10.0, {"mobil": 1.0}, background=bg,
                       queue_opts=dict({"n_strips": 10, "gap_strips": 1}, **opts))
    return c, bg


def test_antrean_dari_garis_henti():
    c, bg = antrean_setup()
    assert c.update([], bg.copy())["zones"]["Z"]["antrean"] == 0.0  # sama dengan latar = kosong
    fr = bg.copy()
    fr[120:200, 100:200] = 220  # "kendaraan" mengisi 80 piksel terdekat ke garis henti = 4 dari 10 pita
    s = c.update([], fr)["zones"]["Z"]
    assert s["antrean"] == pytest.approx(40.0)
    assert s["occ_bg"] == pytest.approx(40.0, abs=1.5)


def test_antrean_celah_kecil_tetap_tersambung_celah_besar_memutus():
    c, bg = antrean_setup()
    fr = bg.copy()
    fr[160:200, 100:200] = 220   # pita 0-1 terisi
    fr[100:140, 100:200] = 220   # pita 2 kosong (celah 1 pita), pita 3-4 terisi
    assert c.update([], fr)["zones"]["Z"]["antrean"] == pytest.approx(50.0)
    fr = bg.copy()
    fr[160:200, 100:200] = 220   # pita 0-1 terisi
    fr[20:80, 100:200] = 220     # celah 2..6 kosong: kendaraan jauh ini bukan bagian antrean
    assert c.update([], fr)["zones"]["Z"]["antrean"] == pytest.approx(20.0)


def test_antrean_tidak_mulai_dari_garis_henti_dianggap_nol():
    c, bg = antrean_setup()
    fr = bg.copy()
    fr[0:100, 100:200] = 220  # hanya separuh jauh yang terisi
    assert c.update([], fr)["zones"]["Z"]["antrean"] == 0.0


def test_antrean_masuk_csv_dan_summary(tmp_path):
    _, bg = antrean_setup()
    line = {"name": "H", "a": [100, 200], "b": [200, 200], "from": [150, 50]}
    zone = {"name": "Z", "garis_henti": "H", "points": [[100, 0], [199, 0], [199, 199], [100, 199]]}
    frames = []
    for i in range(10):
        fr = bg.copy()
        if i >= 5:
            fr[100:200, 100:200] = 220  # separuh zona terisi pada 5 frame terakhir
        frames.append((fr, []))
    summ = run_pipeline(iter(frames), {"lines": [line], "zones": [zone]}, 10.0, (W, H), str(tmp_path),
                        interval=100.0, write_video=False, background=bg,
                        queue_opts={"n_strips": 10, "gap_strips": 1})
    assert summ["antrean"]["Z"] == {"antrean_persen_rata2": 25.0, "antrean_persen_maks": 50.0}
    with open(os.path.join(str(tmp_path), "per_interval.csv"), encoding="utf-8") as fh:
        row = list(csv.DictReader(fh))[-1]
    assert row["Z_antrean_persen_maks"] == "50.0"


def test_antrean_tanpa_latar_tidak_diukur():
    zone = {"name": "Z", "garis_henti": "H", "points": [[100, 0], [199, 0], [199, 199], [100, 199]]}
    c = TrafficCounter({"lines": [], "zones": [zone]}, (H, W), 10.0, {"mobil": 1.0})
    assert "antrean" not in c.update([], np.zeros((H, W, 3), np.uint8))["zones"]["Z"]
    assert "Z_antrean_persen_rata2" not in c.columns()


def test_pipeline_menulis_csv_summary_dan_video(tmp_path):
    frames = [(np.zeros((H, W, 3), np.uint8), [(1, box_at(150, 80 + 2 * i), "mobil")]) for i in range(20)]
    out = str(tmp_path)
    summ = run_pipeline(iter(frames), {"lines": [LINE], "zones": []}, 10.0, (W, H), out, interval=1.0)
    assert summ["garis"]["L"]["masuk"]["total"] == 1
    with open(os.path.join(out, "summary.json"), encoding="utf-8") as fh:
        assert json.load(fh)["garis"]["L"]["masuk"]["total"] == 1
    with open(os.path.join(out, "per_interval.csv"), encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    assert rows and rows[-1]["L_masuk_total"] == "1"
    with open(os.path.join(out, "events.csv"), encoding="utf-8") as fh:
        ev = list(csv.DictReader(fh))
    # y = 80 + 2i melewati garis y=100 di i=11 (y=102), t = 11 / 10 fps
    assert ev == [{"waktu_detik": "1.1", "garis": "L", "arah": "masuk", "track_id": "1", "kelas": "mobil"}]
    assert os.path.getsize(os.path.join(out, "annotated.mp4")) > 0
