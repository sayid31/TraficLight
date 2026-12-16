/**
 * Komponen pola per jam dirender di server dengan data sintetis (tanpa CCTV, tanpa server): keadaan kosong, belum
 * cukup, dan terisi; jam kosong berpola garis; 24 batang; label zona; ponsel satu kolom (SimpleGrid base 1).
 */
import { describe, expect, test } from 'bun:test';
import { MantineProvider } from '@mantine/core';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { IsiPola } from '../app/components/analisis/PolaSimpang';
import { opasitasFrekuensi, rentangJam, skala } from '../app/lib/simpang/pola';
import { buatMenitDemo } from '../server/analisis/demo-pola';
import { hitungPola } from '../server/analisis/pola';

const bungkus = (el: React.ReactElement) =>
  renderToString(createElement(MantineProvider, null, el));
const SEKARANG = Date.UTC(2026, 11, 16, 5, 0, 0);

function render(menit: ReturnType<typeof buatMenitDemo>, zona = 'Asia/Jakarta') {
  const pola = hitungPola(
    [
      {
        kameraId: 'a',
        arah: 'T',
        nama: 'A',
        menit: menit.map((m) => ({ ...m, antreanRata: null })),
      },
    ],
    { zonaWaktu: zona, hari: 7, sekarang: SEKARANG },
  );
  return {
    pola,
    html: bungkus(createElement(IsiPola, { data: pola, berubah: false, jumlahKaki: 1 })),
  };
}

describe('IsiPola', () => {
  test('tanpa data: pesan jujur, tanpa kalimat, semua jam berpola garis', () => {
    const { html } = render([]);
    expect(html).toContain('Belum ada jam yang punya data cukup');
    expect(html).toContain('Data hanya terkumpul saat live menyala');
    expect(html).toContain('sejak 15 Des 2026');
    expect(html).toContain('<pattern');
    expect(html).not.toContain('Puncak arus');
  });

  test('data demo: 24 batang profil, lencana zona, kalimat otomatis, catatan keterbatasan', () => {
    const { html, pola } = render(buatMenitDemo(SEKARANG, 0));
    expect(pola.kalimat).not.toBeNull();
    expect(html).toContain(pola.kalimat as string);
    expect(html).toContain('Profil arus per jam');
    expect(html).toContain('Jam macet');
    expect(html).toContain('Komposisi kendaraan per jam');
    expect((html.match(/role="button"/g) ?? []).length).toBe(72); // 24 x 3 grafik
    expect(html).toContain('Catatan dan keterbatasan');
    expect(html).toContain('bisa tampak bertentangan');
  });

  test('zona WITA tampil di label jam batang', () => {
    const { html } = render(buatMenitDemo(SEKARANG, 0), 'Asia/Makassar');
    expect(html).toContain('(WITA)');
  });
});

describe('pembantu tampilan', () => {
  test('rentangJam, skala, opasitas', () => {
    expect(rentangJam(8)).toBe('08 sampai 09');
    expect(rentangJam(23)).toBe('23 sampai 00');
    expect(skala(50, 100)).toBe(0.5);
    expect(skala(null, 100)).toBe(0);
    expect(skala(10, 0)).toBe(0);
    expect(opasitasFrekuensi(0)).toBe(0.15);
    expect(opasitasFrekuensi(1)).toBe(1);
  });
});
