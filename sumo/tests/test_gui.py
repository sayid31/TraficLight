"""Tes sintetis opsi sumo-gui (tanpa SUMO): baris perintah, argumen uji_singkat, penanganan jendela ditutup."""
import pytest

import sumo_umum
import uji_singkat
from pembungkus import JendelaDitutup, Perpindahan, baris_status, tutup_setelah_putus


@pytest.fixture
def biner_palsu(monkeypatch):
    monkeypatch.setattr(sumo_umum, "cari_biner", lambda nama: f"<{nama}>")


def test_perintah_tanpa_gui_tidak_berubah(biner_palsu):
    cmd = sumo_umum.perintah_sumo("net.xml", "rute.xml", 900, 0.8, 3, ["--x", "1"])
    assert cmd == [
        "<sumo>", "--net-file", "net.xml", "--route-files", "rute.xml", "--end", "900", "--step-length", "1",
        "--lateral-resolution", "0.8", "--time-to-teleport", "-1", "--collision.action", "warn", "--seed", "3",
        "--no-step-log", "true", "--duration-log.disable", "true", "--no-warnings", "true", "--x", "1",
    ]
    # jeda diabaikan tanpa gui
    assert sumo_umum.perintah_sumo("net.xml", "rute.xml", 900, 0.8, 3, ["--x", "1"], jeda_ms=250) == cmd


def test_perintah_gui(biner_palsu):
    tanpa = sumo_umum.perintah_sumo("net.xml", "rute.xml", 900, 0.8, 3, ["--x", "1"])
    cmd = sumo_umum.perintah_sumo("net.xml", "rute.xml", 900, 0.8, 3, ["--x", "1"], gui=True, jeda_ms=100)
    assert cmd[0] == "<sumo-gui>"
    assert cmd[cmd.index("--start") + 1] == "true"
    assert cmd[cmd.index("--quit-on-end") + 1] == "false"
    assert cmd[cmd.index("--delay") + 1] == "100"
    assert cmd[-2:] == ["--x", "1"]
    # selain biner dan opsi layar, sama dengan tanpa gui
    n = len(tanpa) - 2  # tanpa tambahan
    assert cmd[1:n] == tanpa[1:n]
    assert cmd[n:-2] == ["--start", "true", "--quit-on-end", "false", "--delay", "100"]


def test_perintah_gui_jeda_pecahan_dan_negatif(biner_palsu):
    cmd = sumo_umum.perintah_sumo("n", "r", gui=True, jeda_ms=12.5)
    assert cmd[cmd.index("--delay") + 1] == "12.5"
    cmd = sumo_umum.perintah_sumo("n", "r", gui=True)
    assert cmd[cmd.index("--delay") + 1] == "0"
    with pytest.raises(ValueError):
        sumo_umum.perintah_sumo("n", "r", gui=True, jeda_ms=-1)


def test_parser_uji_singkat_bawaan():
    a = uji_singkat.buat_parser().parse_args([])
    assert a.gui is False
    assert a.jeda == 100.0
    assert uji_singkat.buat_label(a) == "uji_x0.9_kamera_ideal_s0_900s"


def test_parser_uji_singkat_gui():
    a = uji_singkat.buat_parser().parse_args(["--gui", "--jeda", "40", "--algoritma", "hibrida", "--akhir", "1800",
                                              "--seed", "100"])
    assert a.gui is True
    assert a.jeda == 40.0
    assert uji_singkat.buat_label(a) == "hibrida_x0.9_kamera_ideal_s100_1800s_gui"


def test_label_gui_manual():
    p = uji_singkat.buat_parser()
    assert uji_singkat.buat_label(p.parse_args(["--gui", "--label", "coba"])) == "coba_gui"
    assert uji_singkat.buat_label(p.parse_args(["--gui", "--label", "coba_gui"])) == "coba_gui"
    assert uji_singkat.buat_label(p.parse_args(["--label", "coba"])) == "coba"


def test_baris_status():
    e = Perpindahan(1234.0, "U", 20.0, "hijau 20 >= rencana 20")
    b = baris_status(e, "T")
    assert "\n" not in b
    assert b.startswith("t=  1234 s")
    assert "hijau U selesai (20 s)" in b and "berikutnya T" in b and "alasan: hijau 20 >= rencana 20" in b
    assert "mode" not in b
    # hibrida: mode sudah ada di alasan -> tidak diulang; pindah paksa -> mode ditambahkan
    b = baris_status(Perpindahan(10.0, "S", 30.0, "hibrida[macet] tekanan"), "B", "macet")
    assert b.count("macet") == 1
    b = baris_status(Perpindahan(10.0, "S", 60.0, "hijau_maks"), "B", "normal")
    assert "mode normal" in b


def test_jendela_ditutup_pesan():
    e = JendelaDitutup(456.0)
    assert e.waktu == 456.0
    assert str(e) == "jendela ditutup, run dihentikan di detik 456; metrik tidak ditulis"


class SoketPalsu:
    def __init__(self):
        self.ditutup = False

    def close(self):
        self.ditutup = True


class KoneksiPalsu:
    def __init__(self):
        self._socket = SoketPalsu()
        self.ditutup = False

    def close(self, wait=True):
        if self._socket is not None:
            raise OSError("soket mati")
        self.ditutup = True


class TraciPalsu:
    """Meniru modul traci: close() gagal bila soket belum dilepas (pengiriman perintah tutup gagal)."""

    def __init__(self, close_berhasil):
        self.close_berhasil = close_berhasil
        self.conn = KoneksiPalsu()
        self.label_diminta = None

    def close(self, wait=True):
        if not self.close_berhasil:
            raise OSError("soket mati")
        self.conn.ditutup = True

    def getConnection(self, label="default"):
        self.label_diminta = label
        return self.conn


def test_tutup_setelah_putus_close_biasa():
    tr = TraciPalsu(close_berhasil=True)
    tutup_setelah_putus(tr, "x")
    assert tr.conn.ditutup and tr.label_diminta is None


def test_tutup_setelah_putus_soket_mati():
    tr = TraciPalsu(close_berhasil=False)
    sok = tr.conn._socket
    tutup_setelah_putus(tr, "x")
    assert tr.label_diminta == "x"
    assert sok.ditutup and tr.conn._socket is None and tr.conn.ditutup


def test_tutup_setelah_putus_tidak_melempar():
    class Rusak:
        def close(self, wait=True):
            raise RuntimeError("x")

        def getConnection(self, label="default"):
            raise RuntimeError("tidak ada koneksi")

    tutup_setelah_putus(Rusak(), "x")  # tidak boleh melempar
