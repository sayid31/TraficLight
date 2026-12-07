/** /api/app/* adalah API produk: terpasang di router utama dan tertutup untuk anonim. Sesi nyata (tests/helpers/sesi.ts). */
import { afterAll, describe, expect, test } from 'bun:test';
import { api } from '../../server/api';
import { buatPengguna, hapusPengguna, type PenggunaUji } from '../helpers/sesi';

const dibuat: PenggunaUji[] = [];
afterAll(async () => {
  for (const p of dibuat) await hapusPengguna(p);
});

describe('/api/app', () => {
  test('tanpa sesi: 401 JSON dengan kode galat', async () => {
    const res = await api.handle(new Request('http://localhost/api/app/whoami'));
    const body = (await res.json()) as Record<string, unknown>;
    expect(res.status).toBe(401);
    expect(body.code).toBe('UNAUTHORIZED');
    expect(typeof body.error).toBe('string');
    expect(typeof body.requestId).toBe('string');
  });

  test('pengguna masuk: 200 dengan identitas sendiri', async () => {
    const p = await buatPengguna({});
    dibuat.push(p);
    const res = await api.handle(
      new Request('http://localhost/api/app/whoami', { headers: { cookie: p.cookie } }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ userId: p.id, name: p.email.split('@')[0], role: 'user' });
  });

  test('rute avatar (S3) dimatikan: 404', async () => {
    const p = await buatPengguna({});
    dibuat.push(p);
    const res = await api.handle(
      new Request('http://localhost/api/app/avatar', {
        method: 'DELETE',
        headers: { cookie: p.cookie },
      }),
    );
    expect(res.status).toBe(404);
  });
});
