"""Max Pressure, urutan tetap (K10, K11), dengan aturan tambahan K20 dan varian K23.

Tekanan fase = jumlah (antrean hulu - isi hilir) untuk gerakan yang hijau di fase itu. Fase bergiliran per kaki dan
belum ada data jalan keluar (isi hilir = 0), jadi tekanan fase kaki i = antrean kaki i (dalam `satuan`).

Keputusan (urutan tetap U -> T -> S -> B), diperiksa berurutan:
1. (K23 b, `tahan_bila_mengalir=True`, bawaan False) Selama kendaraan masih mengalir di garis henti kaki hijau
   (`celah_s` < CELAH_MENGALIR_S = 3 s, sama dengan teraktuasi) -> pertahankan, apa pun tekanannya. Hijau maks dan
   merah terlama tetap ditegakkan pembungkus.
2. (K20, `pindah_bila_kosong=True`, bawaan True sejak 16 Nov 2026) Bila tekanan fase hijau "kosong" (<= 0, yaitu
   tidak ada antrean dalam satuan yang dipakai) dan ada fase lain bertekanan > 0 -> pindah, walau selisihnya belum
   melewati ambang histeresis. Bila SEMUA fase kosong -> pertahankan (tidak ada yang menunggu; berpindah hanya
   membuang waktu kuning + semua-merah; hijau maks tetap berlaku). `False` = perilaku lama (sebelum 16 Nov 2026).
3. Aturan dasar: pertahankan hijau selama
       tekanan terbesar fase lain - tekanan fase berjalan <= ambang_histeresis
   selain itu pindah=True (ke fase berikutnya dalam urutan; bukan ke fase bertekanan tertinggi). Tepat di ambang =
   dipertahankan. Hijau min/maks dan merah terlama ditegakkan pembungkus.

Satuan (K10, K23): 'persen' (% zona, antrean kendaraan berhenti, utama; setara meter bila panjang zona sama di semua
kaki), 'meter', 'pcu' (antrean berbobot PCU, varian pembanding; bobot placeholder), atau 'isi_persen' (K23 c: isi
zona oleh semua kendaraan, berhenti maupun bergerak, % zona). Ambang histeresis dalam satuan yang sama.

Belok kiri (K4): `belok_kiri_ikut_lampu=False` berarti belok kiri tidak boleh dihitung dalam tekanan. Lapisan sensor
hanya memberi antrean per kaki (bukan per gerakan), jadi param ini BELUM berpengaruh: tekanan tetap antrean kaki
penuh. Tidak dikarang porsi belok kiri. Catatan: di jaringan varian jalan terus, belok kiri boleh jalan saat merah
sehingga sebagian besar tidak ikut mengantre; antrean terukur sudah sebagian besar tanpa belok kiri.

Urutan bebas (K11/K21, ditunda "bila sempat"): `Aksi` sekarang hanya bisa berarti "pindah ke fase berikutnya", tidak
bisa menunjuk fase tujuan. `fase_tekanan_tertinggi` disediakan sebagai bahan bila kontrak nanti diperluas; belum dipakai.
Tanpa keadaan (keadaan = None).
"""
from __future__ import annotations

from dataclasses import dataclass

from tipe import KAKI, Aksi, BacaanSimpang

from ._umum import SATUAN, antrean, periksa_bacaan

# Nilai awal USULAN, belum disetel (disetel nanti di seed penyetelan 100-104).
AMBANG_AWAL = {"persen": 10.0, "meter": 10.0, "pcu": 2.0, "isi_persen": 10.0}
CELAH_MENGALIR_S = 3.0  # s, K23 b: kendaraan dianggap masih mengalir bila celah E1 kaki hijau < ini (= teraktuasi)

_TOLERANSI = 1e-9


@dataclass(frozen=True)
class Param:
    satuan: str = "persen"
    ambang_histeresis: float = AMBANG_AWAL["persen"]
    belok_kiri_ikut_lampu: bool = True  # K4; lihat keterbatasan di atas
    pindah_bila_kosong: bool = True  # K20 (16 Nov 2026); False = perilaku lama
    tahan_bila_mengalir: bool = False  # K23 b; True = jangan potong hijau selama celah E1 kaki hijau < 3 s

    def __post_init__(self):
        if self.satuan not in SATUAN:
            raise ValueError(f"satuan tidak dikenal: {self.satuan!r} (pilih {SATUAN})")
        if self.ambang_histeresis < 0:
            raise ValueError("ambang_histeresis harus >= 0")


def param_awal(satuan: str = "persen", belok_kiri_ikut_lampu: bool = True, pindah_bila_kosong: bool = True,
               tahan_bila_mengalir: bool = False) -> Param:
    return Param(satuan, AMBANG_AWAL[satuan], belok_kiri_ikut_lampu, pindah_bila_kosong, tahan_bila_mengalir)


def keadaan_awal(param: Param | None = None):
    return None


def tekanan_fase(bacaan: BacaanSimpang, param: Param) -> tuple:
    """Tekanan tiap fase, urutan KAKI. Isi hilir = 0 (tanpa data jalan keluar)."""
    return tuple(antrean(bacaan.kaki[k], param.satuan) for k in KAKI)


def fase_tekanan_tertinggi(bacaan: BacaanSimpang, param: Param) -> int:
    """Untuk urutan bebas (belum bisa dipakai dengan Aksi sekarang). Seri: fase pertama sesudah fase berjalan."""
    i = periksa_bacaan(bacaan)
    p = tekanan_fase(bacaan, param)
    n = len(KAKI)
    calon = [(i + d) % n for d in range(1, n + 1)]  # fase berjalan paling akhir
    return max(calon, key=lambda j: (p[j], -calon.index(j)))


def kosong(nilai: float) -> bool:
    """K20: tekanan dianggap kosong bila <= 0 (toleransi 1e-9)."""
    return nilai <= _TOLERANSI


def putuskan(bacaan: BacaanSimpang, keadaan, param: Param):
    i = periksa_bacaan(bacaan)
    p = tekanan_fase(bacaan, param)
    lain = [j for j in range(len(KAKI)) if j != i]
    j_maks = max(lain, key=lambda j: (p[j], -j))
    selisih = p[j_maks] - p[i]
    teks = (
        f"max pressure ({param.satuan}): {KAKI[i]} {p[i]:g} vs terbesar lain {KAKI[j_maks]} {p[j_maks]:g}, "
        f"selisih {selisih:g}, ambang {param.ambang_histeresis:g}"
    )
    if param.tahan_bila_mengalir:
        celah = float(bacaan.kaki[KAKI[i]].celah_s)
        if celah < CELAH_MENGALIR_S:
            return Aksi(False, teks + f"; celah {KAKI[i]} {celah:g} s < {CELAH_MENGALIR_S:g} s (masih mengalir) "
                                      "-> pertahankan"), keadaan
    if param.pindah_bila_kosong and kosong(p[i]) and not kosong(p[j_maks]):
        return Aksi(True, teks + "; hijau kosong, fase lain berisi -> pindah"), keadaan
    if selisih > param.ambang_histeresis + _TOLERANSI:
        return Aksi(True, teks + " -> pindah"), keadaan
    return Aksi(False, teks + " -> pertahankan"), keadaan
