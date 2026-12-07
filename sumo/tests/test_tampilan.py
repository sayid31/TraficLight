"""Tes sintetis tampilan sumo-gui (tanpa SUMO): guiShape/warna vType dan skema "real world".

Atribut kosmetik (guiShape, color) tidak boleh mengubah atribut perilaku vType; skema hanya dipasang saat gui.
"""
import sys
import types
import xml.etree.ElementTree as ET

import pytest

import buat_permintaan as bp
import pembungkus
import sumo_umum

KOSMETIK = ("guiShape", "color")
PETA_BENTUK = {"motor": "motorcycle", "mobil": "passenger", "bus": "bus", "truk": "truck"}

# Acuan nilai perilaku vType sebelum tugas tampilan (16 Nov 2026). Mengubah nilai ini = mengubah perilaku simulasi.
ACUAN_PERILAKU = {
    "motor": {
        "vClass": "motorcycle", "length": "2.0", "width": "0.8", "minGap": "0.5",
        "accel": "3.0", "decel": "5.0", "emergencyDecel": "8.0", "sigma": "0.5", "tau": "1.0",
        "maxSpeed": "16.67", "speedDev": "0.1",
        "latAlignment": "arbitrary", "minGapLat": "0.3", "maxSpeedLat": "1.5",
        "lcSublane": "1.0", "lcPushy": "0.5", "lcAssertive": "2.0",
    },
    "mobil": {
        "vClass": "passenger", "length": "4.5", "width": "1.8", "minGap": "2.0",
        "accel": "2.6", "decel": "4.5", "emergencyDecel": "9.0", "sigma": "0.5", "tau": "1.0",
        "maxSpeed": "16.67", "speedDev": "0.1",
        "latAlignment": "center", "minGapLat": "0.5", "maxSpeedLat": "1.0",
    },
    "bus": {
        "vClass": "bus", "length": "12.0", "width": "2.5", "minGap": "2.5",
        "accel": "1.2", "decel": "4.0", "emergencyDecel": "7.0", "sigma": "0.5", "tau": "1.2",
        "maxSpeed": "13.89", "speedDev": "0.05",
        "latAlignment": "center", "minGapLat": "0.5", "maxSpeedLat": "0.8",
    },
    "truk": {
        "vClass": "truck", "length": "8.0", "width": "2.4", "minGap": "2.5",
        "accel": "1.3", "decel": "4.0", "emergencyDecel": "7.0", "sigma": "0.5", "tau": "1.2",
        "maxSpeed": "13.89", "speedDev": "0.05",
        "latAlignment": "center", "minGapLat": "0.5", "maxSpeedLat": "0.8",
    },
}


# ---------------------------------------------------------------- vType
def test_kelas_vtype_tidak_bertambah():
    assert set(bp.VTYPE) == set(PETA_BENTUK) == set(ACUAN_PERILAKU)


@pytest.mark.parametrize("kelas", sorted(PETA_BENTUK))
def test_guishape_sesuai_peta(kelas):
    assert bp.VTYPE[kelas]["guiShape"] == PETA_BENTUK[kelas]


def test_warna_unik_dan_sah():
    warna = [bp.VTYPE[k]["color"] for k in bp.VTYPE]
    assert len(set(warna)) == len(warna)
    for w in warna:
        komponen = [int(x) for x in w.split(",")]
        assert len(komponen) == 3 and all(0 <= x <= 255 for x in komponen)


@pytest.mark.parametrize("kelas", sorted(ACUAN_PERILAKU))
def test_atribut_perilaku_tidak_berubah(kelas):
    perilaku = {k: v for k, v in bp.VTYPE[kelas].items() if k not in KOSMETIK}
    assert perilaku == ACUAN_PERILAKU[kelas]


def test_kosmetik_ditulis_ke_rute_dan_kendaraan_tidak_terpengaruh(tmp_path, monkeypatch):
    kedatangan = bp.bangkitkan_semua_kaki({"U": 900, "T": 900, "S": 900, "B": 900}, 600.0, 7,
                                          bp.komposisi_bernama("utama"))
    p = tmp_path / "r.rou.xml"
    bp.tulis_rute(kedatangan, p)
    akar = ET.parse(p).getroot()
    vtype = {v.get("id"): v.attrib for v in akar.iter("vType")}
    for k, bentuk in PETA_BENTUK.items():
        assert vtype[k]["guiShape"] == bentuk and vtype[k]["color"] == bp.VTYPE[k]["color"]
    # tanpa atribut kosmetik: semua baris selain vType sama persis
    polos = {k: {a: v for a, v in atr.items() if a not in KOSMETIK} for k, atr in bp.VTYPE.items()}
    monkeypatch.setattr(bp, "VTYPE", polos)
    p2 = tmp_path / "r_polos.rou.xml"
    bp.tulis_rute(kedatangan, p2)
    baris = [b for b in p.read_text(encoding="utf-8").splitlines() if "<vType" not in b]
    baris2 = [b for b in p2.read_text(encoding="utf-8").splitlines() if "<vType" not in b]
    assert baris == baris2 and any("<vehicle" in b for b in baris)


# ---------------------------------------------------------------- skema sumo-gui
class GuiPalsu:
    def __init__(self, view=("View #0",), gagal_set=None, skema_tetap=None):
        self.view = list(view)
        self.gagal_set = gagal_set
        self.skema_tetap = skema_tetap
        self.skema = {}
        self.panggilan = []

    def getIDList(self):
        self.panggilan.append(("getIDList",))
        return tuple(self.view)

    def setSchema(self, view, skema):
        self.panggilan.append(("setSchema", view, skema))
        if self.gagal_set is not None:
            raise self.gagal_set
        self.skema[view] = skema

    def getSchema(self, view):
        self.panggilan.append(("getSchema", view))
        return self.skema_tetap or self.skema.get(view, "standard")


def test_pasang_skema_berhasil(capsys):
    tr = types.SimpleNamespace(gui=GuiPalsu())
    assert pembungkus.pasang_skema_gui(tr) is True
    assert ("setSchema", "View #0", "real world") in tr.gui.panggilan
    assert capsys.readouterr().out == ""


@pytest.mark.parametrize("gui", [
    GuiPalsu(gagal_set=RuntimeError("skema tidak dikenal")),
    GuiPalsu(view=()),
    GuiPalsu(skema_tetap="standard"),  # SUMO diam-diam menolak nama skema
])
def test_pasang_skema_gagal_hanya_peringatan(gui, capsys):
    assert pembungkus.pasang_skema_gui(types.SimpleNamespace(gui=gui)) is False
    keluar = capsys.readouterr().out.strip().splitlines()
    assert len(keluar) == 1 and keluar[0].startswith("peringatan: skema tampilan 'real world'")


class Berhenti(Exception):
    """Penanda: jalankan() sudah melewati pemasangan skema dan mencapai setPhase pertama."""


def _traci_palsu(gui_palsu):
    tr = types.ModuleType("traci")
    tr.dimulai = []
    tr.ditutup = False
    tr.gui = gui_palsu

    def start(cmd, label="default"):
        tr.dimulai.append(cmd[0])

    def close(wait=True):
        tr.ditutup = True

    def set_phase(*a):
        raise Berhenti()

    tr.start = start
    tr.close = close
    tr.trafficlight = types.SimpleNamespace(setPhase=set_phase, setPhaseDuration=lambda *a: None)
    exc = types.ModuleType("traci.exceptions")
    exc.FatalTraCIError = type("FatalTraCIError", (Exception,), {})
    tr.exceptions = exc
    return tr, exc


@pytest.mark.parametrize("pakai_gui, gagal", [(False, None), (True, None), (True, RuntimeError("tidak ada"))])
def test_jalankan_skema_hanya_saat_gui(tmp_path, monkeypatch, capsys, pakai_gui, gagal):
    gui_palsu = GuiPalsu(gagal_set=gagal)
    tr, exc = _traci_palsu(gui_palsu)
    monkeypatch.setitem(sys.modules, "traci", tr)
    monkeypatch.setitem(sys.modules, "traci.exceptions", exc)
    monkeypatch.setattr(sumo_umum, "siapkan_path_sumo", lambda: None)
    monkeypatch.setattr(sumo_umum, "cari_biner", lambda nama: f"<{nama}>")
    rute = tmp_path / "r.rou.xml"
    bp.tulis_rute([(1.0, "U", "motor", "lurus")], rute)
    alg = pembungkus.Algoritma("uji", lambda b, k, p: None)
    with pytest.raises(Berhenti):  # galat skema tidak menghentikan run: setPhase tetap tercapai
        pembungkus.jalankan(alg, rute, "uji", akhir=10, pemanasan=0, folder_hasil=tmp_path, gui=pakai_gui)
    assert tr.dimulai == ["<sumo-gui>" if pakai_gui else "<sumo>"]
    assert tr.ditutup
    if pakai_gui:
        assert ("setSchema", "View #0", "real world") in gui_palsu.panggilan
        peringatan = "peringatan: skema tampilan" in capsys.readouterr().out
        assert peringatan == (gagal is not None)
    else:
        assert gui_palsu.panggilan == []


@pytest.mark.parametrize("opsi, harap", [(None, {}), ({"isi_celah_m": 10, "isi_pita_m": 0}, {"isi_celah_m": 10.0,
                                                                                          "isi_pita_m": 0.0})])
def test_jalankan_teruskan_opsi_isi_ke_sensor(tmp_path, monkeypatch, opsi, harap):
    """D2: pelari memberi definisi isi zona sel ke Sensor lewat jalankan(opsi_isi=...); None = bawaan sensor.py."""
    import sensor

    tr, exc = _traci_palsu(GuiPalsu())
    monkeypatch.setitem(sys.modules, "traci", tr)
    monkeypatch.setitem(sys.modules, "traci.exceptions", exc)
    monkeypatch.setattr(sumo_umum, "siapkan_path_sumo", lambda: None)
    monkeypatch.setattr(sumo_umum, "cari_biner", lambda nama: f"<{nama}>")
    dicatat = {}
    asli = sensor.Sensor

    def sensor_catat(*a, **kw):
        dicatat.update({k: v for k, v in kw.items() if k.startswith("isi_")})
        return asli(*a, **kw)

    monkeypatch.setattr(sensor, "Sensor", sensor_catat)
    rute = tmp_path / "r.rou.xml"
    bp.tulis_rute([(1.0, "U", "motor", "lurus")], rute)
    with pytest.raises(Berhenti):
        pembungkus.jalankan(pembungkus.Algoritma("uji", lambda b, k, p: None), rute, "uji", akhir=10, pemanasan=0,
                            folder_hasil=tmp_path, opsi_isi=opsi)
    assert dicatat == harap
