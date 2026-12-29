"""Waktu tetap: rencana Webster, satu rencana (permintaan sedang) dipakai di semua tingkat permintaan.

Rumus dari `buat_permintaan.rencana_webster` (dipakai ulang, tidak diduplikasi): C0 = (1,5 L + 5) / (1 - Y), hijau
efektif C0 - L dibagi sebanding y kaki, dipotong ke hijau min/maks. Karena `putuskan` hanya dipanggil tiap 5 s, hijau
rencana dibulatkan ke kelipatan 5 s terdekat (setengah dibulatkan ke atas); hijau sebelum pembulatan dan selisihnya
disimpan di `Param` agar bisa dicatat.

`putuskan` memberi pindah=True begitu lama hijau fase berjalan >= hijau rencana fase itu. Bila jadwal panggilan
pembungkus tidak sejajar dengan awal hijau, hijau nyata = keputusan pertama yang >= rencana (paling lama +5 s).
Tanpa keadaan (keadaan = None): fase dan lama hijau sudah ada di bacaan, jadi tidak ada yang perlu diingat.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Mapping

import buat_permintaan as bp
from tipe import KAKI, Aksi, BacaanSimpang

from ._umum import periksa_bacaan

HIJAU_MIN = 10.0  # K9
HIJAU_MAKS = 60.0  # K9
LANGKAH_KEPUTUSAN = 5.0  # K9, keputusan tiap 5 s
# ASUMSI: "permintaan sedang" = derajat kejenuhan 0,75 (tengah dari 0,5 / 0,75 / 0,9 / 1,05, K15). Perlu dikonfirmasi.
KEJENUHAN_SEDANG = 0.75

_TOLERANSI = 1e-9


@dataclass(frozen=True)
class Param:
    hijau_s: tuple  # hijau rencana per fase (urutan KAKI), kelipatan langkah_s
    hijau_mentah_s: tuple = ()  # hijau Webster sebelum pembulatan (setelah potong min/maks)
    siklus_s: float = 0.0  # jumlah hijau dibulatkan + L
    siklus_webster_s: float = 0.0  # C0 Webster sebelum potong/pembulatan
    Y: float = 0.0
    L: float = 0.0
    langkah_s: float = LANGKAH_KEPUTUSAN
    sumber: str = ""  # keterangan asal rencana

    def __post_init__(self):
        if len(self.hijau_s) != len(KAKI):
            raise ValueError(f"hijau_s harus {len(KAKI)} nilai (urutan {KAKI})")
        if any(g <= 0 for g in self.hijau_s):
            raise ValueError("hijau rencana harus > 0")

    @property
    def pembulatan_s(self) -> tuple:
        """Selisih hijau dibulatkan - hijau mentah per fase (positif = lebih lama dari Webster)."""
        if not self.hijau_mentah_s:
            return tuple(0.0 for _ in self.hijau_s)
        return tuple(g - m for g, m in zip(self.hijau_s, self.hijau_mentah_s))


def bulatkan(nilai: float, langkah: float = LANGKAH_KEPUTUSAN) -> float:
    """Bulatkan ke kelipatan `langkah` terdekat; tepat setengah dibulatkan ke atas (tidak memakai round() bankir)."""
    if langkah <= 0:
        raise ValueError("langkah harus > 0")
    return math.floor(nilai / langkah + 0.5) * langkah


def rencana_dari_y(
    y: Mapping[str, float],
    hijau_min: float = HIJAU_MIN,
    hijau_maks: float = HIJAU_MAKS,
    langkah: float = LANGKAH_KEPUTUSAN,
    waktu_hilang_fase: float = bp.WAKTU_HILANG_FASE,
    sumber: str = "",
) -> Param:
    """Rencana dari rasio arus y per kaki (q/s). Memakai bp.rencana_webster dengan s = 1."""
    hilang = [k for k in KAKI if k not in y]
    if hilang:
        raise ValueError(f"y tidak lengkap, kaki hilang: {hilang}")
    y_urut = {k: float(y[k]) for k in KAKI}
    r = bp.rencana_webster(y_urut, 1.0, waktu_hilang_fase, hijau_min, hijau_maks)
    mentah = tuple(r["hijau"][k] for k in KAKI)
    hijau = []
    for g in mentah:
        b = bulatkan(g, langkah)
        if hijau_min is not None:
            b = max(b, hijau_min)
        if hijau_maks is not None:
            b = min(b, hijau_maks)
        hijau.append(b)
    return Param(
        hijau_s=tuple(hijau),
        hijau_mentah_s=mentah,
        siklus_s=sum(hijau) + r["L"],
        siklus_webster_s=r["siklus_webster"],
        Y=r["Y"],
        L=r["L"],
        langkah_s=langkah,
        sumber=sumber or "rencana_dari_y",
    )


def rencana_dari_arus(
    arus: Mapping[str, float],
    arus_jenuh: Mapping[str, float] | float = bp.ARUS_JENUH_KAKI,
    **kw,
) -> Param:
    """Rencana dari arus per kaki (kend/jam) dan arus jenuh (kend/jam, terukur di simulasi)."""
    if isinstance(arus_jenuh, (int, float)):
        arus_jenuh = {k: float(arus_jenuh) for k in KAKI}
    y = {}
    for k in KAKI:
        if arus_jenuh[k] <= 0:
            raise ValueError("arus jenuh harus > 0")
        y[k] = float(arus[k]) / float(arus_jenuh[k])
    kw.setdefault("sumber", "rencana_dari_arus")
    return rencana_dari_y(y, **kw)


def rencana_dari_kejenuhan(
    kejenuhan: float = KEJENUHAN_SEDANG,
    skema: str = "simetris",
    arus_jenuh: float = bp.ARUS_JENUH_KAKI,
    **kw,
) -> Param:
    """Rencana untuk derajat kejenuhan X dan skema kaki (K8, K15), memakai definisi X di buat_permintaan."""
    arus = bp.arus_dari_kejenuhan(kejenuhan, arus_jenuh, bp.bobot_skema(skema))
    kw.setdefault("sumber", f"Webster X={kejenuhan:g}, skema={skema}, s={arus_jenuh:g} kend/jam")
    return rencana_dari_arus(arus, arus_jenuh, **kw)


def param_awal(skema: str = "simetris") -> Param:
    """Rencana bawaan: permintaan sedang (KEJENUHAN_SEDANG, asumsi) untuk skema yang dipakai."""
    return rencana_dari_kejenuhan(KEJENUHAN_SEDANG, skema)


def keadaan_awal(param: Param | None = None):
    return None


def putuskan(bacaan: BacaanSimpang, keadaan, param: Param):
    i = periksa_bacaan(bacaan)
    rencana = param.hijau_s[i]
    lama = bacaan.lama_tahap_s
    if lama >= rencana - _TOLERANSI:
        return Aksi(True, f"waktu tetap: hijau {KAKI[i]} {lama:g} s >= rencana {rencana:g} s"), keadaan
    return Aksi(False, f"waktu tetap: hijau {KAKI[i]} {lama:g} s < rencana {rencana:g} s"), keadaan
