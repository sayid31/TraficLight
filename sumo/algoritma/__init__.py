"""Algoritma lampu sebagai fungsi murni (tanpa TraCI), plan langkah 5.

Kontrak (lihat `sumo/tipe.py`):
    putuskan(bacaan: BacaanSimpang, keadaan, param) -> (Aksi, keadaan_baru)
Dipanggil pembungkus tiap 5 s hanya saat tahap == "hijau" dan hijau sudah >= hijau min. `Aksi.pindah=True` = akhiri
hijau, lanjut ke fase berikutnya dalam urutan tetap U -> T -> S -> B. Hijau min/maks, kuning, semua-merah, dan merah
terlama ditegakkan pembungkus, bukan di sini.

Tiap modul menyediakan: `Param` (dataclass beku), `param_awal(...)`, `keadaan_awal(param)`, `putuskan(...)`.
Semua fungsi deterministik: tanpa acak, tanpa waktu sistem, tanpa efek samping; kaki selalu diiterasi menurut `KAKI`.
"""
from __future__ import annotations

import sys
from pathlib import Path

# Modul sumo/ (tipe, buat_permintaan) diimpor sebagai modul tingkat atas, seperti skrip lain di sumo/.
_FOLDER_SUMO = str(Path(__file__).resolve().parents[1])
if _FOLDER_SUMO not in sys.path:
    sys.path.insert(0, _FOLDER_SUMO)

from . import hibrida, max_pressure, teraktuasi, waktu_tetap  # noqa: E402

ALGORITMA = {
    "waktu_tetap": waktu_tetap,
    "teraktuasi": teraktuasi,
    "max_pressure": max_pressure,
    "hibrida": hibrida,
}
