"""Pembantu bersama algoritma lampu (fungsi murni)."""
from __future__ import annotations

from tipe import KAKI, BacaanKaki, BacaanSimpang

# 'isi_persen' (K23 c): isi zona oleh semua kendaraan (berhenti maupun bergerak), % zona.
SATUAN = ("persen", "meter", "pcu", "isi_persen")


def periksa_bacaan(bacaan: BacaanSimpang) -> int:
    """Pastikan kontrak dipenuhi (tahap hijau, indeks fase sah). Kembalikan indeks fase hijau."""
    if bacaan.tahap != "hijau":
        raise ValueError(f"putuskan hanya dipanggil saat tahap hijau, bukan {bacaan.tahap!r}")
    i = bacaan.fase_hijau
    if not 0 <= i < len(KAKI):
        raise ValueError(f"fase_hijau {i} di luar 0..{len(KAKI) - 1}")
    return i


def kaki_hijau(bacaan: BacaanSimpang) -> BacaanKaki:
    return bacaan.kaki[KAKI[periksa_bacaan(bacaan)]]


def antrean(bk: BacaanKaki, satuan: str) -> float:
    """Antrean satu kaki dalam satuan 'persen' (% zona), 'meter', 'pcu' (berbobot PCU, varian K10), atau
    'isi_persen' (isi zona oleh semua kendaraan, berhenti maupun bergerak, % zona; varian K23 c)."""
    if satuan == "persen":
        return float(bk.antrean_persen)
    if satuan == "isi_persen":
        return float(bk.isi_zona_persen)
    if satuan == "meter":
        return float(bk.antrean_meter)
    if satuan == "pcu":
        return float(bk.antrean_pcu)
    raise ValueError(f"satuan tidak dikenal: {satuan!r} (pilih {SATUAN})")
