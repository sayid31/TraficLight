/**
 * Pembantu tes: membuat pengguna + sesi Better Auth langsung di basis data uji,
 * lalu menghasilkan header Cookie. Hanya dipakai tes; TIDAK ada jalur pintas di aplikasi.
 * Pengguna dibuat lewat internalAdapter.createUser, jadi hook daftar izin ikut berjalan
 * (email harus ada di izin_masuk atau SUPER_ADMIN_EMAILS).
 */
import { serializeSignedCookie } from 'better-call';
import { eq } from 'drizzle-orm';
import { auth } from '../../server/auth';
import { db } from '../../server/db';
import { izinMasuk, user } from '../../server/db/schema';
import { tambahIzin } from '../../server/izin';

export function emailBaru(tag: string): string {
  return `${tag}-${crypto.randomUUID().slice(0, 8)}@test.local`;
}

export type PenggunaUji = { id: string; email: string; cookie: string };

/**
 * Buat akun lewat internalAdapter.createUser (jalur yang sama dengan login Google pertama kali,
 * jadi hook daftar izin berjalan). Tipe parameter kedua di Better Auth tidak opsional di typings.
 */
export async function buatAkunLangsung(email: string, emailVerified = true) {
  const ctx = await auth.$context;
  const createUser = ctx.internalAdapter.createUser as unknown as (u: {
    email: string;
    name: string;
    emailVerified: boolean;
  }) => Promise<{ id: string; email: string; role?: string | null }>;
  return createUser({ email, name: email.split('@')[0] ?? 'Uji', emailVerified });
}

/** Buat izin (opsional), akun, dan sesi. `peran`: user (viewer) atau admin; dicatat di izin_masuk. */
export async function buatPengguna(opts: {
  email?: string;
  peran?: 'user' | 'admin';
  izin?: boolean;
}): Promise<PenggunaUji> {
  const email = (opts.email ?? emailBaru('uji')).toLowerCase();
  if (opts.izin !== false) await tambahIzin({ email, peran: opts.peran ?? 'user' });
  const ctx = await auth.$context;
  const created = await buatAkunLangsung(email);
  const session = await ctx.internalAdapter.createSession(created.id);
  const signed = await serializeSignedCookie(
    ctx.authCookies.sessionToken.name,
    session.token,
    ctx.secret,
  );
  // serializeSignedCookie mengembalikan "nama=nilai; Path=..."; ambil pasangan pertama saja.
  const cookie = signed.split(';')[0] ?? '';
  return { id: created.id, email, cookie };
}

export async function hapusPengguna(p: Pick<PenggunaUji, 'id' | 'email'>): Promise<void> {
  await db.delete(user).where(eq(user.id, p.id));
  await db.delete(izinMasuk).where(eq(izinMasuk.email, p.email));
}
