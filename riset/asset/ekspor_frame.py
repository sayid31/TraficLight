#!/usr/bin/env python3
"""Ekspor frame `videoCoba.mp4` untuk pelabelan di app.cvat.ai (format YOLO 1.1).

Plan: plan/2026-11-12-mvp-deteksi-yolo.md, Tugas A langkah 4-5.

Mode `latih` (bagian latih + validasi, dengan penyangga 6 detik dari batas bagian):
- kandidat tiap `--langkah` detik (default 2) di latih (0-698,6 s) dan validasi (710,6-874,8 s); frame bagian uji dan
  penyangganya ditolak penjaga (`alat_data.tolak_uji`);
- tiap kandidat: deteksi yolo26s (conf 0,25) dan `QueueMeter` (latar baru, ambang default);
  padat = antrean >= 50% atau motor terdeteksi di zona antrean >= 10, selain itu sepi_sedang;
- dipilih acak (seed tetap) ±80 latih + ±20 validasi, ±70% padat, jarak antar-frame >= 6 detik;
- pra-label: kotak yolo26s conf 0,25 yang dipetakan lewat `kelas.yaml` dan titik tengah bawahnya di area yang tidak
  diabu-abukan (zona + margin).
Mode `uji` (wajib `--bagian uji`; hanya uji akhir, tidak untuk menyetel):
- kandidat tiap 2 detik di 886,8-1258,2 s, TANPA YOLO dan TANPA pra-label;
- berstrata dari `QueueMeter` (sepi = 0%, sedang = > 0 dan < 50%, padat = >= 50%), target 14/13/13, jarak >= 6 detik.
  Ambang `QueueMeter` di sini masih ambang lama (disetel ulang di Tugas D); hanya dipakai untuk memilih strata.
Semua frame: overlay wajah diburamkan, area di luar (antrean timur ∪ area lain) + `margin_abu_px` diabu-abukan.

Keluaran (default di asset/dataset/): folder `cvat_<mode>/` dan `cvat_<mode>.zip` berisi `obj.names`, `obj.data`,
`train.txt`, `obj_train_data/<nama>.jpg` (+ `<nama>.txt` pra-label untuk mode latih), serta CSV daftar frame
(`frame_latih.csv` / `frame_uji.csv`). Nama file: `f<frame 6 digit>_t<detik>`, mis. `f021150_t0705.00.jpg`.

Pemakaian (dari root TraficLight):
  .\\.venv\\Scripts\\python.exe asset\\ekspor_frame.py --mode latih --device cpu
  .\\.venv\\Scripts\\python.exe asset\\ekspor_frame.py --mode uji --bagian uji
"""
import argparse
import bisect
import csv
import json
import math
import os
import random
import shutil
import sys
import time
import zipfile

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import alat_data as ad  # noqa: E402
import yolo_traffic as yt  # noqa: E402  (hanya logika; ultralytics diimpor di dalam fungsi)

DATASET = os.path.join(HERE, "dataset")
ZONA_ANTREAN = "antrean timur"
EPS = 1e-6


class EksporError(ValueError):
    pass


# ---------------------------------------------------------------------------------------------------------------------
# Kandidat dan penjaga bagian
# ---------------------------------------------------------------------------------------------------------------------
def periksa_mode(mode, bagian):
    """Daftar bagian yang boleh diekspor untuk mode. Mode latih hanya latih/validasi; mode uji wajib `--bagian uji`
    yang ditulis eksplisit."""
    daftar = [b.strip() for b in (bagian or "").split(",") if b.strip()]
    if mode == "latih":
        daftar = daftar or ["latih", "validasi"]
        if any(b not in ("latih", "validasi") for b in daftar):
            raise ad.BagianUjiError(f"mode latih hanya boleh bagian latih/validasi, didapat {daftar}")
        return daftar
    if mode == "uji":
        if daftar != ["uji"]:
            raise EksporError("mode uji wajib diberi --bagian uji secara eksplisit (hanya untuk uji akhir)")
        return daftar
    raise EksporError(f"mode tidak dikenal: {mode}")


def rentang_bagian(pemb, bagian, durasi=None):
    """(mulai, selesai) detik yang boleh diekspor untuk satu bagian, sesudah penyangga dari batas bagian lain.
    Bagian terakhir dibatasi `durasi` (waktu frame terakhir video) bila diberikan."""
    daftar = pemb["bagian"]
    for i, (n, mulai, selesai) in enumerate(daftar):
        if n != bagian:
            continue
        a = mulai + (pemb["penyangga"] if i > 0 else 0.0)
        b = selesai - pemb["penyangga"] if i < len(daftar) - 1 else selesai
        if durasi is not None:
            b = min(b, durasi)
        return a, b
    raise EksporError(f"bagian tidak ada di pembagian.yaml: {bagian}")


def kandidat_frame(pemb, bagian, langkah_detik, n_frame_video):
    """Indeks frame kandidat tiap `langkah_detik` di dalam rentang aman bagian (urut naik)."""
    fps = pemb["fps"]
    mulai, selesai = rentang_bagian(pemb, bagian, (n_frame_video - 1) / fps)
    i0, i1 = math.ceil(mulai * fps - EPS), math.floor(selesai * fps + EPS)
    langkah = max(1, int(round(langkah_detik * fps)))
    return [i for i in range(i0, i1 + 1, langkah)
            if ad.bagian_dari_frame(i, pemb) == bagian and not ad.langgar_penyangga(i / fps, pemb)]


def jaga_latih(idx, pemb):
    """Penjaga mode latih: tolak frame bagian uji atau penyangganya (> 874,8 s). Kembalikan idx bila aman."""
    ad.tolak_uji(idx / pemb["fps"], pemb, dengan_penyangga=True)
    if ad.bagian_dari_frame(idx, pemb) == "uji":
        raise ad.BagianUjiError(f"frame {idx} ada di bagian uji")
    return idx


# ---------------------------------------------------------------------------------------------------------------------
# Strata dan pemilihan (logika murni, diuji tanpa ultralytics)
# ---------------------------------------------------------------------------------------------------------------------
def strata_latih(antrean_persen, motor_antrean, ambang_antrean=50.0, ambang_motor=10):
    return "padat" if antrean_persen >= ambang_antrean or motor_antrean >= ambang_motor else "sepi_sedang"


def strata_uji(antrean_persen):
    if antrean_persen <= 0:
        return "sepi"
    return "padat" if antrean_persen >= 50.0 else "sedang"


def kuota_proporsi(n, proporsi):
    """Bagi n ke kunci `proporsi` (dict kunci -> bobot) dengan sisa terbesar; urutan kunci menentukan seri."""
    total = sum(proporsi.values())
    mentah = {k: n * v / total for k, v in proporsi.items()}
    hasil = {k: int(math.floor(v)) for k, v in mentah.items()}
    sisa = n - sum(hasil.values())
    for k in sorted(proporsi, key=lambda k: (-(mentah[k] - hasil[k]), list(proporsi).index(k)))[:sisa]:
        hasil[k] += 1
    return hasil


def _boleh(waktu_terpilih, t, jarak_min):
    i = bisect.bisect_left(waktu_terpilih, t)
    if i < len(waktu_terpilih) and waktu_terpilih[i] - t < jarak_min - EPS:
        return False
    if i > 0 and t - waktu_terpilih[i - 1] < jarak_min - EPS:
        return False
    return True


def _greedy(daftar, waktu_terkunci, n, jarak_min):
    """Ambil sampai n kandidat dari `daftar` (urutan apa adanya) yang berjarak >= jarak_min dari waktu terkunci dan
    satu sama lain. Tidak mengubah `waktu_terkunci`."""
    waktu, hasil = list(waktu_terkunci), []
    for c in daftar:
        if len(hasil) >= n:
            break
        if _boleh(waktu, c["waktu"], jarak_min):
            bisect.insort(waktu, c["waktu"])
            hasil.append(c)
    return hasil


def _pilih_strata(acak, waktu_terkunci, n, jarak_min, rng):
    """Pilih n kandidat satu strata. Utamanya acak (urutan `acak`); bila acak tidak cukup karena kandidat
    berkelompok dalam waktu, pakai himpunan terbesar yang mungkin (greedy urut waktu, optimal untuk satu dimensi), lalu
    ambil n secara acak darinya."""
    a = _greedy(acak, waktu_terkunci, n, jarak_min)
    if len(a) >= n:
        return a
    maks = _greedy(sorted(acak, key=lambda c: c["waktu"]), waktu_terkunci, len(acak), jarak_min)
    if len(maks) <= len(a):
        return a
    return maks if len(maks) <= n else rng.sample(maks, n)


def pilih_berjarak(kandidat, kuota, jarak_min, seed, terpilih_awal=(), isi_kekurangan=True, percobaan=200):
    """Pilih frame acak (seed tetap) per strata sesuai `kuota` (dict strata -> jumlah), dengan jarak waktu antar-frame
    >= `jarak_min` detik (juga terhadap `terpilih_awal`, daftar waktu).

    kandidat: daftar dict dengan kunci 'waktu' dan 'strata'. Strata yang paling sulit dipenuhi (jumlah maksimum frame
    berjarak yang mungkin ÷ kuota terkecil) dipilih lebih dulu. Karena pilihan satu strata bisa menghalangi strata lain,
    pemilihan diulang sampai `percobaan` kali (sub-seed dari `seed`) dan diambil percobaan pertama dengan kekurangan
    kuota terkecil. Bila masih kurang dan `isi_kekurangan`, sisa kuota diisi dari strata lain (strata aslinya tetap
    dicatat). Kembalikan daftar dict terpilih, urut waktu."""
    rng = random.Random(seed)
    urut = sorted(kandidat, key=lambda c: (c["waktu"], c["strata"]))
    awal = sorted(float(t) for t in terpilih_awal)
    grup0 = {s: [c for c in urut if c["strata"] == s] for s in sorted(kuota)}
    kapasitas = {s: len(_greedy(grup0[s], awal, len(grup0[s]), jarak_min)) for s in grup0}
    urutan_strata = sorted(kuota, key=lambda s: (kapasitas[s] / max(kuota[s], 1), s))

    def satu(r):
        waktu, hasil = list(awal), []
        for s in urutan_strata:
            g = list(grup0[s])
            r.shuffle(g)
            for c in _pilih_strata(g, waktu, kuota[s], jarak_min, r):
                bisect.insort(waktu, c["waktu"])
                hasil.append(c)
        return hasil, waktu

    terbaik = None
    for _ in range(max(1, percobaan)):
        hasil, waktu = satu(random.Random(rng.getrandbits(32)))
        kurang = sum(kuota.values()) - len(hasil)
        if terbaik is None or kurang < terbaik[0]:
            terbaik = (kurang, hasil, waktu)
        if kurang == 0:
            break
    kurang, terpilih, waktu = terbaik
    if isi_kekurangan and kurang > 0:
        dipakai = {id(c) for c in terpilih}
        sisa = [c for c in urut if id(c) not in dipakai]
        rng.shuffle(sisa)
        terpilih = terpilih + _pilih_strata(sisa, waktu, kurang, jarak_min, rng)
    return sorted(terpilih, key=lambda c: c["waktu"])


# ---------------------------------------------------------------------------------------------------------------------
# Pra-label dan format YOLO 1.1
# ---------------------------------------------------------------------------------------------------------------------
def titik_bawah(box):
    x1, y1, x2, y2 = box
    return (x1 + x2) / 2.0, float(y2)


def di_masker(masker, x, y):
    """True bila titik (x, y) jatuh di piksel masker bernilai > 0 (titik di tepi gambar dibulatkan ke dalam)."""
    H, W = masker.shape[:2]
    xi = min(W - 1, max(0, int(math.floor(x))))
    yi = min(H - 1, max(0, int(math.floor(y))))
    return bool(masker[yi, xi] > 0)


def saring_prelabel(dets, kelas, masker):
    """dets: daftar (id_coco, conf, (x1, y1, x2, y2)). Kembalikan daftar (id_kelas, conf, box) untuk kelas yang
    dipetakan di kelas.yaml dan titik tengah bawahnya di area yang tidak diabu-abukan (`masker` > 0)."""
    hasil = []
    for cid, conf, box in dets:
        nama = ad.kelas_dari_coco(kelas, cid)
        if nama is None or not di_masker(masker, *titik_bawah(box)):
            continue
        hasil.append((kelas["nama"].index(nama), float(conf), tuple(float(v) for v in box)))
    return hasil


def hitung_di_poligon(dets, kelas, poligon, nama_kelas="motor"):
    """Jumlah deteksi kelas `nama_kelas` (setelah pemetaan COCO) yang titik tengah bawahnya di poligon."""
    poly = np.asarray(poligon, np.float32)
    n = 0
    for cid, _, box in dets:
        if ad.kelas_dari_coco(kelas, cid) == nama_kelas:
            x, y = titik_bawah(box)
            n += cv2.pointPolygonTest(poly, (float(x), float(y)), False) >= 0
    return int(n)


def kotak_ke_yolo(box, W, H):
    """(xc, yc, w, h) ternormalisasi 0..1 setelah kotak dipotong ke batas gambar; None bila kotak habis."""
    x1, y1, x2, y2 = box
    x1, x2 = max(0.0, min(W, x1)), max(0.0, min(W, x2))
    y1, y2 = max(0.0, min(H, y1)), max(0.0, min(H, y2))
    if x2 - x1 < 1 or y2 - y1 < 1:
        return None
    return (x1 + x2) / 2 / W, (y1 + y2) / 2 / H, (x2 - x1) / W, (y2 - y1) / H


def baris_label(prelabel, W, H):
    out = []
    for c, _, box in prelabel:
        v = kotak_ke_yolo(box, W, H)
        if v is not None:
            out.append(f"{c} {v[0]:.6f} {v[1]:.6f} {v[2]:.6f} {v[3]:.6f}")
    return out


def tulis_paket_cvat(folder, item, nama_kelas, dengan_label):
    """Tulis paket YOLO 1.1 (gaya ekspor CVAT): obj.names, obj.data, train.txt, obj_train_data/<nama>.jpg (+ .txt).

    item: daftar dict dengan 'nama' (tanpa ekstensi), 'jpg' (bytes JPEG), dan 'label' (daftar baris) bila
    `dengan_label`."""
    sub = os.path.join(folder, "obj_train_data")
    os.makedirs(sub, exist_ok=True)
    with open(os.path.join(folder, "obj.names"), "w", encoding="utf-8", newline="\n") as fh:
        fh.write("\n".join(nama_kelas) + "\n")
    with open(os.path.join(folder, "obj.data"), "w", encoding="utf-8", newline="\n") as fh:
        fh.write(f"classes = {len(nama_kelas)}\ntrain = data/train.txt\nnames = data/obj.names\nbackup = backup/\n")
    with open(os.path.join(folder, "train.txt"), "w", encoding="utf-8", newline="\n") as fh:
        for it in item:
            fh.write(f"data/obj_train_data/{it['nama']}.jpg\n")
    for it in item:
        with open(os.path.join(sub, it["nama"] + ".jpg"), "wb") as fh:
            fh.write(it["jpg"])
        if dengan_label:
            with open(os.path.join(sub, it["nama"] + ".txt"), "w", encoding="utf-8", newline="\n") as fh:
                fh.write("".join(b + "\n" for b in it["label"]))


def zip_folder(folder, path_zip):
    """Zip isi `folder` (tanpa folder induknya) ke `path_zip`, urut nama agar deterministik."""
    with zipfile.ZipFile(path_zip, "w", zipfile.ZIP_DEFLATED) as z:
        for dirpath, _, files in sorted(os.walk(folder)):
            for f in sorted(files):
                p = os.path.join(dirpath, f)
                z.write(p, os.path.relpath(p, folder).replace(os.sep, "/"))


# ---------------------------------------------------------------------------------------------------------------------
# Video
# ---------------------------------------------------------------------------------------------------------------------
def baca_frame_urut(video, indeks):
    """Generator (idx, frame) untuk indeks (diurutkan naik), dibaca berurutan dari awal video tanpa seek."""
    cap = cv2.VideoCapture(video)
    if not cap.isOpened():
        raise FileNotFoundError(f"Video tidak bisa dibuka: {video}")
    pos = 0
    try:
        for idx in sorted(set(indeks)):
            while pos < idx:
                if not cap.grab():
                    raise ValueError(f"video habis sebelum frame {idx}")
                pos += 1
            ok, fr = cap.read()
            pos += 1
            if not ok:
                raise ValueError(f"frame {idx} tidak terbaca")
            yield idx, fr
    finally:
        cap.release()


def buat_queue_meter(cfg, latar, nama_zona=ZONA_ANTREAN):
    """QueueMeter zona antrean dengan ambang default `yolo_traffic.py` (ambang lama, disetel ulang di Tugas D)."""
    z = next(z for z in cfg["zones"] if z["name"] == nama_zona)
    ln = next(l for l in cfg["lines"] if l["name"] == z["garis_henti"])
    a, b, f = tuple(ln["a"]), tuple(ln["b"]), tuple(ln["from"])
    mask = ad.masker_zona(latar.shape, [z["points"]])
    return yt.QueueMeter(mask, a, b, yt.sign(yt.side(a, b, f)), latar)


def _gambar_cek(img, cfg, kelas, prelabel=None, teks=""):
    vis = img.copy()
    for z in cfg["zones"]:
        cv2.polylines(vis, [np.asarray(z["points"], np.int32)], True, (0, 200, 255), 1)
    for l in cfg["lines"]:
        cv2.line(vis, tuple(l["a"]), tuple(l["b"]), (0, 255, 255), 2)
    for c, _, box in prelabel or []:
        x1, y1, x2, y2 = (int(round(v)) for v in box)
        cv2.rectangle(vis, (x1, y1), (x2, y2), kelas["warna"][kelas["nama"][c]], 2)
    s = min(1.0, 640.0 / vis.shape[1])
    vis = cv2.resize(vis, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    if teks:
        cv2.putText(vis, teks, (5, 15), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 255, 255), 1)
    return vis


# ---------------------------------------------------------------------------------------------------------------------
# Utama
# ---------------------------------------------------------------------------------------------------------------------
def siapkan_keluaran(folder, timpa):
    if os.path.exists(folder) and os.listdir(folder):
        if not timpa:
            raise EksporError(f"folder keluaran {folder} tidak kosong; pakai --timpa untuk mengganti isinya")
        shutil.rmtree(folder)
    os.makedirs(folder, exist_ok=True)


def proses(a):
    kelas, pemb = ad.baca_kelas(a.kelas), ad.baca_pembagian(a.pembagian)
    bagian = periksa_mode(a.mode, a.bagian)
    with open(a.config, encoding="utf-8") as fh:
        cfg = json.load(fh)
    latar = cv2.imread(a.latar)
    if latar is None:
        raise EksporError(f"gambar latar tidak bisa dibuka: {a.latar}")
    cap = cv2.VideoCapture(a.video)
    if not cap.isOpened():
        raise EksporError(f"video tidak bisa dibuka: {a.video}")
    n_video = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    fps_video = cap.get(cv2.CAP_PROP_FPS)
    cap.release()
    if abs(fps_video - pemb["fps"]) > 0.01:
        raise EksporError(f"fps video {fps_video} tidak sama dengan pembagian.yaml {pemb['fps']}")
    fps = pemb["fps"]

    # Kandidat per bagian
    kand_idx = {b: kandidat_frame(pemb, b, a.langkah, n_video) for b in bagian}
    semua = sorted(i for b in bagian for i in kand_idx[b])
    if a.mode == "latih":
        for i in semua:
            jaga_latih(i, pemb)
    if not semua:
        raise EksporError("tidak ada kandidat frame (video terlalu pendek untuk bagian ini?)")

    m_label = ad.masker_zona(latar.shape, [z["points"] for z in cfg["zones"]], int(cfg.get("margin_abu_px", 0)))
    poli_antre = next(z["points"] for z in cfg["zones"] if z["name"] == ZONA_ANTREAN)
    qm = buat_queue_meter(cfg, latar)
    model = None
    if a.mode == "latih":
        from ultralytics import YOLO  # diimpor di sini agar logika bisa diuji tanpa ultralytics
        model = YOLO(a.model)

    t0 = time.time()
    kandidat = []
    for idx, fr in baca_frame_urut(a.video, semua):
        t = idx / fps
        q = float(qm.measure(fr)[0])
        siap = ad.siapkan_frame_label(fr, cfg)
        ok, jpg = cv2.imencode(".jpg", siap, [cv2.IMWRITE_JPEG_QUALITY, a.kualitas])
        c = {"frame": idx, "waktu": t, "bagian": ad.bagian_dari_frame(idx, pemb), "antrean": q, "jpg": jpg.tobytes(),
             "nama": ad.nama_frame(idx, fps)}
        if model is not None:
            r = model.predict(fr, conf=a.conf, imgsz=a.imgsz, device=a.device, verbose=False,
                              classes=sorted(kelas["coco"]))[0]
            dets = []
            if r.boxes is not None and len(r.boxes):
                for cid, cf, box in zip(r.boxes.cls.int().tolist(), r.boxes.conf.tolist(), r.boxes.xyxy.tolist()):
                    dets.append((cid, cf, box))
            c["motor"] = hitung_di_poligon(dets, kelas, poli_antre)
            c["prelabel"] = saring_prelabel(dets, kelas, m_label)
            c["strata"] = strata_latih(q, c["motor"], a.ambang_antrean, a.ambang_motor)
        else:
            c["strata"] = strata_uji(q)
        kandidat.append(c)
    t_kandidat = time.time() - t0

    # Pemilihan
    terpilih = []
    if a.mode == "latih":
        jumlah = a.jumlah or 100
        per_bagian = kuota_proporsi(jumlah, {"latih": 1 - a.porsi_validasi, "validasi": a.porsi_validasi})
        for b in bagian:
            kuota = kuota_proporsi(per_bagian[b], {"padat": a.porsi_padat, "sepi_sedang": 1 - a.porsi_padat})
            kb = [c for c in kandidat if c["bagian"] == b]
            terpilih += pilih_berjarak(kb, kuota, a.jarak_min, a.seed, [c["waktu"] for c in terpilih])
    else:
        n = [int(v) for v in a.kuota_uji.split(",")]
        kuota = dict(zip(("sepi", "sedang", "padat"), n))
        if a.jumlah:
            kuota = kuota_proporsi(a.jumlah, kuota)
        terpilih = pilih_berjarak(kandidat, kuota, a.jarak_min, a.seed)
    terpilih.sort(key=lambda c: c["waktu"])
    if a.mode == "latih":
        for c in terpilih:
            jaga_latih(c["frame"], pemb)

    # Tulis paket
    keluar = a.keluar or os.path.join(DATASET, f"cvat_{a.mode}")
    path_zip = a.zip if a.zip is not None else keluar.rstrip("\\/") + ".zip"
    path_csv = a.csv or os.path.join(DATASET, f"frame_{a.mode}.csv")
    siapkan_keluaran(keluar, a.timpa)
    H, W = latar.shape[:2]
    for c in terpilih:
        c["label"] = baris_label(c.get("prelabel", []), W, H)
    tulis_paket_cvat(keluar, terpilih, kelas["nama"], dengan_label=(a.mode == "latih"))
    if path_zip:
        zip_folder(keluar, path_zip)
    os.makedirs(os.path.dirname(os.path.abspath(path_csv)), exist_ok=True)
    with open(path_csv, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        if a.mode == "latih":
            w.writerow(["nama", "frame", "waktu_detik", "bagian", "strata", "skor_kepadatan", "antrean_persen",
                        "jumlah_prelabel"])
            for c in terpilih:
                w.writerow([c["nama"] + ".jpg", c["frame"], f"{c['waktu']:.2f}", c["bagian"], c["strata"], c["motor"],
                            f"{c['antrean']:.1f}", len(c["label"])])
        else:
            w.writerow(["nama", "frame", "waktu_detik", "bagian", "strata", "antrean_persen"])
            for c in terpilih:
                w.writerow([c["nama"] + ".jpg", c["frame"], f"{c['waktu']:.2f}", c["bagian"], c["strata"],
                            f"{c['antrean']:.1f}"])

    if a.gambar_cek and terpilih:
        if a.mode == "latih":
            padat = [c for c in terpilih if c["strata"] == "padat"] or terpilih
            c = max(padat, key=lambda c: len(c["prelabel"]))
        else:
            c = terpilih[len(terpilih) // 2]
        img = cv2.imdecode(np.frombuffer(c["jpg"], np.uint8), cv2.IMREAD_COLOR)
        os.makedirs(os.path.dirname(os.path.abspath(a.gambar_cek)), exist_ok=True)
        cv2.imwrite(a.gambar_cek, _gambar_cek(img, cfg, kelas, c.get("prelabel"), f"{c['nama']} {c['strata']}"),
                    [cv2.IMWRITE_JPEG_QUALITY, 90])

    # Ringkasan
    print(f"Kandidat: {len(kandidat)} ({t_kandidat:.0f} s). Terpilih: {len(terpilih)} frame.")
    for b in bagian:
        tb = [c for c in terpilih if c["bagian"] == b]
        kb = [c for c in kandidat if c["bagian"] == b]
        strata = sorted({c["strata"] for c in kandidat})
        print(f"  {b}: {len(tb)} terpilih dari {len(kb)} kandidat; strata terpilih/kandidat: " +
              ", ".join(f"{s}={sum(c['strata'] == s for c in tb)}/{sum(c['strata'] == s for c in kb)}" for s in strata))
    if a.mode == "latih":
        n_kotak = {k: 0 for k in kelas["nama"]}
        for c in terpilih:
            for k, *_ in c["prelabel"]:
                n_kotak[kelas["nama"][k]] += 1
        print("  kotak pra-label: " + " ".join(f"{k}={v}" for k, v in n_kotak.items()))
    jarak = np.diff([c["waktu"] for c in terpilih])
    if len(jarak):
        print(f"  jarak antar-frame minimum: {jarak.min():.1f} s")
    print(f"Folder: {keluar}\nZip: {path_zip or '-'}\nCSV: {path_csv}" +
          (f"\nGambar cek: {a.gambar_cek}" if a.gambar_cek else ""))
    return terpilih


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mode", choices=["latih", "uji"], required=True)
    ap.add_argument("--bagian", default=None, help="mode latih: latih,validasi (default); mode uji: wajib 'uji'")
    ap.add_argument("--video", default=os.path.join(HERE, "videoCoba.mp4"))
    ap.add_argument("--config", default=os.path.join(HERE, "config.json"))
    ap.add_argument("--latar", default=os.path.join(HERE, "latar.png"))
    ap.add_argument("--kelas", default=ad.KELAS_DEFAULT)
    ap.add_argument("--pembagian", default=ad.PEMBAGIAN_DEFAULT)
    ap.add_argument("--model", default="models/yolo26s.pt", help="hanya mode latih (pra-label dan kepadatan)")
    ap.add_argument("--conf", type=float, default=0.25)
    ap.add_argument("--imgsz", type=int, default=960)
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--jumlah", type=int, default=None, help="jumlah frame (default latih 100, uji 40)")
    ap.add_argument("--porsi-validasi", type=float, default=0.2)
    ap.add_argument("--porsi-padat", type=float, default=0.7)
    ap.add_argument("--ambang-antrean", type=float, default=50.0, help="mode latih: padat bila antrean >= nilai ini")
    ap.add_argument("--ambang-motor", type=int, default=10, help="mode latih: padat bila motor di zona antrean >= ini")
    ap.add_argument("--kuota-uji", default="14,13,13", help="sepi,sedang,padat")
    ap.add_argument("--jarak-min", type=float, default=6.0, help="jarak waktu minimum antar-frame (detik)")
    ap.add_argument("--langkah", type=float, default=2.0, help="jarak kandidat (detik)")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--kualitas", type=int, default=95, help="kualitas JPEG")
    ap.add_argument("--keluar", default=None, help="folder paket (default asset/dataset/cvat_<mode>)")
    ap.add_argument("--zip", default=None, help="path zip (default <keluar>.zip; '' = tanpa zip)")
    ap.add_argument("--csv", default=None, help="CSV daftar frame (default asset/dataset/frame_<mode>.csv)")
    ap.add_argument("--gambar-cek", default=None, help="tulis 1 gambar cek (<= 640 px) ke path ini")
    ap.add_argument("--timpa", action="store_true", help="hapus isi folder keluaran lama")
    a = ap.parse_args()
    try:
        proses(a)
    except (EksporError, ad.BagianUjiError) as e:
        raise SystemExit(f"GAGAL: {e}")


if __name__ == "__main__":
    main()
