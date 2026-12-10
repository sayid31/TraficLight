/** Logika murni tampilan lampu bayangan di klien (S7) + kecocokan bentuk dengan potret server. */
import { describe, expect, test } from 'bun:test';
import {
  type BayanganPantau,
  sisaLokal,
  teksDatang,
  teksHitungMundur,
  teksHitungMundurPendek,
  teksParam,
  teksSumber,
} from '../app/lib/simpang/bayangan';
import { PARAM_BAYANGAN_BAWAAN } from '../server/bayangan/konfig';
import { type BayanganPantau as BayanganServer, bayanganMati } from '../server/bayangan/kontrak';
import { KoordinatorBayangan } from '../server/bayangan/koordinator';

describe('hitung mundur lokal', () => {
  test('dikurangi detik yang lewat, tidak negatif, dibulatkan ke atas', () => {
    expect(sisaLokal({ sisaMinS: 10, sisaMaksS: 10 }, 2.4)).toEqual({ min: 8, maks: 8 });
    expect(sisaLokal({ sisaMinS: 3, sisaMaksS: 40 }, 5)).toEqual({ min: 0, maks: 35 });
    expect(sisaLokal({ sisaMinS: 1, sisaMaksS: 1 }, 9)).toEqual({ min: 0, maks: 0 });
    expect(sisaLokal({ sisaMinS: 4, sisaMaksS: 4 }, -3)).toEqual({ min: 4, maks: 4 });
  });
  test('teks pasti, rentang, dan berganti', () => {
    expect(teksHitungMundur(7, 7)).toBe('7 dtk lagi');
    expect(teksHitungMundur(0, 48)).toBe('0–48 dtk lagi');
    expect(teksHitungMundur(0, 0)).toBe('berganti…');
    expect(teksHitungMundurPendek(5, 5)).toBe('5 dtk');
    expect(teksHitungMundurPendek(0, 0)).toBe('…');
    // hijau Max Pressure: waktu ke keputusan berikut, bukan "0–X"
    expect(teksHitungMundur(3, 48, true)).toBe('keputusan berikut 3 dtk, maks 48');
    expect(teksHitungMundur(0, 48, true)).toBe('menunggu keputusan, maks 48 dtk');
    expect(teksHitungMundur(7, 7, true)).toBe('7 dtk lagi');
    expect(teksHitungMundurPendek(3, 48, true)).toBe('kep. 3 dtk');
  });
});

describe('teks kaki', () => {
  test('sumber: kamera putus/menunggu menang atas data', () => {
    expect(teksSumber({ sumber: 'kamera', kamera: 'sehat' }).teks).toBe('Data kamera');
    expect(teksSumber({ sumber: 'tanpa-data', kamera: 'sehat' }).teks).toBe('Tanpa data');
    expect(teksSumber({ sumber: 'tanpa-data', kamera: 'putus' }).teks).toBe('Kamera putus');
    expect(teksSumber({ sumber: 'tanpa-data', kamera: 'belum' }).teks).toBe('Menunggu kamera');
    expect(teksSumber({ sumber: 'tanpa-data', kamera: 'dilewati' }).teks).toBe('Tidak dijalankan');
    expect(teksDatang(null)).toBe('—');
    expect(teksDatang(12.25)).toBe('12,3 kend/mnt');
  });
});

describe('bentuk potret server = tipe klien', () => {
  test('aktif dan mati punya kunci yang sama dengan tipe klien', () => {
    const k = new KoordinatorBayangan({
      aktif: () => ({ simpangId: 's' }),
      ambilKaki: () => [
        { arah: 'U', kameraId: 'a' },
        { arah: 'T', kameraId: 'b' },
        { arah: 'S', kameraId: 'c' },
      ],
      param: () => PARAM_BAYANGAN_BAWAAN,
      sekarang: () => 0,
      jadwal: () => () => {},
    });
    k.tick();
    const srv: BayanganServer = k.potret('s');
    const kli: BayanganPantau = srv; // kompatibel secara tipe
    expect(Object.keys(kli).sort()).toEqual(Object.keys(bayanganMati('x')).sort());
    expect(kli.kaki).toHaveLength(3);
    expect(Object.keys(kli.kaki[0]).sort()).toEqual(
      [
        'alasan',
        'antreanModel',
        'arah',
        'datangPerMenit',
        'datangTotal',
        'kamera',
        'kameraId',
        'lamaS',
        'lampu',
        'nama',
        'sisaMaksS',
        'sisaMinS',
        'sumber',
      ].sort(),
    );
    expect(kli.param && teksParam(kli.param)).toContain('arus jenuh 5.100 kend/jam (asumsi)');
  });
});
