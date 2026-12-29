"""Tes sintetis pelari eksperimen (tanpa SUMO): matriks/preset, seed, resume, agregasi dan selang 95%."""
import json
import math

import pytest

import jalankan_eksperimen as je
from tipe import KAKI, Aksi, BacaanKaki, BacaanSimpang


# ---------------------------------------------------------------- sel dan matriks
def test_normalkan_kosongkan_dimensi_yang_tidak_berlaku():
    wt = je.normalkan(je.Sel("waktu_tetap", satuan="pcu", hibrida_x=90, ambang_histeresis=5))
    assert wt.satuan is None and wt.ambang_histeresis is None and wt.hibrida_x is None
    assert wt.wt_kejenuhan == 0.75
    ta = je.normalkan(je.Sel("teraktuasi", wt_kejenuhan=0.9))
    assert ta.wt_kejenuhan is None
    mp = je.normalkan(je.Sel("max_pressure", satuan="pcu"))
    assert mp.ambang_histeresis == 2.0 and mp.macet_per_kaki is None  # nilai awal satuan PCU
    hb = je.normalkan(je.Sel("hibrida", permintaan=1.05))
    assert hb.permintaan == "x1.05" and hb.hibrida_x == 80 and hb.hibrida_y == 50 and hb.macet_per_kaki is True
    # sensor ideal: tau dan bias tidak berarti
    assert je.normalkan(je.Sel("max_pressure", bias_kaki="T")).bias_kaki == ""
    assert je.normalkan(je.Sel("max_pressure")).tau_deteksi_s is None


def test_sel_sama_menghasilkan_id_sama_dan_beda_dimensi_beda_id():
    a = je.id_sel(je.Sel("waktu_tetap", satuan="pcu"))
    b = je.id_sel(je.Sel("waktu_tetap"))
    assert a == b  # satuan tidak berlaku untuk waktu tetap
    assert je.id_sel(je.Sel("max_pressure", satuan="pcu")) != je.id_sel(je.Sel("max_pressure"))
    assert je.id_sel(je.Sel("hibrida", macet_per_kaki=False)) != je.id_sel(je.Sel("hibrida"))
    assert je.id_run(je.Sel("hibrida"), 3).endswith("_s3")
    assert "jt" in je.id_sel(je.Sel("teraktuasi", belok_kiri="jalan_terus"))


@pytest.mark.parametrize("salah", [
    {"algoritma": "fuzzy"}, {"algoritma": "hibrida", "zona": "lebar"}, {"algoritma": "hibrida", "permintaan": "x3"},
    {"algoritma": "hibrida", "hibrida_x": 40, "hibrida_y": 60}, {"algoritma": "max_pressure", "satuan": "kg"},
])
def test_normalkan_menolak_nilai_salah(salah):
    with pytest.raises(ValueError):
        je.normalkan(je.Sel(**salah))


def test_preset_jumlah_run():
    assert len(je.bentuk_matriks(je.PRESET["uji_singkat"])) == 9
    assert len(je.bentuk_matriks(je.PRESET["A_utama"])) == 4 * 5 * 10
    # A varian: (4 + 2 + 4 + 2 + 4) algoritma x 2 permintaan x 10 seed
    assert len(je.bentuk_matriks(je.PRESET["A_varian"])) == 16 * 2 * 10


def test_bentuk_matriks_hasil_kali_gabungan_blok_dan_buang_duplikat():
    definisi = {"blok": [
        {"algoritma": ["waktu_tetap", "max_pressure"], "permintaan": ["x0.90", 1.05], "seed": "0-1"},
        {"algoritma": "waktu_tetap", "permintaan": "x0.9", "satuan": "pcu", "seed": [1, 2]},  # sel sama dgn blok 1
    ]}
    runs = je.bentuk_matriks(definisi)
    ids = [r.id for r in runs]
    assert len(ids) == len(set(ids)) == 2 * 2 * 2 + 1  # hanya seed 2 waktu_tetap x0.90 yang baru
    assert [r.seed for r in runs[:2]] == [0, 1]


def test_bentuk_matriks_seed_ganti_dan_atur():
    runs = je.bentuk_matriks(je.PRESET["uji_singkat"], seed_ganti=(100, 101), atur={"wt_kejenuhan": 0.9})
    assert {r.seed for r in runs} == {100, 101}
    assert all(r.sel.wt_kejenuhan == 0.9 for r in runs if r.sel.algoritma in ("waktu_tetap", "hibrida"))
    assert all(r.sel.wt_kejenuhan is None for r in runs if r.sel.algoritma == "teraktuasi")
    with pytest.raises(ValueError):
        je.bentuk_matriks(je.PRESET["uji_singkat"], atur={"tidak_ada": 1})
    with pytest.raises(ValueError):
        je.bentuk_matriks({"blok": [{"algoritma": "hibrida", "warna": "merah"}]})


def test_bawaan_blok_berlaku_tetapi_bisa_ditimpa_blok():
    definisi = {"bawaan_blok": {"permintaan": ["x0.90", "x1.05"], "seed": [0]},
                "blok": [{"algoritma": "hibrida"}, {"algoritma": "max_pressure", "permintaan": "jamsibuk"}]}
    runs = je.bentuk_matriks(definisi)
    assert sorted((r.sel.algoritma, r.sel.permintaan) for r in runs) == [
        ("hibrida", "x0.90"), ("hibrida", "x1.05"), ("max_pressure", "jamsibuk")]


def test_konfig_yaml(tmp_path):
    p = tmp_path / "coba.yaml"
    p.write_text("nama: coba\nblok:\n  - algoritma: [max_pressure]\n    p_motor: [1.0, 0.33]\n"
                 "    bias_kaki: T\n    seed: 100-104\n", encoding="utf-8")
    d = je.baca_konfig(p)
    runs = je.bentuk_matriks(d)
    assert len(runs) == 2 * 5
    assert je.periksa_seed({r.seed for r in runs}) == "penyetelan"
    galat = [r.sel for r in runs if r.sel.p_motor < 1]
    assert galat and all(s.bias_kaki == "T" and s.tau_deteksi_s == 10.0 for s in galat)


def test_urai_atur():
    assert je.urai_atur(["wt_kejenuhan=0.9", "macet_per_kaki=false", "satuan=pcu", "ambang_histeresis=bawaan"]) == {
        "wt_kejenuhan": 0.9, "macet_per_kaki": False, "satuan": "pcu", "ambang_histeresis": None}


# ---------------------------------------------------------------- seed
def test_urai_seed():
    assert je.urai_seed("0-9") == tuple(range(10))
    assert je.urai_seed("100-104") == (100, 101, 102, 103, 104)
    assert je.urai_seed("3,1,1") == (1, 3)
    assert je.urai_seed([0, "5-6"]) == (0, 5, 6)
    with pytest.raises(ValueError):
        je.urai_seed("5-2")


def test_seed_evaluasi_dan_penyetelan_tidak_boleh_dicampur():
    assert je.periksa_seed(range(10)) == "evaluasi"
    assert je.periksa_seed([100, 104]) == "penyetelan"
    with pytest.raises(ValueError, match="dicampur"):
        je.periksa_seed([0, 100])
    with pytest.raises(ValueError, match="bukan seed"):
        je.periksa_seed([0, 50])
    assert je.periksa_seed([0, 100], izinkan_campur=True) == "campur"


def test_folder_menolak_jenis_seed_atau_akhir_berbeda(tmp_path):
    info = {"jenis_seed": "evaluasi", "akhir_s": 4200.0, "pemanasan_s": 600.0}
    je.periksa_folder(tmp_path, info)  # belum ada matriks.json: boleh
    je.tulis_json_atomik(tmp_path / "matriks.json", info)
    je.periksa_folder(tmp_path, info)
    with pytest.raises(ValueError):
        je.periksa_folder(tmp_path, {**info, "jenis_seed": "penyetelan"})
    with pytest.raises(ValueError):
        je.periksa_folder(tmp_path, {**info, "akhir_s": 900.0})


# ---------------------------------------------------------------- resume
def _hasil_palsu(run, tundaan=50.0, **lain):
    return {
        "detik_nyata": 40.0,
        "metrik": {"kendaraan_dinilai": 100, "tundaan_rata_s": tundaan, "tunggu_p95_s": 2 * tundaan,
                   "tunggu_rata_s": tundaan / 2, "antrean_terpanjang_m": 80.0, "lolos_per_jam": 4000.0,
                   "teleport": 0, "tabrakan_statistik": lain.get("tabrakan", 1)},
        "kekekalan": {"selisih": 0, "belum_masuk": 0, "t_akhir": 4200.0},
        "lampu": {"perpindahan": 100, "pindah_per_alasan": {"algoritma": 90, "hijau_maks": 10},
                  "hijau_min_teramati_s": 10, "hijau_maks_teramati_s": 60, "merah_terlama_teramati_s": 140},
        "sel": je.asdict(run.sel),
        "pelari": {"id_run": run.id, "id_sel": je.id_sel(run.sel), "seed": run.seed, "jumlah_ganti_mode": 0},
    }


def test_resume_lewati_run_yang_sudah_ada_dan_ulang_berkas_rusak(tmp_path):
    runs = je.bentuk_matriks(je.PRESET["uji_singkat"])
    belum, sudah = je.daftar_tugas(runs, tmp_path)
    assert len(belum) == 9 and not sudah
    je.tulis_json_atomik(je.path_json_run(tmp_path, runs[0].id), _hasil_palsu(runs[0]))
    je.path_json_run(tmp_path, runs[1].id).write_text("{ setengah", encoding="utf-8")  # terputus saat menulis
    je.path_json_run(tmp_path, runs[2].id).write_text(json.dumps({"metrik": {}}), encoding="utf-8")  # tanpa id
    belum, sudah = je.daftar_tugas(runs, tmp_path)
    assert [r.id for r in sudah] == [runs[0].id]
    assert len(belum) == 8 and runs[1] in belum and runs[2] in belum
    assert not list(je.folder_runs(tmp_path).glob("*.tmp"))


def test_rute_cocok_memeriksa_vtype(tmp_path):
    import buat_permintaan as bp

    p = tmp_path / "r.rou.xml"
    assert not je.rute_cocok(p)
    bp.tulis_rute([(1.0, "U", "motor", "lurus")], p)
    assert je.rute_cocok(p)
    p.write_text(p.read_text(encoding="utf-8").replace('tau="1.0"', 'tau="0.8"', 1), encoding="utf-8")
    assert not je.rute_cocok(p)
    assert je.path_rute("x0.90", "simetris", "utama", 0).name == "permintaan_x0.90_simetris_utama_s0.rou.xml"


# ---------------------------------------------------------------- statistik
@pytest.mark.parametrize("df, harapan", [(1, 12.7062), (2, 4.3027), (4, 2.7764), (9, 2.2622), (30, 2.0423),
                                         (1000, 1.9623)])
def test_t_kritis_tabel(df, harapan):
    assert je.t_kritis(df) == pytest.approx(harapan, abs=1e-4)


def test_t_kritis_sama_dengan_scipy_bila_ada():
    stats = pytest.importorskip("scipy.stats")
    for df in (1, 3, 7, 9, 14, 49):
        assert je.t_kritis(df) == pytest.approx(stats.t.ppf(0.975, df), rel=1e-9)


def test_selang_95_hitungan_tangan():
    # 10, 12, 14: rata 12, sb 2, galat baku 2/akar(3) = 1,1547, t(0,975; 2) = 4,3027 -> setengah lebar 4,9683
    s = je.selang_95([10, 12, 14])
    assert s["n"] == 3 and s["rata"] == pytest.approx(12) and s["sb"] == pytest.approx(2)
    assert s["ci95"] == pytest.approx(4.9683, abs=1e-4)
    assert s["bawah"] == pytest.approx(7.0317, abs=1e-4) and s["atas"] == pytest.approx(16.9683, abs=1e-4)
    # 10 seed: 1..10, rata 5,5, sb 3,0277, t(9) 2,2622 -> 2,1659
    s10 = je.selang_95(range(1, 11))
    assert s10["ci95"] == pytest.approx(2.2622 * 3.02765 / math.sqrt(10), abs=1e-3)
    assert je.selang_95([7.0])["ci95"] is None and je.selang_95([7.0])["rata"] == 7.0
    assert je.selang_95([None, 4.0, 6.0])["n"] == 2
    assert je.selang_95([])["rata"] is None


def test_agregasi_per_sel(tmp_path):
    runs = je.bentuk_matriks({"blok": [{"algoritma": ["waktu_tetap", "hibrida"], "permintaan": "x0.90",
                                        "seed": "0-2"}]})
    tundaan = {0: 10.0, 1: 12.0, 2: 14.0}
    for r in runs:
        je.tulis_json_atomik(je.path_json_run(tmp_path, r.id), _hasil_palsu(r, tundaan[r.seed], tabrakan=r.seed))
    n_run, n_sel = je.tulis_ringkasan(tmp_path)
    assert (n_run, n_sel) == (6, 2)
    import csv

    with open(tmp_path / "per_sel.csv", encoding="utf-8") as f:
        baris = list(csv.DictReader(f))
    wt = next(b for b in baris if b["algoritma"] == "waktu_tetap")
    assert wt["n_seed"] == "3" and wt["seed"] == "0;1;2"
    assert float(wt["tundaan_rata_s_rata"]) == pytest.approx(12.0)
    assert float(wt["tundaan_rata_s_ci95"]) == pytest.approx(4.968, abs=1e-3)
    assert float(wt["tunggu_p95_s_rata"]) == pytest.approx(24.0)
    assert float(wt["tabrakan_rata"]) == pytest.approx(1.0)
    assert wt["satuan"] == "" and wt["wt_kejenuhan"] == "0.75"
    with open(tmp_path / "per_run.csv", encoding="utf-8") as f:
        pr = list(csv.DictReader(f))
    assert len(pr) == 6 and {"id_run", "algoritma", "seed", "tundaan_rata_s", "teleport", "kekekalan_selisih",
                             "detik_nyata"} <= set(pr[0])


# ---------------------------------------------------------------- pelacak, algoritma, galat
def _bacaan(t, fase, persen):
    kaki = {k: BacaanKaki(nama=k, antrean_persen=p, antrean_meter=p * 0.3, antrean_pcu=0.0, keluar_langkah=0,
                          keluar_total=0, kedatangan_per_menit=0.0, celah_s=0.0, lama_merah_s=0.0)
            for k, p in zip(KAKI, persen)}
    return BacaanSimpang(waktu=t, fase_hijau=fase, tahap="hijau", lama_tahap_s=10.0, kaki=kaki)


def test_pelacak_tidak_mengubah_keputusan_dan_mencatat_mode_dan_tahan_kosong():
    class K:
        def __init__(self, mode):
            self.mode = mode

    def putuskan(bacaan, keadaan, param):
        mode = "macet" if bacaan.waktu >= 2000 and bacaan.waktu < 3000 else "normal"
        return Aksi(bacaan.kaki["U"].antrean_persen > 50, "x"), K(mode)

    pl = je.Pelacak(putuskan, pemanasan=600)
    k = K("normal")
    for t, persen in [(500, 0), (700, 0), (800, 60), (2000, 0), (2500, 10), (3000, 0)]:
        aksi, k = pl(_bacaan(t, 0, [persen, 0, 0, 0]), k, None)
        assert aksi.pindah == (persen > 50)
    r = pl.ringkas(4200)
    assert r["jumlah_ganti_mode"] == 2
    assert [g["waktu_s"] for g in r["ganti_mode"]] == [2000, 3000]
    assert r["detik_macet_setelah_pemanasan"] == pytest.approx(1000)
    assert r["keputusan_setelah_pemanasan"] == 5  # t = 500 sebelum pemanasan tidak dihitung
    assert r["keputusan_antrean_hijau_kosong"] == 3 and r["tahan_saat_antrean_hijau_kosong"] == 3


def test_pelacak_tanpa_mode():
    pl = je.Pelacak(lambda b, k, p: (Aksi(False, ""), None))
    pl(_bacaan(700, 1, [0, 0, 0, 0]), None, None)
    assert pl.ringkas(4200)["detik_macet_setelah_pemanasan"] is None


def test_param_algoritma_dari_sel():
    from algoritma import hibrida, max_pressure

    wt = je.param_algoritma(je.Sel("waktu_tetap"))
    assert wt.hijau_s == (20, 20, 20, 20)
    assert je.param_algoritma(je.Sel("waktu_tetap", wt_kejenuhan=0.9)).hijau_s == (30, 30, 30, 30)
    assert je.param_algoritma(je.Sel("waktu_tetap", skema="utama2x")).hijau_s == (10, 25, 10, 25)
    mp = je.param_algoritma(je.Sel("max_pressure", belok_kiri="jalan_terus", satuan="meter"))
    assert mp == max_pressure.Param("meter", 10.0, False)
    hb = je.param_algoritma(je.Sel("hibrida", macet_per_kaki=False, hibrida_x=70, hibrida_y=40))
    assert isinstance(hb, hibrida.Param)
    assert (hb.ambang_macet, hb.ambang_normal, hb.macet_per_kaki) == (70, 40, False)
    assert hb.mp.satuan == "persen" and hb.wt.hijau_s == (20, 20, 20, 20)


def test_model_galat_dari_sel():
    assert je.model_galat(je.Sel("hibrida"), 0) is None
    g = je.model_galat(je.Sel("hibrida", p_motor=0.33, derau_persen=20), 4)
    assert g.p_kelas["motor"] == 0.33 and g.p_motor_per_kaki is None and g.derau_persen == 20 and g.seed == 4
    gb = je.model_galat(je.Sel("hibrida", p_motor=0.33, bias_kaki="T"), 4)
    assert gb.p_kelas["motor"] == 1.0 and gb.p_motor_per_kaki == {"U": 1.0, "T": 0.33, "S": 1.0, "B": 1.0}


def test_perkiraan_detik_paralel():
    runs = je.bentuk_matriks(je.PRESET["uji_singkat"])
    urut, dinding = je.perkiraan_detik(runs, 4)
    assert urut == pytest.approx(sum(je.PERKIRAAN_DETIK[r.sel.permintaan] for r in runs))
    assert dinding == pytest.approx(urut / 4 * je.FAKTOR_PARALEL)


# ---------------------------------------------------------------- K20, K23 b/c, penyetelan (16 Nov 2026)
def test_normalkan_field_baru_mp():
    mp = je.normalkan(je.Sel("max_pressure"))
    assert mp.pindah_bila_kosong is True and mp.tahan_bila_mengalir is False
    hb = je.normalkan(je.Sel("hibrida", pindah_bila_kosong=None, tahan_bila_mengalir=True, satuan="isi_persen"))
    assert hb.pindah_bila_kosong is True and hb.tahan_bila_mengalir is True and hb.satuan == "isi_persen"
    assert hb.ambang_histeresis == 10.0
    wt = je.normalkan(je.Sel("waktu_tetap", tahan_bila_mengalir=True, pindah_bila_kosong=False))
    assert wt.pindah_bila_kosong is None and wt.tahan_bila_mengalir is None
    with pytest.raises(ValueError):
        je.normalkan(je.Sel("max_pressure", tahan_bila_mengalir="ya"))


def test_id_run_lama_tetap_sama_dan_k20_bawaan_id_baru():
    # id dari sumo/hasil/uji_singkat (dibuat sebelum field baru ada; MP saat itu tanpa K20)
    assert je.id_sel(je.Sel("waktu_tetap", "x0.90")) == "waktu_tetap_x0.90_c84b57aa"
    assert je.id_sel(je.Sel("teraktuasi", "x1.05")) == "teraktuasi_x1.05_2ba2237f"
    assert je.id_sel(je.Sel("max_pressure", "x0.90", pindah_bila_kosong=False)) == "max_pressure_x0.90_0603b33f"
    assert je.id_sel(je.Sel("hibrida", "x1.05", pindah_bila_kosong=False)) == "hibrida_x1.05_72aa70b8"
    baru = je.id_sel(je.Sel("max_pressure", "x0.90"))
    assert baru != "max_pressure_x0.90_0603b33f" and baru.startswith("max_pressure_x0.90_")
    assert "_tahan_" in je.id_sel(je.Sel("max_pressure", tahan_bila_mengalir=True))
    assert "_isi_persen_" in je.id_sel(je.Sel("max_pressure", satuan="isi_persen"))
    # JSON lama tanpa field baru dibaca sebagai perilaku lama
    lama = {k: v for k, v in je.asdict(je.normalkan(je.Sel("max_pressure", "x0.90"))).items()
            if k not in je.FIELD_BARU_NILAI_LAMA}
    d = je.sel_dari_json(lama)
    assert d["pindah_bila_kosong"] is False and d["tahan_bila_mengalir"] is False
    assert je.id_sel(je.Sel(**d)) == "max_pressure_x0.90_0603b33f"
    assert je.sel_dari_json({"algoritma": "waktu_tetap"})["pindah_bila_kosong"] is None


def test_param_algoritma_field_baru():
    mp = je.param_algoritma(je.Sel("max_pressure", satuan="isi_persen", tahan_bila_mengalir=True))
    assert (mp.satuan, mp.pindah_bila_kosong, mp.tahan_bila_mengalir) == ("isi_persen", True, True)
    assert not je.param_algoritma(je.Sel("max_pressure", pindah_bila_kosong=False)).pindah_bila_kosong
    hb = je.param_algoritma(je.Sel("hibrida", tahan_bila_mengalir=True, pindah_bila_kosong=False))
    assert hb.mp.tahan_bila_mengalir and not hb.mp.pindah_bila_kosong


def test_preset_penyetelan():
    mp = je.bentuk_matriks(je.PRESET["setel_mp"])
    assert len(mp) == (1 + 5) * 3 * 5 and je.periksa_seed({r.seed for r in mp}) == "penyetelan"
    huruf = {je.huruf_varian_mp(je.asdict(r.sel)) for r in mp if r.sel.algoritma == "max_pressure"}
    assert huruf == {"a", "b", "c", "d", "b+c"}
    assert all(r.sel.pindah_bila_kosong for r in mp if r.sel.algoritma == "max_pressure")
    assert all(je.sensor_ideal(r.sel) and r.sel.belok_kiri == "ikut_lampu" and r.sel.skema == "simetris" for r in mp)
    assert {r.sel.permintaan for r in mp} == {"x0.90", "x1.05", "jamsibuk"}
    hb = je.bentuk_matriks(je.PRESET["setel_hibrida"])
    assert len(hb) == 3 * 3 * 5
    assert {r.sel.macet_per_kaki for r in hb if r.sel.algoritma == "hibrida"} == {True, False}
    assert {je.huruf_varian_mp(je.asdict(r.sel)) for r in hb if r.sel.algoritma == "hibrida"} == {"a"}
    # varian MP terpilih lewat --atur; waktu tetap tidak berubah (id sama)
    hc = je.bentuk_matriks(je.PRESET["setel_hibrida"], atur={"satuan": "isi_persen", "tahan_bila_mengalir": True})
    assert {je.huruf_varian_mp(je.asdict(r.sel)) for r in hc if r.sel.algoritma == "hibrida"} == {"b+c"}
    assert {r.id for r in hc if r.sel.algoritma == "waktu_tetap"} == {r.id for r in hb if r.sel.algoritma == "waktu_tetap"}


def test_bawaan_atur_kalah_dari_blok_atur_menang():
    runs = je.bentuk_matriks(je.PRESET["A_varian"], bawaan_atur={"satuan": "isi_persen", "macet_per_kaki": False})
    mp = [r.sel for r in runs if r.sel.algoritma in ("max_pressure", "hibrida")]
    assert {s.satuan for s in mp} == {"isi_persen", "pcu"}  # blok PCU tetap PCU
    assert all(s.macet_per_kaki is False for s in mp if s.algoritma == "hibrida")
    assert len(runs) == len(je.bentuk_matriks(je.PRESET["A_varian"]))
    semua = je.bentuk_matriks(je.PRESET["A_varian"], atur={"satuan": "isi_persen"})
    assert {r.sel.satuan for r in semua if r.sel.algoritma == "max_pressure"} == {"isi_persen"}
    with pytest.raises(ValueError):
        je.bentuk_matriks(je.PRESET["A_utama"], bawaan_atur={"warna": 1})


def test_label_varian():
    assert je.label_varian(je.asdict(je.normalkan(je.Sel("max_pressure", zona="ideal")))).startswith("MP (d) ")
    t = je.label_varian(je.asdict(je.normalkan(je.Sel("hibrida", macet_per_kaki=False, satuan="isi_persen"))))
    assert t.startswith("hibrida macet kaki mana saja; MP (c) isi zona")
    assert "tanpa K20" in je.label_varian({"algoritma": "max_pressure", "satuan": "persen", "zona": "kamera"})
    assert je.label_varian({"algoritma": "waktu_tetap", "wt_kejenuhan": 0.75}) == "waktu tetap, rencana X 0.75"
    # nilai dari CSV (teks)
    assert je.huruf_varian_mp({"algoritma": "max_pressure", "satuan": "persen", "zona": "kamera",
                               "pindah_bila_kosong": "True", "tahan_bila_mengalir": "True"}) == "b"


def test_banding_setel_mp_pasangan_waktu_tetap_ditemukan_untuk_semua_varian(tmp_path):
    runs = je.bentuk_matriks(je.PRESET["setel_mp"])
    for r in runs:
        je.tulis_json_atomik(je.path_json_run(tmp_path, r.id), _hasil_palsu(r, 50.0 + r.seed - 100))
    je.tulis_ringkasan(tmp_path)
    import csv

    with open(tmp_path / "banding_waktu_tetap.csv", encoding="utf-8") as f:
        bd = [b for b in csv.DictReader(f) if b["metrik"] == "tundaan_rata_s"]
    assert len(bd) == 5 * 3
    assert all(b["n_pasangan"] == "5" and b["varian"].startswith("MP (") for b in bd)
    with open(tmp_path / "per_run.csv", encoding="utf-8") as f:
        assert "varian" in next(csv.DictReader(f))


def test_baris_per_run_json_lama_tanpa_field_baru():
    r = je.Run(je.normalkan(je.Sel("max_pressure", "x0.90", pindah_bila_kosong=False)), 0)
    h = _hasil_palsu(r)
    for k in je.FIELD_BARU_NILAI_LAMA:
        del h["sel"][k]
    b = je.baris_per_run(h)
    assert b["pindah_bila_kosong"] is False and "tanpa K20" in b["varian"] and b["pindah_k20"] is None


def test_pelacak_hitung_pindah_k20_dan_tahan_mengalir():
    def putuskan(bacaan, keadaan, param):
        if bacaan.waktu < 1000:
            return Aksi(True, "max pressure (persen): ...; hijau kosong, fase lain berisi -> pindah"), keadaan
        return Aksi(False, "max pressure (persen): ...; celah U 0 s < 3 s (masih mengalir) -> pertahankan"), keadaan

    pl = je.Pelacak(putuskan, pemanasan=600)
    for t in (500, 700, 800, 1200):
        pl(_bacaan(t, 0, [0, 10, 0, 0]), None, None)
    r = pl.ringkas(4200)
    assert r["pindah_aturan_k20"] == 2 and r["tahan_masih_mengalir"] == 1


# ---------------------------------------------------------------- D2 isi zona, D3 celah teraktuasi (17 Nov 2026)
LAMA_ISI = {"isi_celah_m": 10.0, "isi_pita_m": 0.0}


def test_normalkan_field_isi_zona_dan_celah_teraktuasi():
    c = je.normalkan(je.Sel("max_pressure", satuan="isi_persen"))
    assert (c.isi_celah_m, c.isi_pita_m, c.celah_teraktuasi_s) == (3.0, 1.5, None)  # bawaan = setara QueueMeter
    assert je.normalkan(je.Sel("hibrida", satuan="isi_persen", isi_pita_m=None)).isi_pita_m == 1.5
    a = je.normalkan(je.Sel("max_pressure", isi_celah_m=10.0))  # satuan persen: isi zona tidak berlaku
    assert a.isi_celah_m is None and a.isi_pita_m is None
    ta = je.normalkan(je.Sel("teraktuasi", isi_pita_m=0.0))
    assert ta.celah_teraktuasi_s == 3.0 and ta.isi_pita_m is None
    assert je.normalkan(je.Sel("waktu_tetap", celah_teraktuasi_s=2.0)).celah_teraktuasi_s is None
    with pytest.raises(ValueError):
        je.normalkan(je.Sel("teraktuasi", celah_teraktuasi_s=0.0))
    with pytest.raises(ValueError):
        je.normalkan(je.Sel("max_pressure", satuan="isi_persen", isi_pita_m=-1.0))


def test_id_run_lama_tetap_dan_definisi_isi_baru_id_baru():
    # id dari sumo/hasil/setel_mp dan setel_hibrida (definisi isi zona lama: celah 10 m tanpa pita)
    lama_c = je.Sel("max_pressure", "x0.90", satuan="isi_persen", **LAMA_ISI)
    assert je.id_sel(lama_c) == "max_pressure_x0.90_isi_persen_5090c1fe"
    assert je.id_sel(je.Sel("max_pressure", "jamsibuk", satuan="isi_persen", tahan_bila_mengalir=True,
                            **LAMA_ISI)) == "max_pressure_jamsibuk_isi_persen_tahan_7dbfd4c6"
    hb = {je.id_sel(je.Sel("hibrida", "x1.05", satuan="isi_persen", macet_per_kaki=m, **LAMA_ISI)) for m in (True, False)}
    assert hb == {"hibrida_x1.05_isi_persen_704620c5", "hibrida_x1.05_isi_persen_8a5ba5cb"}
    # bawaan baru (D2) -> id baru; sel tanpa isi zona tidak berubah
    baru = je.id_sel(je.Sel("max_pressure", "x0.90", satuan="isi_persen"))
    assert baru != je.id_sel(lama_c) and baru.startswith("max_pressure_x0.90_isi_persen_")
    assert je.id_sel(je.Sel("waktu_tetap", "x0.90")) == "waktu_tetap_x0.90_c84b57aa"
    assert je.id_sel(je.Sel("max_pressure", "x0.90", pindah_bila_kosong=False)) == "max_pressure_x0.90_0603b33f"
    # teraktuasi celah 3 s = id lama; celah lain = id baru
    assert je.id_sel(je.Sel("teraktuasi", "x1.05", celah_teraktuasi_s=3.0)) == "teraktuasi_x1.05_2ba2237f"
    assert je.id_sel(je.Sel("teraktuasi", "x1.05", celah_teraktuasi_s=2.0)) != "teraktuasi_x1.05_2ba2237f"


def test_json_lama_tanpa_field_isi_dibaca_sebagai_definisi_lama():
    sel = je.asdict(je.normalkan(je.Sel("max_pressure", "x0.90", satuan="isi_persen", **LAMA_ISI)))
    for k in ("isi_celah_m", "isi_pita_m", "celah_teraktuasi_s"):
        del sel[k]
    d = je.sel_dari_json(sel)
    assert (d["isi_celah_m"], d["isi_pita_m"], d["celah_teraktuasi_s"]) == (10.0, 0.0, None)
    assert je.id_sel(je.Sel(**d)) == "max_pressure_x0.90_isi_persen_5090c1fe"
    assert "(lama: celah 10 m, tanpa pita)" in je.label_varian(sel)
    ta = je.sel_dari_json({"algoritma": "teraktuasi", "satuan": None})
    assert ta["celah_teraktuasi_s"] == 3.0 and ta["isi_celah_m"] is None
    assert je.label_varian({"algoritma": "teraktuasi"}) == "teraktuasi, celah 3 s"
    r = je.Run(je.normalkan(je.Sel("max_pressure", "x0.90", satuan="isi_persen", **LAMA_ISI)), 100)
    h = _hasil_palsu(r)
    for k in ("isi_celah_m", "isi_pita_m", "celah_teraktuasi_s"):  # JSON setel_mp: K20 ada, field D2/D3 belum
        del h["sel"][k]
    b = je.baris_per_run(h)
    assert b["isi_celah_m"] == 10.0 and b["isi_pita_m"] == 0.0 and b["varian"].startswith("MP (c) isi zona % (lama")


def test_label_param_dan_opsi_isi():
    t = je.label_varian(je.asdict(je.normalkan(je.Sel("max_pressure", satuan="isi_persen"))))
    assert t.startswith("MP (c) isi zona % (pita 1.5 m, celah 3 m), zona 30 m")
    assert je.label_varian(je.asdict(je.normalkan(je.Sel("teraktuasi", celah_teraktuasi_s=2)))) == "teraktuasi, celah 2 s"
    assert je.param_algoritma(je.Sel("teraktuasi", celah_teraktuasi_s=4.0)).celah_maks_s == 4.0
    assert je.param_algoritma(je.Sel("teraktuasi")).celah_maks_s == 3.0
    assert je.opsi_isi(je.Sel("max_pressure", satuan="isi_persen")) == {"isi_celah_m": 3.0, "isi_pita_m": 1.5}
    assert je.opsi_isi(je.Sel("hibrida", satuan="isi_persen", **LAMA_ISI)) == LAMA_ISI
    assert je.opsi_isi(je.Sel("teraktuasi")) == {}
    # --atur untuk mengulang definisi lama
    runs = je.bentuk_matriks(je.PRESET["setel_mp_d2"], atur=je.urai_atur(["isi_celah_m=10", "isi_pita_m=0"]))
    mp = {r.id for r in runs if r.sel.algoritma == "max_pressure" and r.seed == 100}
    assert "max_pressure_x0.90_isi_persen_5090c1fe_s100" in mp


def test_preset_d2_dan_d3():
    d2 = je.bentuk_matriks(je.PRESET["setel_mp_d2"])
    assert len(d2) == 3 * 3 * 5 and je.periksa_seed({r.seed for r in d2}) == "penyetelan"
    alg = [r.sel for r in d2 if r.sel.algoritma != "waktu_tetap"]
    assert all(s.satuan == "isi_persen" and (s.isi_celah_m, s.isi_pita_m) == (3.0, 1.5) for s in alg)
    assert {s.macet_per_kaki for s in alg if s.algoritma == "hibrida"} == {False}
    assert all(je.sensor_ideal(r.sel) and r.sel.zona == "kamera" for r in d2)
    d3 = je.bentuk_matriks(je.PRESET["setel_teraktuasi"])
    assert len(d3) == (1 + 3) * 3 * 5 and je.periksa_seed({r.seed for r in d3}) == "penyetelan"
    assert {r.sel.celah_teraktuasi_s for r in d3 if r.sel.algoritma == "teraktuasi"} == {2.0, 3.0, 4.0}
    assert {r.sel.permintaan for r in d3} == {"x0.90", "x1.05", "jamsibuk"}
    # waktu tetap sama dengan setel_mp (id sama; folder berbeda)
    wt = {r.id for r in je.bentuk_matriks(je.PRESET["setel_mp"]) if r.sel.algoritma == "waktu_tetap"}
    assert {r.id for r in d3 if r.sel.algoritma == "waktu_tetap"} == wt


def test_rute_cocok_abaikan_atribut_kosmetik(tmp_path):
    import buat_permintaan as bp

    p = tmp_path / "r.rou.xml"
    bp.tulis_rute([(1.0, "U", "motor", "lurus")], p)
    teks = p.read_text(encoding="utf-8")
    import re

    tanpa = re.sub(r' (guiShape|color)="[^"]*"', "", teks)
    p.write_text(tanpa, encoding="utf-8")
    assert je.rute_cocok(p)  # berkas lama tanpa guiShape/color tetap dipakai
    p.write_text(re.sub(r'<vType id="motor"', '<vType id="motor" color="1,2,3" guiShape="bus"', tanpa, count=1),
                 encoding="utf-8")
    assert je.rute_cocok(p)
    p.write_text(tanpa.replace('minGap="0.5"', 'minGap="0.9"', 1), encoding="utf-8")
    assert not je.rute_cocok(p)  # atribut perilaku tetap diperiksa
    assert je.atribut_vtype('<vType id="a" color="1" tau="1.0"/>') == {"id": "a", "tau": "1.0"}
