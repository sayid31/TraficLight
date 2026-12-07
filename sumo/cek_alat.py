"""Cek alat SUMO: versi Python, impor traci/sumolib/libsumo dari %SUMO_HOME%\\tools."""
import os
import sys

from sumo_umum import siapkan_path_sumo

siapkan_path_sumo()
print("Python", sys.version.split()[0])
print("SUMO_HOME", os.environ.get("SUMO_HOME"))
for nama in ("traci", "sumolib", "libsumo"):
    try:
        modul = __import__(nama)
        print(f"{nama}: bisa diimpor ({getattr(modul, '__file__', '?')})")
    except Exception as galat:  # noqa: BLE001
        print(f"{nama}: GAGAL -> {galat!r}")
