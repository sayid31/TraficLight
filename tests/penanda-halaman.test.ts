/**
 * Halaman editor penanda (/app/penanda/:id?) dan endpoint gambar acuan (/api/app/kamera/:id/frame):
 * hanya super-admin; admin dan user dialihkan/ditolak, anonim ke login; jalur berkas aman dari path traversal.
 * Peran super-admin disimulasikan lewat spyOn resolveUserRole (sumber aslinya env SUPER_ADMIN_EMAILS).
 */
import { afterAll, describe, expect, spyOn, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loader } from '../app/routes/app/penanda';
import { api } from '../server/api';
import { adaFrame, folderFrame, jalurFrame } from '../server/penanda/frame';
import * as rolesMod from '../server/roles';
import { buatPengguna, hapusPengguna, type PenggunaUji } from './helpers/sesi';

const dibuat: PenggunaUji[] = [];
const superIds = new Set<string>();
const roleSpy = spyOn(rolesMod, 'resolveUserRole').mockImplementation((async (u: {
  id: string;
  role?: string | null;
}) => (superIds.has(u.id) ? 'super-admin' : (u.role ?? 'user'))) as never);

const kamera = `frame-${crypto.randomUUID().slice(0, 8)}`;
const folderKamera = path.join(folderFrame(), kamera);

afterAll(async () => {
  roleSpy.mockRestore();
  rmSync(folderKamera, { recursive: true, force: true });
  for (const p of dibuat) await hapusPengguna(p);
});

async function pengguna(peran: 'user' | 'admin' | 'super') {
  const p = await buatPengguna({ peran: peran === 'super' ? 'user' : peran });
  dibuat.push(p);
  if (peran === 'super') superIds.add(p.id);
  return p;
}

async function panggilLoader(cookie: string | null, id?: string) {
  const request = new Request(`http://localhost/app/penanda${id ? `/${id}` : ''}`, {
    headers: cookie ? { cookie } : {},
  });
  try {
    return { data: await loader({ request, params: { id } } as never), alih: null };
  } catch (e) {
    if (e instanceof Response)
      return { data: null, alih: { status: e.status, ke: e.headers.get('location') } };
    throw e;
  }
}

describe('loader /app/penanda', () => {
  test('anonim dialihkan ke /login', async () => {
    const h = await panggilLoader(null);
    expect(h.alih?.ke).toBe('/login');
  });

  test('user dan admin dialihkan ke /app (admin tidak boleh)', async () => {
    const u = await pengguna('user');
    const a = await pengguna('admin');
    expect((await panggilLoader(u.cookie)).alih?.ke).toBe('/app');
    expect((await panggilLoader(a.cookie)).alih?.ke).toBe('/app');
  });

  test('super-admin mendapat data; bawaan klip-uji; ID tidak valid 404', async () => {
    const s = await pengguna('super');
    const h = await panggilLoader(s.cookie);
    expect(h.alih).toBeNull();
    const d = h.data as { kameraId: string; pilihan: { value: string }[]; versi: unknown };
    expect(d.kameraId).toBe('klip-uji');
    expect(d.pilihan.map((p) => p.value)).toContain('klip-uji');
    expect(d.versi === null || typeof d.versi === 'object').toBe(true);
    const buruk = await panggilLoader(s.cookie, 'KAMERA..BURUK');
    expect(buruk.alih?.status).toBe(404);
  });
});

describe('jalurFrame (anti path traversal)', () => {
  test('ID sah -> di bawah folder frame', () => {
    const j = jalurFrame('klip-uji', '/tmp/dasar');
    expect(j.startsWith(path.resolve('/tmp/dasar') + path.sep)).toBe(true);
    expect(j.endsWith(path.join('klip-uji', 'acuan.jpg'))).toBe(true);
  });

  test.each(['..', '../x', 'a/b', 'a\\b', '', 'KLIP', '.env', '%2e%2e', 'a'.repeat(65)])(
    'ID %p ditolak',
    (id) => {
      expect(() => jalurFrame(id, '/tmp/dasar')).toThrow();
    },
  );

  test('adaFrame false untuk kamera tanpa berkas', () => {
    expect(adaFrame(kamera)).toBe(false);
  });
});

describe('GET /api/app/kamera/:id/frame', () => {
  const panggil = (id: string, cookie?: string) =>
    api.handle(
      new Request(`http://localhost/api/app/kamera/${id}/frame`, {
        headers: cookie ? { cookie } : {},
      }),
    );

  test('anonim 401, user 403, admin 403', async () => {
    const u = await pengguna('user');
    const a = await pengguna('admin');
    expect((await panggil(kamera)).status).toBe(401);
    expect((await panggil(kamera, u.cookie)).status).toBe(403);
    expect((await panggil(kamera, a.cookie)).status).toBe(403);
  });

  test('super-admin: 404 bila belum ada, 400 bila ID tidak valid, 200 JPEG privat bila ada', async () => {
    const s = await pengguna('super');
    const belum = await panggil(kamera, s.cookie);
    expect(belum.status).toBe(404);
    expect(((await belum.json()) as { code: string }).code).toBe('FRAME_TIDAK_ADA');

    expect((await panggil('KAMERA', s.cookie)).status).toBe(400);
    // URL dinormalisasi (%2e%2e = ".."), jadi rutenya tidak cocok sama sekali; yang penting bukan 200.
    expect([400, 404]).toContain((await panggil('%2e%2e', s.cookie)).status);
    expect((await panggil('a%2Fb', s.cookie)).status).toBe(400);

    mkdirSync(folderKamera, { recursive: true });
    const isi = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    writeFileSync(path.join(folderKamera, 'acuan.jpg'), isi);
    const ada = await panggil(kamera, s.cookie);
    expect(ada.status).toBe(200);
    expect(ada.headers.get('content-type')).toBe('image/jpeg');
    expect(ada.headers.get('cache-control')).toBe('private, no-store');
    expect(new Uint8Array(await ada.arrayBuffer())).toEqual(isi);
    expect(adaFrame(kamera)).toBe(true);
  });
});
