"""Tes sintetis D2 (17 Nov 2026): isi zona SUMO setara QueueMeter kamera (asset/yolo_traffic.py), tanpa SUMO.

Aturan acuan QueueMeter ditulis ulang kecil di sini (tidak mengimpor asset/ maupun ultralytics): zona 1 dimensi
dipecah piksel 1 cm, label pita = min(n - 1, floor(d / span * n)), fraksi pita = piksel terisi / piksel pita, lalu
loop measure() apa adanya (pita terisi -> k = i + 1, celah 0; kosong -> celah + 1, berhenti bila celah > gap_strips).
"""
import math
import random

import pytest

from sensor import (
    ISI_CELAH_M,
    ISI_PITA_M,
    KendaraanZona,
    ModelGalat,
    Sensor,
    jumlah_pita_isi,
    pita_isi,
    rantai_isi,
)

PANJANG = {"motor": 2.0, "mobil": 4.5, "bus": 12.0, "truk": 8.0}


def kz(vid, jarak, kelas="mobil", panjang=None, v=0.0, lajur=0):
    return KendaraanZona(vid, kelas, jarak, PANJANG[kelas] if panjang is None else panjang, v, lajur)


def queuemeter_acuan(kendaraan, zona_cm=3000, n_strips=20, gap_strips=2, strip_thresh=0.3):
    """k (pita antrean) menurut QueueMeter.measure untuk satu lajur; posisi dibulatkan ke piksel 1 cm."""
    fg = [False] * zona_cm
    for k in kendaraan:
        a = int(round(k.jarak_m * 100))
        b = int(round((k.jarak_m + k.panjang_m) * 100))
        for j in range(max(0, a), min(zona_cm, b)):
            fg[j] = True
    span = (zona_cm - 0.5) / 100.0  # d piksel terjauh (titik tengah)
    isi = [0] * n_strips
    jumlah = [0] * n_strips
    for j in range(zona_cm):
        d = (j + 0.5) / 100.0
        lab = min(n_strips - 1, int(d / span * n_strips))
        jumlah[lab] += 1
        isi[lab] += fg[j]
    frac = [isi[i] / max(1, jumlah[i]) for i in range(n_strips)]
    k, gap = 0, 0
    for i, f in enumerate(frac):
        if f >= strip_thresh:
            k, gap = i + 1, 0
        else:
            gap += 1
            if gap > gap_strips:
                break
    return k


def test_bawaan_setara_queuemeter_zona_kamera_30m():
    assert (ISI_PITA_M, ISI_CELAH_M) == (1.5, 3.0)  # 30 m / 20 pita; gap_strips 2 x 1,5 m
    assert jumlah_pita_isi(30.0) == 20
    assert jumlah_pita_isi(200.0) == 133  # panjang pita sama (1,504 m), celah tetap 2 pita
    s = Sensor(30.0)
    assert s.n_pita_isi == 20 and Sensor(200.0).n_pita_isi == 133
    assert Sensor(30.0, isi_pita_m=0.0).n_pita_isi is None


def test_pita_isi_sama_dengan_queuemeter_deretan_acak():
    rng = random.Random(17)
    beda = 0
    for kasus in range(300):
        daftar = []
        jarak = rng.choice([0, 0, 50, 150, 300, 450]) / 100.0  # kadang pita depan kosong
        while jarak < 34.0:
            kelas = rng.choices(list(PANJANG), weights=[84, 12, 1, 3])[0]
            daftar.append(kz(f"k{len(daftar)}", jarak, kelas, v=rng.choice([0.0, 0.5, 4.0, 12.0])))
            jarak += PANJANG[kelas] + rng.choice([0, 5, 25, 50, 100, 150, 200, 300, 450, 600, 900]) / 100.0
        k, n = pita_isi([daftar], 30.0)
        assert n == 20
        beda += k != queuemeter_acuan(daftar)
    assert beda == 0


def test_celah_tepat_di_batas():
    a = kz("a", 0.0, panjang=3.0)  # pita 0-1
    # pita 2-3 kosong (2 pita = batas celah) -> masih bersambung; 3 pita kosong -> putus
    assert pita_isi([[a, kz("b", 6.0, panjang=1.5)]], 30.0) == (5, 20)
    assert pita_isi([[a, kz("b", 7.5, panjang=1.5)]], 30.0) == (2, 20)
    # pita terisi bila tertutup >= 0,3 bagian (0,45 m dari 1,5 m)
    assert pita_isi([[a, kz("b", 6.0 + 1.05, panjang=0.45)]], 30.0) == (5, 20)
    assert pita_isi([[a, kz("b", 6.0 + 1.06, panjang=0.44)]], 30.0) == (2, 20)
    for daftar in ([a, kz("b", 6.0, panjang=1.5)], [a, kz("b", 7.5, panjang=1.5)]):
        assert pita_isi([daftar], 30.0)[0] == queuemeter_acuan(daftar)


def test_pita_pertama_boleh_kosong_sama_seperti_celah():
    # kendaraan pertama mulai 3,0 m (pita 0-1 kosong) -> dihitung; mulai 4,5 m (pita 0-2 kosong) -> isi 0
    assert pita_isi([[kz("a", 3.0)]], 30.0) == (5, 20)
    assert pita_isi([[kz("a", 4.5)]], 30.0) == (0, 20)
    for daftar in ([kz("a", 3.0)], [kz("a", 4.5)]):
        assert pita_isi([daftar], 30.0)[0] == queuemeter_acuan(daftar)


def test_kendaraan_bergerak_tetap_dihitung():
    diam = [kz(str(i), i * 5.0, v=0.0) for i in range(4)]
    jalan = [kz(str(i), i * 5.0, v=12.0) for i in range(4)]
    assert pita_isi([diam], 30.0) == pita_isi([jalan], 30.0) == (13, 20)  # ujung 19,5 m
    s = Sensor(30.0)
    s.perbarui(1.0, 1.0, {"U": jalan}, {})
    b = s.bacaan_kaki("U")
    assert b.antrean_persen == 0.0 and math.isclose(b.isi_zona_persen, 65.0) and math.isclose(b.isi_zona_meter, 19.5)


def test_mentok_100_persen():
    rapat = [kz(str(i), i * 5.0, v=8.0) for i in range(10)]  # sampai 49,5 m, zona 30 m
    assert pita_isi([rapat], 30.0) == (20, 20)
    s = Sensor(30.0)
    s.perbarui(1.0, 1.0, {"U": rapat}, {})
    assert s.bacaan_kaki("U").isi_zona_persen == 100.0 and s.bacaan_kaki("U").isi_zona_meter == 30.0
    s = Sensor(200.0)
    s.perbarui(1.0, 1.0, {"U": [kz(str(i), i * 5.0, v=8.0) for i in range(45)]}, {})
    assert math.isclose(s.bacaan_kaki("U").isi_zona_persen, 100.0)


def test_lajur_digabung_per_pita_bukan_dijumlah():
    # lajur 0 mengisi pita 0-3, lajur 1 pita 4-7: kamera melihat satu zona -> bersambung 8 pita
    l0 = [kz("a", 0.0, panjang=6.0, lajur=0)]
    l1 = [kz("b", 6.0, panjang=6.0, lajur=1)]
    assert pita_isi([l0, l1], 30.0) == (8, 20)
    # tiap lajur menutup 0,3 m dari pita yang sama (0,2 bagian): tidak dijumlah -> pita tidak terisi
    assert pita_isi([[kz("a", 0.0, panjang=0.3)], [kz("b", 0.6, panjang=0.3, lajur=1)]], 30.0) == (0, 20)
    # kendaraan tumpang tindih di satu lajur (sublane) tidak dihitung dua kali
    assert pita_isi([[kz("a", 0.0, panjang=0.3), kz("b", 0.0, panjang=0.3)]], 30.0) == (0, 20)
    s = Sensor(30.0)
    s.perbarui(1.0, 1.0, {"U": l0 + l1}, {})
    assert math.isclose(s.bacaan_kaki("U").isi_zona_meter, 12.0)


def test_definisi_lama_bisa_dipakai_lagi():
    rng = random.Random(3)
    for _ in range(100):
        lajur = []
        for l in (0, 1):
            jarak, isi = rng.uniform(0.0, 12.0), []
            while jarak < 40.0:
                isi.append(kz(f"{l}-{len(isi)}", jarak, rng.choice(["motor", "mobil"]), v=rng.uniform(0, 12), lajur=l))
                jarak += isi[-1].panjang_m + rng.uniform(0.0, 14.0)
            lajur.append(isi)
        s = Sensor(30.0, isi_celah_m=10.0, isi_pita_m=0.0)
        s.perbarui(1.0, 1.0, {"U": lajur[0] + lajur[1]}, {})
        harap = max(rantai_isi(isi, 30.0, 10.0) for isi in lajur)
        assert math.isclose(s.bacaan_kaki("U").isi_zona_meter, harap)


def test_definisi_baru_lebih_rendah_saat_arus_renggang():
    # kendaraan bergerak berjarak 6 m (celah > 3 m, < 10 m): lama menyambung semua, baru hanya kendaraan pertama
    renggang = [kz(str(i), i * 10.5, v=10.0) for i in range(3)]
    lama = Sensor(30.0, isi_celah_m=10.0, isi_pita_m=0.0)
    baru = Sensor(30.0)
    for s in (lama, baru):
        s.perbarui(1.0, 1.0, {"U": renggang}, {})
    assert math.isclose(lama.bacaan_kaki("U").isi_zona_meter, 25.5)
    assert math.isclose(baru.bacaan_kaki("U").isi_zona_meter, 4.5)


def test_galat_tanpa_derau_tidak_mengubah_isi_pita_zona_ideal():
    daftar = {"U": [kz(str(i), i * 5.0, v=3.0) for i in range(12)]}  # 59,5 m
    ideal, galat = Sensor(200.0), Sensor(200.0, ModelGalat(seed=1))
    for s in (ideal, galat):
        s.perbarui(1.0, 1.0, daftar, {})
    assert math.isclose(galat.bacaan_kaki("U").isi_zona_persen, ideal.bacaan_kaki("U").isi_zona_persen)
    k = round(ideal.bacaan_kaki("U").isi_zona_persen * 133 / 100)
    assert k == 40 and math.isclose(ideal.bacaan_kaki("U").isi_zona_persen, 100.0 * 40 / 133)


def test_parameter_salah_ditolak():
    with pytest.raises(ValueError):
        Sensor(30.0, isi_celah_m=-1.0)
    with pytest.raises(ValueError):
        jumlah_pita_isi(math.inf)
