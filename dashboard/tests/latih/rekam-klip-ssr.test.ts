/**
 * UI rekam klip dirender di server (tanpa jaringan): alert "menumpang live" hanya untuk mode menumpang, klip terpotong
 * menampilkan alasan dari server, dan pesan galat 409 baru berbahasa Indonesia (bukan pesan "kamera sibuk" umum).
 */
import { describe, expect, test } from 'bun:test';
import { MantineProvider } from '@mantine/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RekamKlip } from '../../app/components/latih/RekamKlip';
import { pesanGalat, type TugasRekam } from '../../app/lib/latih/api';

const tugasDasar: TugasRekam = {
  jenis: 'rekam',
  keadaan: 'merekam',
  kameraId: 'kam-1',
  nama: 'klip-1',
  durasiDetik: 60,
  hitunganManual: false,
  mulai: '2026-12-28T00:00:00.000Z',
  sisaDetik: 30,
  ukuranByte: 1024,
  kode: null,
  pesan: null,
  mode: 'sendiri',
};

const render = (tugas: TugasRekam | null) =>
  renderToStaticMarkup(
    createElement(
      MantineProvider,
      null,
      createElement(RekamKlip, { tugas, kuotaPenuh: false, onUbah: () => {} }),
    ),
  );

describe('RekamKlip: mode menumpang', () => {
  test('mode menumpang menampilkan keterangan live yang berjalan', () => {
    const html = render({ ...tugasDasar, mode: 'menumpang' });
    expect(html).toContain('rekam-menumpang');
    expect(html).toContain('Merekam dari live yang sedang berjalan (tanpa sambungan baru)');
  });

  test('mode sendiri dan tanpa tugas tidak menampilkan keterangan itu', () => {
    expect(render({ ...tugasDasar, mode: 'sendiri' })).not.toContain('rekam-menumpang');
    expect(render(null)).not.toContain('rekam-menumpang');
  });

  test('klip selesai tetapi terpotong menampilkan alasan dari server', () => {
    const pesan = 'Live berhenti di tengah rekam; klip lebih pendek dari yang diminta.';
    const html = render({ ...tugasDasar, keadaan: 'selesai', sisaDetik: null, pesan });
    expect(html).toContain('rekam-terpotong');
    expect(html).toContain('Klip terpotong');
    expect(html).toContain('lebih pendek dari yang diminta');
  });

  test('klip selesai utuh tidak diberi keterangan terpotong', () => {
    const html = render({ ...tugasDasar, keadaan: 'selesai', sisaDetik: null });
    expect(html).not.toContain('rekam-terpotong');
  });
});

describe('pesanGalat rekam menumpang', () => {
  test('LIVE_KAMERA_LAIN', () => {
    expect(pesanGalat('LIVE_KAMERA_LAIN')).toBe(
      'Rekam hanya untuk kamera yang sedang dipantau. Hentikan pantau dulu, atau pilih kamera yang sedang live.',
    );
  });

  test('LIVE_BELUM_SIAP (sementara, tanpa menyuruh menghentikan pantau)', () => {
    const t = pesanGalat('LIVE_BELUM_SIAP');
    expect(t).toBe('Live kamera ini sedang menyambung. Coba lagi beberapa saat.');
    expect(t).not.toContain('Hentikan');
  });

  test('LIVE_TANPA_VIDEO', () => {
    expect(pesanGalat('LIVE_TANPA_VIDEO')).toBe(
      'Live kamera ini memakai tampilan gambar (JPEG) sehingga rekaman tidak bisa menumpang. Hentikan pantau simpang ini, lalu coba lagi.',
    );
  });
});
