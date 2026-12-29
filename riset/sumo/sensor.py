"""Lapisan sensor: bacaan detektor E2/E1 -> BacaanSimpang (sumo/tipe.py), dengan model galat opsional (target B).

Bagian murni (tanpa SUMO, diuji di sumo/tests/test_sensor.py):
- KendaraanZona, hitung_antrean       : antrean satu lajur dari daftar kendaraan (posisi, kecepatan, kelas)
- pita_isi, rantai_isi                 : isi zona satu kaki setara QueueMeter (D2) / definisi lama per lajur
- peluang_transisi, RantaiDeteksi     : status terdeteksi/terlewat per kendaraan, rantai Markov 2 keadaan
- bulatkan_pita                       : pembulatan antrean ke pita zona, meniru QueueMeter (asset/yolo_traffic.py)
- ModelGalat, Sensor                  : galat sensor dan pengolahan per langkah -> BacaanKaki / BacaanSimpang
Bagian TraCI: PembacaTraci (langganan/subscription detektor dan kendaraan, satu panggilan per jenis per langkah).

Definisi (ASUMSI, dicatat di sumo/README.md):
- Antrean satu lajur = jarak garis henti ke ujung belakang kendaraan berhenti (< 1,39 m/s) terjauh dalam rantai
  kendaraan berhenti yang berjarak <= 10 m satu sama lain, dimulai dari kendaraan berhenti terdekat ke garis henti
  (ambang sama dengan default E2 SUMO haltingSpeedThreshold / jamDistThreshold). Mentok di panjang zona.
- Antrean satu kaki (meter, %) = maksimum antar-lajur (kamera melihat kaki sebagai satu zona). PCU = jumlah antar-lajur.
- Isi zona (K23 c) = SEMUA kendaraan (berhenti maupun bergerak) di zona. Sejak 17 Nov 2026 (D2) bawaannya setara
  QueueMeter kamera (`pita_isi`): zona dibagi pita sepanjang `isi_pita_m` (1,5 m = zona kamera 30 m / 20 pita
  QueueMeter); pita terisi bila tertutup kendaraan >= 0,3 bagian (--strip-thresh) di salah satu lajur; isi = pita
  terisi bersambung dari garis henti dengan celah sampai round(isi_celah_m / lebar pita) pita kosong (3 m = 2 pita,
  --gap-strips), pita kosong di depan garis henti dihitung sebagai celah yang sama (seperti QueueMeter); dilaporkan
  sebagai pita terisi / jumlah pita. Definisi lama (16 Nov, `isi_pita_m=0`, `isi_celah_m=10`): rantai kontinu per
  lajur (`rantai_isi`), kendaraan pertama <= 10 m dari garis henti, celah <= 10 m, per kaki = maksimum antar-lajur.
  Mentok di panjang zona. Galat: derau (aliran acak sendiri), potong 0..100, pita, dan `antrean_dari_deteksi` sama
  seperti antrean % (dengan definisi pita, pembulatan sesudah derau memakai pita isi zona sendiri).
- Keluar = kendaraan meninggalkan E1 garis henti. Celah = detik sejak E1 kaki itu terakhir ditempati kendaraan.
- Kedatangan per menit = (perubahan jumlah kendaraan di zona + keluar) dalam jendela 60 s. Batas bawah bila zona
  penuh (kendaraan di luar zona tidak terlihat). Nilai negatif (akibat galat) dipotong ke 0.

Model galat:
- Deteksi per kendaraan (kelas k, kaki j): rantai Markov 2 keadaan, peluang stasioner p = p_kelas[k] (motor: boleh
  p_motor_per_kaki[j]). "Lama rata-rata keadaan" tau = rata-rata lama satu episode, kedua keadaan digabung:
  lama terdeteksi T1 = 2*tau*p, lama terlewat T0 = 2*tau*(1-p) (p = 0,5 -> keduanya tau). Peluang pindah per langkah
  dt: dt/T1 dan dt/T0. Bila salah satu > 1, keduanya diskalakan sama sehingga p tetap tepat, lama episode jadi lebih
  panjang dari spesifikasi (minimal 1 langkah). Keadaan awal kendaraan baru diambil dari peluang stasioner.
- Kendaraan terlewat tidak dihitung keluar, tidak menutup celah E1, tidak masuk jumlah zona (kedatangan) dan PCU.
- Antrean meter/% secara bawaan TIDAK memakai deteksi (QueueMeter memakai selisih piksel dengan latar, bukan YOLO).
  `antrean_dari_deteksi=True` membuat antrean hanya dari kendaraan terdeteksi.
- Derau antrean: Gaussian (simpangan baku derau_persen, % zona), bebas per langkah (tau_derau_s = 0) atau AR(1)
  dengan waktu korelasi tau_derau_s; lalu dipotong 0..100, lalu dibulatkan ke pita (n_pita, ambang_pita).
- Seed galat terpisah dari seed permintaan/SUMO.
"""
from __future__ import annotations

import math
import random
from collections import deque
from dataclasses import dataclass, field
from typing import Iterable, Mapping, NamedTuple, Sequence

from tipe import KAKI, BacaanKaki, BacaanSimpang

AMBANG_HENTI = 1.39  # m/s, default haltingSpeedThreshold E2 SUMO
CELAH_ANTREAN = 10.0  # m, default jamDistThreshold E2 SUMO
JENDELA_KEDATANGAN = 60.0  # s
# Isi zona setara QueueMeter (asset/yolo_traffic.py, bawaan --strips 20, --gap-strips 2, --strip-thresh 0,3) pada
# zona kamera 30 m (K6/K22, ASUMSI): 30 m / 20 pita = 1,5 m per pita, celah 2 pita = 3 m. Zona 200 m: panjang pita
# sama (133 pita), celah sama dalam meter. Pita kamera sama tebal dalam piksel, jadi karena perspektif pita jauh
# sebenarnya lebih panjang dalam meter; di sini semua pita dianggap sama panjang (belum dikalibrasi).
ISI_PITA_M = 1.5
ISI_CELAH_M = 3.0
AMBANG_PITA = 0.3
ISI_CELAH_LAMA_M = 10.0  # definisi isi zona 16 Nov 2026 (dengan isi_pita_m = 0: rantai kontinu tanpa pita)
PCU_CADANGAN = {"motor": 0.25, "mobil": 1.0, "bus": 1.2, "truk": 1.3}  # placeholder (asset/kelas.yaml)
KELAS = ("motor", "mobil", "bus", "truk")


# ================================================================= antrean
class KendaraanZona(NamedTuple):
    id: str
    kelas: str
    jarak_m: float  # jarak bagian depan kendaraan dari garis henti (>= 0, ke arah hulu)
    panjang_m: float
    kecepatan: float  # m/s
    lajur: int = 0


def rantai_antrean(
    kendaraan: Iterable[KendaraanZona],
    panjang_zona: float = math.inf,
    ambang_henti: float = AMBANG_HENTI,
    celah_maks: float = CELAH_ANTREAN,
) -> tuple[float, list[KendaraanZona]]:
    """(antrean_meter, anggota rantai) satu lajur. Hanya bagian depan kendaraan di dalam zona yang terlihat."""
    henti = sorted(
        (k for k in kendaraan if k.kecepatan < ambang_henti and k.jarak_m < panjang_zona),
        key=lambda k: (k.jarak_m, k.id),
    )
    ujung = None
    anggota: list[KendaraanZona] = []
    for k in henti:
        if ujung is not None and k.jarak_m - ujung > celah_maks:
            break
        belakang = k.jarak_m + k.panjang_m
        ujung = belakang if ujung is None else max(ujung, belakang)
        anggota.append(k)
    if ujung is None:
        return 0.0, []
    return min(ujung, panjang_zona), anggota


def rantai_isi(
    kendaraan: Iterable[KendaraanZona],
    panjang_zona: float = math.inf,
    celah_maks: float = CELAH_ANTREAN,
) -> float:
    """Isi zona satu lajur (m), K23 c: seperti antrean tetapi SEMUA kendaraan (berhenti maupun bergerak) dihitung.

    Rantai dimulai dari garis henti: kendaraan pertama harus berjarak <= celah_maks dari garis henti, berikutnya
    <= celah_maks dari ujung belakang rantai (mirip QueueMeter: pita terisi berturut-turut dari garis henti, celah kecil
    masih dianggap bagian). Hasil = ujung belakang kendaraan terjauh dalam rantai, mentok di panjang zona.
    """
    ujung = 0.0
    for k in sorted((k for k in kendaraan if k.jarak_m < panjang_zona), key=lambda k: (k.jarak_m, k.id)):
        if k.jarak_m - ujung > celah_maks:
            break
        ujung = max(ujung, k.jarak_m + k.panjang_m)
    return min(ujung, panjang_zona)


def jumlah_pita_isi(panjang_zona: float, pita_m: float = ISI_PITA_M) -> int:
    """Jumlah pita isi zona: panjang zona / panjang pita, dibulatkan (30 m -> 20, 200 m -> 133), minimal 1."""
    if pita_m <= 0 or panjang_zona <= 0 or math.isinf(panjang_zona):
        raise ValueError("panjang pita dan zona harus > 0 dan terhingga")
    return max(1, int(math.floor(panjang_zona / pita_m + 0.5)))


def pita_isi(
    kendaraan_per_lajur: Iterable[Iterable[KendaraanZona]],
    panjang_zona: float,
    pita_m: float = ISI_PITA_M,
    celah_m: float = ISI_CELAH_M,
    ambang: float = AMBANG_PITA,
) -> tuple[int, int]:
    """(pita terisi bersambung dari garis henti, jumlah pita) satu kaki, meniru QueueMeter.measure (D2, 17 Nov 2026).

    Zona dibagi n pita sama panjang (lebar = zona / n). Per lajur, bagian pita yang tertutup kendaraan (gabungan
    selang [jarak, jarak + panjang] yang di dalam zona, kendaraan berhenti maupun bergerak). Pita terisi bila di salah
    satu lajur tertutup >= ambang bagian pita (kamera melihat semua lajur kaki sebagai satu zona). Lalu aturan
    QueueMeter: telusuri pita dari garis henti; pita terisi -> k = i + 1, hitungan celah 0; pita kosong -> celah + 1,
    berhenti bila celah > round(celah_m / lebar). Pita kosong di depan garis henti ikut hitungan celah yang sama.
    """
    n = jumlah_pita_isi(panjang_zona, pita_m)
    lebar = panjang_zona / n
    celah_pita = int(math.floor(celah_m / lebar + 0.5))
    terisi = [False] * n
    for isi in kendaraan_per_lajur:
        selang = sorted((k.jarak_m, min(k.jarak_m + k.panjang_m, panjang_zona))
                        for k in isi if k.jarak_m < panjang_zona)
        gabung: list[list[float]] = []
        for a, b in selang:
            if gabung and a <= gabung[-1][1]:
                gabung[-1][1] = max(gabung[-1][1], b)
            else:
                gabung.append([a, b])
        tutup = [0.0] * n
        for a, b in gabung:
            for i in range(max(0, int(a // lebar)), min(n, int(b // lebar) + 1)):
                tutup[i] += max(0.0, min(b, (i + 1) * lebar) - max(a, i * lebar))
        for i in range(n):
            if tutup[i] / lebar >= ambang - 1e-9:
                terisi[i] = True
    k, celah = 0, 0
    for i, f in enumerate(terisi):
        if f:
            k, celah = i + 1, 0
        else:
            celah += 1
            if celah > celah_pita:
                break
    return k, n


def hitung_antrean(
    kendaraan: Iterable[KendaraanZona],
    panjang_zona: float = math.inf,
    pcu: Mapping[str, float] | None = None,
    ambang_henti: float = AMBANG_HENTI,
    celah_maks: float = CELAH_ANTREAN,
) -> tuple[float, float, int]:
    """(antrean_meter, antrean_pcu, jumlah_kendaraan_antre) satu lajur."""
    pcu = pcu or PCU_CADANGAN
    meter, anggota = rantai_antrean(kendaraan, panjang_zona, ambang_henti, celah_maks)
    return meter, sum(pcu.get(k.kelas, 1.0) for k in anggota), len(anggota)


def bulatkan_pita(persen: float, n_pita: int = 20, ambang: float = 0.3) -> float:
    """Bulatkan antrean (% zona) ke pita seperti QueueMeter: pita terisi bila tertutup >= ambang bagian pita."""
    if n_pita <= 0:
        raise ValueError("n_pita harus > 0")
    lebar = 100.0 / n_pita
    x = max(0.0, min(100.0, persen)) / lebar
    k = math.floor(x + 1e-9)
    if x - k >= ambang - 1e-9 and k < n_pita:
        k += 1
    return min(100.0, k * lebar)


# ================================================================= rantai Markov deteksi
def peluang_transisi(p: float, tau_s: float, dt: float = 1.0) -> tuple[float, float]:
    """(peluang terdeteksi->terlewat, peluang terlewat->terdeteksi) per langkah dt.

    Lama episode terdeteksi T1 = 2*tau*p, terlewat T0 = 2*tau*(1-p) (rata-rata lama episode = tau).
    Bila peluang > 1, keduanya diskalakan sama agar peluang stasioner tetap p.
    """
    if not 0.0 <= p <= 1.0:
        raise ValueError("p harus 0..1")
    if p >= 1.0:
        return 0.0, 1.0
    if p <= 0.0:
        return 1.0, 0.0
    if tau_s <= 0:
        raise ValueError("tau_s harus > 0")
    hilang = dt / (2.0 * tau_s * p)
    kembali = dt / (2.0 * tau_s * (1.0 - p))
    skala = max(1.0, hilang, kembali)
    return hilang / skala, kembali / skala


class RantaiDeteksi:
    """Status terdeteksi (True) / terlewat (False) per kendaraan, berganti menurut rantai Markov 2 keadaan."""

    def __init__(self, rng: random.Random):
        self.rng = rng
        self.keadaan: dict[str, bool] = {}

    def perbarui(self, vid: str, p: float, tau_s: float, dt: float) -> bool:
        if vid not in self.keadaan:
            self.keadaan[vid] = self.rng.random() < p
            return self.keadaan[vid]
        hilang, kembali = peluang_transisi(p, tau_s, dt)
        u = self.rng.random()
        if self.keadaan[vid]:
            if u < hilang:
                self.keadaan[vid] = False
        elif u < kembali:
            self.keadaan[vid] = True
        return self.keadaan[vid]

    def terdeteksi(self, vid: str, p: float) -> bool:
        """Status terakhir; kendaraan yang belum pernah dilihat diambil dari peluang stasioner."""
        if vid not in self.keadaan:
            self.keadaan[vid] = self.rng.random() < p
        return self.keadaan[vid]

    def simpan_hanya(self, ids: set[str]) -> None:
        for vid in [v for v in self.keadaan if v not in ids]:
            del self.keadaan[vid]


# ================================================================= model galat
def _p_sempurna() -> dict[str, float]:
    return {k: 1.0 for k in KELAS}


@dataclass(frozen=True)
class ModelGalat:
    """Parameter galat sensor (target B). Semua nilai bawaan = tanpa galat kecuali pembulatan pita."""

    p_kelas: Mapping[str, float] = field(default_factory=_p_sempurna)  # peluang deteksi rata-rata per kelas
    p_motor_per_kaki: Mapping[str, float] | None = None  # bias antar-kaki: p motor per kaki (menimpa p_kelas)
    tau_s: float = 10.0  # rata-rata lama satu episode terdeteksi/terlewat (ASUMSI)
    derau_persen: float = 0.0  # simpangan baku derau antrean, % zona
    tau_derau_s: float = 0.0  # 0 = derau bebas per langkah; > 0 = AR(1) dengan waktu korelasi ini
    n_pita: int | None = 20  # None = tanpa pembulatan pita (QueueMeter bawaan: 20 pita)
    ambang_pita: float = 0.3  # QueueMeter --strip-thresh
    antrean_dari_deteksi: bool = False  # True: antrean meter/% hanya dari kendaraan terdeteksi
    seed: int = 0  # seed galat (terpisah dari seed permintaan)

    def p(self, kaki: str, kelas: str) -> float:
        if kelas == "motor" and self.p_motor_per_kaki is not None and kaki in self.p_motor_per_kaki:
            return float(self.p_motor_per_kaki[kaki])
        return float(self.p_kelas.get(kelas, 1.0))


# ================================================================= sensor (murni)
class _KeadaanKaki:
    def __init__(self) -> None:
        self.keluar_total = 0
        self.keluar_langkah = 0
        self.celah_s = 0.0
        self.e1_lalu: set[str] = set()
        self.riwayat: deque = deque()  # (waktu, jumlah_zona, keluar_total)
        self.antrean_persen = 0.0
        self.antrean_meter = 0.0
        self.antrean_pcu = 0.0
        self.kedatangan_per_menit = 0.0
        self.jumlah_zona = 0
        self.derau = 0.0  # keadaan AR(1)
        self.isi_persen = 0.0  # K23 c
        self.isi_meter = 0.0
        self.derau_isi = 0.0  # keadaan AR(1) derau isi zona (aliran acak sendiri)


class Sensor:
    """Mengolah kendaraan di zona (E2) dan di E1 per langkah menjadi bacaan per kaki.

    galat=None -> sensor ideal (bacaan detektor apa adanya; antrean tanpa pembulatan pita). Isi zona memakai
    definisi pita setara QueueMeter (isi_pita_m > 0, bawaan 1,5 m, celah 3 m); isi_pita_m = 0 = definisi lama
    (rantai kontinu per lajur, celah isi_celah_m; lama: 10 m).
    """

    def __init__(
        self,
        panjang_zona_m: float,
        galat: ModelGalat | None = None,
        pcu: Mapping[str, float] | None = None,
        kaki: Sequence[str] = KAKI,
        jendela_kedatangan_s: float = JENDELA_KEDATANGAN,
        ambang_henti: float = AMBANG_HENTI,
        celah_antrean: float = CELAH_ANTREAN,
        isi_celah_m: float = ISI_CELAH_M,
        isi_pita_m: float = ISI_PITA_M,
        ambang_pita_isi: float = AMBANG_PITA,
    ):
        if panjang_zona_m <= 0:
            raise ValueError("panjang zona harus > 0")
        if isi_celah_m < 0 or isi_pita_m < 0:
            raise ValueError("isi_celah_m dan isi_pita_m harus >= 0")
        self.zona = float(panjang_zona_m)
        self.isi_celah_m = float(isi_celah_m)
        self.isi_pita_m = float(isi_pita_m)
        self.ambang_pita_isi = float(ambang_pita_isi)
        self.n_pita_isi = jumlah_pita_isi(self.zona, self.isi_pita_m) if self.isi_pita_m > 0 else None
        self.galat = galat
        self.pcu = dict(pcu or PCU_CADANGAN)
        self.daftar_kaki = tuple(kaki)
        self.jendela = jendela_kedatangan_s
        self.ambang_henti = ambang_henti
        self.celah_antrean = celah_antrean
        seed = galat.seed if galat else 0
        self.rantai = RantaiDeteksi(random.Random(f"deteksi-{seed}"))
        self.rng_derau = random.Random(f"derau-{seed}")
        # derau isi zona (K23 c): aliran acak terpisah agar urutan acak derau antrean sama seperti sebelum 16 Nov 2026
        self.rng_derau_isi = random.Random(f"derau-isi-{seed}")
        self.kk = {k: _KeadaanKaki() for k in self.daftar_kaki}
        self.waktu = 0.0
        self._kelas_lalu: dict[str, str] = {}  # kelas kendaraan yang terlihat langkah lalu (untuk yang lewat E1)

    # ---------------------------------------------------------------- deteksi
    def _p(self, kaki: str, kelas: str) -> float:
        return 1.0 if self.galat is None else self.galat.p(kaki, kelas)

    def _terlihat(self, kaki: str, vid: str, kelas: str) -> bool:
        if self.galat is None:
            return True
        return self.rantai.terdeteksi(vid, self._p(kaki, kelas))

    # ---------------------------------------------------------------- langkah
    def perbarui(
        self,
        waktu: float,
        dt: float,
        kendaraan: Mapping[str, Sequence[KendaraanZona]],
        e1: Mapping[str, Iterable[str]],
        kelas_e1: Mapping[str, str] | None = None,
    ) -> None:
        """Satu langkah simulasi.

        kendaraan: kaki -> kendaraan di zona E2 (semua lajur kaki itu).
        e1: kaki -> id kendaraan yang menempati E1 garis henti (semua lajur) pada langkah ini.
        kelas_e1: id -> kelas untuk kendaraan E1 yang tidak ada di `kendaraan` (jarang; bawaan "mobil").
        """
        self.waktu = waktu
        kelas_e1 = kelas_e1 or {}
        kelas_id: dict[str, str] = dict(self._kelas_lalu)
        for kaki in self.daftar_kaki:
            for k in kendaraan.get(kaki, ()):
                kelas_id[k.id] = k.kelas
        dilihat: set[str] = set()

        for kaki in self.daftar_kaki:
            kk = self.kk[kaki]
            daftar = list(kendaraan.get(kaki, ()))
            e1_kini = set(e1.get(kaki, ()))

            # 1) keluar: meninggalkan E1 (pakai status deteksi langkah lalu, sebelum rantai diperbarui)
            lewat = sorted(kk.e1_lalu - e1_kini)
            kk.keluar_langkah = sum(
                1 for v in lewat if self._terlihat(kaki, v, kelas_id.get(v, kelas_e1.get(v, "mobil")))
            )
            kk.keluar_total += kk.keluar_langkah
            kk.e1_lalu = e1_kini

            # 2) perbarui status deteksi kendaraan yang terlihat di zona / E1 (urut id: deterministik)
            terdeteksi: dict[str, bool] = {}
            ids_kaki = {k.id: k.kelas for k in daftar}
            for v in e1_kini:
                ids_kaki.setdefault(v, kelas_id.get(v, kelas_e1.get(v, "mobil")))
            for vid in sorted(ids_kaki):
                if self.galat is None:
                    terdeteksi[vid] = True
                else:
                    terdeteksi[vid] = self.rantai.perbarui(vid, self._p(kaki, ids_kaki[vid]), self.galat.tau_s, dt)
                dilihat.add(vid)

            # 3) celah E1
            if any(terdeteksi.get(v, False) for v in e1_kini):
                kk.celah_s = 0.0
            else:
                kk.celah_s += dt

            # 4) antrean per lajur
            det = [k for k in daftar if terdeteksi.get(k.id, True)]
            per_lajur: dict[int, list[KendaraanZona]] = {}
            for k in daftar:
                per_lajur.setdefault(k.lajur, []).append(k)
            meter = 0.0
            isi_m = 0.0
            pcu_total = 0.0
            pakai_det = self.galat is not None and self.galat.antrean_dari_deteksi
            sumber_lajur: list[list[KendaraanZona]] = []
            for lajur, isi in per_lajur.items():
                sumber = [k for k in isi if terdeteksi.get(k.id, True)] if pakai_det else isi
                sumber_lajur.append(sumber)
                m, anggota = rantai_antrean(sumber, self.zona, self.ambang_henti, self.celah_antrean)
                meter = max(meter, m)
                if self.n_pita_isi is None:  # definisi lama: rantai kontinu per lajur, maksimum antar-lajur
                    isi_m = max(isi_m, rantai_isi(sumber, self.zona, self.isi_celah_m))
                pcu_total += sum(self.pcu.get(k.kelas, 1.0) for k in anggota if terdeteksi.get(k.id, True))
            persen = 100.0 * meter / self.zona
            if self.n_pita_isi is None:
                isi_persen = 100.0 * isi_m / self.zona
            else:  # D2: pita setara QueueMeter
                k_pita, n_pita = pita_isi(sumber_lajur, self.zona, self.isi_pita_m, self.isi_celah_m,
                                          self.ambang_pita_isi)
                isi_persen = 100.0 * k_pita / n_pita
                isi_m = self.zona * k_pita / n_pita
            if self.galat is not None:
                persen = self._derau_dan_pita(kk, persen, dt)
                meter = persen / 100.0 * self.zona
                isi_persen = self._derau_dan_pita(kk, isi_persen, dt, isi=True)
                isi_m = isi_persen / 100.0 * self.zona
            kk.antrean_persen = persen
            kk.antrean_meter = meter
            kk.antrean_pcu = pcu_total
            kk.isi_persen = isi_persen
            kk.isi_meter = isi_m

            # 5) kedatangan = perubahan jumlah di zona + keluar, jendela 60 s
            kk.jumlah_zona = len(det)
            kk.riwayat.append((waktu, kk.jumlah_zona, kk.keluar_total))
            while len(kk.riwayat) > 1 and waktu - kk.riwayat[0][0] > self.jendela + 1e-9:
                kk.riwayat.popleft()
            t0, n0, k0 = kk.riwayat[0]
            lama = waktu - t0
            if lama > 0:
                kk.kedatangan_per_menit = max(0.0, (kk.jumlah_zona - n0 + kk.keluar_total - k0) * 60.0 / lama)
            else:
                kk.kedatangan_per_menit = 0.0

        if self.galat is not None:
            self.rantai.simpan_hanya(dilihat)
        self._kelas_lalu = {v: kelas_id.get(v, kelas_e1.get(v, "mobil")) for v in dilihat}

    def _derau_dan_pita(self, kk: _KeadaanKaki, persen: float, dt: float, isi: bool = False) -> float:
        """Derau (AR(1) atau bebas), potong 0..100, pita. isi=True: untuk isi zona (aliran acak dan keadaan sendiri)."""
        g = self.galat
        if g.derau_persen > 0:
            rng = self.rng_derau_isi if isi else self.rng_derau
            lalu = kk.derau_isi if isi else kk.derau
            z = rng.gauss(0.0, 1.0)
            if g.tau_derau_s > 0:
                a = math.exp(-dt / g.tau_derau_s)
                baru = a * lalu + math.sqrt(1.0 - a * a) * g.derau_persen * z
            else:
                baru = g.derau_persen * z
            if isi:
                kk.derau_isi = baru
            else:
                kk.derau = baru
            persen += baru
        persen = max(0.0, min(100.0, persen))
        if isi and self.n_pita_isi is not None:
            # D2: isi zona sudah dalam pita sendiri; sesudah derau dibulatkan lagi ke pita yang sama. Tanpa derau
            # nilainya tidak berubah (kelipatan pita).
            persen = bulatkan_pita(persen, self.n_pita_isi, g.ambang_pita)
        elif g.n_pita:
            persen = bulatkan_pita(persen, g.n_pita, g.ambang_pita)
        return persen

    # ---------------------------------------------------------------- bacaan
    def bacaan_kaki(self, kaki: str, lama_merah_s: float = 0.0) -> BacaanKaki:
        kk = self.kk[kaki]
        return BacaanKaki(
            nama=kaki,
            antrean_persen=kk.antrean_persen,
            antrean_meter=kk.antrean_meter,
            antrean_pcu=kk.antrean_pcu,
            keluar_langkah=kk.keluar_langkah,
            keluar_total=kk.keluar_total,
            kedatangan_per_menit=kk.kedatangan_per_menit,
            celah_s=kk.celah_s,
            lama_merah_s=lama_merah_s,
            isi_zona_persen=kk.isi_persen,
            isi_zona_meter=kk.isi_meter,
        )

    def bacaan(
        self, fase_hijau: int, tahap: str, lama_tahap_s: float, lama_merah: Mapping[str, float] | None = None
    ) -> BacaanSimpang:
        lama_merah = lama_merah or {}
        return BacaanSimpang(
            waktu=self.waktu,
            kaki={k: self.bacaan_kaki(k, float(lama_merah.get(k, 0.0))) for k in self.daftar_kaki},
            fase_hijau=fase_hijau,
            tahap=tahap,
            lama_tahap_s=lama_tahap_s,
        )


# ================================================================= TraCI
@dataclass
class DataLangkah:
    """Hasil baca TraCI satu langkah."""

    zona: dict  # kaki -> list[KendaraanZona] di E2 (zona aktif)
    e1: dict  # kaki -> set id di E1
    lajur: dict  # kaki -> {indeks lajur: list[KendaraanZona]} seluruh lajur masuk (untuk antrean sebenarnya)
    posisi_lajur: dict  # id -> lane id (semua kendaraan berlangganan)
    berangkat: int = 0
    tiba: int = 0
    teleport: int = 0
    tabrakan_kendaraan: int = 0


class PembacaTraci:
    """Langganan TraCI untuk detektor (E2 zona aktif, E1) dan kendaraan; dibaca sekali per langkah."""

    def __init__(
        self,
        traci_mod,
        jenis_zona: str,
        panjang_lajur: Mapping[str, float],
        kelas_kendaraan: Mapping[str, str],
        panjang_kelas: Mapping[str, float],
        kaki: Sequence[str] = KAKI,
        jumlah_lajur: int = 2,
    ):
        self.traci = traci_mod
        import traci.constants as tc

        self.tc = tc
        self.jenis = jenis_zona
        self.kaki = tuple(kaki)
        self.n_lajur = jumlah_lajur
        self.panjang_lajur = dict(panjang_lajur)
        self.kelas = kelas_kendaraan
        self.panjang_kelas = panjang_kelas
        self.lajur_kaki = {f"{k}_masuk_{i}": (k, i) for k in self.kaki for i in range(jumlah_lajur)}

    def mulai(self) -> None:
        t, tc = self.traci, self.tc
        t.simulation.subscribe([
            tc.VAR_DEPARTED_VEHICLES_IDS, tc.VAR_ARRIVED_VEHICLES_NUMBER,
            tc.VAR_TELEPORT_STARTING_VEHICLES_NUMBER, tc.VAR_COLLIDING_VEHICLES_NUMBER,
        ])
        for k in self.kaki:
            for i in range(self.n_lajur):
                t.lanearea.subscribe(f"e2_{self.jenis}_{k}_{i}", [tc.LAST_STEP_VEHICLE_ID_LIST])
                t.inductionloop.subscribe(f"e1_{k}_{i}", [tc.LAST_STEP_VEHICLE_ID_LIST])

    def _kendaraan(self, vid: str, data: dict, indeks: int) -> KendaraanZona:
        tc = self.tc
        lane = data[tc.VAR_LANE_ID]
        if lane in self.panjang_lajur:
            jarak = max(0.0, self.panjang_lajur[lane] - data[tc.VAR_LANEPOSITION])
        else:
            jarak = 0.0  # bagian depan sudah di dalam simpang
        kelas = self.kelas.get(vid, "mobil")
        return KendaraanZona(vid, kelas, jarak, float(self.panjang_kelas.get(kelas, 4.5)), data[tc.VAR_SPEED], indeks)

    def baca(self) -> DataLangkah:
        t, tc = self.traci, self.tc
        sim = t.simulation.getSubscriptionResults()
        for vid in sim.get(tc.VAR_DEPARTED_VEHICLES_IDS, ()):
            t.vehicle.subscribe(vid, [tc.VAR_LANE_ID, tc.VAR_LANEPOSITION, tc.VAR_SPEED])
        semua = t.vehicle.getAllSubscriptionResults()
        e2 = t.lanearea.getAllSubscriptionResults()
        e1 = t.inductionloop.getAllSubscriptionResults()

        zona: dict = {k: {} for k in self.kaki}
        e1_kaki: dict = {k: set() for k in self.kaki}
        for k in self.kaki:
            for i in range(self.n_lajur):
                for vid in e2.get(f"e2_{self.jenis}_{k}_{i}", {}).get(tc.LAST_STEP_VEHICLE_ID_LIST, ()):
                    data = semua.get(vid)
                    if data is not None and vid not in zona[k]:
                        zona[k][vid] = self._kendaraan(vid, data, i)
                e1_kaki[k].update(e1.get(f"e1_{k}_{i}", {}).get(tc.LAST_STEP_VEHICLE_ID_LIST, ()))

        lajur: dict = {k: {i: [] for i in range(self.n_lajur)} for k in self.kaki}
        posisi = {}
        for vid, data in semua.items():
            lane = data.get(tc.VAR_LANE_ID, "")
            posisi[vid] = lane
            kl = self.lajur_kaki.get(lane)
            if kl is not None:
                lajur[kl[0]][kl[1]].append(self._kendaraan(vid, data, kl[1]))

        return DataLangkah(
            zona={k: list(v.values()) for k, v in zona.items()},
            e1=e1_kaki,
            lajur=lajur,
            posisi_lajur=posisi,
            berangkat=len(sim.get(tc.VAR_DEPARTED_VEHICLES_IDS, ())),
            tiba=int(sim.get(tc.VAR_ARRIVED_VEHICLES_NUMBER, 0)),
            teleport=int(sim.get(tc.VAR_TELEPORT_STARTING_VEHICLES_NUMBER, 0)),
            tabrakan_kendaraan=int(sim.get(tc.VAR_COLLIDING_VEHICLES_NUMBER, 0)),
        )
