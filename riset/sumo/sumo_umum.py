"""Fungsi bantu bersama untuk skrip SUMO (lokasi alat dan folder)."""
from __future__ import annotations

import os
import shutil
import sys
from pathlib import Path

FOLDER_SUMO = Path(__file__).resolve().parent
FOLDER_JARINGAN = FOLDER_SUMO / "jaringan"
FOLDER_RUTE = FOLDER_SUMO / "rute"


def siapkan_path_sumo() -> str | None:
    """Tambahkan %SUMO_HOME%\\tools ke sys.path. Kembalikan SUMO_HOME (atau None)."""
    rumah = os.environ.get("SUMO_HOME")
    if rumah:
        alat = os.path.join(rumah, "tools")
        if alat not in sys.path:
            sys.path.append(alat)
    return rumah


def perintah_sumo(
    net: Path,
    rute: Path,
    akhir: float = 4200.0,
    resolusi_lateral: float = 0.8,
    seed: int = 0,
    tambahan: list[str] | None = None,
    gui: bool = False,
    jeda_ms: float = 0.0,
) -> list[str]:
    """Baris perintah SUMO standar proyek: sublane, langkah 1 s, teleport mati.

    gui=True: biner sumo-gui, langsung berjalan (--start), jendela tidak menutup sendiri di akhir
    (--quit-on-end false), jeda antar-langkah `jeda_ms` milidetik (--delay). jeda_ms diabaikan tanpa gui.
    Opsi sumo-gui ini tercantum di docs/userdoc/sumo-gui.html SUMO 1.28 (belum diuji dengan layar oleh worker).
    """
    if jeda_ms < 0:
        raise ValueError("jeda_ms harus >= 0")
    perintah = [
        cari_biner("sumo-gui" if gui else "sumo"),
        "--net-file", str(net),
        "--route-files", str(rute),
        "--end", str(akhir),
        "--step-length", "1",
        "--lateral-resolution", str(resolusi_lateral),
        "--time-to-teleport", "-1",
        "--collision.action", "warn",
        "--seed", str(seed),
        "--no-step-log", "true",
        "--duration-log.disable", "true",
        "--no-warnings", "true",
    ]
    if gui:
        perintah += ["--start", "true", "--quit-on-end", "false", "--delay", f"{float(jeda_ms):g}"]
    if tambahan:
        perintah += tambahan
    return perintah


def cari_biner(nama: str) -> str:
    """Cari biner SUMO (sumo, netconvert, ...) di PATH atau %SUMO_HOME%\\bin."""
    ketemu = shutil.which(nama)
    if ketemu:
        return ketemu
    rumah = os.environ.get("SUMO_HOME")
    if rumah:
        for akhiran in (".exe", ""):
            calon = Path(rumah) / "bin" / f"{nama}{akhiran}"
            if calon.exists():
                return str(calon)
    raise FileNotFoundError(f"biner SUMO '{nama}' tidak ditemukan (atur SUMO_HOME atau PATH)")
