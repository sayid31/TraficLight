/**
 * Rapikan Layar pantau (14 Des 2026): `TabelKaki` (tabel desktop dengan wadah gulir + kartu mini ponsel),
 * `KpiSimpang`, `FooterCatatan`, dan `PilihSimpangPantau` dirender di server dengan data sintetis. Tanpa CCTV.
 */
import { describe, expect, test } from 'bun:test';
import { MantineProvider } from '@mantine/core';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { FooterCatatan, KpiSimpang, TabelKaki } from '../app/components/simpang/PanelRingkasan';
import { PilihSimpangPantau } from '../app/components/simpang/PilihSimpangPantau';
import type { RingkasanKakiPantau, RingkasanPantau } from '../app/lib/simpang/api';

function kaki(arah: string | null, id: string): RingkasanKakiPantau {
  return {
    arah,
    kameraId: id,
    nama: `Kamera ${id}`,
    live: { disesi: true, hidup: true, keadaan: 'berjalan', fps: 2, galatKode: null, basi: false },
    waktuData: 1,
    usiaDetik: 3,
    basi: false,
    arus: {
      kendaraanPerJam: 120,
      pcuPerJam: 88,
      sumberPcu: 'perkiraan-zona',
      keluarPerJam: 100,
      rasioKeluarMasuk: 0.8,
      jendelaDetik: 300,
      totalJamIni: 55,
      cakupanJamIniMenit: 40,
      adaCelah: false,
      celahDetik: 0,
      alasan: null,
    },
    komposisi: {
      dasar: 'kendaraan-sesaat-di-zona',
      jendelaDetik: 300,
      data: null,
      alasan: 'Belum ada.',
      masukPerJenis: null,
      alasanMasukPerJenis: 'x',
    },
    antrean: { persen: 30, sumber: 'kotak', persenLatar: null, antreanIo: null, totalDiZona: 3 },
    indeks: {
      nilai: 50,
      tingkat: 'padat',
      tingkatSesaat: 'padat',
      lamaMacetMenit: 0,
      alasan: null,
    },
  };
}

function data(kakiList: RingkasanKakiPantau[]): RingkasanPantau {
  return {
    simpangId: 's',
    nama: 'Simpang uji',
    waktuServer: 1,
    live: {
      aktif: true,
      simpangLainAktif: false,
      sewaSampai: null,
      fpsPerKamera: 2,
      peringatanAnggaran: false,
    },
    ambang: { padat: 40, macet: 60, parah: 80, menitMacet: 5, menitParah: 15, eksperimental: true },
    catatan: [],
    jumlahKaki: kakiList.length,
    kakiBerdata: kakiList.length,
    basi: false,
    arus: { kendaraanPerJam: 480, pcuPerJam: 300, totalJamIni: 200 },
    indeks: { nilai: 50, tingkat: 'padat', kakiMacetParah: 0, lamaMacetMenit: 0 },
    kaki: kakiList,
  };
}

const bungkus = (el: React.ReactElement) =>
  renderToString(createElement(MantineProvider, null, createElement(MemoryRouter, null, el)));

describe('SSR komponen Layar pantau yang dirapikan', () => {
  test('TabelKaki: tabel dibungkus wadah gulir, satu baris per kaki urut U/T/S/B, kartu mini ponsel', () => {
    const d = data([
      kaki('B', 'b'),
      kaki('U', 'u'),
      kaki(null, 'x'),
      kaki('S', 's'),
      kaki('T', 't'),
    ]);
    const html = bungkus(createElement(TabelKaki, { data: d }));
    expect(html).toContain('<table');
    expect(html).toMatch(/overflow-x:\s*auto|mantine-ScrollArea|ScrollContainer/);
    // judul kaki: teks di tabel dan di kartu mini, plus aria-label tombol detail masing-masing
    for (const j of ['Utara · Kamera u', 'Tanpa arah · Kamera x'])
      expect(html.split(j).length - 1).toBe(4);
    const urut = ['Utara', 'Timur', 'Selatan', 'Barat', 'Tanpa arah'].map((n) =>
      html.indexOf(`${n} · Kamera`),
    );
    expect([...urut].sort((a, b) => a - b)).toEqual(urut);
    expect(html).not.toContain('PCU/jam');
  });

  test('TabelKaki kosong: satu pesan, tanpa tabel', () => {
    const html = bungkus(createElement(TabelKaki, { data: data([]) }));
    expect(html).toContain('belum punya kaki');
    expect(html).not.toContain('<table');
  });

  test('KpiSimpang dan FooterCatatan: satu baris ringkas bila belum berdata', () => {
    const kosong = { ...data([kaki('U', 'u')]), kakiBerdata: 0 };
    const html = bungkus(createElement(KpiSimpang, { data: kosong }));
    expect(html).toContain('0 dari 1 kaki berdata');
    const foot = bungkus(createElement(FooterCatatan, { data: data([]) }));
    expect(foot).toContain('PCU placeholder');
    expect(foot).toContain('Ambang dan catatan');
  });

  test('PilihSimpangPantau: tanpa tab, filter daerah tersembunyi saat belum ada data daerah', () => {
    const html = bungkus(createElement(PilihSimpangPantau));
    expect(html).not.toContain('role="tablist"');
    expect(html).not.toContain('Per kamera');
    expect(html).not.toContain('Semua daerah');
  });
});
