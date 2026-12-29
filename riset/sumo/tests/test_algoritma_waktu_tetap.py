"""Tes waktu tetap (Webster) dan teraktuasi, sintetis tanpa SUMO."""
import math

import pytest

from algoritma import teraktuasi, waktu_tetap as wt
from bantu_algoritma import bacaan


def test_bulatkan_kelipatan_5_setengah_ke_atas():
    assert wt.bulatkan(22.5) == 25.0
    assert wt.bulatkan(17.5) == 20.0
    assert wt.bulatkan(17.4) == 15.0
    assert wt.bulatkan(18.333) == 20.0


def test_rencana_kejenuhan_sedang_hitungan_tangan():
    # X = 0,75: Y = 0,75 x 100/120 = 0,625; L = 20; C0 = (30 + 5)/0,375 = 93,33 s
    # hijau efektif 73,33 dibagi rata -> 18,33 s -> dibulatkan 20 s; siklus 4 x 20 + 20 = 100 s
    p = wt.rencana_dari_kejenuhan(0.75)
    assert math.isclose(p.Y, 0.625)
    assert math.isclose(p.siklus_webster_s, 35 / 0.375)
    assert all(math.isclose(m, (35 / 0.375 - 20) / 4) for m in p.hijau_mentah_s)
    assert p.hijau_s == (20.0, 20.0, 20.0, 20.0)
    assert math.isclose(p.siklus_s, 100.0)
    assert all(math.isclose(d, 20 - 55 / 3) for d in p.pembulatan_s)
    assert p == wt.param_awal()  # bawaan = permintaan sedang 0,75 (asumsi)


def test_rencana_kejenuhan_09_tepat_30():
    # X = 0,9: Y = 0,75; C0 = 35/0,25 = 140; hijau (140 - 20)/4 = 30 s, tanpa pembulatan
    p = wt.rencana_dari_kejenuhan(0.9)
    assert p.hijau_s == (30.0, 30.0, 30.0, 30.0)
    assert math.isclose(p.siklus_s, 140.0)


def test_rencana_dari_y_tidak_rata():
    # y U 0,1 T 0,2 S 0,1 B 0,2 -> Y 0,6; C0 87,5; efektif 67,5 -> U 11,25 (-> 10), T 22,5 (-> 25)
    p = wt.rencana_dari_y({"U": 0.1, "T": 0.2, "S": 0.1, "B": 0.2})
    assert p.hijau_mentah_s == pytest.approx((11.25, 22.5, 11.25, 22.5))
    assert p.hijau_s == (10.0, 25.0, 10.0, 25.0)
    assert math.isclose(p.siklus_s, 90.0)


def test_rencana_potong_hijau_maks_dan_min():
    # y U 0,5 lainnya 0,1 -> Y 0,8; C0 175; efektif 155 -> U 96,9 (dipotong 60), lain 19,375 (-> 20)
    p = wt.rencana_dari_y({"U": 0.5, "T": 0.1, "S": 0.1, "B": 0.1})
    assert p.hijau_s == (60.0, 20.0, 20.0, 20.0)
    p2 = wt.rencana_dari_y({"U": 0.01, "T": 0.01, "S": 0.01, "B": 0.01})
    assert p2.hijau_s == (10.0, 10.0, 10.0, 10.0)


def test_rencana_utama2x_dan_lewat_jenuh():
    p = wt.rencana_dari_kejenuhan(0.75, "utama2x")
    assert math.isclose(p.hijau_mentah_s[1] / p.hijau_mentah_s[0], 2.0)
    with pytest.raises(ValueError):
        wt.rencana_dari_kejenuhan(1.3)  # Y = 1,08: Webster tidak berlaku


def test_putuskan_pindah_saat_rencana_tercapai():
    p = wt.Param(hijau_s=(20.0, 30.0, 15.0, 25.0))
    for lama, harap in ((10, False), (15, False), (20, True), (25, True)):
        aksi, k = wt.putuskan(bacaan(100 + lama, 0, lama), None, p)
        assert aksi.pindah is harap and k is None
    assert not wt.putuskan(bacaan(0, 1, 25), None, p)[0].pindah
    assert wt.putuskan(bacaan(0, 1, 30), None, p)[0].pindah
    assert wt.putuskan(bacaan(0, 2, 15), None, p)[0].pindah


def test_putuskan_menolak_bukan_hijau():
    p = wt.Param(hijau_s=(20.0,) * 4)
    with pytest.raises(ValueError):
        wt.putuskan(bacaan(0, 0, 1, tahap="kuning"), None, p)
    with pytest.raises(ValueError):
        wt.putuskan(bacaan(0, 4, 20), None, p)


# ------------------------------------------------------------------ teraktuasi
def test_teraktuasi_perpanjang_selama_celah_kurang_3():
    p = teraktuasi.param_awal()
    for celah, harap in ((0.0, False), (1.5, False), (2.99, False), (3.0, True), (8.0, True)):
        aksi, _ = teraktuasi.putuskan(bacaan(50, 1, 15, celah={"T": celah}), None, p)
        assert aksi.pindah is harap, celah


def test_teraktuasi_hanya_membaca_kaki_hijau():
    p = teraktuasi.param_awal()
    # kaki hijau S celahnya panjang, kaki lain baru dilintasi kendaraan: tetap pindah
    aksi, _ = teraktuasi.putuskan(bacaan(50, 2, 15, celah=(0.0, 0.0, 5.0, 0.0)), None, p)
    assert aksi.pindah


def test_teraktuasi_urutan_panggilan():
    # celah tiap keputusan: 1, 2, 0.5, 4 -> diperpanjang 3x lalu pindah pada keputusan ke-4 (hijau 25 s)
    p = teraktuasi.param_awal()
    hasil = []
    for n, celah in enumerate((1.0, 2.0, 0.5, 4.0)):
        lama = 10 + 5 * n
        hasil.append(teraktuasi.putuskan(bacaan(lama, 0, lama, celah={"U": celah}), None, p)[0].pindah)
    assert hasil == [False, False, False, True]
