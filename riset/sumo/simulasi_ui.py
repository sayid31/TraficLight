"""Antarmuka baris perintah simulasi untuk dashboard (bagian G): periksa, rencana, jalankan.

Semua keluaran ke stdout berupa JSON satu baris (JSONL). Jalur absolut tidak pernah dicetak.

    python sumo/simulasi_ui.py periksa
    python sumo/simulasi_ui.py rencana --masukan s.json
    python sumo/simulasi_ui.py jalankan --masukan s.json --keluar hasil.json

Masukan (versi 1): per kaki U/T/S/B arus kend/jam per jenis (motor, mobil, bus, truk), belok % (kiri, lurus, kanan),
sumber (manual/hipotesis/kamera); algoritma (waktu_tetap, teraktuasi, max_pressure, hibrida); seed (1-5 bilangan);
pemanasan_s 600; ukur_s 1800 atau 3600. Nilai lain untuk pemanasan/ukur hanya dengan `--izinkan-uji` atau env
SIMULASI_UJI=1 (uji singkat).

Y per kaki = q_PCU / 1978 (arus jenuh per kaki 5100 kend/jam komposisi utama = 1978 PCU/jam, PCU placeholder, jadi
angka ini perkiraan). Y total >= 1 ditolak (LEWAT_JENUH).

Kode galat (exit): MASUKAN_TIDAK_SAH 2, LEWAT_JENUH 2, ALGORITMA_TIDAK_DIKENAL 2, SUMO_TIDAK_ADA 3,
TRACI_TIDAK_ADA 3, SUMO_GALAT 4, PYTHON_GALAT 1.
"""
from __future__ import annotations

import argparse
import dataclasses
import json
import math
import os
import re
import signal
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Mapping, Sequence

sys.path.insert(0, str(Path(__file__).resolve().parent))

KAKI = ("U", "T", "S", "B")
JENIS = ("motor", "mobil", "bus", "truk")
BELOK = ("kiri", "lurus", "kanan")
SUMBER = ("manual", "hipotesis", "kamera")
ALGORITMA_SAH = ("waktu_tetap", "teraktuasi", "max_pressure", "hibrida")
UKUR_SAH = (1800.0, 3600.0)
PEMANASAN_BAKU = 600.0
MAKS_SEED = 5
MAKS_RUN = 20
ARUS_JENUH_PCU = 1978.0  # PCU/jam per kaki (= ARUS_JENUH_KAKI 5100 kend/jam, komposisi utama; PCU placeholder)
HIJAU_MIN, HIJAU_MAKS = 10.0, 60.0  # K9, sama dengan ParamLampu / waktu_tetap
LANGKAH_PROGRES_S = 60.0
KODE_EXIT = {
    "MASUKAN_TIDAK_SAH": 2, "LEWAT_JENUH": 2, "ALGORITMA_TIDAK_DIKENAL": 2,
    "SUMO_TIDAK_ADA": 3, "TRACI_TIDAK_ADA": 3, "SUMO_GALAT": 4, "PYTHON_GALAT": 1,
}


class GalatUI(Exception):
    """Galat terklasifikasi: kode (lihat KODE_EXIT) + pesan tanpa jalur absolut."""

    def __init__(self, kode: str, pesan: str, tambahan: Mapping | None = None):
        super().__init__(pesan)
        self.kode = kode
        self.pesan = pesan
        self.tambahan = dict(tambahan or {})  # kolom JSON ekstra pada baris galat (mis. y, y_total)


# ================================================================= pembantu umum
_POLA_JALUR = re.compile(r"(?:[A-Za-z]:[\\/]|/(?:mnt|home|usr|tmp|var|opt|root|Users)/)[^\s'\"]*")


def bersihkan_pesan(teks: str) -> str:
    """Hapus jalur absolut (Windows atau POSIX) dari pesan."""
    return _POLA_JALUR.sub("<jalur>", str(teks))


def _cetak(obj: Mapping, aliran=None) -> None:
    out = aliran or sys.stdout
    out.write(json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n")
    out.flush()


def _angka(v: Any, nama: str) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise GalatUI("MASUKAN_TIDAK_SAH", f"{nama} harus berupa angka")
    v = float(v)
    if not math.isfinite(v) or v < 0:
        raise GalatUI("MASUKAN_TIDAK_SAH", f"{nama} harus angka >= 0")
    return v


# ================================================================= validasi
@dataclasses.dataclass(frozen=True)
class Masukan:
    arus: dict  # kaki -> jenis -> kend/jam
    belok: dict  # kaki -> arah -> persen
    sumber: dict  # kaki -> sumber
    algoritma: tuple = ()
    seed: tuple = ()
    pemanasan_s: float = PEMANASAN_BAKU
    ukur_s: float = 1800.0


def uji_diizinkan(izinkan_uji: bool = False) -> bool:
    return bool(izinkan_uji) or os.environ.get("SIMULASI_UJI") == "1"


def validasi(data: Any, penuh: bool = True, izinkan_uji: bool = False) -> Masukan:
    """Periksa masukan. penuh=False (perintah rencana) hanya memeriksa bagian kaki."""
    if not isinstance(data, Mapping):
        raise GalatUI("MASUKAN_TIDAK_SAH", "masukan harus objek JSON")
    if data.get("versi") != 1:
        raise GalatUI("MASUKAN_TIDAK_SAH", "versi masukan harus 1")
    kaki = data.get("kaki")
    if not isinstance(kaki, Mapping) or set(kaki) != set(KAKI):
        raise GalatUI("MASUKAN_TIDAK_SAH", "kaki harus memuat tepat U, T, S, B")
    arus, belok, sumber = {}, {}, {}
    for k in KAKI:
        isi = kaki[k]
        if not isinstance(isi, Mapping):
            raise GalatUI("MASUKAN_TIDAK_SAH", f"kaki {k} harus objek")
        a = isi.get("arus_kend_jam")
        if not isinstance(a, Mapping) or set(a) - set(JENIS):
            raise GalatUI("MASUKAN_TIDAK_SAH", f"arus_kend_jam kaki {k} harus berisi {', '.join(JENIS)}")
        arus[k] = {j: _angka(a.get(j, 0.0), f"arus {j} kaki {k}") for j in JENIS}
        b = isi.get("belok_persen")
        if not isinstance(b, Mapping) or set(b) - set(BELOK) or set(b) != set(BELOK):
            raise GalatUI("MASUKAN_TIDAK_SAH", f"belok_persen kaki {k} harus berisi {', '.join(BELOK)}")
        belok[k] = {x: _angka(b[x], f"belok {x} kaki {k}") for x in BELOK}
        if abs(sum(belok[k].values()) - 100.0) > 0.5:
            raise GalatUI("MASUKAN_TIDAK_SAH", f"belok_persen kaki {k} harus berjumlah 100")
        s = isi.get("sumber", "manual")
        if s not in SUMBER:
            raise GalatUI("MASUKAN_TIDAK_SAH", f"sumber kaki {k} harus salah satu dari {', '.join(SUMBER)}")
        sumber[k] = s
    if not penuh:
        return Masukan(arus, belok, sumber)

    algo = data.get("algoritma")
    if not isinstance(algo, list) or not algo or not all(isinstance(x, str) for x in algo):
        raise GalatUI("MASUKAN_TIDAK_SAH", "algoritma harus daftar nama yang tidak kosong")
    for x in algo:
        if x not in ALGORITMA_SAH:
            raise GalatUI("ALGORITMA_TIDAK_DIKENAL", f"algoritma tidak dikenal: {x[:40]}")
    if len(set(algo)) != len(algo):
        raise GalatUI("MASUKAN_TIDAK_SAH", "algoritma tidak boleh ganda")
    seed = data.get("seed")
    if (not isinstance(seed, list) or not 1 <= len(seed) <= MAKS_SEED
            or not all(isinstance(x, int) and not isinstance(x, bool) and 0 <= x <= 1_000_000 for x in seed)):
        raise GalatUI("MASUKAN_TIDAK_SAH", f"seed harus 1-{MAKS_SEED} bilangan bulat >= 0")
    if len(set(seed)) != len(seed):
        raise GalatUI("MASUKAN_TIDAK_SAH", "seed tidak boleh ganda")
    if len(algo) * len(seed) > MAKS_RUN:
        raise GalatUI("MASUKAN_TIDAK_SAH", f"total run (algoritma x seed) maksimal {MAKS_RUN}")
    uji = uji_diizinkan(izinkan_uji)
    pemanasan = _angka(data.get("pemanasan_s", PEMANASAN_BAKU), "pemanasan_s")
    ukur = _angka(data.get("ukur_s", 1800.0), "ukur_s")
    if not uji:
        if pemanasan != PEMANASAN_BAKU:
            raise GalatUI("MASUKAN_TIDAK_SAH", f"pemanasan_s harus {PEMANASAN_BAKU:.0f}")
        if ukur not in UKUR_SAH:
            raise GalatUI("MASUKAN_TIDAK_SAH", "ukur_s harus 1800 atau 3600")
    elif ukur <= 0:
        raise GalatUI("MASUKAN_TIDAK_SAH", "ukur_s harus > 0")
    return Masukan(arus, belok, sumber, tuple(algo), tuple(seed), pemanasan, ukur)


# ================================================================= Y dan rencana
def hitung_y(m: Masukan, pcu: Mapping[str, float]) -> dict[str, float]:
    """y per kaki = q_PCU / 1978."""
    return {k: sum(m.arus[k][j] * pcu[j] for j in JENIS) / ARUS_JENUH_PCU for k in KAKI}


def rencana(m: Masukan, pcu: Mapping[str, float]) -> dict:
    """Rencana waktu tetap Webster (tanpa SUMO). Lempar GalatUI LEWAT_JENUH bila Y >= 1."""
    import buat_permintaan as bp
    from algoritma import waktu_tetap

    y = hitung_y(m, pcu)
    total = sum(y.values())
    if total >= 1.0:
        raise GalatUI("LEWAT_JENUH", f"Y total = {total:.2f} >= 1: simpang lewat jenuh, kurangi arus "
                                     f"(arus jenuh dan PCU masih perkiraan)", {"y": y, "y_total": total})
    if total <= 0:
        raise GalatUI("MASUKAN_TIDAK_SAH", "tidak ada arus (semua nol)")
    param = waktu_tetap.rencana_dari_y(y)
    dipotong = bp.rencana_webster(y, 1.0, bp.WAKTU_HILANG_FASE, HIJAU_MIN, HIJAU_MAKS)["dipotong"]
    return {
        "y": y, "y_total": total, "siklus_s": param.siklus_s,
        "hijau_s": dict(zip(KAKI, param.hijau_s)), "dipotong": bool(dipotong), "param": param,
    }


# ================================================================= rute per kaki
def bangun_kedatangan(m: Masukan, seed: int, durasi: float) -> list[tuple[float, str, str, str]]:
    """Kedatangan semua kaki (waktu, kaki, kelas, arah) dengan komposisi dan belok per kaki. Seed turunan per kaki."""
    import buat_permintaan as bp

    semua = []
    for i, k in enumerate(KAKI):
        total = sum(m.arus[k].values())
        if total <= 0:
            continue
        komposisi = {j: m.arus[k][j] / total for j in JENIS if m.arus[k][j] > 0}
        pembagian = {x: m.belok[k][x] / 100.0 for x in BELOK}
        for t, kelas, arah in bp.bangkitkan_kedatangan(total, durasi, seed * 1000 + i, komposisi, pembagian):
            semua.append((t, k, kelas, arah))
    semua.sort(key=lambda x: x[0])
    return semua


def tulis_rute_seed(m: Masukan, seed: int, durasi: float, path: Path) -> int:
    import buat_permintaan as bp

    return bp.tulis_rute(bangun_kedatangan(m, seed, durasi), path, f"simulasi_ui seed={seed} durasi={durasi:.0f} s")


# ================================================================= rangkuman
METRIK_KAKI = ("tundaan_rata_s", "tunggu_p95_s", "antrean_rata_m", "antrean_terpanjang_m", "lolos_per_jam",
               "berhenti_rata")


def ringkas_run(h: Mapping) -> dict:
    """Ambil metrik per kaki dan mutu dari satu hasil pembungkus.jalankan (catat_berhenti=True)."""
    pk = h["metrik_per_kaki"]
    m = h["metrik"]
    per_kaki = {
        k: {
            "tundaan_rata_s": pk[k]["tundaan_rata_s"],
            "tunggu_p95_s": pk[k]["tunggu_p95_s"],
            "antrean_rata_m": m["antrean_rata_per_kaki_m"][k],
            "antrean_terpanjang_m": pk[k]["antrean_terpanjang_m"],
            "lolos_per_jam": m["lolos_per_jam_per_kaki"][k],
            "berhenti_rata": pk[k].get("berhenti_rata"),
        }
        for k in KAKI
    }
    return {
        "per_kaki": per_kaki,
        "mutu": {"teleport": m["teleport"], "tabrakan": m["tabrakan_statistik"],
                 "kekekalan_selisih": h["kekekalan"]["selisih"]},
        "hijau_rata_per_kaki_s": h["lampu"]["hijau_rata_per_kaki_s"],
        "detik_nyata": h["detik_nyata"],
        **({"deret": h["deret"]} if h.get("deret") else {}),
    }


def _selang(nilai: Sequence[float | None]) -> dict:
    from jalankan_eksperimen import selang_95

    s = selang_95(nilai)
    return {"rata": s["rata"], "bawah": s["bawah"], "atas": s["atas"], "n": s["n"]}


def rangkum_algoritma(per_seed: Sequence[Mapping]) -> dict:
    """per_seed: daftar {"seed", "detik_nyata", "per_kaki", "mutu", "hijau_rata_per_kaki_s"} satu algoritma."""
    per_kaki = {
        k: {met: _selang([r["per_kaki"][k].get(met) for r in per_seed]) for met in METRIK_KAKI} for k in KAKI
    }
    hijau = {}
    for k in KAKI:
        v = [r["hijau_rata_per_kaki_s"].get(k) for r in per_seed if r["hijau_rata_per_kaki_s"].get(k) is not None]
        hijau[k] = sum(v) / len(v) if v else None
    mutu = {
        "teleport": sum(r["mutu"]["teleport"] for r in per_seed),
        "tabrakan": sum(r["mutu"]["tabrakan"] for r in per_seed),
        "kekekalan_selisih": max((abs(r["mutu"]["kekekalan_selisih"]) for r in per_seed), default=0),
    }
    seed_bersih = [{k: v for k, v in r.items() if k != "deret"} for r in per_seed]
    hasil = {"per_kaki": per_kaki, "mutu": mutu, "hijau_rata_per_kaki_s": hijau, "per_seed": seed_bersih}
    if per_seed and per_seed[0].get("deret") is not None:
        hasil["deret"] = per_seed[0]["deret"]
    return hasil


# ================================================================= param algoritma
def param_untuk(nama: str, rencana_wt):
    """Param algoritma: bawaan proyek (sama dengan pelari eksperimen), rencana waktu tetap dari Y masukan."""
    import jalankan_eksperimen as je

    sel = je.normalkan(je.Sel(nama))
    p = je.param_algoritma(sel)
    if nama == "waktu_tetap":
        return rencana_wt
    if nama == "hibrida":
        return dataclasses.replace(p, wt=rencana_wt)
    return p


# ================================================================= jalankan
def periksa_sumo() -> tuple[bool, bool, str | None]:
    """(sumo ada, traci bisa diimpor, versi SUMO) tanpa membocorkan jalur."""
    from sumo_umum import cari_biner, siapkan_path_sumo

    siapkan_path_sumo()
    ada = True
    try:
        cari_biner("sumo")
    except FileNotFoundError:
        ada = False
    try:
        import traci  # noqa: F401
        ada_traci = True
    except Exception:  # noqa: BLE001
        ada_traci = False
    versi = None
    if ada:
        try:
            import subprocess

            from sumo_umum import cari_biner as cb

            out = subprocess.run([cb("sumo"), "--version"], capture_output=True, text=True, timeout=20).stdout
            ketemu = re.search(r"sumo\s+(\d+\.\d+\.\d+)", out)
            versi = ketemu.group(1) if ketemu else None
        except Exception:  # noqa: BLE001
            versi = None
    return ada, ada_traci, versi


def jalankan_semua(m: Masukan, param_in: Mapping, aliran, jalankan_fn=None, kerja: Path | None = None) -> dict:
    """Jalankan semua run berurutan, cetak progres JSONL ke `aliran`, kembalikan dokumen hasil.

    kerja: folder untuk berkas sementara (tidak dihapus oleh fungsi ini; pemanggil yang membersihkan).
    None = TemporaryDirectory yang dihapus otomatis.
    """
    import contextlib

    from algoritma import ALGORITMA
    from pembungkus import algoritma_dari_modul
    from ukur import baca_pcu

    if jalankan_fn is None:
        from pembungkus import jalankan as jalankan_fn
    pcu = baca_pcu()
    r = rencana(m, pcu)
    akhir = m.pemanasan_s + m.ukur_s
    total = len(m.algoritma) * len(m.seed)
    hasil_alg: dict[str, list] = {n: [] for n in m.algoritma}
    i = 0
    if kerja is not None:
        Path(kerja).mkdir(parents=True, exist_ok=True)
        konteks = contextlib.nullcontext(str(kerja))
    else:
        konteks = tempfile.TemporaryDirectory(prefix="simulasi_ui_")
    with konteks as tmp:
        folder = Path(tmp)
        rute_seed = {}
        for s in m.seed:
            rute_seed[s] = folder / f"rute_s{s}.rou.xml"
            tulis_rute_seed(m, s, akhir, rute_seed[s])
        for nama in m.algoritma:
            for s in m.seed:
                i += 1
                alg = algoritma_dari_modul(ALGORITMA[nama], param_untuk(nama, r["param"]), nama)

                def maju(t, i=i, nama=nama, s=s):
                    _cetak({"jenis": "progres", "run": i, "total": total, "algoritma": nama, "seed": s,
                            "t_sim": round(float(t), 1), "t_akhir": akhir}, aliran)

                h = jalankan_fn(
                    alg, rute_seed[s], f"{nama}_s{s}", varian="ikut_lampu", akhir=akhir, pemanasan=m.pemanasan_s,
                    seed_sumo=s, jenis_zona="kamera", galat=None, folder_hasil=folder / "hasil",
                    label_traci=f"ui_{os.getpid()}_{i}", fase_log="tidak", tulis_json=False,
                    kemajuan=maju, catat_berhenti=True, catat_deret=(s == m.seed[0]),
                )
                hasil_alg[nama].append({"seed": s, **ringkas_run(h)})
    return {"versi": 1, "param": param_in,
            "algoritma": {n: rangkum_algoritma(v) for n, v in hasil_alg.items()}}


def _pasang_sinyal() -> None:
    """Ubah sinyal berhenti menjadi SystemExit agar `finally` (traci.close) berjalan dan sumo.exe ikut tutup."""

    def _berhenti(signum, _frame):
        raise SystemExit(128 + int(signum))

    for nama in ("SIGTERM", "SIGINT", "SIGBREAK"):
        sig = getattr(signal, nama, None)
        if sig is not None:
            try:
                signal.signal(sig, _berhenti)
            except (ValueError, OSError):
                pass


def _alihkan_stdout():
    """Kembalikan aliran JSONL asli; fd 1 diarahkan ke devnull agar keluaran anak (sumo) tidak mengotori JSONL."""
    try:
        asli = os.fdopen(os.dup(1), "w", encoding="utf-8", newline="\n")
        sys.stdout.flush()
        devnull = os.open(os.devnull, os.O_WRONLY)
        os.dup2(devnull, 1)
        os.close(devnull)
        return asli
    except OSError:
        return sys.stdout


# ================================================================= perintah
def _baca_masukan(path: str) -> Any:
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise GalatUI("MASUKAN_TIDAK_SAH", "berkas masukan tidak bisa dibaca atau bukan JSON") from None


def cmd_periksa(_a) -> int:
    ada, ada_traci, versi = periksa_sumo()
    _cetak({"ok": True, "sumo": ada, "traci": ada_traci, "versi_sumo": versi})
    return 0


def cmd_rencana(a) -> int:
    from ukur import baca_pcu

    m = validasi(_baca_masukan(a.masukan), penuh=False, izinkan_uji=a.izinkan_uji)
    r = rencana(m, baca_pcu())
    r.pop("param")
    _cetak({"ok": True, **r})
    return 0


def cmd_jalankan(a) -> int:
    from jalankan_eksperimen import tulis_json_atomik

    data = _baca_masukan(a.masukan)
    m = validasi(data, penuh=True, izinkan_uji=a.izinkan_uji)
    ada, ada_traci, _ = periksa_sumo()
    if not ada:
        raise GalatUI("SUMO_TIDAK_ADA", "sumo tidak ditemukan (atur SUMO_HOME atau PATH)")
    if not ada_traci:
        raise GalatUI("TRACI_TIDAK_ADA", "paket traci tidak bisa diimpor dari SUMO_HOME\\tools")
    rencana(m, _pcu())  # tolak LEWAT_JENUH sebelum memulai SUMO
    _pasang_sinyal()
    global _ALIRAN_JSONL
    aliran = _ALIRAN_JSONL = _alihkan_stdout()
    try:
        if a.kerja:
            Path(a.kerja).mkdir(parents=True, exist_ok=True)
            tempfile.tempdir = str(Path(a.kerja).resolve())  # berkas sementara pembungkus ikut ke folder kerja
        hasil = jalankan_semua(m, data, aliran, kerja=Path(a.kerja) if a.kerja else None)
    except GalatUI:
        raise
    except (SystemExit, KeyboardInterrupt):
        raise
    except Exception as e:  # noqa: BLE001
        raise _klasifikasi(e) from None
    tulis_json_atomik(Path(a.keluar), hasil)
    _cetak({"ok": True}, aliran)
    return 0


def _pcu():
    from ukur import baca_pcu

    return baca_pcu()


def _klasifikasi(e: BaseException) -> GalatUI:
    nama = type(e).__name__
    if isinstance(e, FileNotFoundError) and "SUMO" in str(e).upper():
        return GalatUI("SUMO_TIDAK_ADA", bersihkan_pesan(str(e)))
    if isinstance(e, ImportError) and "traci" in str(e).lower():
        return GalatUI("TRACI_TIDAK_ADA", bersihkan_pesan(str(e)))
    if nama in ("FatalTraCIError", "TraCIException", "ConnectionError", "BrokenPipeError") or "traci" in (
            type(e).__module__ or ""):
        return GalatUI("SUMO_GALAT", bersihkan_pesan(f"{nama}: {e}"))
    return GalatUI("PYTHON_GALAT", bersihkan_pesan(f"{nama}: {e}"))


def buat_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Simulasi lampu lalu lintas untuk dashboard (SUMO)")
    sub = p.add_subparsers(dest="perintah", required=True)
    sub.add_parser("periksa", help="cek SUMO dan traci")
    for nama in ("rencana", "jalankan"):
        s = sub.add_parser(nama)
        s.add_argument("--masukan", required=True)
        s.add_argument("--izinkan-uji", action="store_true",
                       help="izinkan pemanasan/ukur di luar nilai baku (uji singkat; juga env SIMULASI_UJI=1)")
        if nama == "jalankan":
            s.add_argument("--keluar", required=True)
            s.add_argument("--kerja", default=None,
                           help="folder berkas sementara (rute, keluaran SUMO); bawaan: folder sementara sistem")
    return p


def main(argv: Sequence[str] | None = None) -> int:
    a = buat_parser().parse_args(argv)
    try:
        return {"periksa": cmd_periksa, "rencana": cmd_rencana, "jalankan": cmd_jalankan}[a.perintah](a)
    except GalatUI as e:
        kode, pesan, ekstra = e.kode, bersihkan_pesan(e.pesan), e.tambahan
    except (SystemExit, KeyboardInterrupt):
        raise
    except Exception as e:  # noqa: BLE001
        g = _klasifikasi(e)
        kode, pesan, ekstra = g.kode, g.pesan, {}
    # stdout asli mungkin sudah dialihkan (jalankan); pakai aliran cadangan bila ada
    _cetak({"ok": False, "kode": kode, "pesan": pesan, **ekstra}, _ALIRAN_JSONL or sys.stdout)
    return KODE_EXIT.get(kode, 1)


_ALIRAN_JSONL = None

if __name__ == "__main__":
    sys.exit(main())
