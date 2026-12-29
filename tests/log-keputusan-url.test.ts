import { describe, expect, test } from 'bun:test';
import {
  dariRentang,
  pesanGalatLog,
  teksPersen,
  urlRingkasan,
  urlUnduhCsv,
} from '../app/lib/simpang/log-keputusan';

const SEKARANG = 1_800_000_000_000;

describe('pembentuk URL log keputusan bayangan', () => {
  test('dariRentang: 1 jam, 24 jam, semua', () => {
    expect(dariRentang('1j', SEKARANG)).toBe(SEKARANG - 3_600_000);
    expect(dariRentang('24j', SEKARANG)).toBe(SEKARANG - 86_400_000);
    expect(dariRentang('semua', SEKARANG)).toBe(0);
  });

  test('urlUnduhCsv: format csv, batas 5000, dari/sampai, id di-encode', () => {
    const u = new URL(urlUnduhCsv('a/b', '1j', SEKARANG), 'http://x');
    expect(u.pathname).toBe('/api/app/simpang/a%2Fb/bayangan/keputusan');
    expect(u.searchParams.get('format')).toBe('csv');
    expect(u.searchParams.get('batas')).toBe('5000');
    expect(u.searchParams.get('dari')).toBe(String(SEKARANG - 3_600_000));
    expect(u.searchParams.get('sampai')).toBe(String(SEKARANG));
  });

  test('urlRingkasan: jalur ringkasan, tanpa format/batas', () => {
    const u = new URL(urlRingkasan('s1', 'semua', SEKARANG), 'http://x');
    expect(u.pathname).toBe('/api/app/simpang/s1/bayangan/keputusan/ringkasan');
    expect(u.searchParams.get('dari')).toBe('0');
    expect(u.searchParams.has('format')).toBe(false);
  });

  test('teks bantu', () => {
    expect(teksPersen(null)).toBe('-');
    expect(pesanGalatLog(401)).toContain('Sesi habis');
    expect(pesanGalatLog(500)).toContain('Gagal');
  });
});
