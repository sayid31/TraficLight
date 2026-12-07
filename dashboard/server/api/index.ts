import { Elysia } from 'elysia';
import { apiErrorPlugin, notFoundResponse } from '../api-error';
import { auth } from '../auth';
import { maintenancePlugin } from '../middleware/maintenance';
import { rateLimitPlugin } from '../middleware/rate-limiter';
import { applyRateLimitSettings } from '../settings';
import { appApi } from './app';
import { versionApi } from './version';

// Fitur yang DIMATIKAN di produk ini (kodenya tetap ada, hanya tidak didaftarkan; lihat dashboard/README.md):
// apiKeyPlugin + rollup, demoRestrictPlugin, mcpPlugin, adminApi, analyticsApi, auditApi, apiKeysUsageApi,
// apiKeysApi, sessionsApi, fileHealthApi, logsApi, settingsApi, settingsOpsApi, opsApi, meApiKeysApi, meApi,
// demoApi, storageFilesApi, postsApi, openapiApi, dan scheduler retensi/rollup/pembersihan demo.

/**
 * Resolve the current Better Auth session from request headers.
 * Returns null when unauthenticated.
 */
async function getSession(headers: Headers) {
  return auth.api.getSession({ headers });
}

// Muat override rate limit tersimpan sekali per proses (bawaan env sampai itu).
void applyRateLimitSettings();

const AUTH_BASE = '/api/auth';
/**
 * Jalur auth yang ditutup di server: login anonymous/demo dan login/daftar email+password
 * (produk ini Google saja). Better Auth sendiri juga menolak email+password (enabled: false).
 */
const BLOCKED_AUTH_PATHS = [
  `${AUTH_BASE}/sign-in/anonymous`,
  `${AUTH_BASE}/sign-in/email`,
  `${AUTH_BASE}/sign-up/email`,
];

function isAuthPath(pathname: string): boolean {
  if (!pathname.startsWith(AUTH_BASE)) return false;
  let p = pathname.toLowerCase();
  try {
    p = decodeURIComponent(p).replace(/\/{2,}/g, '/');
  } catch {
    return false;
  }
  return !BLOCKED_AUTH_PATHS.some((b) => p.startsWith(b));
}

/**
 * Main Elysia API, di bawah `/api`. Better Auth memegang `/api/auth/*`.
 * Urutan hook adalah kontrak: apiErrorPlugin -> rateLimitPlugin -> maintenancePlugin -> mount auth -> router.
 */
export const api = new Elysia({ prefix: '/api' })
  .use(apiErrorPlugin())
  .use(rateLimitPlugin())
  .use(maintenancePlugin())
  // Mount = fallback untuk semua /api yang tak cocok; selain jalur auth yang sah, balas 404 JSON seragam.
  .mount((request) =>
    isAuthPath(new URL(request.url).pathname) ? auth.handler(request) : notFoundResponse(request),
  )
  // Endpoint produk (/api/app/*, semua peran yang sudah masuk).
  .use(appApi)
  // Turunkan sesi untuk handler di bawahnya.
  .derive(async ({ request }) => {
    const s = await getSession(request.headers);
    return { user: s?.user ?? null, session: s?.session ?? null };
  })
  // Identitas build (nama/versi) - publik, juga untuk probe uptime.
  .use(versionApi)
  .get('/hello', () => ({
    message: 'Hello from Elysia + Bun ⚡',
    time: new Date().toISOString(),
  }))
  .get('/me', ({ user }) => ({ user }));

export type Api = typeof api;
