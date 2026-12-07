"""Pelari eksperimen: matriks algoritma x permintaan x varian x galat sensor x seed (plan langkah 6).

Memakai ulang pembungkus.jalankan (satu simulasi TraCI), sensor.ModelGalat, algoritma/ dan buat_permintaan.buat.

Bagian murni (diuji di sumo/tests/test_jalankan_eksperimen.py tanpa SUMO):
- Sel, normalkan, id_sel, id_run      : kunci satu sel (semua dimensi kecuali seed) dan satu run (sel + seed);
                                         field baru bernilai "perilaku lama" tidak ikut hash (id run lama tetap)
- label_varian, sel_dari_json          : kolom 'varian' yang bisa dibaca; JSON lama tanpa field baru
- PRESET, bentuk_matriks, urai_seed    : matriks dari preset bernama atau berkas konfigurasi (YAML/JSON)
- periksa_seed                         : seed evaluasi 0-9 dan seed penyetelan 100-104 tidak boleh dicampur
- run_selesai, daftar_tugas            : lanjutkan (resume): run yang JSON hasilnya sudah ada dilewati
- t_kritis, selang_95, baris_per_run, agregasi_per_sel : ringkasan per run dan per sel (selang kepercayaan 95%)
- banding_waktu_tetap, kesimpulan_banding, persen_perbaikan : banding berpasangan (seed sama) terhadap waktu tetap
- los_hcm_acuan                        : label LOS kasar dari tundaan rata-rata (ambang HCM dari ingatan)
- Pelacak                              : membungkus putuskan algoritma, mencatat pergantian mode hibrida dan
                                         keputusan "pertahankan hijau saat antrean fase berjalan 0"
Bagian SUMO: kerjakan (satu run di proses pekerja), jalankan_matriks (paralel --proses N), main (CLI).

Keluaran di sumo/hasil/<nama>/:
- matriks.json              : definisi (preset/konfig, jenis seed, akhir, pemanasan) untuk pemeriksaan lanjutan
- runs/<id_run>.json        : hasil satu run (pembungkus) + kunci sel + info pelari (ditulis atomik)
- runs/fase_<id_run>.csv.gz : log perpindahan fase (bawaan gz; --fase-log tidak/csv)
- per_run.csv, per_sel.csv  : dibangun ulang dari SEMUA runs/*.json di folder itu tiap kali pelari selesai
- banding_waktu_tetap.csv   : banding berpasangan tiap algoritma terhadap waktu tetap (ikut dibangun ulang)
- gagal.csv                : run yang gagal (dicoba lagi saat pelari dijalankan ulang)

Contoh (dari root TraficLight):
    .\\.venv\\Scripts\\python.exe sumo\\jalankan_eksperimen.py --preset uji_singkat --kering
    .\\.venv\\Scripts\\python.exe sumo\\jalankan_eksperimen.py --preset uji_singkat --proses 4
    .\\.venv\\Scripts\\python.exe sumo\\jalankan_eksperimen.py --preset A_utama --proses 4      # lanjut bila terhenti
    .\\.venv\\Scripts\\python.exe sumo\\jalankan_eksperimen.py --preset setel_mp --proses 4         # penyetelan 1
    .\\.venv\\Scripts\\python.exe sumo\\jalankan_eksperimen.py --preset setel_hibrida --atur satuan=isi_persen
    .\\.venv\\Scripts\\python.exe sumo\\jalankan_eksperimen.py --preset setel_mp_d2 --proses 4      # D2 isi zona
    .\\.venv\\Scripts\\python.exe sumo\\jalankan_eksperimen.py --preset setel_teraktuasi --proses 4  # D3 celah
    .\\.venv\\Scripts\\python.exe sumo\\jalankan_eksperimen.py --konfig coba.yaml --seed 100-104 --nama setel_coba
    .\\.venv\\Scripts\\python.exe sumo\\jalankan_eksperimen.py --preset A_utama --atur wt_kejenuhan=0.9 --nama A_wt090
    .\\.venv\\Scripts\\python.exe sumo\\jalankan_eksperimen.py --ringkas-saja --nama A_utama        # tanpa SUMO
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import itertools
import json
import math
import os
import sys
import time
from dataclasses import asdict, dataclass, fields, replace
from pathlib import Path
from typing import Any, Iterable, Mapping, Sequence

sys.path.insert(0, str(Path(__file__).resolve().parent))
from algoritma import ALGORITMA, hibrida, max_pressure, teraktuasi, waktu_tetap  # noqa: E402
from algoritma._umum import SATUAN  # noqa: E402
from sensor import ISI_CELAH_LAMA_M, ISI_CELAH_M, ISI_PITA_M  # noqa: E402
from sumo_umum import FOLDER_RUTE, FOLDER_SUMO  # noqa: E402
from tipe import KAKI  # noqa: E402

SEED_EVALUASI = tuple(range(0, 10))
SEED_PENYETELAN = tuple(range(100, 105))
ALGORITMA_UTAMA = ("waktu_tetap", "teraktuasi", "max_pressure", "hibrida")
PERMINTAAN_UTAMA = ("x0.50", "x0.75", "x0.90", "x1.05", "jamsibuk")
BELOK_KIRI = ("ikut_lampu", "jalan_terus")
ZONA = ("kamera", "ideal")
SKEMA = ("simetris", "utama2x")
KOMPOSISI = ("utama", "motor70")
AKHIR = 4200.0  # s, 60 menit + pemanasan 10 menit (K15)
PEMANASAN = 600.0
FOLDER_HASIL = FOLDER_SUMO / "hasil"

# Lama nyata satu run (s) saat 2-4 proses berjalan bersama, dari uji singkat 16 Nov 2026 (rata-rata 4 algoritma):
# x0.90 45-58 s, x1.05 66-154 s (MP/hibrida paling lama), jam sibuk 35-45 s. x0.50 dan x0.75 BELUM DIUKUR (tebakan).
# Dipakai --kering.
PERKIRAAN_DETIK = {"x0.50": 30.0, "x0.75": 38.0, "x0.90": 50.0, "x1.05": 115.0, "jamsibuk": 40.0}
# Tambahan untuk pembagian kerja yang tidak rata antar-proses (run lama di akhir antrean).
FAKTOR_PARALEL = 1.15

METRIK_SEL = ("tundaan_rata_s", "tunggu_p95_s", "antrean_terpanjang_m", "lolos_per_jam")


# ================================================================= sel dan run
@dataclass(frozen=True)
class Sel:
    """Kunci satu sel matriks (semua dimensi kecuali seed). None = tidak berlaku untuk algoritma itu."""

    algoritma: str
    permintaan: str = "x0.90"  # "x0.50", "x0.75", "x0.90", "x1.05" (derajat kejenuhan, K15) atau "jamsibuk"
    belok_kiri: str = "ikut_lampu"  # K4: "ikut_lampu" (utama) / "jalan_terus"
    zona: str = "kamera"  # K6: "kamera" (30 m, asumsi) / "ideal" (200 m)
    skema: str = "simetris"  # K8: "simetris" / "utama2x"
    komposisi: str = "utama"  # K5: "utama" / "motor70"
    satuan: str | None = "persen"  # K10/K23 c, MP dan hibrida: "persen" / "meter" / "pcu" / "isi_persen"
    ambang_histeresis: float | None = None  # MP dan hibrida; None = nilai awal satuan (10 % / 10 m / 2 PCU)
    wt_kejenuhan: float | None = waktu_tetap.KEJENUHAN_SEDANG  # waktu tetap dan hibrida: X "permintaan sedang"
    hibrida_x: float | None = hibrida.AMBANG_MACET  # % zona, masuk macet
    hibrida_y: float | None = hibrida.AMBANG_NORMAL  # % zona, kembali normal
    macet_per_kaki: bool | None = True  # hibrida: kaki yang sama harus terus >= X (True) atau kaki mana saja (False)
    p_motor: float = 1.0  # galat (B): peluang deteksi motor; 1 = sempurna
    derau_persen: float = 0.0  # galat (B): simpangan baku derau antrean, % zona
    bias_kaki: str = ""  # galat (B): "" = p_motor di semua kaki; "T" = p_motor hanya di kaki T, kaki lain 1,0
    tau_deteksi_s: float | None = 10.0  # galat (B): lama rata-rata episode deteksi (ASUMSI)
    # Ditambah 16 Nov 2026 (MP dan hibrida; None = tidak berlaku):
    pindah_bila_kosong: bool | None = True  # K20: pindah bila antrean fase hijau kosong dan fase lain berisi
    tahan_bila_mengalir: bool | None = False  # K23 b: jangan potong hijau selama celah E1 kaki hijau < 3 s
    # Ditambah 17 Nov 2026 (D2): definisi isi zona, hanya untuk MP/hibrida dengan satuan isi_persen (None = tidak
    # berlaku / bawaan). Bawaan = setara QueueMeter kamera (pita 1,5 m, celah 3 m); lama: celah 10 m, pita 0.
    isi_celah_m: float | None = ISI_CELAH_M  # toleransi celah isi zona (m); dibulatkan ke pita bila isi_pita_m > 0
    isi_pita_m: float | None = ISI_PITA_M  # panjang pita (m); 0 = tanpa pita (rantai kontinu per lajur, definisi lama)
    # Ditambah 17 Nov 2026 (D3): ambang celah teraktuasi (s), hanya untuk teraktuasi
    celah_teraktuasi_s: float | None = teraktuasi.CELAH_MAKS


NAMA_KOLOM_SEL = tuple(f.name for f in fields(Sel))
ALGORITMA_MP = ("max_pressure", "hibrida")
# Field yang ditambah setelah ada hasil tersimpan, dengan nilai yang berarti "perilaku lama". Field bernilai itu tidak
# ikut hash id_sel, sehingga id run lama tetap sama (resume tidak mengulangnya) dan JSON lama tanpa field ini dibaca
# dengan nilai lama. Run MP/hibrida lama memang berjalan tanpa K20 (setara pindah_bila_kosong=False); isi zona lama =
# celah 10 m tanpa pita; teraktuasi lama = celah 3 s.
FIELD_BARU_NILAI_LAMA: dict[str, tuple] = {
    "pindah_bila_kosong": (None, False),
    "tahan_bila_mengalir": (None, False),
    "isi_celah_m": (None, ISI_CELAH_LAMA_M),
    "isi_pita_m": (None, 0.0),
    "celah_teraktuasi_s": (None, teraktuasi.CELAH_MAKS),
}


def _pakai_isi(d: Mapping) -> bool:
    """Definisi isi zona berpengaruh pada keputusan (MP/hibrida dengan tekanan isi zona)."""
    return d.get("algoritma") in ALGORITMA_MP and d.get("satuan") == "isi_persen"


# Nilai field baru untuk JSON lama yang tidak memuatnya: (berlaku?, nilai lama). Tidak berlaku -> None.
NILAI_LAMA_JSON: dict[str, tuple] = {
    "pindah_bila_kosong": (lambda d: d.get("algoritma") in ALGORITMA_MP, False),
    "tahan_bila_mengalir": (lambda d: d.get("algoritma") in ALGORITMA_MP, False),
    "isi_celah_m": (_pakai_isi, ISI_CELAH_LAMA_M),
    "isi_pita_m": (_pakai_isi, 0.0),
    "celah_teraktuasi_s": (lambda d: d.get("algoritma") == "teraktuasi", teraktuasi.CELAH_MAKS),
}


def urai_permintaan(nilai: Any) -> str:
    """'x0.9' / 0.9 / 'x0.90' -> 'x0.90'; 'jamsibuk' / 'jam_sibuk' -> 'jamsibuk'."""
    if isinstance(nilai, str):
        t = nilai.strip().lower()
        if t in ("jamsibuk", "jam_sibuk", "jam-sibuk"):
            return "jamsibuk"
        if t.startswith("x"):
            t = t[1:]
        try:
            x = float(t)
        except ValueError:
            raise ValueError(f"permintaan tidak dikenal: {nilai!r}") from None
    elif isinstance(nilai, (int, float)) and not isinstance(nilai, bool):
        x = float(nilai)
    else:
        raise ValueError(f"permintaan tidak dikenal: {nilai!r}")
    if not 0.0 < x < 2.0:
        raise ValueError(f"derajat kejenuhan di luar 0..2: {x}")
    return f"x{x:.2f}"


def kejenuhan_dari(permintaan: str) -> float | None:
    return None if permintaan == "jamsibuk" else float(permintaan[1:])


def _pilih(nama: str, nilai: Any, boleh: Sequence[str]) -> str:
    if nilai not in boleh:
        raise ValueError(f"{nama} tidak dikenal: {nilai!r} (pilih {tuple(boleh)})")
    return nilai


def normalkan(sel: Sel) -> Sel:
    """Periksa nilai dan kosongkan (None) dimensi yang tidak berlaku, agar sel yang sama tidak terhitung dua kali."""
    alg = _pilih("algoritma", sel.algoritma, tuple(ALGORITMA))
    s = replace(
        sel,
        permintaan=urai_permintaan(sel.permintaan),
        belok_kiri=_pilih("belok_kiri", sel.belok_kiri, BELOK_KIRI),
        zona=_pilih("zona", sel.zona, ZONA),
        skema=_pilih("skema", sel.skema, SKEMA),
        komposisi=_pilih("komposisi", sel.komposisi, KOMPOSISI),
        p_motor=float(sel.p_motor),
        derau_persen=float(sel.derau_persen),
        bias_kaki=sel.bias_kaki or "",
    )
    if alg in ALGORITMA_MP:
        satuan = _pilih("satuan", s.satuan or "persen", SATUAN)
        ambang = max_pressure.AMBANG_AWAL[satuan] if s.ambang_histeresis is None else float(s.ambang_histeresis)
        kosong = True if s.pindah_bila_kosong is None else s.pindah_bila_kosong
        tahan = False if s.tahan_bila_mengalir is None else s.tahan_bila_mengalir
        for nama, v in (("pindah_bila_kosong", kosong), ("tahan_bila_mengalir", tahan)):
            if not isinstance(v, bool):
                raise ValueError(f"{nama} harus true/false, bukan {v!r}")
        s = replace(s, satuan=satuan, ambang_histeresis=ambang, pindah_bila_kosong=kosong, tahan_bila_mengalir=tahan)
    else:
        s = replace(s, satuan=None, ambang_histeresis=None, pindah_bila_kosong=None, tahan_bila_mengalir=None)
    if _pakai_isi(asdict(s)):
        celah = ISI_CELAH_M if s.isi_celah_m is None else float(s.isi_celah_m)
        pita = ISI_PITA_M if s.isi_pita_m is None else float(s.isi_pita_m)
        if celah < 0 or pita < 0:
            raise ValueError("isi_celah_m dan isi_pita_m harus >= 0 (isi_pita_m 0 = tanpa pita, definisi lama)")
        s = replace(s, isi_celah_m=celah, isi_pita_m=pita)
    else:
        s = replace(s, isi_celah_m=None, isi_pita_m=None)
    if alg == "teraktuasi":
        c = teraktuasi.CELAH_MAKS if s.celah_teraktuasi_s is None else float(s.celah_teraktuasi_s)
        if c <= 0:
            raise ValueError("celah_teraktuasi_s harus > 0")
        s = replace(s, celah_teraktuasi_s=c)
    else:
        s = replace(s, celah_teraktuasi_s=None)
    if alg in ("waktu_tetap", "hibrida"):
        wt = waktu_tetap.KEJENUHAN_SEDANG if s.wt_kejenuhan is None else float(s.wt_kejenuhan)
        s = replace(s, wt_kejenuhan=wt)
    else:
        s = replace(s, wt_kejenuhan=None)
    if alg == "hibrida":
        x = hibrida.AMBANG_MACET if s.hibrida_x is None else float(s.hibrida_x)
        y = hibrida.AMBANG_NORMAL if s.hibrida_y is None else float(s.hibrida_y)
        per_kaki = True if s.macet_per_kaki is None else s.macet_per_kaki
        if not isinstance(per_kaki, bool):
            raise ValueError(f"macet_per_kaki harus true/false, bukan {per_kaki!r}")
        if y > x:
            raise ValueError("hibrida_y harus <= hibrida_x")
        s = replace(s, hibrida_x=x, hibrida_y=y, macet_per_kaki=per_kaki)
    else:
        s = replace(s, hibrida_x=None, hibrida_y=None, macet_per_kaki=None)
    if not 0.0 <= s.p_motor <= 1.0:
        raise ValueError("p_motor harus 0..1")
    if s.derau_persen < 0:
        raise ValueError("derau_persen harus >= 0")
    _pilih("bias_kaki", s.bias_kaki, ("",) + tuple(KAKI))
    if s.p_motor >= 1.0:
        s = replace(s, bias_kaki="")  # bias tanpa kurang deteksi tidak berarti apa-apa
    if s.p_motor >= 1.0 and s.derau_persen == 0.0:
        s = replace(s, tau_deteksi_s=None)  # sensor ideal
    else:
        s = replace(s, tau_deteksi_s=10.0 if s.tau_deteksi_s is None else float(s.tau_deteksi_s))
    return s


def sensor_ideal(sel: Sel) -> bool:
    return sel.p_motor >= 1.0 and sel.derau_persen == 0.0


def _hash(obj: Any) -> str:
    return hashlib.sha1(json.dumps(obj, sort_keys=True, ensure_ascii=True).encode("ascii")).hexdigest()[:8]


def id_sel(sel: Sel) -> str:
    """Nama sel yang bisa dibaca + 8 karakter hash dari semua kunci (stabil antar-pemanggilan)."""
    s = normalkan(sel)
    tanda = [s.algoritma, s.permintaan]
    if s.belok_kiri == "jalan_terus":
        tanda.append("jt")
    if s.zona == "ideal":
        tanda.append("ideal")
    if s.skema == "utama2x":
        tanda.append("u2x")
    if s.komposisi == "motor70":
        tanda.append("m70")
    if s.satuan not in (None, "persen"):
        tanda.append(s.satuan)
    if s.tahan_bila_mengalir:
        tanda.append("tahan")
    # pindah_bila_kosong tidak diberi tanda: nilai False (perilaku lama) harus menghasilkan id sama dengan run lama;
    # bedanya ada di hash dan kolom 'varian' ("K20" / "tanpa K20").
    if not sensor_ideal(s):
        tanda.append("galat")
    return "_".join(tanda + [_hash(kunci_hash(s))])


def kunci_hash(sel: Sel) -> dict:
    """Isi hash id_sel: semua field, kecuali field baru yang bernilai 'perilaku lama' (FIELD_BARU_NILAI_LAMA)."""
    d = asdict(sel)
    for k, lama in FIELD_BARU_NILAI_LAMA.items():
        if d.get(k) in lama:
            del d[k]
    return d


def sel_dari_json(isi: Mapping) -> dict:
    """Field sel dari JSON run; field baru yang tidak ada di JSON lama diisi nilai perilaku lama (bila berlaku)."""
    d = dict(isi)
    for k, (berlaku, lama) in NILAI_LAMA_JSON.items():
        if k not in d:
            d[k] = lama if berlaku(d) else None
    return d


_UKURAN_MP = {"persen": "antrean berhenti %", "meter": "antrean berhenti m", "pcu": "antrean PCU",
              "isi_persen": "isi zona %"}


def _benar(v: Any) -> bool:
    """bool dari nilai JSON atau sel CSV ('True' / 'False' / '')."""
    if isinstance(v, str):
        return v.strip().lower() in ("true", "1", "ya")
    return bool(v)


def huruf_varian_mp(sel: Mapping) -> str | None:
    """Huruf varian K23 (preset setel_mp): a, b, c, d, b+c; None bila bukan salah satunya."""
    if sel.get("algoritma") not in ALGORITMA_MP or not _benar(sel.get("pindah_bila_kosong")):
        return None
    kunci = (sel.get("satuan"), sel.get("zona"), _benar(sel.get("tahan_bila_mengalir")))
    return {("persen", "kamera", False): "a", ("persen", "kamera", True): "b", ("isi_persen", "kamera", False): "c",
            ("persen", "ideal", False): "d", ("isi_persen", "kamera", True): "b+c"}.get(kunci)


def label_isi(sel: Mapping) -> str:
    """'(pita 1.5 m, celah 3 m)' = setara QueueMeter (D2); '(lama: celah 10 m, tanpa pita)' = definisi 16 Nov."""
    celah, pita = _ke_angka(sel.get("isi_celah_m")), _ke_angka(sel.get("isi_pita_m"))
    if celah is None or pita is None:
        return ""
    if pita <= 0:
        lama = "lama: " if celah == ISI_CELAH_LAMA_M else ""
        return f"({lama}celah {celah:g} m, tanpa pita)"
    return f"(pita {pita:g} m, celah {celah:g} m)"


def label_varian(sel: Mapping) -> str:
    """Label singkat yang bisa dibaca untuk kolom 'varian' (per_run, per_sel, banding_waktu_tetap)."""
    sel = sel_dari_json(sel)
    alg = sel.get("algoritma")
    if alg == "waktu_tetap":
        return f"waktu tetap, rencana X {sel.get('wt_kejenuhan')}"
    if alg == "teraktuasi":
        c = _ke_angka(sel.get("celah_teraktuasi_s"))
        return f"teraktuasi, celah {c:g} s" if c is not None else "teraktuasi"
    if alg not in ALGORITMA_MP:
        return str(alg)
    huruf = huruf_varian_mp(sel)
    satuan = sel.get("satuan") or "persen"
    ukuran = _UKURAN_MP.get(satuan, satuan)
    if satuan == "isi_persen":
        ukuran += " " + label_isi(sel)
    bagian = [ukuran, "zona 200 m" if sel.get("zona") == "ideal" else "zona 30 m"]
    if _benar(sel.get("tahan_bila_mengalir")):
        bagian.append("tahan selama mengalir")
    bagian.append("K20" if _benar(sel.get("pindah_bila_kosong")) else "tanpa K20")
    ambang = _ke_angka(sel.get("ambang_histeresis"))
    if ambang is not None and ambang != max_pressure.AMBANG_AWAL.get(satuan):
        bagian.append(f"ambang {ambang:g}")
    teks = ("MP " + (f"({huruf}) " if huruf else "")) + ", ".join(bagian)
    if alg == "hibrida":
        macet = "macet kaki sama" if _benar(sel.get("macet_per_kaki")) else "macet kaki mana saja"
        x, y = _ke_angka(sel.get("hibrida_x")), _ke_angka(sel.get("hibrida_y"))
        if x is not None and (x, y) != (hibrida.AMBANG_MACET, hibrida.AMBANG_NORMAL):
            macet += f", X {x:g} / Y {y:g}"
        return f"hibrida {macet}; {teks}"
    return teks


def id_run(sel: Sel, seed: int) -> str:
    return f"{id_sel(sel)}_s{int(seed)}"


# ================================================================= seed
def urai_seed(nilai: Any) -> tuple[int, ...]:
    """'0-9' / '100-104' / '0,3,5' / 7 / [0, 1] -> tuple seed urut tanpa duplikat."""
    if isinstance(nilai, bool):
        raise ValueError(f"seed tidak sah: {nilai!r}")
    if isinstance(nilai, int):
        return (nilai,)
    if isinstance(nilai, (list, tuple)):
        hasil: list[int] = []
        for v in nilai:
            hasil.extend(urai_seed(v))
        return tuple(sorted(set(hasil)))
    if isinstance(nilai, str):
        hasil = []
        for bagian in nilai.split(","):
            bagian = bagian.strip()
            if not bagian:
                continue
            if "-" in bagian[1:]:
                a, b = bagian.split("-", 1)
                a, b = int(a), int(b)
                if b < a:
                    raise ValueError(f"rentang seed terbalik: {bagian}")
                hasil.extend(range(a, b + 1))
            else:
                hasil.append(int(bagian))
        if not hasil:
            raise ValueError("seed kosong")
        return tuple(sorted(set(hasil)))
    raise ValueError(f"seed tidak sah: {nilai!r}")


def periksa_seed(seeds: Iterable[int], izinkan_campur: bool = False) -> str:
    """'evaluasi' (semua 0-9), 'penyetelan' (semua 100-104), atau 'campur' (hanya bila diizinkan)."""
    s = set(seeds)
    if not s:
        raise ValueError("tidak ada seed")
    if s <= set(SEED_EVALUASI):
        return "evaluasi"
    if s <= set(SEED_PENYETELAN):
        return "penyetelan"
    if izinkan_campur:
        return "campur"
    luar = sorted(s - set(SEED_EVALUASI) - set(SEED_PENYETELAN))
    if luar:
        raise ValueError(f"seed {luar} bukan seed evaluasi (0-9) maupun penyetelan (100-104); "
                         "pakai --izinkan-campur-seed bila memang disengaja")
    raise ValueError("seed evaluasi (0-9) dan seed penyetelan (100-104) tidak boleh dicampur dalam satu eksperimen; "
                     "pakai --izinkan-campur-seed bila memang disengaja")


# ================================================================= matriks dan preset
def _semua(nilai: Any) -> list:
    return list(nilai) if isinstance(nilai, (list, tuple)) else [nilai]


PRESET: dict[str, dict] = {
    "uji_singkat": {
        "keterangan": "uji singkat langkah 7: 4 algoritma x X 0,9 dan 1,05 + hibrida jam sibuk, seed 0, sensor ideal",
        "blok": [
            {"algoritma": list(ALGORITMA_UTAMA), "permintaan": ["x0.90", "x1.05"], "seed": [0]},
            {"algoritma": ["hibrida"], "permintaan": ["jamsibuk"], "seed": [0]},
        ],
    },
    "A_utama": {
        "keterangan": "A utama: 4 algoritma x 5 permintaan (4 kejenuhan + jam sibuk) x seed 0-9, sensor ideal",
        "blok": [{"algoritma": list(ALGORITMA_UTAMA), "permintaan": list(PERMINTAAN_UTAMA),
                  "seed": list(SEED_EVALUASI)}],
    },
    "A_varian": {
        "keterangan": "A varian (X 0,9 dan 1,05, seed 0-9): jalan terus K4, zona ideal K6, utama2x K8, PCU K10, motor70 K5",
        "blok": [
            {"algoritma": list(ALGORITMA_UTAMA), "belok_kiri": "jalan_terus"},
            {"algoritma": ["max_pressure", "hibrida"], "zona": "ideal"},
            {"algoritma": list(ALGORITMA_UTAMA), "skema": "utama2x"},
            {"algoritma": ["max_pressure", "hibrida"], "satuan": "pcu"},
            {"algoritma": list(ALGORITMA_UTAMA), "komposisi": "motor70"},
        ],
        "bawaan_blok": {"permintaan": ["x0.90", "x1.05"], "seed": list(SEED_EVALUASI)},
    },
    # Penyetelan (seed 100-104, folder sendiri). Tahap 1: pilih varian ukuran antrean MP (K23), semua dengan K20.
    "setel_mp": {
        "keterangan": "penyetelan tahap 1 (K23): waktu tetap + MP varian (a) antrean berhenti zona 30 m, "
                      "(b) tahan selama mengalir, (c) isi zona, (d) zona 200 m, (b+c); X 0,9, X 1,05, jam sibuk; "
                      "seed 100-104, sensor ideal",
        "blok": [
            {"algoritma": "waktu_tetap"},
            {"algoritma": "max_pressure", "satuan": "persen", "zona": ["kamera", "ideal"]},  # (a), (d)
            {"algoritma": "max_pressure", "satuan": "persen", "tahan_bila_mengalir": True},  # (b)
            {"algoritma": "max_pressure", "satuan": "isi_persen"},  # (c)
            {"algoritma": "max_pressure", "satuan": "isi_persen", "tahan_bila_mengalir": True},  # (b+c)
        ],
        "bawaan_blok": {"permintaan": ["x0.90", "x1.05", "jamsibuk"], "seed": list(SEED_PENYETELAN)},
    },
    # Tahap 2: pilih syarat masuk macet hibrida (K19). Varian MP di dalam hibrida = hasil tahap 1, diberikan lewat
    # --atur (satuan / tahan_bila_mengalir / zona); bawaan = varian (a).
    "setel_hibrida": {
        "keterangan": "penyetelan tahap 2 (K19): waktu tetap + hibrida macet_per_kaki {true, false}; X 0,9, X 1,05, "
                      "jam sibuk; seed 100-104, sensor ideal; varian MP dari --atur (bawaan a)",
        "blok": [
            {"algoritma": "waktu_tetap"},
            {"algoritma": "hibrida", "macet_per_kaki": [True, False]},
        ],
        "bawaan_blok": {"permintaan": ["x0.90", "x1.05", "jamsibuk"], "seed": list(SEED_PENYETELAN)},
    },
    # D2 (17 Nov 2026): ulang (c) dengan definisi isi zona setara QueueMeter (bawaan Sel baru). Hibrida False ikut
    # karena murah (15 run) dan dipakai di A penuh sebagai catatan (D4).
    "setel_mp_d2": {
        "keterangan": "ulang penyetelan (c) dengan isi zona setara QueueMeter (D2: pita 1,5 m, celah 3 m): waktu tetap "
                      "+ MP (c) + hibrida (c) macet_per_kaki false; X 0,9, X 1,05, jam sibuk; seed 100-104, "
                      "sensor ideal, zona 30 m",
        "blok": [
            {"algoritma": "waktu_tetap"},
            {"algoritma": "max_pressure", "satuan": "isi_persen"},
            {"algoritma": "hibrida", "satuan": "isi_persen", "macet_per_kaki": False},
        ],
        "bawaan_blok": {"permintaan": ["x0.90", "x1.05", "jamsibuk"], "seed": list(SEED_PENYETELAN)},
    },
    # D3 (17 Nov 2026): setel celah teraktuasi secara adil (seed penyetelan seperti MP).
    "setel_teraktuasi": {
        "keterangan": "setel teraktuasi (D3): waktu tetap + teraktuasi celah 2 / 3 / 4 s; X 0,9, X 1,05, jam sibuk; "
                      "seed 100-104, sensor ideal",
        "blok": [
            {"algoritma": "waktu_tetap"},
            {"algoritma": "teraktuasi", "celah_teraktuasi_s": [2.0, 3.0, 4.0]},
        ],
        "bawaan_blok": {"permintaan": ["x0.90", "x1.05", "jamsibuk"], "seed": list(SEED_PENYETELAN)},
    },
}


@dataclass(frozen=True)
class Run:
    sel: Sel
    seed: int

    @property
    def id(self) -> str:
        return id_run(self.sel, self.seed)


def bentuk_matriks(
    definisi: Mapping,
    seed_ganti: Sequence[int] | None = None,
    atur: Mapping[str, Any] | None = None,
    bawaan_atur: Mapping[str, Any] | None = None,
) -> list[Run]:
    """Daftar run (urut, tanpa duplikat) dari definisi {"blok": [...], "bawaan_blok": {...}}.

    Tiap blok = {dimensi: nilai atau daftar nilai}; hasil blok = hasil kali semua daftar; matriks = gabungan blok.
    Dimensi = nama field Sel + "seed" (bawaan seed evaluasi 0-9). `seed_ganti` mengganti seed semua blok;
    `atur` menimpa field Sel di semua sel (mis. {"wt_kejenuhan": 0.9}), termasuk yang ditulis di blok.
    `bawaan_atur` (--bawaan) mengganti nilai bawaan saja: menimpa `bawaan_blok` definisi, tetapi kalah dari nilai
    yang ditulis di blok (mis. --bawaan satuan=isi_persen di A_varian: blok PCU tetap PCU).
    Urutan: Sel bawaan < bawaan_blok < bawaan_atur < blok < atur. Sel dinormalkan lalu digandakan dibuang.
    """
    blok = definisi.get("blok")
    if not blok:
        raise ValueError("definisi matriks tidak punya 'blok'")
    bawaan_atur = dict(bawaan_atur or {})
    for k in bawaan_atur:
        if k not in NAMA_KOLOM_SEL:
            raise ValueError(f"--bawaan: dimensi tidak dikenal {k!r} (pilih {NAMA_KOLOM_SEL})")
    bawaan = {**dict(definisi.get("bawaan_blok") or {}), **bawaan_atur}
    atur = dict(atur or {})
    for k in atur:
        if k not in NAMA_KOLOM_SEL:
            raise ValueError(f"--atur: dimensi tidak dikenal {k!r} (pilih {NAMA_KOLOM_SEL})")
    hasil: list[Run] = []
    terlihat: set[str] = set()
    for b in blok:
        isi = {**bawaan, **b}
        if "algoritma" not in isi:
            raise ValueError(f"blok tanpa 'algoritma': {b}")
        seeds = urai_seed(isi.pop("seed", list(SEED_EVALUASI)))
        if seed_ganti is not None:
            seeds = tuple(seed_ganti)
        for k in isi:
            if k not in NAMA_KOLOM_SEL:
                raise ValueError(f"dimensi tidak dikenal {k!r} (pilih {NAMA_KOLOM_SEL + ('seed',)})")
        kunci = list(isi)
        for nilai in itertools.product(*(_semua(isi[k]) for k in kunci)):
            sel = normalkan(Sel(**{**dict(zip(kunci, nilai)), **atur}))
            for seed in seeds:
                r = Run(sel, int(seed))
                if r.id not in terlihat:
                    terlihat.add(r.id)
                    hasil.append(r)
    return hasil


def baca_konfig(path: Path) -> dict:
    """Berkas konfigurasi YAML/JSON: {nama?, keterangan?, blok: [...], bawaan_blok?: {...}}."""
    import yaml

    isi = yaml.safe_load(Path(path).read_text(encoding="utf-8"))
    if not isinstance(isi, dict) or "blok" not in isi:
        raise ValueError(f"{path}: konfigurasi harus berisi kunci 'blok'")
    return isi


def urai_atur(pasangan: Sequence[str]) -> dict[str, Any]:
    """['wt_kejenuhan=0.9', 'macet_per_kaki=false'] -> {'wt_kejenuhan': 0.9, 'macet_per_kaki': False}."""
    hasil: dict[str, Any] = {}
    for p in pasangan:
        if "=" not in p:
            raise ValueError(f"--atur harus kunci=nilai, bukan {p!r}")
        k, v = (x.strip() for x in p.split("=", 1))
        t = v.lower()
        if t in ("true", "ya"):
            hasil[k] = True
        elif t in ("false", "tidak"):
            hasil[k] = False
        elif t in ("none", "null", "bawaan"):
            hasil[k] = None
        else:
            try:
                hasil[k] = float(v)
            except ValueError:
                hasil[k] = v
    return hasil


# ================================================================= rute
def path_rute(permintaan: str, skema: str, komposisi: str, seed: int) -> Path:
    """Sama dengan nama bawaan buat_permintaan.buat: permintaan_<x0.90|jamsibuk>_<skema>_<komposisi>_s<seed>."""
    return FOLDER_RUTE / f"permintaan_{permintaan}_{skema}_{komposisi}_s{int(seed)}.rou.xml"


# Atribut vType yang hanya mengubah tampilan sumo-gui, tidak perilaku: tidak membuat berkas rute dianggap usang.
ATRIBUT_KOSMETIK = frozenset({"guiShape", "color", "imgFile"})


def atribut_vtype(baris: str) -> dict[str, str]:
    """Atribut perilaku satu baris <vType .../> (atribut kosmetik dibuang)."""
    import re

    return {k: v for k, v in re.findall(r'([A-Za-z_][\w:.-]*)="([^"]*)"', baris) if k not in ATRIBUT_KOSMETIK}


def rute_cocok(path: Path) -> bool:
    """Berkas rute ada dan vType-nya sama dengan buat_permintaan.VTYPE sekarang (bukan sisa parameter lama).

    Hanya atribut perilaku yang dibandingkan (urutan atribut tidak berpengaruh); guiShape/color/imgFile diabaikan.
    """
    import buat_permintaan as bp

    if not path.exists():
        return False
    harapan = [atribut_vtype(b) for b in bp.teks_vtype()]
    ada = []
    with open(path, encoding="utf-8") as f:
        for n, baris in enumerate(f):
            if "<vType" in baris:
                ada.append(atribut_vtype(baris))
            elif "<vehicle" in baris or n > 200:
                break
    return ada == harapan


def siapkan_rute(runs: Iterable[Run], tulis: bool = True) -> tuple[int, int]:
    """Bangkitkan berkas rute yang belum ada/tidak cocok. Kembalikan (jumlah dibutuhkan, jumlah dibuat/perlu dibuat)."""
    import buat_permintaan as bp

    perlu = {}
    for r in runs:
        s = r.sel
        perlu[(s.permintaan, s.skema, s.komposisi, r.seed)] = path_rute(s.permintaan, s.skema, s.komposisi, r.seed)
    dibuat = 0
    for (permintaan, skema, komposisi, seed), path in sorted(perlu.items(), key=lambda x: str(x[1])):
        if rute_cocok(path):
            continue
        dibuat += 1
        if tulis:
            kej = kejenuhan_dari(permintaan)
            bp.buat(kejenuhan=kej, jam_sibuk=kej is None, skema=skema, komposisi=komposisi, seed=seed,
                    durasi=AKHIR, out=path)
    return len(perlu), dibuat


# ================================================================= resume
def folder_runs(folder: Path) -> Path:
    return Path(folder) / "runs"


def path_json_run(folder: Path, idr: str) -> Path:
    return folder_runs(folder) / f"{idr}.json"


def run_selesai(folder: Path, idr: str) -> bool:
    """True bila runs/<id>.json ada, bisa dibaca, dan berisi metrik (berkas setengah jadi dianggap belum)."""
    p = path_json_run(folder, idr)
    if not p.exists():
        return False
    try:
        isi = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    return isinstance(isi, dict) and "metrik" in isi and isi.get("pelari", {}).get("id_run") == idr


def daftar_tugas(runs: Sequence[Run], folder: Path) -> tuple[list[Run], list[Run]]:
    """(belum, sudah) menurut keberadaan JSON hasil."""
    belum, sudah = [], []
    for r in runs:
        (sudah if run_selesai(folder, r.id) else belum).append(r)
    return belum, sudah


def tulis_json_atomik(path: Path, isi: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    sementara = path.with_name(path.name + ".tmp")
    sementara.write_text(json.dumps(isi, indent=1, ensure_ascii=False), encoding="utf-8")
    os.replace(sementara, path)


def periksa_folder(folder: Path, info: Mapping, izinkan_campur: bool = False) -> None:
    """Tolak melanjutkan ke folder yang dibuat dengan jenis seed / akhir / pemanasan berbeda."""
    p = Path(folder) / "matriks.json"
    if not p.exists():
        return
    lama = json.loads(p.read_text(encoding="utf-8"))
    for k in ("akhir_s", "pemanasan_s"):
        if lama.get(k) != info.get(k):
            raise ValueError(f"{p}: {k} lama {lama.get(k)} != sekarang {info.get(k)}; pakai --nama lain")
    if lama.get("jenis_seed") != info.get("jenis_seed") and not izinkan_campur:
        raise ValueError(f"{p}: folder berisi seed {lama.get('jenis_seed')}, sekarang {info.get('jenis_seed')}; "
                         "seed evaluasi dan penyetelan tidak boleh dicampur (pakai --nama lain)")


# ================================================================= statistik
def _betacf(a: float, b: float, x: float) -> float:
    """Pecahan berlanjut untuk beta tak lengkap (Numerical Recipes, betacf)."""
    maks_iter, eps, kecil = 300, 3e-15, 1e-300
    qab, qap, qam = a + b, a + 1.0, a - 1.0
    c, d = 1.0, 1.0 - qab * x / qap
    d = 1.0 / (d if abs(d) > kecil else kecil)
    h = d
    for m in range(1, maks_iter + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        d = 1.0 / (d if abs(d) > kecil else kecil)
        c = 1.0 + aa / c if abs(1.0 + aa / c) > kecil else kecil
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        d = 1.0 / (d if abs(d) > kecil else kecil)
        c = 1.0 + aa / c if abs(1.0 + aa / c) > kecil else kecil
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < eps:
            break
    return h


def beta_tak_lengkap(a: float, b: float, x: float) -> float:
    """Beta tak lengkap teregularisasi I_x(a, b)."""
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    ln_bt = math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(1.0 - x)
    bt = math.exp(ln_bt)
    if x < (a + 1.0) / (a + b + 2.0):
        return bt * _betacf(a, b, x) / a
    return 1.0 - bt * _betacf(b, a, 1.0 - x) / b


def cdf_t(t: float, df: float) -> float:
    """Fungsi distribusi kumulatif Student t."""
    if df <= 0:
        raise ValueError("df harus > 0")
    x = df / (df + t * t)
    ekor = 0.5 * beta_tak_lengkap(df / 2.0, 0.5, x)
    return 1.0 - ekor if t >= 0 else ekor


def t_kritis(df: float, peluang: float = 0.975) -> float:
    """Kuantil Student t (bawaan 0,975 = selang dua sisi 95%), dicari dengan bagi dua."""
    if not 0.5 <= peluang < 1.0:
        raise ValueError("peluang harus 0,5..1")
    lo, hi = 0.0, 1.0
    while cdf_t(hi, df) < peluang:
        hi *= 2.0
    for _ in range(200):
        mid = (lo + hi) / 2.0
        if cdf_t(mid, df) < peluang:
            lo = mid
        else:
            hi = mid
        if hi - lo < 1e-12:
            break
    return (lo + hi) / 2.0


def selang_95(nilai: Sequence[float | None]) -> dict:
    """Rata-rata, simpangan baku sampel, setengah lebar selang 95% (t, df = n-1), batas bawah/atas.

    Nilai None diabaikan. n = 1: hanya rata-rata (selang tidak bisa dihitung).
    """
    x = [float(v) for v in nilai if v is not None and not (isinstance(v, float) and math.isnan(v))]
    n = len(x)
    hasil = {"n": n, "rata": None, "sb": None, "ci95": None, "bawah": None, "atas": None}
    if n == 0:
        return hasil
    rata = sum(x) / n
    hasil["rata"] = rata
    if n < 2:
        return hasil
    sb = math.sqrt(sum((v - rata) ** 2 for v in x) / (n - 1))
    setengah = t_kritis(n - 1) * sb / math.sqrt(n)
    hasil.update(sb=sb, ci95=setengah, bawah=rata - setengah, atas=rata + setengah)
    return hasil


# ================================================================= pelacak keputusan
class Pelacak:
    """Membungkus putuskan algoritma tanpa mengubah keputusannya.

    Mencatat (a) pergantian `keadaan.mode` (hibrida) dengan waktu dan fase, (b) setelah pemanasan: jumlah keputusan,
    keputusan saat antrean kaki hijau (% zona) = 0, dan yang di antaranya hijau dipertahankan (bahan K20).
    """

    def __init__(self, putuskan, pemanasan: float = PEMANASAN):
        self._putuskan = putuskan
        self.pemanasan = pemanasan
        self.ganti_mode: list[dict] = []
        self.mode_awal: str | None = None
        self.n_keputusan = 0
        self.n_kosong = 0
        self.n_tahan_kosong = 0
        self.n_pindah_k20 = 0  # pindah karena aturan K20 (hijau kosong, fase lain berisi)
        self.n_tahan_mengalir = 0  # dipertahankan karena K23 b (masih mengalir)

    def __call__(self, bacaan, keadaan, param):
        aksi, baru = self._putuskan(bacaan, keadaan, param)
        lama_mode, baru_mode = getattr(keadaan, "mode", None), getattr(baru, "mode", None)
        if self.mode_awal is None and lama_mode is not None:
            self.mode_awal = lama_mode
        if lama_mode is not None and baru_mode != lama_mode:
            self.ganti_mode.append({"waktu_s": bacaan.waktu, "dari": lama_mode, "ke": baru_mode,
                                    "kaki": KAKI[bacaan.fase_hijau]})
        if bacaan.waktu > self.pemanasan:
            self.n_keputusan += 1
            if bacaan.kaki[KAKI[bacaan.fase_hijau]].antrean_persen <= 0.0:
                self.n_kosong += 1
                if not aksi.pindah:
                    self.n_tahan_kosong += 1
            alasan = aksi.alasan or ""
            if aksi.pindah and "hijau kosong" in alasan:
                self.n_pindah_k20 += 1  # teks alasan dari algoritma/max_pressure.py
            if not aksi.pindah and "masih mengalir" in alasan:
                self.n_tahan_mengalir += 1
        return aksi, baru

    def detik_mode(self, mode: str, akhir: float) -> float | None:
        """Lama (s) mode tertentu antara pemanasan dan akhir, dari catatan pergantian. None bila tanpa mode."""
        if self.mode_awal is None:
            return None
        total, sekarang, mulai = 0.0, self.mode_awal, 0.0
        for g in self.ganti_mode + [{"waktu_s": akhir, "ke": None}]:
            a, b = max(mulai, self.pemanasan), min(g["waktu_s"], akhir)
            if sekarang == mode and b > a:
                total += b - a
            sekarang, mulai = g["ke"], g["waktu_s"]
        return total

    def ringkas(self, akhir: float) -> dict:
        return {
            "mode_awal": self.mode_awal,
            "ganti_mode": self.ganti_mode,
            "jumlah_ganti_mode": len(self.ganti_mode),
            "detik_macet_setelah_pemanasan": self.detik_mode("macet", akhir),
            "keputusan_setelah_pemanasan": self.n_keputusan,
            "keputusan_antrean_hijau_kosong": self.n_kosong,
            "tahan_saat_antrean_hijau_kosong": self.n_tahan_kosong,
            "pindah_aturan_k20": self.n_pindah_k20,
            "tahan_masih_mengalir": self.n_tahan_mengalir,
        }


# ================================================================= algoritma dan galat dari sel
def param_algoritma(sel: Sel):
    s = normalkan(sel)
    if s.algoritma == "waktu_tetap":
        return waktu_tetap.rencana_dari_kejenuhan(s.wt_kejenuhan, s.skema)
    if s.algoritma == "teraktuasi":
        return teraktuasi.Param(celah_maks_s=s.celah_teraktuasi_s)
    mp = max_pressure.Param(s.satuan, s.ambang_histeresis, s.belok_kiri == "ikut_lampu",
                            pindah_bila_kosong=s.pindah_bila_kosong, tahan_bila_mengalir=s.tahan_bila_mengalir)
    if s.algoritma == "max_pressure":
        return mp
    if s.algoritma == "hibrida":
        return hibrida.Param(wt=waktu_tetap.rencana_dari_kejenuhan(s.wt_kejenuhan, s.skema), mp=mp,
                             ambang_macet=s.hibrida_x, ambang_normal=s.hibrida_y, macet_per_kaki=s.macet_per_kaki)
    raise ValueError(f"algoritma tanpa pembentuk param: {s.algoritma}")


def model_galat(sel: Sel, seed: int):
    """None = sensor ideal; selain itu sensor.ModelGalat (seed galat = seed run, aliran acak sendiri)."""
    from sensor import ModelGalat

    s = normalkan(sel)
    if sensor_ideal(s):
        return None
    p_kelas = {"motor": 1.0 if s.bias_kaki else s.p_motor, "mobil": 1.0, "bus": 1.0, "truk": 1.0}
    per_kaki = {k: (s.p_motor if k == s.bias_kaki else 1.0) for k in KAKI} if s.bias_kaki else None
    return ModelGalat(p_kelas=p_kelas, p_motor_per_kaki=per_kaki, tau_s=s.tau_deteksi_s,
                      derau_persen=s.derau_persen, seed=int(seed))


def opsi_isi(sel: Sel) -> dict:
    """Definisi isi zona untuk Sensor (pembungkus.jalankan opsi_isi); {} = bawaan sensor.py (setara QueueMeter)."""
    s = normalkan(sel)
    if s.isi_celah_m is None:
        return {}
    return {"isi_celah_m": s.isi_celah_m, "isi_pita_m": s.isi_pita_m}


# ================================================================= ringkasan
def _angka(v: Any, digit: int = 3):
    if v is None:
        return ""
    if isinstance(v, bool):
        return v
    if isinstance(v, float):
        return round(v, digit)
    return v


KOLOM_RUN = (
    "kendaraan_dinilai", "tundaan_rata_s", "tunggu_p95_s", "tunggu_rata_s", "antrean_terpanjang_m", "lolos_per_jam",
    "teleport", "tabrakan", "kekekalan_selisih", "belum_masuk_akhir", "perpindahan", "pindah_algoritma",
    "pindah_hijau_maks", "pindah_merah_maks", "hijau_min_teramati_s", "hijau_maks_teramati_s",
    "merah_terlama_teramati_s", "jumlah_ganti_mode", "detik_macet", "keputusan", "tahan_hijau_kosong", "pindah_k20",
    "tahan_mengalir", "detik_nyata",
    "los_hcm_acuan", "tundaan_kaki_terburuk_s", "kaki_terburuk", "rasio_tundaan_kaki",
)
# kolom per kaki di per_run.csv: kaki_<K>_<nama>; kosong untuk run lama tanpa metrik_per_kaki (kecuali antrean, yang
# sudah ada di metrik.antrean_terpanjang_per_kaki_m run lama)
KOLOM_KAKI = ("tundaan_rata_s", "tunggu_p95_s", "kendaraan_dinilai", "merah_terlama_s", "antrean_terpanjang_m")
METRIK_SEL_KEADILAN = ("tundaan_kaki_terburuk_s", "rasio_tundaan_kaki")

# Ambang LOS simpang bersinyal HCM (control delay, s/kendaraan), DARI INGATAN, BELUM DICEK. Tundaan kita
# (timeLoss + departDelay seluruh perjalanan) tidak persis sama dengan control delay HCM: hanya acuan kasar.
AMBANG_LOS_HCM = ((10.0, "A"), (20.0, "B"), (35.0, "C"), (55.0, "D"), (80.0, "E"))


def los_hcm_acuan(tundaan_s: Any) -> str | None:
    """Label LOS acuan (A..F) dari tundaan rata-rata (s). None bila kosong."""
    t = _ke_angka(tundaan_s)
    if t is None:
        return None
    for batas, huruf in AMBANG_LOS_HCM:
        if t <= batas:
            return huruf
    return "F"


def _ke_angka(v: Any) -> float | None:
    """Angka dari nilai JSON atau sel CSV ('' / None / NaN -> None)."""
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, str):
        v = v.strip()
        if not v:
            return None
        try:
            v = float(v)
        except ValueError:
            return None
    x = float(v)
    return None if math.isnan(x) else x


def baris_per_run(hasil: Mapping) -> dict:
    """Satu baris per_run.csv dari JSON run."""
    m, k, l = hasil["metrik"], hasil["kekekalan"], hasil["lampu"]
    pl = hasil.get("pelari", {})
    alasan = l.get("pindah_per_alasan", {})
    sel = sel_dari_json(hasil["sel"])
    baris = {"id_run": pl.get("id_run"), "id_sel": pl.get("id_sel"), "varian": label_varian(sel)}
    baris.update({k2: sel.get(k2) for k2 in NAMA_KOLOM_SEL})
    baris["seed"] = pl.get("seed")
    baris.update({
        "kendaraan_dinilai": m.get("kendaraan_dinilai"),
        "tundaan_rata_s": m.get("tundaan_rata_s"),
        "tunggu_p95_s": m.get("tunggu_p95_s"),
        "tunggu_rata_s": m.get("tunggu_rata_s"),
        "antrean_terpanjang_m": m.get("antrean_terpanjang_m"),
        "lolos_per_jam": m.get("lolos_per_jam"),
        "teleport": m.get("teleport"),
        "tabrakan": m.get("tabrakan_statistik"),
        "kekekalan_selisih": k.get("selisih"),
        "belum_masuk_akhir": k.get("belum_masuk"),
        "perpindahan": l.get("perpindahan"),
        "pindah_algoritma": alasan.get("algoritma", 0),
        "pindah_hijau_maks": alasan.get("hijau_maks", 0),
        "pindah_merah_maks": alasan.get("merah_maks", 0),
        "hijau_min_teramati_s": l.get("hijau_min_teramati_s"),
        "hijau_maks_teramati_s": l.get("hijau_maks_teramati_s"),
        "merah_terlama_teramati_s": l.get("merah_terlama_teramati_s"),
        "jumlah_ganti_mode": pl.get("jumlah_ganti_mode"),
        "detik_macet": pl.get("detik_macet_setelah_pemanasan"),
        "keputusan": pl.get("keputusan_setelah_pemanasan"),
        "tahan_hijau_kosong": pl.get("tahan_saat_antrean_hijau_kosong"),
        "pindah_k20": pl.get("pindah_aturan_k20"),  # kosong untuk run lama
        "tahan_mengalir": pl.get("tahan_masih_mengalir"),
        "detik_nyata": hasil.get("detik_nyata"),
    })
    # keadilan antar-kaki (run lama tanpa field ini: kolom kosong)
    kd = hasil.get("keadilan_kaki") or {}
    pk = hasil.get("metrik_per_kaki") or {}
    antrean_lama = m.get("antrean_terpanjang_per_kaki_m") or {}
    baris.update({
        "los_hcm_acuan": los_hcm_acuan(m.get("tundaan_rata_s")),
        "tundaan_kaki_terburuk_s": kd.get("tundaan_kaki_terburuk_s"),
        "kaki_terburuk": kd.get("kaki_terburuk"),
        "rasio_tundaan_kaki": kd.get("rasio_tundaan_kaki"),
    })
    for kaki in KAKI:
        v = pk.get(kaki) or {}
        baris[f"kaki_{kaki}_tundaan_rata_s"] = v.get("tundaan_rata_s")
        baris[f"kaki_{kaki}_tunggu_p95_s"] = v.get("tunggu_p95_s")
        baris[f"kaki_{kaki}_kendaraan_dinilai"] = v.get("kendaraan_dinilai")
        baris[f"kaki_{kaki}_merah_terlama_s"] = v.get("merah_terlama_teramati_s")
        baris[f"kaki_{kaki}_antrean_terpanjang_m"] = v.get("antrean_terpanjang_m", antrean_lama.get(kaki))
    return baris


def agregasi_per_sel(baris_run: Sequence[Mapping]) -> list[dict]:
    """Satu baris per sel: rata-rata, simpangan baku, selang 95% antar-seed untuk METRIK_SEL + ringkasan cek."""
    kelompok: dict[str, list[Mapping]] = {}
    for b in baris_run:
        kelompok.setdefault(b["id_sel"], []).append(b)
    hasil = []
    for ids, isi in kelompok.items():
        isi = sorted(isi, key=lambda b: b["seed"])
        baris = {"id_sel": ids, "varian": isi[0].get("varian")}
        baris.update({k: isi[0].get(k) for k in NAMA_KOLOM_SEL})
        baris["n_seed"] = len(isi)
        baris["seed"] = ";".join(str(b["seed"]) for b in isi)
        for m in METRIK_SEL:
            st = selang_95([b.get(m) for b in isi])
            for akhiran in ("rata", "sb", "ci95", "bawah", "atas"):
                baris[f"{m}_{akhiran}"] = st[akhiran]
        baris["teleport_total"] = sum(int(b.get("teleport") or 0) for b in isi)
        baris["tabrakan_rata"] = sum(int(b.get("tabrakan") or 0) for b in isi) / len(isi)
        baris["kekekalan_selisih_maks_abs"] = max(abs(int(b.get("kekekalan_selisih") or 0)) for b in isi)
        baris["pindah_hijau_maks_rata"] = sum(int(b.get("pindah_hijau_maks") or 0) for b in isi) / len(isi)
        baris["detik_nyata_rata"] = sum(float(b.get("detik_nyata") or 0) for b in isi) / len(isi)
        baris["los_hcm_acuan"] = los_hcm_acuan(baris["tundaan_rata_s_rata"])
        for m in METRIK_SEL_KEADILAN:
            st = selang_95([_ke_angka(b.get(m)) for b in isi])
            for akhiran in ("rata", "sb", "ci95", "bawah", "atas"):
                baris[f"{m}_{akhiran}"] = st[akhiran]
        hitung: dict[str, int] = {}
        for b in isi:
            if b.get("kaki_terburuk"):
                hitung[b["kaki_terburuk"]] = hitung.get(b["kaki_terburuk"], 0) + 1
        baris["kaki_terburuk_sebaran"] = ";".join(
            f"{k}:{n}" for k, n in sorted(hitung.items(), key=lambda x: (-x[1], KAKI.index(x[0]))))
        for kaki in KAKI:
            for nama in ("tundaan_rata_s", "tunggu_p95_s", "antrean_terpanjang_m"):
                kol = f"kaki_{kaki}_{nama}"
                baris[f"{kol}_rata"] = selang_95([_ke_angka(b.get(kol)) for b in isi])["rata"]
            merah = [x for x in (_ke_angka(b.get(f"kaki_{kaki}_merah_terlama_s")) for b in isi) if x is not None]
            baris[f"kaki_{kaki}_merah_terlama_s_maks"] = max(merah) if merah else None
        hasil.append(baris)
    return hasil


# ================================================================= banding berpasangan terhadap waktu tetap
PEMBANDING = "waktu_tetap"
# Pasangan: kunci skenario sama + seed sama. Dimensi sensor (zona, galat) dan parameter algoritma tidak ikut kunci,
# karena waktu tetap tidak membaca sensor: run waktu tetap dengan zona/galat apa pun sama persis (seed galat terpisah).
KUNCI_PASANGAN = ("permintaan", "belok_kiri", "skema", "komposisi")
# metrik -> (lebih besar lebih baik?, peran)
METRIK_BANDING = {
    "tundaan_rata_s": (False, "utama"),
    "tunggu_p95_s": (False, "pendukung"),
    "antrean_terpanjang_m": (False, "pendukung"),
    "lolos_per_jam": (True, "pendukung"),
    "tundaan_kaki_terburuk_s": (False, "keadilan"),
}
KESIMPULAN = ("lebih baik", "lebih buruk", "tidak beda nyata", "belum bisa dinilai (n<2)",
              "belum bisa dinilai (data kosong)", "tanpa pembanding")


def kesimpulan_banding(st: Mapping, lebih_besar_baik: bool) -> str:
    """Dari selang_95 selisih berpasangan (algoritma - pembanding)."""
    if st["n"] == 0:
        return "belum bisa dinilai (data kosong)"
    if st["n"] < 2:
        return "belum bisa dinilai (n<2)"
    if st["bawah"] <= 0.0 <= st["atas"]:
        return "tidak beda nyata"
    return "lebih baik" if (st["rata"] > 0) == lebih_besar_baik else "lebih buruk"


def persen_perbaikan(rata_alg: float | None, rata_pemb: float | None, lebih_besar_baik: bool) -> float | None:
    """% perbaikan terhadap pembanding; positif = lebih baik (tundaan turun / lolos per jam naik)."""
    if rata_alg is None or rata_pemb is None or rata_pemb == 0:
        return None
    beda = (rata_alg - rata_pemb) if lebih_besar_baik else (rata_pemb - rata_alg)
    return 100.0 * beda / abs(rata_pemb)


def _kunci_pasangan(b: Mapping) -> tuple:
    return tuple(str(b.get(k)) for k in KUNCI_PASANGAN)


def banding_waktu_tetap(baris_run: Sequence[Mapping], pembanding_luar: Sequence[Mapping] = (),
                        pembanding: str = PEMBANDING) -> list[dict]:
    """Perbandingan berpasangan tiap sel algoritma lain terhadap sel waktu tetap dengan kunci skenario sama.

    baris_run: baris per_run (dari baris_per_run atau dibaca dari per_run.csv). pembanding_luar: baris dari folder lain
    (hanya baris `pembanding` yang dipakai; boleh berisi 'sumber_pembanding'). Satu baris per sel x sel pembanding x
    metrik; selisih = algoritma - pembanding per seed, selang 95% t (df = n - 1) dari selisih itu.
    """
    def _seed(b):
        return int(float(b["seed"]))

    kumpulan: dict[tuple, dict[str, dict]] = {}  # kunci -> id_sel pembanding -> {"sumber", "seed": {seed: baris}}
    id_sendiri = set()
    for sumber, daftar in (("", baris_run), (None, pembanding_luar)):
        for b in daftar:
            if b.get("algoritma") != pembanding:
                continue
            if sumber == "":
                id_sendiri.add(b.get("id_run"))
            elif b.get("id_run") in id_sendiri:
                continue  # run yang sama sudah ada di folder ini
            sb = sumber if sumber is not None else str(b.get("sumber_pembanding") or "")
            sel = kumpulan.setdefault(_kunci_pasangan(b), {}).setdefault(
                b["id_sel"], {"sumber": sb, "wt": b.get("wt_kejenuhan"), "seed": {}})
            sel["seed"].setdefault(_seed(b), b)

    sel_alg: dict[str, list[Mapping]] = {}
    for b in baris_run:
        if b.get("algoritma") != pembanding:
            sel_alg.setdefault(b["id_sel"], []).append(b)

    hasil = []
    for ids in sorted(sel_alg):
        isi = sorted(sel_alg[ids], key=_seed)
        dasar = {"id_sel": ids, "varian": isi[0].get("varian") or label_varian(isi[0]),
                 **{k: isi[0].get(k) for k in NAMA_KOLOM_SEL}}
        calon = kumpulan.get(_kunci_pasangan(isi[0]), {})
        daftar_pemb = [(idp, calon[idp]) for idp in sorted(calon)] or [(None, None)]
        for idp, pemb in daftar_pemb:
            per_seed_alg = {_seed(b): b for b in isi}
            seed_sama = sorted(set(per_seed_alg) & set(pemb["seed"])) if pemb else []
            for metrik, (besar_baik, peran) in METRIK_BANDING.items():
                pasangan = []
                for s in seed_sama:
                    a, w = _ke_angka(per_seed_alg[s].get(metrik)), _ke_angka(pemb["seed"][s].get(metrik))
                    if a is not None and w is not None:
                        pasangan.append((s, a, w))
                st = selang_95([a - w for _, a, w in pasangan])
                rata_alg = sum(a for _, a, _ in pasangan) / len(pasangan) if pasangan else None
                rata_pemb = sum(w for _, _, w in pasangan) / len(pasangan) if pasangan else None
                if not seed_sama:
                    kesimpulan = "tanpa pembanding"
                    rata_alg = selang_95([_ke_angka(b.get(metrik)) for b in isi])["rata"]
                else:
                    kesimpulan = kesimpulan_banding(st, besar_baik)
                hasil.append({
                    **dasar,
                    "id_sel_pembanding": idp,
                    "wt_kejenuhan_pembanding": pemb["wt"] if pemb else None,
                    "sumber_pembanding": pemb["sumber"] if pemb else None,
                    "metrik": metrik,
                    "peran": peran,
                    "arah": "lebih besar lebih baik" if besar_baik else "lebih kecil lebih baik",
                    "n_pasangan": len(pasangan),
                    "seed_pasangan": ";".join(str(s) for s, _, _ in pasangan),
                    "rata_algoritma": rata_alg,
                    "rata_waktu_tetap": rata_pemb,
                    "selisih_rata": st["rata"],
                    "selisih_sb": st["sb"],
                    "selisih_ci95": st["ci95"],
                    "selisih_bawah": st["bawah"],
                    "selisih_atas": st["atas"],
                    "perbaikan_persen": persen_perbaikan(rata_alg, rata_pemb, besar_baik),
                    "kesimpulan": kesimpulan,
                })
    return hasil


def tulis_csv(path: Path, baris: Sequence[Mapping]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if not baris:
        path.write_text("", encoding="utf-8")
        return
    kolom = list(baris[0].keys())
    for b in baris[1:]:
        for k in b:
            if k not in kolom:
                kolom.append(k)
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=kolom)
        w.writeheader()
        for b in baris:
            w.writerow({k: _angka(b.get(k)) for k in kolom})


def baca_baris_run(folder: Path) -> list[dict]:
    """Baris per_run dari semua runs/*.json yang utuh (urut id_sel, seed)."""
    baris = []
    for p in sorted(folder_runs(folder).glob("*.json")):
        try:
            isi = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(isi, dict) and "metrik" in isi and "sel" in isi:
            baris.append(baris_per_run(isi))
    baris.sort(key=lambda b: (b["id_sel"], b["seed"]))
    return baris


def baca_pembanding_luar(folder: Path, folder_lain: Sequence[Path]) -> list[dict]:
    """Baris waktu tetap dari folder eksperimen lain; ditolak bila akhir/pemanasan berbeda dengan folder ini."""
    def _info(f: Path) -> dict:
        p = Path(f) / "matriks.json"
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}

    sini = _info(folder)
    hasil = []
    for f in folder_lain:
        f = Path(f)
        if not folder_runs(f).is_dir():
            raise ValueError(f"folder pembanding {f} tidak punya runs/")
        lain = _info(f)
        for k in ("akhir_s", "pemanasan_s"):
            if sini.get(k) != lain.get(k):
                raise ValueError(f"{f}: {k} {lain.get(k)} != {sini.get(k)} di {folder}; tidak bisa dipasangkan")
        hasil.extend({**b, "sumber_pembanding": f.name} for b in baca_baris_run(f) if b["algoritma"] == PEMBANDING)
    return hasil


def tulis_ringkasan(folder: Path, pembanding_dari: Sequence[Path] = ()) -> tuple[int, int]:
    """Bangun ulang per_run.csv, per_sel.csv, banding_waktu_tetap.csv dari semua runs/*.json.

    pembanding_dari: folder eksperimen lain yang run waktu tetapnya boleh dipakai sebagai pasangan.
    Kembalikan (jumlah run, jumlah sel).
    """
    folder = Path(folder)
    baris = baca_baris_run(folder)
    sel = agregasi_per_sel(baris)
    tulis_csv(folder / "per_run.csv", baris)
    tulis_csv(folder / "per_sel.csv", sel)
    tulis_csv(folder / "banding_waktu_tetap.csv",
              banding_waktu_tetap(baris, baca_pembanding_luar(folder, pembanding_dari)))
    return len(baris), len(sel)


def cetak_ringkas_banding(folder: Path) -> None:
    """Ringkasan pendek banding_waktu_tetap.csv (metrik utama saja) ke konsol."""
    p = Path(folder) / "banding_waktu_tetap.csv"
    if not p.exists() or not p.stat().st_size:
        print("  banding_waktu_tetap.csv: kosong (tidak ada algoritma selain waktu tetap)")
        return
    with open(p, encoding="utf-8") as f:
        isi = [b for b in csv.DictReader(f) if b["metrik"] == "tundaan_rata_s"]
    print(f"  banding tundaan rata-rata terhadap waktu tetap ({len(isi)} sel; positif = lebih baik):")
    for b in isi[:40]:
        persen = f"{float(b['perbaikan_persen']):+.1f} %" if b["perbaikan_persen"] else "-"
        print(f"    {b['id_sel']:42s} {persen:>9s}  n={b['n_pasangan']}  {b['kesimpulan']}"
              + (f"  [{b['varian']}]" if b.get("varian") else ""))
    if len(isi) > 40:
        print(f"    ... {len(isi) - 40} sel lain di {p}")


def perkiraan_detik(runs: Sequence[Run], proses: int = 1) -> tuple[float, float]:
    """(detik berurutan, detik dinding dengan N proses) dari PERKIRAAN_DETIK."""
    urut = sum(PERKIRAAN_DETIK.get(r.sel.permintaan, 60.0) for r in runs)
    if proses <= 1:
        return urut, urut
    return urut, urut / proses * FAKTOR_PARALEL


# ================================================================= bagian SUMO
def kerjakan(tugas: Mapping) -> dict:
    """Satu run (dipanggil di proses pekerja). Tidak melempar galat: kembalikan status."""
    t0 = time.perf_counter()
    idr = tugas["id_run"]
    try:
        from pembungkus import algoritma_dari_modul, jalankan

        sel = normalkan(Sel(**tugas["sel"]))
        seed = int(tugas["seed"])
        folder = Path(tugas["folder"])
        modul = ALGORITMA[sel.algoritma]
        dasar = algoritma_dari_modul(modul, param_algoritma(sel), sel.algoritma)
        pelacak = Pelacak(dasar.putuskan, tugas["pemanasan"])
        alg = replace(dasar, putuskan=pelacak)
        hasil = jalankan(
            alg, Path(tugas["rute"]), idr, varian=sel.belok_kiri, akhir=tugas["akhir"], pemanasan=tugas["pemanasan"],
            seed_sumo=seed, jenis_zona=sel.zona, galat=model_galat(sel, seed), folder_hasil=folder_runs(folder),
            label_traci=f"pelari_{os.getpid()}", fase_log=tugas["fase_log"], tulis_json=False,
            opsi_isi=opsi_isi(sel),
        )
        hasil["sel"] = asdict(sel)
        hasil["pelari"] = {
            "id_run": idr, "id_sel": id_sel(sel), "seed": seed, "pid": os.getpid(),
            "selesai": time.strftime("%Y-%m-%d %H:%M:%S"), **pelacak.ringkas(hasil["kekekalan"]["t_akhir"]),
        }
        tulis_json_atomik(path_json_run(folder, idr), hasil)
        return {"id_run": idr, "status": "selesai", "detik": hasil["detik_nyata"],
                "detik_total": round(time.perf_counter() - t0, 1)}
    except Exception as e:  # noqa: BLE001 - satu run gagal tidak menghentikan matriks
        return {"id_run": idr, "status": "gagal", "galat": f"{type(e).__name__}: {e}",
                "detik_total": round(time.perf_counter() - t0, 1)}


def _tugas(r: Run, folder: Path, akhir: float, pemanasan: float, fase_log: str) -> dict:
    s = r.sel
    return {"id_run": r.id, "sel": asdict(s), "seed": r.seed, "folder": str(folder), "akhir": akhir,
            "pemanasan": pemanasan, "fase_log": fase_log,
            "rute": str(path_rute(s.permintaan, s.skema, s.komposisi, r.seed))}


def jalankan_matriks(runs: Sequence[Run], folder: Path, proses: int, akhir: float, pemanasan: float,
                     fase_log: str) -> list[dict]:
    tugas = [_tugas(r, folder, akhir, pemanasan, fase_log) for r in runs]
    hasil: list[dict] = []
    n = len(tugas)

    def lapor(h: dict) -> None:
        hasil.append(h)
        teks = f"{h['detik']} s" if h["status"] == "selesai" else f"GAGAL {h['galat']}"
        print(f"[{len(hasil)}/{n}] {h['id_run']}: {teks}", flush=True)
        if h["status"] == "gagal":
            p = Path(folder) / "gagal.csv"
            baru = not p.exists()
            with open(p, "a", newline="", encoding="utf-8") as f:
                w = csv.writer(f)
                if baru:
                    w.writerow(["waktu", "id_run", "galat"])
                w.writerow([time.strftime("%Y-%m-%d %H:%M:%S"), h["id_run"], h["galat"]])

    if proses <= 1:
        for t in tugas:
            lapor(kerjakan(t))
        return hasil
    from concurrent.futures import ProcessPoolExecutor, as_completed

    with ProcessPoolExecutor(max_workers=proses) as ex:
        masa = [ex.submit(kerjakan, t) for t in tugas]
        try:
            for f in as_completed(masa):
                lapor(f.result())
        except KeyboardInterrupt:
            print("dihentikan; run yang selesai tersimpan, jalankan ulang perintah yang sama untuk melanjutkan")
            ex.shutdown(wait=False, cancel_futures=True)
            raise
    return hasil


def _cetak_kering(nama: str, info: Mapping, runs: Sequence[Run], belum: Sequence[Run], proses: int,
                  n_rute: int, n_rute_baru: int) -> None:
    sel: dict[str, list[int]] = {}
    label: dict[str, str] = {}
    for r in runs:
        sel.setdefault(id_sel(r.sel), []).append(r.seed)
        label[id_sel(r.sel)] = label_varian(asdict(r.sel))
    urut, dinding = perkiraan_detik(belum, proses)
    print(f"eksperimen {nama}: {info.get('keterangan', '')}")
    print(f"  seed {info['jenis_seed']}; {len(sel)} sel, {len(runs)} run; selesai {len(runs) - len(belum)}, "
          f"sisa {len(belum)}; rute {n_rute} (perlu dibuat {n_rute_baru})")
    print(f"  perkiraan sisa: {urut / 3600:.2f} jam berurutan, {dinding / 3600:.2f} jam dengan {proses} proses "
          f"(dari PERKIRAAN_DETIK, kasar)")
    hitung: dict[tuple[str, str], int] = {}
    for r in runs:
        hitung[(r.sel.algoritma, r.sel.permintaan)] = hitung.get((r.sel.algoritma, r.sel.permintaan), 0) + 1
    perm = sorted({p for _, p in hitung})
    print("  run per algoritma x permintaan: " + ", ".join(perm))
    for a in sorted({a for a, _ in hitung}):
        print(f"    {a:13s} " + " ".join(f"{hitung.get((a, p), 0):5d}" for p in perm))
    if len(sel) <= 40:
        for ids, seeds in sel.items():
            print(f"    {ids}  seed {','.join(map(str, seeds)) if len(seeds) <= 3 else f'{seeds[0]}..{seeds[-1]}'}"
                  f" ({len(seeds)})  [{label[ids]}]")


def main(argv: Sequence[str] | None = None) -> None:
    p = argparse.ArgumentParser(description="Pelari eksperimen lampu (matriks algoritma x permintaan x varian x galat x seed)")
    sumber = p.add_mutually_exclusive_group()
    sumber.add_argument("--preset", choices=sorted(PRESET))
    sumber.add_argument("--konfig", type=Path, help="berkas YAML/JSON {nama?, keterangan?, blok: [...], bawaan_blok?}")
    p.add_argument("--nama", default=None, help="nama eksperimen = folder sumo/hasil/<nama> (bawaan: nama preset)")
    p.add_argument("--seed", default=None, help="ganti seed semua blok, mis. 0-9 atau 100-104")
    p.add_argument("--atur", action="append", default=[], help="timpa dimensi di semua sel, mis. wt_kejenuhan=0.9")
    p.add_argument("--bawaan", action="append", default=[],
                   help="ganti nilai bawaan dimensi, tetapi kalah dari nilai yang ditulis di blok preset/konfig "
                        "(mis. --bawaan satuan=isi_persen di A_varian: blok PCU tetap PCU)")
    p.add_argument("--proses", type=int, default=4, help="jumlah proses SUMO paralel (bawaan 4)")
    p.add_argument("--kering", action="store_true", help="hanya cetak ringkasan matriks, tanpa menjalankan SUMO")
    p.add_argument("--batas", type=int, default=None, help="jalankan paling banyak N run yang belum selesai")
    p.add_argument("--fase-log", choices=("gz", "csv", "tidak"), default="gz")
    p.add_argument("--akhir", type=float, default=AKHIR)
    p.add_argument("--pemanasan", type=float, default=PEMANASAN)
    p.add_argument("--izinkan-campur-seed", action="store_true")
    p.add_argument("--ringkas-saja", action="store_true",
                   help="tanpa SUMO: bangun ulang per_run.csv, per_sel.csv, banding_waktu_tetap.csv dari runs/*.json "
                        "folder --nama (atau nama preset)")
    p.add_argument("--pembanding-dari", action="append", default=[], metavar="NAMA",
                   help="dengan --ringkas-saja: pakai juga run waktu tetap dari sumo/hasil/<NAMA> sebagai pasangan")
    a = p.parse_args(argv)

    if a.ringkas_saja:
        nama = a.nama or a.preset or (a.konfig.stem if a.konfig else None)
        if not nama:
            raise ValueError("--ringkas-saja butuh --nama <folder di sumo/hasil>")
        folder = FOLDER_HASIL / nama
        if not folder_runs(folder).is_dir():
            raise ValueError(f"{folder} tidak punya runs/")
        n_run, n_sel = tulis_ringkasan(folder, [FOLDER_HASIL / n for n in a.pembanding_dari])
        print(f"{nama}: per_run.csv {n_run} baris, per_sel.csv {n_sel} sel, banding_waktu_tetap.csv di {folder}")
        cetak_ringkas_banding(folder)
        return
    if a.pembanding_dari:
        raise ValueError("--pembanding-dari hanya bersama --ringkas-saja")
    if not (a.preset or a.konfig):
        raise ValueError("pilih --preset atau --konfig (atau --ringkas-saja --nama <folder>)")
    if a.preset:
        definisi = PRESET[a.preset]
        nama = a.nama or a.preset
    else:
        definisi = baca_konfig(a.konfig)
        nama = a.nama or definisi.get("nama") or a.konfig.stem
    seed_ganti = urai_seed(a.seed) if a.seed else None
    runs = bentuk_matriks(definisi, seed_ganti, urai_atur(a.atur), urai_atur(a.bawaan))
    jenis = periksa_seed({r.seed for r in runs}, a.izinkan_campur_seed)
    folder = FOLDER_HASIL / nama
    info = {"nama": nama, "preset": a.preset, "konfig": str(a.konfig) if a.konfig else None,
            "keterangan": definisi.get("keterangan", ""), "definisi": definisi, "seed_ganti": seed_ganti,
            "atur": urai_atur(a.atur), "bawaan": urai_atur(a.bawaan), "jenis_seed": jenis, "akhir_s": a.akhir,
            "pemanasan_s": a.pemanasan}
    periksa_folder(folder, info, a.izinkan_campur_seed)
    belum, _ = daftar_tugas(runs, folder)
    if a.kering:
        n_rute, n_baru = siapkan_rute(runs, tulis=False)
        _cetak_kering(nama, info, runs, belum, a.proses, n_rute, n_baru)
        return
    n_sudah = len(runs) - len(belum)
    if a.batas is not None:
        belum = belum[: a.batas]
    t0 = time.perf_counter()
    n_rute, n_baru = siapkan_rute(belum)
    print(f"{nama}: {len(runs)} run, {n_sudah} sudah selesai, "
          f"menjalankan {len(belum)} dengan {a.proses} proses; rute dibuat {n_baru}", flush=True)
    folder.mkdir(parents=True, exist_ok=True)
    info["run"] = [r.id for r in runs]
    tulis_json_atomik(folder / "matriks.json", info)
    hasil = jalankan_matriks(belum, folder, a.proses, a.akhir, a.pemanasan, a.fase_log)
    n_run, n_sel = tulis_ringkasan(folder)
    gagal = sum(1 for h in hasil if h["status"] == "gagal")
    print(f"selesai {len(hasil) - gagal}, gagal {gagal}, lama dinding {time.perf_counter() - t0:.0f} s; "
          f"per_run.csv {n_run} baris, per_sel.csv {n_sel} sel, banding_waktu_tetap.csv di {folder}")
    cetak_ringkas_banding(folder)


if __name__ == "__main__":
    try:
        main()
    except ValueError as galat:
        print(f"galat: {galat}", file=sys.stderr)
        sys.exit(2)
