import { expect, test } from 'bun:test';
import { jamMenit, kotakTampil, teksKoreksi } from '../app/lib/live/format';

test('kotak terkunci disembunyikan kecuali "Tampilkan semua kotak"', () => {
  const kotak = [{ id: 1 }, { id: 2, tersembunyi: true }, { id: 3, tersembunyi: false }];
  expect(kotakTampil(kotak, false).map((k) => k.id)).toEqual([1, 3]);
  expect(kotakTampil(kotak, true).map((k) => k.id)).toEqual([1, 2, 3]);
});

test('label koreksi otomatis memakai jam HH.MM lokal', () => {
  const ms = new Date(2026, 10, 27, 9, 5).getTime();
  expect(jamMenit(ms)).toBe('09.05');
  expect(teksKoreksi(ms)).toBe('Disesuaikan saat zona kosong, 09.05');
  expect(teksKoreksi(null)).toBeNull();
  expect(teksKoreksi(undefined)).toBeNull();
});
