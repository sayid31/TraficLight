"""Tes alat_data.py dan bagi_dataset.py tanpa ultralytics (data sintetis)."""
import json
import os

import cv2
import numpy as np
import pytest

import alat_data as ad
import bagi_dataset as bd

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


@pytest.fixture(scope="module")
def pemb():
    return ad.baca_pembagian()


@pytest.fixture(scope="module")
def kelas():
    return ad.baca_kelas()


# --- YAML dan kelas --------------------------------------------------------------------------------------------------
def test_muat_yaml_dengan_pyyaml(tmp_path):
    p = tmp_path / "a.yaml"
    p.write_text("# komentar\na: 1\nb:\n  c: 2.5  # komentar\n  d: [0, 200, 0]\n  3: truk\n", encoding="utf-8")
    assert ad.muat_yaml(str(p)) == {"a": 1, "b": {"c": 2.5, "d": [0, 200, 0], 3: "truk"}}
    kosong = tmp_path / "kosong.yaml"
    kosong.write_text("", encoding="utf-8")
    assert ad.muat_yaml(str(kosong)) == {}


def test_kelas_yaml(kelas):
    assert kelas["nama"] == ["motor", "mobil", "bus", "truk", "lainnya"]
    assert kelas["pcu"] == {"motor": 0.25, "mobil": 1.0, "bus": 1.2, "truk": 1.3, "lainnya": 0.5}
    assert kelas["min_contoh"] == 50
    assert all(len(w) == 3 for w in kelas["warna"].values())


@pytest.mark.parametrize("coco_id,nama", [(1, "lainnya"), (2, "mobil"), (3, "motor"), (5, "bus"), (7, "truk"),
                                          (0, None), (6, None)])
def test_pemetaan_coco(kelas, coco_id, nama):
    assert ad.kelas_dari_coco(kelas, coco_id) == nama


def test_kelas_id_bercelah_ditolak(tmp_path):
    p = tmp_path / "k.yaml"
    p.write_text("kelas:\n  a:\n    id: 0\n    pcu: 1\n  b:\n    id: 2\n    pcu: 1\n", encoding="utf-8")
    with pytest.raises(ValueError):
        ad.baca_kelas(str(p))


# --- Pembagian waktu -------------------------------------------------------------------------------------------------
def test_pembagian_yaml(pemb):
    assert pemb["fps"] == 30 and pemb["penyangga"] == 6.0
    assert [b[0] for b in pemb["bagian"]] == ["latih", "validasi", "uji"]
    assert ad.batas_setel(pemb) == pytest.approx(874.8)


@pytest.mark.parametrize("t,bagian", [(0.0, "latih"), (704.59, "latih"), (704.6, "validasi"), (21138 / 30, "validasi"),
                                      (880.79, "validasi"), (880.8, "uji"), (26424 / 30, "uji"), (1258.2, "uji"),
                                      (2000.0, "uji")])
def test_bagian_dari_waktu_di_tepi_batas(pemb, t, bagian):
    assert ad.bagian_dari_waktu(t, pemb) == bagian


@pytest.mark.parametrize("idx,bagian", [(0, "latih"), (21137, "latih"), (21138, "validasi"), (26423, "validasi"),
                                        (26424, "uji"), (37746, "uji")])
def test_bagian_dari_frame_sesuai_tabel_plan(pemb, idx, bagian):
    assert ad.bagian_dari_frame(idx, pemb) == bagian


def test_waktu_negatif_ditolak(pemb):
    with pytest.raises(ValueError):
        ad.bagian_dari_waktu(-1.0, pemb)


@pytest.mark.parametrize("t,langgar", [(698.6, False), (698.61, True), (704.6, True), (710.59, True), (710.6, False),
                                       (874.8, False), (874.81, True), (886.79, True), (886.8, False), (300.0, False)])
def test_penyangga_6_detik(pemb, t, langgar):
    assert ad.langgar_penyangga(t, pemb) is langgar


def test_penjaga_menolak_uji(pemb):
    assert ad.tolak_uji(100.0, pemb) == 100.0
    assert ad.tolak_uji(880.0, pemb) == 880.0  # validasi, tanpa penyangga: boleh
    with pytest.raises(ad.BagianUjiError):
        ad.tolak_uji(880.8, pemb)
    with pytest.raises(ad.BagianUjiError):
        ad.tolak_uji(1000.0, pemb)
    with pytest.raises(ad.BagianUjiError):
        ad.tolak_uji(880.0, pemb, dengan_penyangga=True)
    assert ad.tolak_uji(874.8, pemb, dengan_penyangga=True) == 874.8


def test_penjaga_rentang_latar(pemb):
    assert ad.tolak_rentang_uji(0.0, 874.8, pemb) == (0.0, 874.8)
    for rentang in [(0.0, 900.0), (0.0, None), (890.0, 1000.0)]:
        with pytest.raises(ad.BagianUjiError):
            ad.tolak_rentang_uji(*rentang, pemb)


def test_nama_frame_dan_waktu_dari_nama():
    assert ad.nama_frame(21150, 30) == "f021150_t0705.00"
    assert ad.waktu_dari_nama("f021150_t0705.00.jpg", 30) == (21150, pytest.approx(705.0))
    assert ad.waktu_dari_nama("gambar_lain.jpg", 30) is None
    with pytest.raises(ValueError):
        ad.waktu_dari_nama("f021150_t0100.00.jpg", 30)  # waktu di nama tidak cocok dengan frame


# --- Privasi dan abu-abu ---------------------------------------------------------------------------------------------
def test_buram_lingkaran_hanya_di_dalam_lingkaran():
    rng = np.random.default_rng(0)
    img = rng.integers(0, 256, (100, 120, 3), dtype=np.uint8)
    asli = img.copy()
    out = ad.buramkan_lingkaran(img, (60, 50), 30)
    assert np.array_equal(img, asli)  # masukan tidak diubah
    yy, xx = np.mgrid[:100, :120]
    dalam = (xx - 60) ** 2 + (yy - 50) ** 2 <= 28 ** 2
    luar = (xx - 60) ** 2 + (yy - 50) ** 2 > 31 ** 2
    assert np.array_equal(out[luar], img[luar])  # di luar lingkaran tidak berubah
    # Di dalam lingkaran derau acak hilang: variasi antarpiksel jauh lebih kecil
    assert out[dalam].astype(float).std() < 0.3 * img[dalam].astype(float).std()


def test_buram_lingkaran_terpotong_tepi_dan_di_luar_gambar():
    img = np.full((50, 50, 3), 200, np.uint8)
    img[::2, ::2] = 0
    out = ad.buramkan_lingkaran(img, (48, 2), 20)  # sebagian di luar gambar
    assert out.shape == img.shape and not np.array_equal(out, img)
    assert np.array_equal(ad.buramkan_lingkaran(img, (500, 500), 10), img)


def test_buramkan_privasi_dari_config():
    img = np.zeros((60, 60, 3), np.uint8)
    img[::2] = 255
    cfg = {"privasi": {"lingkaran_wajah": [{"pusat": [30, 30], "jari2": 10}]}}
    out = ad.buramkan_privasi(img, cfg)
    assert not np.array_equal(out[25:35, 25:35], img[25:35, 25:35])
    assert np.array_equal(out[:15], img[:15])
    assert np.array_equal(ad.buramkan_privasi(img, {}), img)


def test_masker_zona_dan_margin():
    m0 = ad.masker_zona((100, 100), [[[40, 40], [59, 40], [59, 59], [40, 59]]])
    assert np.count_nonzero(m0) == 400
    m = ad.masker_zona((100, 100), [[[40, 40], [59, 40], [59, 59], [40, 59]]], margin_px=10)
    assert m[50, 30] == 255 and m[50, 69] == 255  # tepat 10 px dari tepi: masih di dalam margin
    assert m[50, 28] == 0 and m[50, 72] == 0
    assert m[5, 5] == 0


def test_abu_abukan_di_luar_masker():
    img = np.full((40, 40, 3), 7, np.uint8)
    m = np.zeros((40, 40), np.uint8)
    m[10:20, 10:20] = 255
    out = ad.abu_abukan(img, m)
    assert (out[m > 0] == 7).all()
    assert (out[m == 0] == ad.ABU).all()
    assert (img == 7).all()  # masukan tidak diubah


def test_siapkan_frame_label_buram_lalu_abu():
    img = np.zeros((100, 100, 3), np.uint8)
    img[::2] = 255
    cfg = {"zones": [{"name": "Z", "points": [[20, 20], [60, 20], [60, 60], [20, 60]]}], "margin_abu_px": 5,
           "privasi": {"lingkaran_wajah": [{"pusat": [40, 40], "jari2": 8}]}}
    out = ad.siapkan_frame_label(img, cfg)
    assert (out[90:, 90:] == ad.ABU).all()  # jauh dari zona: abu-abu
    assert np.array_equal(out[22:28, 50:58], img[22:28, 50:58])  # di zona, di luar lingkaran: utuh
    assert not np.array_equal(out[36:44, 36:44], img[36:44, 36:44])  # lingkaran: diburamkan


def _config_proyek():
    with open(os.path.join(HERE, "config.json"), encoding="utf-8") as fh:
        return json.load(fh)


def test_config_proyek_area_lain_dan_privasi_disetujui():
    cfg = _config_proyek()
    nama = [z["name"] for z in cfg["zones"]]
    assert "antrean timur" in nama and "area lain" in nama
    assert "garis_henti" not in next(z for z in cfg["zones"] if z["name"] == "area lain")
    assert ad.lingkaran_privasi(cfg) and cfg["margin_abu_px"] >= 0
    assert "DRAF" not in json.dumps(cfg)  # disetujui pengguna 12 Nov 2026


def test_config_area_lain_tidak_tumpang_tindih_dan_mencakup_lajur_kiri():
    cfg = _config_proyek()
    zona = {z["name"]: z["points"] for z in cfg["zones"]}
    m_antre = ad.masker_zona((574, 1280), [zona["antrean timur"]])
    m_lain = ad.masker_zona((574, 1280), [zona["area lain"]])
    assert np.count_nonzero(m_antre & m_lain) == 0
    # Lajur kiri zona antrean (kendaraan menjauhi persimpangan) masuk "area lain"
    for x, y in [(850, 200), (830, 300), (880, 340), (780, 300)]:
        assert m_lain[y, x] == 255 and m_antre[y, x] == 0


def test_garis_timur_diperpanjang_segaris_dan_menutup_lajur_kiri():
    import yolo_traffic as yt
    ln = next(l for l in _config_proyek()["lines"] if l["name"] == "timur")
    a, b, f = ln["a"], ln["b"], ln["from"]
    assert yt.side(a, b, (890, 349)) == 0  # ujung kiri garis lama tetap di garis (segaris)
    assert yt.side(a, b, f) * yt.side((890, 349), (1065, 375), f) > 0  # sisi "from" (antrean) tidak berubah
    assert a[0] <= 720  # menutup lajur kiri (x ±720-890)
    # Kendaraan di lajur kiri yang bergerak ke atas (dari persimpangan) melintasi garis
    for x in (730, 800, 885):
        y_garis = a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])
        p0, p1 = (x, y_garis + 15), (x, y_garis - 15)
        assert yt.side(a, b, p0) * yt.side(a, b, p1) < 0
        assert yt.sign(yt.side(a, b, p1)) == yt.sign(yt.side(a, b, f))  # berakhir di sisi antrean


# --- bagi_dataset ----------------------------------------------------------------------------------------------------
def _ekspor(tmp_path, frames, nama_kelas=("motor", "mobil", "bus", "truk", "lainnya"), label="0 0.5 0.5 0.1 0.2\n"):
    """Ekspor sintetis gaya CVAT YOLO 1.1: obj.names + obj_train_data/<stem>.jpg/.txt."""
    akar = tmp_path / "ekspor"
    d = akar / "obj_train_data"
    d.mkdir(parents=True)
    (akar / "obj.names").write_text("\n".join(nama_kelas) + "\n", encoding="utf-8")
    (akar / "train.txt").write_text("", encoding="utf-8")
    for idx in frames:
        stem = ad.nama_frame(idx, 30)
        cv2.imwrite(str(d / (stem + ".jpg")), np.zeros((8, 8, 3), np.uint8))
        (d / (stem + ".txt")).write_text(label, encoding="utf-8")
    return str(akar)


def test_bagi_dataset_latih_validasi(tmp_path, kelas, pemb):
    # 300 s dan 600 s = latih; 750 s dan 800 s = validasi
    akar = _ekspor(tmp_path, [9000, 18000, 22500, 24000], label="0 0.5 0.5 0.1 0.2\n1 0.2 0.2 0.1 0.1\n")
    keluar = str(tmp_path / "yolo")
    r = bd.bagi(akar, keluar, kelas, pemb)
    assert r["latih"]["frame"] == 2 and r["validasi"]["frame"] == 2
    assert r["latih"]["kotak"]["motor"] == 2 and r["latih"]["kotak"]["mobil"] == 2
    assert sorted(os.listdir(os.path.join(keluar, "images", "train"))) == ["f009000_t0300.00.jpg",
                                                                          "f018000_t0600.00.jpg"]
    assert len(os.listdir(os.path.join(keluar, "labels", "val"))) == 2
    data = ad.muat_yaml(os.path.join(keluar, "data.yaml"))
    assert data["names"] == {0: "motor", 1: "mobil", 2: "bus", 3: "truk", 4: "lainnya"} and data["nc"] == 5
    with pytest.raises(bd.DatasetError):  # folder keluaran tidak kosong tanpa --timpa
        bd.bagi(akar, keluar, kelas, pemb)
    assert bd.bagi(akar, keluar, kelas, pemb, timpa=True)["latih"]["frame"] == 2


def test_bagi_dataset_menolak_frame_uji(tmp_path, kelas, pemb):
    akar = _ekspor(tmp_path, [9000, 27000])  # 900 s = uji
    with pytest.raises(ad.BagianUjiError):
        bd.bagi(akar, str(tmp_path / "yolo"), kelas, pemb)
    assert not os.path.exists(tmp_path / "yolo")  # tidak ada yang ditulis


def test_bagi_dataset_menolak_penyangga(tmp_path, kelas, pemb):
    akar = _ekspor(tmp_path, [9000, 21000])  # 700 s: < 6 s dari batas 704,6
    with pytest.raises(bd.DatasetError, match="berjarak"):
        bd.bagi(akar, str(tmp_path / "yolo"), kelas, pemb)


def test_bagi_dataset_menolak_urutan_kelas_berbeda(tmp_path, kelas, pemb):
    akar = _ekspor(tmp_path, [9000], nama_kelas=("mobil", "motor", "bus", "truk", "lainnya"))
    with pytest.raises(bd.DatasetError, match="urutan"):
        bd.bagi(akar, str(tmp_path / "yolo"), kelas, pemb)


@pytest.mark.parametrize("label", ["5 0.5 0.5 0.1 0.1\n", "0 0.5 0.5 0.1\n", "0 1.5 0.5 0.1 0.1\n"])
def test_bagi_dataset_menolak_label_rusak(tmp_path, kelas, pemb, label):
    akar = _ekspor(tmp_path, [9000], label=label)
    with pytest.raises(bd.DatasetError):
        bd.bagi(akar, str(tmp_path / "yolo"), kelas, pemb)


def test_bagi_dataset_gambar_dari_folder_lain_dan_daftar_waktu(tmp_path, kelas, pemb):
    akar = tmp_path / "ekspor"
    akar.mkdir()
    (akar / "frame_a.txt").write_text("2 0.5 0.5 0.2 0.2\n", encoding="utf-8")
    gambar = tmp_path / "gambar"
    gambar.mkdir()
    cv2.imwrite(str(gambar / "frame_a.png"), np.zeros((8, 8, 3), np.uint8))
    with pytest.raises(bd.DatasetError, match="tanpa waktu"):
        bd.bagi(str(akar), str(tmp_path / "y1"), kelas, pemb, gambar_dir=str(gambar))
    r = bd.bagi(str(akar), str(tmp_path / "y2"), kelas, pemb, gambar_dir=str(gambar), daftar={"frame_a": 800.0})
    assert r["validasi"]["frame"] == 1 and r["validasi"]["kotak"]["bus"] == 1
