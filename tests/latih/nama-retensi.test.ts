/** Fungsi murni alat latih: penamaan klip, jalur aman, argumen ffmpeg, retensi/kuota (jam palsu). */
import { describe, expect, test } from 'bun:test';
import path from 'node:path';
import { dirLatih, jalurKlip, NamaTidakSah } from '../../server/latih/jalur';
import { namaDasar, namaKlipSah, namaUnik, slugLokasi, stempelWib } from '../../server/latih/nama';
import { argsProbe, argsRekam, argsRemux } from '../../server/latih/rekam';
import {
  alasanHapus,
  hitungKuota,
  type KonfigLatih,
  konfigLatihDariEnv,
  sisaUmurJam,
} from '../../server/latih/retensi';

describe('nama klip', () => {
  test('stempel WIB (UTC+7) lintas tengah malam', () => {
    expect(stempelWib(Date.UTC(2026, 11, 1, 10, 15))).toBe('20261201-1715');
    expect(stempelWib(Date.UTC(2026, 11, 1, 18, 5))).toBe('20261202-0105');
  });
  test('slug lokasi dan nama dasar', () => {
    expect(slugLokasi('Magelang')).toBe('magelang');
    expect(slugLokasi('Kota Magelang!')).toBe('kota-magelang');
    expect(slugLokasi('   ')).toBe('kamera');
    expect(namaDasar('Magelang', Date.UTC(2026, 11, 1, 10, 15))).toBe('magelang_20261201-1715');
  });
  test('akhiran saat bentrok', () => {
    const ada = new Set(['x_20261201-1715', 'x_20261201-1715-2']);
    expect(namaUnik('x_20261201-1715', (n) => ada.has(n))).toBe('x_20261201-1715-3');
    expect(namaUnik('y_20261201-1715', (n) => ada.has(n))).toBe('y_20261201-1715');
  });
  test('regex nama: bentuk sah cocok, traversal ditolak', () => {
    for (const ok of ['magelang_20261201-1715', 'magelang_20261201-1715-2', 'kota-x_20261201-0001'])
      expect(namaKlipSah(ok)).toBe(true);
    for (const buruk of [
      '',
      '..',
      '../x',
      'a/b_20261201-1715',
      'a\\b_20261201-1715',
      'magelang_20261201-1715.mp4',
      'Magelang_20261201-1715',
      'magelang_20261201-1715/..',
      `${'a'.repeat(100)}_20261201-1715`,
    ])
      expect(namaKlipSah(buruk)).toBe(false);
  });
  test('jalurKlip melempar untuk nama tidak sah, dan tetap di dalam rekaman/', () => {
    expect(() => jalurKlip('/tmp/l', '../../etc/passwd')).toThrow(NamaTidakSah);
    const j = jalurKlip('/tmp/l', 'magelang_20261201-1715');
    expect(path.dirname(j.mp4)).toBe(path.join('/tmp/l', 'rekaman'));
  });
  test('LATIH_DIR menimpa jalur bawaan', () => {
    expect(dirLatih({ LATIH_DIR: '/tmp/zzz' })).toBe(path.resolve('/tmp/zzz'));
    expect(path.basename(dirLatih({}))).toBe('latih');
  });
});

describe('argumen ffmpeg', () => {
  const dasar = { url: 'SUMBER', durasiDetik: 90, keluar: '/t/a.ts' };
  test('tanpa privasi: salin tanpa encode, tanpa metadata, MPEG-TS', () => {
    const a = argsRekam({ ...dasar, filter: null });
    expect(a).toEqual(expect.arrayContaining(['-map_metadata', '-1', '-an', '-c', 'copy']));
    expect(a).not.toContain('libx264');
    expect(a[a.indexOf('-i') + 1]).toBe('SUMBER');
    expect(a[a.indexOf('-t') + 1]).toBe('90');
    expect(a[a.indexOf('-rw_timeout') + 1]).toBe('15000000');
    expect(a).not.toContain('-nostdin'); // "q" lewat stdin
    expect(a.slice(-4, -1)).toEqual(['-f', 'mpegts', '-y']);
    expect(a[a.length - 1]).toBe('/t/a.ts');
  });
  test('dengan privasi: drawbox + libx264 veryfast crf 20', () => {
    const f = "drawbox=x='iw*0.1':y=0:w=10:h=10:color=black:t=fill";
    const a = argsRekam({ ...dasar, filter: f });
    expect(a[a.indexOf('-vf') + 1]).toBe(f);
    expect(a).toEqual(expect.arrayContaining(['libx264', 'veryfast', '20']));
    expect(a).not.toContain('copy');
    expect(a).toContain('-map_metadata');
  });
  test('batas ukuran (-fs) dan protokol bisa diatur', () => {
    const a = argsRekam({ ...dasar, filter: null, maksByte: 1234.9, protokol: 'file,http' });
    expect(a[a.indexOf('-fs') + 1]).toBe('1234');
    expect(a[a.indexOf('-protocol_whitelist') + 1]).toBe('file,http');
  });
  test('remux dan probe tidak memuat URL sumber', () => {
    expect(argsRemux('/t/a.ts', '/t/a.mp4')).toEqual(
      expect.arrayContaining(['-map_metadata', '-1', '-c', 'copy', '+faststart']),
    );
    expect(argsProbe('/t/a.mp4').join(' ')).not.toContain('SUMBER');
  });
});

describe('retensi dan kuota (jam palsu)', () => {
  const k: KonfigLatih = { kuotaByte: 1000, umurJam: 48, umurGtHari: 14, hapusSetelahFrame: true };
  const T0 = Date.UTC(2026, 11, 1);
  const jam = (n: number) => n * 3_600_000;
  test('klip tanpa frame: simpan sampai 48 jam, lalu hapus', () => {
    const m = { gt: false, frameDiambil: null };
    expect(alasanHapus(m, T0, T0 + jam(47), k)).toBeNull();
    expect(alasanHapus(m, T0, T0 + jam(49), k)).toBe('umur_tanpa_frame');
  });
  test('klip GT: 14 hari; frame tidak memicu hapus', () => {
    const m = { gt: true, frameDiambil: null };
    expect(alasanHapus(m, T0, T0 + jam(24 * 13), k)).toBeNull();
    expect(alasanHapus(m, T0, T0 + jam(24 * 15), k)).toBe('umur_gt');
    expect(alasanHapus({ gt: true, frameDiambil: 'x' }, T0, T0 + jam(1), k)).toBeNull();
  });
  test('setelah frame: hapus segera bila nyala, ikut umur bila mati', () => {
    const m = { gt: false, frameDiambil: '2026-12-01T00:00:00Z' };
    expect(alasanHapus(m, T0, T0 + jam(1), k)).toBe('setelah_frame');
    expect(alasanHapus(m, T0, T0 + jam(1), { ...k, hapusSetelahFrame: false })).toBeNull();
  });
  test('sisa umur dan kuota', () => {
    expect(sisaUmurJam({ gt: false }, T0, T0 + jam(8), k)).toBe(40);
    expect(sisaUmurJam({ gt: false }, T0, T0 + jam(80), k)).toBe(0);
    expect(hitungKuota(400, k)).toMatchObject({ sisaByte: 600, penuh: false });
    expect(hitungKuota(1000, k).penuh).toBe(true);
  });
  test('env: bawaan dan penimpaan; nilai buruk jatuh ke bawaan', () => {
    const b = konfigLatihDariEnv({});
    expect(b).toEqual({
      kuotaByte: 3072 * 1024 * 1024,
      umurJam: 48,
      umurGtHari: 14,
      hapusSetelahFrame: true,
    });
    const o = konfigLatihDariEnv({
      LATIH_KUOTA_MB: '100',
      LATIH_UMUR_JAM: '12',
      LATIH_UMUR_GT_HARI: 'abc',
      LATIH_HAPUS_SETELAH_FRAME: '0',
    });
    expect(o).toEqual({
      kuotaByte: 100 * 1024 * 1024,
      umurJam: 12,
      umurGtHari: 14,
      hapusSetelahFrame: false,
    });
  });
});
