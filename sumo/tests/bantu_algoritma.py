"""Pembantu tes algoritma: pembuat bacaan sintetis dan simulator pembungkus mini (tanpa SUMO).

Simulator mini meniru pembungkus seperlunya: urutan tetap U -> T -> S -> B, panggilan tiap 5 s mulai hijau min,
hijau maks memaksa pindah, kuning + semua-merah 5 s. Bukan pengganti sumo/pembungkus.py.
"""
from __future__ import annotations

from tipe import KAKI, BacaanKaki, BacaanSimpang


def _per_kaki(nilai, bawaan):
    if nilai is None:
        return {k: bawaan for k in KAKI}
    if isinstance(nilai, dict):
        return {k: nilai.get(k, bawaan) for k in KAKI}
    return dict(zip(KAKI, nilai))


def bacaan(waktu, fase, lama, persen=None, meter=None, pcu=None, celah=None, tahap="hijau", urutan_kaki=KAKI,
           isi=None):
    """BacaanSimpang sintetis. Nilai per kaki boleh tuple urutan KAKI atau dict; `urutan_kaki` mengatur urutan dict.

    isi = isi zona % (K23 c); bawaan 0 (seperti bacaan lama tanpa field ini)."""
    p = _per_kaki(persen, 0.0)
    m = _per_kaki(meter, None)
    q = _per_kaki(pcu, None)
    c = _per_kaki(celah, 99.0)
    z = _per_kaki(isi, 0.0)
    kaki = {}
    for n in urutan_kaki:
        kaki[n] = BacaanKaki(
            nama=n,
            antrean_persen=float(p[n]),
            antrean_meter=float(m[n]) if m[n] is not None else float(p[n]) * 2.0,  # zona 200 m (contoh)
            antrean_pcu=float(q[n]) if q[n] is not None else float(p[n]) / 10.0,
            keluar_langkah=0,
            keluar_total=0,
            kedatangan_per_menit=0.0,
            celah_s=float(c[n]),
            lama_merah_s=0.0,
            isi_zona_persen=float(z[n]),
            isi_zona_meter=float(z[n]) * 2.0,
        )
    return BacaanSimpang(waktu=float(waktu), kaki=kaki, fase_hijau=fase, tahap=tahap, lama_tahap_s=float(lama))


def simulasikan(modul, param, keadaan, fungsi_bacaan, durasi, hijau_min=10.0, hijau_maks=60.0, langkah=5.0,
                antar_fase=5.0, urutan_kaki=KAKI):
    """Jalankan algoritma pada simulator mini.

    fungsi_bacaan(t, fase, lama) -> dict kwargs untuk `bacaan` (persen/meter/pcu/celah).
    Kembalikan daftar fase: dict(fase, mulai, hijau, mode per panggilan, alasan terakhir) dan keadaan akhir.
    """
    log = []
    t = 0.0
    fase = 0
    while t < durasi:
        mulai = t
        lama = hijau_min
        mode = []
        while True:
            b = bacaan(mulai + lama, fase, lama, urutan_kaki=urutan_kaki, **fungsi_bacaan(mulai + lama, fase, lama))
            aksi, keadaan = modul.putuskan(b, keadaan, param)
            mode.append(getattr(keadaan, "mode", None))
            if aksi.pindah or lama >= hijau_maks:
                break
            lama += langkah
        log.append({"fase": fase, "mulai": mulai, "hijau": lama, "mode": mode, "alasan": aksi.alasan})
        t = mulai + lama + antar_fase
        fase = (fase + 1) % len(KAKI)
    return log, keadaan
