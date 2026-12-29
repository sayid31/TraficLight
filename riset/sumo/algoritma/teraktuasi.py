"""Teraktuasi: setelah hijau min, hijau diperpanjang selama celah antar-kendaraan di E1 kaki hijau < 3 s.

Pindah bila celah >= 3 s. Hijau maks ditegakkan pembungkus. Urutan fase tetap.

Keterbatasan: celah hanya diperiksa saat keputusan (tiap 5 s). `celah_s` = detik sejak kendaraan terakhir melintasi
E1 (dari lapisan sensor). Celah >= 3 s yang terjadi di antara dua keputusan lalu diakhiri kendaraan baru tidak
terlihat, jadi hijau cenderung sedikit lebih panjang daripada pengendali teraktuasi yang memeriksa tiap detik.
Tanpa keadaan (keadaan = None).
"""
from __future__ import annotations

from dataclasses import dataclass

from tipe import KAKI, Aksi, BacaanSimpang

from ._umum import periksa_bacaan

CELAH_MAKS = 3.0  # s, plan


@dataclass(frozen=True)
class Param:
    celah_maks_s: float = CELAH_MAKS

    def __post_init__(self):
        if self.celah_maks_s <= 0:
            raise ValueError("celah_maks_s harus > 0")


def param_awal() -> Param:
    return Param()


def keadaan_awal(param: Param | None = None):
    return None


def putuskan(bacaan: BacaanSimpang, keadaan, param: Param):
    i = periksa_bacaan(bacaan)
    celah = bacaan.kaki[KAKI[i]].celah_s
    if celah < param.celah_maks_s:
        return Aksi(False, f"teraktuasi: celah {KAKI[i]} {celah:g} s < {param.celah_maks_s:g} s, diperpanjang"), keadaan
    return Aksi(True, f"teraktuasi: celah {KAKI[i]} {celah:g} s >= {param.celah_maks_s:g} s"), keadaan
