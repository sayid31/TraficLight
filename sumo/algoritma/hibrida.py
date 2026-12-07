"""Hibrida (K9): mode normal = waktu tetap (Webster), mode macet = Max Pressure urutan tetap.

Max Pressure di dalam hibrida memakai `param.mp` apa adanya (satuan, ambang, K20 `pindah_bila_kosong`, K23
`tahan_bila_mengalir`). Syarat mode di bawah tetap memakai `antrean_persen`, apa pun satuan MP-nya.

Aturan mode (memakai `antrean_persen` dan `bacaan.waktu`, tanpa waktu sistem):
- Masuk macet: antrean >= X (% zona) selama >= jeda_s (120 s) berturut-turut. Bawaan `macet_per_kaki=True`: harus
  kaki yang SAMA yang terus >= X (kaki yang tidak terkuras walau sudah dapat hijau). `False`: cukup antrean terbesar
  (kaki mana saja, boleh berganti) terus >= X.
- Keluar ke normal: semua kaki < Y selama >= jeda_s berturut-turut.
- "Berturut-turut" dinilai dari bacaan yang diterima. Algoritma hanya dipanggil saat hijau >= hijau min, jadi ada
  celah ±15 s tanpa bacaan (kuning, semua-merah, awal hijau); di celah itu kondisi dianggap tetap seperti bacaan
  terakhir. Satu bacaan yang tidak memenuhi kondisi mengulang pencacah.
- Begitu syarat terpenuhi, perpindahan dicatat sebagai `mode_tertunda` (tetap berlaku walau kondisi lalu berubah)
  dan baru diterapkan pada keputusan pertama fase hijau berikutnya. Hijau yang sedang berjalan diselesaikan dengan
  mode lamanya (tidak dipotong, tidak diperpanjang oleh mode baru).
- Saat mode berganti, pencacah syarat keluar mode baru dimulai dari nol (mencegah bolak-balik mode).
- Kembali ke normal: waktu tetap melanjutkan dari fase berjalan (fase itu memakai hijau rencananya, urutan tetap
  diteruskan pembungkus); siklus TIDAK diulang dari U.
Fase baru dikenali dari perubahan `fase_hijau` atau perubahan saat mulai hijau (waktu - lama_tahap_s).
"""
from __future__ import annotations

from dataclasses import dataclass, field, replace

from tipe import KAKI, Aksi, BacaanSimpang

from . import max_pressure, waktu_tetap
from ._umum import periksa_bacaan

AMBANG_MACET = 80.0  # X, % zona, nilai awal usulan (disetel nanti di seed penyetelan)
AMBANG_NORMAL = 50.0  # Y, % zona, nilai awal usulan
JEDA = 120.0  # s, K9

NORMAL = "normal"
MACET = "macet"

_TOLERANSI_MULAI = 1.0  # s, beda saat mulai hijau yang dianggap fase baru


@dataclass(frozen=True)
class Param:
    wt: waktu_tetap.Param
    mp: max_pressure.Param = field(default_factory=max_pressure.Param)
    ambang_macet: float = AMBANG_MACET
    ambang_normal: float = AMBANG_NORMAL
    jeda_s: float = JEDA
    macet_per_kaki: bool = True

    def __post_init__(self):
        if self.ambang_normal > self.ambang_macet:
            raise ValueError("ambang_normal (Y) harus <= ambang_macet (X)")
        if self.jeda_s < 0:
            raise ValueError("jeda_s harus >= 0")


@dataclass(frozen=True)
class Keadaan:
    mode: str = NORMAL  # mode yang berlaku untuk fase hijau berjalan
    mode_tertunda: str | None = None  # mode yang akan berlaku mulai fase berikutnya
    fase: int | None = None  # fase hijau pada panggilan terakhir
    mulai_hijau: float | None = None  # waktu mulai hijau fase itu
    sejak_atas: tuple = (None, None, None, None)  # per kaki (atau [0] saja bila tidak per kaki): awal >= X
    sejak_bawah: float | None = None  # awal rentetan semua kaki < Y
    keadaan_wt: object = None
    keadaan_mp: object = None
    jumlah_ganti: int = 0


def param_awal(skema: str = "simetris", satuan_mp: str = "persen") -> Param:
    return Param(wt=waktu_tetap.param_awal(skema), mp=max_pressure.param_awal(satuan_mp))


def keadaan_awal(param: Param | None = None, mode: str = NORMAL) -> Keadaan:
    if mode not in (NORMAL, MACET):
        raise ValueError(f"mode tidak dikenal: {mode!r}")
    p = param
    return Keadaan(
        mode=mode,
        keadaan_wt=waktu_tetap.keadaan_awal(p.wt if p else None),
        keadaan_mp=max_pressure.keadaan_awal(p.mp if p else None),
    )


def _perbarui_pencacah(k: Keadaan, bacaan: BacaanSimpang, param: Param) -> Keadaan:
    t = bacaan.waktu
    persen = [float(bacaan.kaki[n].antrean_persen) for n in KAKI]
    if param.macet_per_kaki:
        atas = tuple(
            (k.sejak_atas[j] if k.sejak_atas[j] is not None else t) if persen[j] >= param.ambang_macet else None
            for j in range(len(KAKI))
        )
    else:
        s0 = k.sejak_atas[0]
        atas = ((s0 if s0 is not None else t) if max(persen) >= param.ambang_macet else None, None, None, None)
    if all(v < param.ambang_normal for v in persen):
        bawah = k.sejak_bawah if k.sejak_bawah is not None else t
    else:
        bawah = None
    return replace(k, sejak_atas=atas, sejak_bawah=bawah)


def _syarat_terpenuhi(k: Keadaan, t: float, param: Param) -> str | None:
    """Mode tujuan bila syarat berpindah dari mode berjalan sudah terpenuhi, selain itu None."""
    if k.mode == NORMAL:
        if any(s is not None and t - s >= param.jeda_s for s in k.sejak_atas):
            return MACET
    elif k.sejak_bawah is not None and t - k.sejak_bawah >= param.jeda_s:
        return NORMAL
    return None


def _ganti_mode(k: Keadaan, mode: str, bacaan: BacaanSimpang, param: Param) -> Keadaan:
    # Pencacah dikosongkan lalu diisi ulang dari bacaan sekarang: syarat keluar mode baru mulai dari nol.
    k = replace(
        k, mode=mode, mode_tertunda=None, sejak_atas=(None, None, None, None), sejak_bawah=None,
        jumlah_ganti=k.jumlah_ganti + 1,
    )
    return _perbarui_pencacah(k, bacaan, param)


def putuskan(bacaan: BacaanSimpang, keadaan: Keadaan, param: Param):
    i = periksa_bacaan(bacaan)
    t = bacaan.waktu
    mulai = t - bacaan.lama_tahap_s
    k = keadaan
    fase_baru = k.fase is None or k.fase != i or k.mulai_hijau is None or abs(mulai - k.mulai_hijau) > _TOLERANSI_MULAI
    if fase_baru:
        k = replace(k, fase=i, mulai_hijau=mulai)

    k = _perbarui_pencacah(k, bacaan, param)
    if k.mode_tertunda is None:
        tujuan = _syarat_terpenuhi(k, t, param)
        if tujuan is not None:
            k = replace(k, mode_tertunda=tujuan)

    catatan = ""
    if fase_baru and k.mode_tertunda is not None:
        catatan = f"mode {k.mode} -> {k.mode_tertunda} (awal fase {KAKI[i]}); "
        k = _ganti_mode(k, k.mode_tertunda, bacaan, param)

    if k.mode == NORMAL:
        aksi, sub = waktu_tetap.putuskan(bacaan, k.keadaan_wt, param.wt)
        k = replace(k, keadaan_wt=sub)
    else:
        aksi, sub = max_pressure.putuskan(bacaan, k.keadaan_mp, param.mp)
        k = replace(k, keadaan_mp=sub)

    tunda = f"; tertunda -> {k.mode_tertunda} (fase berikutnya)" if k.mode_tertunda else ""
    return Aksi(aksi.pindah, f"hibrida[{k.mode}] {catatan}{aksi.alasan}{tunda}"), k
