"""Tes sintetis rancangan jaringan dan program lampu (tanpa menjalankan netconvert)."""
import buat_jaringan as bj
import buat_permintaan as bp


def test_koneksi_16_dan_lajur():
    k = bj.daftar_koneksi()
    assert len(k) == 16
    for kaki in bj.URUTAN_KAKI:
        milik = [x for x in k if x["kaki"] == kaki]
        assert [(x["arah"], x["fromLane"]) for x in milik] == [("kiri", 0), ("lurus", 0), ("lurus", 1), ("kanan", 1)]


def test_tujuan_belok_sama_di_dua_modul():
    for kaki in bj.URUTAN_KAKI:
        for arah in ("kiri", "lurus", "kanan"):
            assert bj.tujuan_belok(kaki, arah) == bp.tujuan_belok(kaki, arah)


def test_fase_ikut_lampu_bergiliran():
    fase = bj.daftar_fase("ikut_lampu", 25)
    assert len(fase) == 12
    assert sum(d for d, _ in fase) == 4 * (25 + 3 + 2)
    for i, kaki in enumerate(bj.URUTAN_KAKI):
        hijau, kuning, merah = fase[3 * i : 3 * i + 3]
        assert (hijau[0], kuning[0], merah[0]) == (25, 3, 2)
        bagian = slice(4 * i, 4 * i + 4)
        assert hijau[1][bagian] == "GGGG"
        assert kuning[1][bagian] == "yyyy"
        assert set(merah[1]) == {"r"}
        # kaki lain merah saat kaki ini hijau
        assert hijau[1].count("G") == 4 and hijau[1].count("r") == 12


def test_fase_jalan_terus_kiri_tidak_ikut_lampu():
    fase = bj.daftar_fase("jalan_terus", 25)
    indeks_kiri = [i for i, x in enumerate(bj.daftar_koneksi()) if x["arah"] == "kiri"]
    for _, state in fase:
        for i in indeks_kiri:
            assert state[i] in "gG"  # tidak pernah merah/kuning
    # gerakan selain kiri sama dengan varian utama
    utama = bj.daftar_fase("ikut_lampu", 25)
    for (_, a), (_, b) in zip(fase, utama):
        assert all(a[i] == b[i] for i in range(16) if i not in indeks_kiri)
