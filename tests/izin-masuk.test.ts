/**
 * Otorisasi "Google saja + daftar izin" (ditegakkan di server):
 * email tak terdaftar ditolak, terdaftar masuk, izin dicabut ditolak, sign-up/sign-in email+password
 * tertolak, /api/demo/start tertutup, viewer ke endpoint admin = 403.
 * Login Google nyata tidak bisa diuji di sini (butuh kredensial pengguna).
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { api } from '../server/api';
import { db } from '../server/db';
import { auditLog, user } from '../server/db/schema';
import { superAdminEmails } from '../server/env';
import { requireUser, resolveActor } from '../server/guard';
import { emailDiizinkan, hapusIzin, tambahIzin } from '../server/izin';
import {
  buatAkunLangsung,
  buatPengguna,
  emailBaru,
  hapusPengguna,
  type PenggunaUji,
} from './helpers/sesi';

const dibuat: PenggunaUji[] = [];
const emails: string[] = [];
afterAll(async () => {
  for (const p of dibuat) await hapusPengguna(p);
  for (const e of emails) {
    await db.delete(user).where(eq(user.email, e));
    await hapusIzin(e);
  }
});

const req = (cookie?: string) =>
  new Request('http://localhost/app', { headers: cookie ? { cookie } : {} });

describe('pembuatan akun (hook daftar izin)', () => {
  test('email tak terdaftar ditolak dan tidak membuat baris user', async () => {
    const email = emailBaru('asing');
    emails.push(email);
    await expect(buatAkunLangsung(email)).rejects.toThrow();
    expect(await db.select().from(user).where(eq(user.email, email))).toHaveLength(0);
  });

  test('email terdaftar bisa membuat akun (peran awal user)', async () => {
    const email = emailBaru('boleh');
    emails.push(email);
    await tambahIzin({ email });
    const u = await buatAkunLangsung(email.toUpperCase());
    expect(u.email).toBe(email);
    expect(u.role).toBe('user');
  });

  test('peran admin di daftar izin menjadi peran awal akun', async () => {
    const email = emailBaru('adm');
    emails.push(email);
    await tambahIzin({ email, peran: 'admin' });
    expect((await buatAkunLangsung(email)).role).toBe('admin');
  });

  test('email belum terverifikasi ditolak walau terdaftar', async () => {
    const email = emailBaru('belumverif');
    emails.push(email);
    await tambahIzin({ email });
    await expect(buatAkunLangsung(email, false)).rejects.toThrow();
    expect(await db.select().from(user).where(eq(user.email, email))).toHaveLength(0);
  });

  test('emailDiizinkan: kosong atau tak dikenal = false', async () => {
    expect(await emailDiizinkan('')).toBe(false);
    expect(await emailDiizinkan(emailBaru('x'))).toBe(false);
  });
});

describe('guard: izin dicabut', () => {
  test('akun yang izinnya dicabut ditolak pada permintaan berikutnya', async () => {
    const p = await buatPengguna({});
    dibuat.push(p);
    expect((await resolveActor(req(p.cookie)))?.user.id).toBe(p.id);
    await hapusIzin(p.email);
    const r = req(p.cookie);
    expect(await resolveActor(r)).toBeNull();
    let lokasi: string | null = null;
    try {
      await requireUser(r);
    } catch (e) {
      lokasi = (e as Response).headers.get('location');
    }
    expect(lokasi).toBe('/tidak-diizinkan');
  });
});

describe('jalur yang ditutup', () => {
  const post = (path: string, body: unknown = {}) =>
    api.handle(
      new Request(`http://localhost${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );

  test('sign-up email+password tertolak dan tidak membuat akun', async () => {
    const email = emailBaru('daftar');
    emails.push(email);
    await tambahIzin({ email });
    const res = await post('/api/auth/sign-up/email', {
      email,
      password: 'TestPass123!',
      name: 'X',
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(await db.select().from(user).where(eq(user.email, email))).toHaveLength(0);
  });

  test('sign-in email+password tertolak', async () => {
    const res = await post('/api/auth/sign-in/email', {
      email: 'a@b.co',
      password: 'TestPass123!',
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  test('sign-in anonymous dan /api/demo/start tertutup (404)', async () => {
    expect((await post('/api/auth/sign-in/anonymous')).status).toBe(404);
    expect((await post('/api/demo/start')).status).toBe(404);
  });
});

describe('endpoint admin /api/app/izin', () => {
  const izin = (method: string, cookie: string, body?: unknown) =>
    api.handle(
      new Request('http://localhost/api/app/izin', {
        method,
        headers: { cookie, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );

  test('viewer: 403 untuk lihat, tambah, dan cabut', async () => {
    const v = await buatPengguna({ peran: 'user' });
    dibuat.push(v);
    expect((await izin('GET', v.cookie)).status).toBe(403);
    expect((await izin('POST', v.cookie, { email: 'z@test.local' })).status).toBe(403);
    expect((await izin('DELETE', v.cookie, { email: 'z@test.local' })).status).toBe(403);
  });

  test('anonim: 401', async () => {
    const res = await api.handle(new Request('http://localhost/api/app/izin'));
    expect(res.status).toBe(401);
  });

  test('admin: tambah izin viewer, daftar, cabut, dan tercatat di audit', async () => {
    const a = await buatPengguna({ peran: 'admin' });
    dibuat.push(a);
    const target = emailBaru('target');
    emails.push(target);
    expect((await izin('POST', a.cookie, { email: target })).status).toBe(200);
    expect(await emailDiizinkan(target)).toBe(true);
    const daftar = (await (await izin('GET', a.cookie)).json()) as { izin: { email: string }[] };
    expect(daftar.izin.some((x) => x.email === target)).toBe(true);
    // Admin biasa tidak boleh memberi peran admin.
    expect((await izin('POST', a.cookie, { email: target, peran: 'admin' })).status).toBe(403);
    expect((await izin('DELETE', a.cookie, { email: a.email })).status).toBe(400);
    expect((await izin('DELETE', a.cookie, { email: target })).status).toBe(200);
    expect(await emailDiizinkan(target)).toBe(false);
    await Bun.sleep(30);
    const log = await db.select().from(auditLog).where(eq(auditLog.targetId, target));
    expect(log.map((l) => l.action).sort()).toEqual(['izin.hapus', 'izin.tambah']);
  });

  test('admin tidak bisa menimpa atau mencabut izin admin/super-admin (403)', async () => {
    const a = await buatPengguna({ peran: 'admin' });
    const lain = await buatPengguna({ peran: 'admin' });
    dibuat.push(a, lain);
    const izinAdmin = emailBaru('izin-admin');
    emails.push(izinAdmin);
    await tambahIzin({ email: izinAdmin, peran: 'admin' });
    // Admin lain (sudah punya akun admin) dan izin admin yang belum masuk.
    for (const e of [lain.email, izinAdmin]) {
      expect((await izin('DELETE', a.cookie, { email: e })).status).toBe(403);
      expect((await izin('POST', a.cookie, { email: e, peran: 'user' })).status).toBe(403);
      expect(await emailDiizinkan(e)).toBe(true);
    }
    // Akun super-admin (env) yang juga tercatat di daftar izin.
    const sa = emailBaru('izin-sa');
    emails.push(sa);
    await tambahIzin({ email: sa, peran: 'user' });
    (superAdminEmails as Set<string>).add(sa);
    try {
      expect((await izin('DELETE', a.cookie, { email: sa })).status).toBe(403);
      expect((await izin('POST', a.cookie, { email: sa })).status).toBe(403);
    } finally {
      (superAdminEmails as Set<string>).delete(sa);
    }
  });

  test('super-admin: tambah dan cabut izin admin, tercatat di audit', async () => {
    const saEmail = emailBaru('sa');
    (superAdminEmails as Set<string>).add(saEmail);
    try {
      const sa = await buatPengguna({ email: saEmail, izin: false });
      dibuat.push(sa);
      const target = emailBaru('target-admin');
      emails.push(target);
      expect((await izin('POST', sa.cookie, { email: target, peran: 'admin' })).status).toBe(200);
      const daftar = (await (await izin('GET', sa.cookie)).json()) as {
        izin: { email: string; peran: string; sudahMasuk: boolean }[];
      };
      const baris = daftar.izin.find((x) => x.email === target);
      expect(baris?.peran).toBe('admin');
      expect(baris?.sudahMasuk).toBe(false);
      expect((await izin('DELETE', sa.cookie, { email: target })).status).toBe(200);
      expect(await emailDiizinkan(target)).toBe(false);
      await Bun.sleep(30);
      const log = await db.select().from(auditLog).where(eq(auditLog.targetId, target));
      expect(log.map((l) => l.action).sort()).toEqual(['izin.hapus', 'izin.tambah']);
    } finally {
      (superAdminEmails as Set<string>).delete(saEmail);
    }
  });

  test('daftar: sudahMasuk true untuk email yang sudah punya akun', async () => {
    const a = await buatPengguna({ peran: 'admin' });
    dibuat.push(a);
    const daftar = (await (await izin('GET', a.cookie)).json()) as {
      izin: { email: string; sudahMasuk: boolean; peranAkun: string | null }[];
    };
    const baris = daftar.izin.find((x) => x.email === a.email);
    expect(baris?.sudahMasuk).toBe(true);
    expect(baris?.peranAkun).toBe('admin');
  });

  test('email tidak valid: 400', async () => {
    const a = await buatPengguna({ peran: 'admin' });
    dibuat.push(a);
    expect((await izin('POST', a.cookie, { email: 'bukan-email' })).status).toBe(400);
  });
});
