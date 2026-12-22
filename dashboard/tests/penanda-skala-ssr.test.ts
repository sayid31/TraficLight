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

  test('mistar dan ambang: tombol, peringatan, label eksperimental, tombol kembalikan bawaan', () => {
    const h = render(konfig()).replaceAll('<!-- -->', '');
    expect(h).toContain('panel-mistar');
    expect(h).toContain('>Mistar<');
    expect(h).toContain('Isian manual (cadangan)');
    expect(h).toContain('jalan lurus dan datar');
    expect(h).toContain('Kamera yang bergeser membuat skala salah');
    expect(h).toContain('tegak lurus sumbu zona');
    expect(h).toContain('Ambang tingkat macet');
    expect(h).toContain('eksperimental');
    expect(h).toContain('Kembalikan bawaan');
    for (const t of ['Lancar sampai', 'Padat sampai', 'Macet sampai']) expect(h).toContain(t);
    for (const t of [
      'Lancar &lt; 50 m',
      'Padat 50-150 m',
      'Macet 150-200 m',
      'Macet parah &gt;= 200 m',
    ])
      expect(h).toContain(t);
    expect(h).not.toContain('petunjuk-mistar'); // belum aktif
  });

  test('mistar aktif: petunjuk dan baris titik acuan dengan +10 m dan hapus', () => {
    const k = konfig([
      { pita: 0, meter: 0 },
      { pita: 0.4, meter: 10 },
      { pita: 0.8, meter: 25 },
    ]);
    const h = renderToString(
      createElement(
        MantineProvider,
        null,
        createElement(PanelSkalaMeter, {
          konfig: k,
          bolehEdit: true,
          dispatch: () => {},
          mistarKakiId: 'k1',
        }),
      ),
    ).replaceAll('<!-- -->', '');
    expect(h).toContain('petunjuk-mistar');
    expect(h).toContain('Selesai memakai mistar');
    expect(h.match(/baris-acuan/g)?.length).toBe(2);
    expect(h).toContain('+10 m');
    expect(h).toContain('2 titik acuan');
    expect(h).toContain('adalah perkiraan');
    expect(h).toContain('Pemetaan: perspektif (proyektif)');
  });

  test('titik acuan terlalu dekat garis berhenti: peringatan kasar dan tombol Terapkan ambang', () => {
    const h = render(
      konfig([
        { pita: 0, meter: 0 },
        { pita: 0.2, meter: 5 },
        { pita: 0.3, meter: 8 },
      ]),
    ).replaceAll('<!-- -->', '');
    expect(h).toContain('skala-kasar');
    expect(h).toContain('tambahkan titik yang lebih jauh agar ujung zona akurat');
    expect(h).toContain('Terapkan ambang');
    expect(
      render(
        konfig([
          { pita: 0, meter: 0 },
          { pita: 0.6, meter: 24 },
        ]),
      ),
    ).not.toContain('skala-kasar');
  });

  test('mode lihat: tombol mistar nonaktif dengan alasan', () => {
    const h = renderToString(
      createElement(
        MantineProvider,
        null,
        createElement(PanelSkalaMeter, { konfig: konfig(), bolehEdit: false, dispatch: () => {} }),
      ),
    );
    expect(h).toContain('Masuk mode edit untuk memakai mistar');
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
