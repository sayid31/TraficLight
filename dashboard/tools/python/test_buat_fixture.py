"""Tes ringan fungsi tulis/pembantu `buat_fixture.py` (tanpa YOLO, tanpa video; tidak menyentuh `riset/asset/`).

Jalankan dari root proyek:
  .venv\\Scripts\\python.exe -m pytest dashboard\\tools\\python -q -p no:cacheprovider
"""
import json
import os
import sys
from collections import defaultdict

import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import buat_fixture as bf  # noqa: E402


def test_indeks_terpilih_merata_tanpa_duplikat():
    idx = bf.indeks_terpilih(600)
    assert len(idx) == bf.JUMLAH_FRAME_MENTAH
    assert idx[0] == 0 and idx[-1] == 599
    assert idx == sorted(set(idx))
    assert bf.indeks_terpilih(5) == [0, 1, 2, 3, 4]
    assert bf.indeks_terpilih(0) == []


def test_jsonl_bolak_balik_float_tepat(tmp_path):
    baris = [{"i": 0, "dets": [[1, 0.1 + 0.2, 1e-7, 123456.789, 3.0, "mobil"]]}, {"i": 1, "dets": []}]
    p = str(tmp_path / "x.jsonl")
    assert bf.tulis_jsonl(p, baris) == 2
    assert bf.baca_jsonl(p) == baris  # repr float Python bolak-balik tepat


def test_tulis_biner(tmp_path):
    arr = np.arange(24, dtype=np.uint8).reshape(2, 4, 3)[:, ::-1, :]  # tampilan tidak kontigu
    p = str(tmp_path / "a.bin")
    assert bf.tulis_biner(p, arr) == 24
    assert np.fromfile(p, np.uint8).tolist() == np.ascontiguousarray(arr).ravel().tolist()


def test_ringkas_total_dapat_di_json():
    class C:
        totals = {"L": {"masuk": defaultdict(int, {"mobil": 2}), "keluar": defaultdict(int)}}

    assert json.loads(json.dumps(bf.ringkas_total(C))) == {"L": {"masuk": {"mobil": 2}, "keluar": {}}}


def test_poligon_acak_deterministik_dan_dalam_gambar():
    a = bf.poligon_acak(5, 100, 80, seed=3, dalam=True)
    assert a == bf.poligon_acak(5, 100, 80, seed=3, dalam=True)
    assert all(0 <= x < 100 and 0 <= y < 80 for p in a for x, y in p)


def test_tulis_mask_uji(tmp_path):
    cfg = {"zones": [{"name": "Z", "points": [[2, 2], [20, 2], [20, 20], [2, 20]]}]}
    n = bf.tulis_mask_uji(str(tmp_path), cfg, 64, 48)
    assert n == 1 + 4 + 12
    info = json.load(open(tmp_path / "mask_uji.json", encoding="utf-8"))
    assert info["daftar"][0]["piksel"] == 19 * 19  # persegi 2..20 inklusif
    m = np.fromfile(tmp_path / info["daftar"][0]["berkas"], np.uint8)
    assert m.size == 64 * 48 and int(np.count_nonzero(m)) == 19 * 19
