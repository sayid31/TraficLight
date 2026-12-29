import { describe, expect, test } from 'bun:test';
import { MantineProvider } from '@mantine/core';
import type { HitunganLive } from '@server/deteksi/kontrak-live';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { KartuHitungan } from '../app/components/live/KartuHitungan';

const io = (o: Record<string, unknown> = {}) => ({
  total: 6,
  perKelas: { motor: 6 },
  awal: { total: 8, perKelas: { motor: 8 } },
  koreksiTerakhir: null,
  jumlahKoreksi: 0,
  selisihBesar: false,
  masuk: 0,
  keluar: 2,
  masukPerKelas: {},
  keluarPerKelas: { motor: 2 },
  masukSisi: 0,
  penyesuaian: 0,
  masukMacet: false,
  awalMs: 1,
  ...o,
});
const hitungan = (
  kaki: unknown[] = [
    {
      nama: 'Timur',
      antreanIo: io(),
      terlihat: { total: 5, perKelas: { motor: 5 } },
      antreanPersen: 3,
      antreanKotakPersen: 25,
    },
  ],
  o: Record<string, unknown> = {},
): HitunganLive =>
  ({
    perKelasDiZona: { motor: 5 },
    totalDiZona: 5,
    masuk: 9,
    keluar: 9,
    menunggu: 2,
    antreanPersen: 3,
    antreanKotakPersen: 25,
    adaPenanda: true,
    adaGarisMasuk: true,
    kaki,
    antreanIo: { total: 6, perKelas: { motor: 6 } },
    ...o,
  }) as HitunganLive;
const render = (h: HitunganLive | null) =>
  renderToStaticMarkup(createElement(MantineProvider, null, createElement(KartuHitungan, { h })));

describe('KartuHitungan (sinkron 1 Des 2026)', () => {
  test('angka utama = terlihat di zona + menunggu; rumus antrean jelas; masuk/keluar = angka antrean IO', () => {
    const html = render(hitungan());
    expect(html).toContain('Terlihat di zona antrean');
    expect(html).toContain('data-testid="hit-total"');
    expect(html).toContain('data-testid="hit-menunggu"');
    expect(html).toContain('6 = awal 8 + masuk 0 − keluar 2');
    // masuk/keluar memakai hitungan IO (0/2), bukan angka kumulatif mesin (9/9)
    expect(html).toMatch(/hit-masuk[^>]*>0</);
    expect(html).toMatch(/hit-keluar[^>]*>2</);
    expect(html).not.toContain('>9<');
    // antrean % utama dari kotak, pembanding latar disebut terpisah
    expect(html).toMatch(/hit-antrean"[^>]*>25%</);
    expect(html).toContain('pembanding (latar): 3%');
  });

  test('tanpa angka ganda: satu kaki tidak mengulang "Terlihat di zona"; dua kaki menampilkannya per kaki', () => {
    const satu = render(hitungan());
    expect(satu.match(/Terlihat di zona/g)?.length).toBe(1);
    const dua = render(
      hitungan([
        {
          nama: 'Timur',
          antreanIo: io(),
          terlihat: { total: 3, perKelas: {} },
          antreanPersen: null,
          antreanKotakPersen: 10,
        },
        {
          nama: 'Barat',
          antreanIo: null,
          terlihat: { total: 2, perKelas: {} },
          antreanPersen: null,
          antreanKotakPersen: 5,
        },
      ]),
    );
    expect(dua.match(/Terlihat di zona: /g)?.length).toBe(2);
  });

  test('peringatan masuk macet mengarah ke Editor penanda', () => {
    const html = render(
      hitungan([
        {
          nama: 'Timur',
          antreanIo: io({ masukMacet: true }),
          terlihat: { total: 1, perKelas: {} },
          antreanPersen: null,
          antreanKotakPersen: 0,
        },
      ]),
    );
    expect(html).toContain('data-testid="hit-masuk-macet"');
    expect(html).toContain('Editor penanda');
    expect(render(hitungan())).not.toContain('hit-masuk-macet');
  });

  test('server lama (tanpa bidang baru) tetap tampil: antrean % dari latar, tanpa rumus', () => {
    const lama = hitungan(
      [
        {
          nama: 'Timur',
          antreanIo: {
            total: 4,
            perKelas: {},
            awal: { total: 4, perKelas: {} },
            koreksiTerakhir: null,
            jumlahKoreksi: 0,
            selisihBesar: false,
          },
          terlihat: { total: 4, perKelas: {} },
          antreanPersen: 7,
        },
      ],
      { antreanKotakPersen: undefined, antreanPersen: 7 },
    );
    const html = render(lama);
    expect(html).toMatch(/hit-antrean"[^>]*>7%</);
    expect(html).not.toContain('data-testid="hit-rumus"');
    expect(html).toMatch(/hit-masuk[^>]*>9</); // cara lama bila tak ada rincian IO
  });

  test('tanpa hitungan dan tanpa penanda', () => {
    expect(render(null)).toContain('Belum ada hitungan');
    const html = render(hitungan([], { adaPenanda: false, kaki: undefined }));
    expect(html).toContain('Kotak di frame sekarang');
    expect(html).not.toContain('hit-antrean"');
  });
});
