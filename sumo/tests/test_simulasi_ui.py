"""Tes sintetis antarmuka simulasi UI (tanpa SUMO): validasi, Y, rencana, komposisi per kaki, JSONL, kode galat."""
import copy
import io
import json
from collections import Counter

import pytest

import simulasi_ui as su
from pembungkus import metrik_per_kaki

PCU = {"motor": 0.25, "mobil": 1.0, "bus": 1.2, "truk": 1.3}


def masukan_dasar(**ubah):
    kaki = {
        k: {"arus_kend_jam": {"motor": 400, "mobil": 100, "bus": 5, "truk": 10},
            "belok_persen": {"kiri": 20, "lurus": 60, "kanan": 20}, "sumber": "hipotesis"}
        for k in su.KAKI
    }
    d = {"versi": 1, "kaki": kaki, "algoritma": ["waktu_tetap", "teraktuasi"], "seed": [1, 2],
         "pemanasan_s": 600, "ukur_s": 1800}
    d.update(ubah)
    return d


def kode_galat(data, **kw):
    with pytest.raises(su.GalatUI) as e:
        su.validasi(data, **kw)
    return e.value.kode


# ---------------------------------------------------------------- validasi
def test_masukan_sah():
    m = su.validasi(masukan_dasar())
    assert m.algoritma == ("waktu_tetap", "teraktuasi") and m.seed == (1, 2) and m.ukur_s == 1800


def test_validasi_ditolak():
    d = masukan_dasar()
    d["kaki"]["U"]["arus_kend_jam"]["motor"] = -1
    assert kode_galat(d) == "MASUKAN_TIDAK_SAH"
    d = masukan_dasar()
    d["kaki"]["T"]["arus_kend_jam"]["mobil"] = "banyak"
    assert kode_galat(d) == "MASUKAN_TIDAK_SAH"
    d = masukan_dasar()
    d["kaki"]["S"]["belok_persen"]["kiri"] = 30  # jumlah 110
    assert kode_galat(d) == "MASUKAN_TIDAK_SAH"
    d = masukan_dasar()
    d["kaki"]["B"]["belok_persen"] = {"kiri": 20.3, "lurus": 59.9, "kanan": 19.9}  # 100,1 masih sah
    su.validasi(d)
    d = masukan_dasar()
    del d["kaki"]["B"]
    assert kode_galat(d) == "MASUKAN_TIDAK_SAH"
    d = masukan_dasar()
    d["kaki"]["U"]["sumber"] = "tebakan"
    assert kode_galat(d) == "MASUKAN_TIDAK_SAH"
    assert kode_galat(masukan_dasar(versi=2)) == "MASUKAN_TIDAK_SAH"
    assert kode_galat([1]) == "MASUKAN_TIDAK_SAH"


def test_algoritma_seed_durasi_dan_batas_run():
    assert kode_galat(masukan_dasar(algoritma=["fuzzy"])) == "ALGORITMA_TIDAK_DIKENAL"
    assert kode_galat(masukan_dasar(algoritma=[])) == "MASUKAN_TIDAK_SAH"
    assert kode_galat(masukan_dasar(algoritma=["hibrida", "hibrida"])) == "MASUKAN_TIDAK_SAH"
    assert kode_galat(masukan_dasar(seed=[])) == "MASUKAN_TIDAK_SAH"
    assert kode_galat(masukan_dasar(seed=[1, 2, 3, 4, 5, 6])) == "MASUKAN_TIDAK_SAH"
    assert kode_galat(masukan_dasar(seed=[1, 1])) == "MASUKAN_TIDAK_SAH"
    assert kode_galat(masukan_dasar(seed=[1.5])) == "MASUKAN_TIDAK_SAH"
    assert kode_galat(masukan_dasar(ukur_s=900)) == "MASUKAN_TIDAK_SAH"
    assert kode_galat(masukan_dasar(pemanasan_s=100)) == "MASUKAN_TIDAK_SAH"
    su.validasi(masukan_dasar(ukur_s=3600))
    # 4 algoritma x 5 seed = 20 sah
    su.validasi(masukan_dasar(algoritma=list(su.ALGORITMA_SAH), seed=[1, 2, 3, 4, 5]))


def test_nilai_uji_hanya_dengan_flag_atau_env(monkeypatch):
    d = masukan_dasar(ukur_s=600)
    monkeypatch.delenv("SIMULASI_UJI", raising=False)
    assert kode_galat(d) == "MASUKAN_TIDAK_SAH"
    assert su.validasi(d, izinkan_uji=True).ukur_s == 600
    monkeypatch.setenv("SIMULASI_UJI", "1")
    assert su.validasi(d).ukur_s == 600


def test_rencana_tidak_butuh_algoritma_dan_seed():
    d = masukan_dasar()
    del d["algoritma"], d["seed"]
    su.validasi(d, penuh=False)


# ---------------------------------------------------------------- Y dan rencana
def test_y_per_kaki_dari_pcu():
    m = su.validasi(masukan_dasar())
    y = su.hitung_y(m, PCU)
    q = 400 * 0.25 + 100 * 1.0 + 5 * 1.2 + 10 * 1.3
    assert y["U"] == pytest.approx(q / 1978.0)
    assert set(y) == set(su.KAKI)


def test_rencana_simetris_dan_hijau_proporsional():
    r = su.rencana(su.validasi(masukan_dasar()), PCU)
    assert r["y_total"] == pytest.approx(4 * r["y"]["U"])
    assert len(set(r["hijau_s"].values())) == 1 and set(r["hijau_s"]) == set(su.KAKI)
    assert r["siklus_s"] == pytest.approx(sum(r["hijau_s"].values()) + 4 * 5.0)
    assert r["dipotong"] is False


def test_rencana_kaki_padat_dapat_hijau_lebih_panjang_dan_dipotong():
    d = masukan_dasar()
    d["kaki"]["T"]["arus_kend_jam"] = {"motor": 1500, "mobil": 400, "bus": 0, "truk": 0}
    for k in ("U", "S", "B"):
        d["kaki"][k]["arus_kend_jam"] = {"motor": 20, "mobil": 5, "bus": 0, "truk": 0}
    r = su.rencana(su.validasi(d), PCU)
    assert r["hijau_s"]["T"] > r["hijau_s"]["U"]
    assert r["dipotong"] is True  # kaki sepi dipotong ke hijau min 10


def test_lewat_jenuh_ditolak():
    d = masukan_dasar()
    for k in su.KAKI:
        d["kaki"][k]["arus_kend_jam"] = {"motor": 0, "mobil": 600, "bus": 0, "truk": 0}  # Y = 4 x 0,30 = 1,21
    with pytest.raises(su.GalatUI) as e:
        su.rencana(su.validasi(d), PCU)
    assert e.value.kode == "LEWAT_JENUH"


def test_semua_nol_ditolak():
    d = masukan_dasar()
    for k in su.KAKI:
        d["kaki"][k]["arus_kend_jam"] = {j: 0 for j in su.JENIS}
    with pytest.raises(su.GalatUI) as e:
        su.rencana(su.validasi(d), PCU)
    assert e.value.kode == "MASUKAN_TIDAK_SAH"


# ---------------------------------------------------------------- komposisi dan rute per kaki
def test_komposisi_dan_belok_per_kaki():
    d = masukan_dasar()
    d["kaki"]["U"]["arus_kend_jam"] = {"motor": 0, "mobil": 1000, "bus": 0, "truk": 0}
    d["kaki"]["U"]["belok_persen"] = {"kiri": 0, "lurus": 100, "kanan": 0}
    d["kaki"]["T"]["arus_kend_jam"] = {"motor": 800, "mobil": 0, "bus": 0, "truk": 0}
    d["kaki"]["S"]["arus_kend_jam"] = {j: 0 for j in su.JENIS}
    m = su.validasi(d)
    ked = su.bangun_kedatangan(m, 1, 3600.0)
    per = {k: [x for x in ked if x[1] == k] for k in su.KAKI}
    assert per["S"] == []
    assert {x[2] for x in per["U"]} == {"mobil"} and {x[3] for x in per["U"]} == {"lurus"}
    assert {x[2] for x in per["T"]} == {"motor"}
    assert abs(len(per["U"]) - 1000) < 120 and abs(len(per["T"]) - 800) < 110
    assert [x[0] for x in ked] == sorted(x[0] for x in ked)
    assert ked == su.bangun_kedatangan(m, 1, 3600.0)  # seed sama -> sama
    assert ked != su.bangun_kedatangan(m, 2, 3600.0)


def test_proporsi_jenis_mengikuti_arus(tmp_path):
    m = su.validasi(masukan_dasar())
    ked = su.bangun_kedatangan(m, 3, 7200.0)
    u = Counter(x[2] for x in ked if x[1] == "U")
    n = sum(u.values())
    assert u["motor"] / n == pytest.approx(400 / 515, abs=0.05)
    rute = tmp_path / "r.rou.xml"
    assert su.tulis_rute_seed(m, 3, 600.0, rute) > 0
    assert "<vType" in rute.read_text(encoding="utf-8")


# ---------------------------------------------------------------- rangkuman dan selang
def hasil_palsu(tundaan):
    pk = {k: {"tundaan_rata_s": tundaan, "tunggu_p95_s": tundaan * 2, "antrean_terpanjang_m": 30.0,
              "berhenti_rata": 1.5} for k in su.KAKI}
    return {
        "metrik_per_kaki": pk,
        "metrik": {"antrean_rata_per_kaki_m": {k: 8.0 for k in su.KAKI},
                   "lolos_per_jam_per_kaki": {k: 400.0 for k in su.KAKI},
                   "teleport": 0, "tabrakan_statistik": 0},
        "kekekalan": {"selisih": 0},
        "lampu": {"hijau_rata_per_kaki_s": {k: 20.0 for k in su.KAKI}},
        "detik_nyata": 12.0,
    }


def test_rangkum_selang_dua_seed_dan_satu_seed():
    seeds = [{"seed": s, **su.ringkas_run(hasil_palsu(t))} for s, t in ((1, 10.0), (2, 20.0))]
    r = su.rangkum_algoritma(seeds)
    td = r["per_kaki"]["U"]["tundaan_rata_s"]
    assert td["rata"] == pytest.approx(15.0) and td["bawah"] < 15.0 < td["atas"]
    assert r["per_kaki"]["U"]["berhenti_rata"]["rata"] == 1.5
    assert r["mutu"] == {"teleport": 0, "tabrakan": 0, "kekekalan_selisih": 0}
    assert r["hijau_rata_per_kaki_s"]["T"] == 20.0 and len(r["per_seed"]) == 2
    satu = su.rangkum_algoritma(seeds[:1])
    assert satu["per_kaki"]["U"]["tundaan_rata_s"]["bawah"] is None
    assert satu["per_kaki"]["U"]["tundaan_rata_s"]["rata"] == 10.0


# ---------------------------------------------------------------- jalankan (dipalsukan), JSONL
def test_jalankan_semua_progres_jsonl_dan_hasil():
    m = su.validasi(masukan_dasar())
    keluaran = io.StringIO()
    panggilan = []

    def palsu(alg, rute, label, **kw):
        panggilan.append((alg.nama, kw["seed_sumo"], kw["akhir"], kw["catat_berhenti"], rute.exists()))
        kw["kemajuan"](60.0)
        kw["kemajuan"](120.0)
        return hasil_palsu(10.0 + kw["seed_sumo"])

    hasil = su.jalankan_semua(m, masukan_dasar(), keluaran, jalankan_fn=palsu)
    assert [p[:2] for p in panggilan] == [("waktu_tetap", 1), ("waktu_tetap", 2), ("teraktuasi", 1),
                                           ("teraktuasi", 2)]
    assert all(p[2] == 2400.0 and p[3] is True and p[4] for p in panggilan)
    baris = [json.loads(x) for x in keluaran.getvalue().splitlines()]
    assert len(baris) == 8
    assert baris[0] == {"jenis": "progres", "run": 1, "total": 4, "algoritma": "waktu_tetap", "seed": 1,
                        "t_sim": 60.0, "t_akhir": 2400.0}
    assert baris[-1]["run"] == 4 and baris[-1]["algoritma"] == "teraktuasi"
    assert hasil["versi"] == 1 and set(hasil["algoritma"]) == {"waktu_tetap", "teraktuasi"}
    assert hasil["algoritma"]["waktu_tetap"]["per_kaki"]["U"]["tundaan_rata_s"]["rata"] == pytest.approx(11.5)


def test_param_algoritma_pakai_rencana_dari_y():
    from algoritma import hibrida, teraktuasi, waktu_tetap

    r = su.rencana(su.validasi(masukan_dasar()), PCU)
    assert su.param_untuk("waktu_tetap", r["param"]) is r["param"]
    assert su.param_untuk("hibrida", r["param"]).wt is r["param"]
    assert isinstance(su.param_untuk("hibrida", r["param"]), hibrida.Param)
    assert isinstance(su.param_untuk("teraktuasi", r["param"]), teraktuasi.Param)
    assert isinstance(r["param"], waktu_tetap.Param)


# ---------------------------------------------------------------- CLI dan kode galat
def tulis(tmp_path, data, nama="s.json"):
    p = tmp_path / nama
    p.write_text(json.dumps(data), encoding="utf-8")
    return str(p)


def keluaran_cli(capsys, argv):
    kode = su.main(argv)
    out = capsys.readouterr().out.strip().splitlines()
    return kode, [json.loads(x) for x in out]


def test_cli_rencana_ok(tmp_path, capsys):
    kode, baris = keluaran_cli(capsys, ["rencana", "--masukan", tulis(tmp_path, masukan_dasar())])
    assert kode == 0 and len(baris) == 1
    r = baris[0]
    assert r["ok"] is True and set(r["y"]) == set(su.KAKI) and set(r["hijau_s"]) == set(su.KAKI)
    assert {"y_total", "siklus_s", "dipotong"} <= set(r) and "param" not in r


def test_cli_kode_galat_dan_exit(tmp_path, capsys):
    d = masukan_dasar()
    for k in su.KAKI:
        d["kaki"][k]["arus_kend_jam"]["mobil"] = 700
    kode, baris = keluaran_cli(capsys, ["rencana", "--masukan", tulis(tmp_path, d)])
    assert kode == 2 and baris[0]["ok"] is False and baris[0]["kode"] == "LEWAT_JENUH"
    kode, baris = keluaran_cli(capsys, ["jalankan", "--masukan", tulis(tmp_path, masukan_dasar(algoritma=["x"])),
                                         "--keluar", str(tmp_path / "h.json")])
    assert kode == 2 and baris[0]["kode"] == "ALGORITMA_TIDAK_DIKENAL"
    kode, baris = keluaran_cli(capsys, ["rencana", "--masukan", str(tmp_path / "tidak_ada.json")])
    assert kode == 2 and baris[0]["kode"] == "MASUKAN_TIDAK_SAH"
    assert str(tmp_path) not in json.dumps(baris)  # tanpa jalur absolut


def test_klasifikasi_galat():
    assert su._klasifikasi(FileNotFoundError("biner SUMO 'sumo' tidak ditemukan")).kode == "SUMO_TIDAK_ADA"
    assert su._klasifikasi(ImportError("No module named traci")).kode == "TRACI_TIDAK_ADA"
    assert su._klasifikasi(ValueError("x")).kode == "PYTHON_GALAT"

    class FatalTraCIError(Exception):
        pass

    assert su._klasifikasi(FatalTraCIError("putus")).kode == "SUMO_GALAT"
    assert set(su.KODE_EXIT) == {"MASUKAN_TIDAK_SAH", "LEWAT_JENUH", "ALGORITMA_TIDAK_DIKENAL", "SUMO_TIDAK_ADA",
                                 "TRACI_TIDAK_ADA", "SUMO_GALAT", "PYTHON_GALAT"}
    assert su.KODE_EXIT["SUMO_GALAT"] == 4 and su.KODE_EXIT["TRACI_TIDAK_ADA"] == 3


def test_bersihkan_pesan_tanpa_jalur():
    t = su.bersihkan_pesan(r"gagal buka C:\Users\Orang\Dok\x.xml dan /mnt/c/Users/Orang/y.json selesai")
    assert "Users" not in t and "mnt" not in t and "gagal buka" in t


def test_cli_periksa(capsys, monkeypatch):
    monkeypatch.setattr(su, "periksa_sumo", lambda: (True, False, "1.28.0"))
    kode, baris = keluaran_cli(capsys, ["periksa"])
    assert kode == 0 and baris == [{"ok": True, "sumo": True, "traci": False, "versi_sumo": "1.28.0"}]


# ---------------------------------------------------------------- tambahan pembungkus (aditif, bawaan mati)
def test_metrik_per_kaki_berhenti_opsional():
    trip = {"U1": (10.0, 5.0), "U2": (20.0, 8.0)}
    depart = {"U1": 650.0, "U2": 700.0, "U3": 750.0}
    asal = {v: "U" for v in depart}
    lama = metrik_per_kaki(trip, depart, asal, ["U3"], 900.0, 600.0)
    assert "berhenti_rata" not in lama["U"]
    baru = metrik_per_kaki(trip, depart, asal, ["U3"], 900.0, 600.0, berhenti={"U1": 2, "U2": 4})
    assert baru["U"]["berhenti_rata"] == pytest.approx(2.0)  # (2 + 4 + 0) / 3
    assert {k: v for k, v in baru["U"].items() if k != "berhenti_rata"} == lama["U"]
    assert baru["T"]["berhenti_rata"] is None


# ---------------------------------------------------------------- perbaikan review
def test_lewat_jenuh_menyertakan_y():
    d = masukan_dasar()
    for k in su.KAKI:
        d["kaki"][k]["arus_kend_jam"] = {"motor": 0, "mobil": 600, "bus": 0, "truk": 0}
    with pytest.raises(su.GalatUI) as e:
        su.rencana(su.validasi(d), PCU)
    assert set(e.value.tambahan["y"]) == set(su.KAKI) and e.value.tambahan["y_total"] > 1.0


def test_cli_lewat_jenuh_ada_y(tmp_path, capsys):
    d = masukan_dasar()
    for k in su.KAKI:
        d["kaki"][k]["arus_kend_jam"]["mobil"] = 700
    kode, baris = keluaran_cli(capsys, ["rencana", "--masukan", tulis(tmp_path, d)])
    assert kode == 2 and baris[0]["kode"] == "LEWAT_JENUH"
    assert set(baris[0]["y"]) == set(su.KAKI) and baris[0]["y_total"] >= 1.0


def test_simpang_tiga_kaki_arus_nol_boleh():
    d = masukan_dasar()
    d["kaki"]["S"]["arus_kend_jam"] = {j: 0 for j in su.JENIS}
    r = su.rencana(su.validasi(d), PCU)
    assert r["y"]["S"] == 0.0 and r["hijau_s"]["S"] >= 10.0 and r["y_total"] > 0
    ked = su.bangun_kedatangan(su.validasi(d), 1, 600.0)
    assert not [x for x in ked if x[1] == "S"] and [x for x in ked if x[1] == "U"]


def test_kerja_dipakai_dan_tidak_dihapus(tmp_path):
    kerja = tmp_path / "kerja"
    dilihat = []

    def palsu(alg, rute, label, **kw):
        dilihat.append((rute.parent, rute.exists()))
        return hasil_palsu(10.0)

    su.jalankan_semua(su.validasi(masukan_dasar()), masukan_dasar(), io.StringIO(), jalankan_fn=palsu, kerja=kerja)
    assert dilihat and all(p == kerja and ada for p, ada in dilihat)
    assert list(kerja.glob("rute_s*.rou.xml"))  # tetap ada


# ---------------------------------------------------------------- deret (diagram ringkas)
def test_perekam_deret_fase_antrean_dan_sampling_5_detik():
    from pembungkus import PengendaliLampu, PerekamDeret
    from tipe import KAKI as K

    perekam = PerekamDeret(600.0)
    peng = PengendaliLampu.__new__(PengendaliLampu)  # hanya fase/tahap yang dipakai
    urutan = {}
    for t in range(601, 661):
        peng.fase, peng.tahap = (0, "hijau") if t < 620 else (0, "kuning") if t < 623 else (1, "hijau")
        perekam.catat_fase(float(t), peng.fase, peng.tahap)
        perekam.catat_antrean(float(t), {k: float(t - 600) + 0.04 for k in K})
    d = perekam.hasil()
    assert d["t0"] == 600.0 and d["langkah_s"] == 5
    assert d["fase"] == [[0.0, 0, "hijau"], [20.0, 0, "kuning"], [23.0, 1, "hijau"]]
    assert d["antrean_m"]["U"] == [5.0 * (i + 1) for i in range(12)]  # 5,10,...,60 (dibulatkan 0,1)
    assert set(d["antrean_m"]) == set(K)


def test_deret_hanya_seed_pertama_dan_naik_ke_algoritma():
    m = su.validasi(masukan_dasar())
    dilihat = []

    def palsu(alg, rute, label, **kw):
        dilihat.append((kw["seed_sumo"], kw["catat_deret"]))
        h = hasil_palsu(10.0)
        if kw["catat_deret"]:
            h["deret"] = {"t0": 600.0, "langkah_s": 5, "fase": [[0.0, 0, "hijau"]], "antrean_m": {"U": [1.0]}}
        return h

    hasil = su.jalankan_semua(m, masukan_dasar(), io.StringIO(), jalankan_fn=palsu)
    assert dilihat == [(1, True), (2, False), (1, True), (2, False)]
    for a in hasil["algoritma"].values():
        assert a["deret"]["fase"] == [[0.0, 0, "hijau"]]
        assert all("deret" not in r for r in a["per_seed"])


def test_tanpa_deret_keluaran_identik():
    r = su.ringkas_run(hasil_palsu(10.0))
    assert "deret" not in r
    assert "deret" not in su.rangkum_algoritma([{"seed": 1, **r}])
