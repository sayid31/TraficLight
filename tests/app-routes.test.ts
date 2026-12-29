/**
 * Contract for the /app product area: its pages sit under the guarded app layout,
 * and each page loader guards itself (React Router runs layout and page loaders
 * in parallel, so the layout guard alone does not protect a page's data).
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import routes from '../app/routes';

type Entry = { file: string; path?: string; children?: Entry[] };
const APP_DIR = path.join(import.meta.dir, '../app');

/** Daftar menu khusus super-admin (satu baris atau beberapa baris, sesuai format Biome). */
const KHUSUS_SUPER_ADMIN_RE =
  /KHUSUS_SUPER_ADMIN = new Set\(\[\s*'\/app\/penanda',\s*'\/app\/latih',\s*'\/app\/simulasi',\s*'\/app\/server-log',?\s*\]\)/;

function flatten(entries: Entry[]): Entry[] {
  return entries.flatMap((e) => [e, ...flatten(e.children ?? [])]);
}

describe('/app area', () => {
  const layout = (routes as Entry[]).find((e) => e.file === 'routes/app/layout.tsx');

  test('/app is a page inside the app layout', () => {
    expect(layout?.children?.map((c) => c.path)).toContain('app');
  });

  test('every routes/app page is a child of the app layout', () => {
    const appPages = flatten(routes as Entry[]).filter(
      (e) => e.file.startsWith('routes/app/') && e !== layout,
    );
    expect(appPages.length).toBeGreaterThan(0);
    expect(appPages.every((e) => layout?.children?.includes(e))).toBe(true);
  });

  test('every app page loader calls a role guard', () => {
    for (const child of layout?.children ?? []) {
      const src = readFileSync(path.join(APP_DIR, child.file), 'utf8');
      expect({
        file: child.file,
        guarded: /require(User|AnyRole|Role)\(request/.test(src),
      }).toEqual({ file: child.file, guarded: true });
    }
  });

  test('editor penanda: loader hanya super-admin dan menu hanya untuk super-admin', () => {
    const halaman = readFileSync(path.join(APP_DIR, 'routes/app/penanda.tsx'), 'utf8');
    expect(halaman).toMatch(/requireAnyRole\(request, \[ROLES\.SUPER_ADMIN\]\)/);
    expect(halaman).not.toMatch(/ROLES\.ADMIN/);
    const tata = readFileSync(path.join(APP_DIR, 'routes/app/layout.tsx'), 'utf8');
    expect(tata).toMatch(KHUSUS_SUPER_ADMIN_RE);
    expect(tata).toMatch(/!KHUSUS_SUPER_ADMIN\.has\(n\.to\) \|\| role === ROLES\.SUPER_ADMIN/);
  });

  test('latih: terdaftar, loader hanya super-admin, judul "Latih", menu hanya untuk super-admin', () => {
    expect(layout?.children?.map((c) => c.path)).toContain('app/latih');
    const halaman = readFileSync(path.join(APP_DIR, 'routes/app/latih.tsx'), 'utf8');
    expect(halaman).toMatch(/requireAnyRole\(request, \[ROLES\.SUPER_ADMIN\]\)/);
    expect(halaman).not.toMatch(/ROLES\.ADMIN/);
    expect(halaman).toMatch(/pageTitle\('Latih'\)/);
    const tata = readFileSync(path.join(APP_DIR, 'routes/app/layout.tsx'), 'utf8');
    expect(tata).toMatch(/to: '\/app\/latih', label: 'Latih'/);
    expect(tata).toMatch(KHUSUS_SUPER_ADMIN_RE);
  });

  test('simulasi: terdaftar, loader hanya super-admin, judul "Simulasi", menu hanya untuk super-admin', () => {
    expect(layout?.children?.map((c) => c.path)).toContain('app/simulasi');
    const halaman = readFileSync(path.join(APP_DIR, 'routes/app/simulasi.tsx'), 'utf8');
    expect(halaman).toMatch(/requireAnyRole\(request, \[ROLES\.SUPER_ADMIN\]\)/);
    expect(halaman).not.toMatch(/ROLES\.ADMIN/);
    expect(halaman).toMatch(/pageTitle\('Simulasi'\)/);
    const tata = readFileSync(path.join(APP_DIR, 'routes/app/layout.tsx'), 'utf8');
    expect(tata).toMatch(/to: '\/app\/simulasi', label: 'Simulasi'/);
    expect(tata).toMatch(KHUSUS_SUPER_ADMIN_RE);
  });

  test('server log: terdaftar, loader hanya super-admin, judul "Server log", menu hanya untuk super-admin', () => {
    expect(layout?.children?.map((c) => c.path)).toContain('app/server-log');
    const halaman = readFileSync(path.join(APP_DIR, 'routes/app/server-log.tsx'), 'utf8');
    expect(halaman).toMatch(/requireAnyRole\(request, \[ROLES\.SUPER_ADMIN\]\)/);
    expect(halaman).not.toMatch(/ROLES\.ADMIN/);
    expect(halaman).toMatch(/pageTitle\('Server log'\)/);
    const tata = readFileSync(path.join(APP_DIR, 'routes/app/layout.tsx'), 'utf8');
    expect(tata).toMatch(/to: '\/app\/server-log', label: 'Server log'/);
    expect(tata).toMatch(KHUSUS_SUPER_ADMIN_RE);
  });

  test('pengguna: loader admin dan super-admin, menu hanya untuk admin dan super-admin', () => {
    const halaman = readFileSync(path.join(APP_DIR, 'routes/app/pengguna.tsx'), 'utf8');
    expect(halaman).toMatch(/requireAnyRole\(request, \[ROLES\.ADMIN, ROLES\.SUPER_ADMIN\]\)/);
    expect(halaman).toMatch(/pageTitle\('Pengguna'\)/);
    const tata = readFileSync(path.join(APP_DIR, 'routes/app/layout.tsx'), 'utf8');
    expect(tata).toMatch(/KHUSUS_ADMIN = new Set\(\['\/app\/pengguna'\]\)/);
    expect(tata).toMatch(/!KHUSUS_ADMIN\.has\(n\.to\) \|\| isAdminRole\(role\)/);
  });

  test('menu tidak punya CCTV; /app/cctv hanya alihan 301 ke /app dengan guard requireUser', () => {
    const tata = readFileSync(path.join(APP_DIR, 'routes/app/layout.tsx'), 'utf8');
    expect(tata).not.toMatch(/to: '\/app\/cctv'/);
    expect(tata).not.toMatch(/label: 'CCTV'/);
    const cctv = readFileSync(path.join(APP_DIR, 'routes/app/cctv.tsx'), 'utf8');
    expect(cctv).toMatch(/requireUser\(request\)/);
    expect(cctv).toMatch(/redirect\('\/app', 301\)/);
    expect(cctv).not.toMatch(/export function meta/);
    expect(cctv).not.toMatch(/export default/);
  });

  test('/app/kamera/:id terdaftar dan dijaga requireUser', () => {
    expect(layout?.children?.map((c) => c.path)).toContain('app/kamera/:id');
    const kamera = readFileSync(path.join(APP_DIR, 'routes/app/kamera.tsx'), 'utf8');
    expect(kamera).toMatch(/requireUser\(request\)/);
  });
});
