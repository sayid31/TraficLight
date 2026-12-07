import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { admin, multiSession } from 'better-auth/plugins';
import { AUDIT_ACTIONS, audit } from './audit';
import { db } from './db';
import * as schema from './db/schema';
import { env, hasGoogleAuth, isProd, superAdminEmails } from './env';
import { emailDiizinkan, peranAwal } from './izin';
import { logger } from './logger';
import { CLIENT_IP_HEADER, normalizeIp, resolveClientIp } from './middleware/client-ip';
import { describeClient, loginMethodFromPath } from './middleware/request-meta';
import { ac, ROLES, roles } from './permissions';
// settings.core only, never ./settings: settings-maintenance imports this file.
import { readSettingsRow } from './settings.core';

export const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: 'sqlite',
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
    },
  }),
  plugins: [
    admin({
      ac,
      roles,
      adminRoles: [ROLES.ADMIN, ROLES.SUPER_ADMIN],
      defaultRole: ROLES.USER,
      impersonationSessionDuration: 60 * 60,
    }),
    // Lets a browser stay signed in to several accounts at once and switch
    // between them. Cookie-based, so no extra DB tables/migration.
    multiSession({ maximumSessions: 5 }),
  ],
  databaseHooks: {
    user: {
      // Setiap jalur pembuatan akun (Google pertama kali, admin) melewati
      // internalAdapter.createUser -> hook ini, jadi satu penjaga menutup semuanya.
      // Daftar izin ditegakkan DI SINI (server), bukan di UI.
      create: {
        before: async (u, ctx) => {
          // Akun anonymous (demo) ditutup: tidak ada jalur pembuatan yang sah.
          if (u.isAnonymous)
            throw new APIError('FORBIDDEN', {
              message: 'Akun demo tidak tersedia.',
              code: 'DEMO_DISABLED',
            });
          const email = String(u.email ?? '')
            .trim()
            .toLowerCase();
          // Dibuat oleh admin lewat endpoint admin Better Auth: tetap wajib ada izin.
          if (!email || !(await emailDiizinkan(email)))
            throw new APIError('FORBIDDEN', {
              message: 'Email ini tidak diizinkan masuk. Hubungi admin untuk didaftarkan.',
              code: 'EMAIL_TIDAK_DIIZINKAN',
            });
          // Google selalu mengirim email terverifikasi; tolak bila tidak.
          if (ctx?.path !== '/admin/create-user' && u.emailVerified !== true)
            throw new APIError('FORBIDDEN', {
              message: 'Email belum terverifikasi oleh Google.',
              code: 'EMAIL_BELUM_TERVERIFIKASI',
            });
          const row = await readSettingsRow();
          // Tanpa baris pengaturan = pendaftaran terbuka (bawaan kolom).
          if (row && !row.signupEnabled)
            throw new APIError('FORBIDDEN', {
              message: 'Pendaftaran akun baru sedang ditutup.',
              code: 'SIGNUP_DISABLED',
            });
          // Peran awal dari daftar izin (super-admin ditentukan SUPER_ADMIN_EMAILS saat guard).
          return { data: { ...u, email, role: await peranAwal(email) } };
        },
      },
    },
    session: {
      create: {
        after: async (session, ctx) => {
          try {
            const headers = ctx?.request?.headers ?? ctx?.headers ?? null;
            const meta = describeClient(headers, session.userAgent ?? null);
            const method = loginMethodFromPath(ctx?.path);
            await db.insert(schema.loginLog).values({
              userId: session.userId,
              // Stamped full IP, like visit/audit logs; BA's session.ipAddress is /64-masked for IPv6.
              ip:
                (headers ? resolveClientIp(new Headers(headers)) : null) ??
                normalizeIp(session.ipAddress ?? null),
              userAgent: session.userAgent ?? null,
              method,
              ...meta,
            });
            const impersonatedBy = (session as { impersonatedBy?: string | null }).impersonatedBy;
            if (method === 'impersonation' && impersonatedBy) {
              void audit({
                actor: { id: impersonatedBy },
                headers: headers ? new Headers(headers) : null,
                action: AUDIT_ACTIONS.USER_IMPERSONATE,
                targetType: 'user',
                targetId: session.userId,
                summary: 'Admin masuk sebagai user ini',
              });
            }
          } catch (err) {
            logger.warn({ err, userId: session.userId }, 'failed to write login_log');
          }
        },
      },
    },
  },
  // Same client IP the app limiter uses (stamped at the HTTP edge from
  // TRUSTED_PROXIES); BA's default x-forwarded-for is spoofable, and with no IP
  // it falls back to one bucket per path shared by every client.
  advanced: {
    ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
  },
  // /api/auth/* skips the app limiter; BA's own per-IP limiter (default rules,
  // stricter on sign-in) guards it in production.
  rateLimit: { enabled: isProd, storage: 'memory' },
  hooks: {
    // reconcileRole treats the address itself as proof of super-admin, so that
    // account must never be creatable with a self-chosen password: until the
    // owner signs up, anyone knowing the address could claim the role.
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== '/sign-up/email') return;
      const email = String((ctx.body as { email?: unknown } | null)?.email ?? '')
        .trim()
        .toLowerCase();
      if (superAdminEmails.has(email))
        throw new APIError('FORBIDDEN', {
          message: 'Alamat ini dikelola sebagai akun pengelola dan hanya bisa masuk lewat Google.',
          code: 'SUPER_ADMIN_EMAIL_RESERVED',
        });
    }),
  },
  // Penolakan saat login (mis. email tidak diizinkan) diarahkan ke halaman kita, bukan halaman galat bawaan.
  onAPIError: { errorURL: '/tidak-diizinkan' },
  // Google saja: login email+password dimatikan (jalur /sign-in/email dan /sign-up/email tertolak).
  emailAndPassword: {
    enabled: false,
  },
  // Hapus akun sendiri dimatikan (halaman /profile dimatikan).
  socialProviders: hasGoogleAuth
    ? {
        google: {
          clientId: env.GOOGLE_CLIENT_ID as string,
          clientSecret: env.GOOGLE_CLIENT_SECRET as string,
        },
      }
    : undefined,
});

export type Auth = typeof auth;
