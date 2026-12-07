"""Tes hibrida (waktu tetap saat normal, Max Pressure saat macet) dan determinisme semua algoritma, tanpa SUMO."""
import pytest

from algoritma import ALGORITMA, hibrida as hb, max_pressure as mp, teraktuasi, waktu_tetap as wt
from bantu_algoritma import bacaan, simulasikan

RENCANA = wt.Param(hijau_s=(15.0, 20.0, 25.0, 30.0))


def _param(**kw):
    return hb.Param(wt=RENCANA, mp=mp.Param(ambang_histeresis=10.0), **kw)


def _jalankan(param, keadaan, langkah):
    """langkah: daftar (waktu, fase, lama, persen). Kembalikan daftar (aksi, keadaan) tiap langkah."""
    hasil = []
    for t, fase, lama, persen in langkah:
        aksi, keadaan = hb.putuskan(bacaan(t, fase, lama, persen=persen), keadaan, param)
        hasil.append((aksi, keadaan))
    return hasil


def test_masuk_macet_setelah_120_s_dan_tidak_di_tengah_hijau():
    p = _param()
    k0 = hb.keadaan_awal(p)
    assert k0.mode == "normal"
    h = _jalankan(p, k0, [
        (10, 0, 10, (90, 0, 0, 0)),  # U >= 80 mulai t = 10
        (129, 1, 10, (90, 0, 0, 0)),  # 119 s: belum
        (130, 1, 11, (90, 0, 0, 0)),  # 120 s: syarat terpenuhi di tengah hijau T -> ditunda
        (140, 2, 10, (90, 0, 0, 0)),  # fase berikutnya: mode macet berlaku
    ])
    (a1, k1), (a2, k2), (a3, k3), (a4, k4) = h
    assert k1.mode == "normal" and k1.mode_tertunda is None
    assert k2.mode == "normal" and k2.mode_tertunda is None
    # tengah hijau T: tetap waktu tetap (hijau 11 s < rencana 20 s -> tidak pindah), walau MP akan memilih pindah
    assert k3.mode == "normal" and k3.mode_tertunda == "macet" and not a3.pindah
    assert mp.putuskan(bacaan(130, 1, 11, persen=(90, 0, 0, 0)), None, p.mp)[0].pindah
    # awal fase S: Max Pressure (S 0 vs U 90 -> pindah), padahal rencana S 25 s belum tercapai
    assert k4.mode == "macet" and k4.mode_tertunda is None and a4.pindah
    assert k4.jumlah_ganti == 1
    assert "hibrida[macet]" in a4.alasan


def test_syarat_tepat_120_di_awal_fase_langsung_berlaku():
    p = _param()
    h = _jalankan(p, hb.keadaan_awal(p), [(10, 0, 10, (80, 0, 0, 0)), (130, 1, 10, (80, 0, 0, 0))])
    assert h[-1][1].mode == "macet"  # 80 = X termasuk "di atas"


def test_pencacah_macet_ulang_bila_terputus():
    p = _param()
    h = _jalankan(p, hb.keadaan_awal(p), [
        (10, 0, 10, (90, 0, 0, 0)),
        (60, 0, 60, (79.9, 0, 0, 0)),  # turun di bawah X -> pencacah ulang
        (130, 1, 10, (90, 0, 0, 0)),  # mulai lagi t = 130
        (249, 2, 10, (90, 0, 0, 0)),  # 119 s
        (250, 2, 11, (90, 0, 0, 0)),  # 120 s -> tertunda
    ])
    assert [k.mode_tertunda for _, k in h] == [None, None, None, None, "macet"]
    assert all(k.mode == "normal" for _, k in h)


def test_macet_per_kaki_atau_kaki_mana_saja():
    langkah = [
        (0, 0, 10, (90, 0, 0, 0)),
        (60, 1, 10, (30, 90, 0, 0)),
        (125, 2, 10, (0, 30, 90, 0)),  # tiap kaki di atas X < 120 s, tetapi selalu ada kaki di atas X
    ]
    per_kaki = _jalankan(_param(), hb.keadaan_awal(_param()), langkah)
    assert per_kaki[-1][1].mode == "normal"
    p2 = _param(macet_per_kaki=False)
    bebas = _jalankan(p2, hb.keadaan_awal(p2), langkah)
    assert bebas[-1][1].mode == "macet"


def test_keluar_normal_setelah_120_s_semua_di_bawah_y():
    p = _param()
    k0 = hb.keadaan_awal(p, mode="macet")
    h = _jalankan(p, k0, [
        (0, 0, 10, (40, 40, 40, 40)),
        (60, 0, 60, (40, 50, 40, 40)),  # T = 50 tidak < Y -> pencacah ulang
        (70, 1, 10, (40, 40, 40, 40)),  # mulai lagi t = 70
        (189, 2, 10, (40, 40, 40, 40)),  # 119 s: belum
        (190, 2, 11, (40, 40, 40, 40)),  # 120 s: tertunda, hijau S tetap MP
        (200, 3, 10, (40, 40, 40, 40)),  # fase B: waktu tetap, rencana B 30 s
    ])
    modes = [(k.mode, k.mode_tertunda) for _, k in h]
    assert modes[:4] == [("macet", None)] * 4
    assert modes[4] == ("macet", "normal")
    assert modes[5] == ("normal", None)
    assert not h[5][0].pindah  # 10 s < rencana 30 s
    assert "waktu tetap" in h[5][0].alasan


def test_pencacah_keluar_mulai_dari_nol_setelah_masuk_macet():
    # syarat macet terpenuhi (tertunda), antrean turun sebelum fase berakhir: semua < Y sudah dicacah sejak t = 135,
    # tetapi pencacah keluar dimulai ulang saat masuk macet (t = 260), jadi kembali normal paling cepat t = 380.
    # (lama hijau di sini sengaja tidak realistis; algoritma tidak menegakkan hijau maks)
    p = _param()
    h = _jalankan(p, hb.keadaan_awal(p), [
        (10, 0, 10, (90, 0, 0, 0)),
        (130, 0, 130, (90, 0, 0, 0)),  # tertunda
        (135, 0, 135, (10, 10, 10, 10)),  # masih fase U, masih normal; semua < Y mulai t = 135
        (260, 1, 10, (10, 10, 10, 10)),  # awal fase T: masuk macet, pencacah keluar mulai t = 260
        (379, 2, 10, (10, 10, 10, 10)),  # 119 s sejak masuk macet: belum
        (380, 3, 10, (10, 10, 10, 10)),  # 120 s, awal fase B -> normal
    ])
    assert [k.mode for _, k in h] == ["normal", "normal", "normal", "macet", "macet", "normal"]
    assert h[3][1].sejak_bawah == 260.0


def test_simulasi_jam_sibuk_urutan_dan_mode_per_fase():
    p = _param()

    def isi(t, fase, lama):
        return {"persen": (90, 90, 90, 90) if t < 300 else (10, 10, 10, 10)}

    log, k = simulasikan(hb, p, hb.keadaan_awal(p), isi, 1200)
    assert [f["fase"] for f in log] == [i % 4 for i in range(len(log))]
    # mode tidak pernah berganti di tengah hijau
    assert all(len(set(f["mode"])) == 1 for f in log)
    mode = [f["mode"][0] for f in log]
    awal_macet = mode.index("macet")
    kembali = mode.index("normal", awal_macet)
    assert awal_macet > 0 and kembali > awal_macet and "macet" not in mode[kembali:]
    # fase normal (sebelum dan sesudah macet) memakai hijau rencana fasenya sendiri; urutan dilanjutkan, bukan dari U
    for f, m in zip(log, mode):
        if m == "normal":
            assert f["hijau"] == RENCANA.hijau_s[f["fase"]]
    assert log[kembali]["fase"] == (log[kembali - 1]["fase"] + 1) % 4
    # jeda: antrean turun di t = 300, jadi kembali normal paling cepat pada keputusan t >= 420
    assert log[kembali]["mulai"] + 10 >= 420
    assert log[awal_macet]["mulai"] + 10 >= 10 + 120
    assert k.jumlah_ganti == 2


def test_param_dan_keadaan_tidak_sah():
    with pytest.raises(ValueError):
        _param(ambang_macet=40.0, ambang_normal=50.0)
    with pytest.raises(ValueError):
        hb.keadaan_awal(_param(), mode="lain")


def test_param_awal_memakai_rencana_sedang():
    p = hb.param_awal()
    assert p.wt == wt.param_awal()
    assert (p.ambang_macet, p.ambang_normal, p.jeda_s) == (80.0, 50.0, 120.0)


# ------------------------------------------------------------------ determinisme
def _isi_berubah(t, fase, lama):
    # pola tetap (tanpa acak) yang membuat semua algoritma bergerak
    persen = tuple(float((int(t) * 7 + 23 * j) % 101) for j in range(4))
    celah = tuple(float((int(t) + 3 * j) % 6) for j in range(4))
    return {"persen": persen, "pcu": tuple(v / 7 for v in persen), "celah": celah}


@pytest.mark.parametrize("nama", sorted(ALGORITMA))
def test_determinisme_dan_urutan_dict(nama):
    modul = ALGORITMA[nama]
    param = modul.param_awal()
    hasil = []
    for urutan in (("U", "T", "S", "B"), ("U", "T", "S", "B"), ("B", "S", "T", "U"), ("T", "B", "U", "S")):
        log, k = simulasikan(modul, param, modul.keadaan_awal(param), _isi_berubah, 1500, urutan_kaki=urutan)
        hasil.append((log, k))
    assert all(h == hasil[0] for h in hasil[1:])


def test_registri_algoritma_lengkap():
    assert set(ALGORITMA) == {"waktu_tetap", "teraktuasi", "max_pressure", "hibrida"}
    for modul in ALGORITMA.values():
        for nama in ("Param", "param_awal", "keadaan_awal", "putuskan"):
            assert hasattr(modul, nama)
    assert teraktuasi.param_awal().celah_maks_s == 3.0


def test_k20_dan_k23_berlaku_di_mp_dalam_hibrida():
    # mode macet, hijau U kosong, T 5 % (di bawah ambang 10): K20 bawaan -> pindah; False -> dipertahankan
    b = bacaan(500, 0, 10, persen=(0, 5, 0, 0), celah=(1.0, 99, 99, 99))
    for mp_param, harap in [(mp.Param(ambang_histeresis=10.0), True),
                            (mp.Param(ambang_histeresis=10.0, pindah_bila_kosong=False), False),
                            (mp.Param(ambang_histeresis=10.0, tahan_bila_mengalir=True), False)]:
        p = hb.Param(wt=RENCANA, mp=mp_param)
        aksi, k = hb.putuskan(b, hb.keadaan_awal(p, mode="macet"), p)
        assert k.mode == "macet" and aksi.pindah is harap
    # satuan isi zona di dalam hibrida: tekanan dari isi, syarat mode tetap dari antrean %
    p = hb.Param(wt=RENCANA, mp=mp.param_awal("isi_persen"))
    aksi, _ = hb.putuskan(bacaan(500, 0, 10, persen=(0, 50, 0, 0), isi=(60, 50, 0, 0)), hb.keadaan_awal(p, "macet"), p)
    assert not aksi.pindah
