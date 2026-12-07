import { redirect } from 'react-router';
import { auth } from './auth';
import { isBanActive } from './ban';
import { emailDiizinkan } from './izin';
import { homeFor, ROLES, type Role } from './permissions';
import { resolveUserRole } from './roles';

/**
 * Layout guard for strict per-role areas. Enforces an authenticated session and
 * that the resolved role matches the area. A logged-in user hitting the wrong
 * area is bounced to their own home (see homeFor); anonymous users go to /login.
 * Returns the session user + resolved role for the area to render.
 */
export async function requireRole(request: Request, required: Role) {
  return requireAnyRole(request, [required]);
}

/**
 * Like requireRole but accepts any role in `allowed`. Used where a higher role
 * is a superset of a lower one — e.g. super-admin may enter the admin area.
 */
export async function requireAnyRole(request: Request, allowed: readonly Role[]) {
  const actor = await resolveActor(request);
  if (!actor) throw redirect(signedOutTarget(request));
  if (!allowed.includes(actor.role)) throw redirect(homeFor(actor.role));
  return actor;
}

/** Any signed-in role — the guard for every /app page loader (loaders run in parallel with the layout's). */
export async function requireUser(request: Request) {
  return requireAnyRole(request, Object.values(ROLES));
}

const SESSION_COOKIE = /(^|;\s*)(__Secure-)?better-auth\.session_token=/;
/** A session cookie was sent but no session came back: expired, revoked, or the account is gone. */
export function hadSessionCookie(request: Request): boolean {
  return SESSION_COOKIE.test(request.headers.get('cookie') ?? '');
}

const bannedRequests = new WeakMap<Request, SessionUser>();
/** The banned session user behind a request that resolveActor rejected, if any. */
export function getBannedUser(request: Request): SessionUser | null {
  return bannedRequests.get(request) ?? null;
}

/**
 * Where an unauthenticated page request goes: banned users to /banned, users
 * whose session just vanished to /login with a notice, everyone else to /login.
 */
export function signedOutTarget(request: Request): string {
  if (getBannedUser(request)) return '/banned';
  if (getDitolakIzin(request)) return '/tidak-diizinkan';
  return hadSessionCookie(request) ? '/login?notice=session' : '/login';
}

const ditolakIzin = new WeakMap<Request, SessionUser>();
/** Pengguna bersesi yang ditolak resolveActor karena email tidak (lagi) ada di daftar izin. */
export function getDitolakIzin(request: Request): SessionUser | null {
  return ditolakIzin.get(request) ?? null;
}

type SessionUser = (typeof auth)['$Infer']['Session']['user'];
/** `isDemo`: a temporary anonymous demo visitor (see server/demo). */
export type Actor = { user: SessionUser; role: Role; viaApiKey: boolean; isDemo: boolean };

/**
 * Who is calling: an API-key identity (set by the api-key plugin, scope
 * already enforced) or the cookie session. Null when anonymous.
 */
export async function resolveActor(request: Request): Promise<Actor | null> {
  // Jalur API key dimatikan di produk ini (plugin tidak dipasang); hanya sesi cookie.
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return null;
  // Better Auth hanya memblokir sesi *baru* untuk user yang diban; sesi lama ditolak di sini.
  if (isBanActive(session.user as SessionUser & { banned?: boolean | null })) {
    bannedRequests.set(request, session.user);
    return null;
  }
  // Akun anonymous (demo) ditutup: tolak walau ada di basis data.
  if ((session.user as { isAnonymous?: boolean | null }).isAnonymous) return null;
  // Izin dicek ulang di setiap permintaan: akun yang izinnya dicabut langsung ditolak.
  if (!(await emailDiizinkan(session.user.email))) {
    ditolakIzin.set(request, session.user);
    return null;
  }
  return {
    user: session.user,
    role: await resolveUserRole(session.user),
    viaApiKey: false,
    isDemo: false,
  };
}

/**
 * Post-auth resolver used by /go: send an authenticated user to their role's
 * home. Role is unknown at OAuth callback time, so login funnels through here.
 */
export async function redirectToHome(request: Request): Promise<never> {
  const actor = await resolveActor(request);
  if (!actor) throw redirect(signedOutTarget(request));
  throw redirect(homeFor(actor.role));
}

/**
 * Guard for the login page: a caller who already has a live session is sent to
 * their role's home instead of being offered a second sign-in. Returns normally
 * for anonymous callers so the page can render.
 */
export async function redirectIfSignedIn(request: Request): Promise<void> {
  const actor = await resolveActor(request);
  if (actor) throw redirect(homeFor(actor.role));
}
