import { describe, expect, test } from 'bun:test';
import { PengukurAntreanKotak } from '../../server/lalin/antrean-kotak';
import { sisi, tanda } from '../../server/lalin/geometri';
import {
  bidangKaki,
  buatHomografi,
  cakrawalaDiBingkai,
  type DataKalibrasi,
  type GeometriKakiKal,
  galatKalibrasi,
  homografiKalibrasi,
  jangkauanTitikM,
  jarakMeter,
  kalibrasiAspekBasi,
  kalibrasiMungkinBasi,
  kalibrasiSah,
  kisiBidang,
  meterKePiksel,
  penghitungUjungKal,
  pikselKeMeter,
  ujungAntreanMeterKal,
} from '../../server/lalin/kalibrasi';

/**
 * Kamera perspektif sintetis dengan jawaban diketahui: lubang jarum di (0, 0, TINGGI), menghadap +Y, miring ke
 * bawah sebesar MIRING. Bidang jalan Z = 0, X melintang (kanan +), Y searah jalan (menjauh +). Bingkai 1280x574.
 */
const UKURAN = { lebar: 1280, tinggi: 574 };
const TINGGI = 8;
const MIRING = (14 * Math.PI) / 180;
const FOKUS = 800;

function proyeksi(x: number, y: number): [number, number] {
  // r = titik - kamera = (x, y, -TINGGI); sumbu optik (0, cos, -sin), "atas" kamera (0, sin, cos).
  const z = y * Math.cos(MIRING) + TINGGI * Math.sin(MIRING);
  const atas = y * Math.sin(MIRING) - TINGGI * Math.cos(MIRING);
  return [UKURAN.lebar / 2 + (FOKUS * x) / z, UKURAN.tinggi / 2 - (FOKUS * atas) / z];
}

const LEBAR = 3.5;
const PANJANG = 13;
const Y0 = 14;

/** Empat sudut persegi acuan (piksel): 1 kiri-dekat, 2 kanan-dekat, 3 kanan-jauh, 4 kiri-jauh. */
function sudutAcuan(): [number, number][] {
  return [
    proyeksi(-LEBAR / 2, Y0),
    proyeksi(LEBAR / 2, Y0),
    proyeksi(LEBAR / 2, Y0 + PANJANG),
    proyeksi(-LEBAR / 2, Y0 + PANJANG),
  ];
}

/** Pembangkit acak deterministik (LCG) 0..1. */
function acak(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const norm = (p: readonly [number, number]): [number, number] => [
  p[0] / UKURAN.lebar,
  p[1] / UKURAN.tinggi,
];

function dataKal(titikPx: readonly (readonly [number, number])[]): DataKalibrasi {
  return {
    titik: titikPx.map(norm),
    lebarM: LEBAR,
    panjangM: PANJANG,
    ukuranAcuan: UKURAN,
  };
}

describe('kamera sintetis', () => {
  test('titik uji 10/20/50 m dari sudut dekat ada di dalam bingkai', () => {
    for (const d of [0, 10, 20, 50]) {
      const [x, y] = proyeksi(0, Y0 + d);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(UKURAN.lebar);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(UKURAN.tinggi);
    }
  });
});

describe('buatHomografi', () => {
  test('keempat sudut kembali tepat ke persegi meter', () => {
    const h = buatHomografi(sudutAcuan(), LEBAR, PANJANG);
    expect(h).not.toBeNull();
    if (!h) return;
    const tujuan = [
      [0, 0],
      [LEBAR, 0],
      [LEBAR, PANJANG],
      [0, PANJANG],
    ];
    sudutAcuan().forEach((p, i) => {
      const m = pikselKeMeter(h, p);
      expect(m?.[0]).toBeCloseTo((tujuan[i] as number[])[0] as number, 6);
      expect(m?.[1]).toBeCloseTo((tujuan[i] as number[])[1] as number, 6);
    });
  });

  test('jalan lurus: jarak 10, 20, 50 m tepat tanpa derau', () => {
    const h = buatHomografi(sudutAcuan(), LEBAR, PANJANG);
    if (!h) throw new Error('homografi null');
    for (const d of [10, 20, 50]) {
      const j = jarakMeter(h, proyeksi(0, Y0), proyeksi(0, Y0 + d));
      expect(j).toBeCloseTo(d, 5);
    }
    // jarak melintang dan diagonal juga tepat
    expect(jarakMeter(h, proyeksi(-1, Y0 + 5), proyeksi(2, Y0 + 5))).toBeCloseTo(3, 5);
    expect(jarakMeter(h, proyeksi(0, Y0), proyeksi(3, Y0 + 4))).toBeCloseTo(5, 5);
  });

  test('invers: meter -> piksel -> meter kembali', () => {
    const h = buatHomografi(sudutAcuan(), LEBAR, PANJANG);
    if (!h) throw new Error('homografi null');
    for (const [x, y] of [
      [0.5, 3],
      [-2, 20],
      [1, 40],
    ] as const) {
      const p = meterKePiksel(h, [x, y]);
      expect(p).not.toBeNull();
      const [px, py] = proyeksi(x - LEBAR / 2, Y0 + y);
      expect(p?.[0]).toBeCloseTo(px, 4);
      expect(p?.[1]).toBeCloseTo(py, 4);
      const m = p ? pikselKeMeter(h, p) : null;
      expect(m?.[0]).toBeCloseTo(x, 5);
      expect(m?.[1]).toBeCloseTo(y, 5);
    }
  });

  test('titik di atas cakrawala tidak punya meter', () => {
    const h = buatHomografi(sudutAcuan(), LEBAR, PANJANG);
    if (!h) throw new Error('homografi null');
    expect(pikselKeMeter(h, [640, 5])).toBeNull();
    expect(cakrawalaDiBingkai(h, UKURAN)).toBe(true);
    expect(pikselKeMeter(h, [640, 400])).not.toBeNull();
  });

  test('kasus rusak: segaris, nol/negatif, bukan angka, jumlah titik, cakrawala memotong segiempat', () => {
    const lurus: [number, number][] = [
      [100, 100],
      [200, 200],
      [300, 300],
      [400, 400],
    ];
    expect(buatHomografi(lurus, 3, 10)).toBeNull();
    expect(buatHomografi(sudutAcuan(), 0, 10)).toBeNull();
    expect(buatHomografi(sudutAcuan(), 3, -1)).toBeNull();
    expect(buatHomografi(sudutAcuan(), Number.NaN, 5)).toBeNull();
    expect(buatHomografi(sudutAcuan().slice(0, 3), 3, 5)).toBeNull();
    expect(
      buatHomografi(
        [
          [1, 1],
          [1, 1],
          [1, 1],
          [1, 1],
        ],
        3,
        5,
      ),
    ).toBeNull();
    // Segiempat bersilang (dasi kupu-kupu): penyebut berganti tanda di dalamnya, atau tidak stabil -> ditolak.
    const [p1, p2, p3, p4] = sudutAcuan() as [
      [number, number],
      [number, number],
      [number, number],
      [number, number],
    ];
    expect(galatKalibrasi(dataKal([p1, p2, p4, p3]), UKURAN).length).toBeGreaterThan(0);
  });

  test('segiempat cembung ekstrem tetap bisa dihitung (cakrawala tidak memotong segiempat cembung)', () => {
    const trapesium: [number, number][] = [
      [100, 560],
      [1180, 560],
      [700, 20],
      [580, 20],
    ];
    expect(buatHomografi(trapesium, 3.5, 100)).not.toBeNull();
  });
});

describe('galatKalibrasi dan kalibrasiSah', () => {
  const dasar = dataKal(sudutAcuan());
  const kode = (k: DataKalibrasi) => galatKalibrasi(k, UKURAN).map((g) => g.kode);

  test('kalibrasi sah tanpa galat', () => {
    expect(galatKalibrasi(dasar, UKURAN)).toEqual([]);
    expect(kalibrasiSah(dasar)).toBe(true);
    expect(kalibrasiSah(null)).toBe(false);
    expect(kalibrasiSah(undefined)).toBe(false);
    expect(homografiKalibrasi(dasar, UKURAN)).not.toBeNull();
    expect(homografiKalibrasi(null, UKURAN)).toBeNull();
  });

  test('lebar/panjang di luar 0,3..300 m ditolak (pesan Indonesia)', () => {
    expect(kode({ ...dasar, lebarM: 0.1 })).toContain('kalibrasi-ukuran-tak-wajar');
    expect(kode({ ...dasar, panjangM: 301 })).toContain('kalibrasi-ukuran-tak-wajar');
    expect(kode({ ...dasar, lebarM: 0 })).toContain('kalibrasi-ukuran-tak-wajar');
    expect(kode({ ...dasar, panjangM: Number.NaN })).toContain('kalibrasi-ukuran-tak-wajar');
    expect(kode({ ...dasar, lebarM: 0.3, panjangM: 300 })).toEqual([]);
    const g = galatKalibrasi({ ...dasar, lebarM: -2 }, UKURAN)[0];
    expect(g?.pesan).toContain('meter');
  });

  test('jumlah titik dan titik di luar frame', () => {
    expect(kode({ ...dasar, titik: dasar.titik.slice(0, 3) })).toContain('kalibrasi-jumlah-titik');
    const luar = dasar.titik.map((p) => [...p] as [number, number]);
    luar[2] = [1.2, 0.5];
    expect(kode({ ...dasar, titik: luar })).toContain('kalibrasi-titik-di-luar-frame');
    const tepi = dasar.titik.map((p) => [...p] as [number, number]);
    tepi[0] = [-0.01, 0.9]; // dalam toleransi
    expect(kode({ ...dasar, titik: tepi })).not.toContain('kalibrasi-titik-di-luar-frame');
  });

  test('tidak konveks, bersilang, segaris, dan terlalu kecil', () => {
    const t = dasar.titik.map((p) => [...p] as [number, number]);
    // bow-tie: tukar titik 3 dan 4
    const silang = [t[0], t[1], t[3], t[2]] as [number, number][];
    expect(kode({ ...dasar, titik: silang })).toContain('kalibrasi-tidak-konveks');
    // cekung: titik 3 ditarik ke dalam segiempat
    const cekung = t.map((p) => [...p] as [number, number]);
    cekung[2] = [0.5, 0.95];
    expect(kode({ ...dasar, titik: cekung })).toContain('kalibrasi-tidak-konveks');
    const lurus: [number, number][] = [
      [0.1, 0.1],
      [0.3, 0.3],
      [0.5, 0.5],
      [0.7, 0.7],
    ];
    expect(kode({ ...dasar, titik: lurus })).toContain('kalibrasi-segaris');
    const kecil: [number, number][] = [
      [0.5, 0.5],
      [0.51, 0.5],
      [0.51, 0.49],
      [0.5, 0.49],
    ];
    expect(kode({ ...dasar, titik: kecil })).toContain('kalibrasi-terlalu-kecil');
  });

  test('tanpa ukuran memakai bingkai satuan dan tidak melempar', () => {
    expect(galatKalibrasi(dasar)).toEqual([]);
  });
});

describe('kalibrasiMungkinBasi', () => {
  const k = dataKal(sudutAcuan());
  test('ukuran sama = tidak basi, beda = basi, tanpa ukuran = tidak basi', () => {
    expect(kalibrasiMungkinBasi(k, UKURAN)).toBe(false);
    expect(kalibrasiMungkinBasi(k, { lebar: 1920, tinggi: 1080 })).toBe(true);
    const { ukuranAcuan: _u, ...tanpa } = k;
    expect(kalibrasiMungkinBasi(tanpa, { lebar: 1920, tinggi: 1080 })).toBe(false);
  });
});

describe('galat meter akibat derau klik +-2 px (kamera sintetis)', () => {
  test('median dan P95 galat relatif pada 10/20/50 m dilaporkan dan dibatasi', () => {
    const acakan = acak(12345);
    const percobaan = 400;
    const galat: Record<number, number[]> = { 10: [], 20: [], 50: [] };
    const mutlak: Record<number, number[]> = { 10: [], 20: [], 50: [] };
    for (let i = 0; i < percobaan; i++) {
      const sudut = sudutAcuan().map(
        ([x, y]) => [x + (acakan() * 4 - 2), y + (acakan() * 4 - 2)] as [number, number],
      );
      const h = buatHomografi(sudut, LEBAR, PANJANG);
      if (!h) continue;
      for (const d of [10, 20, 50]) {
        const j = jarakMeter(h, proyeksi(0, Y0), proyeksi(0, Y0 + d));
        if (j === null) continue;
        (galat[d] as number[]).push(Math.abs(j - d) / d);
        (mutlak[d] as number[]).push(Math.abs(j - d));
      }
    }
    const persen = (a: number[], q: number) => {
      const u = [...a].sort((x, y) => x - y);
      return u[Math.min(u.length - 1, Math.floor(q * u.length))] as number;
    };
    const ringkas = [10, 20, 50].map((d) => ({
      d,
      median: persen(galat[d] as number[], 0.5),
      p95: persen(galat[d] as number[], 0.95),
      p95M: persen(mutlak[d] as number[], 0.95),
    }));
    console.log(`GALAT DERAU +-2 px (400 percobaan): ${JSON.stringify(ringkas)}`);
    for (const r of ringkas) {
      expect(r.median).toBeLessThan(0.1);
    }
    // Makin jauh dari persegi acuan makin besar galatnya.
    expect(ringkas[2]?.p95 as number).toBeGreaterThan(ringkas[0]?.p95 as number);
    expect(ringkas[0]?.p95 as number).toBeLessThan(0.05);
    expect(ringkas[1]?.p95 as number).toBeLessThan(0.15);
    expect(ringkas[2]?.p95 as number).toBeLessThan(0.5);
  });
});

// --- ujung antrean ---------------------------------------------------------------------------------------

/** Kaki lurus sepanjang jalan: garis berhenti melintang di Y = Y0, zona antrean memanjang sampai Y0 + 60. */
function kakiSintetis(): GeometriKakiKal {
  const ng = (x: number, y: number) => norm(proyeksi(x, y));
  return {
    zona: [ng(-1.8, Y0 + 1), ng(1.8, Y0 + 1), ng(1.8, Y0 + 60), ng(-1.8, Y0 + 60)],
    garis: { a: ng(-1.8, Y0), b: ng(1.8, Y0), dari: ng(0, Y0 + 10) },
  };
}

describe('ujungAntreanMeterKal', () => {
  const kal = dataKal(sudutAcuan());
  const kaki = kakiSintetis();

  test('pita 0 = 0 m; ujung makin jauh = meter makin besar', () => {
    expect(ujungAntreanMeterKal(kal, kaki, UKURAN, 0)).toBe(0);
    let sebelum = 0;
    for (let p = 1; p <= 20; p++) {
      const m = ujungAntreanMeterKal(kal, kaki, UKURAN, p) as number;
      expect(m).toBeGreaterThan(sebelum);
      sebelum = m;
    }
  });

  test('ujung zona (20 dari 20 pita) = jarak tanah ke sudut zona terjauh sepanjang sumbu', () => {
    // Sumbu lurus (garis berhenti sejajar sumbu X): jarak tanah ke Y0 + 60 = 60 m; titik sumbu di tengah garis.
    const m = ujungAntreanMeterKal(kal, kaki, UKURAN, 20) as number;
    expect(m).toBeGreaterThan(55);
    expect(m).toBeLessThan(65);
  });

  test('sama persis dengan definisi PengukurAntreanKotak (titik sumbu pita ke-k)', () => {
    // Bangun pengukur piksel; titik uji ada di tengah garis berhenti + normal x (k/20) x span.
    const px = (p: readonly [number, number]): [number, number] => [
      p[0] * UKURAN.lebar,
      p[1] * UKURAN.tinggi,
    ];
    const poli = kaki.zona.map(px);
    const a = px(kaki.garis.a);
    const b = px(kaki.garis.b);
    const dari = px(kaki.garis.dari);
    const ukur = new PengukurAntreanKotak(poli, a, b, tanda(sisi(a, b, dari)));
    // Kotak diletakkan tepat di titik sumbu pita k (sedikit ke dalam pita); pita yang terisi harus k.
    const h = homografiKalibrasi(kal, UKURAN);
    if (!h) throw new Error('homografi null');
    const hitung = penghitungUjungKal(h, kaki, UKURAN);
    if (!hitung) throw new Error('penghitung null');
    const tengah = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const panjangGaris = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let nx = -(b[1] - a[1]) / panjangGaris;
    let ny = (b[0] - a[0]) / panjangGaris;
    if ((dari[0] - a[0]) * nx + (dari[1] - a[1]) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    let span = 0;
    for (const p of poli)
      span = Math.max(span, (p[0] - (a[0] as number)) * nx + (p[1] - (a[1] as number)) * ny);
    for (const k of [1, 5, 12, 20]) {
      const f = (k - 0.5) / 20;
      const x = (tengah[0] as number) + nx * span * f;
      const y = (tengah[1] as number) + ny * span * f;
      expect(ukur.indeksPita([x, y])).toBe(k - 1);
      // ujung pita ke-k = titik di (k/20): ukuran meter dari penghitung = jarak tanah titik itu
      const ujung = pikselKeMeter(h, [
        (tengah[0] as number) + nx * span * (k / 20),
        (tengah[1] as number) + ny * span * (k / 20),
      ]);
      const awal = pikselKeMeter(h, [tengah[0] as number, tengah[1] as number]);
      if (!ujung || !awal) throw new Error('titik tanpa meter');
      expect(hitung(k, 20)).toBeCloseTo(Math.hypot(ujung[0] - awal[0], ujung[1] - awal[1]), 9);
    }
  });

  test('tanpa kalibrasi sah atau geometri rusak = null', () => {
    expect(ujungAntreanMeterKal(null, kaki, UKURAN, 5)).toBeNull();
    expect(ujungAntreanMeterKal({ ...kal, lebarM: 0 }, kaki, UKURAN, 5)).toBeNull();
    const rusak: GeometriKakiKal = {
      ...kaki,
      garis: { a: kaki.garis.a, b: kaki.garis.a, dari: kaki.garis.dari },
    };
    expect(ujungAntreanMeterKal(kal, rusak, UKURAN, 5)).toBeNull();
  });

  test('perspektif: pita jauh mewakili lebih banyak meter daripada pita dekat', () => {
    const m1 = ujungAntreanMeterKal(kal, kaki, UKURAN, 1) as number;
    const m20 = ujungAntreanMeterKal(kal, kaki, UKURAN, 20) as number;
    const m19 = ujungAntreanMeterKal(kal, kaki, UKURAN, 19) as number;
    expect(m20 - m19).toBeGreaterThan(m1);
  });
});

describe('bidangKaki (garis jarak di bidang jalan)', () => {
  const kal = dataKal(sudutAcuan());
  const kaki = kakiSintetis();
  const h = homografiKalibrasi(kal, UKURAN) as NonNullable<ReturnType<typeof homografiKalibrasi>>;

  test('garis pada jarak d = garis tanah melintang jalan di Y0 + d, ujung di tepi zona', () => {
    const b = bidangKaki(h, kaki, UKURAN);
    expect(b).not.toBeNull();
    if (!b) return;
    expect(b.jarakMaks).toBeGreaterThan(55);
    for (const d of [5, 10, 20]) {
      const g = b.garisPada(d);
      expect(g).not.toBeNull();
      if (!g) continue;
      // kedua ujung punya y tanah sama (garis melintang jalan) = Y0 + d
      const a = pikselKeMeter(h, [g[0][0] * UKURAN.lebar, g[0][1] * UKURAN.tinggi]);
      const c = pikselKeMeter(h, [g[1][0] * UKURAN.lebar, g[1][1] * UKURAN.tinggi]);
      expect(a?.[1]).toBeCloseTo(d, 4);
      expect(c?.[1]).toBeCloseTo(d, 4);
    }
  });

  test('di luar zona atau di balik cakrawala = null', () => {
    const b = bidangKaki(h, kaki, UKURAN);
    expect(b?.garisPada(500)).toBeNull();
    expect(b?.garisPada(-5)).toBeNull();
  });

  test('garis lebih jauh lebih pendek di gambar (perspektif)', () => {
    const b = bidangKaki(h, kaki, UKURAN);
    const lebarGaris = (d: number) => {
      const g = b?.garisPada(d);
      return g ? Math.abs(g[1][0] - g[0][0]) : 0;
    };
    expect(lebarGaris(10)).toBeGreaterThan(lebarGaris(40));
  });
});

describe('batas andal dan aspek', () => {
  const h = homografiKalibrasi(dataKal(sudutAcuan()), UKURAN) as NonNullable<
    ReturnType<typeof homografiKalibrasi>
  >;

  test('titik > 150 m dari persegi acuan atau dekat cakrawala = tanpa meter; dalam batas = ada', () => {
    // Baris piksel cakrawala di x tengah: w = 0.
    const yHor = -(h.h[6] * 640 + h.h[8]) / h.h[7];
    expect(pikselKeMeter(h, [640, yHor + 1e-7])).toBeNull();
    expect(pikselKeMeter(h, [640, yHor + 0.2])).toBeNull(); // jauh lebih dari 150 m
    expect(pikselKeMeter(h, [640, yHor - 5])).toBeNull(); // di atas cakrawala
    const dekat = pikselKeMeter(h, proyeksi(0, Y0 + 40));
    expect(dekat).not.toBeNull();
    // batas: ~150 m dari pusat persegi acuan
    const jauh = pikselKeMeter(h, proyeksi(0, Y0 + 140));
    expect(jauh).not.toBeNull();
    expect(pikselKeMeter(h, proyeksi(0, Y0 + 200))).toBeNull();
  });

  test('kalibrasiAspekBasi: rasio beda > 2% basi; <= 2% atau tanpa ukuranAcuan tidak', () => {
    const k = { ukuranAcuan: { lebar: 1280, tinggi: 574 } };
    expect(kalibrasiAspekBasi(k, { lebar: 2560, tinggi: 1148 })).toBe(false); // skala sama
    expect(kalibrasiAspekBasi(k, { lebar: 1280, tinggi: 580 })).toBe(false); // ~1%
    expect(kalibrasiAspekBasi(k, { lebar: 1280, tinggi: 720 })).toBe(true);
    expect(kalibrasiAspekBasi(k, { lebar: 1000, tinggi: 1000 })).toBe(true);
    expect(kalibrasiAspekBasi({}, { lebar: 1000, tinggi: 1000 })).toBe(false);
    expect(kalibrasiAspekBasi(null, { lebar: 1000, tinggi: 1000 })).toBe(false);
  });
});

describe('zona miring: pita visual konsisten dengan antreanMeter', () => {
  // Jajar genjang: sisi jauh bergeser 3 m ke kanan, jadi sudut terjauh tidak berada di sumbu garis berhenti.
  const ng = (x: number, y: number) => norm(proyeksi(x, y));
  const miring: GeometriKakiKal = {
    zona: [ng(-1.8, Y0 + 1), ng(1.8, Y0 + 1), ng(4.8, Y0 + 40), ng(1.2, Y0 + 40)],
    garis: { a: ng(-1.8, Y0), b: ng(1.8, Y0), dari: ng(0, Y0 + 10) },
  };
  const h = homografiKalibrasi(dataKal(sudutAcuan()), UKURAN) as NonNullable<
    ReturnType<typeof homografiKalibrasi>
  >;

  test('jarakMaks sama dengan antreanMeter pita penuh, dan garis pada d melewati titik sumbu pita k', () => {
    const bidang = bidangKaki(h, miring, UKURAN);
    const hitung = penghitungUjungKal(h, miring, UKURAN);
    if (!bidang || !hitung) throw new Error('bidang/penghitung null');
    expect(bidang.jarakMaks).toBeCloseTo(hitung(20, 20) as number, 6);
    // titik sumbu pita k (piksel), definisi PengukurAntreanKotak
    const px = (p: readonly [number, number]): [number, number] => [
      p[0] * UKURAN.lebar,
      p[1] * UKURAN.tinggi,
    ];
    const a = px(miring.garis.a);
    const b = px(miring.garis.b);
    const dari = px(miring.garis.dari);
    const pj = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let nx = -(b[1] - a[1]) / pj;
    let ny = (b[0] - a[0]) / pj;
    if ((dari[0] - a[0]) * nx + (dari[1] - a[1]) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    let span = 0;
    for (const p of miring.zona.map(px))
      span = Math.max(span, (p[0] - a[0]) * nx + (p[1] - a[1]) * ny);
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    for (const k of [3, 8, 14, 20]) {
      const d = hitung(k, 20) as number;
      const c = bidang.garisPada(d * (k === 20 ? 1 - 1e-7 : 1));
      expect(c).not.toBeNull();
      if (!c) continue;
      const titik = [mx + nx * span * (k / 20), my + ny * span * (k / 20)];
      const p1 = px(c[0]);
      const p2 = px(c[1]);
      const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const jarakKeGaris =
        Math.abs(
          (p2[0] - p1[0]) * (p1[1] - (titik[1] as number)) -
            (p1[0] - (titik[0] as number)) * (p2[1] - p1[1]),
        ) / len;
      expect(jarakKeGaris).toBeLessThan(0.01);
    }
  });
});

describe('kisiBidang', () => {
  const h = homografiKalibrasi(dataKal(sudutAcuan()), UKURAN) as NonNullable<
    ReturnType<typeof homografiKalibrasi>
  >;
  test('kisi 1 m dan 10 m menghasilkan potongan di dalam bingkai', () => {
    for (const langkah of [1, 10]) {
      const kisi = kisiBidang(h, UKURAN, langkah);
      expect(kisi.length).toBeGreaterThan(0);
      for (const s of kisi)
        for (const p of [s.a, s.b]) {
          expect(p[0]).toBeGreaterThanOrEqual(0);
          expect(p[0]).toBeLessThanOrEqual(1);
          expect(p[1]).toBeGreaterThanOrEqual(0);
          expect(p[1]).toBeLessThanOrEqual(1);
        }
    }
    expect(kisiBidang(h, UKURAN, 1).length).toBeGreaterThan(kisiBidang(h, UKURAN, 10).length);
  });
  test('jangkauan melebarkan kisi sampai zona terjauh (dibatasi)', () => {
    const tanpa = kisiBidang(h, UKURAN, 10);
    const dengan = kisiBidang(h, UKURAN, 10, jangkauanTitikM(h, [proyeksi(0, Y0 + 100)]));
    expect(dengan.length).toBeGreaterThan(tanpa.length);
    // jangkauan sangat besar tetap dibatasi (garis per arah <= 61, 24 potongan per garis)
    const besar = kisiBidang(h, UKURAN, 1, 1e9);
    expect(besar.length).toBeLessThanOrEqual(2 * 61 * 24);
    expect(jangkauanTitikM(h, [])).toBe(0);
  });
  test('langkah tak sah kosong', () => {
    expect(kisiBidang(h, UKURAN, 0)).toEqual([]);
    expect(kisiBidang(h, UKURAN, -1)).toEqual([]);
  });
});
