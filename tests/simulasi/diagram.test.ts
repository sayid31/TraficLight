import { describe, expect, test } from 'bun:test';
import type { DeretHasil, HasilAlgoritma, KakiPeta } from '../../app/lib/simulasi/api';
import {
  algoritmaTerbaik,
  durasiDeret,
  kakiBerlabel,
  kakiKameraBerlabel,
  maksSumbuY,
  ringkasAntrean,
  ringkasKartu,
  tahapPada,
  titikPolyline,
  waktuFaseBerikut,
  waktuFaseSebelum,
  warnaLampu,
} from '../../app/lib/simulasi/diagram';
import { skenarioBawaan } from '../../app/lib/simulasi/format';

const fase: DeretHasil['fase'] = [
  { t: 0, fase: 0, tahap: 'hijau' },
  { t: 20, fase: 0, tahap: 'kuning' },
  { t: 23, fase: 0, tahap: 'semua_merah' },
  { t: 25, fase: 1, tahap: 'hijau' },
];

describe('tahapPada', () => {
  test('entri terakhir dengan t <= waktu', () => {
    expect(tahapPada(fase, 0)?.tahap).toBe('hijau');
    expect(tahapPada(fase, 19.9)?.tahap).toBe('hijau');
    expect(tahapPada(fase, 20)?.tahap).toBe('kuning');
    expect(tahapPada(fase, 24)?.tahap).toBe('semua_merah');
    expect(tahapPada(fase, 999)?.fase).toBe(1);
  });
  test('sebelum entri pertama dan kosong', () => {
    expect(tahapPada([{ t: 5, fase: 2, tahap: 'hijau' }], 0)?.fase).toBe(2);
    expect(tahapPada([], 3)).toBeNull();
  });
  test('waktu fase berikut/sebelum', () => {
    expect(waktuFaseBerikut(fase, 20)).toBe(23);
    expect(waktuFaseBerikut(fase, 25)).toBeNull();
    expect(waktuFaseSebelum(fase, 20)).toBe(0);
    expect(waktuFaseSebelum(fase, 0)).toBeNull();
    expect(waktuFaseSebelum(fase, 21)).toBe(20);
  });
});

describe('warnaLampu', () => {
  test('hanya kaki aktif yang hijau/kuning; semua_merah dan lainnya merah', () => {
    expect(warnaLampu(0, fase[0])).toBe('hijau');
    expect(warnaLampu(1, fase[0])).toBe('merah');
    expect(warnaLampu(0, fase[1])).toBe('kuning');
    expect(warnaLampu(0, fase[2])).toBe('merah');
    expect(warnaLampu(1, fase[3])).toBe('hijau');
    expect(warnaLampu(2, null)).toBe('merah');
  });
});

describe('titikPolyline', () => {
  const kotak = { x: 10, y: 10, w: 100, h: 50 };
  test('memetakan x dan y (y terbalik)', () => {
    // sampel ke-i pada t = (i+1) x langkah: 5, 10, 15 dari durasi 15
    const s = titikPolyline([0, 10, 5], 5, 15, 10, kotak);
    expect(s).toEqual(['43.3,60 76.7,10 110,35']);
  });
  test('null atau NaN memutus garis menjadi segmen', () => {
    const s = titikPolyline([1, null, 2, 3, Number.NaN, 4], 1, 5, 4, kotak);
    expect(s.length).toBe(3);
    expect(s[1].split(' ').length).toBe(2);
  });
  test('semua null memberi nol segmen; nilai di atas maks dipotong; durasi 0 aman', () => {
    expect(titikPolyline([null, null], 5, 5, 10, kotak)).toEqual([]);
    expect(titikPolyline([99], 5, 5, 10, kotak)).toEqual(['110,10']);
    expect(titikPolyline([0], 5, 0, 0, kotak)).toEqual(['110,60']);
  });
});

const deret: DeretHasil = {
  langkahS: 5,
  t0: 600,
  fase,
  antreanM: { U: [0, 4, null], T: [1, 2, 3], S: [], B: [null, null, null] },
};

describe('deret', () => {
  test('durasi, maks sumbu, ringkasan', () => {
    expect(durasiDeret(deret)).toBe(15);
    expect(durasiDeret({ ...deret, antreanM: { U: [], T: [], S: [], B: [] } })).toBe(26);
    expect(maksSumbuY(deret)).toBe(5);
    expect(maksSumbuY({ ...deret, antreanM: { ...deret.antreanM, T: [12] } })).toBe(15);
    const r = ringkasAntrean(deret);
    expect(r.U).toEqual({ rata: 2, puncak: 4 });
    expect(r.S).toBeNull();
    expect(r.B).toBeNull();
  });
});

describe('konvensi waktu sampel antrean', () => {
  test('sampel pertama di t = langkah; sampel terakhir tepat di akhir ukur (600 dtk, langkah 5)', () => {
    const seri = Array.from({ length: 120 }, (_, i) => i);
    const d: DeretHasil = {
      langkahS: 5,
      t0: 600,
      fase,
      antreanM: { U: seri, T: seri, S: seri, B: seri },
    };
    expect(durasiDeret(d)).toBe(600);
    const kotak = { x: 0, y: 0, w: 600, h: 10 };
    const [p] = titikPolyline(seri, 5, 600, 119, kotak);
    const titik = p.split(' ');
    expect(Number(titik[0].split(',')[0])).toBe(5);
    expect(Number(titik[119].split(',')[0])).toBe(600);
  });
  test('x sampel selaras dengan fase pada waktu yang sama', () => {
    // fase berganti pada t=20 (kuning): sampel indeks 3 (t=20) dan garis vertikal t=20 sama-sama di x=20
    const kotak = { x: 0, y: 0, w: 100, h: 10 };
    const [p] = titikPolyline([1, 1, 1, 1, 1], 5, 25, 1, kotak);
    expect(p.split(' ')[3].split(',')[0]).toBe('80');
    expect(tahapPada(fase, 20)?.tahap).toBe('kuning');
    expect((20 / 25) * kotak.w).toBe(80);
  });
  test('batas tahapPada: t negatif dan tepat di batas entri', () => {
    expect(tahapPada(fase, -5)?.tahap).toBe('hijau');
    expect(tahapPada(fase, 25)?.fase).toBe(1);
    expect(tahapPada(fase, 24.999)?.tahap).toBe('semua_merah');
  });
});

describe('kakiBerlabel', () => {
  test('label sesuai sumber', () => {
    const k = kakiBerlabel(skenarioBawaan('T'));
    expect(k.map((x) => x.label)).toEqual(['hipotesis', 'manual', 'hipotesis', 'hipotesis']);
    expect(k[0].hipotesis).toBe(true);
    expect(k[1].hipotesis).toBe(false);
    expect(k[1].nama).toBe('Timur');
  });
  test('kamera dan tanpa skenario', () => {
    const kaki = skenarioBawaan('T') as KakiPeta;
    kaki.S = { ...kaki.S, sumber: 'kamera' };
    expect(kakiBerlabel(kaki)[2].label).toBe('data kamera');
    expect(kakiKameraBerlabel(kaki)).toBe('S');
    expect(kakiKameraBerlabel(skenarioBawaan('B'))).toBe('B');
    expect(kakiBerlabel(undefined).every((x) => x.label === '' && !x.hipotesis)).toBe(true);
    expect(kakiKameraBerlabel(undefined)).toBeNull();
  });
});

const m = (rata: number) => ({ rata, bawah: null, atas: null });
const mk = (tund: number, antr: number, lolos: number) => ({
  tundaanRataS: m(tund),
  tungguP95S: m(0),
  antreanRataM: m(0),
  antreanTerpanjangM: m(antr),
  lolosPerJam: m(lolos),
  berhentiRata: m(0),
});
const alg = (t: number, tele = 0): HasilAlgoritma => ({
  perKaki: { U: mk(t, 10, 100), T: mk(t + 20, 30, 200) },
  mutu: { teleport: tele, tabrakan: m(0), kekekalanSelisih: 0 },
});

describe('ringkasKartu', () => {
  test('gabungan: rata tundaan, maks antrean, jumlah lolos; tanpa deret', () => {
    const r = ringkasKartu(alg(30), 'T');
    expect(r.tundaanRataS).toBe(40);
    expect(r.antreanTerpanjangM).toBe(30);
    expect(r.lolosPerJam).toBe(300);
    expect(r.mutuBaik).toBe(true);
    expect(r.kamera).toEqual({
      kode: 'T',
      tundaanRataS: 50,
      antreanTerpanjangM: 30,
      lolosPerJam: 200,
    });
  });
  test('mutu buruk, kaki kamera tanpa data, hasil kosong', () => {
    expect(ringkasKartu(alg(1, 2), 'S').mutuBaik).toBe(false);
    expect(ringkasKartu(alg(1), 'S').kamera).toBeNull();
    const kosong = ringkasKartu({
      perKaki: {},
      mutu: { teleport: 0, tabrakan: 0, kekekalanSelisih: 0 },
    });
    expect(kosong.tundaanRataS).toBeNull();
    expect(kosong.lolosPerJam).toBeNull();
  });
  test('algoritmaTerbaik butuh dua algoritma dengan angka', () => {
    expect(algoritmaTerbaik({ a: ringkasKartu(alg(30)), b: ringkasKartu(alg(10)) })).toBe('b');
    expect(algoritmaTerbaik({ a: ringkasKartu(alg(30)) })).toBeNull();
    // selisih < 5% dari yang terbaik: tidak ditandai
    expect(algoritmaTerbaik({ a: ringkasKartu(alg(30)), b: ringkasKartu(alg(31)) })).toBeNull();
    expect(algoritmaTerbaik({ a: ringkasKartu(alg(30)), b: ringkasKartu(alg(35)) })).toBe('a');
  });
});

describe('formatWaktu', () => {
  test('m:ss', async () => {
    const { formatWaktu } = await import('../../app/lib/simulasi/diagram');
    expect(formatWaktu(0)).toBe('0:00');
    expect(formatWaktu(65)).toBe('1:05');
    expect(formatWaktu(3600)).toBe('60:00');
    expect(formatWaktu(Number.NaN)).toBe('0:00');
  });
});

describe('deret terpotong', () => {
  const seri = Array.from({ length: 100 }, (_, i) => i);
  const d: DeretHasil = {
    langkahS: 5,
    t0: 600,
    fase: [
      { t: 0, fase: 0, tahap: 'hijau' },
      { t: 200, fase: 1, tahap: 'hijau' },
    ],
    antreanM: { U: seri, T: seri, S: seri, B: seri },
  };
  test('tanpa terpotong: durasi dari antrean; terpotong: cakupan terpendek', async () => {
    const { durasiDeret, potongSeri } = await import('../../app/lib/simulasi/diagram');
    expect(durasiDeret(d)).toBe(500);
    expect(durasiDeret({ ...d, terpotong: true })).toBe(200);
    expect(potongSeri(seri, 5, 200).length).toBe(40);
    expect(ringkasAntrean({ ...d, terpotong: true }).U?.puncak).toBe(39);
    // antrean lebih pendek dari fase
    const pendek = { ...d, terpotong: true, antreanM: { U: [1, 2], T: [], S: [], B: [] } };
    expect(durasiDeret(pendek)).toBe(10);
  });
});
