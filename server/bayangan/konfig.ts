/**
 * Parameter lampu bayangan dari env (semua opsional; nilai kosong/tidak sah = bawaan). Sumber bawaan:
 *  - BAYANGAN_HIJAU_MIN 10, BAYANGAN_HIJAU_MAKS 60, BAYANGAN_KUNING 3, BAYANGAN_SEMUA_MERAH 2,
 *    BAYANGAN_INTERVAL 5, BAYANGAN_MERAH_MAKS 150: `riset/sumo/pembungkus.py` `ParamLampu` (K9).
 *  - BAYANGAN_AMBANG_MP 2 (kendaraan): `riset/sumo/algoritma/max_pressure.py` `AMBANG_AWAL["pcu"]` = 2 (usulan, belum
 *    disetel). Python memakai % zona; di sini antrean model dalam kendaraan, jadi dipakai ambang satuan hitungan.
 *  - BAYANGAN_HIJAU_TIMER 20: `riset/sumo/algoritma/waktu_tetap.py` `param_awal()` (Webster X=0,75 simetris, s=5100
 *    kend/jam -> hijau 18,3 s dibulatkan ke 20 s per kaki).
 *  - BAYANGAN_ARUS_JENUH 5100 kend/jam: `riset/sumo/buat_permintaan.py` `ARUS_JENUH_KAKI` (= 1978 PCU/jam pada komposisi
 *    utama, angka di plan bayangan). Satuan kendaraan karena masukan kamera dihitung per kendaraan.
 *  - BAYANGAN_HILANG_AWAL 3 dan BAYANGAN_KURAS_KUNING 1: asumsi Python `WAKTU_HILANG_FASE = kuning + semua merah`
 *    ("hilang awal hijau ~ manfaat kuning"), jadi hijau efektif = lama hijau.
 *  - BAYANGAN_PUTUS_S 5 dan BAYANGAN_PULIH_S 30: keputusan pemilik 10 Des.
 *  - BAYANGAN_URUTAN `tekanan` (bawaan; fase bertekanan terbesar) atau `tetap` (urutan lama) dan
 *    BAYANGAN_TUNGGU_MAKS 120 detik (pengaman tunggu): keputusan pemilik 25 Des 2026.
 */
import { PARAM_LAMPU_BAWAAN, type ParamBayangan, type UrutanFase } from './mesin';

/** Pengaman tunggu (detik): kaki merah lebih lama dari ini dipilih apa pun tekanannya (keputusan pemilik 25 Des 2026). */
export const TUNGGU_MAKS_S = 120;
/** Produksi: Max Pressure memilih fase bertekanan terbesar; 'tetap' = urutan lama (paritas Python). */
export const URUTAN_BAWAAN: UrutanFase = 'tekanan';

export const PARAM_BAYANGAN_BAWAAN: ParamBayangan = {
  lampu: { ...PARAM_LAMPU_BAWAAN },
  mp: { ambang: 2, pindahBilaKosong: true },
  timerHijauS: 20,
  antrean: { arusJenuhKendJam: 5100, hilangAwalS: 3, kurasSaatKuning: true },
  putusS: 5,
  pulihS: 30,
  urutan: URUTAN_BAWAAN,
  tungguMaksS: TUNGGU_MAKS_S,
};

type Env = Record<string, string | undefined>;

function angka(env: Env, k: string, bawaan: number, min: number, maks: number): number {
  const v = env[k]?.trim();
  if (!v) return bawaan;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= maks ? n : bawaan;
}

function saklar(env: Env, k: string, bawaan: boolean): boolean {
  const v = env[k]?.trim().toLowerCase();
  if (!v) return bawaan;
  if (['1', 'true', 'ya', 'on'].includes(v)) return true;
  if (['0', 'false', 'tidak', 'off'].includes(v)) return false;
  return bawaan;
}

function urutanFase(env: Env, bawaan: UrutanFase): UrutanFase {
  const v = env.BAYANGAN_URUTAN?.trim().toLowerCase();
  return v === 'tetap' || v === 'tekanan' ? v : bawaan;
}

/** Baca parameter. Hijau maks < hijau min = keduanya bawaan (pasangan tidak sah). */
export function paramBayangan(env: Env = process.env): ParamBayangan {
  const b = PARAM_BAYANGAN_BAWAAN;
  let hijauMin = angka(env, 'BAYANGAN_HIJAU_MIN', b.lampu.hijauMin, 1, 600);
  let hijauMaks = angka(env, 'BAYANGAN_HIJAU_MAKS', b.lampu.hijauMaks, 1, 600);
  if (hijauMaks < hijauMin) {
    hijauMin = b.lampu.hijauMin;
    hijauMaks = b.lampu.hijauMaks;
  }
  return {
    lampu: {
      hijauMin,
      hijauMaks,
      kuning: angka(env, 'BAYANGAN_KUNING', b.lampu.kuning, 0, 30),
      semuaMerah: angka(env, 'BAYANGAN_SEMUA_MERAH', b.lampu.semuaMerah, 0, 30),
      intervalKeputusan: angka(env, 'BAYANGAN_INTERVAL', b.lampu.intervalKeputusan, 1, 60),
      merahMaks: angka(env, 'BAYANGAN_MERAH_MAKS', b.lampu.merahMaks, 10, 3600),
    },
    mp: {
      ambang: angka(env, 'BAYANGAN_AMBANG_MP', b.mp.ambang, 0, 1000),
      pindahBilaKosong: b.mp.pindahBilaKosong,
    },
    timerHijauS: angka(env, 'BAYANGAN_HIJAU_TIMER', b.timerHijauS, 1, 600),
    antrean: {
      arusJenuhKendJam: angka(env, 'BAYANGAN_ARUS_JENUH', b.antrean.arusJenuhKendJam, 1, 50_000),
      hilangAwalS: angka(env, 'BAYANGAN_HILANG_AWAL', b.antrean.hilangAwalS, 0, 60),
      kurasSaatKuning: saklar(env, 'BAYANGAN_KURAS_KUNING', b.antrean.kurasSaatKuning),
    },
    putusS: angka(env, 'BAYANGAN_PUTUS_S', b.putusS, 1, 600),
    pulihS: angka(env, 'BAYANGAN_PULIH_S', b.pulihS, 1, 3600),
    urutan: urutanFase(env, b.urutan),
    tungguMaksS: angka(env, 'BAYANGAN_TUNGGU_MAKS', b.tungguMaksS, 10, 3600),
  };
}
