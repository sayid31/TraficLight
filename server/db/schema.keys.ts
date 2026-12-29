// API key (DIMATIKAN di produk ini; tabel dibiarkan supaya bisa dihidupkan lagi) dan log pemakaian.
// Versi PostgreSQL asli ada di server/db/arsip-pg/.
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { user } from './schema.auth';

// Kolom wajib plugin @better-auth/api-key (model "apikey"); jangan ganti nama.
export const apikey = sqliteTable(
  'apikey',
  {
    id: text('id').primaryKey(),
    configId: text('config_id').default('default').notNull(),
    name: text('name'),
    start: text('start'),
    prefix: text('prefix'),
    key: text('key').notNull(),
    referenceId: text('reference_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    refillInterval: integer('refill_interval'),
    refillAmount: integer('refill_amount'),
    lastRefillAt: integer('last_refill_at', { mode: 'timestamp_ms' }),
    enabled: integer('enabled', { mode: 'boolean' }).default(true),
    rateLimitEnabled: integer('rate_limit_enabled', { mode: 'boolean' }).default(true),
    rateLimitTimeWindow: integer('rate_limit_time_window').default(86_400_000),
    rateLimitMax: integer('rate_limit_max').default(10),
    requestCount: integer('request_count').default(0),
    remaining: integer('remaining'),
    lastRequest: integer('last_request', { mode: 'timestamp_ms' }),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    /** String JSON: { scope: string[] }. */
    permissions: text('permissions'),
    metadata: text('metadata'),
    rotatedFromId: text('rotated_from_id'),
    /** IP/CIDR (satu per baris) yang boleh memakai key; NULL = bebas. */
    allowedIps: text('allowed_ips'),
    note: text('note'),
    lastIp: text('last_ip'),
    lastCountry: text('last_country'),
    revokedAt: integer('revoked_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    index('apikey_reference_id_idx').on(t.referenceId),
    index('apikey_key_idx').on(t.key),
    index('apikey_expires_at_idx').on(t.expiresAt),
  ],
);

// Satu baris per permintaan API key terautentikasi.
export const apiKeyUsage = sqliteTable(
  'api_key_usage',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    keyId: text('key_id')
      .notNull()
      .references(() => apikey.id, { onDelete: 'cascade' }),
    method: text('method').notNull(),
    path: text('path').notNull(),
    status: integer('status').notNull(),
    ip: text('ip'),
    country: text('country'),
    userAgent: text('user_agent'),
    durationMs: integer('duration_ms'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (t) => [
    index('api_key_usage_key_id_created_at_idx').on(t.keyId, t.createdAt),
    index('api_key_usage_created_at_idx').on(t.createdAt),
  ],
);

// Rekap harian api_key_usage per key + endpoint.
export const apiKeyUsageDaily = sqliteTable(
  'api_key_usage_daily',
  {
    keyId: text('key_id')
      .notNull()
      .references(() => apikey.id, { onDelete: 'cascade' }),
    /** Hari kalender (UTC) sebagai YYYY-MM-DD. */
    day: text('day').notNull(),
    method: text('method').notNull(),
    path: text('path').notNull(),
    count: integer('count').notNull().default(0),
    errors: integer('errors').notNull().default(0),
    durationSumMs: integer('duration_sum_ms').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.keyId, t.day, t.method, t.path] }),
    index('api_key_usage_daily_key_id_day_idx').on(t.keyId, t.day),
    index('api_key_usage_daily_day_idx').on(t.day),
  ],
);
