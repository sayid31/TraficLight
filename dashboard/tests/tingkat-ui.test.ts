/** Tingkat macet di UI (T4): pemilihan per kamera dari tile, warna, alasan, dan label meter jarang. Murni, tanpa DOM. */
import { describe, expect, test } from 'bun:test';
import { labelMeterTampil, labelTanpaTumpang } from '../app/lib/penanda/mistar';
import { BASI_TILE_MS, tingkatKameraDariTile, WARNA_LENCANA } from '../app/lib/simpang/tingkat-ui';
import type { HasilTingkat } from '../server/simpang/tingkat';

const SEKARANG = 1_000_000;

function hasil(ekstra: Partial<HasilTingkat>): HasilTingkat {
  return {
    status: 'dinilai',
    tingkat: 'lancar',
    alasan: null,
    meterEma: 0,
    puncakM: 0,
    lantaiM: 0,
    rasioDiam: null,
    penuhTanpaMeter: false,
    beku: false,
    eksperimental: true,
    ...ekstra,
  };
}

function tile(kaki: { tingkatMacet?: HasilTingkat }[] | undefined, terakhirMs = SEKARANG) {
  return {
    terakhirMs,
    frame: { hitungan: { kaki } } as never,
  };
}

describe('tingkatKameraDariTile', () => {
  test('warna: lancar hijau, padat kuning, macet oranye, macet parah merah, tidak dinilai abu', () => {
    expect(WARNA_LENCANA).toEqual({
      lancar: 'green',
      padat: 'yellow',
      macet: 'orange',
      'macet-parah': 'red',
      'tidak-dinilai': 'gray',
    });
    const t = tingkatKameraDariTile(
      tile([{ tingkatMacet: hasil({ tingkat: 'macet' }) }]),
      SEKARANG,
    );
    expect(t).toEqual({ kode: 'macet', label: 'Macet', warna: 'orange', alasan: null });
    const p = tingkatKameraDariTile(
      tile([{ tingkatMacet: hasil({ tingkat: 'macet-parah' }) }]),
      SEKARANG,
    );
    expect(p.label).toBe('Macet parah');
    expect(p.warna).toBe('red');
  });

  test('beberapa kaki: yang terberat di antara yang dinilai', () => {
    const t = tingkatKameraDariTile(
      tile([
        { tingkatMacet: hasil({ tingkat: 'padat' }) },
        { tingkatMacet: hasil({ status: 'tidak-dinilai', tingkat: null, alasan: 'data-kurang' }) },
        { tingkatMacet: hasil({ tingkat: 'macet' }) },
      ]),
      SEKARANG,
    );
    expect(t.kode).toBe('macet');
  });

  test('tidak dinilai membawa alasan bahasa Indonesia', () => {
    const t = tingkatKameraDariTile(
      tile([
        { tingkatMacet: hasil({ status: 'tidak-dinilai', tingkat: null, alasan: 'skala-kosong' }) },
      ]),
      SEKARANG,
    );
    expect(t.kode).toBe('tidak-dinilai');
    expect(t.warna).toBe('gray');
    expect(t.alasan).toContain('Skala meter');
  });

  test('frame basi, belum ada frame, atau tanpa bidang tingkat = tidak dinilai (bukan lancar)', () => {
    const basi = tingkatKameraDariTile(
      tile([{ tingkatMacet: hasil({ tingkat: 'macet' }) }], SEKARANG - BASI_TILE_MS - 1),
      SEKARANG,
    );
    expect(basi.kode).toBe('tidak-dinilai');
    expect(basi.alasan).toContain('Data basi');
    expect(tingkatKameraDariTile(undefined, SEKARANG).alasan).toContain('Data basi');
    expect(tingkatKameraDariTile({ frame: null, terakhirMs: null }, SEKARANG).kode).toBe(
      'tidak-dinilai',
    );
    expect(tingkatKameraDariTile(tile([{}]), SEKARANG).alasan).toContain('Data belum cukup');
    expect(tingkatKameraDariTile(tile(undefined), SEKARANG).kode).toBe('tidak-dinilai');
  });
});

describe('label meter jarang (T4)', () => {
  test('tiap 10 m sampai 50 m, lalu tiap 50 m', () => {
    const tampil = [5, 10, 20, 30, 40, 50, 60, 70, 100, 120, 150, 200].filter(labelMeterTampil);
    expect(tampil).toEqual([10, 20, 30, 40, 50, 100, 150, 200]);
  });

  test('label yang berdekatan di layar dibuang (dekat cakrawala)', () => {
    const garis = [10, 20, 30, 40, 50].map((m, i) => ({
      meter: m,
      a: [0.4, 0.8 - i * 0.01] as [number, number],
      b: [0.6, 0.8 - i * 0.01] as [number, number],
    }));
    // tinggi frame 100 px: jarak antar garis 1 px, jarak minimum 3 px => hanya tiap 3 garis
    const lolos = labelTanpaTumpang(garis, { lebar: 100, tinggi: 100 }, 3);
    expect([...lolos]).toEqual([10, 40]);
    expect(labelTanpaTumpang(garis, { lebar: 100, tinggi: 100 }, 0.5).size).toBe(5);
  });
});
