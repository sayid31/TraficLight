import { describe, expect, test } from 'bun:test';
import {
  buatPemeta,
  cocokkanProyektif,
  galatSkala,
  meterKePita,
  panjangZonaMeter,
  pemetaLinear,
  pitaKeMeter,
  selisihUjung,
  skalaDariPanjang,
  skalaSah,
  type TitikSkala,
  ujungAntreanMeter,
} from '../../server/lalin/skala';

/**
 * Kamera perspektif sintetis: kamera menghadap sepanjang jalan, garis berhenti pada jarak Z0 dari pusat proyeksi.
 * Posisi layar titik sejauh Z meter dari garis berhenti: s(Z) = K * Z / (Z0 + Z) (menuju cakrawala). Pita = s / s(zona).
 */
const Z0 = 20;
const K = 1;
const PANJANG_ZONA = 80;
const s = (z: number) => (K * z) / (Z0 + z);
const pitaDariMeter = (z: number) => s(z) / s(PANJANG_ZONA);
const titik = (z: number): TitikSkala => ({ pita: pitaDariMeter(z), meter: z });

describe('skala proyektif: kamera sintetis dengan jawaban diketahui', () => {
  const skala: TitikSkala[] = [{ pita: 0, meter: 0 }, titik(10), titik(20), titik(40)];

  test('tiga titik acuan -> mode proyektif dan ekstrapolasi ke ujung zona tepat', () => {
    expect(skalaSah(skala)).toBe(true);
    const p = buatPemeta(skala);
    expect(p.mode).toBe('proyektif');
    // ujung zona (pita 1) dan titik di antara/di luar titik acuan terjauh
    expect(p.pitaKeMeter(1)).toBeCloseTo(PANJANG_ZONA, 6);
    for (const z of [5, 10, 15, 30, 40, 55, 60, 70, 80])
      expect(p.pitaKeMeter(pitaDariMeter(z))).toBeCloseTo(z, 6);
    expect(panjangZonaMeter(skala)).toBeCloseTo(PANJANG_ZONA, 6);
  });

  test('linear salah di luar titik acuan (alasan memakai proyektif)', () => {
    const linear = pitaKeMeter(skala.slice(0, 2), 1); // dua titik: tetap linear
    expect(Math.abs(linear - PANJANG_ZONA)).toBeGreaterThan(10);
    expect(buatPemeta(skala.slice(0, 2)).mode).toBe('linear');
    expect(buatPemeta(skala.slice(0, 2)).pitaKeMeter(pitaDariMeter(10))).toBeCloseTo(10, 9);
  });

  test('meter -> pita adalah kebalikan tepat, dijepit di 0 dan ujung zona', () => {
    const p = buatPemeta(skala);
    for (const z of [1, 10, 10.0001, 33, 80])
      expect(p.meterKePita(z)).toBeCloseTo(pitaDariMeter(z), 8);
    expect(p.meterKePita(-3)).toBe(0);
    expect(p.meterKePita(500)).toBe(1);
    expect(meterKePita(skala, 10)).toBeCloseTo(pitaDariMeter(10), 8);
    // monoton naik
    let sebelum = -1;
    for (let i = 0; i <= 100; i++) {
      const m = p.pitaKeMeter(i / 100);
      expect(m).toBeGreaterThanOrEqual(sebelum);
      sebelum = m;
    }
  });

  test('lebih dari tiga titik pada kurva yang sama: tetap tepat; antreanMeter memakai pemetaan baru', () => {
    const banyak = [{ pita: 0, meter: 0 }, titik(10), titik(20), titik(30), titik(40), titik(50)];
    expect(skalaSah(banyak)).toBe(true);
    const p = buatPemeta(banyak);
    expect(p.mode).toBe('proyektif');
    expect(p.pitaKeMeter(1)).toBeCloseTo(PANJANG_ZONA, 6);
    // 10 dari 20 pita = pita 0,5 -> Z dengan s = 0,4 * ... : Z = Z0 * (0,5 * s(80)) / (K - 0,5 * s(80))
    const sTengah = 0.5 * s(PANJANG_ZONA);
    const benar = (Z0 * sTengah) / (K - sTengah);
    expect(ujungAntreanMeter(banyak, 10, 20)).toBeCloseTo(benar, 6);
  });

  test('titik terakhir di pita < 1 sah dan sisanya diperkirakan', () => {
    expect(galatSkala(skala)).toEqual([]);
    expect(skala[skala.length - 1]?.pita).toBeLessThan(1);
  });

  test('galat kecil pada pita (pembulatan klik) tetap proyektif, ekstrapolasi mendekati', () => {
    const berisik: TitikSkala[] = [
      { pita: 0, meter: 0 },
      { pita: Math.round(titik(10).pita * 1000) / 1000, meter: 10 },
      { pita: Math.round(titik(20).pita * 1000) / 1000, meter: 20 },
      { pita: Math.round(titik(40).pita * 1000) / 1000, meter: 40 },
    ];
    const p = buatPemeta(berisik);
    expect(p.mode).toBe('proyektif');
    expect(Math.abs(p.pitaKeMeter(1) - PANJANG_ZONA)).toBeLessThan(3);
  });
});

describe('skala proyektif: kasus rusak jatuh ke linear per segmen', () => {
  test('c terlalu negatif (penyebut mendekati nol) ditolak', () => {
    const rusak: TitikSkala[] = [
      { pita: 0, meter: 0 },
      { pita: 0.1, meter: 1 },
      { pita: 0.2, meter: 10 },
    ];
    expect(cocokkanProyektif(rusak)).toBeNull();
    const p = buatPemeta(rusak);
    expect(p.mode).toBe('linear');
    expect(p.pitaKeMeter(0.1)).toBe(1);
    expect(p.pitaKeMeter(0.2)).toBe(10);
    expect(p.pitaKeMeter(0.15)).toBeCloseTo(5.5, 9);
  });

  test('titik lain jauh dari kurva (di luar toleransi) -> linear', () => {
    const tak: TitikSkala[] = [
      { pita: 0, meter: 0 },
      { pita: 0.25, meter: 10 },
      { pita: 0.5, meter: 40 }, // pencilan
      { pita: 0.75, meter: 30 },
    ];
    // tidak naik tegas = skala tak sah; pemeta tetap tidak melempar dan hasilnya terhingga
    expect(skalaSah(tak)).toBe(false);
    expect(Number.isFinite(buatPemeta(tak).pitaKeMeter(0.6))).toBe(true);

    const pencilan: TitikSkala[] = [
      { pita: 0, meter: 0 },
      { pita: 0.2, meter: 5 },
      { pita: 0.5, meter: 30 },
      { pita: 0.8, meter: 31 },
      { pita: 1, meter: 40 },
    ];
    expect(skalaSah(pencilan)).toBe(true);
    const p = buatPemeta(pencilan);
    expect(p.mode).toBe('linear');
    for (const t of pencilan) expect(p.pitaKeMeter(t.pita)).toBeCloseTo(t.meter, 9);
  });

  test('panjang zona perkiraan di atas batas wajar ditolak (linear)', () => {
    const besar: TitikSkala[] = [
      { pita: 0, meter: 0 },
      { pita: 0.5, meter: 300 },
      { pita: 0.6, meter: 400 },
    ];
    // a=400, c=-0,667 (sah), tetapi ujung zona = a/(1+c) = 1200 m > 500: model ditolak
    expect(cocokkanProyektif(besar)).toBeNull();
    expect(buatPemeta(besar).mode).toBe('linear');
    // skala sendiri tak sah karena panjang zona perkiraan tak wajar
    expect(galatSkala(besar).map((g) => g.kode)).toEqual(['skala-panjang-tak-wajar']);
  });

  test('tiga titik kolinear = c 0 (sama dengan linear), tidak membagi nol', () => {
    const lurus: TitikSkala[] = [
      { pita: 0, meter: 0 },
      { pita: 0.5, meter: 10 },
      { pita: 1, meter: 20 },
    ];
    const m = cocokkanProyektif(lurus);
    expect(m?.c).toBeCloseTo(0, 12);
    expect(pitaKeMeter(lurus, 0.25)).toBeCloseTo(5, 9);
    expect(meterKePita(lurus, 15)).toBeCloseTo(0.75, 9);
  });

  test('titik duplikat tidak membuat NaN atau galat', () => {
    const dup: TitikSkala[] = [
      { pita: 0, meter: 0 },
      { pita: 0.5, meter: 10 },
      { pita: 0.5, meter: 12 },
      { pita: 1, meter: 30 },
    ];
    expect(skalaSah(dup)).toBe(false);
    const p = buatPemeta(dup);
    for (const v of [0, 0.3, 0.5, 0.9, 1]) expect(Number.isFinite(p.pitaKeMeter(v))).toBe(true);
    expect(Number.isFinite(p.meterKePita(15))).toBe(true);
  });

  test('NaN dan di luar rentang dijepit', () => {
    const p = buatPemeta(skalaDariPanjang(40));
    expect(p.pitaKeMeter(Number.NaN)).toBe(0);
    expect(p.pitaKeMeter(-1)).toBe(0);
    expect(p.pitaKeMeter(5)).toBe(40);
  });
});

describe('skala proyektif: kompatibilitas format T2', () => {
  test('skalaMeter tetap [{ pita, meter }]; titik tengah T2 tepat di simpul', () => {
    const t2 = skalaDariPanjang(30, [{ pita: 0.5, meter: 10 }]);
    expect(t2).toEqual([
      { pita: 0, meter: 0 },
      { pita: 0.5, meter: 10 },
      { pita: 1, meter: 30 },
    ]);
    expect(skalaSah(t2)).toBe(true);
    expect(pitaKeMeter(t2, 0.5)).toBeCloseTo(10, 9);
    expect(pitaKeMeter(t2, 1)).toBeCloseTo(30, 9);
    expect(panjangZonaMeter(t2)).toBeCloseTo(30, 9); // titik di pita 1 dipakai model: sama dengan yang diisi
  });

  test('dua titik T2 tetap linear', () => {
    const dua = skalaDariPanjang(40);
    expect(buatPemeta(dua).mode).toBe('linear');
    expect(pitaKeMeter(dua, 0.5)).toBe(20);
  });

  test('PERUBAHAN PERILAKU: skala T2 dengan titik tengah kini proyektif (angka dikunci), linear T2 berbeda', () => {
    const t2: TitikSkala[] = [
      { pita: 0, meter: 0 },
      { pita: 0.5, meter: 15 },
      { pita: 1, meter: 50 },
    ];
    const baru = buatPemeta(t2);
    expect(baru.mode).toBe('proyektif');
    expect(baru.kualitas).toBe('baik');
    // a = 150/7, c = -4/7: m(0,25) = 6,25 (T2 linear memberi 7,5)
    expect(baru.pitaKeMeter(0.25)).toBeCloseTo(6.25, 9);
    expect(pemetaLinear(t2).pitaKeMeter(0.25)).toBeCloseTo(7.5, 9);
    // simpul tetap tepat di kedua pemetaan
    for (const t of t2) {
      expect(baru.pitaKeMeter(t.pita)).toBeCloseTo(t.meter, 9);
      expect(pemetaLinear(t2).pitaKeMeter(t.pita)).toBeCloseTo(t.meter, 9);
    }
    // antreanMeter ikut berubah: 5 dari 20 pita
    expect(ujungAntreanMeter(t2, 5, 20)).toBeCloseTo(6.25, 9);
  });
});

describe('skala proyektif: kualitas dan kepekaan derau', () => {
  test('titik terjauh dekat garis berhenti (0,2 ; 5 m) dan (0,3 ; 8 m): ditolak, linear, kualitas kasar', () => {
    const dekat: TitikSkala[] = [
      { pita: 0, meter: 0 },
      { pita: 0.2, meter: 5 },
      { pita: 0.3, meter: 8 },
    ];
    expect(skalaSah(dekat)).toBe(true);
    const p = buatPemeta(dekat);
    expect(p.mode).toBe('linear');
    expect(p.kualitas).toBe('kasar');
    expect(cocokkanProyektif(dekat)).toBeNull();
    // linear: kemiringan segmen terakhir (30 m per pita) -> 8 + 30 x 0,7 = 29 m, tidak meloncat ke 15,9-50 m
    expect(p.pitaKeMeter(1)).toBeCloseTo(29, 9);
  });

  test('gangguan 5% pada tiap meter acuan: skala baik tidak mengubah ujung zona > 50%', () => {
    const z0 = 20;
    const s = (z: number) => z / (z0 + z);
    const t = (z: number): TitikSkala => ({ pita: s(z) / s(80), meter: z });
    const dasar = [{ pita: 0, meter: 0 }, t(10), t(20), t(40)];
    const ujung0 = buatPemeta(dasar).pitaKeMeter(1);
    expect(buatPemeta(dasar).kualitas).toBe('baik');
    for (let i = 1; i < dasar.length; i++) {
      for (const f of [0.95, 1.05]) {
        const ganggu = dasar.map((d, j) => (j === i ? { ...d, meter: d.meter * f } : d));
        const u = buatPemeta(ganggu).pitaKeMeter(1);
        expect(Math.abs(u - ujung0) / ujung0).toBeLessThan(0.5);
      }
    }
  });

  test('titik terjauh di pita < 0,35 dengan ekstrapolasi > 3x: ditolak (kasar)', () => {
    // a = 40/3 .. ujung zona jauh lebih dari 3 x 6 m, titik terjauh di pita 0,3
    const k: TitikSkala[] = [
      { pita: 0, meter: 0 },
      { pita: 0.15, meter: 3 },
      { pita: 0.3, meter: 7 },
    ];
    const p = buatPemeta(k);
    expect(p.kualitas).toBe('kasar');
    expect(p.mode).toBe('linear');
  });

  test('dua titik dekat garis berhenti juga ditandai kasar; jauh = baik', () => {
    expect(buatPemeta(skalaDariPanjang(40, [])).kualitas).toBe('baik');
    expect(
      buatPemeta([
        { pita: 0, meter: 0 },
        { pita: 0.2, meter: 8 },
      ]).kualitas,
    ).toBe('kasar');
    expect(
      buatPemeta([
        { pita: 0, meter: 0 },
        { pita: 0.6, meter: 24 },
      ]).kualitas,
    ).toBe('baik');
  });

  test('skala T2 (titik terakhir di pita 1) tidak dikenai uji ekstrapolasi', () => {
    const t2: TitikSkala[] = [
      { pita: 0, meter: 0 },
      { pita: 0.2, meter: 5 },
      { pita: 1, meter: 50 },
    ];
    expect(buatPemeta(t2).kualitas).toBe('baik');
  });
});

describe('skala proyektif: panjang zona satu sumber dengan pemetaan', () => {
  test('panjangZonaMeter == pitaKeMeter(1) dan selisihUjung = beda terhadap titik pita 1', () => {
    const z0 = 20;
    const s = (z: number) => z / (z0 + z);
    const t = (z: number): TitikSkala => ({ pita: s(z) / s(80), meter: z });
    // titik ujung zona 4% terlalu jauh dari kurva yang dibentuk tiga titik lain
    const sk: TitikSkala[] = [{ pita: 0, meter: 0 }, t(10), t(20), t(40), { pita: 1, meter: 83 }];
    expect(skalaSah(sk)).toBe(true);
    const p = buatPemeta(sk);
    expect(panjangZonaMeter(sk)).toBe(p.pitaKeMeter(1));
    expect(selisihUjung(sk)).toBeCloseTo(Math.abs(p.pitaKeMeter(1) - 83), 12);
    // T2 murni (tanpa titik tengah): linear, ujung = meter yang diisi, selisih 0
    expect(selisihUjung(skalaDariPanjang(40))).toBe(0);
    // titik terakhir belum di pita 1: tidak ada selisih (perkiraan)
    expect(
      selisihUjung([
        { pita: 0, meter: 0 },
        { pita: 0.5, meter: 20 },
      ]),
    ).toBe(0);
  });
});
