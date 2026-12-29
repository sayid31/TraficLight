/** Mesin lampu bayangan (logika murni, data sintetis): 3 dan 4 kaki, model antrean, mode timer <-> Max Pressure. */
import { describe, expect, test } from 'bun:test';
import { PARAM_BAYANGAN_BAWAAN, paramBayangan } from '../../server/bayangan/konfig';
import {
  lampuAwal,
  MesinBayangan,
  majuAntrean,
  modeAwal,
  type ParamBayangan,
  perbaruiMode,
  perkiraanSisa,
  putuskanMaxPressure,
  type StatusKamera,
  statusKamera,
  titikKeputusanBerikut,
} from '../../server/bayangan/mesin';

const P: ParamBayangan = { ...PARAM_BAYANGAN_BAWAAN, urutan: 'tetap' };
const sehat = (n: number): StatusKamera[] => Array(n).fill('sehat');

/** Jalankan mesin `detik` tick; `datang(t)` dan `status(t)` per tick. Kembalikan blok hijau (fase, lama) berurutan. */
function jalankan(
  m: MesinBayangan,
  detik: number,
  datang: (t: number) => number[],
  status: (t: number) => StatusKamera[] = () => sehat(m.n),
) {
  const jejak: Array<{ fase: number; tahap: string; mode: string }> = [];
  for (let t = 0; t < detik; t++) {
    jejak.push({ fase: m.lampu.fase, tahap: m.lampu.tahap, mode: m.mode.mode });
    m.langkah({ datang: datang(t), status: status(t) });
  }
  const blok: Array<{ fase: number; tahap: string; lama: number; mode: string }> = [];
  for (const j of jejak) {
    const b = blok[blok.length - 1];
    if (b && b.fase === j.fase && b.tahap === j.tahap) b.lama++;
    else blok.push({ ...j, lama: 1 });
  }
  return blok.slice(0, -1); // blok terakhir mungkin terpotong
}

describe('putuskanMaxPressure', () => {
  const mp = { ambang: 2, pindahBilaKosong: true };
  test('pertahankan tepat di ambang, pindah di atas ambang', () => {
    expect(putuskanMaxPressure(0, [5, 7, 0, 0], mp)).toMatchObject({ pindah: false, jMaks: 1 });
    expect(putuskanMaxPressure(0, [5, 7.5, 0, 0], mp)).toMatchObject({
      pindah: true,
      aturan: 'selisih',
    });
  });
  test('hijau kosong + lain berisi = pindah walau di bawah ambang; semua kosong = pertahankan', () => {
    expect(putuskanMaxPressure(1, [0.5, 0, 0, 0], mp)).toMatchObject({
      pindah: true,
      aturan: 'hijau-kosong',
    });
    expect(putuskanMaxPressure(1, [0, 0, 0], mp)).toMatchObject({
      pindah: false,
      aturan: 'pertahankan',
    });
  });
  test('seri kaki lain terbesar = indeks terkecil; satu kaki = pertahankan', () => {
    expect(putuskanMaxPressure(2, [4, 9, 1, 9], mp).jMaks).toBe(1);
    expect(putuskanMaxPressure(0, [3], mp)).toMatchObject({
      pindah: false,
      aturan: 'satu-kaki',
      jMaks: null,
    });
  });
});

describe('fase = jumlah kaki, bergiliran', () => {
  for (const n of [3, 4]) {
    test(`${n} kaki: urutan 0..${n - 1}, tiap kaki hijau sendiri, hijau dalam [min, maks]`, () => {
      const m = new MesinBayangan(n, P);
      // kedatangan besar di semua kaki -> Max Pressure bergiliran; kamera sehat dari awal
      const blok = jalankan(m, 1500, () => Array(n).fill(0.5));
      const hijau = blok.filter((b) => b.tahap === 'hijau');
      expect(hijau.length).toBeGreaterThan(n * 2);
      for (let i = 1; i < hijau.length; i++)
        expect(hijau[i].fase).toBe((hijau[i - 1].fase + 1) % n);
      for (const b of hijau) {
        expect(b.lama).toBeGreaterThanOrEqual(P.lampu.hijauMin);
        expect(b.lama).toBeLessThanOrEqual(P.lampu.hijauMaks);
      }
      for (const b of blok.filter((x) => x.tahap === 'kuning')) expect(b.lama).toBe(P.lampu.kuning);
      for (const b of blok.filter((x) => x.tahap === 'semua_merah'))
        expect(b.lama).toBe(P.lampu.semuaMerah);
      expect(Math.max(...m.lampu.lamaMerah)).toBeLessThanOrEqual(P.lampu.merahMaks);
    });
  }

  test('tanpa kedatangan sama sekali di Max Pressure: hijau maks (semua kosong = pertahankan)', () => {
    const p: ParamBayangan = { ...P, pulihS: 1 };
    const m = new MesinBayangan(3, p);
    const blok = jalankan(m, 600, () => [0, 0, 0]);
    const hijauMp = blok.filter((b) => b.tahap === 'hijau' && b.mode === 'max-pressure');
    expect(hijauMp.length).toBeGreaterThan(2);
    for (const b of hijauMp) expect(b.lama).toBe(P.lampu.hijauMaks);
  });

  test('kaki tanpa data (kedatangan 0) hanya diberi hijau min saat kaki lain berisi', () => {
    const p: ParamBayangan = { ...P, pulihS: 1 };
    const m = new MesinBayangan(4, p);
    const blok = jalankan(m, 1200, () => [0.3, 0.3, 0, 0.3]);
    const hijauS = blok.filter(
      (b) => b.tahap === 'hijau' && b.fase === 2 && b.mode === 'max-pressure',
    );
    expect(hijauS.length).toBeGreaterThan(0);
    for (const b of hijauS) expect(b.lama).toBe(P.lampu.hijauMin);
  });
});

describe('model antrean', () => {
  test('kedatangan menambah; hijau menguras dengan arus jenuh setelah hilang awal, juga saat kuning', () => {
    const a = { arusJenuhKendJam: 3600, hilangAwalS: 3, kurasSaatKuning: true }; // 1 kend/detik
    const k = lampuAwal(2);
    const q = [10, 10];
    const keluar = [0, 0];
    majuAntrean(q, keluar, [2, 2], k, a); // lama hijau 0 < 3: belum mengalir
    expect(q).toEqual([12, 12]);
    k.lamaTahap = 3;
    majuAntrean(q, keluar, [0, 0], k, a);
    expect(q).toEqual([11, 12]);
    k.tahap = 'kuning';
    k.lamaTahap = 0;
    majuAntrean(q, keluar, [0, 0], k, a);
    expect(q).toEqual([10, 12]);
    k.tahap = 'semua_merah';
    majuAntrean(q, keluar, [0, 0], k, a);
    expect(q).toEqual([10, 12]);
    expect(keluar).toEqual([2, 0]);
  });
  test('tidak negatif; kedatangan tidak sah diabaikan', () => {
    const a = { arusJenuhKendJam: 36_000, hilangAwalS: 0, kurasSaatKuning: false };
    const k = lampuAwal(2);
    const q = [0.5, 0];
    majuAntrean(q, [0, 0], [Number.NaN, -3], k, a);
    expect(q).toEqual([0, 0]);
  });
});

describe('mode timer <-> Max Pressure', () => {
  test('status kamera: belum / sehat (tepat 5 dtk) / putus (> 5 dtk)', () => {
    expect(statusKamera(null, 5)).toBe('belum');
    expect(statusKamera(5000, 5)).toBe('sehat');
    expect(statusKamera(5001, 5)).toBe('putus');
  });

  test('histeresis: target Max Pressure setelah 30 dtk sehat berturut-turut; satu putus mereset', () => {
    const m = modeAwal();
    for (let i = 0; i < 29; i++) perbaruiMode(m, sehat(3), 30);
    expect(m.target).toBe('timer');
    perbaruiMode(m, ['sehat', 'putus', 'sehat'], 30);
    expect(m).toMatchObject({ target: 'timer', sehatBeruntun: 0, tidakSehat: [1] });
    for (let i = 0; i < 30; i++) perbaruiMode(m, sehat(3), 30);
    expect(m.target).toBe('max-pressure');
    perbaruiMode(m, ['sehat', 'sehat', 'belum'], 30);
    expect(m.target).toBe('timer');
  });

  test('mulai di timer (hijau rencana 20 dtk); Max Pressure baru berlaku di awal hijau berikutnya', () => {
    const m = new MesinBayangan(4, P);
    const blok = jalankan(m, 400, () => [0.4, 0.1, 0.4, 0.1]);
    const hijau = blok.filter((b) => b.tahap === 'hijau');
    const awalMp = hijau.findIndex((b) => b.mode === 'max-pressure');
    expect(awalMp).toBeGreaterThan(0);
    for (const b of hijau.slice(0, awalMp)) expect(b.lama).toBe(20);
    // pergantian tercatat tepat saat tahap hijau baru dimulai, setelah >= 30 dtk sehat
    expect(m.pergantianMode[0]).toMatchObject({ dari: 'timer', ke: 'max-pressure' });
    expect(m.pergantianMode[0].detik).toBeGreaterThanOrEqual(30);
    // seluruh blok hijau dijalankan satu mode (tidak berganti di tengah hijau)
    expect(hijau.every((b) => b.mode === 'timer' || b.mode === 'max-pressure')).toBe(true);
  });

  test('kamera putus > 5 dtk: timer di batas fase berikut, kembali MP setelah 30 dtk sehat, hanya di batas fase', () => {
    const p: ParamBayangan = { ...P, pulihS: 30 };
    const m = new MesinBayangan(3, p);
    // sehat dulu sampai Max Pressure
    for (let t = 0; t < 200; t++) m.langkah({ datang: [0.3, 0.3, 0.3], status: sehat(3) });
    expect(m.mode.mode).toBe('max-pressure');
    // kamera kaki 1 putus
    m.langkah({ datang: [0.3, 0, 0.3], status: ['sehat', 'putus', 'sehat'] });
    expect(m.mode.target).toBe('timer');
    // mode belum berganti sebelum hijau baru dimulai
    let t = 0;
    const modeKini = (): string => m.mode.mode;
    while (modeKini() === 'max-pressure' && t < 200) {
      const sebelum = { fase: m.lampu.fase, tahap: m.lampu.tahap };
      m.langkah({ datang: [0.3, 0, 0.3], status: ['sehat', 'putus', 'sehat'] });
      t++;
      if (modeKini() === 'timer') {
        expect(m.lampu.tahap).toBe('hijau');
        expect(m.lampu.lamaTahap).toBe(0);
        expect(sebelum.tahap).toBe('semua_merah');
      }
    }
    expect(m.mode.mode).toBe('timer');
    // pulih: 29 dtk sehat belum cukup
    for (let i = 0; i < 29; i++) m.langkah({ datang: [0.3, 0.3, 0.3], status: sehat(3) });
    expect(m.mode.target).toBe('timer');
    m.langkah({ datang: [0.3, 0.3, 0.3], status: sehat(3) });
    expect(m.mode.target).toBe('max-pressure');
    let u = 0;
    while (modeKini() === 'timer' && u < 200) {
      m.langkah({ datang: [0.3, 0.3, 0.3], status: sehat(3) });
      u++;
    }
    expect(modeKini()).toBe('max-pressure');
    expect(m.lampu.tahap as string).toBe('hijau');
    expect(m.lampu.lamaTahap).toBe(0);
  });

  test('panjang masukan salah = galat', () => {
    const m = new MesinBayangan(3, P);
    expect(() => m.langkah({ datang: [0, 0], status: sehat(3) })).toThrow();
  });
});

describe('timer langsung saat kamera putus (direvisi 10 Des)', () => {
  /** Jalankan sampai Max Pressure aktif dan hijau berjalan sudah `g` detik, dengan antrean yang membuat MP bertahan. */
  function mpDenganHijau(g: number) {
    const m = new MesinBayangan(3, P);
    // fase 0 berisi banyak, lainnya sedikit -> MP mempertahankan fase 0 sampai hijau maks
    let t = 0;
    while (t < 2000) {
      const siap =
        m.mode.mode === 'max-pressure' && m.lampu.tahap === 'hijau' && m.lampu.lamaTahap === g;
      if (siap) break;
      const datang = [0, 1, 2].map((i) => (i === m.lampu.fase ? 2 : 0.01));
      m.langkah({ datang, status: sehat(3) });
      t++;
    }
    expect(m.mode.mode).toBe('max-pressure');
    expect(m.lampu.lamaTahap).toBe(g);
    return m;
  }

  for (const g of [0, 3, 12, 27, 44]) {
    test(`hijau MP berjalan ${g} dtk: hijau berakhir <= max(hijau min, 20) dtk setelah putus, hijau min dihormati`, () => {
      const m = mpDenganHijau(g);
      const fase = m.lampu.fase;
      let lag = 0;
      while (m.lampu.tahap === 'hijau' && lag < 200) {
        const datang = [0, 1, 2].map((i) => (i === m.lampu.fase ? 2 : 0.01));
        m.langkah({ datang, status: ['sehat', 'sehat', 'putus'] });
        lag++;
      }
      expect(m.lampu.tahap).toBe('kuning');
      expect(m.lampu.fase).toBe(fase);
      const lamaHijau = m.riwayat[m.riwayat.length - 1].lamaHijau;
      expect(lamaHijau).toBeGreaterThanOrEqual(P.lampu.hijauMin);
      expect(lag).toBeLessThanOrEqual(Math.max(P.lampu.hijauMin, P.timerHijauS));
      // hijau ini diputuskan waktu tetap (tercatat), walau mode resmi masih MP sampai batas fase
      expect(m.riwayat[m.riwayat.length - 1].algoritma).toBe('waktu-tetap');
      expect(m.riwayat[m.riwayat.length - 1].alasan).toMatchObject({
        jenis: 'algoritma',
        keputusan: { algoritma: 'waktu-tetap' },
      });
      expect(m.mode.mode).toBe('max-pressure');
      // kuning dan semua merah tidak dipotong; hijau berikut = timer
      for (let i = 0; i < P.lampu.kuning + P.lampu.semuaMerah; i++)
        m.langkah({ datang: [0, 0, 0], status: ['sehat', 'sehat', 'putus'] });
      expect(m.lampu.tahap).toBe('hijau');
      expect(m.mode.mode).toBe('timer');
    });
  }

  test('perkiraan sisa saat target timer: hijau berjalan pasti, ke titik keputusan pertama >= 20 atau berikutnya', () => {
    const m = mpDenganHijau(12);
    m.langkah({ datang: [0, 0, 0], status: ['sehat', 'sehat', 'putus'] });
    expect(m.lampu.lamaTahap).toBe(13);
    expect(m.sisa()[m.lampu.fase]).toMatchObject({ sisaMinS: 7, sisaMaksS: 7 });
    const n = mpDenganHijau(27);
    n.langkah({ datang: [0, 0, 0], status: ['sehat', 'sehat', 'putus'] });
    expect(n.sisa()[n.lampu.fase]).toMatchObject({ sisaMinS: 2, sisaMaksS: 2 }); // keputusan di 30
  });

  test('titik keputusan berikut', () => {
    const L = P.lampu;
    expect(titikKeputusanBerikut(0, L)).toBe(10);
    expect(titikKeputusanBerikut(10, L)).toBe(15);
    expect(titikKeputusanBerikut(12, L)).toBe(15);
    expect(titikKeputusanBerikut(58, L)).toBe(60);
  });
});

describe('perkiraan sisa', () => {
  test('timer 4 kaki: pasti (min = maks) untuk semua kaki', () => {
    const k = lampuAwal(4);
    k.lamaTahap = 5;
    k.lamaMerah = [0, 5, 5, 5];
    const s = perkiraanSisa(k, modeAwal(), P);
    expect(s.map((x) => x.warna)).toEqual(['hijau', 'merah', 'merah', 'merah']);
    expect(s[0]).toMatchObject({ sisaMinS: 15, sisaMaksS: 15 });
    expect(s[1]).toMatchObject({ sisaMinS: 20, sisaMaksS: 20 }); // 15 + kuning 3 + semua merah 2
    expect(s[3]).toMatchObject({ sisaMinS: 70, sisaMaksS: 70 }); // 20 + 2 x (20 + 5)
  });
  test('Max Pressure: rentang [min, maks], kaki merah dibatasi merah terlama', () => {
    const k = lampuAwal(3);
    k.lamaTahap = 12;
    k.lamaMerah = [0, 100, 20];
    const mode = {
      mode: 'max-pressure' as const,
      target: 'max-pressure' as const,
      sehatBeruntun: 60,
      tidakSehat: [],
    };
    const s = perkiraanSisa(k, mode, P);
    // hijau: keputusan berikut di 15 dtk (3 lagi), paling lambat hijau maks
    expect(s[0]).toMatchObject({ sisaMinS: 3, sisaMaksS: 48 });
    expect(s[1]).toMatchObject({ sisaMinS: 8, sisaMaksS: 50 }); // min(53, 150 - 100)
    expect(s[2]).toMatchObject({ sisaMinS: 23, sisaMaksS: 118 });
  });
  const modeMp = {
    mode: 'max-pressure' as const,
    target: 'max-pressure' as const,
    sehatBeruntun: 60,
    tidakSehat: [],
  };
  test('mode tekanan: kuning, fase 0, berikut=3 -> Barat pasti, Timur/Selatan lebih lama (>=), batas atas pakai tunggu 120', () => {
    const k = lampuAwal(4);
    k.tahap = 'kuning';
    k.lamaTahap = 1;
    k.berikut = 3;
    k.lamaMerah = [0, 30, 100, 10];
    const s = perkiraanSisa(k, modeMp, { ...P, urutan: 'tekanan' });
    expect(s[0]).toMatchObject({ warna: 'kuning', sisaMinS: 2, sisaMaksS: 2 });
    expect(s[3]).toMatchObject({ sisaMinS: 4, sisaMaksS: 4 }); // sisa kuning 2 + semua merah 2
    expect(s[1]).toMatchObject({ sisaMinS: 19, sisaMaksS: 94 }); // 4 + hijau min 10 + jeda 5; 4 + (120 - 30)
    expect(s[2]).toMatchObject({ sisaMinS: 19, sisaMaksS: 24 }); // 4 + (120 - 100)
    expect(s[1].sisaMinS).toBeGreaterThan(s[3].sisaMaksS);
  });
  test('mode tekanan saat hijau: pilihan belum diketahui, semua merah paling cepat di sisa hijau', () => {
    const k = lampuAwal(3);
    k.lamaTahap = 12;
    k.lamaMerah = [0, 100, 20];
    const s = perkiraanSisa(k, modeMp, { ...P, urutan: 'tekanan' });
    expect(s[1]).toMatchObject({ sisaMinS: 8, sisaMaksS: 48 + 5 + 20 });
    expect(s[2]).toMatchObject({ sisaMinS: 8 });
  });
  test("mode 'tetap' tidak berubah walau kaki pilihan terisi", () => {
    const k = lampuAwal(4);
    k.tahap = 'kuning';
    k.lamaTahap = 1;
    k.berikut = 3;
    const s = perkiraanSisa(k, modeMp, P);
    expect(s[1]).toMatchObject({ sisaMinS: 4 }); // urutan d=1: tepat setelah kuning + semua merah
    expect(s[3].sisaMinS).toBe(4 + 2 * (10 + 5));
  });
  test('semua merah: kaki fase berjalan menunggu n-1 hijau lain; kuning pasti', () => {
    const k = lampuAwal(3);
    k.tahap = 'semua_merah';
    k.lamaTahap = 1;
    const s = perkiraanSisa(k, modeAwal(), P);
    expect(s[1]).toMatchObject({ warna: 'merah', sisaMinS: 1, sisaMaksS: 1 });
    expect(s[0].sisaMinS).toBe(1 + 2 * 25);
    k.tahap = 'kuning';
    k.lamaTahap = 1;
    expect(perkiraanSisa(k, modeAwal(), P)[0]).toMatchObject({
      warna: 'kuning',
      sisaMinS: 2,
      sisaMaksS: 2,
    });
  });
});

describe('konfig env', () => {
  test('bawaan dari Python/plan; env sah dipakai, tidak sah diabaikan', () => {
    expect(paramBayangan({})).toEqual(PARAM_BAYANGAN_BAWAAN);
    const p = paramBayangan({
      BAYANGAN_HIJAU_MIN: '7',
      BAYANGAN_AMBANG_MP: '3.5',
      BAYANGAN_PUTUS_S: 'abc',
      BAYANGAN_KURAS_KUNING: '0',
      BAYANGAN_PULIH_S: '-4',
    });
    expect(p.lampu.hijauMin).toBe(7);
    expect(p.mp.ambang).toBe(3.5);
    expect(p.putusS).toBe(5);
    expect(p.pulihS).toBe(30);
    expect(p.antrean.kurasSaatKuning).toBe(false);
    const q = paramBayangan({ BAYANGAN_HIJAU_MIN: '50', BAYANGAN_HIJAU_MAKS: '20' });
    expect([q.lampu.hijauMin, q.lampu.hijauMaks]).toEqual([10, 60]);
  });
});
