/** Tingkat macet T3: seri sintetis tanpa DB/jaringan. */
import { describe, expect, test } from 'bun:test';
import { AMBANG_BAWAAN } from '../../server/lalin/tingkat-meter';
import { tingkatUntukRingkasan } from '../../server/simpang/ringkasan';
import {
  BEKU_MS,
  type HasilTingkat,
  JENDELA_TINGKAT_MS,
  langkahEma,
  langkahTingkat,
  type MasukanTingkat,
  persentil,
  type StatusTingkat,
  statusAwalTingkat,
} from '../../server/simpang/tingkat';

const T0 = 1_000_000;
const N = 20;

type Isi = Partial<MasukanTingkat>;

/** Jalankan seri 1 sampel/dtk; `meterDi(i)` = meter pada detik ke-i. */
function jalankan(
  detik: number,
  meterDi: (i: number) => number | null,
  isi: (i: number) => Isi = () => ({}),
  mulai: { st?: StatusTingkat; t0?: number } = {},
) {
  let st = mulai.st ?? statusAwalTingkat();
  const t0 = mulai.t0 ?? T0;
  const hasil: HasilTingkat[] = [];
  for (let i = 0; i < detik; i++) {
    const meter = meterDi(i);
    const dasar: MasukanTingkat = {
      waktuMs: t0 + i * 1000,
      sehat: true,
      skala: 'ada',
      meter,
      pita: meter === null ? N : meter > 0 ? Math.max(1, Math.round(meter / 10)) : 0,
      nPita: N,
      menunggu: 0,
      totalDiZona: 0,
    };
    const r = langkahTingkat(st, { ...dasar, ...isi(i) });
    st = r.status;
    hasil.push(r.hasil);
  }
  return { st, hasil, akhir: hasil[hasil.length - 1] as HasilTingkat };
}

describe('persentil dan EMA', () => {
  test('persentil nearest-rank', () => {
    expect(persentil([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9);
    expect(persentil([5], 0.9)).toBe(5);
  });
  test('EMA: nilai pertama apa adanya, lalu mendekat; dt 0 tidak mengubah', () => {
    expect(langkahEma(null, 10, 1000, 5000)).toBe(10);
    expect(langkahEma(0, 10, 0, 5000)).toBe(0);
    const v = langkahEma(0, 10, 5000, 5000);
    expect(v).toBeGreaterThan(6);
    expect(v).toBeLessThan(6.5);
  });
});

describe('null vs 0', () => {
  test('skala ada, tanpa antrean = 0 m = lancar', () => {
    const { akhir } = jalankan(130, () => 0);
    expect(akhir.status).toBe('dinilai');
    expect(akhir.tingkat).toBe('lancar');
    expect(akhir.meterEma).toBe(0);
  });
  test('skala kosong = tidak-dinilai, bukan lancar', () => {
    const { akhir } = jalankan(
      130,
      () => null,
      () => ({ skala: 'kosong', pita: 0 }),
    );
    expect(akhir.status).toBe('tidak-dinilai');
    expect(akhir.tingkat).toBeNull();
    expect(akhir.alasan).toBe('skala-kosong');
  });
  test('zona tanpa pengukur (terukur false) = tidak-dinilai tidak-terukur, bukan lancar', () => {
    const { akhir } = jalankan(
      130,
      () => null,
      () => ({ terukur: false, pita: 0 }),
    );
    expect(akhir.status).toBe('tidak-dinilai');
    expect(akhir.alasan).toBe('tidak-terukur');
  });
  test('kalibrasi basi = tidak-dinilai', () => {
    const { akhir } = jalankan(
      5,
      () => null,
      () => ({ skala: 'kalibrasi-basi' }),
    );
    expect(akhir.alasan).toBe('kalibrasi-basi');
  });
  test('jendela belum terisi = data-kurang', () => {
    const { akhir } = jalankan(30, () => 0);
    expect(akhir.status).toBe('tidak-dinilai');
    expect(akhir.alasan).toBe('data-kurang');
  });
});

describe('aturan tingkat', () => {
  test('antrean siklik (0..120 m tiap 60 dtk) tidak jadi macet', () => {
    const { hasil } = jalankan(600, (i) => (i % 60 < 30 ? (i % 60) * 4 : 0));
    const dinilai = hasil.filter((h) => h.status === 'dinilai');
    expect(dinilai.length).toBeGreaterThan(400);
    for (const h of dinilai) expect(['lancar', 'padat']).toContain(h.tingkat as string);
  });
  test('siklik pendek tetap lancar', () => {
    const { hasil } = jalankan(400, (i) => (i % 40 < 15 ? 20 : 0));
    for (const h of hasil.filter((x) => x.status === 'dinilai')) expect(h.tingkat).toBe('lancar');
  });
  test('antrean tak habis (>= ambang macet, lantai tinggi, kendaraan diam) = macet-parah', () => {
    const { akhir } = jalankan(
      300,
      () => 160,
      () => ({ menunggu: 9, totalDiZona: 10 }),
    );
    expect(akhir.tingkat).toBe('macet-parah');
    expect(akhir.lantaiM).toBeGreaterThanOrEqual(AMBANG_BAWAAN[0]);
  });
  test('antrean panjang tetapi bergerak (rasio diam rendah) tidak otomatis macet-parah', () => {
    const { akhir } = jalankan(
      300,
      () => 160,
      () => ({ menunggu: 1, totalDiZona: 10 }),
    );
    expect(akhir.tingkat).toBe('macet');
  });
  test('di luar batas andal (meter null, pita penuh): macet; macet-parah bila diam', () => {
    const a = jalankan(300, () => null);
    expect(a.akhir.penuhTanpaMeter).toBe(true);
    expect(a.akhir.tingkat).toBe('macet');
    const b = jalankan(
      300,
      () => null,
      () => ({ menunggu: 8, totalDiZona: 10 }),
    );
    expect(b.akhir.tingkat).toBe('macet-parah');
  });
  test('ambang per kaki dipakai', () => {
    let st = statusAwalTingkat();
    let h: HasilTingkat | undefined;
    for (let i = 0; i < 130; i++) {
      const r = langkahTingkat(
        st,
        {
          waktuMs: T0 + i * 1000,
          sehat: true,
          skala: 'ada',
          meter: 30,
          pita: 3,
          nPita: N,
          menunggu: 0,
          totalDiZona: 0,
        },
        [10, 20, 25],
      );
      st = r.status;
      h = r.hasil;
    }
    expect(h?.tingkat).toBe('macet-parah');
  });
});

describe('kamera putus', () => {
  const mapan = () =>
    jalankan(
      200,
      () => 160,
      () => ({ menunggu: 9, totalDiZona: 10 }),
    );
  test('beku sampai BEKU_MS lalu tidak-dinilai, tidak pernah lancar', () => {
    const { st } = mapan();
    const tAkhir = T0 + 199 * 1000;
    const a = langkahTingkat(st, {
      waktuMs: tAkhir + 5000,
      sehat: false,
      skala: 'ada',
      meter: null,
      pita: 0,
      nPita: N,
      menunggu: 0,
      totalDiZona: 0,
    });
    expect(a.hasil.tingkat).toBe('macet-parah');
    expect(a.hasil.beku).toBe(true);
    const b = langkahTingkat(a.status, {
      waktuMs: tAkhir + BEKU_MS + 1000,
      sehat: false,
      skala: 'ada',
      meter: null,
      pita: 0,
      nPita: N,
      menunggu: 0,
      totalDiZona: 0,
    });
    expect(b.hasil.status).toBe('tidak-dinilai');
    expect(b.hasil.alasan).toBe('data-basi');
    expect(b.hasil.tingkat).toBeNull();
  });
  test('setelah putus lama dan pulih: mulai dari awal (data-kurang), bukan lancar', () => {
    const { st } = mapan();
    const r = langkahTingkat(st, {
      waktuMs: T0 + 199_000 + 600_000,
      sehat: true,
      skala: 'ada',
      meter: 0,
      pita: 0,
      nPita: N,
      menunggu: 0,
      totalDiZona: 0,
    });
    expect(r.hasil.alasan).toBe('data-kurang');
  });
  test('ringkasan: kaki basi menjadi tidak-dinilai', () => {
    const { akhir } = mapan();
    const r = tingkatUntukRingkasan(akhir, true);
    expect(r.status).toBe('tidak-dinilai');
    expect(r.alasan).toBe('data-basi');
    expect(tingkatUntukRingkasan(akhir, false)).toBe(akhir);
  });
});

describe('histeresis', () => {
  test('naik butuh >= 10 dtk terus-menerus, satu tingkat per langkah', () => {
    const mapan = jalankan(130, () => 0);
    // Mulai 130 detik, lalu antrean 120 m (padat) terus-menerus: puncak p90 naik setelah ~12 dtk.
    const { hasil } = jalankan(
      80,
      () => 120,
      () => ({}),
      { st: mapan.st, t0: T0 + 130_000 },
    );
    const urut = hasil.map((h) => h.tingkat);
    expect(urut[0]).toBe('lancar');
    expect(urut[urut.length - 1]).toBe('padat');
    // Tidak melompat ke macet.
    expect(urut).not.toContain('macet');
  });
  test('berkedip di sekitar ambang tidak mengubah tingkat bolak-balik', () => {
    // Mapan di padat (80 m), lalu antrean berganti 45/55 m tiap detik di sekitar ambang 50 m.
    const mapan = jalankan(200, () => 80);
    expect(mapan.akhir.tingkat).toBe('padat');
    const { hasil } = jalankan(
      300,
      (i) => (i % 2 ? 45 : 55),
      () => ({}),
      { st: mapan.st, t0: T0 + 200_000 },
    );
    let perubahan = 0;
    for (let i = 1; i < hasil.length; i++)
      if (hasil[i]?.tingkat !== hasil[i - 1]?.tingkat) perubahan++;
    expect(perubahan).toBeLessThanOrEqual(1);
  });
  test('turun butuh >= 30 dtk', () => {
    const mapan = jalankan(200, () => 80);
    const { hasil } = jalankan(
      300,
      () => 0,
      () => ({}),
      { st: mapan.st, t0: T0 + 200_000 },
    );
    const pertamaLancar = hasil.findIndex((h) => h.tingkat === 'lancar');
    expect(pertamaLancar).toBeGreaterThanOrEqual(30);
  });
});

test('JENDELA_TINGKAT_MS = 120 dtk', () => {
  expect(JENDELA_TINGKAT_MS).toBe(120_000);
});
