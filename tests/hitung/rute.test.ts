import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { shouldRevalidate } from '../../app/routes/app/penanda';

const baca = (rel: string) => readFileSync(path.join(import.meta.dir, '../../', rel), 'utf8');
const u = (s: string) => new URL(`http://localhost/app/penanda/x${s}`);

describe('rute tab hitung', () => {
  test('hanya query frame diabaikan; tab/klip berubah memuat ulang', () => {
    const sr = (a: string, b: string) =>
      shouldRevalidate({ currentUrl: u(a), nextUrl: u(b), defaultShouldRevalidate: true });
    expect(sr('?tab=hitung&klip=k', '?tab=hitung&klip=k&frame=a')).toBe(false);
    expect(sr('?tab=hitung&klip=k1', '?tab=hitung&klip=k2')).toBe(true);
    expect(sr('?tab=label&klip=k', '?tab=hitung&klip=k')).toBe(true);
  });
  test('loader memvalidasi klip dan tab hitung; tetap khusus super-admin', () => {
    const src = baca('app/routes/app/penanda.tsx');
    expect(src).toMatch(/requireAnyRole\(request, \[ROLES\.SUPER_ADMIN\]\)/);
    expect(src).toMatch(/namaKlipSah\(klipParam\)/);
    expect(src).toMatch(/tabParam === 'hitung'/);
    expect(src).toMatch(/value="hitung"/);
  });
  test('daftar klip GT di halaman Latih punya tombol Hitung', () => {
    const src = baca('app/components/latih/DaftarKlip.tsx');
    expect(src).toMatch(/k\.gt \?[\s\S]*urlEditorHitung/);
  });
});
