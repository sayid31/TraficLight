// Tabel log (SQLite): kunjungan, login, rate limit, dan audit.
// Yang dipakai produk ini: login_log dan audit_log. visit_log dan rate_limit_log dibiarkan (fitur analitik dimatikan).
// Versi PostgreSQL asli ada di server/db/arsip-pg/.
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { user } from './schema.auth';

const now = () => new Date();

// visitLog: satu baris per permintaan HTTP masuk.
export const visitLog = sqliteTable(
  'visit_log',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    ip: text('ip'),
    path: text('path').notNull(),
    userAgent: text('user_agent'),
    isBot: integer('is_bot', { mode: 'boolean' }).default(false).notNull(),
    botKind: text('bot_kind'),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    referer: text('referer'),
    country: text('country'),
    region: text('region'),
    city: text('city'),
    browser: text('browser'),
    browserVersion: text('browser_version'),
    os: text('os'),
    osVersion: text('os_version'),
    deviceType: text('device_type'),
    language: text('language'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now).notNull(),
  },
  (t) => [
    index('visit_log_created_at_idx').on(t.createdAt),
    index('visit_log_ip_idx').on(t.ip),
    index('visit_log_country_idx').on(t.country),
  ],
);

// loginLog: satu baris per login berhasil (sesi dibuat).
export const loginLog = sqliteTable(
  'login_log',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    ip: text('ip'),
    userAgent: text('user_agent'),
    /** 'email' | id provider (mis. 'google') | 'impersonation' | 'switch'. */
    method: text('method'),
    country: text('country'),
    region: text('region'),
    city: text('city'),
    browser: text('browser'),
    browserVersion: text('browser_version'),
    os: text('os'),
    osVersion: text('os_version'),
    deviceType: text('device_type'),
    language: text('language'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now).notNull(),
  },
  (t) => [
    index('login_log_user_id_idx').on(t.userId),
    index('login_log_created_at_idx').on(t.createdAt),
  ],
);

// rateLimitLog: satu baris per permintaan yang ditolak rate limit.
export const rateLimitLog = sqliteTable(
  'rate_limit_log',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    ip: text('ip'),
    path: text('path').notNull(),
    method: text('method'),
    userAgent: text('user_agent'),
    country: text('country'),
    region: text('region'),
    city: text('city'),
    browser: text('browser'),
    browserVersion: text('browser_version'),
    os: text('os'),
    osVersion: text('os_version'),
    deviceType: text('device_type'),
    language: text('language'),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now).notNull(),
  },
  (t) => [
    index('rate_limit_log_created_at_idx').on(t.createdAt),
    index('rate_limit_log_ip_idx').on(t.ip),
  ],
);

// auditLog: satu baris per tindakan berhak istimewa. Data aktor disalin supaya
// baris tetap bermakna bila akun dihapus.
export const auditLog = sqliteTable(
  'audit_log',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email'),
    /** Kata kerja bertitik, mis. 'user.role.set', 'izin.tambah'. */
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id'),
    summary: text('summary').notNull(),
    meta: text('meta', { mode: 'json' }),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now).notNull(),
  },
  (t) => [
    index('audit_log_created_at_idx').on(t.createdAt),
    index('audit_log_actor_id_idx').on(t.actorId),
    index('audit_log_action_idx').on(t.action),
  ],
);
