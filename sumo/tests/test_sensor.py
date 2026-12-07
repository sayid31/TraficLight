"""Tes sintetis lapisan sensor (tanpa SUMO)."""
import math
import random

import pytest

from sensor import (
    KendaraanZona,
    ModelGalat,
    RantaiDeteksi,
    Sensor,
    bulatkan_pita,
    hitung_antrean,
    peluang_transisi,
    rantai_isi,
)
from tipe import KAKI, BacaanKaki, BacaanSimpang

PCU = {"motor": 0.25, "mobil": 1.0, "bus": 1.2, "truk": 1.3}


def kz(vid, jarak, kelas="mobil", panjang=4.5, v=0.0, lajur=0):
    return KendaraanZona(vid, kelas, jarak, panjang, v, lajur)


# ---------------------------------------------------------------- rantai Markov
@pytest.mark.parametrize("p,tau", [(0.33, 10.0), (0.8, 10.0), (0.5, 4.0), (0.95, 5.0)])
def test_peluang_transisi_stasioner_tepat_p(p, tau):
    hilang, kembali = peluang_transisi(p, tau, 1.0)
    assert 0 <= hilang <= 1 and 0 <= kembali <= 1
    assert math.isclose(kembali / (hilang + kembali), p)


def test_peluang_transisi_ujung():
    assert peluang_transisi(1.0, 10.0) == (0.0, 1.0)
    assert peluang_transisi(0.0, 10.0) == (1.0, 0.0)
    with pytest.raises(ValueError):
        peluang_transisi(1.2, 10.0)


def _episode(p, tau, n=200_000, seed=1):
    r = RantaiDeteksi(random.Random(seed))
    jejak = [r.perbarui("v", p, tau, 1.0) for _ in range(n)]
    episode = {True: [], False: []}
    lama, kini = 1, jejak[0]
    for s in jejak[1:]:
        if s == kini:
            lama += 1
        else:
            episode[kini].append(lama)
            lama, kini = 1, s
    return jejak, episode


def test_rantai_peluang_rata_rata_dan_lama_episode():
    p, tau = 0.33, 10.0
    jejak, ep = _episode(p, tau)
    assert abs(sum(jejak) / len(jejak) - p) < 0.02
    semua = ep[True] + ep[False]
    assert abs(sum(semua) / len(semua) - tau) / tau < 0.08  # rata-rata lama episode ~ tau
    assert abs(sum(ep[True]) / len(ep[True]) - 2 * tau * p) / (2 * tau * p) < 0.1
    assert abs(sum(ep[False]) / len(ep[False]) - 2 * tau * (1 - p)) / (2 * tau * (1 - p)) < 0.1


def test_rantai_berkorelasi_bukan_acak_per_langkah():
    jejak, _ = _episode(0.5, 10.0, n=50_000)
    sama = sum(1 for a, b in zip(jejak, jejak[1:]) if a == b) / (len(jejak) - 1)
    assert sama > 0.85  # acak per langkah dengan p = 0,5 akan memberi ~0,5


def test_rantai_lupakan_kendaraan():
    r = RantaiDeteksi(random.Random(0))
    for v in "abc":
        r.perbarui(v, 0.5, 10.0, 1.0)
    r.simpan_hanya({"a"})
    assert set(r.keadaan) == {"a"}


# ---------------------------------------------------------------- antrean
def test_antrean_rantai_kendaraan_berhenti_dan_celah():
    isi = [kz("a", 0.5), kz("b", 7.0), kz("c", 13.5, "motor", 2.0),
           kz("d", 40.0)]  # d terpisah > 10 m dari ujung c (15,5 m)
    meter, pcu, n = hitung_antrean(isi, 200.0, PCU)
    assert math.isclose(meter, 15.5)
    assert math.isclose(pcu, 2.25) and n == 3


def test_antrean_abaikan_kendaraan_bergerak_dan_mulai_dari_berhenti_terdekat():
    isi = [kz("a", 0.5, v=8.0), kz("b", 6.0, v=0.2), kz("c", 12.0, v=0.0)]
    meter, _, n = hitung_antrean(isi, 200.0, PCU)
    assert math.isclose(meter, 16.5) and n == 2


def test_antrean_mentok_di_zona():
    isi = [kz(str(i), i * 6.5) for i in range(20)]  # 130 m antrean
    meter, _, n = hitung_antrean(isi, 30.0, PCU)
    assert math.isclose(meter, 30.0)
    assert n == 5  # hanya bagian depan di dalam zona (0, 6,5, 13, 19,5, 26)
    assert hitung_antrean([], 30.0, PCU) == (0.0, 0.0, 0)


def test_antrean_motor_berdampingan():
    isi = [kz("m1", 0.3, "motor", 2.0), kz("m2", 0.4, "motor", 2.0, lajur=0), kz("m3", 2.8, "motor", 2.0)]
    meter, pcu, n = hitung_antrean(isi, 30.0, PCU)
    assert math.isclose(meter, 4.8) and n == 3 and math.isclose(pcu, 0.75)


# ---------------------------------------------------------------- pita
@pytest.mark.parametrize("masuk,keluar", [
    (0.0, 0.0), (1.0, 0.0), (1.5, 5.0), (4.9, 5.0), (6.0, 5.0), (6.5, 10.0), (99.0, 100.0), (100.0, 100.0),
    (130.0, 100.0), (-3.0, 0.0),
])
def test_bulatkan_pita_seperti_queuemeter(masuk, keluar):
    assert math.isclose(bulatkan_pita(masuk, 20, 0.3), keluar)


# ---------------------------------------------------------------- Sensor
def _langkah(sensor, t, zona=None, e1=None):
    sensor.perbarui(t, 1.0, zona or {}, e1 or {})


def test_sensor_ideal_antrean_persen_dan_meter():
    s = Sensor(30.0)
    _langkah(s, 1, {"U": [kz("a", 0.5), kz("b", 7.0, lajur=1), kz("c", 7.5)]})
    b = s.bacaan_kaki("U")
    assert isinstance(b, BacaanKaki)
    assert math.isclose(b.antrean_meter, 12.0)  # maks antar-lajur: lajur 0 = 0,5..12,0
    assert math.isclose(b.antrean_persen, 40.0)
    assert math.isclose(b.antrean_pcu, 3.0)  # PCU dijumlah antar-lajur
    _langkah(s, 2, {"U": [kz(str(i), i * 6.5) for i in range(10)]})
    assert math.isclose(s.bacaan_kaki("U").antrean_persen, 100.0)


def test_sensor_keluar_saat_meninggalkan_e1_dan_celah():
    s = Sensor(30.0)
    _langkah(s, 1, {"T": [kz("a", 0.0)]}, {"T": {"a"}})  # a berhenti di garis henti, menutupi E1
    assert s.bacaan_kaki("T").keluar_langkah == 0 and s.bacaan_kaki("T").celah_s == 0.0
    _langkah(s, 2, {"T": [kz("a", 0.0)]}, {"T": {"a"}})
    assert s.bacaan_kaki("T").keluar_total == 0
    _langkah(s, 3, {}, {})  # a lewat
    b = s.bacaan_kaki("T")
    assert b.keluar_langkah == 1 and b.keluar_total == 1 and b.celah_s == 1.0
    _langkah(s, 4)
    _langkah(s, 5)
    b = s.bacaan_kaki("T")
    assert b.keluar_langkah == 0 and b.keluar_total == 1 and b.celah_s == 3.0


def test_sensor_kedatangan_sama_dengan_perubahan_antrean_plus_keluar():
    s = Sensor(200.0, jendela_kedatangan_s=60.0)
    rng = random.Random(3)
    di_zona: list[str] = []
    datang_waktu = []
    n = 0
    for t in range(1, 301):
        if rng.random() < 0.3:  # kedatangan
            di_zona.append(f"v{n}")
            datang_waktu.append(t)
            n += 1
        e1 = set()
        if t % 4 == 0 and di_zona:  # satu kendaraan di E1 lalu keluar langkah berikutnya
            e1 = {di_zona.pop(0)}
        zona = [kz(v, 10.0 + i * 6.5, v=0.0) for i, v in enumerate(di_zona)] + [kz(x, 0.0, v=5.0) for x in e1]
        _langkah(s, t, {"B": zona}, {"B": e1})
        if t >= 120:
            # kebenaran: kendaraan datang dalam (t-60, t]
            benar = sum(1 for d in datang_waktu if t - 60 < d <= t)
            assert math.isclose(s.bacaan_kaki("B").kedatangan_per_menit, benar, abs_tol=1e-9)


def test_sensor_bacaan_simpang_kontrak():
    s = Sensor(30.0)
    _langkah(s, 5)
    b = s.bacaan(2, "hijau", 12.0, {"U": 40.0, "T": 35.0, "S": 0.0, "B": 50.0})
    assert isinstance(b, BacaanSimpang)
    assert b.waktu == 5 and b.fase_hijau == 2 and b.tahap == "hijau" and b.lama_tahap_s == 12.0
    assert tuple(b.kaki) == KAKI
    assert b.kaki["B"].lama_merah_s == 50.0 and b.kaki["S"].lama_merah_s == 0.0


def _alir_kendaraan(sensor, kaki_kelas, langkah=4000, seed=0):
    """Tiap kaki: satu kendaraan baru tiap 2 s, 6 s di zona, 1 s di E1, lalu keluar."""
    hidup = {k: [] for k in kaki_kelas}  # (id, kelas, umur)
    n = 0
    for t in range(1, langkah + 1):
        zona, e1, kelas_e1 = {}, {}, {}
        for kaki, kelas_list in kaki_kelas.items():
            if t % 2 == 0:
                kelas = kelas_list[(t // 2) % len(kelas_list)]
                hidup[kaki].append((f"{kaki}{n}", kelas, 0))
                n += 1
            hidup[kaki] = [(v, c, u + 1) for v, c, u in hidup[kaki] if u + 1 <= 7]
            zona[kaki] = [kz(v, max(0.0, 30.0 - 5 * u), c, 2.0, 5.0) for v, c, u in hidup[kaki]]
            e1[kaki] = {v for v, c, u in hidup[kaki] if u == 7}
        sensor.perbarui(float(t), 1.0, zona, e1, kelas_e1)
    return n


def test_sensor_galat_peluang_deteksi_keluar_mendekati_p_dan_bias_per_kaki():
    g = ModelGalat(p_kelas={"motor": 0.6, "mobil": 1.0, "bus": 1.0, "truk": 1.0},
                   p_motor_per_kaki={"U": 0.33, "T": 1.0}, tau_s=5.0, seed=11)
    s = Sensor(30.0, g)
    _alir_kendaraan(s, {"U": ["motor"], "T": ["motor"], "S": ["motor"], "B": ["mobil"]}, langkah=6000)
    total = 3000 - 4  # kendaraan yang sudah keluar (kira-kira)
    assert abs(s.kk["U"].keluar_total / total - 0.33) < 0.05
    assert s.kk["T"].keluar_total >= total - 1
    assert abs(s.kk["S"].keluar_total / total - 0.6) < 0.05
    assert s.kk["B"].keluar_total >= total - 1  # mobil p = 1


def test_sensor_galat_seed_sama_hasil_sama_seed_beda_beda():
    def jalan(seed):
        g = ModelGalat(p_kelas={"motor": 0.5, "mobil": 1.0, "bus": 1.0, "truk": 1.0}, derau_persen=20.0, seed=seed)
        s = Sensor(30.0, g)
        jejak = []
        for t in range(1, 200):
            s.perbarui(float(t), 1.0, {"U": [kz(f"m{i}", i * 2.5, "motor", 2.0) for i in range(5)]},
                       {"U": {f"x{t}"}})
            jejak.append((s.kk["U"].antrean_persen, s.kk["U"].keluar_total))
        return jejak

    assert jalan(1) == jalan(1)
    assert jalan(1) != jalan(2)


def test_sensor_galat_derau_mentok_dan_pita():
    g = ModelGalat(derau_persen=40.0, n_pita=20, seed=4)
    s = Sensor(30.0, g)
    nilai = []
    for t in range(1, 2001):
        s.perbarui(float(t), 1.0, {"U": [kz("a", 0.5), kz("b", 7.0)]}, {})  # benar 12 m = 40%
        b = s.bacaan_kaki("U")
        nilai.append(b.antrean_persen)
        assert 0.0 <= b.antrean_persen <= 100.0
        assert math.isclose(b.antrean_persen % 5.0, 0.0, abs_tol=1e-9) or math.isclose(b.antrean_persen % 5.0, 5.0)
        assert math.isclose(b.antrean_meter, b.antrean_persen / 100 * 30.0)
    assert 0.0 in nilai and 100.0 in nilai  # mentok di kedua ujung
    assert abs(sum(nilai) / len(nilai) - 40.0) < 5.0


def test_sensor_galat_tanpa_derau_hanya_pita():
    s = Sensor(30.0, ModelGalat(seed=0))
    s.perbarui(1.0, 1.0, {"U": [kz("a", 0.5, panjang=4.5)]}, {})  # 5 m = 16,7 % = 3,33 pita; sisa 0,33 >= 0,3
    assert math.isclose(s.bacaan_kaki("U").antrean_persen, 20.0)
    s.perbarui(2.0, 1.0, {"U": [kz("a", 0.0, panjang=4.0)]}, {})  # 13,3 % = 2,67 pita -> 15 %
    assert math.isclose(s.bacaan_kaki("U").antrean_persen, 15.0)


def test_sensor_derau_ar1_berkorelasi():
    g = ModelGalat(derau_persen=10.0, tau_derau_s=30.0, n_pita=None, seed=2)
    s = Sensor(100.0, g)
    nilai = []
    for t in range(1, 5001):
        s.perbarui(float(t), 1.0, {"U": [kz("a", 0.0, panjang=45.0)]}, {})  # benar 45 %
        nilai.append(s.bacaan_kaki("U").antrean_persen - 45.0)
    beda = sum(abs(a - b) for a, b in zip(nilai, nilai[1:])) / (len(nilai) - 1)
    assert beda < 4.0  # derau bebas sigma 10 -> rata-rata |selisih| ~ 11
    sd = math.sqrt(sum(x * x for x in nilai) / len(nilai))
    assert 7.0 < sd < 13.0


def test_antrean_dari_deteksi():
    g = ModelGalat(p_kelas={"motor": 0.0, "mobil": 1.0, "bus": 1.0, "truk": 1.0}, n_pita=None,
                   antrean_dari_deteksi=True)
    s = Sensor(30.0, g)
    s.perbarui(1.0, 1.0, {"U": [kz("m", 0.5, "motor", 2.0), kz("c", 3.0)]}, {})
    assert math.isclose(s.bacaan_kaki("U").antrean_meter, 7.5)
    assert math.isclose(s.bacaan_kaki("U").antrean_pcu, 1.0)  # motor tak terdeteksi tidak dihitung
    g2 = ModelGalat(p_kelas={"motor": 0.0, "mobil": 0.0, "bus": 0.0, "truk": 0.0}, n_pita=None)
    s2 = Sensor(30.0, g2)
    s2.perbarui(1.0, 1.0, {"U": [kz("m", 0.5, "motor", 2.0), kz("c", 3.0)]}, {})
    assert math.isclose(s2.bacaan_kaki("U").antrean_meter, 7.5)  # bawaan: antrean dari piksel, bukan deteksi
    assert s2.bacaan_kaki("U").antrean_pcu == 0.0


# ---------------------------------------------------------------- isi zona (K23 c)
def test_rantai_isi_hitung_kendaraan_bergerak_mulai_dari_garis_henti():
    # a bergerak di 1 m, b berhenti di 7 m, c bergerak di 14 m (celah 2,5 m dari ujung b), d terpisah > 10 m
    isi = [kz("a", 1.0, v=8.0), kz("b", 7.0, v=0.0), kz("c", 14.0, v=6.0), kz("d", 40.0, v=6.0)]
    assert math.isclose(rantai_isi(isi, 200.0), 18.5)
    meter, _, _ = hitung_antrean(isi, 200.0, PCU)
    assert math.isclose(meter, 11.5)  # antrean hanya kendaraan berhenti (b), dihitung dari garis henti
    # kendaraan pertama > 10 m dari garis henti: isi 0 (seperti QueueMeter, pita dekat garis henti kosong)
    assert rantai_isi([kz("x", 12.0, v=5.0)], 200.0) == 0.0
    assert rantai_isi([], 30.0) == 0.0


def test_rantai_isi_mentok_di_zona():
    isi = [kz(str(i), i * 6.5, v=10.0) for i in range(20)]  # 130 m kendaraan bergerak rapat
    assert math.isclose(rantai_isi(isi, 30.0), 30.0)


def test_sensor_ideal_isi_zona_persen_dan_meter():
    s = Sensor(30.0, isi_celah_m=10.0, isi_pita_m=0.0)  # definisi lama (16 Nov 2026)
    # lajur 0: semua bergerak (antrean 0, isi 0,5..18,5 m); lajur 1: satu berhenti di 0 m (antrean 4,5 m)
    zona = [kz("a", 0.5, v=9.0), kz("b", 7.0, v=9.0), kz("c", 14.0, v=9.0), kz("d", 0.0, v=0.0, lajur=1)]
    _langkah(s, 1, {"U": zona})
    b = s.bacaan_kaki("U")
    assert math.isclose(b.antrean_meter, 4.5)
    assert math.isclose(b.isi_zona_meter, 18.5)  # maks antar-lajur
    assert math.isclose(b.isi_zona_persen, 100.0 * 18.5 / 30.0)
    # bawaan baru (D2, pita 1,5 m, celah 3 m): pita digabung antar-lajur -> 13 pita = 19,5 m (lihat tes D2)
    s2 = Sensor(30.0)
    _langkah(s2, 1, {"U": zona})
    assert math.isclose(s2.bacaan_kaki("U").isi_zona_meter, 19.5)
    assert math.isclose(s2.bacaan_kaki("U").isi_zona_persen, 65.0)
    _langkah(s, 2, {"U": [kz(str(i), i * 6.5, v=10.0) for i in range(10)]})
    b = s.bacaan_kaki("U")
    assert math.isclose(b.isi_zona_persen, 100.0) and b.antrean_persen == 0.0  # mentok 100 %, semua bergerak
    assert s.bacaan_kaki("T").isi_zona_persen == 0.0


def test_bacaan_kaki_lama_tanpa_isi_zona_tetap_sah():
    b = BacaanKaki("U", 10.0, 3.0, 1.0, 0, 0, 0.0, 99.0, 0.0)
    assert b.isi_zona_persen == 0.0 and b.isi_zona_meter == 0.0


def test_sensor_galat_isi_zona_pita_derau_dan_deteksi():
    # pita tanpa derau: 5 m bergerak = 16,7 % -> 20 %
    s = Sensor(30.0, ModelGalat(seed=0))
    s.perbarui(1.0, 1.0, {"U": [kz("a", 0.5, panjang=4.5, v=7.0)]}, {})
    assert math.isclose(s.bacaan_kaki("U").isi_zona_persen, 20.0)
    assert math.isclose(s.bacaan_kaki("U").isi_zona_meter, 6.0)
    # derau: tetap 0..100, kelipatan pita, mentok di kedua ujung
    s = Sensor(30.0, ModelGalat(derau_persen=40.0, n_pita=20, seed=4))
    nilai = []
    for t in range(1, 1001):
        s.perbarui(float(t), 1.0, {"U": [kz("a", 0.5, v=5.0), kz("b", 7.0, v=5.0)]}, {})  # isi benar 40 %
        v = s.bacaan_kaki("U").isi_zona_persen
        nilai.append(v)
        assert 0.0 <= v <= 100.0
        assert math.isclose(v % 5.0, 0.0, abs_tol=1e-9) or math.isclose(v % 5.0, 5.0)
    assert 0.0 in nilai and 100.0 in nilai and abs(sum(nilai) / len(nilai) - 40.0) < 6.0
    # antrean_dari_deteksi: motor tak terdeteksi tidak ikut isi; bawaan (piksel) ikut
    zona = {"U": [kz("m", 0.5, "motor", 2.0, v=5.0), kz("c", 3.0, v=5.0)]}
    p0 = {"motor": 0.0, "mobil": 1.0, "bus": 1.0, "truk": 1.0}
    lama = {"isi_celah_m": 10.0, "isi_pita_m": 0.0}
    s = Sensor(30.0, ModelGalat(p_kelas=p0, n_pita=None, antrean_dari_deteksi=True), **lama)
    s.perbarui(1.0, 1.0, zona, {})
    assert math.isclose(s.bacaan_kaki("U").isi_zona_meter, 7.5)  # c saja (3,0..7,5 m), mulai <= 10 m
    s = Sensor(30.0, ModelGalat(p_kelas={k: 0.0 for k in p0}, n_pita=None), **lama)
    s.perbarui(1.0, 1.0, zona, {})
    assert math.isclose(s.bacaan_kaki("U").isi_zona_meter, 7.5)
    # bawaan baru (pita): c saja menutup 3,0..7,5 m = pita 2..4, pita 0-1 kosong (celah 2 pita boleh) -> 5 pita
    s = Sensor(30.0, ModelGalat(p_kelas=p0, n_pita=None, antrean_dari_deteksi=True))
    s.perbarui(1.0, 1.0, zona, {})
    assert math.isclose(s.bacaan_kaki("U").isi_zona_meter, 7.5)
    assert math.isclose(s.bacaan_kaki("U").isi_zona_persen, 25.0)


def test_derau_isi_zona_tidak_mengubah_urutan_acak_derau_antrean():
    # aliran acak isi zona terpisah: antrean % dengan galat sama seperti bila derau isi zona tidak diambil
    def jejak(dengan_isi):
        s = Sensor(30.0, ModelGalat(derau_persen=20.0, seed=7))
        if not dengan_isi:
            asli = s._derau_dan_pita
            s._derau_dan_pita = lambda kk, persen, dt, isi=False: persen if isi else asli(kk, persen, dt)
        hasil = []
        for t in range(1, 300):
            s.perbarui(float(t), 1.0, {"U": [kz("a", 0.5), kz("b", 7.0, v=3.0)]}, {})
            hasil.append(s.bacaan_kaki("U").antrean_persen)
        return hasil

    assert jejak(True) == jejak(False)
