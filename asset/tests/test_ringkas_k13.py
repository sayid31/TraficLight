"""Tes hitungan_manual/ringkas_k13.py (K13) dengan CSV sintetis, tanpa video dan tanpa ultralytics."""
import csv
import os
import sys

import pytest

ASSET = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, ASSET)
sys.path.insert(0, os.path.join(ASSET, "hitungan_manual"))
import alat_data as ad  # noqa: E402
import ringkas_k13 as rk  # noqa: E402

NAMA = ["motor", "mobil", "bus", "truk", "lainnya"]
PCU = {"motor": 0.25, "mobil": 1.0, "bus": 1.2, "truk": 1.3, "lainnya": 0.5}
PEMB = {"fps": 30.0, "jumlah_frame": 37747, "penyangga": 6.0,
        "bagian": [("latih", 0.0, 704.6), ("validasi", 704.6, 880.8), ("uji", 880.8, 1258.2)]}
JUDUL = "menit_ke,mulai_detik,selesai_detik,motor,mobil,bus,truk,lainnya,catatan\n"


def tulis(tmp_path, isi, nama="h.csv"):
    p = tmp_path / nama
    p.write_text(isi, encoding="utf-8")
    return str(p)


def test_template_asli_sah_dan_di_luar_bagian_uji():
    path = os.path.join(ASSET, "hitungan_manual", "template_k13.csv")
    with open(path, newline="", encoding="utf-8-sig") as fh:
        baris = list(csv.DictReader(fh))
    assert list(baris[0].keys()) == ["menit_ke", "mulai_detik", "selesai_detik"] + NAMA + ["catatan"]
    assert len(baris) == 10
    pemb = ad.baca_pembagian()
    for b in baris:
        m, s = float(b["mulai_detik"]), float(b["selesai_detik"])
        assert s - m == 60
        ad.tolak_rentang_uji(m, s, pemb)
    assert list(ad.baca_kelas()["nama"]) == NAMA


def test_template_kosong_ditolak():
    path = os.path.join(ASSET, "hitungan_manual", "template_k13.csv")
    with pytest.raises(rk.HitunganError, match="kosong"):
        rk.baca_hitungan(path, NAMA, PEMB)


def test_ringkasan_total_komposisi_dan_puncak(tmp_path):
    p = tulis(tmp_path, JUDUL + "1,0,60,30,6,0,3,1,\n2,60,120,50,8,1,1,0,ramai\n")
    baris = rk.baca_hitungan(p, NAMA, PEMB)
    r = rk.ringkas(baris, NAMA, PCU)
    assert r["total_kelas"] == {"motor": 80, "mobil": 14, "bus": 1, "truk": 4, "lainnya": 1}
    assert r["total"] == 100
    assert r["komposisi_persen"]["motor"] == pytest.approx(80.0)
    assert r["per_jam"] == pytest.approx(3000.0)  # 100 kendaraan dalam 2 menit
    assert r["puncak"]["menit_ke"] == "2" and r["puncak"]["jumlah"] == 60
    assert r["puncak"]["per_jam"] == pytest.approx(3600.0)
    assert r["pcu_per_jam"] == pytest.approx((80 * 0.25 + 14 + 1.2 + 4 * 1.3 + 0.5) * 30)
    assert baris[1]["catatan"] == "ramai"


def test_puncak_memakai_lama_baris_dan_celah(tmp_path):
    # baris 30 detik dengan 20 kendaraan (2400/jam) lebih padat dari baris 60 detik dengan 30 (1800/jam)
    p = tulis(tmp_path, JUDUL + "a,100,160,30,0,0,0,0,\nb,200,230,20,0,0,0,0,\n")
    r = rk.ringkas(rk.baca_hitungan(p, NAMA, PEMB), NAMA)
    assert r["durasi_detik"] == pytest.approx(90.0)
    assert r["per_jam"] == pytest.approx(2000.0)
    assert r["puncak"]["menit_ke"] == "b" and r["puncak"]["per_jam"] == pytest.approx(2400.0)
    assert "pcu_per_jam" not in r


def test_excel_titik_koma_dan_desimal_koma(tmp_path):
    isi = JUDUL.replace(",", ";") + "1;120,5;180,5;10;2;0;0;0;catatan, pakai koma\n"
    baris = rk.baca_hitungan(tulis(tmp_path, isi), NAMA, PEMB)
    assert baris[0]["mulai"] == pytest.approx(120.5) and baris[0]["jumlah"]["motor"] == 10
    assert baris[0]["catatan"] == "catatan, pakai koma"


@pytest.mark.parametrize("baris_csv,pesan", [
    ("1,0,60,3,,0,0,0,\n", "kosong"),
    ("1,0,60,3,1.5,0,0,0,\n", "bilangan bulat"),
    ("1,0,60,-1,0,0,0,0,\n", "bilangan bulat"),
    ("1,0,60,x,0,0,0,0,\n", "bukan angka"),
    ("1,60,60,1,0,0,0,0,\n", "lebih besar"),
    ("1,0,60,1,0,0,0,0,\n2,30,90,1,0,0,0,0,\n", "tumpang tindih"),
])
def test_isi_tidak_sah_ditolak(tmp_path, baris_csv, pesan):
    with pytest.raises(rk.HitunganError, match=pesan):
        rk.baca_hitungan(tulis(tmp_path, JUDUL + baris_csv), NAMA, PEMB)


def test_kolom_kurang_ditolak(tmp_path):
    with pytest.raises(rk.HitunganError, match="lainnya"):
        rk.baca_hitungan(tulis(tmp_path, "mulai_detik,selesai_detik,motor,mobil,bus,truk\n0,60,1,0,0,0\n"), NAMA, PEMB)


@pytest.mark.parametrize("mulai,selesai", [(840, 900), (870, 880), (900, 960)])
def test_bagian_uji_dan_penyangga_ditolak(tmp_path, mulai, selesai):
    p = tulis(tmp_path, JUDUL + f"1,{mulai},{selesai},1,0,0,0,0,\n")
    with pytest.raises(ad.BagianUjiError):
        rk.baca_hitungan(p, NAMA, PEMB)


def test_batas_874_8_masih_boleh(tmp_path):
    p = tulis(tmp_path, JUDUL + "1,814.8,874.8,1,0,0,0,0,\n")
    assert rk.baca_hitungan(p, NAMA, PEMB)[0]["selesai"] == pytest.approx(874.8)


def test_total_rentang_dan_ground_truth(tmp_path):
    p = tulis(tmp_path, JUDUL + "1,0,60,5,1,0,0,0,\n2,60,120,7,0,1,1,0,\n3,180,240,9,0,0,0,0,\n")
    baris = rk.baca_hitungan(p, NAMA, PEMB)
    assert rk.total_rentang(baris, 0, 60) == 6
    assert rk.total_rentang(baris, 0, 120) == 15
    with pytest.raises(rk.HitunganError, match="celah"):
        rk.total_rentang(baris, 0, 240)  # 120-180 tidak dihitung
    with pytest.raises(rk.HitunganError, match="celah"):
        rk.total_rentang(baris, 0, 90)  # batas tidak sama dengan batas baris
    gt = tmp_path / "ground_truth.csv"
    assert rk.main(["--masukan", p, "--ground-truth", str(gt), "--rentang", "0", "60"]) == 0
    with open(gt, newline="", encoding="utf-8") as fh:
        assert list(csv.DictReader(fh)) == [{"garis": "timur", "arah": "masuk", "jumlah": "6"}]


def test_main_cetak_dan_galat(tmp_path, capsys):
    p = tulis(tmp_path, JUDUL + "1,0,60,5,1,0,0,0,\n")
    assert rk.main(["--masukan", p]) == 0
    keluar = capsys.readouterr().out
    assert "motor" in keluar and "kend/jam" in keluar and "PLACEHOLDER" in keluar
    assert rk.main(["--masukan", tulis(tmp_path, JUDUL + "1,900,960,1,0,0,0,0,\n", "uji.csv")]) == 1
    assert "GALAT" in capsys.readouterr().err
