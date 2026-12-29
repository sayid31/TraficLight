import { z } from 'zod';
import { invalidProxyEntries, splitProxyList } from './middleware/trusted-proxy';

/** Reverse proxies whose X-Forwarded-For is honoured (IPs/CIDRs). Empty = trust none. */
export const TrustedProxiesSchema = z
  .string()
  .default('')
  .transform(splitProxyList)
  .superRefine((entries, ctx) => {
    for (const bad of invalidProxyEntries(entries)) {
      ctx.addIssue({ code: 'custom', message: `Bukan IP/CIDR yang valid: "${bad}"` });
    }
  });

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  // Interface to bind. 0.0.0.0 = all (default); 127.0.0.1 keeps the port off the
  // network, which is what you want behind a reverse proxy on the same host.
  HOST: z.string().min(1).default('0.0.0.0'),
  APP_URL: z.string().url().default('http://localhost:3000'),
  // Berkas SQLite (relatif ke folder kerja). Tes memakai berkas sementara (tests/preload.ts).
  DATABASE_FILE: z.string().min(1).default('storage/app.db'),
  BETTER_AUTH_SECRET: z.string().min(1),
  BETTER_AUTH_URL: z.string().url().default('http://localhost:3000'),
  // Google OAuth (optional — social login is enabled only when both are set).
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  // Comma-separated emails granted super-admin (env is the source of truth).
  SUPER_ADMIN_EMAILS: z.string().optional(),
  // MCP debug server — if not set, /api/mcp returns 503.
  // Generate: openssl rand -hex 32
  MCP_ADMIN_TOKEN: z.string().min(32).optional(),
  // API rate limit per client IP (sliding window). Auth + MCP routes are excluded.
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  TRUSTED_PROXIES: TrustedProxiesSchema,
});

// `KEY=` in .env arrives as "", which `.optional()` would reject — treat it as unset.
const parsed = EnvSchema.safeParse(
  Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== '')),
);

if (!parsed.success) {
  console.error('\u274c Invalid environment variables:');
  console.error(z.treeifyError(parsed.error));
  throw new Error('Invalid environment variables');
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
/** Address to print on boot: 0.0.0.0 means "all interfaces" and isn't reachable as a URL. */
export const listenUrl = `http://${env.HOST === '0.0.0.0' ? 'localhost' : env.HOST}:${env.PORT}`;
export const hasGoogleAuth = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

/** Normalized set of super-admin emails (lowercased, de-duped, blanks dropped). */
export const superAdminEmails: ReadonlySet<string> = new Set(
  (env.SUPER_ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
);
