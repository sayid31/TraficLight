/**
 * Alat mistar (T2b): sumbu pita (sama dengan PengukurAntreanKotak), potongan zona, rencana pita berwarna tingkat,
 * penyuntingan titik acuan, klik kanvas. Semua murni (tanpa DOM/Konva).
 */
import { describe, expect, test } from 'bun:test';
import {
  buatSumbu,
  geometriDariKaki,
  hapusAcuan,
  klikMistar,
  LANGKAH_CEPAT_M,
  pitaDariTitik,
  potonganPita,
  rencanaMistar,
  tambahAcuan,
  ubahMeterAcuan,
} from '../app/lib/penanda/mistar';
import { PengukurAntreanKotak } from '../server/lalin/antrean-kotak';
import { sisi, tanda } from '../server/lalin/geometri';
import { type KonfigKamera, PARAMETER_BAWAAN } from '../server/lalin/konfig';
import { AMBANG_BAWAAN } from '../server/lalin/tingkat-meter';

const U = { lebar: 1000, tinggi: 500 };

function konfigUji(): KonfigKamera {
  return {
    versi: 1,
    kameraId: 'cam-1',
    ukuranAcuan: U,
    kaki: [
      {
        id: 'k1',
        nama: 'Timur',
        zonaAntrean: {
          id: 'z1',
          nama: 'Antrean timur',
          titik: [
            [0.4, 0.2],
            [0.6, 0.2],
            [0.6, 0.8],
            [0.4, 0.8],
          ],
        },
        garisBerhenti: {
          id: 'g1',
          nama: 'Garis timur',
          a: [0.4, 0.8],
          b: [0.6, 0.8],
          dari: [0.5, 0.7],
        },
      },
    ],
    garisLain: [],
    zonaLain: [],
    privasi: { lingkaranWajah: [] },
    parameter: PARAMETER_BAWAAN,
  };
}
const kaki = () => konfigUji().kaki[0] as KonfigKamera['kaki'][number];
const geo = () => geometriDariKaki(kaki());

describe('sumbu pita', () => {
  test('zona persegi panjang: jarak tegak lurus dari garis berhenti / jarak sudut terjauh', () => {
    const s = buatSumbu(geo(), U);
    expect(s?.span).toBeCloseTo(300, 9); // (0,8 - 0,2) x 500 piksel
    expect(s && pitaDariTitik(s, [0.5, 0.5])).toBeCloseTo(0.5, 9);
    expect(s && pitaDariTitik(s, [0.5, 0.65])).toBeCloseTo(0.25, 9);
    expect(s && pitaDariTitik(s, [0.5, 0.1])).toBe(1); // di luar ujung = dijepit
    expect(s && pitaDariTitik(s, [0.5, 0.9])).toBe(0); // di belakang garis berhenti
    expect(s && pitaDariTitik(s, [0.45, 0.5])).toBeCloseTo(0.5, 9); // geser menyamping tak berpengaruh
  });

  test('garis berhenti tegak dan a/b tertukar: sumbu tetap mengarah ke sisi dari', () => {
    for (const [a, b] of [
      [
        [0.2, 0.2],
        [0.2, 0.8],
      ],
      [
        [0.2, 0.8],
        [0.2, 0.2],
      ],
    ] as const) {
      const s = buatSumbu(
        {
          zona: [
            [0.2, 0.2],
            [0.8, 0.2],
            [0.8, 0.8],
            [0.2, 0.8],
          ],
          garis: { a, b, dari: [0.4, 0.5] },
        },
        U,
      );
      expect(s?.span).toBeCloseTo(600, 9); // 0,6 x 1000
      expect(s && pitaDariTitik(s, [0.5, 0.5])).toBeCloseTo(0.5, 9);
    }
  });

  test('sama dengan indeks pita PengukurAntreanKotak (zona trapesium miring)', () => {
    const zona: [number, number][] = [
      [0.3, 0.75],
      [0.62, 0.8],
      [0.7, 0.25],
      [0.45, 0.2],
    ];
    const garis = { a: [0.3, 0.75] as const, b: [0.62, 0.8] as const, dari: [0.5, 0.5] as const };
    const s = buatSumbu({ zona, garis }, U);
    const px = (p: readonly [number, number]): [number, number] => [
      p[0] * U.lebar,
      p[1] * U.tinggi,
    ];
    const ukur = new PengukurAntreanKotak(
      zona.map(px),
      px(garis.a),
      px(garis.b),
      tanda(sisi(px(garis.a), px(garis.b), px(garis.dari))),
    );
    for (const p of [
      [0.5, 0.7],
      [0.5, 0.6],
      [0.55, 0.45],
      [0.52, 0.3],
      [0.5, 0.21],
      [0.6, 0.65],
    ] as const) {
      const pita = s ? pitaDariTitik(s, p) : -1;
      expect(Math.min(19, Math.trunc(pita * 20))).toBe(ukur.indeksPita(px(p)));
    }
  });

  test('sumbu tak ada: garis nol panjang, dari di garis, zona tanpa jarak', () => {
    const g = geo();
    expect(buatSumbu({ ...g, garis: { ...g.garis, b: g.garis.a } }, U)).toBeNull();
    expect(buatSumbu({ ...g, garis: { ...g.garis, dari: [0.5, 0.8] } }, U)).toBeNull();
    expect(
      buatSumbu(
        {
          ...g,
          zona: [
            [0.4, 0.8],
            [0.6, 0.8],
            [0.5, 0.9],
          ],
        },
        U,
      ),
    ).toBeNull();
  });

  test('potongan pita: ujung zona sejajar garis berhenti', () => {
    const s = buatSumbu(geo(), U);
    const c = s && potonganPita(s, 0.5);
    expect(c?.[0][0]).toBeCloseTo(0.4, 9);
    expect(c?.[1][0]).toBeCloseTo(0.6, 9);
    expect(c?.[0][1]).toBeCloseTo(0.5, 9);
    expect(c?.[1][1]).toBeCloseTo(0.5, 9);
    const nol = s && potonganPita(s, 0);
    expect(nol?.[0][1]).toBeCloseTo(0.8, 9);
  });

  test('potongan pita pada trapesium menyempit ke arah jauh', () => {
    const s = buatSumbu(
      {
        zona: [
          [0.3, 0.8],
          [0.7, 0.8],
          [0.6, 0.2],
          [0.4, 0.2],
        ],
        garis: { a: [0.3, 0.8], b: [0.7, 0.8], dari: [0.5, 0.5] },
      },
      U,
    );
    const lebarDi = (p: number) => {
      const c = s && potonganPita(s, p);
      return c ? c[1][0] - c[0][0] : -1;
    };
    expect(lebarDi(0)).toBeCloseTo(0.4, 9);
    expect(lebarDi(0.5)).toBeCloseTo(0.3, 9);
    expect(lebarDi(1)).toBeCloseTo(0.2, 9);
  });
});

describe('rencana pita berwarna tingkat', () => {
  test('skala sampai tepi zona: tanpa perkiraan, bagian tiap 10 m + batas ambang, warna menurut tingkat', () => {
    const skala = [
      { pita: 0, meter: 0 },
      { pita: 1, meter: 80 },
    ];
    const r = rencanaMistar(geo(), skala, AMBANG_BAWAAN, U);
    expect(r?.mode).toBe('linear');
    expect(r?.ujungM).toBe(80);
    expect(r?.bagian.map((b) => [b.dariM, b.keM, b.tingkat])).toEqual([
      [0, 10, 'lancar'],
      [10, 20, 'padat'],
      [20, 30, 'padat'],
      [30, 40, 'macet'],
      [40, 50, 'macet'],
      [50, 60, 'macet'],
      [60, 70, 'macet-parah'],
      [70, 80, 'macet-parah'],
    ]);
    expect(r?.bagian.every((b) => !b.perkiraan)).toBe(true);
    expect(r?.garis.map((j) => j.label)).toEqual([
      '10 m',
      '20 m',
      '30 m',
      '40 m',
      '50 m',
      '60 m',
      '70 m',
      '80 m',
    ]);
    // 10 m dari 80 m = pita 0,125 -> y = 0,8 - 0,125 x 0,6 = 0,725
    expect(r?.garis[0]?.a[1]).toBeCloseTo(0.725, 9);
    expect(r?.garis[0]?.a[0]).toBeCloseTo(0.4, 9);
    expect(r?.garis[0]?.b[0]).toBeCloseTo(0.6, 9);
    // sudut bagian pertama: dari garis berhenti ke garis 10 m
    expect(r?.bagian[0]?.sudut[0][1]).toBeCloseTo(0.8, 9);
    expect(r?.bagian[0]?.sudut[2][1]).toBeCloseTo(0.725, 9);
  });

  test('ambang kustom bukan kelipatan 10 memecah bagian dengan warna benar', () => {
    const skala = [
      { pita: 0, meter: 0 },
      { pita: 1, meter: 40 },
    ];
    const r = rencanaMistar(geo(), skala, [15, 25, 35], U);
    expect(r?.bagian.map((b) => [b.dariM, b.keM, b.tingkat])).toEqual([
      [0, 10, 'lancar'],
      [10, 15, 'lancar'],
      [15, 20, 'padat'],
      [20, 25, 'padat'],
      [25, 30, 'macet'],
      [30, 35, 'macet'],
      [35, 40, 'macet-parah'],
    ]);
    // hanya kelipatan 10 yang mendapat garis berlabel
    expect(r?.garis.map((j) => j.meter)).toEqual([10, 20, 30, 40]);
  });

  test('titik acuan terjauh di pita < 1: bagian dan garis di luarnya ditandai perkiraan', () => {
    const skala = [
      { pita: 0, meter: 0 },
      { pita: 0.25, meter: 10 },
      { pita: 0.5, meter: 30 },
    ];
    const r = rencanaMistar(geo(), skala, AMBANG_BAWAAN, U);
    expect(r?.mode).toBe('linear'); // c = -1: ditolak, linear
    expect(r?.ujungM).toBeCloseTo(70, 9); // kemiringan segmen terakhir (80 m per pita)
    const p = r?.bagian.filter((b) => b.perkiraan).map((b) => [b.dariM, b.keM]);
    expect(p).toEqual([
      [30, 40],
      [40, 50],
      [50, 60],
      [60, 70],
    ]);
    expect(r?.bagian.filter((b) => !b.perkiraan).every((b) => b.keM <= 30)).toBe(true);
    expect(r?.garis.filter((j) => j.perkiraan).map((j) => j.meter)).toEqual([40, 50, 60, 70]);
    expect(r?.acuan.map((a) => a.meter)).toEqual([10, 30]);
  });

  test('mode proyektif: garis jarak makin rapat ke arah jauh', () => {
    const z0 = 20;
    const s = (z: number) => z / (z0 + z);
    const t = (z: number) => ({ pita: s(z) / s(80), meter: z });
    const r = rencanaMistar(geo(), [{ pita: 0, meter: 0 }, t(10), t(20), t(40)], AMBANG_BAWAAN, U);
    expect(r?.mode).toBe('proyektif');
    expect(r?.ujungM).toBeCloseTo(80, 6);
    const ys = r?.garis.map((j) => j.a[1]) ?? [];
    const selisih = ys.slice(1).map((y, i) => (ys[i] as number) - y);
    for (let i = 1; i < selisih.length; i++)
      expect(selisih[i] as number).toBeLessThan(selisih[i - 1] as number);
  });

  test('tanpa skala, skala tak sah, atau sumbu tak ada = null', () => {
    expect(rencanaMistar(geo(), undefined, AMBANG_BAWAAN, U)).toBeNull();
    expect(rencanaMistar(geo(), [{ pita: 0, meter: 0 }], AMBANG_BAWAAN, U)).toBeNull();
    const g = geo();
    expect(
      rencanaMistar(
        { ...g, garis: { ...g.garis, b: g.garis.a } },
        [
          { pita: 0, meter: 0 },
          { pita: 1, meter: 30 },
        ],
        AMBANG_BAWAAN,
        U,
      ),
    ).toBeNull();
  });
});

describe('penyuntingan titik acuan', () => {
  const sah = (h: ReturnType<typeof tambahAcuan>) => {
    if ('galat' in h) throw new Error(h.galat);
    return h.skala;
  };

  test('klik pertama: (0, 0) otomatis + titik dengan jarak awal +10 m', () => {
    expect(sah(tambahAcuan(undefined, 0.4))).toEqual([
      { pita: 0, meter: 0 },
      { pita: 0.4, meter: LANGKAH_CEPAT_M },
    ]);
  });

  test('klik berikutnya di luar titik terjauh: meter terjauh + 10; di antara: interpolasi', () => {
    let s = sah(tambahAcuan(undefined, 0.4));
    s = sah(tambahAcuan(s, 0.8));
    expect(s.map((t) => t.meter)).toEqual([0, 10, 20]);
    const tengah = sah(tambahAcuan(s, 0.2));
    expect(tengah.map((t) => t.pita)).toEqual([0, 0.2, 0.4, 0.8]);
    const m = tengah[1]?.meter as number;
    expect(m).toBeGreaterThan(0);
    expect(m).toBeLessThan(10);
  });

  test('pita dibulatkan 3 desimal; terlalu dekat garis berhenti atau titik lain ditolak', () => {
    expect(sah(tambahAcuan(undefined, 0.123456))[1]?.pita).toBe(0.123);
    expect('galat' in tambahAcuan(undefined, 0.004)).toBe(true);
    expect('galat' in tambahAcuan(undefined, 0)).toBe(true);
    const s = sah(tambahAcuan(undefined, 0.4));
    expect('galat' in tambahAcuan(s, 0.405)).toBe(true);
  });

  test('ubah meter dan hapus titik acuan; sisa < 2 titik = skala dihapus (null)', () => {
    const s = sah(tambahAcuan(sah(tambahAcuan(undefined, 0.4)), 0.8));
    const u = ubahMeterAcuan(s, 2, 25.04);
    expect('skala' in u && u.skala[2]?.meter).toBe(25);
    expect('galat' in ubahMeterAcuan(s, 0, 5)).toBe(true);
    expect('galat' in ubahMeterAcuan(s, 2, Number.NaN)).toBe(true);
    expect(hapusAcuan(s, 2)).toEqual([
      { pita: 0, meter: 0 },
      { pita: 0.4, meter: 10 },
    ]);
    expect(hapusAcuan(hapusAcuan(s, 2) ?? [], 1)).toBeNull();
    expect(hapusAcuan(s, 0)).toBeNull();
  });

  test('klikMistar: memproyeksikan klik ke sumbu zona kaki', () => {
    const h = klikMistar(konfigUji(), 'k1', [0.55, 0.5]);
    expect('skala' in h && h.skala).toEqual([
      { pita: 0, meter: 0 },
      { pita: 0.5, meter: 10 },
    ]);
    expect('galat' in klikMistar(konfigUji(), 'x', [0.5, 0.5])).toBe(true);
    // klik di bawah garis berhenti
    expect('galat' in klikMistar(konfigUji(), 'k1', [0.5, 0.9])).toBe(true);
  });
});

describe('zona yang tidak menempel garis berhenti (celah)', () => {
  // zona y 0,2-0,85, garis berhenti y 0,9: pita terdekat yang memotong zona = 25/350
  const g = {
    zona: [
      [0.4, 0.2],
      [0.6, 0.2],
      [0.6, 0.85],
      [0.4, 0.85],
    ] as [number, number][],
    garis: { a: [0.4, 0.9] as const, b: [0.6, 0.9] as const, dari: [0.5, 0.8] as const },
  };

  test('pitaMin dihitung; pita 0 tidak memotong zona', () => {
    const s = buatSumbu(g, U);
    expect(s?.pitaMin).toBeCloseTo(25 / 350, 9);
    expect(s && potonganPita(s, 0)).toBeNull();
    expect(s && potonganPita(s, s.pitaMin)).not.toBeNull();
  });

  test('pita awal dijepit ke pitaMin; garis jarak tetap berlabel meter yang benar', () => {
    const skala = [
      { pita: 0, meter: 0 },
      { pita: 1, meter: 35 },
    ];
    const r = rencanaMistar(g, skala, AMBANG_BAWAAN, U);
    // 35 m untuk pita 0..1: celah = 2,5 m; bagian 0-10 m dimulai di tepi zona (y 0,85)
    expect(r?.bagian[0]?.dariM).toBe(0);
    expect(r?.bagian[0]?.keM).toBe(10);
    expect(r?.bagian[0]?.sudut[0][1]).toBeCloseTo(0.85, 9);
    // garis 10 m pada pita 10/35 -> y = 0,9 - (10/35) x 0,7 = 0,7
    const g10 = r?.garis.find((j) => j.meter === 10);
    expect(g10?.label).toBe('10 m');
    expect(g10?.a[1]).toBeCloseTo(0.7, 9);
  });

  test('celah besar: bagian dan garis di dalam celah dilewati, bagian pertama menempel tepi zona', () => {
    const skala = [
      { pita: 0, meter: 0 },
      { pita: 1, meter: 490 },
    ];
    const r = rencanaMistar(g, skala, AMBANG_BAWAAN, U);
    // celah = 490 x 25/350 = 35 m
    expect(r?.garis[0]?.meter).toBe(40);
    expect(r?.garis.some((j) => j.meter <= 30)).toBe(false);
    expect(r?.bagian[0]?.dariM).toBe(30);
    expect(r?.bagian[0]?.sudut[0][1]).toBeCloseTo(0.85, 9);
    expect(r?.bagian.every((b) => b.keM > 35)).toBe(true);
  });
});

describe('zona nonkonveks (batasan terdokumentasi)', () => {
  test('zona L: potongan memakai ujung kiri-kanan zona, tidak melempar', () => {
    const g = {
      zona: [
        [0.3, 0.2],
        [0.7, 0.2],
        [0.7, 0.8],
        [0.5, 0.8],
        [0.5, 0.5],
        [0.3, 0.5],
      ] as [number, number][],
      garis: { a: [0.5, 0.8] as const, b: [0.7, 0.8] as const, dari: [0.6, 0.7] as const },
    };
    const s = buatSumbu(g, U);
    const lebar = (p: number) => {
      const c = s && potonganPita(s, p);
      return c ? c[1][0] - c[0][0] : -1;
    };
    expect(lebar(0.25)).toBeCloseTo(0.2, 9); // y 0,65: hanya lengan bawah
    expect(lebar(0.667)).toBeCloseTo(0.4, 9); // y 0,4: lengan atas lebar
    const r = rencanaMistar(
      g,
      [
        { pita: 0, meter: 0 },
        { pita: 1, meter: 60 },
      ],
      AMBANG_BAWAAN,
      U,
    );
    expect(r?.bagian.length).toBeGreaterThan(0);
  });
});
