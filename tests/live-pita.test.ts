/** Pita 10 m berwarna tingkat di video langsung (T2b): rencana dari pesan penanda, legenda, dan gambar (kanvas palsu). */
import { describe, expect, test } from 'bun:test';
import { adaptorPenanda } from '../app/lib/live/label-kotak';
import {
  ALFA_PITA,
  adaSkalaLive,
  gambarPitaLive,
  isiPitaDariKaki,
  kakiBerSkala,
  kakiTanpaSkala,
  legendaTingkat,
  rencanaPitaLive,
  TEKS_SKALA_BELUM,
} from '../app/lib/live/pita-live';
import { skalaContain } from '../app/lib/live/video-simpang';
import type { PenandaLive } from '../server/deteksi/kontrak-live';
import { warnaTingkatRgba } from '../server/lalin/tingkat-meter';

const UKURAN = { lebar: 1280, tinggi: 720 };

function penanda(extra: Partial<PenandaLive['kaki'][number]> = {}): PenandaLive {
  return {
    kaki: [
      {
        nama: 'Timur',
        zonaAntrean: [
          [0.4, 0.2],
          [0.6, 0.2],
          [0.6, 0.8],
          [0.4, 0.8],
        ],
        garisBerhenti: { a: [0.4, 0.8], b: [0.6, 0.8], dari: [0.5, 0.7] },
        ambangTingkatMeter: [10, 30, 60], // dipasang eksplisit: tes ini menguji geometri, bukan ambang bawaan
        ...extra,
      },
    ],
    areaLain: [],
  };
}
const SKALA = [
  { pita: 0, meter: 0 },
  { pita: 1, meter: 40 },
];

interface Rekam {
  g: CanvasRenderingContext2D;
  isi: { warna: string; titik: [number, number][] }[];
  teks: { t: string; x: number; y: number }[];
  garisPutus: number[][];
}
function kanvasPalsu(): Rekam {
  const isi: Rekam['isi'] = [];
  const teks: Rekam['teks'] = [];
  const garisPutus: number[][] = [];
  let jalur: [number, number][] = [];
  const dasar: Record<string, unknown> = {
    fillStyle: '',
    beginPath: () => {
      jalur = [];
    },
    moveTo: (x: number, y: number) => jalur.push([x, y]),
    lineTo: (x: number, y: number) => jalur.push([x, y]),
    fill: () => isi.push({ warna: String(dasar.fillStyle), titik: [...jalur] }),
    fillText: (t: string, x: number, y: number) => teks.push({ t, x, y }),
    setLineDash: (d: number[]) => garisPutus.push(d),
  };
  const g = new Proxy(dasar, {
    get: (t, k: string) => (k in t ? t[k] : () => {}),
    set: (t, k: string, v) => {
      t[k] = v;
      return true;
    },
  });
  return { g: g as unknown as CanvasRenderingContext2D, isi, teks, garisPutus };
}

describe('pita live: rencana', () => {
  test('hanya kaki dengan skala; tanpa skala = kosong dan petunjuk "Skala belum diisi"', () => {
    expect(adaSkalaLive(penanda())).toBe(false);
    expect(rencanaPitaLive(penanda(), UKURAN)).toEqual([]);
    expect(adaSkalaLive(null)).toBe(false);
    expect(kakiBerSkala(undefined)).toEqual([]);
    expect(TEKS_SKALA_BELUM).toBe('Skala belum diisi');
    const r = rencanaPitaLive(penanda({ skalaMeter: SKALA }), UKURAN);
    expect(r.length).toBe(1);
    expect(adaSkalaLive(penanda({ skalaMeter: SKALA }))).toBe(true);
  });

  test('ambang kaki dipakai bila ada, selain itu bawaan', () => {
    const bawaan = rencanaPitaLive(penanda({ skalaMeter: SKALA }), UKURAN)[0];
    expect(bawaan?.bagian.map((b) => b.tingkat)).toEqual(['lancar', 'padat', 'padat', 'macet']);
    expect(bawaan?.bagian.find((b) => b.dariM === 30)?.tingkat).toBe('macet');
    const kustom = rencanaPitaLive(
      penanda({ skalaMeter: SKALA, ambangTingkatMeter: [5, 15, 25] }),
      UKURAN,
    )[0];
    expect(kustom?.bagian.find((b) => b.dariM === 30)?.tingkat).toBe('macet-parah');
    expect(kustom?.bagian.find((b) => b.dariM === 0)?.tingkat).toBe('lancar');
  });

  test('skala tak sah pada pesan tidak digambar (tanpa melempar)', () => {
    const rusak = penanda({
      skalaMeter: [
        { pita: 0, meter: 0 },
        { pita: 0.5, meter: 30 },
        { pita: 1, meter: 10 },
      ],
    });
    expect(rencanaPitaLive(rusak, UKURAN)).toEqual([]);
  });

  test('legenda: empat tingkat dengan nama, warna, dan rentang dari ambang', () => {
    const l = legendaTingkat(penanda({ skalaMeter: SKALA }));
    expect(l.seragam).toBe(true);
    expect(l.butir.map((x) => x.label)).toEqual(['Lancar', 'Padat', 'Macet', 'Macet parah']);
    expect(l.butir.map((x) => x.rentang)).toEqual(['< 10 m', '10-30 m', '30-60 m', '>= 60 m']);
    expect(new Set(l.butir.map((x) => x.warna)).size).toBe(4);
    expect(
      legendaTingkat(penanda({ skalaMeter: SKALA, ambangTingkatMeter: [5, 15, 25] })).butir[1]
        ?.rentang,
    ).toBe('5-15 m');
  });

  test('legenda: ambang berbeda antar kaki = rentang dikosongkan (tidak menyesatkan)', () => {
    const p = penanda({ skalaMeter: SKALA });
    p.kaki.push({
      ...(p.kaki[0] as PenandaLive['kaki'][number]),
      nama: 'Barat',
      ambangTingkatMeter: [5, 15, 25],
    });
    const l = legendaTingkat(p);
    expect(l.seragam).toBe(false);
    expect(l.butir.every((x) => x.rentang === '')).toBe(true);
    expect(l.butir.map((x) => x.label).length).toBe(4);
  });

  test('"Skala belum diisi" per kaki, bukan hanya bila semua kosong', () => {
    const p = penanda({ skalaMeter: SKALA });
    p.kaki.push({
      ...(p.kaki[0] as PenandaLive['kaki'][number]),
      nama: 'Barat',
      skalaMeter: undefined,
    });
    expect(kakiTanpaSkala(p)).toEqual(['Barat']);
    expect(kakiTanpaSkala(penanda())).toEqual(['Timur']);
    expect(kakiTanpaSkala(penanda({ skalaMeter: SKALA }))).toEqual([]);
    expect(kakiTanpaSkala(null)).toEqual([]);
  });
});

describe('pita live: gambar di bawah transformasi contain', () => {
  test('sudut pita dalam piksel video, warna tingkat translusen, label meter', () => {
    const rencana = rencanaPitaLive(penanda({ skalaMeter: SKALA }), UKURAN);
    const { g, isi, teks } = kanvasPalsu();
    gambarPitaLive(g, rencana, UKURAN, 1, new Map([['Timur', 100]]));
    // bagian pertama (0-10 m = pita 0 - 0,25): y 0,8 -> 0,65 pada frame 720 piksel; x 0,4..0,6 x 1280
    const b0 = isi[0];
    expect(b0?.warna).toBe(warnaTingkatRgba('lancar', ALFA_PITA));
    expect(b0?.titik[0]?.[0]).toBeCloseTo(0.4 * 1280, 6);
    expect(b0?.titik[0]?.[1]).toBeCloseTo(0.8 * 720, 6);
    expect(b0?.titik[2]?.[1]).toBeCloseTo(0.65 * 720, 6);
    expect(isi.map((i) => i.warna)).toContain(warnaTingkatRgba('macet', ALFA_PITA));
    expect(isi.length).toBe(4);
    expect(teks.map((t) => t.t)).toEqual(['10 m', '20 m', '30 m', '40 m']);
    // label berpusat di titik tengah garis 10 m (tengah antara x 0,4 dan 0,6; y garisnya), tanpa offset ke atas
    expect(teks[0]?.x).toBeCloseTo(0.5 * 1280, 6);
    expect(teks[0]?.y).toBeCloseTo(0.65 * 720, 6);
  });

  test('bagian perkiraan lebih pudar dan garisnya putus-putus, label bertanda *', () => {
    const rencana = rencanaPitaLive(
      penanda({
        skalaMeter: [
          { pita: 0, meter: 0 },
          { pita: 0.25, meter: 10 },
          { pita: 0.5, meter: 30 },
        ],
      }),
      UKURAN,
    );
    const { g, isi, teks, garisPutus } = kanvasPalsu();
    gambarPitaLive(g, rencana, UKURAN, 1, new Map([['Timur', 100]]));
    expect(isi.some((i) => i.warna === warnaTingkatRgba('macet-parah', ALFA_PITA * 0.6))).toBe(
      true,
    );
    expect(teks.filter((t) => t.t.endsWith('*')).map((t) => t.t)).toEqual(['40 m*', '50 m*']);
    expect(garisPutus.some((d) => d.length > 0)).toBe(true);
  });

  test('pillarbox: titik pita jatuh di piksel layar yang benar setelah translate/scale contain', () => {
    const s = skalaContain(1000, 400, 1280, 720);
    if (!s) throw new Error('skala null');
    const a = adaptorPenanda(s);
    const rencana = rencanaPitaLive(penanda({ skalaMeter: SKALA }), UKURAN);
    const { g, isi } = kanvasPalsu();
    // kanvas palsu tidak menerapkan transformasi: terapkan manual pada titik yang direkam
    gambarPitaLive(g, rencana, UKURAN, a.skalaGaris, new Map([['Timur', 100]]));
    const p = isi[0]?.titik[0] as [number, number];
    const layarX = a.dx + p[0] * a.skala;
    const layarY = a.dy + p[1] * a.skala;
    expect(layarX).toBeCloseTo(s.dx + 0.4 * s.lebar, 6);
    expect(layarY).toBeCloseTo(s.dy + 0.8 * s.tinggi, 6);
  });

  test('T4: hanya pita terisi antrean yang berwarna (warna per jarak pita), pita kosong hanya garis', () => {
    const rencana = rencanaPitaLive(penanda({ skalaMeter: SKALA }), UKURAN);
    // antrean 15 m: pita 0-10 dan 10-20 terisi (dariM < 15); 20-30 dst tetap garis
    const sebagian = kanvasPalsu();
    gambarPitaLive(sebagian.g, rencana, UKURAN, 1, new Map([['Timur', 15]]));
    expect(sebagian.isi.length).toBe(2);
    expect(sebagian.isi.map((i) => i.warna)).toEqual([
      warnaTingkatRgba('lancar', ALFA_PITA),
      warnaTingkatRgba('padat', ALFA_PITA),
    ]);
    expect(sebagian.teks.length).toBe(4); // semua label tetap
    // tanpa isi, antrean 0 m, atau meter tak diketahui (null): tidak ada isian
    for (const isi of [undefined, new Map([['Timur', 0]]), new Map([['Timur', null]])]) {
      const k = kanvasPalsu();
      gambarPitaLive(k.g, rencana, UKURAN, 1, isi);
      expect(k.isi.length).toBe(0);
      expect(k.teks.length).toBe(4);
    }
    // kaki lain tidak ikut terisi
    const lain = kanvasPalsu();
    gambarPitaLive(lain.g, rencana, UKURAN, 1, new Map([['Barat', 40]]));
    expect(lain.isi.length).toBe(0);
  });

  test('T4: label meter jarang, tiap 10 m sampai 50 m lalu tiap 50 m', () => {
    const luas = penanda({
      skalaMeter: [
        { pita: 0, meter: 0 },
        { pita: 1, meter: 160 },
      ],
    });
    const rencana = rencanaPitaLive(luas, UKURAN);
    const { g, teks } = kanvasPalsu();
    gambarPitaLive(g, rencana, UKURAN, 1);
    expect(teks.map((t) => t.t)).toEqual([
      '10 m',
      '20 m',
      '30 m',
      '40 m',
      '50 m',
      '100 m',
      '150 m',
    ]);
  });

  test('isiPitaDariKaki: antreanMeter, penuh tanpa meter = batas andal, selain itu null', () => {
    const peta = isiPitaDariKaki([
      { nama: 'A', antreanMeter: 12 },
      { nama: 'B', antreanMeter: null, tingkatMacet: { penuhTanpaMeter: true } },
      { nama: 'C', antreanMeter: null, tingkatMacet: { penuhTanpaMeter: false } },
      { nama: 'D' },
    ]);
    expect(peta.get('A')).toBe(12);
    expect(peta.get('B')).toBe(150);
    expect(peta.get('C')).toBeNull();
    expect(peta.get('D')).toBeNull();
  });

  test('tanpa rencana tidak menggambar apa pun', () => {
    const { g, isi, teks } = kanvasPalsu();
    gambarPitaLive(g, [], UKURAN, 1);
    expect(isi.length + teks.length).toBe(0);
  });
});
