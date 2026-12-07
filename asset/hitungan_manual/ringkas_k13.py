#!/usr/bin/env python3
"""Ringkas hitungan manual K13 (kendaraan KELUAR di garis "timur", per kelas per menit).

Plan: plan/2026-11-14-riset-sumo-lampu.md, K13. Panduan mengisi: CARA_MENGHITUNG.md di folder ini.
Tidak membuka video dan tidak memakai ultralytics. Kelas dibaca dari asset/kelas.yaml, batas bagian uji dari
asset/pembagian.yaml (semua baris harus di 0-874,8 detik).

Pemakaian (dari folder TraficLight):
  .venv\\Scripts\\python.exe asset\\hitungan_manual\\ringkas_k13.py --masukan asset\\hitungan_manual\\hitungan_k13.csv

Tambahan: tulis ground_truth.csv untuk evaluate_counts.py dari baris di satu rentang (mis. 0-60 s = clip_60s.mp4):
  ... ringkas_k13.py --masukan ... --ground-truth asset\\ground_truth.csv --rentang 0 60 --arah masuk
"""
import argparse
import csv
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import alat_data as ad  # noqa: E402

MASUKAN_DEFAULT = os.path.join(HERE, "hitungan_k13.csv")
EPS = 1e-6


class HitunganError(ValueError):
    """Isi CSV hitungan manual tidak lengkap atau tidak sah."""


def _angka(teks, desimal_koma):
    t = (teks or "").strip()
    if desimal_koma:
        t = t.replace(",", ".")
    return float(t)


def baca_hitungan(path, kelas_nama, pemb):
    """Baca CSV terisi. Pemisah ',' atau ';' (Excel berbahasa Indonesia), desimal koma boleh bila pemisah ';'.

    Kembalikan list dict urut waktu: menit_ke, mulai, selesai, jumlah (dict kelas -> int), catatan.
    Lempar HitunganError bila kolom kurang, sel kelas kosong/bukan bilangan bulat >= 0, rentang tidak sah atau
    tumpang tindih, dan ad.BagianUjiError bila ada baris di luar 0-874,8 detik.
    """
    with open(path, newline="", encoding="utf-8-sig") as fh:
        teks = fh.read()
    baris_pertama = teks.splitlines()[0] if teks.strip() else ""
    pemisah = ";" if baris_pertama.count(";") > baris_pertama.count(",") else ","
    pembaca = csv.DictReader(teks.splitlines(), delimiter=pemisah)
    kolom = [k.strip() for k in (pembaca.fieldnames or [])]
    kurang = [k for k in ["mulai_detik", "selesai_detik"] + list(kelas_nama) if k not in kolom]
    if kurang:
        raise HitunganError(f"{path}: kolom tidak ada: {', '.join(kurang)}")
    hasil = []
    for no, r in enumerate(pembaca, start=2):  # nomor baris file (baris 1 = judul)
        r = {(k or "").strip(): (v or "") for k, v in r.items()}
        if not any(v.strip() for v in r.values()):
            continue  # baris kosong di akhir file
        try:
            mulai = _angka(r["mulai_detik"], pemisah == ";")
            selesai = _angka(r["selesai_detik"], pemisah == ";")
        except ValueError:
            raise HitunganError(f"baris {no}: mulai_detik/selesai_detik bukan angka") from None
        if selesai <= mulai:
            raise HitunganError(f"baris {no}: selesai_detik ({selesai}) harus lebih besar dari mulai_detik ({mulai})")
        ad.tolak_rentang_uji(mulai, selesai, pemb)
        jumlah = {}
        for k in kelas_nama:
            sel = r[k].strip()
            if sel == "":
                raise HitunganError(f"baris {no}: kolom '{k}' kosong (tulis 0 bila tidak ada kendaraan)")
            try:
                n = float(sel.replace(",", "."))
            except ValueError:
                raise HitunganError(f"baris {no}: kolom '{k}' bukan angka: {sel!r}") from None
            if n < 0 or n != int(n):
                raise HitunganError(f"baris {no}: kolom '{k}' harus bilangan bulat >= 0, didapat {sel!r}")
            jumlah[k] = int(n)
        menit = r.get("menit_ke", "").strip()
        hasil.append({"menit_ke": menit or str(len(hasil) + 1), "mulai": mulai, "selesai": selesai,
                      "jumlah": jumlah, "catatan": r.get("catatan", "").strip()})
    if not hasil:
        raise HitunganError(f"{path}: tidak ada baris hitungan")
    hasil.sort(key=lambda b: b["mulai"])
    for a, b in zip(hasil, hasil[1:]):
        if b["mulai"] < a["selesai"] - EPS:
            raise HitunganError(f"menit_ke {a['menit_ke']} ({a['mulai']}-{a['selesai']} s) tumpang tindih dengan "
                                f"menit_ke {b['menit_ke']} ({b['mulai']}-{b['selesai']} s)")
    return hasil


def ringkas(baris, kelas_nama, pcu=None):
    """Hitung total per kelas, komposisi %, kend/jam rata-rata (total / lama yang dihitung) dan puncak per baris."""
    durasi = sum(b["selesai"] - b["mulai"] for b in baris)
    total_kelas = {k: sum(b["jumlah"][k] for b in baris) for k in kelas_nama}
    total = sum(total_kelas.values())
    komposisi = {k: (100.0 * v / total if total else 0.0) for k, v in total_kelas.items()}
    per_jam_kelas = {k: v * 3600.0 / durasi for k, v in total_kelas.items()}
    puncak = max(baris, key=lambda b: sum(b["jumlah"].values()) / (b["selesai"] - b["mulai"]))
    n_puncak = sum(puncak["jumlah"].values())
    hasil = {
        "jumlah_baris": len(baris), "durasi_detik": durasi,
        "mulai": baris[0]["mulai"], "selesai": baris[-1]["selesai"],
        "total_kelas": total_kelas, "total": total, "komposisi_persen": komposisi,
        "per_jam_kelas": per_jam_kelas, "per_jam": total * 3600.0 / durasi,
        "puncak": {"menit_ke": puncak["menit_ke"], "mulai": puncak["mulai"], "selesai": puncak["selesai"],
                   "jumlah": n_puncak, "per_jam": n_puncak * 3600.0 / (puncak["selesai"] - puncak["mulai"])},
    }
    if pcu:
        hasil["pcu_per_jam"] = sum(per_jam_kelas[k] * pcu.get(k, 0.0) for k in kelas_nama)
    return hasil


def cetak_ringkasan(r, kelas_nama, path=""):
    rongga = r["selesai"] - r["mulai"] - r["durasi_detik"]
    print(f"Hitungan manual K13 (kendaraan keluar, garis 'timur'): {path}")
    print(f"Rentang {r['mulai']:.1f}-{r['selesai']:.1f} s, {r['jumlah_baris']} baris, "
          f"dihitung {r['durasi_detik'] / 60:.1f} menit" + (f" (celah {rongga:.0f} s tidak dihitung)" if rongga > EPS else ""))
    print(f"{'kelas':<10}{'jumlah':>8}{'komposisi %':>13}{'kend/jam':>10}")
    for k in kelas_nama:
        print(f"{k:<10}{r['total_kelas'][k]:>8}{r['komposisi_persen'][k]:>13.1f}{r['per_jam_kelas'][k]:>10.0f}")
    print(f"{'total':<10}{r['total']:>8}{100.0 if r['total'] else 0.0:>13.1f}{r['per_jam']:>10.0f}")
    p = r["puncak"]
    print(f"Rata-rata: {r['per_jam']:.0f} kend/jam ({r['per_jam'] / 60:.1f} kend/menit)")
    print(f"Puncak: menit_ke {p['menit_ke']} ({p['mulai']:.0f}-{p['selesai']:.0f} s): {p['jumlah']} kendaraan "
          f"= {p['per_jam']:.0f} kend/jam")
    if "pcu_per_jam" in r:
        print(f"Setara {r['pcu_per_jam']:.0f} PCU/jam (bobot PCU kelas.yaml masih PLACEHOLDER, bukan nilai resmi)")
    print("Catatan: ini yang KELUAR lewat garis henti, batas bawah kedatangan bila antrean tidak habis tiap siklus.")


def total_rentang(baris, mulai, selesai):
    """Jumlah semua kelas pada baris yang tepat menutup [mulai, selesai] tanpa celah (untuk ground_truth.csv)."""
    dipakai = [b for b in baris if b["mulai"] >= mulai - EPS and b["selesai"] <= selesai + EPS]
    if not dipakai:
        raise HitunganError(f"tidak ada baris di dalam rentang {mulai}-{selesai} s")
    ujung = mulai
    for b in dipakai:
        if abs(b["mulai"] - ujung) > EPS:
            break
        ujung = b["selesai"]
    if abs(ujung - selesai) > EPS:
        raise HitunganError(f"baris tidak menutup rentang {mulai}-{selesai} s tanpa celah; batas rentang harus sama "
                            f"dengan mulai_detik/selesai_detik baris")
    return sum(sum(b["jumlah"].values()) for b in dipakai)


def tulis_ground_truth(path, garis, arah, jumlah):
    """Tulis ground_truth.csv berformat evaluate_counts.py (garis,arah,jumlah)."""
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["garis", "arah", "jumlah"])
        w.writerow([garis, arah, jumlah])


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--masukan", default=MASUKAN_DEFAULT, help="CSV hitungan terisi (default hitungan_k13.csv)")
    ap.add_argument("--kelas", default=ad.KELAS_DEFAULT)
    ap.add_argument("--pembagian", default=ad.PEMBAGIAN_DEFAULT)
    ap.add_argument("--ground-truth", help="tulis ground_truth.csv (garis,arah,jumlah) untuk evaluate_counts.py")
    ap.add_argument("--rentang", nargs=2, type=float, metavar=("MULAI", "SELESAI"),
                    help="detik video yang sama dengan klip yang diproses YOLO, mis. 0 60 untuk clip_60s.mp4")
    ap.add_argument("--garis", default="timur")
    ap.add_argument("--arah", default="masuk", choices=["masuk", "keluar"],
                    help="label arah di summary.json. Default 'masuk' karena yolo_traffic.py sekarang memberi label "
                         "'masuk' pada kendaraan yang datang dari sisi antrean ('from' di config.json)")
    args = ap.parse_args(argv)
    kelas = ad.baca_kelas(args.kelas)
    pemb = ad.baca_pembagian(args.pembagian)
    try:
        baris = baca_hitungan(args.masukan, kelas["nama"], pemb)
        r = ringkas(baris, kelas["nama"], kelas["pcu"])
        cetak_ringkasan(r, kelas["nama"], args.masukan)
        if args.ground_truth:
            if not args.rentang:
                raise HitunganError("--ground-truth butuh --rentang MULAI SELESAI")
            n = total_rentang(baris, *args.rentang)
            tulis_ground_truth(args.ground_truth, args.garis, args.arah, n)
            print(f"Ditulis {args.ground_truth}: {args.garis},{args.arah},{n} ({args.rentang[0]:g}-{args.rentang[1]:g} s)")
    except (HitunganError, ad.BagianUjiError) as e:
        print(f"GALAT: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
