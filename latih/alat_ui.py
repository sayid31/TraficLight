#!/usr/bin/env python3
"""Alat latih untuk dashboard (dipanggil server lewat LATIH_PYTHON). Keluaran: SATU baris JSON di stdout.

Subperintah (semua memakai --dir = folder kerja latih, berisi frame/, berlabel/magelang/, dataset/):
- simpan-label: simpan label satu frame dari UI (kotak YOLO atau frame kosong): tulis label dulu, lalu salin gambar
                ke berlabel/magelang/images; frame GT digabung ke klip_gt.json (tidak pernah dikurangi).
- dataset     : bangun dataset gabungan lewat siapkan() dari siapkan_dataset.py (satu-satunya sumber aturan
                pembagian split), lalu zip atomik ke <dir>/dataset.zip.

Bentuk keluaran: {"ok": true, ...} atau {"ok": false, "kode": "...", "pesan": "..."} (kode keluar 1). Pesan hanya
memuat nama frame/grup dan angka, tidak ada jalur berkas. Hanya pustaka standar + PyYAML (lewat siapkan_dataset).
"""
import argparse
import json
import math
import os
import re
import shutil
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import siapkan_dataset as sd  # noqa: E402

KELAS = sd.KELAS
PERAN = ("latih", "val", "test", "tidak", "otomatis")
MIN_TEST_PER_KELAS = 50
MAKS_MASUKAN_BYTE = 256 * 1024
MAKS_KOTAK = 500
TOLERANSI_KOTAK = 1e-6
RE_FRAME = re.compile(r"^(?P<nama>(?P<klip>[a-z0-9]+(?:-[a-z0-9]+)*_\d{8}-\d{4}(?:-\d{1,3})?)_f\d{6})\.jpg$")


class Galat(Exception):
    def __init__(self, kode, pesan):
        super().__init__(pesan)
        self.kode = kode
        self.pesan = pesan


def d_frame(d):
    return os.path.join(d, "frame")


def d_meta(d):
    return os.path.join(d, "frame", ".meta")


def d_berlabel(d):
    return os.path.join(d, "berlabel", "magelang")


def baca_json(path, bawaan):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return bawaan


def tulis_json_atomik(path, isi):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(isi, fh, indent=2, ensure_ascii=False)
    os.replace(tmp, path)


def klip_gt_tersimpan(d):
    v = baca_json(os.path.join(d_berlabel(d), "klip_gt.json"), [])
    return {k for k in v if isinstance(k, str)} if isinstance(v, list) else set()


def gt_dari_meta(d, klip):
    m = baca_json(os.path.join(d_meta(d), klip + ".json"), {})
    return bool(m.get("gt")) if isinstance(m, dict) else False


def zip_atomik(tujuan, entri):
    """entri: daftar (path_sumber, nama_arsip). Tulis ke .tmp lalu ganti atomik. JPG disimpan tanpa kompresi."""
    tmp = tujuan + ".tmp"
    try:
        with zipfile.ZipFile(tmp, "w") as zf:
            for sumber, arsip in entri:
                jenis = zipfile.ZIP_STORED if arsip.lower().endswith((".jpg", ".jpeg", ".png")) else zipfile.ZIP_DEFLATED
                zf.write(sumber, arsip, compress_type=jenis)
        os.replace(tmp, tujuan)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


# --------------------------------------------------------------------------------------------- pemeriksaan label

def _periksa_baris(nama, teks):
    """Kembalikan daftar baris label ternormalisasi 'id cx cy w h'. Hanya format kotak YOLO."""
    hasil = []
    for no, mentah in enumerate(teks.splitlines(), 1):
        t = mentah.split()
        if not t:
            continue
        if len(t) != 5:
            raise Galat("LABEL_TIDAK_VALID", f"{nama} baris {no}: harus 5 angka (id cx cy w h), bukan poligon.")
        try:
            cid = int(t[0])
            cx, cy, w, h = (float(v) for v in t[1:])
        except ValueError:
            raise Galat("LABEL_TIDAK_VALID", f"{nama} baris {no}: nilai bukan angka.") from None
        if not 0 <= cid < len(KELAS):
            raise Galat("KELAS_TIDAK_VALID", f"{nama} baris {no}: id kelas {cid} di luar 0-{len(KELAS) - 1}.")
        if not all(math.isfinite(v) and 0 <= v <= 1 for v in (cx, cy, w, h)) or w <= 0 or h <= 0:
            raise Galat("LABEL_TIDAK_VALID", f"{nama} baris {no}: koordinat harus di 0-1 dan lebar/tinggi > 0.")
        hasil.append(f"{cid} {cx:.6f} {cy:.6f} {w:.6f} {h:.6f}")
    return hasil


# --------------------------------------------------------------------------------------------- simpan-label

def _angka_json(v):
    """Angka JSON sungguhan (bukan bool/teks); selain itu None."""
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return None
    return float(v)


def _baca_masukan(path):
    try:
        if os.path.getsize(path) > MAKS_MASUKAN_BYTE:
            raise Galat("MASUKAN_TERLALU_BESAR", f"Masukan lebih dari {MAKS_MASUKAN_BYTE // 1024} KB.")
        with open(path, "rb") as fh:
            mentah = fh.read(MAKS_MASUKAN_BYTE + 1)
    except OSError:
        raise Galat("MASUKAN_TIDAK_ADA", "Berkas masukan tidak ditemukan.") from None
    if len(mentah) > MAKS_MASUKAN_BYTE:
        raise Galat("MASUKAN_TERLALU_BESAR", f"Masukan lebih dari {MAKS_MASUKAN_BYTE // 1024} KB.")

    def tolak(_):
        raise ValueError("NaN/Infinity")

    try:
        v = json.loads(mentah.decode("utf-8"), parse_constant=tolak)
    except (ValueError, UnicodeDecodeError):
        raise Galat("MASUKAN_TIDAK_VALID", "Masukan bukan JSON yang valid (NaN/Infinity juga ditolak).") from None
    if not isinstance(v, dict):
        raise Galat("MASUKAN_TIDAK_VALID", "Masukan harus objek JSON.")
    return v


def _baris_dari_kotak(kotak):
    """Validasi daftar [kelas,cx,cy,w,h]; kembalikan baris YOLO ternormalisasi (lewat _periksa_baris)."""
    if not isinstance(kotak, list):
        raise Galat("MASUKAN_TIDAK_VALID", "'kotak' harus berupa daftar.")
    if len(kotak) > MAKS_KOTAK:
        raise Galat("TERLALU_BANYAK_KOTAK", f"Maksimal {MAKS_KOTAK} kotak per frame.")
    teks = []
    for no, k in enumerate(kotak, 1):
        if not isinstance(k, (list, tuple)) or len(k) != 5:
            raise Galat("KOORDINAT_SALAH", f"Kotak {no}: harus [kelas, cx, cy, w, h].")
        kelas = k[0]
        if isinstance(kelas, bool) or not isinstance(kelas, int) or not 0 <= kelas < len(KELAS):
            raise Galat("KELAS_SALAH", f"Kotak {no}: kelas harus bilangan bulat 0-{len(KELAS) - 1}.")
        nilai = [_angka_json(v) for v in k[1:]]
        if any(v is None or not math.isfinite(v) or not 0 <= v <= 1 for v in nilai):
            raise Galat("KOORDINAT_SALAH", f"Kotak {no}: cx, cy, w, h harus angka di 0-1.")
        cx, cy, w, h = nilai
        if w <= 0 or h <= 0:
            raise Galat("KOORDINAT_SALAH", f"Kotak {no}: lebar dan tinggi harus > 0.")
        t = TOLERANSI_KOTAK
        if cx - w / 2 < -t or cx + w / 2 > 1 + t or cy - h / 2 < -t or cy + h / 2 > 1 + t:
            raise Galat("KOTAK_KELUAR_GAMBAR", f"Kotak {no}: kotak keluar dari gambar.")
        teks.append(f"{kelas} {cx:.6f} {cy:.6f} {w:.6f} {h:.6f}")
    return _periksa_baris("kotak", "\n".join(teks))


def simpan_label(d, frame, masukan_path):
    """Simpan label satu frame. Semua pemeriksaan dulu; baru menulis (label dulu, lalu gambar)."""
    m = RE_FRAME.match(frame + ".jpg") if isinstance(frame, str) and len(frame) <= 100 else None
    if not m or m.group("nama") != frame:
        raise Galat("NAMA_TIDAK_VALID", "Nama frame tidak valid.")
    klip = m.group("klip")
    masukan = _baca_masukan(masukan_path)
    kosong = masukan.get("kosong") is True
    if kosong:
        if masukan.get("kotak"):
            raise Galat("MASUKAN_TIDAK_VALID", "'kosong' tidak boleh disertai kotak.")
        baris = []
    else:
        if "kotak" not in masukan:
            raise Galat("MASUKAN_TIDAK_VALID", "Masukan harus berisi 'kotak' atau 'kosong': true.")
        baris = _baris_dari_kotak(masukan["kotak"])
        if not baris:
            raise Galat("LABEL_KOSONG_TANPA_TANDA", "Frame tanpa kotak harus ditandai kosong: true.")
    if masukan.get("klip") not in (None, klip):
        raise Galat("NAMA_TIDAK_VALID", "Klip tidak cocok dengan nama frame.")
    sumber = os.path.join(d_frame(d), frame + ".jpg")
    gam = os.path.join(d_berlabel(d), "images")
    lab = os.path.join(d_berlabel(d), "labels")
    tujuan_gam = os.path.join(gam, frame + ".jpg")
    tujuan_lab = os.path.join(lab, frame + ".txt")
    if not os.path.isfile(sumber) and not os.path.isfile(tujuan_gam):
        raise Galat("FRAME_TIDAK_ADA", "Frame tidak ditemukan.")
    gt = masukan.get("gt") is True or gt_dari_meta(d, klip) or klip in klip_gt_tersimpan(d)
    os.makedirs(gam, exist_ok=True)
    os.makedirs(lab, exist_ok=True)
    gambar_lama = os.path.isfile(tujuan_gam)
    tmp_lab, tmp_gam = tujuan_lab + ".tmp", tujuan_gam + ".tmp"
    try:
        with open(tmp_lab, "w", encoding="utf-8", newline="\n") as fh:
            fh.write("\n".join(baris) + ("\n" if baris else ""))
        os.replace(tmp_lab, tujuan_lab)
        if not os.path.isfile(tujuan_gam):
            shutil.copyfile(sumber, tmp_gam)
            os.replace(tmp_gam, tujuan_gam)
        if gt and klip not in klip_gt_tersimpan(d):
            tulis_json_atomik(os.path.join(d_berlabel(d), "klip_gt.json"), sorted(klip_gt_tersimpan(d) | {klip}))
    except BaseException:
        # Gagal di tengah: frame yang baru tidak boleh meninggalkan gambar/label sebagian.
        if not gambar_lama:
            for t in (tujuan_gam, tujuan_lab):
                try:
                    os.remove(t)
                except OSError:
                    pass
        raise
    finally:
        for t in (tmp_lab, tmp_gam):
            if os.path.exists(t):
                os.remove(t)
    return {"ok": True, "frame": frame, "kotak": len(baris), "status": "sudah" if baris else "kosong",
            "klipGt": klip in klip_gt_tersimpan(d)}


# --------------------------------------------------------------------------------------------- dataset

def _grup_berlabel(d):
    """dict grup -> daftar (gambar, label) dari berlabel/magelang."""
    gam = os.path.join(d_berlabel(d), "images")
    if not os.path.isdir(gam):
        return {}
    hasil = {}
    for g, l in sd.daftar_gambar(d_berlabel(d)):
        hasil.setdefault(sd.grup_dari_klip(sd.klip_dari_nama(g)), []).append((g, l))
    return hasil


def _tautkan(sumber, tujuan):
    try:
        os.link(sumber, tujuan)
    except OSError:
        shutil.copy2(sumber, tujuan)


def dataset(d, peran, maks_rasio, indonesia, klip_gt_tambahan=()):
    if not 0 <= maks_rasio < 1:
        raise Galat("RASIO_TIDAK_VALID", "maks-rasio harus di antara 0 dan di bawah 1.")
    grup = _grup_berlabel(d)
    if not grup:
        raise Galat("TIDAK_ADA_LABEL", "Belum ada frame berlabel. Impor label lebih dulu.")
    gt = klip_gt_tersimpan(d) | set(klip_gt_tambahan)
    grup_gt = sorted(g for g, ps in grup.items() if any(sd.klip_dari_nama(p[0]) in gt for p in ps))
    for g, p in peran.items():
        if p not in PERAN:
            raise Galat("PERAN_TIDAK_VALID", f"Peran '{p}' tidak dikenal (pilih: {', '.join(PERAN)}).")
        if g not in grup:
            raise Galat("GRUP_TIDAK_ADA", f"Grup '{g}' tidak ada di data berlabel (tersedia: {', '.join(sorted(grup))}).")
    efektif = {g: peran.get(g, "otomatis") for g in grup}
    for g in grup_gt:
        if efektif[g] in ("latih", "val"):
            raise Galat("GRUP_GT_BUKAN_TEST",
                        f"Grup {g} berisi klip hitungan manual; hanya boleh test atau tidak dipakai, bukan {efektif[g]}.")
        if efektif[g] == "otomatis":
            efektif[g] = "test"
    for p in indonesia:
        if not os.path.isfile(os.path.join(p, "data.yaml")):
            raise Galat("INDONESIA_TIDAK_ADA", "Folder Indonesia Vehicle v1 tidak ditemukan atau tanpa data.yaml.")
    dipakai = sorted(g for g, p in efektif.items() if p != "tidak")
    val = sorted(g for g in dipakai if efektif[g] == "val")
    test = sorted(g for g in dipakai if efektif[g] == "test")
    try:
        # aturan pembagian = bagi_grup (sama dengan yang dipakai siapkan); di sini hanya memvalidasi dan mengunci hasilnya
        pemb = sd.bagi_grup(dipakai, max(1, len(val)), max(1, len(test)), 42, val, test)
    except ValueError as e:
        raise Galat("PEMBAGIAN_TIDAK_VALID", str(e)) from None
    salah = [g for g in dipakai if efektif[g] == "latih" and g not in pemb["train"]]
    if salah:
        raise Galat("TENTUKAN_VAL_TEST",
                    "Grup otomatis tidak cukup untuk val dan test tanpa memakai grup latih pilihanmu. "
                    "Tentukan sendiri minimal 1 grup val dan 1 grup test.")
    kerja = os.path.join(d, ".dataset-kerja")
    shutil.rmtree(kerja, ignore_errors=True)
    stage, baru = os.path.join(kerja, "stage"), os.path.join(kerja, "dataset")
    tmp_zip = os.path.join(d, "dataset.zip")
    try:
        os.makedirs(os.path.join(stage, "images"))
        os.makedirs(os.path.join(stage, "labels"))
        for g in dipakai:
            for gambar, label in grup[g]:
                _tautkan(gambar, os.path.join(stage, "images", os.path.basename(gambar)))
                if os.path.exists(label):
                    _tautkan(label, os.path.join(stage, "labels", os.path.basename(label)))
        try:
            r = sd.siapkan(stage, baru, indonesia, len(pemb["val"]), len(pemb["test"]), maks_rasio, 42, (),
                           pemb["val"], pemb["test"])
        except (ValueError, FileNotFoundError, FileExistsError) as e:
            raise Galat("DATASET_GAGAL", str(e)) from None
        n_gt_test = sum(1 for g in grup_gt if g in pemb["test"] for p in grup[g] if sd.klip_dari_nama(p[0]) in gt)
        peringatan = [f"Kelas {k}: hanya {r['kotak_per_kelas']['test'][k]} contoh di test (< {MIN_TEST_PER_KELAS}); "
                      "jangan klaim akurasi per kelas." for k in KELAS if r["kotak_per_kelas"]["test"][k] < MIN_TEST_PER_KELAS]
        r.update({"peran_grup": efektif, "grup_tidak_dipakai": sorted(g for g in grup if efektif[g] == "tidak"),
                  "grup_gt": grup_gt, "frame_gt_di_test": n_gt_test, "maks_rasio": maks_rasio,
                  "peringatan": peringatan})
        tulis_json_atomik(os.path.join(baru, "ringkasan.json"), r)
        entri = []
        for akar, _, berkas in os.walk(baru):
            for b in sorted(berkas):
                p = os.path.join(akar, b)
                entri.append((p, os.path.relpath(p, baru).replace(os.sep, "/")))
        entri.sort(key=lambda e: e[1])
        zip_atomik(tmp_zip, entri)
        lama = os.path.join(d, "dataset")
        shutil.rmtree(lama, ignore_errors=True)
        os.replace(baru, lama)
    finally:
        shutil.rmtree(kerja, ignore_errors=True)
    return {"ok": True, "ringkasan": r, "zipByte": os.path.getsize(tmp_zip), "peringatan": peringatan}


# --------------------------------------------------------------------------------------------- CLI

def _peran_dari_arg(daftar):
    hasil = {}
    for s in daftar or []:
        g, sep, p = s.partition("=")
        if not sep or not g:
            raise Galat("PERAN_TIDAK_VALID", "Format --peran harus grup=peran.")
        hasil[g] = p
    return hasil


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sl = sub.add_parser("simpan-label")
    sl.add_argument("--dir", required=True)
    sl.add_argument("--frame", required=True, help="nama frame tanpa .jpg")
    sl.add_argument("--masukan", required=True, help="berkas JSON {kotak:[[kelas,cx,cy,w,h],...]} atau {kosong:true}")
    c = sub.add_parser("dataset")
    c.add_argument("--dir", required=True)
    c.add_argument("--peran", action="append", default=[], help="grup=peran (latih|val|test|tidak|otomatis)")
    c.add_argument("--maks-rasio", type=float, default=0.3)
    c.add_argument("--indonesia", nargs="*", default=[])
    c.add_argument("--klip-gt", nargs="*", default=[])
    arg = ap.parse_args(argv)
    try:
        if arg.cmd == "simpan-label":
            r = simpan_label(arg.dir, arg.frame, arg.masukan)
        else:
            r = dataset(arg.dir, _peran_dari_arg(arg.peran), arg.maks_rasio, arg.indonesia, arg.klip_gt)
    except Galat as e:
        print(json.dumps({"ok": False, "kode": e.kode, "pesan": e.pesan}))
        return 1
    except Exception as e:  # noqa: BLE001 - jangan bocorkan jejak ke stdout
        import traceback

        traceback.print_exc(file=sys.stderr)
        print(json.dumps({"ok": False, "kode": "PYTHON_GALAT", "pesan": f"Galat tak terduga ({type(e).__name__})."}))
        return 2
    print(json.dumps(r))
    return 0


if __name__ == "__main__":
    sys.exit(main())
