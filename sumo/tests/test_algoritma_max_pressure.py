"""Tes Max Pressure urutan tetap, sintetis tanpa SUMO."""
import pytest

from algoritma import max_pressure as mp
from bantu_algoritma import bacaan


def _p(ambang=10.0, satuan="persen", kiri=True):
    return mp.Param(satuan=satuan, ambang_histeresis=ambang, belok_kiri_ikut_lampu=kiri)


def test_tekanan_fase_sama_dengan_antrean_kaki():
    b = bacaan(0, 0, 10, persen=(30, 50, 20, 10), meter=(60, 100, 40, 20), pcu=(3, 5, 2, 1))
    assert mp.tekanan_fase(b, _p()) == (30.0, 50.0, 20.0, 10.0)
    assert mp.tekanan_fase(b, _p(satuan="meter")) == (60.0, 100.0, 20.0 * 2, 20.0)
    assert mp.tekanan_fase(b, _p(satuan="pcu")) == (3.0, 5.0, 2.0, 1.0)


def test_pindah_bila_kalah_jauh_dari_fase_lain():
    aksi, k = mp.putuskan(bacaan(0, 0, 10, persen=(30, 50, 20, 10)), None, _p())
    assert aksi.pindah and k is None


def test_pertahankan_bila_fase_berjalan_terbesar():
    aksi, _ = mp.putuskan(bacaan(0, 1, 10, persen=(30, 50, 20, 10)), None, _p())
    assert not aksi.pindah


@pytest.mark.parametrize(
    "antrean_hijau, harap",
    [
        (40.0, False),  # selisih 10 = tepat di ambang -> dipertahankan
        (45.0, False),  # selisih 5 < ambang
        (39.9, True),  # selisih 10,1 > ambang
        (0.0, True),
    ],
)
def test_histeresis(antrean_hijau, harap):
    b = bacaan(0, 2, 15, persen=(50, 20, antrean_hijau, 0))
    assert mp.putuskan(b, None, _p(ambang=10.0))[0].pindah is harap


def test_ambang_nol_dan_seri():
    b = bacaan(0, 0, 10, persen=(20, 20, 20, 20))
    assert not mp.putuskan(b, None, _p(ambang=0.0))[0].pindah  # seri = tidak kalah
    b = bacaan(0, 0, 10, persen=(20, 20.5, 0, 0))
    assert mp.putuskan(b, None, _p(ambang=0.0))[0].pindah


def test_varian_satuan_pcu_bisa_beda_keputusan():
    # % zona sama (50 vs 50), tetapi kaki T berisi kendaraan besar: PCU 10 vs 2
    b = bacaan(0, 0, 10, persen=(50, 50, 0, 0), pcu=(2, 10, 0, 0))
    assert not mp.putuskan(b, None, _p(satuan="persen"))[0].pindah
    assert mp.putuskan(b, None, _p(ambang=2.0, satuan="pcu"))[0].pindah
    assert mp.param_awal("pcu").ambang_histeresis == mp.AMBANG_AWAL["pcu"]


def test_varian_meter():
    b = bacaan(0, 0, 10, persen=(50, 50, 0, 0), meter=(40, 80, 0, 0))
    assert mp.putuskan(b, None, _p(satuan="meter"))[0].pindah
    assert not mp.putuskan(b, None, _p(ambang=40.0, satuan="meter"))[0].pindah


def test_belok_kiri_param_ada_tetapi_belum_berpengaruh():
    # sensor hanya memberi antrean per kaki: tanpa data per gerakan, param ini tidak mengubah tekanan
    b = bacaan(0, 0, 10, persen=(30, 50, 20, 10))
    assert mp.tekanan_fase(b, _p(kiri=False)) == mp.tekanan_fase(b, _p(kiri=True))
    assert mp.putuskan(b, None, _p(kiri=False))[0].pindah == mp.putuskan(b, None, _p(kiri=True))[0].pindah


def test_fase_tekanan_tertinggi_untuk_urutan_bebas():
    assert mp.fase_tekanan_tertinggi(bacaan(0, 0, 10, persen=(10, 20, 60, 30)), _p()) == 2
    # seri: fase pertama sesudah fase berjalan (B=3 berjalan -> U lalu T)
    assert mp.fase_tekanan_tertinggi(bacaan(0, 3, 10, persen=(40, 40, 0, 40)), _p()) == 0
    assert mp.fase_tekanan_tertinggi(bacaan(0, 1, 10, persen=(40, 40, 0, 40)), _p()) == 3


# ---------------------------------------------------------------- K20: pindah bila antrean fase hijau kosong
def test_k20_hijau_kosong_dan_fase_lain_berisi_pindah_walau_di_bawah_ambang():
    b = bacaan(0, 0, 10, persen=(0, 5, 0, 0))  # selisih 5 < ambang 10
    assert mp.Param().pindah_bila_kosong is True  # bawaan sejak 16 Nov 2026
    aksi, _ = mp.putuskan(b, None, _p())
    assert aksi.pindah and "hijau kosong" in aksi.alasan
    # False = perilaku lama: dipertahankan (selisih 5 <= ambang 10)
    assert not mp.putuskan(b, None, mp.Param(pindah_bila_kosong=False))[0].pindah


def test_k20_semua_fase_kosong_pertahankan():
    b = bacaan(0, 2, 10, persen=(0, 0, 0, 0))
    assert not mp.putuskan(b, None, _p())[0].pindah
    assert not mp.putuskan(b, None, mp.Param(pindah_bila_kosong=False))[0].pindah


def test_k20_hijau_tidak_kosong_aturan_histeresis_biasa():
    b = bacaan(0, 0, 10, persen=(0.5, 5, 0, 0))
    assert not mp.putuskan(b, None, _p())[0].pindah  # 0,5 % bukan kosong


def test_k20_memakai_satuan_yang_dipakai():
    # % antrean kaki hijau 0, tetapi PCU kaki hijau > 0: dengan satuan PCU tidak kosong
    b = bacaan(0, 0, 10, persen=(0, 5, 0, 0), pcu=(1.0, 1.5, 0, 0))
    assert mp.putuskan(b, None, _p())[0].pindah
    assert not mp.putuskan(b, None, _p(ambang=2.0, satuan="pcu"))[0].pindah


# ---------------------------------------------------------------- K23 b: tahan selama masih mengalir
def test_k23b_tahan_selama_celah_kurang_dari_3_s():
    b = bacaan(0, 0, 10, persen=(0, 100, 100, 100), celah=(1.0, 99, 99, 99))
    assert mp.putuskan(b, None, _p())[0].pindah  # bawaan: tidak ditahan
    aksi, _ = mp.putuskan(b, None, mp.Param(tahan_bila_mengalir=True))
    assert not aksi.pindah and "mengalir" in aksi.alasan
    # tepat 3 s = tidak mengalir lagi -> aturan biasa (K20: hijau kosong, lain berisi -> pindah)
    b3 = bacaan(0, 0, 10, persen=(0, 100, 100, 100), celah=(3.0, 0, 0, 0))
    assert mp.putuskan(b3, None, mp.Param(tahan_bila_mengalir=True))[0].pindah
    assert mp.CELAH_MENGALIR_S == 3.0


def test_k23b_tetap_tunduk_hijau_maks_pembungkus():
    from pembungkus import Algoritma, ParamLampu, PengendaliLampu

    param = mp.Param(tahan_bila_mengalir=True)
    pg = PengendaliLampu(Algoritma("mp_tahan", mp.putuskan, None, param), ParamLampu())

    def buat(st):  # kendaraan terus mengalir di kaki hijau, kaki lain penuh
        celah = tuple(0.0 if i == st["fase_hijau"] else 99.0 for i in range(4))
        persen = tuple(0.0 if i == st["fase_hijau"] else 100.0 for i in range(4))
        return bacaan(0, st["fase_hijau"], st["lama_tahap_s"], persen=persen, celah=celah)

    for t in range(1, 601):
        pg.maju(1.0)
        pg.langkah(float(t), buat)
    # algoritma tidak pernah memotong; hijau berakhir hanya karena hijau maks (60 s) atau penjaga merah terlama
    assert pg.log[0].lama_hijau_s == 60.0 and pg.log[0].alasan == "hijau_maks"
    assert all(e.lama_hijau_s <= 60.0 for e in pg.log)
    assert "algoritma" not in pg.n_pindah_alasan and pg.n_pindah_alasan["hijau_maks"] >= 1
    assert pg.merah_terlama_teramati <= 150.0


# ---------------------------------------------------------------- K23 c: tekanan = isi zona
def test_k23c_tekanan_dari_isi_zona():
    # antrean (berhenti) sama 0, tetapi isi zona (bergerak juga) berbeda
    b = bacaan(0, 0, 10, persen=(0, 0, 0, 0), isi=(60, 20, 0, 0))
    p = mp.param_awal("isi_persen")
    assert p.ambang_histeresis == mp.AMBANG_AWAL["isi_persen"]
    assert mp.tekanan_fase(b, p) == (60.0, 20.0, 0.0, 0.0)
    assert not mp.putuskan(b, None, p)[0].pindah  # hijau masih berisi kendaraan yang mengalir
    b2 = bacaan(0, 0, 10, persen=(0, 0, 0, 0), isi=(10, 40, 0, 0))
    assert mp.putuskan(b2, None, p)[0].pindah


def test_param_tidak_sah():
    with pytest.raises(ValueError):
        mp.Param(satuan="kendaraan")
    with pytest.raises(ValueError):
        mp.Param(ambang_histeresis=-1.0)
