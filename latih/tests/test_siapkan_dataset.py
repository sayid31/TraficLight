import os

import pytest
import yaml

import siapkan_dataset as sd


def tulis(folder, nama, baris):
    os.makedirs(os.path.join(folder, "images"), exist_ok=True)
    os.makedirs(os.path.join(folder, "labels"), exist_ok=True)
    open(os.path.join(folder, "images", nama + ".jpg"), "wb").write(b"x")
    open(os.path.join(folder, "labels", nama + ".txt"), "w").write("\n".join(baris))


def test_klip_dan_grup():
    assert sd.klip_dari_nama("magelang_20261201-0715_f000120.jpg") == "magelang_20261201-0715"
    assert sd.grup_dari_klip("magelang_20261201-0745") == "20261201-07"
    assert sd.grup_dari_klip("aneh") == "aneh"


def test_poligon_ke_kotak():
    cx, cy, w, h = sd.poligon_ke_kotak([0.2, 0.2, 0.6, 0.2, 0.6, 0.4, 0.2, 0.4])
    assert (round(cx, 3), round(cy, 3), round(w, 3), round(h, 3)) == (0.4, 0.3, 0.4, 0.2)
    assert sd.poligon_ke_kotak([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]) is None
    assert sd.poligon_ke_kotak([-1, -1, 2, -1, 2, 2])[2] == 1.0  # terpotong ke [0,1]


def test_baca_label_poligon_dan_buang(tmp_path):
    f = tmp_path / "a.txt"
    f.write_text("0 0.5 0.5 0.2 0.2\n1 0.1 0.1 0.3 0.1 0.3 0.3 0.1 0.3\n9 0.5 0.5 0.1 0.1\nrusak\n")
    baris, poli, buang = sd.baca_label(str(f), {0: 2, 1: 3})
    assert [b.split()[0] for b in baris] == ["2", "3"]
    assert poli == 1 and buang == 2


def test_peta_indonesia():
    peta = sd.peta_indonesia(["Bus", "Mobil", "Motor", "Pickup", "Truck"])
    assert peta == {0: 2, 1: 1, 2: 0, 3: 1, 4: 3}
    assert sd.peta_indonesia(["Bus", "Mobil", "Motor", "Pickup", "Truck"], "truk")[3] == 3


def test_bagi_grup_deterministik_dan_terpisah():
    g = [f"2026120{d}-{h:02d}" for d in (1, 2) for h in (7, 12, 17)]
    a = sd.bagi_grup(g, 1, 1, 42)
    assert a == sd.bagi_grup(g, 1, 1, 42)
    semua = a["train"] + a["val"] + a["test"]
    assert sorted(semua) == sorted(g) and len(set(semua)) == len(g)
    assert a["val"] and a["test"] and a["train"]
    b = sd.bagi_grup(g, 1, 1, 42, paksa_test=["20261202-17"])
    assert b["test"] == ["20261202-17"]
    with pytest.raises(ValueError):
        sd.bagi_grup(g[:2], 1, 1, 1)
    with pytest.raises(ValueError):
        sd.bagi_grup(g, 1, 1, 1, paksa_val=["tidak-ada"])


def test_dedupe_rf():
    p = [("x/a_jpg.rf.abc123.jpg", "l1"), ("x/a_jpg.rf.def456.jpg", "l2"), ("x/b_jpg.rf.0123.jpg", "l3")]
    assert len(sd.tanpa_duplikat_rf(p)) == 2


def test_siapkan_end_to_end(tmp_path):
    mg = str(tmp_path / "mg")
    for hari, jam in [("20261201", "07"), ("20261201", "12"), ("20261202", "17"), ("20261202", "20")]:
        for k in range(5):
            tulis(mg, f"magelang_{hari}-{jam}15_f{k:06d}", ["0 0.5 0.5 0.1 0.1", "1 0.3 0.3 0.1 0.1"])
    tulis(mg, "magelang_20261203-0715_f000001", ["0 0.5 0.5 0.1 0.1"])  # klip GT
    iv = str(tmp_path / "iv")
    for sub in ("train", "valid"):
        for k in range(30):
            tulis(os.path.join(iv, sub), f"foto{sub}{k}_jpg.rf.{k:04x}", ["2 0.5 0.5 0.2 0.2", "3 0.2 0.2 0.1 0.2 0.3 0.3"])
    yaml.safe_dump({"names": ["Bus", "Mobil", "Motor", "Pickup", "Truck"]}, open(os.path.join(iv, "data.yaml"), "w"))
    out = str(tmp_path / "out")
    r = sd.siapkan(mg, out, [iv], maks_rasio=0.3, klip_gt=["magelang_20261203-0715"])
    assert r["frame_gt_dikeluarkan"] == 1
    g = r["grup"]
    assert not set(g["train"]) & set(g["val"]) and not set(g["val"]) & set(g["test"]) and not set(g["train"]) & set(g["test"])
    assert r["split"]["val"]["gambar"] == 5 and r["split"]["test"]["gambar"] == 5
    assert r["indonesia_vehicle_v1"]["dipakai"] <= 0.3 * r["split"]["train"]["gambar"] + 1
    assert r["porsi_tambahan_di_train"] <= 0.3 + 1e-9
    assert not any(n.startswith("iv1_") for s in ("val", "test") for n in os.listdir(os.path.join(out, "images", s)))
    assert not any("20261203" in n for s in ("train", "val", "test") for n in os.listdir(os.path.join(out, "images", s)))
    d = yaml.safe_load(open(os.path.join(out, "data.yaml")))
    assert d["nc"] == 7 and d["names"][3] == "truk" and d["names"][6] == "bentor"
    assert "CC BY 4.0" in open(os.path.join(out, "ATRIBUSI.txt")).read()
    with pytest.raises(FileExistsError):
        sd.siapkan(mg, out, [iv])
    assert sd.main(["--magelang", mg, "--keluar", out, "--timpa", "--klip-gt", "magelang_20261203-0715"]) == 0


def _iv_terbelah(tmp_path):
    """Sumber terbelah: gambar train di folder A, labelnya di folder B; valid dan test di B/A."""
    a, b = str(tmp_path / "a"), str(tmp_path / "b")
    for k in range(4):
        for h in ("aa", "bb"):  # dua augmentasi per foto
            os.makedirs(os.path.join(a, "train", "images"), exist_ok=True)
            os.makedirs(os.path.join(b, "train", "labels"), exist_ok=True)
            n = f"foto{k}_jpg.rf.{h}{k}"
            open(os.path.join(a, "train", "images", n + ".jpg"), "wb").write(b"x")
            open(os.path.join(b, "train", "labels", n + ".txt"), "w").write("2 0.5 0.5 0.2 0.2\n3 0.2 0.2 0.1 0.2 0.3 0.3\n")
    tulis(os.path.join(b, "valid"), "foto0_jpg.rf.cc0", ["2 0.5 0.5 0.2 0.2"])  # bocor dari train
    tulis(os.path.join(b, "valid"), "baru1_jpg.rf.dd1", ["0 0.5 0.5 0.2 0.2"])
    tulis(os.path.join(a, "test"), "foto1_jpg.rf.ee1", ["2 0.5 0.5 0.2 0.2"])  # bocor dari train
    tulis(os.path.join(a, "test"), "baru1_jpg.rf.ff1", ["2 0.5 0.5 0.2 0.2"])  # bocor dari valid
    tulis(os.path.join(a, "test"), "baru2_jpg.rf.ff2", ["4 0.5 0.5 0.2 0.2", "1 0.4 0.4 0.1 0.1"])  # id 4 = Truck, id 1 = Mobil
    yaml.safe_dump({"names": ["Bus", "Mobil", "Motor", "Pickup", "Truck"]}, open(os.path.join(b, "data.yaml"), "w"))
    return a, b


def test_kelas_tujuh():
    assert sd.KELAS == ["motor", "mobil", "bus", "truk", "sepeda", "becak", "bentor"]
    assert sd.KELAS_EKS0 == sd.KELAS[:4]


def test_siapkan_magelang_nc7(tmp_path):
    mg = str(tmp_path / "mg")
    for hari, jam in [("20261201", "07"), ("20261201", "12"), ("20261202", "17")]:
        tulis(mg, f"magelang_{hari}-{jam}15_f000001", ["0 0.5 0.5 0.1 0.1", "6 0.3 0.3 0.1 0.1"])
    r = sd.siapkan(mg, str(tmp_path / "out"))
    assert yaml.safe_load(open(tmp_path / "out" / "data.yaml"))["nc"] == 7
    assert sum(v["bentor"] for v in r["kotak_per_kelas"].values()) == 3


def test_eks0_terbelah_dan_bocor(tmp_path):
    a, b = _iv_terbelah(tmp_path)
    out = str(tmp_path / "eks0")
    r = sd.siapkan_eks0([a, b], out)
    assert r["split"]["train"]["gambar"] == 4  # 8 berkas -> 4 foto (augmentasi dibuang)
    assert r["duplikat_augmentasi_dibuang"]["train"] == 4
    assert r["kebocoran_dibuang"] == {"val_dari_train": 1, "test_dari_train_atau_val": 2}
    assert r["split"]["val"]["gambar"] == 1 and r["split"]["test"]["gambar"] == 1
    d = yaml.safe_load(open(os.path.join(out, "data.yaml")))
    assert d["nc"] == 4 and list(d["names"].values()) == ["motor", "mobil", "bus", "truk"]
    assert r["poligon"] == 4 and r["kotak_per_kelas"]["train"]["motor"] == 4 and r["kotak_per_kelas"]["train"]["mobil"] == 4  # Pickup -> mobil
    assert r["kotak_per_kelas"]["train"]["truk"] == 0
    assert r["kotak_per_kelas"]["test"]["mobil"] == 1 and r["kotak_per_kelas"]["test"]["truk"] == 1
    # sumber tidak diubah
    assert len(os.listdir(os.path.join(a, "train", "images"))) == 8
    assert len(os.listdir(os.path.join(b, "train", "labels"))) == 8
    with pytest.raises(FileExistsError):
        sd.siapkan_eks0([a, b], out)


def test_eks0_cli(tmp_path):
    a, b = _iv_terbelah(tmp_path)
    assert sd.main(["--hanya-indonesia", "--indonesia", a, b, "--keluar", str(tmp_path / "o")]) == 0
    assert sd.main(["--hanya-indonesia", "--keluar", str(tmp_path / "o2")]) == 1
    assert sd.main(["--keluar", str(tmp_path / "o3")]) == 1
