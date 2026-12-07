"""Tes sintetis penegakan batas lampu oleh pembungkus (tanpa TraCI) dan pembangkit detektor."""
import math

import pytest

from buat_detektor import id_e1, id_e2, lajur_masuk, teks_detektor
from pembungkus import (
    Algoritma,
    ParamLampu,
    PengendaliLampu,
    baca_kaki_asal,
    kaki_dari_rute,
    metrik_per_kaki,
    persentil,
    ringkas_keadilan,
    ringkas_tundaan,
)
from tipe import KAKI, Aksi, BacaanSimpang


def bacaan_kosong(st):
    return BacaanSimpang(waktu=0.0, kaki={}, fase_hijau=st["fase_hijau"], tahap=st["tahap"],
                         lama_tahap_s=st["lama_tahap_s"])


def simulasikan(putuskan, n=1200, param=ParamLampu()):
    """Jalankan pengendali n langkah 1 s. Kembalikan (pengendali, jejak (tahap, fase, indeks_tls) per langkah, panggilan)."""
    panggilan = []

    def bungkus(bacaan, keadaan, prm):
        panggilan.append(bacaan)
        return putuskan(bacaan, keadaan, prm)

    pg = PengendaliLampu(Algoritma("tes", bungkus, None, None), param)
    jejak = [(pg.tahap, pg.fase, pg.indeks_tls())]
    merah_teramati = []
    for t in range(1, n + 1):
        pg.maju(1.0)
        merah_teramati.append(max(pg.status()["lama_merah"].values()))
        pg.langkah(float(t), bacaan_kosong)
        jejak.append((pg.tahap, pg.fase, pg.indeks_tls()))
    return pg, jejak, panggilan, merah_teramati


def blok(jejak):
    """Pecah jejak tampilan (tahap, fase) menjadi blok berurutan (tahap, fase, lama)."""
    hasil = []
    for tahap, fase, _ in jejak[:-1]:  # entri ke-i = sinyal yang tampil selama langkah i+1
        if hasil and hasil[-1][0] == tahap and hasil[-1][1] == fase:
            hasil[-1][2] += 1
        else:
            hasil.append([tahap, fase, 1])
    return hasil[:-1]  # blok terakhir mungkin terpotong


def selalu(bacaan, keadaan, prm):
    return Aksi(True, "uji"), keadaan


def tidak_pernah(bacaan, keadaan, prm):
    return Aksi(False), keadaan


def test_selalu_pindah_hijau_sama_dengan_hijau_min_dan_urutan_tetap():
    pg, jejak, panggilan, _ = simulasikan(selalu, 600)
    b = blok(jejak)
    for tahap, fase, lama in b:
        assert lama == {"hijau": 10, "kuning": 3, "semua_merah": 2}[tahap]
    # urutan tahap dan fase: hijau U, kuning U, semua-merah U, hijau T, ...
    for (t1, f1, _), (t2, f2, _) in zip(b, b[1:]):
        if t1 == "hijau":
            assert (t2, f2) == ("kuning", f1)
        elif t1 == "kuning":
            assert (t2, f2) == ("semua_merah", f1)
        else:
            assert (t2, f2) == ("hijau", (f1 + 1) % 4)
    assert all(pg.log[i].kaki == KAKI[i % 4] for i in range(len(pg.log)))
    assert pg.n_pindah_alasan == {"algoritma": len(pg.log)}
    assert all(e.alasan == "uji" for e in pg.log)
    assert len(pg.log) == 600 // 15


def test_indeks_tls_sesuai_12_fase_jaringan():
    _, jejak, _, _ = simulasikan(selalu, 200)
    for tahap, fase, idx in jejak:
        assert idx == 3 * fase + {"hijau": 0, "kuning": 1, "semua_merah": 2}[tahap]
    urutan = []
    for _, _, idx in jejak:
        if not urutan or urutan[-1] != idx:
            urutan.append(idx)
    assert urutan[:13] == list(range(12)) + [0]


def test_algoritma_dipanggil_tiap_5_s_setelah_hijau_min_hanya_saat_hijau():
    hitung = {"n": 0}

    def pindah_di_25(bacaan, keadaan, prm):
        hitung["n"] += 1
        return Aksi(bacaan.lama_tahap_s >= 25), keadaan

    _, _, panggilan, _ = simulasikan(pindah_di_25, 400)
    assert panggilan
    for b in panggilan:
        assert b.tahap == "hijau"
        assert b.lama_tahap_s >= 10
        assert math.isclose((b.lama_tahap_s - 10) % 5, 0.0)
    # tiap hijau: panggilan pada 10, 15, 20, 25
    assert [b.lama_tahap_s for b in panggilan[:4]] == [10, 15, 20, 25]


def test_hijau_maks_dan_merah_terlama_ditegakkan():
    pg, jejak, _, merah = simulasikan(tidak_pernah, 3000)
    b = blok(jejak)
    hijau = [lama for tahap, _, lama in b if tahap == "hijau"]
    assert max(hijau) <= 60 and min(hijau) >= 10
    assert max(merah) <= 150
    assert pg.merah_terlama_teramati <= 150
    assert "hijau_maks" in pg.n_pindah_alasan and "merah_maks" in pg.n_pindah_alasan
    assert "algoritma" not in pg.n_pindah_alasan


def test_merah_terlama_kecil_memaksa_pindah_tetapi_hijau_min_menang():
    p = ParamLampu(merah_maks=60.0)  # bisa dipenuhi: merah minimum 2 + 3 x 15 = 47 s
    pg, jejak, _, merah = simulasikan(tidak_pernah, 1000, p)
    hijau = [lama for tahap, _, lama in blok(jejak) if tahap == "hijau"]
    assert min(hijau) >= 10 and max(hijau) > 10
    assert max(merah) <= 60
    assert pg.n_pindah_alasan.get("merah_maks", 0) == len(pg.log)
    p2 = ParamLampu(merah_maks=20.0)  # tidak mungkin dipenuhi: 3 x (10 + 5) + 2 > 20
    pg2, jejak2, _, merah2 = simulasikan(tidak_pernah, 1000, p2)
    hijau2 = [lama for tahap, _, lama in blok(jejak2) if tahap == "hijau"]
    assert all(g == 10 for g in hijau2)  # dipaksa pindah tepat di hijau min, tidak lebih awal
    assert max(merah2) > 20


def test_status_lama_merah_nol_untuk_kaki_hijau_dan_kuning():
    pg = PengendaliLampu(Algoritma("tes", selalu, None, None))
    for t in range(1, 11):
        pg.maju(1.0)
        pg.langkah(float(t), bacaan_kosong)
    st = pg.status()
    assert st["tahap"] == "kuning" and st["lama_merah"]["U"] == 0.0
    assert st["lama_merah"]["T"] == 10.0


def test_algoritma_harus_mengembalikan_aksi():
    pg = PengendaliLampu(Algoritma("salah", lambda b, k, p: (True, k), None, None))
    with pytest.raises(TypeError):
        for t in range(1, 12):
            pg.maju(1.0)
            pg.langkah(float(t), bacaan_kosong)


def test_keadaan_algoritma_diteruskan():
    def hitung(bacaan, keadaan, prm):
        return Aksi(keadaan + 1 >= prm), keadaan + 1

    pg = PengendaliLampu(Algoritma("hitung", hitung, 0, 3))
    for t in range(1, 21):
        pg.maju(1.0)
        pg.langkah(float(t), bacaan_kosong)
    assert pg.keadaan == 3 and pg.log[0].lama_hijau_s == 20  # panggilan di 10, 15, 20


# ---------------------------------------------------------------- metrik
def test_persentil():
    assert persentil([], 95) is None
    assert persentil([5.0], 95) == 5.0
    assert math.isclose(persentil(list(map(float, range(101))), 95), 95.0)
    assert math.isclose(persentil([0.0, 10.0], 50), 5.0)


def test_ringkas_tundaan_termasuk_belum_masuk_dan_buang_pemanasan():
    depart = {"a": 100.0, "b": 700.0, "c": 800.0, "d": 850.0, "e": 899.5}
    trip = {"a": (99.0, 99.0), "b": (20.0, 10.0), "c": (40.0, 30.0)}
    r = ringkas_tundaan(trip, depart, ["d"], t_akhir=900.0, pemanasan=600.0)
    # a dibuang (pemanasan), e depart di langkah terakhir (belum dicoba SUMO), d belum masuk: 900 - 850 = 50
    assert r["kendaraan_dinilai"] == 3
    assert math.isclose(r["tundaan_rata_s"], (20 + 40 + 50) / 3)
    assert math.isclose(r["tunggu_rata_s"], (10 + 30 + 50) / 3)
    assert r["kendaraan_tanpa_data"] == 0


# ---------------------------------------------------------------- metrik per kaki
def _data_per_kaki():
    # U: a (pemanasan, dibuang), b 20, c 40; T: d belum masuk (900 - 850 = 50); S: f 10, g 30; B: tidak ada; x: tanpa kaki
    depart = {"a": 100.0, "b": 700.0, "c": 800.0, "d": 850.0, "f": 650.0, "g": 660.0, "x": 700.0}
    trip = {"a": (99.0, 99.0), "b": (20.0, 10.0), "c": (40.0, 30.0), "f": (10.0, 0.0), "g": (30.0, 20.0),
            "x": (5.0, 5.0)}
    asal = {"a": "U", "b": "U", "c": "U", "d": "T", "f": "S", "g": "S"}
    return depart, trip, asal


def test_metrik_per_kaki_definisi_sama_dengan_total():
    depart, trip, asal = _data_per_kaki()
    total = ringkas_tundaan(trip, depart, ["d"], 900.0, 600.0)
    pk = metrik_per_kaki(trip, depart, asal, ["d"], 900.0, 600.0, merah_terlama={"U": 80.0, "T": 95.0},
                         antrean_terpanjang={"U": 40.0, "T": 12.5, "S": 0.0, "B": 3.0})
    assert list(pk) == list(KAKI)
    assert pk["U"]["kendaraan_dinilai"] == 2 and math.isclose(pk["U"]["tundaan_rata_s"], 30.0)
    assert math.isclose(pk["U"]["tunggu_p95_s"], 10 + 0.95 * 20)
    assert pk["T"]["kendaraan_dinilai"] == 1 and pk["T"]["tundaan_rata_s"] == 50.0  # belum masuk ikut dihitung
    assert math.isclose(pk["S"]["tundaan_rata_s"], 20.0)
    assert pk["B"]["kendaraan_dinilai"] == 0 and pk["B"]["tundaan_rata_s"] is None
    assert pk["U"]["merah_terlama_teramati_s"] == 80.0 and pk["S"]["merah_terlama_teramati_s"] is None
    assert pk["T"]["antrean_terpanjang_m"] == 12.5
    # jumlah per kaki + tanpa kaki = total; rata-rata berbobot per kaki + x = tundaan total
    dinilai = sum(v["kendaraan_dinilai"] for v in pk.values())
    assert total["kendaraan_dinilai"] == dinilai + 1
    berbobot = sum(v["tundaan_rata_s"] * v["kendaraan_dinilai"] for v in pk.values() if v["kendaraan_dinilai"])
    assert math.isclose(total["tundaan_rata_s"], (berbobot + 5.0) / total["kendaraan_dinilai"])


def test_ringkas_keadilan_terburuk_terbaik_dan_rasio():
    depart, trip, asal = _data_per_kaki()
    pk = metrik_per_kaki(trip, depart, asal, ["d"], 900.0, 600.0)
    kd = ringkas_keadilan(pk, kendaraan_tanpa_kaki=1)
    assert kd["kaki_terburuk"] == "T" and kd["tundaan_kaki_terburuk_s"] == 50.0
    assert kd["kaki_terbaik"] == "S" and math.isclose(kd["rasio_tundaan_kaki"], 2.5)
    assert kd["kendaraan_tanpa_kaki"] == 1
    # terbaik 0 s -> rasio tidak terdefinisi; semua kosong -> None
    assert ringkas_keadilan({"U": {"tundaan_rata_s": 0.0}, "T": {"tundaan_rata_s": 9.0}})["rasio_tundaan_kaki"] is None
    kosong = ringkas_keadilan({"U": {"tundaan_rata_s": None}})
    assert kosong["kaki_terburuk"] is None and kosong["rasio_tundaan_kaki"] is None
    # seri: kaki pertama menurut urutan
    assert ringkas_keadilan({"U": {"tundaan_rata_s": 5.0}, "T": {"tundaan_rata_s": 5.0}})["kaki_terburuk"] == "U"


def test_kaki_asal_dari_rute(tmp_path):
    from buat_permintaan import tulis_rute

    assert kaki_dari_rute("U_lurus", "U_masuk S_keluar") == "U"
    assert kaki_dari_rute("rute_aneh", "B_masuk T_keluar") == "B"
    assert kaki_dari_rute("T_kiri", None) == "T"
    assert kaki_dari_rute("aneh", "pusat_x") is None
    p = tmp_path / "r.rou.xml"
    tulis_rute([(1.0, "U", "motor", "lurus"), (2.0, "T", "mobil", "kanan"), (3.0, "B", "motor", "kiri")], p)
    assert baca_kaki_asal(p) == {"U0": "U", "T1": "T", "B2": "B"}


def test_merah_terlama_per_kaki_maksimumnya_sama_dengan_total():
    pg, _, _, _ = simulasikan(tidak_pernah, 3000)
    assert max(pg.merah_terlama_per_kaki) == pg.merah_terlama_teramati
    assert all(0 < m <= 150 for m in pg.merah_terlama_per_kaki)


# ---------------------------------------------------------------- detektor
def test_teks_detektor_posisi_zona_dan_e1():
    panjang = {lane: 489.0 for lane in lajur_masuk()}
    teks = teks_detektor(panjang, kamera=30.0, ideal=200.0)
    assert teks.count("<laneAreaDetector") == 16 and teks.count("<inductionLoop") == 8
    assert f'id="{id_e2("kamera", "U", 0)}" lane="U_masuk_0" pos="459.00" endPos="489.00"' in teks
    assert f'id="{id_e2("ideal", "B", 1)}" lane="B_masuk_1" pos="289.00" endPos="489.00"' in teks
    assert f'id="{id_e1("S", 1)}" lane="S_masuk_1" pos="488.90"' in teks
    # zona lebih panjang dari lajur dipotong ke awal lajur
    assert 'pos="0.00"' in teks_detektor({lane: 150.0 for lane in lajur_masuk()}, kamera=30.0, ideal=200.0)
