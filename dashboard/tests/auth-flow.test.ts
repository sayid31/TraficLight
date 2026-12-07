/**
 * Alur sesi (tanpa login Google nyata, yang butuh kredensial pengguna): sesi dibuat langsung di
 * basis data uji lewat tests/helpers/sesi.ts, lalu diuji lewat guard dan API.
 *
 *  1. sesi sah -> redirectToHome mengarah ke /app; tanpa sesi -> /login
 *  2. /api/me: anonim null, bersesi mengembalikan pengguna
 *  3. pembuatan sesi menulis baris login_log (hook session.create)
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { api } from '../server/api';
import { db } from '../server/db';
import { loginLog } from '../server/db/schema';
import { redirectToHome } from '../server/guard';
import { buatPengguna, hapusPengguna, type PenggunaUji } from './helpers/sesi';

let p: PenggunaUji;
beforeAll(async () => {
  p = await buatPengguna({});
});
afterAll(async () => {
  await hapusPengguna(p);
});

async function lokasiRedirect(req: Request): Promise<{ status: number; to: string | null }> {
  try {
    await redirectToHome(req);
  } catch (e) {
    const res = e as Response;
    return { status: res.status, to: res.headers.get('location') };
  }
  throw new Error('seharusnya melempar redirect');
}

describe('redirectToHome', () => {
  test('tanpa sesi: ke /login', async () => {
    expect(await lokasiRedirect(new Request('http://localhost/go'))).toEqual({
      status: 302,
      to: '/login',
    });
  });

  test('dengan sesi sah: ke /app', async () => {
    const req = new Request('http://localhost/go', { headers: { cookie: p.cookie } });
    expect(await lokasiRedirect(req)).toEqual({ status: 302, to: '/app' });
  });

  test('cookie sesi basi: ke /login dengan catatan sesi', async () => {
    const req = new Request('http://localhost/go', {
      headers: { cookie: 'better-auth.session_token=basi.tandatangan' },
    });
    expect(await lokasiRedirect(req)).toEqual({ status: 302, to: '/login?notice=session' });
  });
});

describe('GET /api/me', () => {
  test('anonim: user null', async () => {
    const res = await api.handle(new Request('http://localhost/api/me'));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { user: unknown }).user).toBeNull();
  });

  test('bersesi: mengembalikan pengguna', async () => {
    const res = await api.handle(
      new Request('http://localhost/api/me', { headers: { cookie: p.cookie } }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { user: { email: string } | null };
    expect(body.user?.email).toBe(p.email);
  });
});

describe('login_log', () => {
  test('pembuatan sesi menulis satu baris login_log untuk pengguna itu', async () => {
    await Bun.sleep(30);
    const rows = await db.select().from(loginLog).where(eq(loginLog.userId, p.id));
    expect(rows.length).toBeGreaterThanOrEqual(1);
  });
});
