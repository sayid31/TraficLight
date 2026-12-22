import { describe, expect, test } from 'bun:test';
import {
  acakDeterministik,
  bangkitkanGrain,
  DASH_CAT_M,
  KEPADATAN_GRAIN,
  LEBAR_CAT_M,
  MAKS_SEGMEN_DASH,
  persegiKePiksel,
  potongDash,
  rencanaCat,
  SISI_GRAIN,
} from '../app/lib/live/cat-jalan';
import { gambarPenanda } from '../app/lib/live/penanda-live';
import type { PenandaLive } from '../server/deteksi/kontrak-live';
import { homografiKalibrasi, pikselKeMeter } from '../server/lalin/kalibrasi';

const UKURAN = { lebar: 1280, tinggi: 574 };
const KAL = {
  titik: [
    [0.3, 0.95],
    [0.7, 0.95],
    [0.58, 0.45],
    [0.42, 0.45],
  ] as [number, number][],
  lebarM: 3.5,
  panjangM: 12,
  ukuranAcuan: UKURAN,
};

function penanda(opsi: { masuk?: boolean; kal?: boolean } = {}): PenandaLive {
  return {
    kaki: [
      {
        nama: 'Timur',
        zonaAntrean: [
          [0.42, 0.5],
          [0.58, 0.5],
          [0.7, 0.9],
          [0.3, 0.9],
        ],
        garisBerhenti: { a: [0.32, 0.9], b: [0.68, 0.9], dari: [0.5, 0.6] },
        ...(opsi.masuk
          ? {
              garisMasuk: {
                a: [0.44, 0.52],
                b: [0.56, 0.52],
                dari: [0.5, 0.9] as [number, number],
              },
            }
          : {}),
      },
    ],
    areaLain: [],
    ...(opsi.kal === false ? {} : { kalibrasi: KAL }),
  } as PenandaLive;
}

const lebarPx = (t: [number, number][]) => Math.hypot(t[0][0] - t[3][0], t[0][1] - t[3][1]);

describe('cat jalan: logika murni', () => {
  test('potongDash: segmen 1 m, celah 1 m, ujung dipotong, batas jumlah', () => {
    expect(potongDash(5)).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ]);
    expect(potongDash(2.5)).toEqual([
      [0, 1],
      [2, 2.5],
    ]);
    expect(potongDash(0)).toEqual([]);
    expect(potongDash(1e6).length).toBe(MAKS_SEGMEN_DASH);
    expect(DASH_CAT_M).toEqual({ segmen: 1, celah: 1 });
  });

  test('persegi: lebar piksel mengecil ke arah jauh (foreshortening), null tanpa panjang', () => {
    const h = homografiKalibrasi(KAL, UKURAN);
    expect(h).not.toBeNull();
    if (!h) return;
    const dekat = persegiKePiksel(h, [0.5, 1], [2.5, 1], 0.3);
    const jauh = persegiKePiksel(h, [0.5, 10], [2.5, 10], 0.3);
    expect(dekat && jauh).toBeTruthy();
    if (!dekat || !jauh) return;
    // sisi pendek (lebar cat 0,3 m) lebih tebal di piksel pada jarak dekat
    const tebal = (t: [number, number][]) => Math.hypot(t[1][0] - t[2][0], t[1][1] - t[2][1]);
    expect(tebal(dekat)).toBeGreaterThan(tebal(jauh));
    expect(persegiKePiksel(h, [1, 1], [1, 1], 0.3)).toBeNull();
  });

  test('rencanaCat: lebar nyata dalam meter (garis berhenti 0,30 m di bidang jalan)', () => {
    const r = rencanaCat(penanda(), UKURAN);
    expect(r).not.toBeNull();
    const gb = r?.find((x) => x.jenis === 'garisBerhenti');
    expect(gb?.warna).toBe('#ffffff');
    const h = homografiKalibrasi(KAL, UKURAN);
    if (!gb || !h) return;
    const a = pikselKeMeter(h, gb.titik[0] as [number, number]);
    const b = pikselKeMeter(h, gb.titik[3] as [number, number]);
    expect(a && b && Math.hypot(a[0] - b[0], a[1] - b[1])).toBeCloseTo(
      LEBAR_CAT_M.garisBerhenti,
      3,
    );
    expect(lebarPx(gb.titik)).toBeGreaterThan(0);
  });

  test('rencanaCat: garis masuk putus-putus banyak segmen, tepi zona kuning 4 sisi', () => {
    const r = rencanaCat(penanda({ masuk: true }), UKURAN) ?? [];
    expect(r.filter((x) => x.jenis === 'garisMasuk').length).toBeGreaterThan(1);
    const tepi = r.filter((x) => x.jenis === 'tepiZona');
    expect(tepi.length).toBe(4);
    expect(tepi.every((x) => x.warna === '#ffd43b')).toBe(true);
    expect(rencanaCat(penanda(), UKURAN)?.some((x) => x.jenis === 'garisMasuk')).toBe(false);
  });

  test('cadangan null: tanpa kalibrasi, kalibrasi tak sah, titik di luar batas andal', () => {
    expect(rencanaCat(null, UKURAN)).toBeNull();
    expect(rencanaCat(penanda({ kal: false }), UKURAN)).toBeNull();
    const rusak = { ...penanda(), kalibrasi: { ...KAL, lebarM: -1 } } as PenandaLive;
    expect(rencanaCat(rusak, UKURAN)).toBeNull();
    const jauh = penanda();
    (jauh.kaki[0] as { zonaAntrean: number[][] }).zonaAntrean = [
      [0.42, 0.01],
      [0.58, 0.01],
      [0.7, 0.9],
      [0.3, 0.9],
    ];
    expect(rencanaCat(jauh, UKURAN)).toBeNull();
  });

  test('grain: deterministik, ukuran petak, kepadatan mendekati target', () => {
    const a = bangkitkanGrain();
    const b = bangkitkanGrain();
    expect(a.length).toBe(SISI_GRAIN * SISI_GRAIN * 4);
    expect(Array.from(a.slice(0, 4000))).toEqual(Array.from(b.slice(0, 4000)));
    let lubang = 0;
    for (let i = 3; i < a.length; i += 4) if ((a[i] as number) > 0) lubang++;
    expect(lubang / (SISI_GRAIN * SISI_GRAIN)).toBeGreaterThan(KEPADATAN_GRAIN - 0.03);
    expect(lubang / (SISI_GRAIN * SISI_GRAIN)).toBeLessThan(KEPADATAN_GRAIN + 0.03);
    expect(acakDeterministik(1)()).not.toBe(acakDeterministik(2)());
  });
});

describe('gambarPenanda tanpaMarka', () => {
  function kanvasPalsu() {
    const panggilan: string[] = [];
    const g = new Proxy(
      {},
      {
        get: (_t, k: string) => (k === 'stroke' ? () => panggilan.push('stroke') : () => {}),
        set: () => true,
      },
    );
    return { g: g as unknown as CanvasRenderingContext2D, panggilan };
  }
  test('tepi zona dan garis tidak digambar, panah tetap', () => {
    const p = penanda({ masuk: true });
    const biasa = kanvasPalsu();
    gambarPenanda(biasa.g, p, UKURAN);
    const cat = kanvasPalsu();
    gambarPenanda(cat.g, p, UKURAN, 1, false, true);
    // biasa: zona 1 + (garis + panah) x 2; cat: hanya panah x 2
    expect(biasa.panggilan.length).toBe(5);
    expect(cat.panggilan.length).toBe(2);
  });
});
