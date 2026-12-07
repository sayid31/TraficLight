"""Tes logika banding_detektor.py (target C) dengan data sintetis, tanpa ultralytics/transformers/rfdetr."""
import csv
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import alat_data as ad  # noqa: E402
import banding_detektor as bd  # noqa: E402

NAMA = ["motor", "mobil", "bus", "truk", "lainnya"]
KELAS = {"nama": NAMA, "coco": {1: "lainnya", 2: "mobil", 3: "motor", 5: "bus", 7: "truk"}}
PEMB = {"fps": 30.0, "jumlah_frame": 37747, "penyangga": 6.0,
        "bagian": [("latih", 0.0, 704.6), ("validasi", 704.6, 880.8), ("uji", 880.8, 1258.2)]}
KOTAK = [(0, 0), (100, 0), (100, 100), (0, 100)]


def test_pakai_kelas_yaml_asli():
    k = ad.baca_kelas()
    assert k["nama"] == NAMA
    for nama_coco, id80 in bd.COCO80_DARI_NAMA.items():
        assert ad.kelas_dari_coco(k, id80) is not None, nama_coco


# --- pemetaan kelas ---------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("nama,id80", [("car", 2), ("motorcycle", 3), ("bus", 5), ("truck", 7), ("bicycle", 1),
                                       ("Motorcycle ", 3), ("motorbike", 3), ("person", None), ("train", None)])
def test_coco80_dari_nama(nama, id80):
    assert bd.coco80_dari_nama(nama) == id80


def test_pemetaan_ke_kelas_mvp():
    dets = [(bd.coco80_dari_nama(n), 0.5, (40, 10, 60, 50)) for n in
            ["motorcycle", "motorcycle", "car", "bus", "truck", "bicycle", "person"]]
    assert bd.hitung_per_kelas(dets, KELAS, KOTAK) == {"motor": 2, "mobil": 1, "bus": 1, "truk": 1, "lainnya": 1}


# --- titik tengah bawah di/luar zona ----------------------------------------------------------------------------------
def test_titik_tengah_bawah_di_dalam_dan_di_luar():
    dets = [
        (3, 0.9, (40, 10, 60, 50)),     # titik (50, 50): di dalam
        (3, 0.9, (40, 80, 60, 130)),    # titik (50, 130): di luar walau kotak menjorok ke dalam
        (3, 0.9, (90, -50, 130, 20)),   # titik (110, 20): di luar (kanan)
        (2, 0.9, (-20, 60, 20, 100)),   # titik (0, 100): tepat di sudut -> ikut
        (2, 0.9, (80, 50, 120, 99)),    # titik (100, 99): tepat di tepi kanan -> ikut
    ]
    assert bd.hitung_per_kelas(dets, KELAS, KOTAK) == {"motor": 1, "mobil": 2, "bus": 0, "truk": 0, "lainnya": 0}


def test_poligon_miring_seperti_zona_antrean():
    zona = [[892, 340], [901, 165], [989, 170], [1062, 366]]
    di_dalam = (3, 0.5, (950, 250, 970, 300))   # titik (960, 300)
    di_luar = (3, 0.5, (870, 250, 890, 300))    # titik (880, 300): kiri zona
    assert bd.hitung_per_kelas([di_dalam, di_luar], KELAS, zona)["motor"] == 1


def test_petakan_balik_potongan():
    # kotak di gambar potongan (x0=10, y0=20) yang diperbesar 3x
    d = bd.petakan_balik([(3, 0.4, (30, 60, 90, 150))], 3.0, 10, 20)
    assert d == [(3, 0.4, (20.0, 40.0, 40.0, 70.0))]


def test_kotak_potongan_dipotong_ke_gambar():
    assert bd.kotak_potongan([[892, 340], [901, 165], [989, 170], [1062, 366]], 40, 1280, 574) == \
        (852, 125, 1103, 407)
    assert bd.kotak_potongan([[5, 5], [20, 30]], 40, 50, 60) == (0, 0, 50, 60)


# --- ubin dan penggabungan --------------------------------------------------------------------------------------------
def test_ubin_menutup_gambar_dan_tumpang():
    t = bd.ubin(1280, 574, 320, 0.2)
    assert all(x1 - x0 == 320 and y1 - y0 == 320 for x0, y0, x1, y1 in t)
    assert max(x1 for _, _, x1, _ in t) == 1280 and max(y1 for _, _, _, y1 in t) == 574
    xs = sorted({x0 for x0, _, _, _ in t})
    assert xs == [0, 256, 512, 768, 960]
    assert sorted({y0 for _, y0, _, _ in t}) == [0, 254]
    assert len(t) == 10


def test_ubin_gambar_lebih_kecil_dari_ubin():
    assert bd.ubin(200, 100, 320, 0.2) == [(0, 0, 200, 100)]
    with pytest.raises(ValueError):
        bd.ubin(100, 100, 50, 1.0)


def test_tumpang_iou_dan_ios():
    a, b = (0, 0, 10, 10), (5, 0, 15, 10)
    assert bd.tumpang_kotak(a, b, "iou") == pytest.approx(50 / 150)
    assert bd.tumpang_kotak(a, b, "ios") == pytest.approx(0.5)
    kecil = (2, 2, 4, 4)  # seluruhnya di dalam a
    assert bd.tumpang_kotak(a, kecil, "ios") == pytest.approx(1.0)
    assert bd.tumpang_kotak(a, (20, 20, 30, 30), "iou") == 0.0


def test_gabung_nms_kotak_ubin():
    # kotak sama dari dua ubin yang bertumpang (sedikit bergeser) -> satu; kotak terpotong tepi ubin (di dalam kotak
    # utuh) dibuang dengan IoS; kelas lain di tempat yang sama dipertahankan; kotak jauh tetap.
    dets = [
        (3, 0.60, (100, 100, 120, 140)),
        (3, 0.80, (101, 100, 121, 141)),
        (3, 0.30, (110, 100, 121, 141)),   # potongan separuh kanan kotak di atas
        (2, 0.50, (100, 100, 120, 140)),   # kelas lain
        (3, 0.20, (300, 300, 320, 340)),
    ]
    hasil = bd.gabung_nms(dets, ambang=0.5, metrik="ios", per_kelas=True)
    assert [(c, s) for c, s, _ in hasil] == [(3, 0.80), (2, 0.50), (3, 0.20)]
    tanpa_kelas = bd.gabung_nms(dets, ambang=0.5, metrik="ios", per_kelas=False)
    assert [(c, s) for c, s, _ in tanpa_kelas] == [(3, 0.80), (3, 0.20)]


def test_gabung_nms_ambang_tepat_tidak_dibuang():
    dets = [(3, 0.9, (0, 0, 10, 10)), (3, 0.8, (5, 0, 15, 10))]  # IoS tepat 0,5
    assert len(bd.gabung_nms(dets, ambang=0.5, metrik="ios")) == 2


# --- metrik -----------------------------------------------------------------------------------------------------------
def test_metrik_hitungan_tangan():
    # deteksi 3, 5, 0 ; sebenarnya 5, 5, 2 -> selisih -2, 0, -2
    mae, bias, wape = bd.metrik([3, 5, 0], [5, 5, 2])
    assert mae == pytest.approx(4 / 3)
    assert bias == pytest.approx(-4 / 3)
    assert wape == pytest.approx(100 * 4 / 12)


def test_metrik_lebih_hitung_bias_positif():
    mae, bias, wape = bd.metrik([4, 1], [2, 3])  # selisih +2, -2
    assert (mae, bias, wape) == (pytest.approx(2.0), pytest.approx(0.0), pytest.approx(80.0))


def test_metrik_wape_saat_sebenarnya_nol():
    mae, bias, wape = bd.metrik([1, 0], [0, 0])
    assert mae == pytest.approx(0.5) and bias == pytest.approx(0.5) and wape is None
    assert bd.metrik([0, 0], [0, 0]) == (0.0, 0.0, None)


def test_metrik_panjang_beda_ditolak():
    with pytest.raises(ValueError):
        bd.metrik([1], [1, 2])


# --- kunci jawaban ----------------------------------------------------------------------------------------------------
def _tulis_kunci(path, baris):
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=bd.KOLOM_KUNCI)
        w.writeheader()
        for r in baris:
            w.writerow(r)


def _baris(file, frame, **v):
    r = {"file": file, "frame": frame, "waktu_detik": f"{frame / 30:.2f}", "catatan": ""}
    r.update({k: v.get(k, "") for k in NAMA})
    return r


def test_kunci_kosong_ditolak(tmp_path):
    p = tmp_path / "kunci.csv"
    _tulis_kunci(p, [_baris("a.jpg", 21318), _baris("b.jpg", 21738)])
    with pytest.raises(bd.KunciError, match="kosong"):
        bd.baca_kunci(p, NAMA, PEMB)


def test_kunci_sebagian_ditolak(tmp_path):
    p = tmp_path / "kunci.csv"
    _tulis_kunci(p, [_baris("a.jpg", 21318, motor=3, mobil=1, bus=0, truk=0, lainnya=0),
                     _baris("b.jpg", 21738, motor=5)])
    with pytest.raises(bd.KunciError, match="sebagian"):
        bd.baca_kunci(p, NAMA, PEMB)


def test_kunci_baris_kosong_hanya_dengan_izin(tmp_path):
    p = tmp_path / "kunci.csv"
    _tulis_kunci(p, [_baris("a.jpg", 21318, motor=3, mobil=1, bus=0, truk=0, lainnya=0), _baris("b.jpg", 21738)])
    with pytest.raises(bd.KunciError, match="belum diisi"):
        bd.baca_kunci(p, NAMA, PEMB)
    k = bd.baca_kunci(p, NAMA, PEMB, izinkan_sebagian=True)
    assert k == {"a.jpg": {"motor": 3, "mobil": 1, "bus": 0, "truk": 0, "lainnya": 0}}


def test_kunci_nilai_tidak_sah_ditolak(tmp_path):
    p = tmp_path / "kunci.csv"
    _tulis_kunci(p, [_baris("a.jpg", 21318, motor=-1, mobil=1, bus=0, truk=0, lainnya=0)])
    with pytest.raises(bd.KunciError):
        bd.baca_kunci(p, NAMA, PEMB)


def test_kunci_frame_uji_ditolak(tmp_path):
    p = tmp_path / "kunci.csv"
    _tulis_kunci(p, [_baris("u.jpg", 27000, motor=1, mobil=0, bus=0, truk=0, lainnya=0)])  # 900 s
    with pytest.raises(ad.BagianUjiError):
        bd.baca_kunci(p, NAMA, PEMB)
    _tulis_kunci(p, [_baris("p.jpg", 26300, motor=1, mobil=0, bus=0, truk=0, lainnya=0)])  # 876,7 s: penyangga
    with pytest.raises(ad.BagianUjiError):
        bd.baca_kunci(p, NAMA, PEMB)


# --- penjaga bagian uji pada daftar frame -----------------------------------------------------------------------------
def _tulis_daftar(path, baris):
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["nama", "frame", "waktu_detik", "bagian", "strata", "skor_kepadatan", "antrean_persen",
                    "jumlah_prelabel"])
        for nama, frame, bagian in baris:
            w.writerow([nama, frame, f"{frame / 30:.2f}", bagian, "padat", 0, 100.0, 10])


def test_frame_validasi_hanya_validasi(tmp_path):
    p = tmp_path / "daftar.csv"
    _tulis_daftar(p, [("l.jpg", 60, "latih"), ("v.jpg", 21318, "validasi"), ("w.jpg", 26118, "validasi")])
    f = bd.frame_validasi(p, PEMB)
    assert [x["nama"] for x in f] == ["v.jpg", "w.jpg"]
    assert f[0]["waktu"] == pytest.approx(710.6)


def test_frame_validasi_menolak_bagian_uji(tmp_path):
    p = tmp_path / "daftar.csv"
    _tulis_daftar(p, [("v.jpg", 21318, "validasi"), ("u.jpg", 27000, "validasi")])
    with pytest.raises(ad.BagianUjiError):
        bd.frame_validasi(p, PEMB)


def test_frame_validasi_menolak_bagian_salah(tmp_path):
    p = tmp_path / "daftar.csv"
    _tulis_daftar(p, [("x.jpg", 60, "validasi")])
    with pytest.raises(ValueError):
        bd.frame_validasi(p, PEMB)


def test_frame_validasi_data_asli_aman():
    f = bd.frame_validasi(bd.FRAME_CSV, ad.baca_pembagian())
    assert len(f) == 20
    assert all(710.6 - 1e-6 <= x["waktu"] <= 874.8 for x in f)


# --- evaluasi dan ringkasan -------------------------------------------------------------------------------------------
def _det(file, model, conf, **v):
    r = {"file": file, "model": model, "varian": "utuh", "conf": conf, "ms_per_frame": 10}
    r.update({k: v.get(k, 0) for k in NAMA})
    r["total"] = sum(r[k] for k in NAMA)
    return r


def test_evaluasi_hitungan_tangan():
    kunci = {"a.jpg": {"motor": 5, "mobil": 1, "bus": 0, "truk": 0, "lainnya": 0},
             "b.jpg": {"motor": 3, "mobil": 0, "bus": 0, "truk": 0, "lainnya": 0}}
    det = [_det("a.jpg", "m", 0.1, motor=2, mobil=1, truk=1), _det("b.jpg", "m", 0.1, motor=3),
           _det("c.jpg", "m", 0.1, motor=9)]  # c.jpg tidak ada di kunci -> diabaikan
    hasil = {r["kelas"]: r for r in bd.evaluasi(det, kunci, NAMA)}
    m = hasil["motor"]
    assert (m["jumlah_sebenarnya"], m["jumlah_deteksi"], m["mae"], m["selisih_rata2"], m["wape_persen"]) == \
        (8, 5, 1.5, -1.5, 37.5)
    t = hasil["truk"]
    assert t["jumlah_sebenarnya"] == 0 and t["wape_persen"] == "" and "tak terdefinisi" in t["catatan"]
    assert t["selisih_rata2"] == 0.5
    tot = hasil["total"]  # sebenarnya 6 dan 3, deteksi 4 dan 3
    assert (tot["mae"], tot["selisih_rata2"], tot["wape_persen"]) == (1.0, -1.0, round(100 * 2 / 9, 1))


def test_evaluasi_deteksi_hilang_ditolak():
    kunci = {"a.jpg": dict.fromkeys(NAMA, 0), "b.jpg": dict.fromkeys(NAMA, 0)}
    with pytest.raises(bd.KunciError):
        bd.evaluasi([_det("a.jpg", "m", 0.1)], kunci, NAMA)


def test_ringkas_rata_rata():
    det = [_det("a.jpg", "m", 0.1, motor=2, mobil=1), _det("b.jpg", "m", 0.1, motor=4),
           _det("a.jpg", "m", 0.25, motor=1)]
    meta = {"m|utuh": {"lisensi": "AGPL-3.0", "versi_paket": "x 1"}}
    r = {b["conf"]: b for b in bd.ringkas(det, NAMA, meta)}
    assert r["0.1"]["rata2_motor"] == 3.0 and r["0.1"]["rata2_total"] == 3.5 and r["0.1"]["n_frame"] == 2
    assert r["0.25"]["rata2_motor"] == 1.0 and r["0.1"]["lisensi"] == "AGPL-3.0"
