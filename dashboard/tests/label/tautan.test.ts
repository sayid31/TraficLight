import { describe, expect, test } from 'bun:test';
import { hitungLabel, urlEditorLabel } from '../../app/lib/label/tautan';

describe('tautan editor label', () => {
  test('dengan kamera dan frame', () => {
    expect(urlEditorLabel('kota_20261101-0900', 'cam 1', 'kota_20261101-0900_f000001.jpg')).toBe(
      '/app/penanda/cam%201?tab=label&klip=kota_20261101-0900&frame=kota_20261101-0900_f000001.jpg',
    );
  });
  test('tanpa kamera: ke /app/penanda (loader mengalihkan)', () => {
    expect(urlEditorLabel('kota_20261101-0900')).toBe(
      '/app/penanda?tab=label&klip=kota_20261101-0900',
    );
    expect(urlEditorLabel('kota_20261101-0900', null)).toBe(
      '/app/penanda?tab=label&klip=kota_20261101-0900',
    );
  });
});

describe('hitungan label per klip', () => {
  test('sudah, kosong, belum', () => {
    expect(hitungLabel({ jumlah: 10, berlabel: 6, kosong: 2 })).toEqual({
      sudah: 4,
      kosong: 2,
      belum: 4,
    });
  });
  test('server lama tanpa kosong; klip hanya berlabel (frame sumber dihapus)', () => {
    expect(hitungLabel({ jumlah: 5, berlabel: 5 })).toEqual({ sudah: 5, kosong: 0, belum: 0 });
    expect(hitungLabel({ jumlah: 0, berlabel: 3, kosong: 1 })).toEqual({
      sudah: 2,
      kosong: 1,
      belum: 0,
    });
  });
});
