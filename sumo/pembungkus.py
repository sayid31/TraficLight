"""Pembungkus TraCI: menjalankan satu simulasi SUMO dengan program lampu buatan sendiri + algoritma + sensor.

Bagian murni (diuji di sumo/tests/test_pembungkus.py tanpa SUMO):
- ParamLampu        : batas keselamatan bersama (K9): hijau min 10, maks 60, kuning 3, semua-merah 2,
                      keputusan tiap 5 s, merah terlama 150 s.
- Algoritma         : objek algoritma (putuskan + keadaan awal + param); `algoritma_dari_modul` untuk sumo/algoritma/.
- PengendaliLampu   : mesin tahap hijau -> kuning -> semua-merah -> hijau kaki berikutnya (urutan tetap U,T,S,B).
                      Menegakkan hijau min/maks dan merah terlama; memanggil algoritma tiap 5 s setelah hijau min.
- ringkas_tundaan, persentil : metrik dari tripinfo.
- metrik_per_kaki, ringkas_keadilan, kaki_dari_rute : metrik yang sama per kaki asal + kaki terburuk/terbaik.
- baris_status, JendelaDitutup, tutup_setelah_putus : tampilan sumo-gui (gui=True) dan penanganan jendela ditutup.
- pasang_skema_gui  : skema tampilan sumo-gui "real world" (hanya gui=True; gagal = peringatan, run lanjut).
Bagian TraCI: jalankan(...) -> dict ringkas, ditulis ke JSON + CSV perpindahan fase. gui=True = tonton di sumo-gui.

Penegakan (sama untuk semua algoritma):
- Hijau maks: pindah paksa saat hijau = hijau_maks.
- Merah terlama: setelah hijau min, pindah paksa bila ada kaki merah ke-d berikutnya dalam urutan (d = 1..3) yang
  lama merahnya + jeda (kuning + semua-merah) + (d - 1) x (hijau min + jeda) >= merah_maks, yaitu kaki itu akan
  melewati batas walaupun kaki-kaki di depannya hanya diberi hijau min. Urutan tetap tidak diubah (kaki yang paling
  lama merah dalam urutan tetap memang selalu kaki berikutnya; pandangan ke depan perlu di siklus pertama, saat semua
  kaki mulai merah bersamaan di t = 0). Hijau min menang atas merah terlama; dengan parameter K9 batas 150 s selalu
  bisa dipenuhi (merah minimum satu kaki = 2 + 3 x 15 = 47 s).
- Algoritma dipanggil saat tahap hijau dan lama hijau = hijau_min, hijau_min + 5, ... (bila tidak dipaksa pindah).
- Fase TLS: jaringan punya 12 fase (buat_jaringan.daftar_fase): hijau kaki i = 3i, kuning = 3i+1, semua-merah = 3i+2.
  Pembungkus memanggil setPhase lalu setPhaseDuration(1e6) agar SUMO tidak memajukan fase sendiri.
"""
from __future__ import annotations

import csv
import json
import math
import sys
import tempfile
import time
import xml.etree.ElementTree as ET
from dataclasses import asdict, dataclass, field, is_dataclass
from pathlib import Path
from typing import Any, Callable, Mapping

sys.path.insert(0, str(Path(__file__).resolve().parent))
from tipe import KAKI, Aksi, BacaanSimpang  # noqa: E402

ID_SIMPANG = "C"
TAHAP = ("hijau", "kuning", "semua_merah")
DURASI_TAHAN = 1e6  # s, durasi fase SUMO agar tidak maju sendiri


# ================================================================= bagian murni
@dataclass(frozen=True)
class ParamLampu:
    hijau_min: float = 10.0
    hijau_maks: float = 60.0
    kuning: float = 3.0
    semua_merah: float = 2.0
    interval_keputusan: float = 5.0
    merah_maks: float = 150.0


@dataclass(frozen=True)
class Algoritma:
    nama: str
    putuskan: Callable  # (BacaanSimpang, keadaan, param) -> (Aksi, keadaan_baru)
    keadaan_awal: Any = None
    param: Any = None


def algoritma_dari_modul(modul, param=None, nama: str | None = None) -> Algoritma:
    """Bungkus modul sumo/algoritma/<nama>.py (punya param_awal, keadaan_awal, putuskan)."""
    if param is None:
        param = modul.param_awal()
    return Algoritma(nama or modul.__name__.split(".")[-1], modul.putuskan, modul.keadaan_awal(param), param)


@dataclass
class Perpindahan:
    waktu: float
    kaki: str
    lama_hijau_s: float
    alasan: str


class PengendaliLampu:
    """Mesin tahap lampu, tanpa TraCI. Panggil `maju(dt)` lalu `langkah(waktu, buat_bacaan)` tiap langkah."""

    def __init__(self, algoritma: Algoritma, param: ParamLampu = ParamLampu(), kaki=KAKI):
        self.alg = algoritma
        self.p = param
        self.kaki = tuple(kaki)
        self.fase = 0
        self.tahap = "hijau"
        self.lama_tahap = 0.0
        self.lama_merah = [0.0] * len(self.kaki)
        self.keadaan = algoritma.keadaan_awal
        self.log: list[Perpindahan] = []
        self.n_keputusan = 0
        self.n_pindah_alasan: dict[str, int] = {}
        self.merah_terlama_teramati = 0.0
        self.merah_terlama_per_kaki = [0.0] * len(self.kaki)  # definisi sama dengan total (sepanjang run)

    # ---------------------------------------------------------------- status
    def indeks_tls(self) -> int:
        return 3 * self.fase + TAHAP.index(self.tahap)

    def merah(self, i: int) -> bool:
        return not (i == self.fase and self.tahap in ("hijau", "kuning"))

    def status(self) -> dict:
        return {
            "fase_hijau": self.fase,
            "tahap": self.tahap,
            "lama_tahap_s": self.lama_tahap,
            "lama_merah": {k: (self.lama_merah[i] if self.merah(i) else 0.0) for i, k in enumerate(self.kaki)},
        }

    # ---------------------------------------------------------------- waktu
    def maju(self, dt: float) -> None:
        """Tambahkan dt ke lama tahap dan lama merah (sinyal yang tampil selama langkah yang baru lewat)."""
        self.lama_tahap += dt
        for i in range(len(self.kaki)):
            if self.merah(i):
                self.lama_merah[i] += dt
                self.merah_terlama_teramati = max(self.merah_terlama_teramati, self.lama_merah[i])
                self.merah_terlama_per_kaki[i] = max(self.merah_terlama_per_kaki[i], self.lama_merah[i])

    def _pindah(self, waktu: float, alasan: str, paksa: bool = True) -> None:
        """Mulai kuning. Hitungan per alasan: 'hijau_maks', 'merah_maks', atau 'algoritma' (teks lengkap di log)."""
        self.log.append(Perpindahan(waktu, self.kaki[self.fase], self.lama_tahap, alasan))
        kunci = alasan if paksa else "algoritma"
        self.n_pindah_alasan[kunci] = self.n_pindah_alasan.get(kunci, 0) + 1
        self.tahap = "kuning"
        self.lama_tahap = 0.0

    def langkah(self, waktu: float, buat_bacaan: Callable[[dict], BacaanSimpang]) -> bool:
        """Terapkan aturan. Kembalikan True bila tahap/fase berubah (pembungkus lalu mengatur fase TLS)."""
        eps = 1e-9
        p = self.p
        if self.tahap == "kuning":
            if self.lama_tahap >= p.kuning - eps:
                self.tahap = "semua_merah"
                self.lama_tahap = 0.0
                self.lama_merah[self.fase] = 0.0
                return True
            return False
        if self.tahap == "semua_merah":
            if self.lama_tahap >= p.semua_merah - eps:
                self.fase = (self.fase + 1) % len(self.kaki)
                self.tahap = "hijau"
                self.lama_tahap = 0.0
                self.lama_merah[self.fase] = 0.0
                return True
            return False
        # tahap hijau
        g = self.lama_tahap
        if g >= p.hijau_maks - eps:
            self._pindah(waktu, "hijau_maks")
            return True
        if g < p.hijau_min - eps:
            return False
        jeda = p.kuning + p.semua_merah
        n = len(self.kaki)
        for d in range(1, n):  # kaki ke-d berikutnya baru hijau paling cepat setelah (d-1) hijau min + d jeda
            i = (self.fase + d) % n
            if self.lama_merah[i] + jeda + (d - 1) * (p.hijau_min + jeda) >= p.merah_maks - eps:
                self._pindah(waktu, "merah_maks")
                return True
        sisa = (g - p.hijau_min) % p.interval_keputusan
        if sisa < eps or p.interval_keputusan - sisa < eps:
            bacaan = buat_bacaan(self.status())
            aksi, self.keadaan = self.alg.putuskan(bacaan, self.keadaan, self.alg.param)
            self.n_keputusan += 1
            if not isinstance(aksi, Aksi):
                raise TypeError(f"algoritma {self.alg.nama} harus mengembalikan Aksi, bukan {type(aksi).__name__}")
            if aksi.pindah:
                self._pindah(waktu, aksi.alasan or "algoritma", paksa=False)
                return True
        return False


def baris_status(e: Perpindahan, kaki_berikut: str, mode: str | None = None) -> str:
    """Satu baris konsol untuk satu perpindahan fase (hanya dipakai saat sumo-gui)."""
    teks = f"t={e.waktu:6.0f} s | hijau {e.kaki} selesai ({e.lama_hijau_s:.0f} s) -> berikutnya {kaki_berikut}"
    if mode and f"[{mode}]" not in e.alasan:
        teks += f" | mode {mode}"
    return f"{teks} | alasan: {e.alasan}"


class JendelaDitutup(Exception):
    """Jendela sumo-gui ditutup pengguna di tengah run (koneksi TraCI putus). Metrik tidak ditulis."""

    def __init__(self, waktu: float):
        self.waktu = waktu
        super().__init__(f"jendela ditutup, run dihentikan di detik {waktu:.0f}; metrik tidak ditulis")


def tutup_setelah_putus(traci_mod, label: str = "default") -> None:
    """Tutup koneksi TraCI yang sudah putus tanpa melempar galat.

    Bila SUMO sudah menutup soket, traci.close() cukup (soket sudah None, tinggal menunggu proses). Bila pengiriman
    perintah tutup gagal (soket mati, OSError), soket ditutup langsung lalu koneksi dilepas.
    """
    try:
        traci_mod.close()
        return
    except Exception:
        pass
    try:
        conn = traci_mod.getConnection(label)
        sok = getattr(conn, "_socket", None)
        if sok is not None:
            try:
                sok.close()
            finally:
                conn._socket = None
        conn.close()
    except Exception:
        pass


SKEMA_GUI = "real world"  # nama skema bawaan sumo-gui (docs/userdoc/sumo-gui.html); belum dicek di layar


def pasang_skema_gui(traci_mod, skema: str = SKEMA_GUI) -> bool:
    """Pasang skema tampilan sumo-gui di semua view (biasanya 'View #0'). Hanya kosmetik.

    Gagal (skema tidak ada, view tidak ada, galat TraCI) -> satu baris peringatan, kembalikan False; run tetap lanjut.
    """
    try:
        view = list(traci_mod.gui.getIDList())
        if not view:
            raise RuntimeError("tidak ada view sumo-gui")
        for v in view:
            traci_mod.gui.setSchema(v, skema)
            sekarang = traci_mod.gui.getSchema(v)
            if sekarang != skema:
                raise RuntimeError(f"skema view {v} tetap {sekarang!r}")
        return True
    except Exception as e:  # noqa: BLE001 - tampilan tidak boleh menghentikan run
        print(f"peringatan: skema tampilan {skema!r} tidak terpasang ({e}); lanjut dengan skema bawaan", flush=True)
        return False


def persentil(nilai: list[float], q: float) -> float | None:
    """Persentil q (0-100), interpolasi linear (seperti numpy bawaan)."""
    if not nilai:
        return None
    x = sorted(nilai)
    pos = (len(x) - 1) * q / 100.0
    lo = math.floor(pos)
    hi = min(lo + 1, len(x) - 1)
    return x[lo] + (x[hi] - x[lo]) * (pos - lo)


def ringkas_tundaan(
    trip: Mapping[str, tuple[float, float]],
    berangkat_rencana: Mapping[str, float],
    belum_masuk: list[str],
    t_akhir: float,
    pemanasan: float,
) -> dict:
    """Tundaan per kendaraan (K16) untuk kendaraan dengan depart rencana di [pemanasan, t_akhir - 1].

    trip: id -> (tundaan_s, tunggu_s) dari tripinfo (sudah termasuk departDelay; selesai maupun belum).
    Kendaraan belum masuk jaringan: tundaan = tunggu = t_akhir - depart rencana.
    """
    tunda, tunggu = [], []
    tanpa_data = 0
    belum = set(belum_masuk)
    for vid, d in berangkat_rencana.items():
        if d < pemanasan or d > t_akhir - 1.0:
            continue
        if vid in trip:
            a, b = trip[vid]
        elif vid in belum:
            a = b = t_akhir - d
        else:
            tanpa_data += 1
            continue
        tunda.append(a)
        tunggu.append(b)
    return {
        "kendaraan_dinilai": len(tunda),
        "kendaraan_tanpa_data": tanpa_data,
        "tundaan_rata_s": sum(tunda) / len(tunda) if tunda else None,
        "tunggu_p95_s": persentil(tunggu, 95),
        "tunggu_rata_s": sum(tunggu) / len(tunggu) if tunggu else None,
    }


def _rata_berhenti(trip, berangkat_rencana, berhenti, belum_masuk, t_akhir, pemanasan) -> float | None:
    """Rata-rata jumlah berhenti pada kendaraan yang dinilai (kriteria sama dengan `ringkas_tundaan`)."""
    nilai = []
    belum = set(belum_masuk)
    for vid, d in berangkat_rencana.items():
        if d < pemanasan or d > t_akhir - 1.0:
            continue
        if vid in trip:
            nilai.append(float(berhenti.get(vid, 0)))
        elif vid in belum:
            nilai.append(0.0)
    return sum(nilai) / len(nilai) if nilai else None


def metrik_per_kaki(
    trip: Mapping[str, tuple[float, float]],
    berangkat_rencana: Mapping[str, float],
    kaki_asal: Mapping[str, str],
    belum_masuk: list[str],
    t_akhir: float,
    pemanasan: float,
    merah_terlama: Mapping[str, float] | None = None,
    antrean_terpanjang: Mapping[str, float] | None = None,
    kaki=KAKI,
    berhenti: Mapping[str, float] | None = None,
) -> dict:
    """Metrik per kaki asal, definisi sama dengan metrik total (`ringkas_tundaan` pada kendaraan kaki itu saja).

    kaki_asal: id -> kaki asal (U/T/S/B). merah_terlama / antrean_terpanjang: kaki -> nilai yang sudah diukur
    pembungkus (merah terlama sepanjang run seperti total; antrean sebenarnya setelah pemanasan).
    berhenti: id -> jumlah berhenti (waitingCount tripinfo). Bila diberikan, tiap kaki mendapat `berhenti_rata`
    (rata-rata pada kendaraan yang dinilai, belum masuk = 0). None (bawaan) = kunci itu tidak ada.
    """
    hasil = {}
    for k in kaki:
        sub = {vid: d for vid, d in berangkat_rencana.items() if kaki_asal.get(vid) == k}
        r = ringkas_tundaan(trip, sub, belum_masuk, t_akhir, pemanasan)
        r["merah_terlama_teramati_s"] = (merah_terlama or {}).get(k)
        r["antrean_terpanjang_m"] = (antrean_terpanjang or {}).get(k)
        if berhenti is not None:
            r["berhenti_rata"] = _rata_berhenti(trip, sub, berhenti, belum_masuk, t_akhir, pemanasan)
        hasil[k] = r
    return hasil


def ringkas_keadilan(per_kaki: Mapping[str, Mapping], kendaraan_tanpa_kaki: int = 0) -> dict:
    """Kaki dengan tundaan rata-rata terburuk/terbaik dan rasio terburuk/terbaik (None bila terbaik 0 atau kosong).

    Seri: kaki pertama menurut urutan dict (urutan KAKI).
    """
    nilai = {k: v.get("tundaan_rata_s") for k, v in per_kaki.items() if v.get("tundaan_rata_s") is not None}
    hasil = {"kaki_terburuk": None, "tundaan_kaki_terburuk_s": None, "kaki_terbaik": None,
             "tundaan_kaki_terbaik_s": None, "rasio_tundaan_kaki": None,
             "kendaraan_tanpa_kaki": kendaraan_tanpa_kaki}
    if not nilai:
        return hasil
    buruk = max(nilai, key=lambda k: nilai[k])
    baik = min(nilai, key=lambda k: nilai[k])
    hasil.update(kaki_terburuk=buruk, tundaan_kaki_terburuk_s=nilai[buruk], kaki_terbaik=baik,
                 tundaan_kaki_terbaik_s=nilai[baik],
                 rasio_tundaan_kaki=nilai[buruk] / nilai[baik] if nilai[baik] > 0 else None)
    return hasil


def kaki_dari_rute(rute_attr: str | None, edges: str | None) -> str | None:
    """Kaki asal dari edge pertama rute ('U_masuk T_keluar' -> 'U'); cadangan: awalan id rute ('U_lurus' -> 'U')."""
    for teks in (edges.split()[0] if edges and edges.split() else None, rute_attr):
        if teks:
            k = teks.split("_")[0]
            if k in KAKI:
                return k
    return None


# ================================================================= bagian TraCI
def baca_rute(rute: Path) -> tuple[dict[str, str], dict[str, float]]:
    """(id -> kelas/vType, id -> depart rencana) dari berkas rute."""
    kelas, depart = {}, {}
    for v in ET.parse(rute).getroot().iter("vehicle"):
        kelas[v.get("id")] = v.get("type")
        depart[v.get("id")] = float(v.get("depart"))
    return kelas, depart


def baca_kaki_asal(rute: Path) -> dict[str, str]:
    """id -> kaki asal (U/T/S/B) dari edge pertama rute kendaraan (rute bernama atau <route> di dalam <vehicle>)."""
    akar = ET.parse(rute).getroot()
    edges_rute = {r.get("id"): r.get("edges") for r in akar.iter("route") if r.get("id")}
    hasil = {}
    for v in akar.iter("vehicle"):
        dalam = v.find("route")
        edges = dalam.get("edges") if dalam is not None else edges_rute.get(v.get("route"))
        k = kaki_dari_rute(v.get("route"), edges)
        if k is not None:
            hasil[v.get("id")] = k
    return hasil


def baca_tripinfo(path: Path) -> dict[str, tuple[float, float]]:
    """id -> (timeLoss + departDelay, waitingTime + departDelay)."""
    hasil = {}
    for e in ET.parse(path).getroot().iter("tripinfo"):
        dd = float(e.get("departDelay", 0))
        hasil[e.get("id")] = (float(e.get("timeLoss", 0)) + dd, float(e.get("waitingTime", 0)) + dd)
    return hasil


def baca_berhenti(path: Path) -> dict[str, int]:
    """id -> waitingCount (berapa kali kendaraan berhenti) dari tripinfo."""
    return {e.get("id"): int(float(e.get("waitingCount", 0))) for e in ET.parse(path).getroot().iter("tripinfo")}


def _jadikan_json(obj):
    if is_dataclass(obj):
        return asdict(obj)
    if isinstance(obj, Mapping):
        return {str(k): _jadikan_json(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_jadikan_json(v) for v in obj]
    if isinstance(obj, (int, float, str, bool)) or obj is None:
        return obj
    return repr(obj)


class PerekamDeret:
    """Rekam deret waktu ringkas untuk diagram: fase (hanya saat berubah) dan antrean tiap `langkah_s` detik.

    Waktu relatif ke awal masa ukur (t_sim - pemanasan). Fase 0-3 berurutan U, T, S, B. Tanpa TraCI.
    """

    def __init__(self, pemanasan: float, langkah_s: int = 5):
        self.t0 = float(pemanasan)
        self.langkah_s = langkah_s
        self.fase: list[list] = []
        self.antrean_m: dict[str, list[float]] = {k: [] for k in KAKI}
        self._lalu = None
        self._berikut = float(langkah_s)

    def catat_fase(self, t: float, fase: int, tahap: str) -> None:
        if (fase, tahap) != self._lalu:
            self.fase.append([round(t - self.t0 - (0.0 if self._lalu is not None else 1.0), 1), fase, tahap])
            self._lalu = (fase, tahap)

    def catat_antrean(self, t: float, antrean: Mapping) -> None:
        rel = t - self.t0
        if rel >= self._berikut - 1e-9:
            self._berikut += self.langkah_s
            for k in KAKI:
                self.antrean_m[k].append(round(float(antrean.get(k, 0.0)), 1))

    def hasil(self) -> dict:
        return {"t0": self.t0, "langkah_s": self.langkah_s, "fase": self.fase, "antrean_m": self.antrean_m}


def jalankan(
    algoritma: Algoritma,
    rute: Path,
    label: str,
    varian: str = "ikut_lampu",
    akhir: float = 4200.0,
    pemanasan: float = 600.0,
    seed_sumo: int = 0,
    jenis_zona: str = "kamera",
    galat=None,
    param_lampu: ParamLampu = ParamLampu(),
    folder_hasil: Path | None = None,
    resolusi: float = 0.8,
    detektor: Path | None = None,
    info_tambahan: Mapping | None = None,
    label_traci: str = "default",
    fase_log: str = "csv",
    tulis_json: bool = True,
    gui: bool = False,
    jeda_ms: float = 0.0,
    opsi_isi: Mapping | None = None,
    kemajuan=None,
    catat_berhenti: bool = False,
    catat_deret: bool = False,
) -> dict:
    """Jalankan satu simulasi. Hasil ringkas ditulis ke <folder_hasil>/run_<label>.json dan fase_<label>.csv.

    label_traci: label koneksi TraCI (port dipilih otomatis oleh traci.start, dicoba ulang dengan port lain bila gagal).
    fase_log: 'csv' (bawaan), 'gz' (fase_<label>.csv.gz), atau 'tidak' (log perpindahan fase tidak ditulis).
    tulis_json: False = run_<label>.json tidak ditulis (pemanggil menulis sendiri, mis. pelari eksperimen).
    opsi_isi: definisi isi zona untuk Sensor, {"isi_celah_m": .., "isi_pita_m": ..}; None/kosong = bawaan sensor.py
         (setara QueueMeter, D2). {"isi_celah_m": 10, "isi_pita_m": 0} = definisi lama (16 Nov 2026).
    kemajuan: callback kemajuan(t_sim) dipanggil tiap 60 detik simulasi (bawaan None = tidak ada).
    catat_berhenti: True = metrik_per_kaki tiap kaki mendapat `berhenti_rata` (dari waitingCount tripinfo); bawaan
         False = keluaran sama seperti sebelumnya.
    catat_deret: True = hasil["deret"] berisi urutan fase dan antrean tiap 5 detik selama masa ukur (lihat
         PerekamDeret); bawaan False = keluaran sama seperti sebelumnya.
    gui: True = tampilkan di sumo-gui (langsung berjalan, jeda `jeda_ms` ms per langkah, jendela tetap terbuka di
         akhir; ringkasan baru dihitung setelah jendela ditutup). Tiap perpindahan fase dicetak satu baris ke konsol.
         Bila jendela ditutup di tengah run: koneksi ditutup, tidak ada berkas hasil, lalu `JendelaDitutup` dilempar.
    """
    if fase_log not in ("csv", "gz", "tidak"):
        raise ValueError(f"fase_log harus 'csv', 'gz', atau 'tidak', bukan {fase_log!r}")
    from buat_detektor import BERKAS_DETEKTOR, PANJANG_ZONA_IDEAL, panjang_lajur
    from buat_permintaan import VTYPE
    from sensor import PembacaTraci, Sensor, hitung_antrean
    from sumo_umum import FOLDER_JARINGAN, FOLDER_SUMO, perintah_sumo, siapkan_path_sumo
    from ukur import baca_pcu, baca_statistik

    siapkan_path_sumo()
    import traci
    from traci.exceptions import FatalTraCIError

    folder_hasil = Path(folder_hasil or FOLDER_SUMO / "hasil" / "runs")
    folder_hasil.mkdir(parents=True, exist_ok=True)
    detektor = Path(detektor or BERKAS_DETEKTOR)
    net = FOLDER_JARINGAN / f"simpang_{varian}.net.xml"
    panjang = panjang_lajur(net)
    panjang_zona = _panjang_zona_dari_detektor(detektor, jenis_zona) or PANJANG_ZONA_IDEAL
    kelas_kendaraan, depart_rencana = baca_rute(rute)
    kaki_asal = baca_kaki_asal(rute)
    panjang_kelas = {k: float(v["length"]) for k, v in VTYPE.items()}
    pcu = baca_pcu()
    lajur_masuk = {f"{k}_masuk_{i}": k for k in KAKI for i in (0, 1)}

    opsi_isi = {k: float(v) for k, v in (opsi_isi or {}).items() if v is not None}
    sensor = Sensor(panjang_zona, galat, pcu, **opsi_isi)
    pengendali = PengendaliLampu(algoritma, param_lampu)
    dt = 1.0
    perekam = PerekamDeret(pemanasan) if catat_deret else None
    antrean_langkah: dict[str, float] = {}

    antrean_maks = {k: 0.0 for k in KAKI}  # antrean sebenarnya (seluruh lajur), setelah pemanasan
    antrean_jumlah = {k: 0.0 for k in KAKI}
    n_langkah_ukur = 0
    lewat_benar = {k: 0 for k in KAKI}  # kendaraan melewati garis henti (sebenarnya) setelah pemanasan
    keluar_sensor_awal = None
    selisih_antrean = {k: 0.0 for k in KAKI}  # |antrean sensor - antrean sebenarnya terpotong zona|
    lajur_lalu: dict[str, str] = {}
    berangkat = tiba = teleport = tabrakan_kendaraan = 0

    t0 = time.perf_counter()
    putus_di = None  # detik simulasi saat koneksi sumo-gui putus (jendela ditutup), hanya bila gui
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=gui) as tmp:
        trip_xml = Path(tmp) / "trip.xml"
        stat_xml = Path(tmp) / "stat.xml"
        cmd = perintah_sumo(net, rute, akhir, resolusi, seed_sumo, [
            "--additional-files", str(detektor),
            "--tripinfo-output", str(trip_xml), "--tripinfo-output.write-unfinished", "true",
            "--statistic-output", str(stat_xml),
        ], gui=gui, jeda_ms=jeda_ms)
        traci.start(cmd, label=label_traci)
        t = 0.0
        try:
            if gui:
                pasang_skema_gui(traci)
            traci.trafficlight.setPhase(ID_SIMPANG, pengendali.indeks_tls())
            traci.trafficlight.setPhaseDuration(ID_SIMPANG, DURASI_TAHAN)
            pembaca = PembacaTraci(traci, jenis_zona, panjang, kelas_kendaraan, panjang_kelas)
            pembaca.mulai()
            t = traci.simulation.getTime()
            kemajuan_berikut = 60.0
            while t < akhir - 1e-9:
                traci.simulationStep()
                t = traci.simulation.getTime()
                if kemajuan is not None and t >= kemajuan_berikut - 1e-9:
                    kemajuan(t)
                    kemajuan_berikut = (t // 60.0 + 1.0) * 60.0
                data = pembaca.baca()
                berangkat += data.berangkat
                tiba += data.tiba
                teleport += data.teleport
                tabrakan_kendaraan += data.tabrakan_kendaraan
                sensor.perbarui(t, dt, data.zona, data.e1)
                pengendali.maju(dt)
                n_log = len(pengendali.log)
                if pengendali.langkah(t, lambda st: sensor.bacaan(**st)):
                    traci.trafficlight.setPhase(ID_SIMPANG, pengendali.indeks_tls())
                    traci.trafficlight.setPhaseDuration(ID_SIMPANG, DURASI_TAHAN)
                if gui and len(pengendali.log) > n_log:
                    berikut = pengendali.kaki[(pengendali.fase + 1) % len(pengendali.kaki)]
                    print(baris_status(pengendali.log[-1], berikut, getattr(pengendali.keadaan, "mode", None)),
                          flush=True)

                # ukuran sebenarnya (bukan dari sensor)
                ukur = t > pemanasan
                for vid, lane in data.posisi_lajur.items():
                    lalu = lajur_lalu.get(vid)
                    if lalu in lajur_masuk and lane not in lajur_masuk and ukur:
                        lewat_benar[lajur_masuk[lalu]] += 1
                lajur_lalu = data.posisi_lajur
                if ukur:
                    if perekam is not None:
                        perekam.catat_fase(t, pengendali.fase, pengendali.tahap)
                    if keluar_sensor_awal is None:
                        keluar_sensor_awal = {k: sensor.kk[k].keluar_total for k in KAKI}
                    n_langkah_ukur += 1
                    for k in KAKI:
                        m = max(hitung_antrean(isi, math.inf, pcu)[0] for isi in data.lajur[k].values())
                        antrean_maks[k] = max(antrean_maks[k], m)
                        antrean_jumlah[k] += m
                        m_zona = max(hitung_antrean(isi, panjang_zona, pcu)[0] for isi in data.lajur[k].values())
                        selisih_antrean[k] += abs(sensor.kk[k].antrean_meter - m_zona)
                        if perekam is not None:
                            antrean_langkah[k] = m
                    if perekam is not None:
                        perekam.catat_antrean(t, antrean_langkah)
            t_akhir = traci.simulation.getTime()
            di_jaringan = traci.vehicle.getIDCount()
            belum_masuk = list(traci.simulation.getPendingVehicles())
            if gui:
                print("simulasi selesai; tutup jendela sumo-gui untuk menghitung ringkasan", flush=True)
        except (FatalTraCIError, OSError):
            if not gui:
                raise
            putus_di = t
        finally:
            if putus_di is None:
                traci.close()
            else:
                tutup_setelah_putus(traci, label_traci)
        if putus_di is not None:
            raise JendelaDitutup(putus_di)
        detik_nyata = time.perf_counter() - t0
        trip = baca_tripinfo(trip_xml)
        berhenti = baca_berhenti(trip_xml) if catat_berhenti else None
        statistik = baca_statistik(stat_xml)

    dicoba = sum(1 for d in depart_rencana.values() if d <= t_akhir - 1.0)
    jam_ukur = max(t_akhir - pemanasan, 1e-9) / 3600.0
    keluar_sensor = {k: sensor.kk[k].keluar_total - (keluar_sensor_awal or {}).get(k, 0) for k in KAKI}
    hijau_per_kaki: dict[str, list[float]] = {k: [] for k in KAKI}
    for e in pengendali.log:
        hijau_per_kaki[e.kaki].append(e.lama_hijau_s)
    ringkas_total = ringkas_tundaan(trip, depart_rencana, belum_masuk, t_akhir, pemanasan)
    per_kaki = metrik_per_kaki(
        trip, depart_rencana, kaki_asal, belum_masuk, t_akhir, pemanasan,
        merah_terlama=dict(zip(pengendali.kaki, pengendali.merah_terlama_per_kaki)), antrean_terpanjang=antrean_maks,
        berhenti=berhenti,
    )
    tanpa_kaki = ringkas_total["kendaraan_dinilai"] - sum(v["kendaraan_dinilai"] for v in per_kaki.values())
    hasil = {
        "label": label,
        "algoritma": algoritma.nama,
        "param_algoritma": _jadikan_json(algoritma.param),
        "rute": str(rute),
        "varian": varian,
        "akhir_s": akhir,
        "pemanasan_s": pemanasan,
        "seed_sumo": seed_sumo,
        "resolusi_lateral": resolusi,
        "zona": {"jenis": jenis_zona, "panjang_m": panjang_zona, "isi_celah_m": sensor.isi_celah_m,
                 "isi_pita_m": sensor.isi_pita_m, "isi_jumlah_pita": sensor.n_pita_isi},
        "galat": _jadikan_json(galat) if galat is not None else "ideal",
        "param_lampu": asdict(param_lampu),
        "detik_nyata": round(detik_nyata, 1),
        "metrik": {
            **ringkas_total,
            "antrean_terpanjang_m": max(antrean_maks.values()),
            "antrean_terpanjang_per_kaki_m": antrean_maks,
            "antrean_rata_per_kaki_m": {k: v / max(n_langkah_ukur, 1) for k, v in antrean_jumlah.items()},
            "lolos_per_jam": sum(lewat_benar.values()) / jam_ukur,
            "lolos_per_jam_per_kaki": {k: v / jam_ukur for k, v in lewat_benar.items()},
            "teleport": teleport,
            "tabrakan_statistik": int(float(statistik.get("safety", {}).get("collisions", 0))),
            "tabrakan_kendaraan_langkah": tabrakan_kendaraan,
        },
        # per kaki asal (dari edge pertama rute); tundaan/tunggu/dinilai dan antrean setelah pemanasan, merah terlama
        # sepanjang run (sama dengan lampu.merah_terlama_teramati_s)
        "metrik_per_kaki": per_kaki,
        "keadilan_kaki": ringkas_keadilan(per_kaki, tanpa_kaki),
        "kekekalan": {
            "dibangkitkan_sampai_langkah_akhir": dicoba,
            "berangkat": berangkat, "tiba": tiba, "di_jaringan": di_jaringan, "belum_masuk": len(belum_masuk),
            "selisih": dicoba - (tiba + di_jaringan + len(belum_masuk)),
            "t_akhir": t_akhir,
        },
        "lampu": {
            "perpindahan": len(pengendali.log),
            "keputusan_algoritma": pengendali.n_keputusan,
            "pindah_per_alasan": pengendali.n_pindah_alasan,
            "hijau_rata_per_kaki_s": {k: (sum(v) / len(v) if v else None) for k, v in hijau_per_kaki.items()},
            "merah_terlama_teramati_s": pengendali.merah_terlama_teramati,
            "hijau_min_teramati_s": min((e.lama_hijau_s for e in pengendali.log), default=None),
            "hijau_maks_teramati_s": max((e.lama_hijau_s for e in pengendali.log), default=None),
        },
        "diagnosa_sensor": {
            "keterangan": "setelah pemanasan; antrean sebenarnya dipotong panjang zona; keluar sensor vs lewat garis henti",
            "selisih_antrean_rata_m": {k: v / max(n_langkah_ukur, 1) for k, v in selisih_antrean.items()},
            "rasio_keluar_sensor": {k: (keluar_sensor[k] / lewat_benar[k] if lewat_benar[k] else None) for k in KAKI},
        },
        "statistik_sumo": {k: statistik.get(k) for k in ("vehicles", "teleports", "safety")},
    }
    if perekam is not None:
        hasil["deret"] = perekam.hasil()
    if info_tambahan:
        hasil["info"] = _jadikan_json(info_tambahan)
    if tulis_json:
        (folder_hasil / f"run_{label}.json").write_text(json.dumps(hasil, indent=2, ensure_ascii=False),
                                                         encoding="utf-8")
    if fase_log != "tidak":
        tulis_log_fase(pengendali.log, folder_hasil / f"fase_{label}.csv{'.gz' if fase_log == 'gz' else ''}")
    return hasil


def tulis_log_fase(log: list[Perpindahan], path: Path) -> None:
    """Log perpindahan fase (waktu, kaki, lama hijau, alasan); dikompres gzip bila nama berakhiran .gz."""
    import gzip

    buka = gzip.open if str(path).endswith(".gz") else open
    with buka(path, "wt", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["waktu_s", "kaki", "lama_hijau_s", "alasan"])
        for e in log:
            w.writerow([f"{e.waktu:.0f}", e.kaki, f"{e.lama_hijau_s:.0f}", e.alasan])


def _panjang_zona_dari_detektor(detektor: Path, jenis: str) -> float | None:
    """Panjang zona E2 (endPos - pos) dari detektor.add.xml untuk jenis 'kamera'/'ideal'."""
    for d in ET.parse(detektor).getroot().iter("laneAreaDetector"):
        if d.get("id", "").startswith(f"e2_{jenis}_"):
            return float(d.get("endPos")) - float(d.get("pos"))
    return None
