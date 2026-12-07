"""Tes logika ekspor_frame.py tanpa ultralytics (data sintetis), termasuk putar balik ke bagi_dataset.py."""
import os
import zipfile

import cv2
import numpy as np
import pytest

import alat_data as ad
import bagi_dataset as bd
import ekspor_frame as ef


@pytest.fixture(scope="module")
def pemb():
    return ad.baca_pembagian()


@pytest.fixture(scope="module")
def kelas():
    return ad.baca_kelas()


# --- Bagian dan penjaga ----------------------------------------------------------------------------------------------
def test_rentang_bagian_dengan_penyangga(pemb):
    assert ef.rentang_bagian(pemb, "latih") == pytest.approx((0.0, 698.6))
    assert ef.rentang_bagian(pemb, "validasi") == pytest.approx((710.6, 874.8))
    assert ef.rentang_bagian(pemb, "uji", durasi=1258.2) == pytest.approx((886.8, 1258.2))


def test_kandidat_frame_di_dalam_rentang_aman(pemb):
    n_video = 37747
    lat = ef.kandidat_frame(pemb, "latih", 2.0, n_video)
    val = ef.kandidat_frame(pemb, "validasi", 2.0, n_video)
    uji = ef.kandidat_frame(pemb, "uji", 2.0, n_video)
    assert lat[0] == 0 and lat[-1] / 30 <= 698.6 + 1e-9 and np.all(np.diff(lat) == 60)
    assert val[0] / 30 >= 710.6 - 1e-9 and val[-1] / 30 <= 874.8 + 1e-9
    assert uji[0] == 26604 and uji[-1] <= 37746
    for i in lat + val + uji:
        assert not ad.langgar_penyangga(i / 30, pemb)
    assert all(ad.bagian_dari_frame(i, pemb) == "uji" for i in uji)
    # Video pendek (klip 60 s): hanya kandidat latih di dalam video
    assert ef.kandidat_frame(pemb, "validasi", 2.0, 1800) == []
    assert ef.kandidat_frame(pemb, "latih", 2.0, 1800)[-1] < 1800


def test_mode_latih_menolak_bagian_uji(pemb):
    assert ef.periksa_mode("latih", None) == ["latih", "validasi"]
    with pytest.raises(ad.BagianUjiError):
        ef.periksa_mode("latih", "latih,uji")
    with pytest.raises(ef.EksporError):
        ef.periksa_mode("uji", None)  # bagian uji harus ditulis eksplisit
    assert ef.periksa_mode("uji", "uji") == ["uji"]
    assert ef.jaga_latih(26244, pemb) == 26244  # 874,8 s: masih boleh
    for idx in (26245, 26424, 30000):  # penyangga sebelum uji dan bagian uji
        with pytest.raises(ad.BagianUjiError):
            ef.jaga_latih(idx, pemb)


# --- Strata dan kuota ------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("q,s", [(0.0, "sepi"), (5.0, "sedang"), (49.9, "sedang"), (50.0, "padat"), (100.0, "padat")])
def test_strata_uji(q, s):
    assert ef.strata_uji(q) == s


def test_strata_latih():
    assert ef.strata_latih(50.0, 0) == "padat"
    assert ef.strata_latih(0.0, 10) == "padat"
    assert ef.strata_latih(45.0, 9) == "sepi_sedang"


def test_kuota_proporsi():
    assert ef.kuota_proporsi(100, {"latih": 0.8, "validasi": 0.2}) == {"latih": 80, "validasi": 20}
    assert ef.kuota_proporsi(80, {"padat": 0.7, "sepi_sedang": 0.3}) == {"padat": 56, "sepi_sedang": 24}
    assert ef.kuota_proporsi(20, {"padat": 0.7, "sepi_sedang": 0.3}) == {"padat": 14, "sepi_sedang": 6}
    assert ef.kuota_proporsi(40, {"sepi": 14, "sedang": 13, "padat": 13}) == {"sepi": 14, "sedang": 13, "padat": 13}
    assert sum(ef.kuota_proporsi(5, {"padat": 0.7, "sepi_sedang": 0.3}).values()) == 5


# --- Pemilihan berjarak ----------------------------------------------------------------------------------------------
def _kandidat(n=300, langkah=2.0, seed=1):
    rng = np.random.default_rng(seed)
    return [{"waktu": i * langkah, "strata": "padat" if rng.random() < 0.6 else "sepi_sedang", "frame": i}
            for i in range(n)]


def test_pilih_berjarak_jarak_minimum_dan_kuota():
    k = _kandidat()
    p = ef.pilih_berjarak(k, {"padat": 35, "sepi_sedang": 15}, 6.0, seed=0)
    w = [c["waktu"] for c in p]
    assert len(p) == 50 and w == sorted(w)
    assert np.diff(w).min() >= 6.0 - 1e-9
    assert sum(c["strata"] == "padat" for c in p) == 35


def test_pilih_berjarak_deterministik_dengan_seed():
    k = _kandidat()
    a = [c["frame"] for c in ef.pilih_berjarak(k, {"padat": 30, "sepi_sedang": 10}, 6.0, seed=0)]
    b = [c["frame"] for c in ef.pilih_berjarak(list(reversed(k)), {"padat": 30, "sepi_sedang": 10}, 6.0, seed=0)]
    c = [c["frame"] for c in ef.pilih_berjarak(k, {"padat": 30, "sepi_sedang": 10}, 6.0, seed=1)]
    assert a == b  # urutan masukan tidak berpengaruh
    assert a != c


def test_pilih_berjarak_kekurangan_strata_diisi_strata_lain():
    k = [{"waktu": float(t), "strata": "padat"} for t in range(0, 300, 2)]
    k += [{"waktu": 301.0, "strata": "sepi"}, {"waktu": 303.0, "strata": "sepi"}]  # 2 s: hanya 1 yang bisa dipakai
    p = ef.pilih_berjarak(k, {"sepi": 5, "padat": 10}, 6.0, seed=0)
    assert len(p) == 15
    assert sum(c["strata"] == "sepi" for c in p) == 1
    p2 = ef.pilih_berjarak(k, {"sepi": 5, "padat": 10}, 6.0, seed=0, isi_kekurangan=False)
    assert len(p2) == 11


def test_pilih_berjarak_kandidat_berkelompok_tetap_penuh():
    # 30 kandidat tiap 2 s (0-58 s): paling banyak 10 frame berjarak 6 s; acak saja biasanya < 10
    k = [{"waktu": float(t), "strata": "sepi"} for t in range(0, 60, 2)]
    k += [{"waktu": float(t), "strata": "padat"} for t in range(100, 400, 2)]
    for seed in range(5):
        p = ef.pilih_berjarak(k, {"sepi": 10, "padat": 10}, 6.0, seed=seed, isi_kekurangan=False)
        assert sum(c["strata"] == "sepi" for c in p) == 10 and len(p) == 20
        assert np.diff([c["waktu"] for c in p]).min() >= 6.0 - 1e-9


def test_pilih_berjarak_menghormati_terpilih_awal():
    k = [{"waktu": float(t), "strata": "a"} for t in range(0, 40, 2)]
    p = ef.pilih_berjarak(k, {"a": 10}, 6.0, seed=0, terpilih_awal=[20.0])
    assert all(abs(c["waktu"] - 20.0) >= 6.0 for c in p)


# --- Pra-label dan format YOLO ---------------------------------------------------------------------------------------
def test_saring_prelabel_pemetaan_dan_titik_bawah(kelas):
    m = np.zeros((100, 200), np.uint8)
    m[50:, :] = 255  # hanya separuh bawah tidak diabu-abukan
    dets = [(3, 0.9, (10, 20, 30, 60)),     # motor, titik bawah (20, 60): masuk
            (2, 0.8, (10, 10, 30, 40)),     # mobil, titik bawah (20, 40): di area abu-abu
            (0, 0.9, (50, 50, 70, 90)),     # orang (COCO 0): tidak dipetakan
            (7, 0.5, (150, 60, 210, 100)),  # truk, titik bawah di tepi gambar: masuk
            (1, 0.3, (80, 55, 90, 70))]     # sepeda -> lainnya
    p = ef.saring_prelabel(dets, kelas, m)
    assert [c for c, *_ in p] == [0, 3, 4]


def test_hitung_motor_di_poligon(kelas):
    poli = [[0, 0], [100, 0], [100, 100], [0, 100]]
    dets = [(3, 0.9, (10, 10, 20, 50)), (3, 0.9, (150, 10, 160, 50)), (2, 0.9, (10, 10, 20, 50))]
    assert ef.hitung_di_poligon(dets, kelas, poli) == 1


def test_kotak_ke_yolo_dan_potong_tepi():
    assert ef.kotak_ke_yolo((100, 50, 300, 150), 1000, 500) == pytest.approx((0.2, 0.2, 0.2, 0.2))
    assert ef.kotak_ke_yolo((-50, 450, 50, 550), 1000, 500) == pytest.approx((0.025, 0.95, 0.05, 0.1))
    assert ef.kotak_ke_yolo((1200, 10, 1300, 20), 1000, 500) is None


def _item(frames, dengan_kotak=True):
    item = []
    for idx in frames:
        ok, jpg = cv2.imencode(".jpg", np.zeros((40, 60, 3), np.uint8))
        lab = ef.baris_label([(0, 0.9, (10, 10, 20, 30)), (1, 0.5, (30, 5, 50, 25))], 60, 40) if dengan_kotak else []
        item.append({"nama": ad.nama_frame(idx, 30), "jpg": jpg.tobytes(), "label": lab})
    return item


def test_paket_latih_putar_balik_ke_bagi_dataset(tmp_path, kelas, pemb):
    # 300 s dan 600 s = latih, 750 s = validasi; satu frame tanpa kotak (label kosong)
    item = _item([9000, 18000, 22500])
    item.append({**_item([12000], dengan_kotak=False)[0]})
    folder = tmp_path / "cvat_latih"
    ef.tulis_paket_cvat(str(folder), item, kelas["nama"], dengan_label=True)
    path_zip = str(tmp_path / "cvat_latih.zip")
    ef.zip_folder(str(folder), path_zip)
    with zipfile.ZipFile(path_zip) as z:
        nama = set(z.namelist())
        assert {"obj.names", "obj.data", "train.txt"} <= nama
        assert "obj_train_data/f009000_t0300.00.txt" in nama and "obj_train_data/f009000_t0300.00.jpg" in nama
        assert z.read("train.txt").decode().splitlines()[0] == "data/obj_train_data/f009000_t0300.00.jpg"
        z.extractall(tmp_path / "unzip")
    # Zip pra-label dianggap "hasil CVAT" lalu dibagi
    r = bd.bagi(str(tmp_path / "unzip"), str(tmp_path / "yolo"), kelas, pemb)
    assert r["latih"]["frame"] == 3 and r["validasi"]["frame"] == 1
    assert r["latih"]["kotak"]["motor"] == 2 and r["validasi"]["kotak"]["mobil"] == 1


def test_paket_uji_tanpa_label_dan_ditolak_bagi_dataset(tmp_path, kelas, pemb):
    folder = tmp_path / "cvat_uji"
    ef.tulis_paket_cvat(str(folder), _item([27000, 30000]), kelas["nama"], dengan_label=False)
    isi = os.listdir(folder / "obj_train_data")
    assert sorted(isi) == ["f027000_t0900.00.jpg", "f030000_t1000.00.jpg"]  # gambar saja
    assert (folder / "obj.names").read_text(encoding="utf-8").split() == kelas["nama"]
    # Bila nanti diberi label (hasil CVAT uji), bagi_dataset menolaknya
    (folder / "obj_train_data" / "f027000_t0900.00.txt").write_text("0 0.5 0.5 0.1 0.1\n", encoding="utf-8")
    with pytest.raises(ad.BagianUjiError):
        bd.bagi(str(folder), str(tmp_path / "yolo"), kelas, pemb)
