/**
 * Layar pantau Tahap 1 (15 Des 2026): komponen tata letak baru dirender di server dengan data sintetis, tanpa
 * CCTV dan tanpa server: kartu Lampu (tombol "Detail per kaki", tanpa Accordion), isi Drawer (status kamera per
 * kaki, tanpa KPI), placeholder pola, footer, dan `PilihSimpangPantau`. Halaman penuh hanya bisa dirender
 * sebagai keadaan memuat (data diambil di klien): ada di `pantau-simpang-ssr.test.ts`.
 */
import { describe, expect, test } from 'bun:test';
import { MantineProvider } from '@mantine/core';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { PolaSimpang } from '../app/components/analisis/PolaSimpang';
import { AksiLiveSimpang } from '../app/components/simpang/AksiLiveSimpang';
import { IsiDrawerKaki } from '../app/components/simpang/DrawerKaki';
import { PanelLampuBayangan } from '../app/components/simpang/PanelLampuBayangan';
import { FooterCatatan } from '../app/components/simpang/PanelRingkasan';
import { PilihSimpangPantau } from '../app/components/simpang/PilihSimpangPantau';
import { TileKamera } from '../app/components/simpang/TileKamera';
import type { RingkasanKakiPantau } from '../app/lib/simpang/api';
import type { BayanganPantau } from '../app/lib/simpang/bayangan';
import type { RingkasanPantauOtomatis } from '../app/lib/simpang/pantau-otomatis';

const bungkus = (el: React.ReactElement) =>
  renderToString(createElement(MantineProvider, null, createElement(MemoryRouter, null, el)));

function kaki(arah: string | null, id: string, galat: string | null = null): RingkasanKakiPantau {
  return {
    arah,
    kameraId: id,
    nama: `Kamera ${id}`,
    live: { disesi: true, hidup: true, keadaan: 'berjalan', fps: 2, galatKode: galat, basi: false },
  } as RingkasanKakiPantau;
}

const bayangan: BayanganPantau = {
  aktif: true,
  alasan: null,
  label: 'SIMULASI',
  algoritma: 'max-pressure',
  detik: 10,
  mode: 'max-pressure',
  modeBerikut: null,
  spanduk: 'Mode timer: kamera Utara putus',
  sehatBeruntunS: 0,
  tahap: 'hijau',
  faseArah: 'U',
  satuan: 'kendaraan',
  catatan: [],
  param: null,
  keputusan: { detik: 5, teks: 'Pilih U' },
  riwayat: [],
  kaki: [
    {
      arah: 'U',
      kameraId: 'u',
      nama: 'Kamera u',
      lampu: 'hijau',
      lamaS: 3,
      sisaMinS: 7,
      sisaMaksS: 20,
      datangPerMenit: 4,
      datangTotal: 10,
      antreanModel: 2,
      sumber: 'kamera',
      kamera: 'sehat',
      alasan: null,
    },
  ],
};

describe('SSR komponen Layar pantau Tahap 1', () => {
  test('PanelLampuBayangan: tombol Detail per kaki, label SIMULASI, diagram, tanpa accordion', () => {
    const html = bungkus(createElement(PanelLampuBayangan, { b: bayangan, onDetail: () => {} }));
    expect(html).toContain('Detail per kaki');
    expect(html).toContain('<button');
    expect(html).toContain('SIMULASI, bukan lampu sebenarnya');
    expect(html).toContain('Mode timer: kamera Utara putus');
    expect(html).toContain('<svg');
    expect(html).not.toContain('mantine-Accordion');
  });

  test('L3: kartu Lampu menampilkan mode, hijau sekarang, "Dipilih karena", dan batang tekanan', () => {
    const b: BayanganPantau = {
      ...bayangan,
      spanduk: null,
      pilihan: {
        detik: 20,
        dari: 'T',
        ke: 'U',
        mode: 'max-pressure',
        teks: 'Utara dipilih setelah Timur: Max Pressure: Timur 1 vs terbesar Utara 7 kend',
      },
      kaki: [
        { ...bayangan.kaki[0], antreanModel: 7, lampu: 'hijau' },
        { ...bayangan.kaki[0], arah: 'T', kameraId: 't', antreanModel: 3.5, lampu: 'merah' },
      ],
    };
    const html = bungkus(createElement(PanelLampuBayangan, { b, onDetail: () => {} }));
    expect(html).toContain('Mode: <b>Max Pressure</b>');
    expect(html).toContain('Hijau sekarang: <b>Utara</b>');
    expect(html).toContain('Dipilih karena Utara dipilih setelah Timur');
    expect(html).toContain('Tekanan per kaki');
    expect(html).toContain('data-tekanan="U"');
    expect(html).toContain('width:100%');
    expect(html).toContain('width:50%');
    expect(html).toContain('3,5 kend');
    expect(html).toContain('SIMULASI, bukan lampu sebenarnya');
  });

  test('L3: mode timer menyertakan alasan timer; tanpa pilihan = pesan belum ada pergantian', () => {
    const html = bungkus(
      createElement(PanelLampuBayangan, {
        b: { ...bayangan, mode: 'timer', pilihan: undefined },
        onDetail: () => {},
      }),
    );
    expect(html).toContain('Mode: <b>Timer (waktu tetap)</b>');
    expect(html).toContain('(kamera Utara putus)');
    expect(html).toContain('Belum ada pergantian fase');
  });

  test('PanelLampuBayangan: tombol Unduh log keputusan (CSV) berhref benar; nonaktif tanpa id', () => {
    const ada = bungkus(
      createElement(PanelLampuBayangan, { b: bayangan, simpangId: 'sp 1', onDetail: () => {} }),
    );
    expect(ada).toContain('Unduh log keputusan (CSV)');
    expect(ada).toContain('Ringkasan');
    expect(ada).toContain('href="/api/app/simpang/sp%201/bayangan/keputusan?format=csv&amp;');
    expect(ada).toContain('batas=5000');
    const tanpa = bungkus(createElement(PanelLampuBayangan, { b: bayangan }));
    expect(tanpa).toContain('Unduh log keputusan (CSV)');
    expect(tanpa).not.toContain('/bayangan/keputusan?');
    expect(tanpa).toContain('data-disabled');
  });

  test('PanelLampuBayangan tidak aktif: tanpa tombol Detail', () => {
    const html = bungkus(
      createElement(PanelLampuBayangan, { b: { ...bayangan, aktif: false, alasan: 'Mati.' } }),
    );
    expect(html).not.toContain('Detail per kaki');
    expect(html).toContain('Mati.');
  });

  test('IsiDrawerKaki: lampu per kaki + status kamera urut U/T/S/B, tanpa KPI atau tabel', () => {
    const html = bungkus(
      createElement(IsiDrawerKaki, {
        bayangan,
        kaki: [kaki('T', 't', 'SUMBER_PUTUS'), kaki('U', 'u')],
        tile: {
          u: { status: {} as never, frame: { lebar: 480, tinggi: 216 } as never, terakhirMs: 1 },
        },
      }),
    );
    expect(html).toContain('Status kamera');
    expect(html).toContain('Lampu simulasi per kaki');
    expect(html.indexOf('Utara · Kamera u')).toBeLessThan(html.indexOf('Timur · Kamera t'));
    expect(html).toContain('480 × 216');
    expect(html).toContain('Gagal');
    expect(html).toContain('2,0 FPS');
    for (const kata of ['Kend/jam', 'Indeks', 'Lama macet', 'Tingkat', '<table'])
      expect(html).not.toContain(kata);
  });

  test('T4: lencana tingkat di Drawer (teks + eksperimental) dan alasan bila tidak dinilai', () => {
    const frame = (tingkatMacet: unknown) =>
      ({ lebar: 480, tinggi: 216, hitungan: { kaki: [{ nama: 'Utara', tingkatMacet }] } }) as never;
    const dinilai = bungkus(
      createElement(IsiDrawerKaki, {
        bayangan,
        kaki: [kaki('U', 'u')],
        tile: {
          u: {
            status: {} as never,
            terakhirMs: Date.now(),
            frame: frame({ status: 'dinilai', tingkat: 'macet', alasan: null }),
          },
        },
      }),
    );
    expect(dinilai).toContain('data-tingkat="macet"');
    expect(dinilai).toContain('Macet');
    expect(dinilai).toContain('eksperimental');
    const tidak = bungkus(
      createElement(IsiDrawerKaki, {
        bayangan,
        kaki: [kaki('U', 'u')],
        tile: {
          u: {
            status: {} as never,
            terakhirMs: Date.now(),
            frame: frame({ status: 'tidak-dinilai', tingkat: null, alasan: 'skala-kosong' }),
          },
        },
      }),
    );
    expect(tidak).toContain('data-tingkat="tidak-dinilai"');
    expect(tidak).toContain('Tidak dinilai');
    expect(tidak).toContain('Skala meter atau kalibrasi kamera belum diisi.');
  });

  test('T4: Drawer tanpa lampu simulasi aktif tetap menampilkan lencana tingkat per kaki', () => {
    const html = bungkus(
      createElement(IsiDrawerKaki, { bayangan: undefined, kaki: [kaki('U', 'u')], tile: {} }),
    );
    expect(html).toContain('Tingkat macet per kaki');
    expect(html).toContain('data-tingkat="tidak-dinilai"');
  });

  test('T4: kartu Lampu menampilkan lencana per kaki hanya bila tile diberikan', () => {
    const tanpa = bungkus(createElement(PanelLampuBayangan, { b: bayangan, onDetail: () => {} }));
    expect(tanpa).not.toContain('data-tingkat');
    const dengan = bungkus(
      createElement(PanelLampuBayangan, { b: bayangan, tile: {}, onDetail: () => {} }),
    );
    expect(dengan).toContain('data-tingkat="tidak-dinilai"');
    expect(dengan).toContain('Utara');
    expect(dengan).toContain('Data basi');
  });

  test('IsiDrawerKaki tanpa kaki dan tanpa lampu: pesan kosong', () => {
    const html = bungkus(createElement(IsiDrawerKaki, { bayangan: undefined, kaki: [], tile: {} }));
    expect(html).toContain('belum punya kaki');
  });

  test('PolaSimpang: keadaan memuat memuat judul, lencana jujur, dan kontrol; placeholder lama hilang', () => {
    const html = bungkus(
      createElement(PolaSimpang, {
        simpangId: 'x',
        kaki: [
          { kameraId: 'a', arah: 'T', nama: 'A' },
          { kameraId: 'b', arah: 'S', nama: 'B' },
        ],
      }),
    );
    expect(html).toContain('Pola per jam');
    expect(html).toContain('aria-label="Tentang angka pola per jam"');
    expect(html).not.toContain('indeks macet eksperimental');
    expect(html).toContain('Gabungan');
    expect(html).toContain('Timur');
    expect(html).toContain('30 hari');
    expect(html).not.toContain('segera hadir');
  });

  test('FooterCatatan: satu baris, Popover hanya bila ada catatan', () => {
    const kosong = bungkus(createElement(FooterCatatan, { data: { catatan: [] } }));
    expect(kosong).toContain('hitungan mesin');
    expect(kosong).not.toContain('<button');
    expect(kosong).not.toContain('PCU');
    const ada = bungkus(createElement(FooterCatatan, { data: { catatan: ['x'] } }));
    expect(ada).toContain('aria-label="Catatan"');
  });

  test('TileKamera video langsung: kanvas overlay ada; tanpa live tidak ada video (marker/label ikut prop)', () => {
    const k = { arah: 'U', kameraId: 'cam-1', nama: null } as const;
    const mse = { simpangId: 's1', onStatus: () => {}, onFallback: () => {} };
    const hidup = bungkus(
      createElement(TileKamera, {
        kaki: k,
        t: undefined,
        ringkas: undefined,
        kotak: true,
        marker: true,
        labelJenis: true,
        liveAktif: true,
        mse,
      }),
    );
    expect(hidup).toContain('Kotak deteksi kamera');
    expect(hidup).toContain('Video langsung kamera');
    // penanda belum diterima di server: petunjuk "Belum ada penanda" hanya muncul setelah pesan di klien
    expect(hidup).not.toContain('Belum ada penanda');
    const mati = bungkus(
      createElement(TileKamera, {
        kaki: k,
        t: undefined,
        ringkas: undefined,
        kotak: true,
        marker: true,
        labelJenis: true,
        liveAktif: false,
        mse,
      }),
    );
    expect(mati).toContain('Live belum dimulai');
    expect(mati).not.toContain('Video langsung kamera');
  });

  test('AksiLiveSimpang: tombol "Mulai live simpang" hanya saat pemantauan otomatis mati', () => {
    const tampil = (pantau: RingkasanPantauOtomatis | null, aktif = false) =>
      bungkus(
        createElement(AksiLiveSimpang, {
          simpangId: 'a',
          pantau,
          aktif,
          bolehHenti: true,
          lainAktif: false,
          superAdmin: false,
          sibuk: null,
          onHenti: () => {},
          onMulai: () => {},
          onGanti: () => {},
          onLanjutkan: () => {},
        }),
      );
    const dasar = { lambat: [], jeda: {} };
    for (const s of ['berjalan', 'tunda', 'kapasitas-penuh'] as const)
      expect(tampil({ aktif: true, simpang: { a: s }, ...dasar })).not.toContain(
        'Mulai live simpang',
      );
    expect(tampil({ aktif: true, simpang: {}, ...dasar })).not.toContain('Mulai live simpang');
    expect(tampil(null)).not.toContain('Mulai live simpang'); // belum diketahui: jangan berkedip
    expect(tampil({ aktif: false, simpang: {}, ...dasar })).toContain('Mulai live simpang');
  });

  test('AksiLiveSimpang: jalur buntu = tombol kecil "Coba nyalakan" dengan teks bantu; normal tanpa tombol', () => {
    const tampil = (pantau: RingkasanPantauOtomatis | null, aktif = false, lainAktif = false) =>
      bungkus(
        createElement(AksiLiveSimpang, {
          simpangId: 'a',
          pantau,
          aktif,
          bolehHenti: true,
          lainAktif,
          superAdmin: false,
          sibuk: null,
          onHenti: () => {},
          onMulai: () => {},
          onGanti: () => {},
          onLanjutkan: () => {},
        }),
      );
    const dasar = { lambat: [], jeda: {} };
    const hidup = (simpang: RingkasanPantauOtomatis['simpang']) => ({
      aktif: true,
      simpang,
      ...dasar,
    });
    const penuh = tampil(hidup({ a: 'kapasitas-penuh' }));
    expect(penuh).toContain('Coba nyalakan');
    expect(penuh).toContain('Kapasitas penuh');
    expect(tampil(hidup({ a: 'berjalan' }))).toContain('mencoba lagi tiap 30 detik');
    expect(tampil(hidup({}))).toContain('Coba nyalakan');
    const belum = tampil(null);
    expect(belum).toContain('Coba nyalakan');
    expect(belum).toContain('belum dimuat');
    // Normal: berjalan dan live aktif, atau dijeda (Lanjutkan), atau tanpa kamera: tidak ada "Coba nyalakan".
    expect(tampil(hidup({ a: 'berjalan' }), true)).not.toContain('Coba nyalakan');
    expect(tampil(hidup({ a: 'tunda' }))).not.toContain('Coba nyalakan');
    expect(tampil(hidup({ a: 'tanpa-kamera' }))).not.toContain('Coba nyalakan');
    for (const h of [penuh, belum]) expect(h).not.toContain('Mulai live simpang');
  });

  test('AksiLiveSimpang: Lanjutkan nonaktif bila simpang lain aktif dan bukan super-admin', () => {
    const tampil = (superAdmin: boolean) =>
      bungkus(
        createElement(AksiLiveSimpang, {
          simpangId: 'a',
          pantau: { aktif: true, simpang: { a: 'tunda' }, lambat: [], jeda: {} },
          aktif: false,
          bolehHenti: false,
          lainAktif: true,
          superAdmin,
          sibuk: null,
          onHenti: () => {},
          onMulai: () => {},
          onGanti: () => {},
          onLanjutkan: () => {},
        }),
      );
    expect(tampil(false)).toContain('disabled');
    expect(tampil(true)).not.toContain('disabled');
  });

  test('AksiLiveSimpang: "Lanjutkan" hanya saat dijeda dan pemantauan otomatis hidup', () => {
    const tampil = (pantau: RingkasanPantauOtomatis) =>
      bungkus(
        createElement(AksiLiveSimpang, {
          simpangId: 'a',
          pantau,
          aktif: false,
          bolehHenti: false,
          lainAktif: false,
          superAdmin: false,
          sibuk: null,
          onHenti: () => {},
          onMulai: () => {},
          onGanti: () => {},
          onLanjutkan: () => {},
        }),
      );
    const dasar = { lambat: [], jeda: {} };
    expect(tampil({ aktif: true, simpang: { a: 'tunda' }, ...dasar })).toContain('Lanjutkan');
    expect(tampil({ aktif: true, simpang: { a: 'berjalan' }, ...dasar })).not.toContain(
      'Lanjutkan',
    );
    expect(tampil({ aktif: false, simpang: {}, ...dasar })).not.toContain('Lanjutkan');
  });

  test('PilihSimpangPantau: tanpa tab, filter daerah tersembunyi saat belum ada data daerah', () => {
    const html = bungkus(createElement(PilihSimpangPantau));
    expect(html).not.toContain('role="tablist"');
    expect(html).not.toContain('Per kamera');
    expect(html).not.toContain('Semua daerah');
  });
});
