"""Kontrak data antara sensor (sumo/sensor.py), pembungkus TraCI, dan algoritma lampu.

Algoritma memakai kontrak:
    putuskan(bacaan: BacaanSimpang, keadaan, param) -> (Aksi, keadaan_baru)
Fungsi murni, dipanggil pembungkus tiap 5 detik hanya saat tahap == "hijau" dan lama hijau >= hijau min.
Penegakan hijau min/maks, kuning, semua-merah, dan merah terlama dilakukan pembungkus (sama untuk semua algoritma, K9).
"""

from __future__ import annotations

from dataclasses import dataclass

# Urutan fase bergiliran Utara -> Timur -> Selatan -> Barat; fase hijau ke-i = kaki ke-i.
KAKI = ("U", "T", "S", "B")


@dataclass(frozen=True)
class BacaanKaki:
    """Bacaan satu kaki simpang pada satu saat (setelah galat sensor bila ada)."""

    nama: str
    antrean_persen: float  # 0-100, % panjang zona detektor (setelah galat sensor)
    antrean_meter: float
    antrean_pcu: float  # antrean berbobot PCU (varian K10; bobot dari asset/kelas.yaml, placeholder)
    keluar_langkah: int  # kendaraan melintasi E1 garis henti pada langkah terakhir
    keluar_total: int
    kedatangan_per_menit: float  # = perubahan antrean + keluar (K), batas bawah bila antrean mentok
    celah_s: float  # detik sejak kendaraan terakhir melintasi E1 (untuk teraktuasi)
    lama_merah_s: float  # sudah berapa detik kaki ini merah (0 bila hijau)
    # Ditambah 16 Nov 2026 (K23 c), di akhir dengan nilai bawaan agar kode/tes lama tetap jalan:
    # isi zona = jarak garis henti ke ujung belakang kendaraan terjauh dalam rantai SEMUA kendaraan (berhenti maupun
    # bergerak) mulai dari garis henti, celah <= 10 m; mentok di panjang zona. Galat sensor diperlakukan sama seperti
    # antrean (derau, pita, mentok; `antrean_dari_deteksi`).
    isi_zona_persen: float = 0.0  # 0-100, % panjang zona
    isi_zona_meter: float = 0.0


@dataclass(frozen=True)
class BacaanSimpang:
    """Bacaan seluruh simpang pada satu saat."""

    waktu: float
    kaki: dict  # nama kaki -> BacaanKaki
    fase_hijau: int  # indeks 0..3 kaki yang sedang/baru hijau
    tahap: str  # "hijau" | "kuning" | "semua_merah"
    lama_tahap_s: float  # lama di tahap ini


@dataclass(frozen=True)
class Aksi:
    """Keputusan algoritma."""

    pindah: bool  # True = akhiri hijau sekarang, lanjut ke fase berikutnya (lewat kuning + semua-merah)
    alasan: str = ""
