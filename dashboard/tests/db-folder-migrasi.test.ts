/** Pencarian folder migrasi SQLite dari skrip, bundel SSR (build/server) dan cwd. */
import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { migrationsFolder } from '../server/db';

const akar = path.join(import.meta.dir, '..');
const sumber = path.join(akar, 'server', 'db', 'migrations');

describe('migrationsFolder', () => {
  test('dari server/db (skrip) memakai folder sumber', () => {
    const f = migrationsFolder(path.join(akar, 'server', 'db'), '/tidak-ada');
    expect(f).toBe(sumber);
    expect(existsSync(path.join(f, 'meta', '_journal.json'))).toBe(true);
  });
  test('dari build/server (bundel SSR) naik ke akar proyek', () => {
    expect(migrationsFolder(path.join(akar, 'build', 'server'), '/tidak-ada')).toBe(sumber);
  });
  test('cadangan: cwd = akar proyek', () => {
    expect(migrationsFolder('/tidak/ada/sama/sekali', akar)).toBe(sumber);
  });
  test('tidak ditemukan → galat jelas', () => {
    expect(() => migrationsFolder('/tidak/ada/a/b', '/tidak/ada')).toThrow(
      'Folder migrasi SQLite tidak ditemukan',
    );
  });
});
