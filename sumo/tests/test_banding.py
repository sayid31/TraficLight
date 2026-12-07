"""Tes sintetis banding berpasangan terhadap waktu tetap, kolom per kaki/keadilan, LOS acuan (tanpa SUMO)."""
import csv
import json
from dataclasses import asdict

import pytest

import jalankan_eksperimen as je
from tipe import KAKI


def _baris(algoritma, seed, tundaan, lolos=4000.0, terburuk=None, **sel):
    """Satu baris per_run sintetis (bentuk sama dengan baris_per_run)."""
    s = je.normalkan(je.Sel(algoritma, **sel))
    b = {"id_run": je.id_run(s, seed), "id_sel": je.id_sel(s), **asdict(s), "seed": seed}
    b.update(tundaan_rata_s=tundaan, tunggu_p95_s=2 * tundaan, antrean_terpanjang_m=tundaan,
             lolos_per_jam=lolos, tundaan_kaki_terburuk_s=terburuk)
    return b


def _cari(hasil, algoritma, metrik, **sel):
    return [h for h in hasil if h["algoritma"] == algoritma and h["metrik"] == metrik
            and all(h[k] == v for k, v in sel.items())]


# ---------------------------------------------------------------- pemasangan
def test_pasangan_kunci_dan_seed_cocok_pembanding_dikecualikan():
    baris = [_baris("max_pressure", s, 50.0 + s) for s in (0, 1, 2)]
    baris += [_baris("waktu_tetap", s, 60.0) for s in (1, 2, 3)]  # seed 0 tidak ada, seed 3 tanpa pasangan
    baris += [_baris("waktu_tetap", s, 999.0, permintaan="x1.05") for s in (0, 1, 2)]  # permintaan lain
    hasil = je.banding_waktu_tetap(baris)
    assert not [h for h in hasil if h["algoritma"] == "waktu_tetap"]
    utama = _cari(hasil, "max_pressure", "tundaan_rata_s")
    assert len(utama) == 1
    h = utama[0]
    assert h["n_pasangan"] == 2 and h["seed_pasangan"] == "1;2"
    assert h["id_sel_pembanding"] == je.id_sel(je.Sel("waktu_tetap"))
    assert h["rata_waktu_tetap"] == 60.0 and h["rata_algoritma"] == pytest.approx(51.5)
    assert {x["metrik"] for x in hasil} == set(je.METRIK_BANDING)


def test_pasangan_mengabaikan_zona_galat_dan_param_algoritma():
    # waktu tetap tidak membaca sensor: MP zona ideal + galat dipasangkan dengan waktu tetap zona kamera ideal
    baris = [_baris("max_pressure", s, 40.0, zona="ideal", p_motor=0.33, satuan="pcu") for s in (0, 1)]
    baris += [_baris("waktu_tetap", s, 50.0) for s in (0, 1)]
    h = _cari(je.banding_waktu_tetap(baris), "max_pressure", "tundaan_rata_s")[0]
    assert h["n_pasangan"] == 2 and h["zona"] == "ideal" and h["satuan"] == "pcu"
    # skema / belok kiri / komposisi berbeda: tidak dipasangkan
    for beda in ({"skema": "utama2x"}, {"belok_kiri": "jalan_terus"}, {"komposisi": "motor70"}):
        b2 = [_baris("teraktuasi", 0, 40.0, **beda), _baris("waktu_tetap", 0, 50.0)]
        assert _cari(je.banding_waktu_tetap(b2), "teraktuasi", "tundaan_rata_s")[0]["kesimpulan"] == \
            "tanpa pembanding"


def test_dua_rencana_waktu_tetap_dua_baris():
    baris = [_baris("hibrida", 0, 40.0), _baris("waktu_tetap", 0, 50.0),
             _baris("waktu_tetap", 0, 45.0, wt_kejenuhan=0.9)]
    utama = _cari(je.banding_waktu_tetap(baris), "hibrida", "tundaan_rata_s")
    assert sorted(h["wt_kejenuhan_pembanding"] for h in utama) == [0.75, 0.9]


# ---------------------------------------------------------------- % perbaikan dan selang berpasangan
def test_selang_berpasangan_hitungan_tangan_dan_perbaikan():
    # selisih -10, -8, -6: rata -8, sb 2, t(0,975; 2) = 4,3027 -> setengah lebar 4,9683, selang [-12,968; -3,032]
    alg = [50.0, 54.0, 58.0]
    wt = [60.0, 62.0, 64.0]
    baris = [_baris("teraktuasi", s, a, lolos=4100.0 + 20 * s) for s, a in enumerate(alg)]
    baris += [_baris("waktu_tetap", s, w, lolos=4000.0 + 10 * s) for s, w in enumerate(wt)]
    hasil = je.banding_waktu_tetap(baris)
    h = _cari(hasil, "teraktuasi", "tundaan_rata_s")[0]
    assert h["selisih_rata"] == pytest.approx(-8.0) and h["selisih_sb"] == pytest.approx(2.0)
    assert h["selisih_ci95"] == pytest.approx(4.9683, abs=1e-4)
    assert h["selisih_bawah"] == pytest.approx(-12.9683, abs=1e-4)
    assert h["selisih_atas"] == pytest.approx(-3.0317, abs=1e-4)
    assert h["perbaikan_persen"] == pytest.approx(100 * 8 / 62)  # (62 - 54) / 62
    assert h["kesimpulan"] == "lebih baik" and h["peran"] == "utama"
    # lolos/jam: lebih besar lebih baik. selisih 100, 110, 120 -> positif = lebih baik
    lol = _cari(hasil, "teraktuasi", "lolos_per_jam")[0]
    assert lol["selisih_rata"] == pytest.approx(110.0)
    assert lol["perbaikan_persen"] == pytest.approx(100 * 110 / 4010)
    assert lol["kesimpulan"] == "lebih baik" and lol["arah"] == "lebih besar lebih baik"


def test_persen_perbaikan_arah():
    assert je.persen_perbaikan(80.0, 100.0, False) == pytest.approx(20.0)  # tundaan turun = +20 %
    assert je.persen_perbaikan(120.0, 100.0, False) == pytest.approx(-20.0)
    assert je.persen_perbaikan(110.0, 100.0, True) == pytest.approx(10.0)  # lolos naik = +10 %
    assert je.persen_perbaikan(90.0, 100.0, True) == pytest.approx(-10.0)
    assert je.persen_perbaikan(1.0, 0.0, False) is None and je.persen_perbaikan(None, 5.0, True) is None


# ---------------------------------------------------------------- kesimpulan
def _kesimpulan(alg, wt, metrik="tundaan_rata_s"):
    baris = [_baris("max_pressure", s, a) for s, a in enumerate(alg)]
    baris += [_baris("waktu_tetap", s, w) for s, w in enumerate(wt)]
    return _cari(je.banding_waktu_tetap(baris), "max_pressure", metrik)[0]["kesimpulan"]


def test_kesimpulan_semua_kategori():
    assert _kesimpulan([50, 54, 58], [60, 62, 64]) == "lebih baik"
    assert _kesimpulan([66, 70, 74], [60, 62, 64]) == "lebih buruk"
    assert _kesimpulan([50, 62, 68], [60, 62, 64]) == "tidak beda nyata"  # selisih -10, 0, +4
    assert _kesimpulan([60, 62, 64], [60, 62, 64]) == "tidak beda nyata"  # sama persis: selang [0, 0]
    assert _kesimpulan([50], [60]) == "belum bisa dinilai (n<2)"
    # lolos/jam lebih kecil = lebih buruk walau selisih negatif (arah dibalik)
    baris = [_baris("max_pressure", s, 50.0, lolos=3900.0 + s) for s in range(3)]
    baris += [_baris("waktu_tetap", s, 50.0, lolos=4000.0 + 2 * s) for s in range(3)]
    assert _cari(je.banding_waktu_tetap(baris), "max_pressure", "lolos_per_jam")[0]["kesimpulan"] == "lebih buruk"


def test_tanpa_pembanding_dan_data_kosong():
    hasil = je.banding_waktu_tetap([_baris("hibrida", 0, 80.0), _baris("hibrida", 1, 90.0)])
    h = _cari(hasil, "hibrida", "tundaan_rata_s")[0]
    assert h["kesimpulan"] == "tanpa pembanding" and h["n_pasangan"] == 0 and h["id_sel_pembanding"] is None
    assert h["rata_algoritma"] == pytest.approx(85.0) and h["perbaikan_persen"] is None
    # pembanding ada tetapi seed tidak ada yang sama
    hasil = je.banding_waktu_tetap([_baris("hibrida", 0, 80.0), _baris("waktu_tetap", 5, 70.0)])
    assert _cari(hasil, "hibrida", "tundaan_rata_s")[0]["kesimpulan"] == "tanpa pembanding"
    # run lama tanpa tundaan kaki terburuk: data kosong, metrik lain tetap dinilai
    hasil = je.banding_waktu_tetap([_baris("hibrida", 0, 80.0), _baris("waktu_tetap", 0, 70.0)])
    assert _cari(hasil, "hibrida", "tundaan_kaki_terburuk_s")[0]["kesimpulan"] == "belum bisa dinilai (data kosong)"
    assert _cari(hasil, "hibrida", "tundaan_rata_s")[0]["perbaikan_persen"] == pytest.approx(-100 * 10 / 70)


# ---------------------------------------------------------------- LOS acuan
@pytest.mark.parametrize("tundaan, huruf", [(0, "A"), (10, "A"), (10.01, "B"), (20, "B"), (35, "C"), (35.5, "D"),
                                            (55, "D"), (80, "E"), (80.1, "F"), ("70.8", "E"), ("", None),
                                            (None, None)])
def test_los_hcm_acuan(tundaan, huruf):
    assert je.los_hcm_acuan(tundaan) == huruf


# ---------------------------------------------------------------- per_run / per_sel / berkas
def _hasil_json(run, tundaan, per_kaki=True):
    m = {"kendaraan_dinilai": 100, "tundaan_rata_s": tundaan, "tunggu_p95_s": 2 * tundaan, "tunggu_rata_s": tundaan,
         "antrean_terpanjang_m": 80.0, "antrean_terpanjang_per_kaki_m": {"U": 80.0, "T": 50.0, "S": 40.0, "B": 30.0},
         "lolos_per_jam": 4000.0, "teleport": 0, "tabrakan_statistik": 0}
    h = {"detik_nyata": 40.0, "metrik": m, "kekekalan": {"selisih": 0, "belum_masuk": 0, "t_akhir": 4200.0},
         "lampu": {"perpindahan": 100, "pindah_per_alasan": {}, "merah_terlama_teramati_s": 90.0},
         "sel": asdict(run.sel), "pelari": {"id_run": run.id, "id_sel": je.id_sel(run.sel), "seed": run.seed}}
    if per_kaki:
        tunda = {"U": tundaan * 1.5, "T": tundaan, "S": tundaan * 0.75, "B": tundaan * 0.75}
        h["metrik_per_kaki"] = {k: {"kendaraan_dinilai": 25, "tundaan_rata_s": v, "tunggu_p95_s": 2 * v,
                                    "merah_terlama_teramati_s": 90.0 - i, "antrean_terpanjang_m": 10.0 * (i + 1)}
                                for i, (k, v) in enumerate(tunda.items())}
        h["keadilan_kaki"] = {"kaki_terburuk": "U", "tundaan_kaki_terburuk_s": tunda["U"], "kaki_terbaik": "S",
                              "tundaan_kaki_terbaik_s": tunda["S"], "rasio_tundaan_kaki": 2.0}
    return h


def test_run_lama_tanpa_per_kaki_tetap_terbaca_dan_dianggap_selesai(tmp_path):
    runs = je.bentuk_matriks({"blok": [{"algoritma": ["waktu_tetap", "teraktuasi"], "seed": "0-1"}]})
    for r in runs:  # seed 0 = run lama (tanpa field per kaki), seed 1 = run baru
        je.tulis_json_atomik(je.path_json_run(tmp_path, r.id), _hasil_json(r, 60.0 + r.seed, per_kaki=r.seed == 1))
    belum, sudah = je.daftar_tugas(runs, tmp_path)
    assert not belum and len(sudah) == 4
    lama = je.baris_per_run(_hasil_json(runs[0], 60.0, per_kaki=False))
    assert lama["tundaan_kaki_terburuk_s"] is None and lama["kaki_terburuk"] is None
    assert lama["kaki_U_tundaan_rata_s"] is None and lama["kaki_T_merah_terlama_s"] is None
    assert lama["kaki_U_antrean_terpanjang_m"] == 80.0  # sudah ada di run lama
    assert lama["los_hcm_acuan"] == "E"
    baru = je.baris_per_run(_hasil_json(runs[1], 61.0))
    assert baru["kaki_terburuk"] == "U" and baru["rasio_tundaan_kaki"] == 2.0
    assert baru["kaki_U_tundaan_rata_s"] == pytest.approx(91.5) and baru["kaki_S_kendaraan_dinilai"] == 25
    assert baru["kaki_T_antrean_terpanjang_m"] == 20.0 and baru["kaki_B_merah_terlama_s"] == 87.0

    assert je.tulis_ringkasan(tmp_path) == (4, 2)
    with open(tmp_path / "per_run.csv", encoding="utf-8") as f:
        pr = list(csv.DictReader(f))
    assert {"tundaan_kaki_terburuk_s", "kaki_terburuk", "rasio_tundaan_kaki", "los_hcm_acuan",
            *(f"kaki_{k}_{n}" for k in KAKI for n in je.KOLOM_KAKI)} <= set(pr[0])
    assert {b["kaki_terburuk"] for b in pr} == {"", "U"}
    with open(tmp_path / "per_sel.csv", encoding="utf-8") as f:
        ps = {b["algoritma"]: b for b in csv.DictReader(f)}
    wt = ps["waktu_tetap"]
    assert float(wt["tundaan_rata_s_rata"]) == pytest.approx(60.5) and wt["los_hcm_acuan"] == "E"
    # hanya satu seed punya data per kaki: rata = nilai itu, selang kosong
    assert float(wt["tundaan_kaki_terburuk_s_rata"]) == pytest.approx(91.5) and wt["tundaan_kaki_terburuk_s_ci95"] == ""
    assert wt["kaki_terburuk_sebaran"] == "U:1"
    assert float(wt["kaki_U_merah_terlama_s_maks"]) == 90.0
    assert float(wt["kaki_U_antrean_terpanjang_m_rata"]) == pytest.approx((80.0 + 10.0) / 2)

    # banding ikut ditulis; dibaca ulang dari per_run.csv (teks) memberi hasil yang sama
    with open(tmp_path / "banding_waktu_tetap.csv", encoding="utf-8") as f:
        bd = list(csv.DictReader(f))
    assert {b["algoritma"] for b in bd} == {"teraktuasi"} and len(bd) == len(je.METRIK_BANDING)
    utama = next(b for b in bd if b["metrik"] == "tundaan_rata_s")
    assert utama["n_pasangan"] == "2" and utama["kesimpulan"] == "tidak beda nyata"  # selisih 0, 0
    dari_csv = je.banding_waktu_tetap(pr)
    assert [h["kesimpulan"] for h in dari_csv] == [b["kesimpulan"] for b in bd]
    assert next(h for h in dari_csv if h["metrik"] == "tundaan_kaki_terburuk_s")["n_pasangan"] == 1


def test_pembanding_dari_folder_lain(tmp_path):
    a, b = tmp_path / "a", tmp_path / "b"
    info = {"akhir_s": 4200.0, "pemanasan_s": 600.0}
    r_mp = je.bentuk_matriks({"blok": [{"algoritma": "max_pressure", "permintaan": "jamsibuk", "seed": [0]}]})[0]
    r_wt = je.bentuk_matriks({"blok": [{"algoritma": "waktu_tetap", "permintaan": "jamsibuk", "seed": [0]}]})[0]
    je.tulis_json_atomik(je.path_json_run(a, r_mp.id), _hasil_json(r_mp, 100.0))
    je.tulis_json_atomik(je.path_json_run(b, r_wt.id), _hasil_json(r_wt, 80.0))
    for f in (a, b):
        je.tulis_json_atomik(f / "matriks.json", info)
    je.tulis_ringkasan(a)
    with open(a / "banding_waktu_tetap.csv", encoding="utf-8") as f:
        assert {x["kesimpulan"] for x in csv.DictReader(f)} == {"tanpa pembanding"}
    je.tulis_ringkasan(a, [b])
    with open(a / "banding_waktu_tetap.csv", encoding="utf-8") as f:
        utama = next(x for x in csv.DictReader(f) if x["metrik"] == "tundaan_rata_s")
    assert utama["sumber_pembanding"] == "b" and utama["kesimpulan"] == "belum bisa dinilai (n<2)"
    assert float(utama["perbaikan_persen"]) == pytest.approx(-25.0)
    with open(a / "per_run.csv", encoding="utf-8") as f:
        assert len(list(csv.DictReader(f))) == 1  # run folder lain tidak masuk per_run folder ini
    je.tulis_json_atomik(b / "matriks.json", {**info, "akhir_s": 900.0})
    with pytest.raises(ValueError, match="akhir_s"):
        je.tulis_ringkasan(a, [b])


def test_cli_ringkas_saja_tanpa_sumo(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(je, "FOLDER_HASIL", tmp_path)
    folder = tmp_path / "coba"
    for r in je.bentuk_matriks({"blok": [{"algoritma": ["waktu_tetap", "hibrida"], "seed": [0]}]}):
        je.tulis_json_atomik(je.path_json_run(folder, r.id), _hasil_json(r, 70.0 if r.sel.algoritma == "hibrida"
                                                                          else 80.0))
    je.main(["--ringkas-saja", "--nama", "coba"])
    keluaran = capsys.readouterr().out
    assert "banding" in keluaran and "+12.5 %" in keluaran and "belum bisa dinilai (n<2)" in keluaran
    assert (folder / "banding_waktu_tetap.csv").exists() and (folder / "per_sel.csv").exists()
    with pytest.raises(ValueError):
        je.main(["--ringkas-saja"])
    with pytest.raises(ValueError):
        je.main(["--nama", "coba"])  # tanpa --preset/--konfig dan tanpa --ringkas-saja
    with pytest.raises(ValueError):
        je.main(["--ringkas-saja", "--nama", "tidak_ada"])
    json.dumps(je.KESIMPULAN)  # daftar kesimpulan tetap teks biasa
