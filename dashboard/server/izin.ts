/**
 * Daftar izin masuk (Google saja). Penegakan di server: hook pembuatan akun
 * (server/auth.ts) dan guard (server/guard.ts, tiap permintaan).
 * Sumber izin: tabel izin_masuk (email persis) atau SUPER_ADMIN_EMAILS (env).
 */
import { eq, sql } from 'drizzle-orm';
import { db } from './db';
import { izinMasuk, user } from './db/schema';
import { superAdminEmails } from './env';
import { normalizeRole, ROLES, reconcileRole } from './permissions';

export function normalisasiEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Peran yang boleh diberikan lewat daftar izin (super-admin hanya dari env). */
export type PeranIzin = typeof ROLES.USER | typeof ROLES.ADMIN;

export function peranIzinValid(p: unknown): p is PeranIzin {
  return p === ROLES.USER || p === ROLES.ADMIN;
}

/** Baris izin untuk email ini, atau null. */
export async function cariIzin(email: string) {
  const [row] = await db
    .select()
    .from(izinMasuk)
    .where(eq(izinMasuk.email, normalisasiEmail(email)))
    .limit(1);
  return row ?? null;
}

/** True bila email boleh punya akun: ada di daftar izin atau anggota SUPER_ADMIN_EMAILS. */
export async function emailDiizinkan(email: string): Promise<boolean> {
  const e = normalisasiEmail(email);
  if (!e) return false;
  if (superAdminEmails.has(e)) return true;
  return (await cariIzin(e)) !== null;
}

/** Peran awal akun baru: dari kolom peran izin (user bila tidak ada). */
export async function peranAwal(email: string): Promise<PeranIzin> {
  const row = await cariIzin(email);
  return normalizeRole(row?.peran) === ROLES.ADMIN ? ROLES.ADMIN : ROLES.USER;
}

export async function daftarIzin() {
  return db.select().from(izinMasuk).orderBy(izinMasuk.email);
}

/** Daftar izin + info akun (sudah pernah masuk, peran akun) untuk halaman Pengguna. */
export async function daftarIzinLengkap() {
  const rows = await db
    .select({
      email: izinMasuk.email,
      peran: izinMasuk.peran,
      catatan: izinMasuk.catatan,
      dibuatOleh: izinMasuk.dibuatOleh,
      dibuatPada: izinMasuk.dibuatPada,
      akunId: user.id,
      peranAkun: user.role,
    })
    .from(izinMasuk)
    .leftJoin(user, eq(sql`lower(${user.email})`, izinMasuk.email))
    .orderBy(izinMasuk.email);
  return rows.map(({ akunId, peranAkun, ...r }) => ({
    ...r,
    sudahMasuk: akunId !== null,
    peranAkun: akunId === null ? null : reconcileRole(r.email, peranAkun, superAdminEmails),
  }));
}

/**
 * True bila email ini berlevel admin: peran izin admin, akun berperan admin/super-admin,
 * atau anggota SUPER_ADMIN_EMAILS. Hanya super-admin yang boleh mengubah/mencabut email seperti ini.
 */
export async function emailBerlevelAdmin(email: string): Promise<boolean> {
  const e = normalisasiEmail(email);
  if (superAdminEmails.has(e)) return true;
  const izin = await cariIzin(e);
  if (izin && normalizeRole(izin.peran) !== ROLES.USER) return true;
  const [akun] = await db
    .select({ role: user.role })
    .from(user)
    .where(eq(sql`lower(${user.email})`, e))
    .limit(1);
  return !!akun && normalizeRole(akun.role) !== ROLES.USER;
}

export async function tambahIzin(input: {
  email: string;
  peran?: PeranIzin;
  catatan?: string | null;
  dibuatOleh?: string | null;
}) {
  const email = normalisasiEmail(input.email);
  const peran = input.peran ?? ROLES.USER;
  await db
    .insert(izinMasuk)
    .values({ email, peran, catatan: input.catatan ?? null, dibuatOleh: input.dibuatOleh ?? null })
    .onConflictDoUpdate({
      target: izinMasuk.email,
      set: { peran, catatan: input.catatan ?? null },
    });
  return email;
}

/** Hapus izin. Akun yang sudah ada otomatis ditolak guard pada permintaan berikutnya. */
export async function hapusIzin(email: string): Promise<boolean> {
  const res = await db
    .delete(izinMasuk)
    .where(eq(izinMasuk.email, normalisasiEmail(email)))
    .returning({ email: izinMasuk.email });
  return res.length > 0;
}
