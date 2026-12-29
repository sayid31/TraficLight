#!/usr/bin/env python3
"""Bagi frame berlabel (ekspor CVAT format YOLO) ke latih/validasi menurut waktu, untuk fine-tune di Colab.

Plan: plan/2026-11-12-mvp-deteksi-yolo.md, Tugas A langkah 7.

- Waktu tiap frame diambil dari nama file (mis. `f021150_t0705.00.jpg`: frame 21150, 705,00 detik) atau dari
  `--daftar` (CSV `nama,waktu_detik`). Bagian ditentukan lewat `asset/pembagian.yaml`.
- File dari bagian uji DITOLAK (program berhenti), begitu juga file yang berjarak < penyangga (6 detik) dari batas bagian.
- Nama kelas di ekspor (`obj.names` atau `data.yaml`) harus sama dan berurutan sama dengan `asset/kelas.yaml`.
- Keluaran: `<keluar>/images/{train,val}`, `<keluar>/labels/{train,val}`, `<keluar>/data.yaml`, dan zip untuk Colab.

Pemakaian (dari root TraficLight):
  .\\.venv\\Scripts\\python.exe asset\\bagi_dataset.py --masukan ekspor_cvat.zip --gambar asset\\dataset\\cvat_latih\\images
"""
import argparse
import csv
import os
import re
import shutil
import sys
import tempfile
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import alat_data as ad  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
EKST_GAMBAR = (".jpg", ".jpeg", ".png", ".bmp")
FILE_META = {"obj.names", "obj.data", "train.txt", "valid.txt", "val.txt", "test.txt", "classes.txt"}
SUB = {"latih": "train", "validasi": "val"}


class DatasetError(ValueError):
    pass


def _nama_kelas_ekspor(akar):
    """Nama kelas dari `obj.names` (YOLO 1.1) atau `data.yaml` (Ultralytics YOLO). None bila tidak ada."""
    for dirpath, _, files in os.walk(akar):
        if "obj.names" in files:
            with open(os.path.join(dirpath, "obj.names"), encoding="utf-8") as fh:
                return [b.strip() for b in fh if b.strip()]
    for dirpath, _, files in os.walk(akar):
        if "data.yaml" in files:
            names = ad.muat_yaml(os.path.join(dirpath, "data.yaml")).get("names")
            if isinstance(names, dict):
                return [str(names[k]) for k in sorted(names, key=int)]
            if isinstance(names, list):
                return [str(n) for n in names]
    return None


def _baca_label(path, n_kelas):
    """Daftar baris label YOLO yang sudah dicek: (id_kelas, xc, yc, w, h)."""
    hasil = []
    with open(path, encoding="utf-8") as fh:
        for no, baris in enumerate(fh, 1):
            bag = baris.split()
            if not bag:
                continue
            if len(bag) != 5:
                raise DatasetError(f"{path} baris {no}: harus 5 kolom (kelas xc yc w h), didapat {len(bag)}")
            try:
                c = int(bag[0])
                v = [float(x) for x in bag[1:]]
            except ValueError:
                raise DatasetError(f"{path} baris {no}: bukan angka: {baris.strip()!r}")
            if not 0 <= c < n_kelas:
                raise DatasetError(f"{path} baris {no}: id kelas {c} di luar 0..{n_kelas - 1}")
            if not all(-1e-6 <= x <= 1 + 1e-6 for x in v) or v[2] <= 0 or v[3] <= 0:
                raise DatasetError(f"{path} baris {no}: koordinat harus ternormalisasi 0..1 dan lebar/tinggi > 0")
            hasil.append((c, *v))
    return hasil


def _indeks_gambar(folder_list):
    idx = {}
    for folder in folder_list:
        if not folder:
            continue
        for dirpath, _, files in os.walk(folder):
            for f in files:
                stem, ext = os.path.splitext(f)
                if ext.lower() in EKST_GAMBAR:
                    idx.setdefault(stem, os.path.join(dirpath, f))
    return idx


def _baca_daftar(path):
    if not path:
        return {}
    with open(path, encoding="utf-8", newline="") as fh:
        return {os.path.splitext(os.path.basename(r["nama"]))[0]: float(r["waktu_detik"]) for r in csv.DictReader(fh)}


def kumpulkan(akar, kelas, pemb, gambar_dir=None, daftar=None):
    """Periksa ekspor dan kembalikan daftar item {stem, label, gambar, frame, waktu, bagian, kotak}.

    Melempar ad.BagianUjiError bila ada file bagian uji dan DatasetError untuk masalah lain (penyangga, label rusak,
    gambar hilang, nama kelas berbeda)."""
    nama = _nama_kelas_ekspor(akar)
    if nama is not None and nama != kelas["nama"]:
        raise DatasetError(f"Nama/urutan kelas di ekspor {nama} tidak sama dengan kelas.yaml {kelas['nama']}. "
                           "Perbaiki urutan label di proyek CVAT (lihat asset/pedoman_label.md).")
    daftar = daftar or {}
    gambar = _indeks_gambar([akar, gambar_dir])
    items, uji, penyangga, tanpa_waktu, tanpa_gambar = [], [], [], [], []
    stems = set()
    for dirpath, _, files in os.walk(akar):
        for f in sorted(files):
            if not f.lower().endswith(".txt") or f.lower() in FILE_META:
                continue
            stem = os.path.splitext(f)[0]
            if stem in stems:
                raise DatasetError(f"nama label ganda: {stem}")
            stems.add(stem)
            fw = ad.waktu_dari_nama(stem, pemb["fps"])
            if fw is not None:
                idx, t = fw
                bagian = ad.bagian_dari_frame(idx, pemb)
            elif stem in daftar:
                idx, t = None, daftar[stem]
                bagian = ad.bagian_dari_waktu(t, pemb)
            else:
                tanpa_waktu.append(stem)
                continue
            if bagian == "uji":
                uji.append(f"{stem} ({t:.2f} s)")
                continue
            if ad.langgar_penyangga(t, pemb):
                penyangga.append(f"{stem} ({t:.2f} s)")
                continue
            if stem not in gambar:
                tanpa_gambar.append(stem)
                continue
            items.append({"stem": stem, "label": os.path.join(dirpath, f), "gambar": gambar[stem], "frame": idx,
                          "waktu": t, "bagian": bagian,
                          "kotak": _baca_label(os.path.join(dirpath, f), len(kelas["nama"]))})

    def _daftar(xs):
        return ", ".join(xs[:10]) + (f", ... (+{len(xs) - 10})" if len(xs) > 10 else "")

    if uji:
        raise ad.BagianUjiError(f"{len(uji)} file dari bagian uji DITOLAK (tidak boleh untuk latih/validasi): "
                                f"{_daftar(uji)}")
    masalah = []
    if penyangga:
        masalah.append(f"{len(penyangga)} file berjarak < {pemb['penyangga']:g} detik dari batas bagian: "
                       f"{_daftar(penyangga)}")
    if tanpa_waktu:
        masalah.append(f"{len(tanpa_waktu)} label tanpa waktu (nama bukan f<frame>_t<detik> dan tidak ada di "
                       f"--daftar): {_daftar(tanpa_waktu)}")
    if tanpa_gambar:
        masalah.append(f"{len(tanpa_gambar)} label tanpa gambar (beri --gambar): {_daftar(tanpa_gambar)}")
    if masalah:
        raise DatasetError("; ".join(masalah))
    if not items:
        raise DatasetError(f"tidak ada label di {akar}")
    return items


def tulis(items, keluar, kelas, timpa=False):
    """Salin gambar dan label ke struktur YOLO + data.yaml. Kembalikan ringkasan {bagian: {frame, kotak per kelas}}."""
    if os.path.exists(keluar) and os.listdir(keluar):
        if not timpa:
            raise DatasetError(f"folder keluaran {keluar} tidak kosong; pakai --timpa untuk mengganti isinya")
        shutil.rmtree(keluar)
    ringkas = {b: {"frame": 0, "kotak": {k: 0 for k in kelas["nama"]}} for b in SUB}
    for b, sub in SUB.items():
        os.makedirs(os.path.join(keluar, "images", sub), exist_ok=True)
        os.makedirs(os.path.join(keluar, "labels", sub), exist_ok=True)
    for it in items:
        sub = SUB[it["bagian"]]
        ext = os.path.splitext(it["gambar"])[1].lower()
        shutil.copyfile(it["gambar"], os.path.join(keluar, "images", sub, it["stem"] + ext))
        with open(os.path.join(keluar, "labels", sub, it["stem"] + ".txt"), "w", encoding="utf-8") as fh:
            for c, xc, yc, w, h in it["kotak"]:
                fh.write(f"{c} {xc:.6f} {yc:.6f} {w:.6f} {h:.6f}\n")
        r = ringkas[it["bagian"]]
        r["frame"] += 1
        for c, *_ in it["kotak"]:
            r["kotak"][kelas["nama"][c]] += 1
    with open(os.path.join(keluar, "data.yaml"), "w", encoding="utf-8") as fh:
        fh.write("# Dibuat asset/bagi_dataset.py dari asset/kelas.yaml. Tanpa 'path': ultralytics memakai folder file ini.\n")
        fh.write("train: images/train\nval: images/val\n")
        fh.write(f"nc: {len(kelas['nama'])}\nnames:\n")
        for i, n in enumerate(kelas["nama"]):
            fh.write(f"  {i}: {n}\n")
    return ringkas


def bagi(masukan, keluar, kelas, pemb, gambar_dir=None, daftar=None, timpa=False):
    """Seluruh proses untuk folder ekspor yang sudah diekstrak."""
    return tulis(kumpulkan(masukan, kelas, pemb, gambar_dir, daftar), keluar, kelas, timpa)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--masukan", required=True, help="folder atau zip ekspor CVAT (YOLO 1.1 / Ultralytics YOLO)")
    ap.add_argument("--gambar", default=None, help="folder frame asli bila ekspor CVAT tanpa gambar")
    ap.add_argument("--daftar", default=None, help="CSV opsional nama,waktu_detik untuk file tanpa waktu di nama")
    ap.add_argument("--keluar", default=os.path.join(HERE, "dataset", "yolo"))
    ap.add_argument("--zip", default=os.path.join(HERE, "dataset", "yolo.zip"), help="zip untuk Colab; '' = tanpa zip")
    ap.add_argument("--kelas", default=ad.KELAS_DEFAULT)
    ap.add_argument("--pembagian", default=ad.PEMBAGIAN_DEFAULT)
    ap.add_argument("--timpa", action="store_true", help="hapus isi folder keluaran lama")
    a = ap.parse_args()
    kelas, pemb = ad.baca_kelas(a.kelas), ad.baca_pembagian(a.pembagian)
    try:
        with tempfile.TemporaryDirectory() as tmp:
            akar = a.masukan
            if zipfile.is_zipfile(a.masukan):
                with zipfile.ZipFile(a.masukan) as z:
                    z.extractall(tmp)
                akar = tmp
            ringkas = bagi(akar, a.keluar, kelas, pemb, a.gambar, _baca_daftar(a.daftar), a.timpa)
    except (DatasetError, ad.BagianUjiError) as e:
        raise SystemExit(f"GAGAL: {e}")
    print(f"Tersimpan: {a.keluar}")
    for b, r in ringkas.items():
        kotak = " ".join(f"{k}={v}" for k, v in r["kotak"].items())
        print(f"  {b}: {r['frame']} frame, kotak: {kotak}")
    if a.zip:
        base = re.sub(r"\.zip$", "", a.zip, flags=re.I)
        shutil.make_archive(base, "zip", a.keluar)
        print(f"Zip untuk Colab: {base}.zip")


if __name__ == "__main__":
    main()
