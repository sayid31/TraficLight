/**
 * Komponen pola per jam dirender di server dengan data sintetis (tanpa CCTV, tanpa server): keadaan kosong, belum
 * cukup, dan terisi; jam kosong berpola garis; 24 batang; label zona; ponsel satu kolom (SimpleGrid base 1).
 */
import { describe, expect, test } from 'bun:test';
import { MantineProvider } from '@mantine/core';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { BatangJam } from '../app/components/analisis/BatangJam';
import { IsiPola } from '../app/components/analisis/PolaSimpang';
import {
  analisisPola,
  batasSumbu,
  type JamProfil,
  opasitasFrekuensi,
  rentangJam,
  skala,
} from '../app/lib/simpang/pola';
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

const profilJam = (jam: number, arus: number | null, penuh = true): JamProfil => ({
  jam,
  arus,
  rata: arus,
  p25: null,
  p75: null,
  jumlahHari: arus === null ? 0 : 5,
  kakiBerdata: arus === null ? 0 : penuh ? 2 : 1,
  penuh: arus !== null && penuh,
  pcu: null,
});

describe('IsiPola', () => {
  test('tanpa data: satu kalimat kosong informatif, tanpa grafik dan tanpa kotak kosong', () => {
    const { html } = render([]);
    expect(html).toContain('Belum ada data');
    expect(html).not.toContain('<svg');
    expect(html).not.toContain('<pattern');
    expect(html).not.toContain('Komposisi kendaraan per jam');
    expect(html).not.toContain('Paling padat');
  });

  test('data demo: satu grafik 24 batang, sumbu kend/jam, kalimat ringkasan dari data', () => {
    const { html, pola } = render(buatMenitDemo(SEKARANG, 0));
    const a = analisisPola(pola.profil, pola.cakupan.hariBerdata);
    expect(a.cukup).toBe(true);
    expect(html).toContain('Paling padat jam');
    expect(html).toContain('kend/jam');
    expect(html).toContain('Jam padat: oranye bertepi tebal (di atas 75% jam tersibuk)');
    expect(html).toContain('Hitungan mesin, belum dikoreksi.');
    expect(html).toContain('Jam WIB');
    expect(html).not.toContain('Jam macet');
    expect(html).not.toContain('Catatan dan keterbatasan');
    const tombol = (html.match(/role="button"/g) ?? []).length;
    expect(tombol).toBe(pola.komposisi.some((k) => k.persen !== null) ? 48 : 24);
  });

  test('komposisi: tersembunyi bila tak ada jam >= 200 kendaraan (termasuk total tersebar), tampil bila ada', () => {
    const { pola } = render(buatMenitDemo(SEKARANG, 0));
    const pasang = (komposisi: typeof pola.komposisi) =>
      bungkus(
        createElement(IsiPola, { data: { ...pola, komposisi }, berubah: false, jumlahKaki: 1 }),
      );
    // 24 jam x 20 kendaraan = 480 total, tetapi tiap jam < 200 (server: persen null): tidak boleh tampil.
    const tersebar = pola.komposisi.map((k) => ({ ...k, total: 20, persen: null }));
    const html = pasang(tersebar);
    expect(html).not.toContain('Komposisi kendaraan per jam');
    expect((html.match(/role="button"/g) ?? []).length).toBe(24);
    const satuJam = tersebar.map((k, i) =>
      i === 8
        ? { ...k, total: 250, persen: { motor: 70, mobil: 20, bus: 4, truk: 4, lain: 2 } }
        : k,
    );
    expect(pasang(satuJam)).toContain('Komposisi kendaraan per jam');
  });

  test('zona WITA tampil di label jam batang', () => {
    const { html } = render(buatMenitDemo(SEKARANG, 0), 'Asia/Makassar');
    expect(html).toContain('(WITA)');
  });
});

describe('analisisPola', () => {
  const dasar = (nilai: Array<number | null>) => nilai.map((v, j) => profilJam(j, v));

  test('ambang 75%: hanya jam di atas 75% jam tersibuk yang padat; kalimat menyebut jam dari data', () => {
    const nilai = Array.from({ length: 24 }, () => 40) as Array<number | null>;
    nilai[7] = 100;
    nilai[16] = 76;
    nilai[17] = 75; // tepat 75%: tidak padat
    const a = analisisPola(dasar(nilai), 5);
    expect(a.cukup).toBe(true);
    expect(a.padat[7]).toBe(true);
    expect(a.padat[16]).toBe(true);
    expect(a.padat[17]).toBe(false);
    expect(a.padat[3]).toBe(false);
    expect(a.kalimat).toContain('Paling padat jam 07–08 dan 16–17');
    expect(a.kalimat).toContain('kend/jam');
  });

  test('semua jam lengkap bernilai 0: tanpa kalimat puncak, tanpa grafik', () => {
    const a = analisisPola(dasar(Array.from({ length: 24 }, () => 0)), 5);
    expect(a.cukup).toBe(false);
    expect(a.kalimat).toBeNull();
    expect(a.alasan).toBe('Belum ada kendaraan tercatat pada jam-jam ini.');
  });

  test('arus merata: kalimat "merata", tidak ada jam padat', () => {
    const a = analisisPola(dasar(Array.from({ length: 24 }, () => 50)), 5);
    expect(a.cukup).toBe(true);
    expect(a.padat.every((x) => !x)).toBe(true);
    expect(a.kalimat).toBe('Arus merata sepanjang hari (sekitar 50 kend/jam).');
    // 6 jam lengkap saja yang semuanya hampir sama juga dianggap merata
    const enam = analisisPola(
      dasar([50, 52, 51, 50, 49, 50, ...Array.from({ length: 18 }, () => null)]),
      5,
    );
    expect(enam.kalimat).toContain('merata');
  });

  test('jendela padat melewati tengah malam digabung; zona waktu disebut', () => {
    const nilai = Array.from({ length: 24 }, () => 10) as Array<number | null>;
    nilai[23] = 100;
    nilai[0] = 90;
    nilai[1] = 80;
    nilai[12] = 85;
    const a = analisisPola(dasar(nilai), 5, 'WITA');
    expect(a.kalimat).toContain('jam 12–13 dan 23–02 WITA');
  });

  test('batasSumbu: angka bulat, setengahnya bulat, tanpa label ganda', () => {
    expect(batasSumbu(0)).toBe(0);
    expect(batasSumbu(1)).toBe(2);
    expect(batasSumbu(7)).toBe(8);
    expect(batasSumbu(23)).toBe(30);
    expect(batasSumbu(118)).toBe(120);
    expect(batasSumbu(1180)).toBe(1200);
    for (const m of [1, 3, 17, 45, 99, 340, 2100]) expect(batasSumbu(m)).toBeGreaterThanOrEqual(m);
  });

  test('jam sebagian kaki tidak dihitung padat dan tidak dipakai sebagai batang', () => {
    const profil = dasar(Array.from({ length: 24 }, () => 50));
    profil[10] = profilJam(10, 500, false);
    const a = analisisPola(profil, 5);
    expect(a.jamSebagian).toBe(1);
    expect(a.padat[10]).toBe(false);
    const html = bungkus(
      createElement(BatangJam, {
        profil,
        macet: [],
        padat: a.padat,
        zona: 'WIB',
        jumlahKaki: 2,
      }),
    );
    expect(html).toContain('<pattern');
    expect(html).toContain('Jam 10 sampai 11 (WIB): belum ada data lengkap');
    expect(html).not.toContain('500 kendaraan per jam');
  });

  test('data kurang: alasan satu kalimat, tidak ada kalimat ringkasan', () => {
    const a = analisisPola(dasar([10, 20, null, ...Array.from({ length: 21 }, () => null)]), 1);
    expect(a.cukup).toBe(false);
    expect(a.kalimat).toBeNull();
    expect(a.alasan).toContain('Data belum cukup');
    expect(analisisPola([], 0).alasan).toContain('Belum ada data');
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
