#!/usr/bin/env python3
"""Gabung dataset fine-tune: frame CCTV Magelang (utama) + Indonesia Vehicle v1 (tambahan, hanya latih).

Aturan:
- Dataset Magelang: 7 kelas, urutan tetap: motor 0, mobil 1, bus 2, truk 3, sepeda 4, becak 5, bentor 6 (keputusan
  30 Nov 2026; pikap = mobil). Indonesia Vehicle v1 hanya punya 4 kelas pertama.
- Mode Eksperimen 0 (--hanya-indonesia): hanya Indonesia Vehicle v1, 4 kelas (motor, mobil, bus, truk), split bawaan
  dataset (train/valid/test), duplikat augmentasi yang bocor ke valid/test dibuang. Tanpa data Magelang.
- Magelang dibagi per GRUP (tanggal-jam rekaman, dari nama berkas), bukan acak per frame, supaya frame yang
  hampir sama tidak bocor antar split. Grup val dan test berbeda satu sama lain dan dari grup latih.
- Klip untuk hitungan manual (--klip-gt) DIKELUARKAN dari semua split.
- Indonesia Vehicle v1: nama kelas dipetakan, poligon diubah ke kotak, duplikat augmentasi Roboflow dibuang,
  jumlahnya dibatasi (--maks-rasio) dan HANYA masuk train.
- Keluaran: images|labels/{train,val,test}, data.yaml, ATRIBUSI.txt, ringkasan.json. Berkas disalin, sumber tidak diubah.

Nama berkas Magelang: <klip>_f<nomor>.jpg dengan <klip> = magelang_YYYYMMDD-HHMM (mis. magelang_20261201-0715_f000120.jpg).
Hanya mengandalkan pustaka standar + PyYAML.
"""
import argparse
import hashlib
import json
import os
import random
import re
import shutil
import sys
from collections import Counter, defaultdict

import yaml

KELAS = ["motor", "mobil", "bus", "truk", "sepeda", "becak", "bentor"]
KELAS_EKS0 = KELAS[:4]  # Indonesia Vehicle v1 tak punya sepeda/becak/bentor
EKST = (".jpg", ".jpeg", ".png", ".bmp")
PETA_INDONESIA = {"bus": "bus", "mobil": "mobil", "motor": "motor", "pickup": "mobil", "truck": "truk", "truk": "truk"}
RE_KLIP = re.compile(r"^(?P<klip>.+?)_f\d+", re.I)
RE_GRUP = re.compile(r"(\d{8})-(\d{2})\d{2}")
RE_RF = re.compile(r"^(?P<dasar>.+?)_(?:jpg|jpeg|png)\.rf\.[0-9a-f]+$", re.I)


def klip_dari_nama(nama):
    """Nama klip dari nama berkas (tanpa ekstensi). Tanpa pola `_f<nomor>`, seluruh nama dipakai."""
    dasar = os.path.splitext(os.path.basename(nama))[0]
    m = RE_KLIP.match(dasar)
    return m.group("klip") if m else dasar


def grup_dari_klip(klip):
    """Grup = tanggal + jam (YYYYMMDD-HH) dari nama klip. Tanpa pola itu, klip menjadi grupnya sendiri."""
    m = RE_GRUP.search(klip)
    return f"{m.group(1)}-{m.group(2)}" if m else klip


def poligon_ke_kotak(angka):
    """Daftar angka [x1,y1,x2,y2,...] ternormalisasi -> (cx,cy,w,h) terpotong ke [0,1]; None bila degenerat."""
    xs = [min(1.0, max(0.0, v)) for v in angka[0::2]]
    ys = [min(1.0, max(0.0, v)) for v in angka[1::2]]
    w, h = max(xs) - min(xs), max(ys) - min(ys)
    if w < 1e-4 or h < 1e-4:
        return None
    return ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, w, h)


def baca_label(path, peta_id):
    """Baca label YOLO (kotak atau poligon). `peta_id`: id sumber -> id kita (id tak ada di peta dibuang).
    Kembalikan (daftar baris 'id cx cy w h', jumlah poligon, jumlah dibuang)."""
    baris, poligon, buang = [], 0, 0
    if not os.path.exists(path):
        return baris, poligon, buang
    with open(path, encoding="utf-8") as fh:
        for mentah in fh:
            t = mentah.split()
            if not t:
                continue
            try:
                cid = int(float(t[0]))
                angka = [float(v) for v in t[1:]]
            except ValueError:
                buang += 1
                continue
            if cid not in peta_id:
                buang += 1
                continue
            if len(angka) == 4:
                cx, cy, w, h = angka
                k = poligon_ke_kotak([cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2])
            elif len(angka) >= 6 and len(angka) % 2 == 0:
                poligon += 1
                k = poligon_ke_kotak(angka)
            else:
                k = None
            if k is None:
                buang += 1
                continue
            baris.append(f"{peta_id[cid]} {k[0]:.6f} {k[1]:.6f} {k[2]:.6f} {k[3]:.6f}")
    return baris, poligon, buang


def daftar_gambar(folder):
    """Pasangan (path gambar, path label) dari <folder>/images dan <folder>/labels (atau folder datar)."""
    gam = os.path.join(folder, "images")
    lab = os.path.join(folder, "labels")
    if not os.path.isdir(gam):
        gam, lab = folder, folder
    hasil = []
    for n in sorted(os.listdir(gam)):
        if n.lower().endswith(EKST):
            hasil.append((os.path.join(gam, n), os.path.join(lab, os.path.splitext(n)[0] + ".txt")))
    return hasil


def _hash(teks, seed):
    return int(hashlib.sha1(f"{seed}:{teks}".encode()).hexdigest(), 16)


def bagi_grup(grup, n_val, n_test, seed, paksa_val=(), paksa_test=()):
    """Bagi daftar grup ke train/val/test secara deterministik. Grup di paksa_* ditetapkan lebih dulu."""
    grup = sorted(set(grup))
    for g in list(paksa_val) + list(paksa_test):
        if g not in grup:
            raise ValueError(f"grup '{g}' tidak ada di data Magelang (grup tersedia: {', '.join(grup)})")
    if set(paksa_val) & set(paksa_test):
        raise ValueError("grup val dan test tidak boleh sama")
    val, test = list(paksa_val), list(paksa_test)
    sisa = sorted((g for g in grup if g not in val and g not in test), key=lambda g: _hash(g, seed))
    while len(val) < n_val and len(sisa) > 1:
        val.append(sisa.pop(0))
    while len(test) < n_test and len(sisa) > 1:
        test.append(sisa.pop(0))
    if len(val) < n_val or len(test) < n_test or not sisa:
        raise ValueError(f"grup tidak cukup: {len(grup)} grup, butuh {n_val} val + {n_test} test + minimal 1 latih")
    return {"train": sorted(sisa), "val": sorted(val), "test": sorted(test)}


def nama_kelas_sumber(data_yaml):
    """Daftar nama kelas dari data.yaml (list atau dict id->nama)."""
    with open(data_yaml, encoding="utf-8") as fh:
        d = yaml.safe_load(fh)
    n = d["names"]
    if isinstance(n, dict):
        return [n[k] for k in sorted(n, key=int)]
    return list(n)


def peta_indonesia(nama_sumber, pickup="mobil"):
    """id sumber -> id kita. Nama tak dikenal dibuang. `pickup` bisa 'mobil' atau 'truk' (keputusan pengguna)."""
    peta_nama = dict(PETA_INDONESIA, pickup=pickup)
    hasil = {}
    for i, n in enumerate(nama_sumber):
        t = peta_nama.get(n.strip().lower())
        if t:
            hasil[i] = KELAS.index(t)
    return hasil


def tanpa_duplikat_rf(pasangan):
    """Roboflow membuat beberapa versi augmentasi per foto (`<dasar>_jpg.rf.<hash>`); simpan satu per `<dasar>`."""
    terlihat, hasil = set(), []
    for g, l in pasangan:
        m = RE_RF.match(os.path.splitext(os.path.basename(g))[0])
        kunci = m.group("dasar") if m else os.path.basename(g)
        if kunci in terlihat:
            continue
        terlihat.add(kunci)
        hasil.append((g, l))
    return hasil


def _salin(g, baris, nama, split, keluar):
    os.makedirs(os.path.join(keluar, "images", split), exist_ok=True)
    os.makedirs(os.path.join(keluar, "labels", split), exist_ok=True)
    shutil.copy2(g, os.path.join(keluar, "images", split, nama + os.path.splitext(g)[1].lower()))
    with open(os.path.join(keluar, "labels", split, nama + ".txt"), "w", encoding="utf-8") as fh:
        fh.write("\n".join(baris) + ("\n" if baris else ""))


def siapkan(magelang, keluar, indonesia=(), n_val=1, n_test=1, maks_rasio=0.3, seed=42, klip_gt=(),
            grup_val=(), grup_test=(), pickup="mobil", timpa=False):
    """Bangun dataset gabungan. Kembalikan dict ringkasan (angka saja)."""
    if os.path.exists(keluar) and os.listdir(keluar) and not timpa:
        raise FileExistsError(f"{keluar} sudah berisi; pakai --timpa atau folder lain")
    if not 0 <= maks_rasio < 1:
        raise ValueError("maks_rasio harus di [0,1)")
    gt = {klip_dari_nama(k) for k in klip_gt}
    peta_mgl = {i: i for i in range(len(KELAS))}
    per_grup = defaultdict(list)
    dikeluarkan = 0
    for g, l in daftar_gambar(magelang):
        klip = klip_dari_nama(g)
        if klip in gt:
            dikeluarkan += 1
            continue
        per_grup[grup_dari_klip(klip)].append((g, l))
    if not per_grup:
        raise ValueError("tidak ada frame Magelang yang bisa dipakai")
    pembagian = bagi_grup(list(per_grup), n_val, n_test, seed, grup_val, grup_test)
    ringkas = {"kelas": KELAS, "seed": seed, "frame_gt_dikeluarkan": dikeluarkan, "grup": pembagian, "split": {}}
    hitung = {s: Counter() for s in ("train", "val", "test")}
    tanpa_kotak = Counter()
    for split, daftar in pembagian.items():
        for gr in daftar:
            for g, l in per_grup[gr]:
                baris, _, _ = baca_label(l, peta_mgl)
                _salin(g, baris, "mgl_" + os.path.splitext(os.path.basename(g))[0], split, keluar)
                hitung[split].update(int(b.split()[0]) for b in baris)
                ringkas["split"].setdefault(split, {"gambar": 0, "kotak": 0})
                ringkas["split"][split]["gambar"] += 1
                ringkas["split"][split]["kotak"] += len(baris)
                if not baris:
                    tanpa_kotak[split] += 1
    n_utama = ringkas["split"]["train"]["gambar"]
    batas = int(maks_rasio * n_utama / (1 - maks_rasio)) if maks_rasio < 1 else 0
    tambahan = {"tersedia": 0, "dipakai": 0, "poligon": 0, "kotak_dibuang": 0}
    rng = random.Random(seed)
    dipakai = []
    for folder in indonesia:
        nama = nama_kelas_sumber(os.path.join(folder, "data.yaml"))
        peta = peta_indonesia(nama, pickup)
        pasangan = tanpa_duplikat_rf(daftar_gambar_indonesia(folder))
        tambahan["tersedia"] += len(pasangan)
        dipakai += [(g, l, peta, os.path.basename(folder.rstrip("/\\"))) for g, l in pasangan]
    rng.shuffle(dipakai)
    for g, l, peta, tag in dipakai[:batas]:
        baris, poli, buang = baca_label(l, peta)
        if not baris:
            continue
        _salin(g, baris, f"iv1_{tag}_" + os.path.splitext(os.path.basename(g))[0][:60], "train", keluar)
        hitung["train"].update(int(b.split()[0]) for b in baris)
        tambahan["dipakai"] += 1
        tambahan["poligon"] += poli
        tambahan["kotak_dibuang"] += buang
        ringkas["split"]["train"]["gambar"] += 1
        ringkas["split"]["train"]["kotak"] += len(baris)
    ringkas["indonesia_vehicle_v1"] = tambahan
    ringkas["frame_tanpa_kotak"] = dict(tanpa_kotak)
    ringkas["kotak_per_kelas"] = {s: {KELAS[i]: c[i] for i in range(len(KELAS))} for s, c in hitung.items()}
    tot_train = ringkas["split"]["train"]["gambar"]
    ringkas["porsi_tambahan_di_train"] = round(tambahan["dipakai"] / tot_train, 3) if tot_train else 0.0
    os.makedirs(keluar, exist_ok=True)
    with open(os.path.join(keluar, "data.yaml"), "w", encoding="utf-8") as fh:
        yaml.safe_dump({"path": ".", "train": "images/train", "val": "images/val", "test": "images/test",
                        "nc": len(KELAS), "names": {i: n for i, n in enumerate(KELAS)}}, fh, sort_keys=False)
    with open(os.path.join(keluar, "ATRIBUSI.txt"), "w", encoding="utf-8") as fh:
        fh.write("Berkas berawalan iv1_ berasal dari 'Indonesia Vehicle v1' (Roboflow, proyek arkhsat-project/"
                 "indonesia-vehicle-ww6hv, versi 1), lisensi CC BY 4.0: https://creativecommons.org/licenses/by/4.0/\n"
                 "Label dipetakan ke kelas kita (Pickup = mobil) dan poligon diubah menjadi kotak. Berkas berawalan mgl_ adalah frame CCTV Magelang.\n")
    with open(os.path.join(keluar, "ringkasan.json"), "w", encoding="utf-8") as fh:
        json.dump(ringkas, fh, indent=2, ensure_ascii=False)
    return ringkas


def dasar_rf(path):
    """Nama dasar foto sumber (tanpa `_jpg.rf.<hash>`); tanpa pola itu, nama berkas tanpa ekstensi."""
    n = os.path.splitext(os.path.basename(path))[0]
    m = RE_RF.match(n)
    return m.group("dasar") if m else n


def kumpulkan_indonesia_per_split(folders):
    """Kumpulkan pasangan (gambar, label) per split bawaan dari satu atau lebih folder sumber.
    Sumber bisa terbelah (gambar di satu folder, label di folder lain); label dicari lewat nama berkas di semua
    folder pada split yang sama. Gambar tanpa label ditemukan dilewati dan dihitung. Kembalikan (dict split->pasangan, tanpa_label)."""
    nama_split = {"train": "train", "valid": "val", "val": "val", "test": "test"}
    gambar, label = defaultdict(dict), defaultdict(dict)
    for folder in folders:
        for sub, tujuan in nama_split.items():
            p = os.path.join(folder, sub)
            gam, lab = os.path.join(p, "images"), os.path.join(p, "labels")
            if os.path.isdir(gam):
                for n in sorted(os.listdir(gam)):
                    if n.lower().endswith(EKST):
                        gambar[tujuan].setdefault(os.path.splitext(n)[0], os.path.join(gam, n))
            if os.path.isdir(lab):
                for n in sorted(os.listdir(lab)):
                    if n.endswith(".txt"):
                        label[tujuan].setdefault(n[:-4], os.path.join(lab, n))
    hasil, tanpa_label = {}, 0
    for sp in ("train", "val", "test"):
        hasil[sp] = []
        for stem, g in sorted(gambar[sp].items()):
            if stem in label[sp]:
                hasil[sp].append((g, label[sp][stem]))
            else:
                tanpa_label += 1
    return hasil, tanpa_label


def siapkan_eks0(indonesia, keluar, pickup="mobil", timpa=False):
    """Eksperimen 0: hanya Indonesia Vehicle v1, 4 kelas, split bawaan. Kembalikan dict ringkasan (angka saja)."""
    if os.path.exists(keluar) and os.listdir(keluar) and not timpa:
        raise FileExistsError(f"{keluar} sudah berisi; pakai --timpa atau folder lain")
    peta = None
    for folder in indonesia:
        yml = os.path.join(folder, "data.yaml")
        if os.path.exists(yml):
            peta = peta_indonesia(nama_kelas_sumber(yml), pickup)
            break
    if peta is None:
        raise FileNotFoundError("data.yaml Indonesia Vehicle v1 tidak ditemukan di folder sumber")
    per_split, tanpa_label = kumpulkan_indonesia_per_split(indonesia)
    ringkas = {"mode": "eksperimen0", "kelas": KELAS_EKS0, "gambar_tanpa_label": tanpa_label, "split": {},
               "duplikat_augmentasi_dibuang": {}, "kebocoran_dibuang": {}, "kotak_per_kelas": {}, "poligon": 0,
               "kotak_dibuang": 0, "gambar_tanpa_kotak_dibuang": 0}
    # satu foto sumber per split; valid/test yang fotonya juga ada di train (atau test di valid) dibuang
    unik = {}
    for sp in ("train", "val", "test"):
        u = tanpa_duplikat_rf(per_split[sp])
        ringkas["duplikat_augmentasi_dibuang"][sp] = len(per_split[sp]) - len(u)
        unik[sp] = u
    dasar_train = {dasar_rf(g) for g, _ in unik["train"]}
    n_val, n_test = len(unik["val"]), len(unik["test"])
    unik["val"] = [x for x in unik["val"] if dasar_rf(x[0]) not in dasar_train]
    dasar_val = {dasar_rf(g) for g, _ in unik["val"]}
    unik["test"] = [x for x in unik["test"] if dasar_rf(x[0]) not in dasar_train | dasar_val]
    ringkas["kebocoran_dibuang"] = {"val_dari_train": n_val - len(unik["val"]),
                                    "test_dari_train_atau_val": n_test - len(unik["test"])}
    for sp in ("train", "val", "test"):
        hitung = Counter()
        n_gambar = n_kotak = 0
        for g, l in unik[sp]:
            baris, poli, buang = baca_label(l, peta)
            ringkas["poligon"] += poli
            ringkas["kotak_dibuang"] += buang
            if not baris:
                ringkas["gambar_tanpa_kotak_dibuang"] += 1
                continue
            _salin(g, baris, "iv1_" + os.path.splitext(os.path.basename(g))[0][:80], sp, keluar)
            hitung.update(int(b.split()[0]) for b in baris)
            n_gambar += 1
            n_kotak += len(baris)
        ringkas["split"][sp] = {"gambar": n_gambar, "kotak": n_kotak}
        ringkas["kotak_per_kelas"][sp] = {KELAS_EKS0[i]: hitung[i] for i in range(len(KELAS_EKS0))}
    os.makedirs(keluar, exist_ok=True)
    with open(os.path.join(keluar, "data.yaml"), "w", encoding="utf-8") as fh:
        yaml.safe_dump({"path": ".", "train": "images/train", "val": "images/val", "test": "images/test",
                        "nc": len(KELAS_EKS0), "names": {i: n for i, n in enumerate(KELAS_EKS0)}}, fh, sort_keys=False)
    with open(os.path.join(keluar, "ATRIBUSI.txt"), "w", encoding="utf-8") as fh:
        fh.write("Seluruh berkas berasal dari 'Indonesia Vehicle v1' (Roboflow, proyek arkhsat-project/"
                 "indonesia-vehicle-ww6hv, versi 1), lisensi CC BY 4.0: https://creativecommons.org/licenses/by/4.0/\n"
                 "Label dipetakan ke 4 kelas (Pickup = mobil) dan poligon diubah menjadi kotak.\n")
    with open(os.path.join(keluar, "ringkasan.json"), "w", encoding="utf-8") as fh:
        json.dump(ringkas, fh, indent=2, ensure_ascii=False)
    return ringkas


def daftar_gambar_indonesia(folder):
    """Kumpulkan pasangan dari <folder>/{train,valid,test}/{images,labels}."""
    hasil = []
    for sub in ("train", "valid", "val", "test"):
        p = os.path.join(folder, sub)
        if os.path.isdir(os.path.join(p, "images")):
            hasil += daftar_gambar(p)
    return hasil


def cetak(r):
    print("Ringkasan (angka saja):")
    for s in ("train", "val", "test"):
        d = r["split"].get(s, {"gambar": 0, "kotak": 0})
        rata = d["kotak"] / d["gambar"] if d["gambar"] else 0
        print(f"  {s:5s} gambar={d['gambar']:5d} kotak={d['kotak']:6d} rata2/gambar={rata:5.1f} "
              f"per kelas={r['kotak_per_kelas'][s]}")
    print(f"  grup: {r['grup']}")
    print(f"  Indonesia Vehicle v1: {r['indonesia_vehicle_v1']} porsi di train={r['porsi_tambahan_di_train']}")
    print(f"  frame GT dikeluarkan={r['frame_gt_dikeluarkan']} frame tanpa kotak={r['frame_tanpa_kotak']}")


def cetak_eks0(r):
    print("Ringkasan Eksperimen 0 (angka saja):")
    for sp in ("train", "val", "test"):
        d = r["split"][sp]
        rata = d["kotak"] / d["gambar"] if d["gambar"] else 0
        print(f"  {sp:5s} gambar={d['gambar']:5d} kotak={d['kotak']:6d} kotak/gambar={rata:5.2f} "
              f"per kelas={r['kotak_per_kelas'][sp]}")
    print(f"  duplikat augmentasi dibuang: {r['duplikat_augmentasi_dibuang']}")
    print(f"  kebocoran dibuang: {r['kebocoran_dibuang']}")
    print(f"  poligon diubah={r['poligon']} kotak dibuang={r['kotak_dibuang']} "
          f"gambar tanpa label={r['gambar_tanpa_label']} gambar tanpa kotak dibuang={r['gambar_tanpa_kotak_dibuang']}")


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--magelang", help="folder ekspor YOLO frame Magelang (images/ dan labels/); wajib kecuali --hanya-indonesia")
    p.add_argument("--hanya-indonesia", action="store_true",
                   help="Eksperimen 0: hanya Indonesia Vehicle v1, 4 kelas, split bawaan (butuh --indonesia)")
    p.add_argument("--indonesia", nargs="*", default=[], help="folder Indonesia Vehicle v1 (boleh lebih dari satu)")
    p.add_argument("--keluar", required=True)
    p.add_argument("--klip-gt", nargs="*", default=[], help="klip hitungan manual (dikeluarkan dari semua split)")
    p.add_argument("--grup-val", nargs="*", default=[], help="grup (YYYYMMDD-HH) untuk val; kosong = otomatis")
    p.add_argument("--grup-test", nargs="*", default=[], help="grup untuk test; kosong = otomatis")
    p.add_argument("--n-val", type=int, default=1, help="jumlah grup val (minimum)")
    p.add_argument("--n-test", type=int, default=1, help="jumlah grup test (minimum)")
    p.add_argument("--maks-rasio", type=float, default=0.3, help="porsi maks frame tambahan di train (0,3 = 30%%)")
    p.add_argument("--pickup", choices=["mobil", "truk"], default="mobil")
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--timpa", action="store_true")
    a = p.parse_args(argv)
    if a.hanya_indonesia:
        if not a.indonesia:
            print("GAGAL: --hanya-indonesia butuh --indonesia <folder> ...")
            return 1
        try:
            r = siapkan_eks0(a.indonesia, a.keluar, a.pickup, a.timpa)
        except (ValueError, FileExistsError, FileNotFoundError) as e:
            print("GAGAL:", e)
            return 1
        cetak_eks0(r)
        return 0
    if not a.magelang:
        print("GAGAL: --magelang wajib (atau pakai --hanya-indonesia)")
        return 1
    try:
        r = siapkan(a.magelang, a.keluar, a.indonesia, max(a.n_val, len(a.grup_val)), max(a.n_test, len(a.grup_test)),
                    a.maks_rasio, a.seed, a.klip_gt, a.grup_val, a.grup_test, a.pickup, a.timpa)
    except (ValueError, FileExistsError, FileNotFoundError) as e:
        print("GAGAL:", e)
        return 1
    cetak(r)
    return 0


if __name__ == "__main__":
    sys.exit(main())
