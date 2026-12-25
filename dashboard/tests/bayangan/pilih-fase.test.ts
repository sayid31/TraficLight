/** Max Pressure memilih fase sendiri (urutan 'tekanan', 25 Des 2026): aturan, pengaman tunggu, log, konfigurasi. */
import { describe, expect, test } from 'bun:test';
import { PARAM_BAYANGAN_BAWAAN, paramBayangan } from '../../server/bayangan/konfig';
import type { KakiMasukan } from '../../server/bayangan/kontrak';
import { barisDariMesin, ringkas } from '../../server/bayangan/log-keputusan';
import {
  lampuAwal,
  MesinBayangan,
  type ParamBayangan,
  putuskanTekanan,
  type StatusKamera,
} from '../../server/bayangan/mesin';

const P: ParamBayangan = PARAM_BAYANGAN_BAWAAN;
const ARAH = ['U', 'T', 'S', 'B'];
const sehat: StatusKamera[] = ['sehat', 'sehat', 'sehat', 'sehat'];

/** Mesin 4 kaki yang sudah memakai Max Pressure (kamera sehat >= pulihS) dengan fase Utara hijau di awal. */
function mesinMp(p: ParamBayangan = P): MesinBayangan {
  const m = new MesinBayangan(4, { ...p, pulihS: 1 });
  m.langkah({ datang: [0, 0, 0, 0], status: sehat }); // detik 1: target MP; mode resmi menyusul di batas fase
  m.mode.mode = 'max-pressure';
  return m;
}

function k(fase: number, lamaTahap: number, lamaMerah = [0, 0, 0, 0]) {
  const l = lampuAwal(4);
  l.fase = fase;
  l.lamaTahap = lamaTahap;
  l.lamaMerah = lamaMerah;
  return l;
}

describe('putuskanTekanan (aturan)', () => {
  test('tekanan: selisih >= ambang -> pilih terbesar (melompati kaki lain); di bawah ambang -> pertahankan', () => {
    expect(putuskanTekanan(k(0, 10), [1, 2, 3, 9], P)).toMatchObject({
      pindah: true,
      ke: 3,
      aturan: 'tekanan',
    });
    expect(putuskanTekanan(k(0, 10), [3, 4, 4.9, 4], P)).toMatchObject({
      pindah: false,
      ke: 0,
      aturan: 'pertahankan',
    });
    // tepat di ambang (2) = pindah (>=)
    expect(putuskanTekanan(k(0, 10), [3, 5, 0, 0], P)).toMatchObject({ pindah: true, ke: 1 });
  });

  test('seri: fase sekarang dipertahankan; antar kaki lain indeks terkecil', () => {
    expect(
      putuskanTekanan(k(1, 10), [4, 4, 4, 4], { ...P, mp: { ...P.mp, ambang: 0 } }),
    ).toMatchObject({
      pindah: false,
      ke: 1,
    });
    expect(putuskanTekanan(k(2, 10), [9, 9, 1, 9], P)).toMatchObject({ pindah: true, ke: 0 });
  });

  test('hijau kosong + kaki lain > 0 -> pindah walau di bawah ambang; semua kosong -> pertahankan', () => {
    expect(putuskanTekanan(k(0, 10), [0, 0.5, 0, 0], P)).toMatchObject({
      pindah: true,
      ke: 1,
      aturan: 'hijau-kosong',
    });
    expect(putuskanTekanan(k(0, 10), [0, 0, 0, 0], P)).toMatchObject({ pindah: false, ke: 0 });
  });

  test('hijau maks: pindah hanya bila ada kaki lain > 0, selisih kecil pun', () => {
    expect(putuskanTekanan(k(0, 60), [5, 5.5, 0, 0], P)).toMatchObject({
      pindah: true,
      ke: 1,
      aturan: 'hijau-maks',
      lamaS: 60,
    });
    expect(putuskanTekanan(k(0, 60), [5, 0, 0, 0], P)).toMatchObject({ pindah: false });
    expect(putuskanTekanan(k(0, 59), [5, 5.5, 0, 0], P)).toMatchObject({ pindah: false });
  });

  test('pengaman tunggu: > 120 dtk dipilih, yang terlama dulu, apa pun tekanan (juga 0)', () => {
    expect(putuskanTekanan(k(0, 10, [0, 100, 121, 130]), [9, 0, 0, 0], P)).toMatchObject({
      pindah: true,
      ke: 3,
      aturan: 'pengaman-tunggu',
      lamaS: 130,
    });
    // tepat 120 belum dipakai
    expect(putuskanTekanan(k(0, 10, [0, 120, 0, 0]), [9, 0, 0, 0], P).pindah).toBe(false);
  });
});

describe('MesinBayangan urutan tekanan', () => {
  test('Barat padat setelah Utara -> Barat dipilih melompati Timur/Selatan; log + teks Indonesia', () => {
    const m = mesinMp();
    for (let t = 0; t < 40 && m.riwayat.length === 0; t++)
      m.langkah({ datang: [0.2, 0, 0, 0.9], status: sehat });
    expect(m.riwayat.length).toBe(1);
    const kaki: KakiMasukan[] = ARAH.map((a) => ({
      arah: a,
      kameraId: a,
      nama: null,
      kamera: 'sehat',
      adaPenanda: true,
    }));
    const b = barisDariMesin('sp', 1, m, kaki, null);
    expect(b).toMatchObject({ fasePrev: 'U', faseDipilih: 'B', jenis: 'hijau-kosong' });
    expect(b?.alasan).toMatch(/^Barat dipilih: /);
    // setelah kuning + semua merah, hijau jatuh ke Barat
    for (let t = 0; t < 6; t++) m.langkah({ datang: [0, 0, 0, 0], status: sehat });
    expect(m.lampu.fase).toBe(3);
    expect(m.lampu.tahap).toBe('hijau');
  });

  test('kata alasan: tekanan dan pengaman tunggu', () => {
    const m = mesinMp();
    m.antrean.splice(0, 4, 100, 0, 0, 120); // Utara 100, Barat 120: selisih tetap >= 2 setelah Utara terkuras 10 dtk
    for (let t = 0; t < 30 && m.riwayat.length === 0; t++)
      m.langkah({ datang: [0, 0, 0, 0], status: sehat });
    const kaki = ARAH.map((a) => ({
      arah: a,
      kameraId: a,
      nama: null,
      kamera: 'sehat' as const,
      adaPenanda: true,
    }));
    const a = barisDariMesin('sp', 1, m, kaki, null);
    expect(a?.jenis).toBe('tekanan');
    expect(a?.alasan).toMatch(/^Barat dipilih: tekanan [\d,.]+ lawan Utara [\d,.]+$/);
  });

  test('kaki sepi dilayani setelah 120 dtk walau tekanan 0; pesan "Pengaman tunggu"', () => {
    const m = mesinMp();
    // Utara + Barat saja yang ramai bergantian; Selatan tidak pernah punya antrean.
    let selatanHijauDetik: number | null = null;
    let pengaman: string | null = null;
    for (let t = 1; t <= 1500 && selatanHijauDetik === null; t++) {
      m.langkah({ datang: [0.6, 0, 0, 0.6], status: sehat });
      const p = m.riwayat[m.riwayat.length - 1];
      if (p && p.alasan.jenis === 'algoritma' && p.alasan.keputusan.algoritma === 'max-pressure') {
        if (p.alasan.keputusan.aturan === 'pengaman-tunggu' && !pengaman) {
          const kaki = ARAH.map((a) => ({
            arah: a,
            kameraId: a,
            nama: null,
            kamera: 'sehat' as const,
            adaPenanda: true,
          }));
          const b = barisDariMesin('sp', 1, m, kaki, null);
          pengaman = b?.alasan ?? null;
          expect(b?.jenis).toBe('pengaman-tunggu');
        }
      }
      if (m.lampu.fase === 2 && m.lampu.tahap === 'hijau') selatanHijauDetik = t;
    }
    expect(pengaman).toMatch(/^Pengaman tunggu: (Timur|Selatan) menunggu 1[2-3]\d dtk$/);
    expect(selatanHijauDetik).not.toBeNull();
    // tidak ada kaki yang merah jauh melewati batas tunggu + satu siklus
    expect(Math.max(...m.lampu.lamaMerah)).toBeLessThan(150);
  });

  test('hijau maks 60 dtk: pindah ke kaki berisi; tanpa kaki berisi hijau bertahan', () => {
    const m = mesinMp();
    // Utara terus ramai (tidak pernah kosong); Timur ramai tetapi selisih kecil
    m.antrean.splice(0, 4, 500, 0, 0, 0);
    for (let t = 0; t < 70; t++) m.langkah({ datang: [0, 0, 0, 0], status: sehat });
    expect(m.riwayat.length).toBe(0); // 60+ dtk, tak ada kaki lain berisi (dan menunggu < 120): bertahan
    expect(m.lampu.fase).toBe(0);
    m.antrean[1] = 1; // Timur muncul kecil, selisih besar negatif; hanya hijau maks yang bisa memindahkan
    m.langkah({ datang: [0, 0, 0, 0], status: sehat });
    expect(m.riwayat.length).toBe(1);
    expect(m.riwayat[0].alasan).toMatchObject({ jenis: 'algoritma' });
    const kep = (m.riwayat[0].alasan as { keputusan: { aturan: string } }).keputusan;
    expect(kep.aturan).toBe('hijau-maks');
    expect(m.riwayat[0].ke).toBe(1);
  });

  test('tidak berkedip: hijau min dihormati dan histeresis ambang', () => {
    const m = mesinMp();
    const hijau: number[] = [];
    // Utara dan Barat bergantian padat tipis (selisih kecil): tak boleh pindah sebelum hijau min.
    for (let t = 0; t < 600; t++) {
      m.langkah({ datang: t % 2 ? [0.3, 0, 0, 0.35] : [0.35, 0, 0, 0.3], status: sehat });
      const p = m.riwayat[m.riwayat.length - 1];
      if (p && !hijau.includes(p.detik)) hijau.push(p.detik);
      if (p) expect(p.lamaHijau).toBeGreaterThanOrEqual(P.lampu.hijauMin);
    }
    for (const r of m.riwayat) expect(r.lamaHijau).toBeGreaterThanOrEqual(P.lampu.hijauMin);
  });

  test('kamera putus -> timer waktu tetap (urutan tetap, tidak berubah)', () => {
    const m = mesinMp();
    const status: StatusKamera[] = ['putus', 'sehat', 'sehat', 'sehat'];
    for (let t = 0; t < 200; t++) m.langkah({ datang: [0, 0, 0, 9], status });
    expect(m.riwayat.length).toBeGreaterThan(3);
    for (const r of m.riwayat) {
      expect(r.algoritma).toBe('waktu-tetap');
      expect(r.ke).toBe((r.fase + 1) % 4);
    }
    expect(m.riwayat[0].lamaHijau).toBe(20);
  });

  test("urutan 'tetap' tetap bergiliran 0,1,2,3 (paritas ada di paritas.test.ts)", () => {
    const m = mesinMp({ ...P, urutan: 'tetap' });
    for (let t = 0; t < 600; t++) m.langkah({ datang: [0.1, 0.1, 0.1, 0.9], status: sehat });
    for (const r of m.riwayat) expect(r.ke).toBe((r.fase + 1) % 4);
  });
});

describe('ringkasan dan konfigurasi', () => {
  test('ringkas menghitung jenis baru tanpa mengubah tiga kunci lama', () => {
    const baris = [
      {
        waktu: 1,
        mode: 'max-pressure' as const,
        jenis: 'tekanan' as const,
        faseDipilih: 'B',
        lamaHijauS: 10,
      },
      {
        waktu: 2,
        mode: 'max-pressure' as const,
        jenis: 'pengaman-tunggu' as const,
        faseDipilih: 'S',
        lamaHijauS: 10,
      },
    ];
    expect(ringkas(baris).pemicu).toEqual({
      algoritma: 0,
      hijau_maks: 0,
      merah_maks: 0,
      tekanan: 1,
      'pengaman-tunggu': 1,
    });
  });

  test('bawaan tekanan + tunggu 120; env BAYANGAN_URUTAN dan BAYANGAN_TUNGGU_MAKS', () => {
    expect(P.urutan).toBe('tekanan');
    expect(P.tungguMaksS).toBe(120);
    expect(paramBayangan({ BAYANGAN_URUTAN: 'tetap', BAYANGAN_TUNGGU_MAKS: '90' })).toMatchObject({
      urutan: 'tetap',
      tungguMaksS: 90,
    });
    expect(paramBayangan({ BAYANGAN_URUTAN: 'acak', BAYANGAN_TUNGGU_MAKS: '1' })).toMatchObject({
      urutan: 'tekanan',
      tungguMaksS: 120,
    });
  });
});
