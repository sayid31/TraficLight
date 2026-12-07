"""Tes sintetis permintaan (tanpa SUMO)."""
import math

import pytest

import buat_permintaan as bp


def test_komposisi_utama_jumlah_satu_dan_rasio_tetap():
    k = bp.komposisi_bernama("utama")
    assert math.isclose(sum(k.values()), 1.0)
    assert math.isclose(k["motor"], 84.0 / 100.1)
    assert math.isclose(k["mobil"] / k["truk"], 12.0 / 3.6)


def test_komposisi_motor70():
    k = bp.komposisi_bernama("motor70")
    assert math.isclose(sum(k.values()), 1.0)
    assert math.isclose(k["motor"], 0.70)
    # rasio kelas lain tetap seperti data dasar
    assert math.isclose(k["mobil"] / k["bus"], 12.0 / 0.5)


def test_komposisi_tolak_negatif_dan_nol():
    with pytest.raises(ValueError):
        bp.normalisasi_komposisi({"a": -1, "b": 2})
    with pytest.raises(ValueError):
        bp.normalisasi_komposisi({"a": 0})


def test_webster_hitungan_tangan():
    # q = 300, s = 1800 tiap kaki -> y = 1/6, Y = 2/3; L = 4 x 5 = 20
    # C0 = (1,5*20 + 5) / (1 - 2/3) = 35 * 3 = 105 s; hijau efektif 85 s dibagi rata -> 21,25 s
    r = bp.rencana_webster({k: 300.0 for k in "USTB"}, 1800.0)
    assert math.isclose(r["Y"], 2 / 3)
    assert math.isclose(r["L"], 20.0)
    assert math.isclose(r["siklus"], 105.0)
    for g in r["hijau"].values():
        assert math.isclose(g, 21.25)


def test_webster_hijau_sebanding_y():
    # y: U 0,1  T 0,2  S 0,1  B 0,2 -> Y = 0,6; C0 = 35/0,4 = 87,5; efektif 67,5
    r = bp.rencana_webster({"U": 100.0, "T": 200.0, "S": 100.0, "B": 200.0}, 1000.0)
    assert math.isclose(r["siklus"], 87.5)
    assert math.isclose(r["hijau"]["T"], 67.5 * 0.2 / 0.6)
    assert math.isclose(r["hijau"]["T"] / r["hijau"]["U"], 2.0)


def test_webster_batas_hijau_dan_lewat_jenuh():
    r = bp.rencana_webster({k: 50.0 for k in "USTB"}, 1800.0, hijau_min=10.0)
    assert r["dipotong"]
    assert all(g >= 10.0 for g in r["hijau"].values())
    assert math.isclose(r["siklus"], sum(r["hijau"].values()) + r["L"])
    with pytest.raises(ValueError):
        bp.rencana_webster({k: 500.0 for k in "USTB"}, 1800.0)  # Y = 1,11


def test_arus_dari_kejenuhan_konsisten_dengan_webster_split():
    s = 3000.0
    x = 0.9
    arus = bp.arus_dari_kejenuhan(x, s, bp.bobot_skema("simetris"), siklus=120.0, waktu_hilang_fase=5.0)
    # Y = 0,9 * 100/120 = 0,75 -> tiap kaki y = 0,1875 -> q = 562,5
    for q in arus.values():
        assert math.isclose(q, 562.5)
    # dengan hijau efektif sebanding y pada C = 120 (hijau 25 s tiap kaki), x_i = q C / (g s) = X
    for q in arus.values():
        assert math.isclose(q * 120.0 / (25.0 * s), x)


def test_arus_skema_utama2x():
    arus = bp.arus_dari_kejenuhan(0.75, 3000.0, bp.bobot_skema("utama2x"))
    assert math.isclose(arus["T"], 2 * arus["U"])
    assert math.isclose(arus["B"], 2 * arus["S"])
    Y = sum(q / 3000.0 for q in arus.values())
    assert math.isclose(Y, 0.75 * 100 / 120)


def test_kedatangan_seed_sama_hasil_sama_dan_beda_seed_beda():
    k = bp.komposisi_bernama("utama")
    a = bp.bangkitkan_kedatangan(600.0, 3600.0, 7, k)
    b = bp.bangkitkan_kedatangan(600.0, 3600.0, 7, k)
    c = bp.bangkitkan_kedatangan(600.0, 3600.0, 8, k)
    assert a == b
    assert a != c
    assert all(t1 <= t2 for (t1, *_), (t2, *_) in zip(a, a[1:]))


def test_kedatangan_rata_rata_dan_komposisi_mendekati():
    k = bp.komposisi_bernama("utama")
    a = bp.bangkitkan_kedatangan(1000.0, 36000.0, 1, k)  # 10 jam -> harapan 10000
    assert abs(len(a) - 10000) < 4 * math.sqrt(10000)
    porsi_motor = sum(1 for _, kl, _ in a if kl == "motor") / len(a)
    assert abs(porsi_motor - k["motor"]) < 0.02
    porsi_lurus = sum(1 for *_, ar in a if ar == "lurus") / len(a)
    assert abs(porsi_lurus - 0.6) < 0.02


def test_kedatangan_laju_berubah_penipisan():
    k = bp.komposisi_bernama("utama")
    # laju 0 di jam pertama, 2000/jam di jam kedua
    a = bp.bangkitkan_kedatangan(lambda t: 0.0 if t < 3600 else 2000.0, 7200.0, 3, k, laju_maks_per_jam=2000.0)
    assert all(t >= 3600 for t, *_ in a)
    assert abs(len(a) - 2000) < 4 * math.sqrt(2000)
    with pytest.raises(ValueError):
        bp.bangkitkan_kedatangan(lambda t: 500.0, 100.0, 0, k)  # tanpa laju_maks


def test_profil_jam_sibuk_bentuk():
    p = bp.PROFIL_JAM_SIBUK
    nilai = [bp.interpolasi_profil(t, p) for t in range(0, 4201, 60)]
    puncak = max(nilai)
    assert math.isclose(puncak, 1.05)
    assert math.isclose(nilai[0], 0.5) and math.isclose(nilai[-1], 0.5)
    # pemanasan (0-600 s) sepi
    assert all(math.isclose(bp.interpolasi_profil(t, p), 0.5) for t in range(0, 601, 60))
    # naik tidak turun sampai puncak, lalu turun tidak naik
    i_puncak = nilai.index(puncak)
    assert all(a <= b + 1e-12 for a, b in zip(nilai[:i_puncak], nilai[1 : i_puncak + 1]))
    j = len(nilai) - 1 - nilai[::-1].index(puncak)
    assert all(a >= b - 1e-12 for a, b in zip(nilai[j:], nilai[j + 1 :]))
    assert math.isclose(bp.interpolasi_profil(1350, p), 0.775)  # tengah kenaikan 900-1800


def test_bangkitkan_semua_kaki_urut_dan_tujuan():
    k = bp.komposisi_bernama("utama")
    semua = bp.bangkitkan_semua_kaki({"U": 300, "T": 600, "S": 0, "B": 300}, 3600.0, 5, k)
    assert all(a[0] <= b[0] for a, b in zip(semua, semua[1:]))
    assert not any(x[1] == "S" for x in semua)
    assert semua == bp.bangkitkan_semua_kaki({"U": 300, "T": 600, "S": 0, "B": 300}, 3600.0, 5, k)
    # lalu lintas kiri: dari Utara belok kiri ke Timur, kanan ke Barat
    assert bp.tujuan_belok("U", "kiri") == "T"
    assert bp.tujuan_belok("U", "kanan") == "B"
    assert bp.tujuan_belok("B", "kiri") == "U"
    assert bp.tujuan_belok("T", "lurus") == "B"
