import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { shouldRevalidate } from '../../app/routes/app/penanda';

const u = (s: string) => new URL(`http://localhost/app/penanda/x${s}`);
const sr = (a: string, b: string) =>
  shouldRevalidate({ currentUrl: u(a), nextUrl: u(b), defaultShouldRevalidate: true });

describe('rute label di /app/penanda', () => {
  test('hanya query frame berubah: loader tidak dijalankan ulang', () => {
    expect(sr('?tab=label&klip=k&frame=a', '?tab=label&klip=k&frame=b')).toBe(false);
    expect(sr('?tab=label&klip=k', '?tab=label&klip=k&frame=b')).toBe(false);
  });
  test('tab atau klip berubah: loader dijalankan ulang', () => {
    expect(sr('?tab=label&klip=k&frame=a', '?tab=penanda&klip=k&frame=a')).toBe(true);
    expect(sr('?tab=label&klip=k1&frame=a', '?tab=label&klip=k2&frame=a')).toBe(true);
  });
  test('revalidasi eksplisit mengikuti bawaan', () => {
    expect(sr('?tab=label&klip=k&frame=a', '?tab=label&klip=k&frame=a')).toBe(true);
    expect(
      shouldRevalidate({
        currentUrl: u('?frame=a'),
        nextUrl: u('?frame=b'),
        formMethod: 'POST',
        defaultShouldRevalidate: true,
      }),
    ).toBe(true);
  });
  test('loader tetap khusus super-admin dan memvalidasi nama klip', () => {
    const src = readFileSync(
      path.join(import.meta.dir, '../../app/routes/app/penanda.tsx'),
      'utf8',
    );
    expect(src).toMatch(/requireAnyRole\(request, \[ROLES\.SUPER_ADMIN\]\)/);
    expect(src).toMatch(/namaKlipSah\(klipParam\)/);
    expect(src).not.toMatch(/ROLES\.ADMIN/);
  });
});
