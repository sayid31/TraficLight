/** Panel "Skala meter": render server (tanpa skala, dengan skala) dan teks pratinjau konversi. */
import { describe, expect, test } from 'bun:test';
import { MantineProvider } from '@mantine/core';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { barisPratinjau, PanelSkalaMeter } from '../app/components/penanda/PanelSkalaMeter';
import { type KonfigKamera, PARAMETER_BAWAAN } from '../server/lalin/konfig';
import { tandaTanganGeometri } from '../server/lalin/penanda/operasi';

function konfig(skala?: { pita: number; meter: number }[]): KonfigKamera {
  return {
    versi: 1,
    kameraId: 'cam-1',
    ukuranAcuan: { lebar: 1280, tinggi: 574 },
    kaki: [
      {
        id: 'k1',
        nama: 'Timur',
        zonaAntrean: {
          id: 'z1',
          nama: 'Antrean timur',
          titik: [
            [0.5, 0.4],
            [0.8, 0.4],
            [0.8, 0.7],
            [0.5, 0.7],
          ],
        },
        garisBerhenti: { id: 'g1', nama: 'G', a: [0.5, 0.7], b: [0.8, 0.7], dari: [0.65, 0.6] },
        ...(skala ? { skalaMeter: skala } : {}),
      },
    ],
    garisLain: [],
    zonaLain: [],
    privasi: { lingkaranWajah: [] },
    parameter: PARAMETER_BAWAAN,
  };
}

const render = (k: KonfigKamera) =>
  renderToString(
    createElement(
      MantineProvider,
      null,
      createElement(PanelSkalaMeter, { konfig: k, bolehEdit: true, dispatch: () => {} }),
    ),
  );

describe('PanelSkalaMeter', () => {
  test('tanpa skala: peringatan, kolom panjang, tanpa angka bawaan', () => {
    const h = render(konfig());
    expect(h).toContain('Skala meter');
    expect(h).toContain('gambar acuan');
    expect(h).toContain('Panjang zona antrean (m)');
    expect(h).toContain('Skala belum diisi');
    expect(h).not.toContain('Hapus skala');
  });

  test('dengan skala: pratinjau dan tombol hapus', () => {
    const h = render(
      konfig([
        { pita: 0, meter: 0 },
        { pita: 1, meter: 40 },
      ]),
    );
    expect(h).toContain('Hapus skala');
    expect(h).toContain('Antrean 50% pita');
    expect(h).toContain('Tambah titik tengah');
  });

  test('peringatan "mungkin basi" hanya bila geometri beda dari saat skala diisi', () => {
    const skala = [
      { pita: 0, meter: 0 },
      { pita: 1, meter: 40 },
    ];
    const k = konfig(skala);
    const kaki = k.kaki[0] as KonfigKamera['kaki'][number];
    expect(render(k)).not.toContain('skala-basi');
    kaki.geometriSkala = tandaTanganGeometri(kaki);
    expect(render(k)).not.toContain('skala-basi');
    kaki.zonaAntrean.titik[0] = [0.45, 0.4];
    const h = render(k);
    expect(h).toContain('skala-basi');
    expect(h).toContain('Skala sudah diperiksa');
  });

  test('barisPratinjau: kosong bila tanpa skala atau skala tak sah', () => {
    expect(barisPratinjau(undefined)).toEqual([]);
    expect(barisPratinjau([{ pita: 0, meter: 0 }])).toEqual([]);
    const b = barisPratinjau([
      { pita: 0, meter: 0 },
      { pita: 1, meter: 40 },
    ]);
    expect(b.length).toBe(4);
    expect(b[1]).toContain('20');
  });
});
