#!/usr/bin/env python3
"""Bandingkan hitungan YOLO (summary.json) dengan hitungan manual (ground_truth.csv).

ground_truth.csv berisi kolom: garis,arah,jumlah   (arah = masuk atau keluar)
Contoh:
  garis,arah,jumlah
  Utara,masuk,42
  Utara,keluar,37

Pemakaian:
  python evaluate_counts.py --summary hasil/summary.json --truth ground_truth.csv
"""
import argparse
import csv
import json


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--summary", required=True)
    ap.add_argument("--truth", required=True)
    args = ap.parse_args()
    with open(args.summary, encoding="utf-8") as fh:
        yolo = json.load(fh)["garis"]
    rows, abs_err, pct_err = [], [], []
    with open(args.truth, newline="", encoding="utf-8-sig") as fh:
        for r in csv.DictReader(fh):
            line, d, truth = r["garis"], r["arah"], float(r["jumlah"])
            if line not in yolo or d not in yolo[line]:
                print(f"Lewati {line}/{d}: tidak ada di summary.json")
                continue
            pred = yolo[line][d]["total"]
            err = pred - truth
            pct = 100.0 * abs(err) / truth if truth else float("nan")
            rows.append((line, d, truth, pred, err, pct))
            abs_err.append(abs(err))
            if truth:
                pct_err.append(pct)
    print(f"{'garis':<12}{'arah':<8}{'manual':>8}{'YOLO':>8}{'selisih':>9}{'galat %':>9}")
    for line, d, t, p, e, pc in rows:
        print(f"{line:<12}{d:<8}{t:>8.0f}{p:>8.0f}{e:>9.0f}{pc:>9.1f}")
    if rows:
        total_t = sum(r[2] for r in rows)
        total_p = sum(r[3] for r in rows)
        print(f"\nMAE (rata-rata selisih mutlak) : {sum(abs_err) / len(abs_err):.2f} kendaraan")
        if pct_err:
            print(f"MAPE (rata-rata galat persen)  : {sum(pct_err) / len(pct_err):.1f} %")
        if total_t:
            print(f"Total manual {total_t:.0f}, YOLO {total_p:.0f}, galat total {100.0 * abs(total_p - total_t) / total_t:.1f} %")
        print("Catatan: hitungan yang pas secara total bisa menutupi salah hitung yang saling meniadakan. Lihat per garis.")


if __name__ == "__main__":
    main()
