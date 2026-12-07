/**
 * Alamat SUPER_ADMIN_EMAILS: peran pengelola ditentukan oleh alamat saja, jadi tidak boleh ada jalur
 * daftar dengan kata sandi buatan sendiri (email+password sudah ditutup seluruhnya), dan alamat itu
 * boleh membuat akun lewat Google tanpa baris di daftar izin.
 *
 * `superAdminEmails` dibangun saat server/env.ts dimuat, jadi tes menambah alamatnya sendiri ke set
 * yang hidup (hook membacanya per permintaan) lalu menghapusnya.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { api } from '../server/api';
import { db } from '../server/db';
import { user } from '../server/db/schema';
import { superAdminEmails } from '../server/env';
import { ROLES } from '../server/permissions';
import { resolveUserRole } from '../server/roles';
import { buatAkunLangsung } from './helpers/sesi';

const RESERVED = `owner-${crypto.randomUUID()}@test.local`;
const PASS = 'TestPass123!';

function signUp(email: string) {
  return api.handle(
    new Request('http://localhost/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: PASS, name: 'Claim Tester' }),
    }),
  );
}

beforeAll(() => {
  (superAdminEmails as Set<string>).add(RESERVED);
});

afterAll(async () => {
  (superAdminEmails as Set<string>).delete(RESERVED);
  await db.delete(user).where(eq(user.email, RESERVED));
});

describe('alamat SUPER_ADMIN_EMAILS', () => {
  test('daftar email+password ditolak (jalur ditutup) dan tidak membuat baris user', async () => {
    for (const email of [RESERVED, RESERVED.replace('owner-', 'OwNeR-')]) {
      const res = await signUp(email);
      expect(res.status).toBeGreaterThanOrEqual(400);
      const rows = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
      expect(rows).toHaveLength(0);
    }
  });

  test('boleh membuat akun tanpa baris izin_masuk dan berperan super-admin', async () => {
    const created = await buatAkunLangsung(RESERVED);
    expect(created.email).toBe(RESERVED);
    expect(
      await resolveUserRole({ id: created.id, email: created.email, role: created.role }),
    ).toBe(ROLES.SUPER_ADMIN);
  });
});
