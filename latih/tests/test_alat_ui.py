import json
import os
import zipfile

import pytest

import alat_ui as au
import siapkan_dataset as sd

KLIP_A = "magelang_20261201-0715"
KLIP_B = "magelang_20261202-1200"
KLIP_C = "magelang_20261203-1700"
KLIP_GT = "magelang_20261204-0900"


def buat_frame(d, klip, n, gt=False):
    os.makedirs(os.path.join(d, "frame", ".meta"), exist_ok=True)
    for i in range(1, n + 1):
        with open(os.path.join(d, "frame", f"{klip}_f{i:06d}.jpg"), "wb") as fh:
            fh.write(b"JPG" + klip.encode() + bytes([i]))
    with open(os.path.join(d, "frame", ".meta", klip + ".json"), "w") as fh:
        json.dump({"klip": klip, "gt": gt, "jumlah": n}, fh)


@pytest.fixture
def d(tmp_path):
    p = tmp_path / "latih"
    p.mkdir()
    return str(p)


# ---------------------------------------------------------------------------------------------- dataset

def siapkan_berlabel(d, tmp_path, klips):
    """klips: daftar (klip, n, gt)."""
    for k, n, gt in klips:
        buat_frame(d, k, n, gt)
    for k, n, _ in klips:
        for i in range(1, n + 1):
            au.simpan_label(d, stem(k, i), masukan(tmp_path, {"kotak": [[0, 0.5, 0.5, 0.2, 0.2], [1, 0.3, 0.3, 0.1, 0.1]]}))


def baca_zip_dataset(d):
    return zipfile.ZipFile(os.path.join(d, "dataset.zip"))


def test_dataset_isi_zip_lengkap(d, tmp_path):
    siapkan_berlabel(d, tmp_path, [(KLIP_A, 3, False), (KLIP_B, 2, False), (KLIP_C, 2, False)])
    r = au.dataset(d, {"20261201-07": "latih", "20261202-12": "val", "20261203-17": "test"}, 0.3, [])
    assert r["ok"] and r["zipByte"] > 0
    with baca_zip_dataset(d) as zf:
        nama = sorted(zf.namelist())
        assert {"data.yaml", "ATRIBUSI.txt", "ringkasan.json"} <= set(nama)
        import yaml

        y = yaml.safe_load(zf.read("data.yaml"))
        assert y["nc"] == 7 and list(y["names"].values()) == au.KELAS
        ring = json.loads(zf.read("ringkasan.json"))
        assert ring["split"]["train"]["gambar"] == 3 and ring["split"]["val"]["gambar"] == 2
        assert ring["split"]["test"]["gambar"] == 2
        assert ring["grup"] == {"train": ["20261201-07"], "val": ["20261202-12"], "test": ["20261203-17"]}
        assert ring["peran_grup"]["20261201-07"] == "latih"
        assert any(n.startswith("images/train/mgl_") for n in nama)
        assert any(n.startswith("labels/test/mgl_") for n in nama)
        assert not any(n.endswith(".tmp") for n in nama)
    assert os.path.exists(os.path.join(d, "dataset", "data.yaml"))
    assert not os.path.exists(os.path.join(d, ".dataset-kerja"))
    # frame berlabel sumber tidak berubah
    assert len(os.listdir(os.path.join(d, "berlabel", "magelang", "images"))) == 7
    assert any("test" in w for w in r["peringatan"])  # kelas jarang di test diperingatkan


def test_dataset_menimpa_hasil_lama_tanpa_sisa(d, tmp_path):
    siapkan_berlabel(d, tmp_path, [(KLIP_A, 2, False), (KLIP_B, 1, False), (KLIP_C, 1, False)])
    au.dataset(d, {"20261201-07": "latih", "20261202-12": "val", "20261203-17": "test"}, 0.3, [])
    sebelum = open(os.path.join(d, "dataset.zip"), "rb").read()
    with pytest.raises(au.Galat):  # tinggal 2 grup dipakai: gagal dan hasil lama utuh
        au.dataset(d, {"20261201-07": "tidak", "20261202-12": "latih", "20261203-17": "val"}, 0.3, [])
    assert open(os.path.join(d, "dataset.zip"), "rb").read() == sebelum
    # hasil baru menimpa tanpa sisa gambar lama
    au.dataset(d, {"20261201-07": "val", "20261202-12": "latih", "20261203-17": "test"}, 0.3, [])
    assert len(os.listdir(os.path.join(d, "dataset", "images", "val"))) == 2


def test_dataset_grup_gt_di_latih_atau_val_ditolak(d, tmp_path):
    siapkan_berlabel(d, tmp_path, [(KLIP_A, 1, False), (KLIP_B, 1, False), (KLIP_C, 1, False), (KLIP_GT, 1, True)])
    for p in ("latih", "val"):
        with pytest.raises(au.Galat) as e:
            au.dataset(d, {"20261204-09": p, "20261201-07": "latih", "20261202-12": "val"}, 0.3, [])
        assert e.value.kode == "GRUP_GT_BUKAN_TEST"
    assert not os.path.exists(os.path.join(d, "dataset.zip"))


def test_dataset_grup_gt_otomatis_menjadi_test(d, tmp_path):
    siapkan_berlabel(d, tmp_path, [(KLIP_A, 2, False), (KLIP_B, 1, False), (KLIP_GT, 2, True)])
    r = au.dataset(d, {"20261201-07": "latih", "20261202-12": "val"}, 0.3, [])
    ring = r["ringkasan"]
    assert ring["grup"]["test"] == ["20261204-09"] and ring["frame_gt_di_test"] == 2
    assert ring["peran_grup"]["20261204-09"] == "test" and ring["grup_gt"] == ["20261204-09"]


def test_dataset_gt_dari_argumen_juga_dijaga(d, tmp_path):
    # klip GT yang metadatanya hilang tetap dikenali lewat --klip-gt dari server
    siapkan_berlabel(d, tmp_path, [(KLIP_A, 1, False), (KLIP_B, 1, False), (KLIP_C, 1, False)])
    with pytest.raises(au.Galat) as e:
        au.dataset(d, {"20261203-17": "latih", "20261201-07": "val", "20261202-12": "test"}, 0.3, [], [KLIP_C])
    assert e.value.kode == "GRUP_GT_BUKAN_TEST"


def test_dataset_grup_tidak_dipakai_dikeluarkan(d, tmp_path):
    siapkan_berlabel(d, tmp_path, [(KLIP_A, 2, False), (KLIP_B, 1, False), (KLIP_C, 1, False), (KLIP_GT, 4, True)])
    r = au.dataset(d, {"20261204-09": "tidak", "20261201-07": "latih", "20261202-12": "val", "20261203-17": "test"}, 0.3, [])
    ring = r["ringkasan"]
    assert ring["grup_tidak_dipakai"] == ["20261204-09"]
    assert sum(s["gambar"] for s in ring["split"].values()) == 4
    with zipfile.ZipFile(os.path.join(d, "dataset.zip")) as zf:
        assert not any(KLIP_GT in n for n in zf.namelist())


def test_dataset_grup_tidak_ada_peran_salah_dan_tanpa_label(d, tmp_path):
    with pytest.raises(au.Galat) as e:
        au.dataset(d, {}, 0.3, [])
    assert e.value.kode == "TIDAK_ADA_LABEL"
    siapkan_berlabel(d, tmp_path, [(KLIP_A, 1, False), (KLIP_B, 1, False), (KLIP_C, 1, False)])
    with pytest.raises(au.Galat) as e:
        au.dataset(d, {"20269999-99": "test"}, 0.3, [])
    assert e.value.kode == "GRUP_TIDAK_ADA"
    with pytest.raises(au.Galat) as e:
        au.dataset(d, {"20261201-07": "ngawur"}, 0.3, [])
    assert e.value.kode == "PERAN_TIDAK_VALID"
    with pytest.raises(au.Galat) as e:
        au.dataset(d, {}, 1.0, [])
    assert e.value.kode == "RASIO_TIDAK_VALID"


def test_dataset_grup_tidak_cukup_ditolak(d, tmp_path):
    siapkan_berlabel(d, tmp_path, [(KLIP_A, 1, False), (KLIP_B, 1, False)])
    with pytest.raises(au.Galat) as e:
        au.dataset(d, {}, 0.3, [])
    assert e.value.kode == "PEMBAGIAN_TIDAK_VALID"
    assert not os.path.exists(os.path.join(d, "dataset"))


def test_dataset_peran_latih_eksplisit_tidak_dikorbankan_otomatis(d, tmp_path):
    siapkan_berlabel(d, tmp_path, [(KLIP_A, 1, False), (KLIP_B, 1, False), (KLIP_C, 1, False)])
    # dua grup latih eksplisit + satu otomatis: val dan test butuh dua grup, hanya satu otomatis tersedia
    with pytest.raises(au.Galat) as e:
        au.dataset(d, {"20261201-07": "latih", "20261202-12": "latih"}, 0.3, [])
    assert e.value.kode in ("TENTUKAN_VAL_TEST", "PEMBAGIAN_TIDAK_VALID")


def test_dataset_aturan_split_sama_dengan_siapkan(d, tmp_path):
    # alat_ui tidak punya aturan split sendiri: hasil otomatis identik dengan bagi_grup(seed 42)
    grup = ["20261201-07", "20261202-12", "20261203-17"]
    siapkan_berlabel(d, tmp_path, [(KLIP_A, 1, False), (KLIP_B, 1, False), (KLIP_C, 1, False)])
    r = au.dataset(d, {}, 0.3, [])
    assert r["ringkasan"]["grup"] == sd.bagi_grup(grup, 1, 1, 42)


def test_dataset_dengan_indonesia(d, tmp_path):
    siapkan_berlabel(d, tmp_path, [(KLIP_A, 4, False), (KLIP_B, 1, False), (KLIP_C, 1, False)])
    iv = tmp_path / "iv1"
    (iv / "train" / "images").mkdir(parents=True)
    (iv / "train" / "labels").mkdir(parents=True)
    (iv / "data.yaml").write_text("names: [Bus, Mobil, Motor, Pickup, Truck]\n")
    for i in range(5):
        (iv / "train" / "images" / f"a{i}_jpg.rf.{i:04x}.jpg").write_bytes(b"x")
        (iv / "train" / "labels" / f"a{i}_jpg.rf.{i:04x}.txt").write_text("2 0.5 0.5 0.2 0.2\n")
    r = au.dataset(d, {"20261201-07": "latih", "20261202-12": "val", "20261203-17": "test"}, 0.3, [str(iv)])
    assert r["ringkasan"]["indonesia_vehicle_v1"]["dipakai"] == 1  # 30% dari 4+tambahan: int(0.3*4/0.7)=1
    with zipfile.ZipFile(os.path.join(d, "dataset.zip")) as zf:
        assert any(n.startswith("images/train/iv1_") for n in zf.namelist())
        assert not any(n.startswith("images/val/iv1_") or n.startswith("images/test/iv1_") for n in zf.namelist())
    with pytest.raises(au.Galat) as e:
        au.dataset(d, {"20261201-07": "latih", "20261202-12": "val", "20261203-17": "test"}, 0.3, [str(tmp_path / "tak-ada")])
    assert e.value.kode == "INDONESIA_TIDAK_ADA"


# ---------------------------------------------------------------------------------------------- CLI

def test_cli_peran_dan_dataset(d, tmp_path, capsys):
    siapkan_berlabel(d, tmp_path, [(KLIP_A, 1, False), (KLIP_B, 1, False), (KLIP_C, 1, False)])
    capsys.readouterr()
    assert au.main(["dataset", "--dir", d, "--peran", "20261201-07=latih", "--peran", "20261202-12=val",
                    "--peran", "20261203-17=test"]) == 0
    j = json.loads(capsys.readouterr().out.strip())
    assert j["ok"] and j["ringkasan"]["grup"]["test"] == ["20261203-17"]
    assert au.main(["dataset", "--dir", d, "--peran", "tanpa-sama-dengan"]) == 1


# ---------------------------------------------------------------------------------------------- simpan-label

def masukan(tmp_path, isi, nama="m.json"):
    p = tmp_path / nama
    p.write_text(isi if isinstance(isi, str) else json.dumps(isi), encoding="utf-8")
    return str(p)


def stem(klip, i=1):
    return f"{klip}_f{i:06d}"


def jalur_label(d, s):
    return os.path.join(d, "berlabel", "magelang", "labels", s + ".txt")


def jalur_gambar(d, s):
    return os.path.join(d, "berlabel", "magelang", "images", s + ".jpg")


def kode_galat(d, s, isi, tmp_path):
    with pytest.raises(au.Galat) as e:
        au.simpan_label(d, s, masukan(tmp_path, isi))
    return e.value.kode


def test_simpan_label_enam_desimal_dan_gambar_disalin(d, tmp_path):
    buat_frame(d, KLIP_A, 1)
    s = stem(KLIP_A)
    r = au.simpan_label(d, s, masukan(tmp_path, {"kotak": [[0, 0.5, 0.5, 0.2, 0.25], [6, 0.123456789, 0.3, 0.1, 0.1]]}))
    assert r == {"ok": True, "frame": s, "kotak": 2, "status": "sudah", "klipGt": False}
    with open(jalur_label(d, s)) as fh:
        assert fh.read() == "0 0.500000 0.500000 0.200000 0.250000\n6 0.123457 0.300000 0.100000 0.100000\n"
    with open(jalur_gambar(d, s), "rb") as a, open(os.path.join(d, "frame", s + ".jpg"), "rb") as b:
        assert a.read() == b.read()
    assert not [n for n in os.listdir(os.path.dirname(jalur_label(d, s))) if n.endswith(".tmp")]


def test_simpan_label_kosong_dan_ditimpa(d, tmp_path):
    buat_frame(d, KLIP_A, 1)
    s = stem(KLIP_A)
    r = au.simpan_label(d, s, masukan(tmp_path, {"kosong": True}))
    assert r["status"] == "kosong" and r["kotak"] == 0
    assert open(jalur_label(d, s)).read() == ""
    r = au.simpan_label(d, s, masukan(tmp_path, {"kotak": [[1, 0.5, 0.5, 0.2, 0.2]]}))
    assert r["status"] == "sudah"
    assert open(jalur_label(d, s)).read() == "1 0.500000 0.500000 0.200000 0.200000\n"
    au.simpan_label(d, s, masukan(tmp_path, {"kosong": True}))
    assert open(jalur_label(d, s)).read() == ""


def test_simpan_label_kotak_kosong_tanpa_tanda_ditolak(d, tmp_path):
    buat_frame(d, KLIP_A, 1)
    assert kode_galat(d, stem(KLIP_A), {"kotak": []}, tmp_path) == "LABEL_KOSONG_TANPA_TANDA"
    assert not os.path.exists(jalur_label(d, stem(KLIP_A)))


@pytest.mark.parametrize("kotak,kode", [
    ([[-1, 0.5, 0.5, 0.1, 0.1]], "KELAS_SALAH"),
    ([[7, 0.5, 0.5, 0.1, 0.1]], "KELAS_SALAH"),
    ([[1.5, 0.5, 0.5, 0.1, 0.1]], "KELAS_SALAH"),
    ([[True, 0.5, 0.5, 0.1, 0.1]], "KELAS_SALAH"),
    ([[0, 1.5, 0.5, 0.1, 0.1]], "KOORDINAT_SALAH"),
    ([[0, -0.1, 0.5, 0.1, 0.1]], "KOORDINAT_SALAH"),
    ([[0, 0.5, 0.5, 0, 0.1]], "KOORDINAT_SALAH"),
    ([[0, 0.5, 0.5, 0.1, 0]], "KOORDINAT_SALAH"),
    ([[0, "0.5", 0.5, 0.1, 0.1]], "KOORDINAT_SALAH"),
    ([[0, 0.5, 0.5, 0.1]], "KOORDINAT_SALAH"),
    ([[0, 0.95, 0.5, 0.2, 0.1]], "KOTAK_KELUAR_GAMBAR"),
    ([[0, 0.5, 0.02, 0.1, 0.1]], "KOTAK_KELUAR_GAMBAR"),
])
def test_simpan_label_ditolak(d, tmp_path, kotak, kode):
    buat_frame(d, KLIP_A, 1)
    assert kode_galat(d, stem(KLIP_A), {"kotak": kotak}, tmp_path) == kode
    # tidak ada tulisan sebagian
    assert not os.path.exists(os.path.join(d, "berlabel"))


def test_simpan_label_nan_ditolak(d, tmp_path):
    buat_frame(d, KLIP_A, 1)
    for teks in ('{"kotak": [[0, NaN, 0.5, 0.1, 0.1]]}', '{"kotak": [[0, 0.5, 0.5, Infinity, 0.1]]}'):
        assert kode_galat(d, stem(KLIP_A), teks, tmp_path) == "MASUKAN_TIDAK_VALID"
    assert not os.path.exists(os.path.join(d, "berlabel"))


def test_simpan_label_tepi_dengan_toleransi(d, tmp_path):
    buat_frame(d, KLIP_A, 1)
    r = au.simpan_label(d, stem(KLIP_A), masukan(tmp_path, {"kotak": [[0, 0.5, 0.5, 1.0, 1.0], [0, 0.1, 0.1, 0.2, 0.2000004]]}))
    assert r["kotak"] == 2


def test_simpan_label_batas_masukan(d, tmp_path):
    buat_frame(d, KLIP_A, 1)
    banyak = [[0, 0.5, 0.5, 0.1, 0.1]] * 501
    assert kode_galat(d, stem(KLIP_A), {"kotak": banyak}, tmp_path) == "TERLALU_BANYAK_KOTAK"
    besar = '{"kotak": [], "x": "' + "a" * (260 * 1024) + '"}'
    assert kode_galat(d, stem(KLIP_A), besar, tmp_path) == "MASUKAN_TERLALU_BESAR"
    assert kode_galat(d, stem(KLIP_A), "bukan json", tmp_path) == "MASUKAN_TIDAK_VALID"
    assert kode_galat(d, stem(KLIP_A), "[1]", tmp_path) == "MASUKAN_TIDAK_VALID"
    assert kode_galat(d, stem(KLIP_A), {}, tmp_path) == "MASUKAN_TIDAK_VALID"
    assert kode_galat(d, stem(KLIP_A), {"kosong": True, "kotak": [[0, 0.5, 0.5, 0.1, 0.1]]}, tmp_path) == "MASUKAN_TIDAK_VALID"
    with pytest.raises(au.Galat) as e:
        au.simpan_label(d, stem(KLIP_A), str(tmp_path / "tidak-ada.json"))
    assert e.value.kode == "MASUKAN_TIDAK_ADA"


@pytest.mark.parametrize("nama", ["../x", "..\\x", "a/b", "", "magelang_20261201-0715_f1", stem(KLIP_A) + ".jpg",
                                  "magelang_20261201-0715_f000001/../../x", "x" * 200])
def test_simpan_label_nama_traversal(d, tmp_path, nama):
    buat_frame(d, KLIP_A, 1)
    assert kode_galat(d, nama, {"kosong": True}, tmp_path) == "NAMA_TIDAK_VALID"
    assert not os.path.exists(os.path.join(d, "berlabel"))


def test_simpan_label_frame_tidak_ada(d, tmp_path):
    buat_frame(d, KLIP_A, 1)
    assert kode_galat(d, stem(KLIP_A, 9), {"kosong": True}, tmp_path) == "FRAME_TIDAK_ADA"
    assert not os.path.exists(os.path.join(d, "berlabel", "magelang", "labels", stem(KLIP_A, 9) + ".txt"))


def test_simpan_label_gambar_sudah_ada_tidak_disalin_ulang(d, tmp_path):
    buat_frame(d, KLIP_A, 1)
    s = stem(KLIP_A)
    os.makedirs(os.path.dirname(jalur_gambar(d, s)))
    with open(jalur_gambar(d, s), "wb") as fh:
        fh.write(b"LAMA")
    au.simpan_label(d, s, masukan(tmp_path, {"kosong": True}))
    assert open(jalur_gambar(d, s), "rb").read() == b"LAMA"
    # frame/ sudah dipindah: tetap bisa menyimpan ulang selama gambar berlabel ada
    os.remove(os.path.join(d, "frame", s + ".jpg"))
    r = au.simpan_label(d, s, masukan(tmp_path, {"kotak": [[0, 0.5, 0.5, 0.1, 0.1]]}))
    assert r["status"] == "sudah"


def test_simpan_label_gt_digabung_tak_hilang(d, tmp_path):
    buat_frame(d, KLIP_A, 1)
    buat_frame(d, KLIP_GT, 2, gt=True)
    gt_json = os.path.join(d, "berlabel", "magelang", "klip_gt.json")
    os.makedirs(os.path.dirname(gt_json))
    with open(gt_json, "w") as fh:
        json.dump(["klip-lain_20260101-0000"], fh)
    r = au.simpan_label(d, stem(KLIP_GT), masukan(tmp_path, {"kosong": True}))
    assert r["klipGt"] is True
    assert set(json.load(open(gt_json))) == {"klip-lain_20260101-0000", KLIP_GT}
    # gt dari masukan server, klip non-GT tidak menghapus apa pun
    r = au.simpan_label(d, stem(KLIP_A), masukan(tmp_path, {"kosong": True, "gt": True, "klip": KLIP_A}))
    assert r["klipGt"] is True
    r = au.simpan_label(d, stem(KLIP_GT, 2), masukan(tmp_path, {"kosong": True, "gt": False}))
    assert set(json.load(open(gt_json))) == {"klip-lain_20260101-0000", KLIP_GT, KLIP_A}
    assert au.simpan_label(d, stem(KLIP_GT), masukan(tmp_path, {"kosong": True}))["klipGt"] is True


def test_simpan_label_non_gt(d, tmp_path):
    buat_frame(d, KLIP_A, 1)
    r = au.simpan_label(d, stem(KLIP_A), masukan(tmp_path, {"kosong": True}))
    assert r["klipGt"] is False
    assert not os.path.exists(os.path.join(d, "berlabel", "magelang", "klip_gt.json"))


def test_simpan_label_galat_salin_tidak_meninggalkan_label(d, tmp_path, monkeypatch):
    buat_frame(d, KLIP_A, 1)

    def gagal(*a, **k):
        raise OSError("disk penuh")

    monkeypatch.setattr(au.shutil, "copyfile", gagal)
    with pytest.raises(OSError):
        au.simpan_label(d, stem(KLIP_A), masukan(tmp_path, {"kosong": True}))
    assert not os.path.exists(jalur_label(d, stem(KLIP_A)))
    assert not os.path.exists(jalur_gambar(d, stem(KLIP_A)))
    assert not [n for n in os.listdir(os.path.join(d, "berlabel", "magelang", "labels")) if n.endswith(".tmp")]


def test_simpan_label_cli_satu_baris_json(d, tmp_path, capsys):
    buat_frame(d, KLIP_A, 1)
    m = masukan(tmp_path, {"kotak": [[2, 0.5, 0.5, 0.2, 0.2]]})
    assert au.main(["simpan-label", "--dir", d, "--frame", stem(KLIP_A), "--masukan", m]) == 0
    baris = capsys.readouterr().out.strip().splitlines()
    assert len(baris) == 1 and json.loads(baris[0])["ok"] is True
    m = masukan(tmp_path, {"kotak": [[9, 0.5, 0.5, 0.2, 0.2]]}, "n.json")
    assert au.main(["simpan-label", "--dir", d, "--frame", stem(KLIP_A), "--masukan", m]) == 1
    baris = capsys.readouterr().out.strip().splitlines()
    assert len(baris) == 1 and json.loads(baris[0])["kode"] == "KELAS_SALAH"


# ---------------------------------------------------------------------------------------------- rollback

def _tak_ada_gambar_yatim(d):
    gam = os.path.join(d, "berlabel", "magelang", "images")
    if not os.path.isdir(gam):
        return True
    return all(os.path.isfile(os.path.join(d, "berlabel", "magelang", "labels", n[:-4] + ".txt"))
               for n in os.listdir(gam) if n.endswith(".jpg"))


def test_simpan_label_gagal_klip_gt_tidak_ada_gambar_yatim(d, tmp_path, monkeypatch):
    buat_frame(d, KLIP_GT, 1, gt=True)

    def gagal(*a, **k):
        raise OSError("gagal tulis")

    monkeypatch.setattr(au, "tulis_json_atomik", gagal)
    with pytest.raises(OSError):
        au.simpan_label(d, stem(KLIP_GT), masukan(tmp_path, {"kosong": True}))
    assert _tak_ada_gambar_yatim(d)
    assert not os.path.exists(jalur_gambar(d, stem(KLIP_GT)))
    assert not os.path.exists(jalur_label(d, stem(KLIP_GT)))
