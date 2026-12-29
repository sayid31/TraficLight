/**
 * Menu Kamera dipangkas (28 Des 2026). Render ringan dengan renderToStaticMarkup (pola live-kartu.test.ts);
 * tes sumber hanya untuk hal yang tak bisa dirender (komponen yang dihapus tidak ada lagi).
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { MantineProvider } from '@mantine/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { AlertAcuanKosong } from '../app/components/penanda/AlertAcuanKosong';
import { RiwayatKamera } from '../app/components/simpang/RiwayatKamera';

const render = (el: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(createElement(MantineProvider, null, createElement(MemoryRouter, null, el)));

describe('RiwayatKamera', () => {
  test('tertutup: tidak memuat grafik "Angka tersimpan"', () => {
    const html = render(
      createElement(RiwayatKamera, {
        kaki: [{ kameraId: 'cam-1', arah: 'U', nama: 'Utara' }],
        bolehRekaman: false,
      }),
    );
    expect(html).toContain('Riwayat angka per kamera');
    expect(html).not.toContain('Angka tersimpan');
  });

  test('terbuka tanpa kaki: keadaan kosong informatif', () => {
    const html = render(
      createElement(RiwayatKamera, { kaki: [], bolehRekaman: false, bukaAwal: true }),
    );
    expect(html).toContain('belum punya kamera');
    expect(html).not.toContain('Angka tersimpan');
  });
});

describe('AlertAcuanKosong (editor penanda)', () => {
  test('mengarahkan ke Latih dan tidak menyebut snapshot atau halaman kamera', () => {
    const html = render(createElement(AlertAcuanKosong));
    expect(html).toContain('href="/app/latih"');
    expect(html).toContain('Rekam klip di Latih');
    expect(html.toLowerCase()).not.toContain('snapshot');
    expect(html).not.toContain('/app/kamera/');
  });
});

describe('komponen yang dihapus tidak ada lagi', () => {
  const baca = (p: string) => readFileSync(path.join(import.meta.dir, '../app', p), 'utf8');
  test('kamera.tsx dan KameraCctvUi.tsx bebas panel lama', () => {
    for (const f of ['routes/app/kamera.tsx', 'components/cctv/KameraCctvUi.tsx']) {
      const src = baca(f);
      for (const nama of ['PanelSnapshot', 'PanelAcuan', 'PanelLatar', 'PengaturanKamera'])
        expect(src).not.toContain(nama);
    }
    expect(baca('routes/app/kamera.tsx')).not.toContain('GrafikSampel');
  });
});
