/**
 * Tests for the per-role layout guards (server/guard.ts). requireRole /
 * requireAnyRole must: bounce anonymous requests to /login, bounce a logged-in
 * user in the wrong area to their own home (homeFor), and return {user, role}
 * when the role is allowed. Session + resolved role are mocked so each case is
 * deterministic; redirectToHome is already covered by auth-flow.test.ts.
 */
import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';

type SessionUser = {
  id: string;
  email: string;
  banned?: boolean;
  banExpires?: Date | null;
  isAnonymous?: boolean;
  createdAt?: Date;
} | null;
const ctx: { user: SessionUser; role: string } = { user: null, role: 'user' };

// spyOn (not mock.module) so every override is reverted in afterAll. bun's
// mock.module swaps a module process-wide with no restore path, so mocking
// `./auth` would leave auth-flow.test.ts mounting an undefined auth.handler,
// and mocking `./roles` would clobber the real resolveUserRole that
// roles.test.ts exercises. Spies are scoped to this file.
import { auth } from '../server/auth';
import * as izinMod from '../server/izin';
import * as rolesMod from '../server/roles';

const sessionSpy = spyOn(auth.api, 'getSession').mockImplementation((async () =>
  ctx.user ? { user: ctx.user } : null) as unknown as typeof auth.api.getSession);
const izinCtx = { diizinkan: true };
const izinSpy = spyOn(izinMod, 'emailDiizinkan').mockImplementation(async () => izinCtx.diizinkan);
const roleSpy = spyOn(rolesMod, 'resolveUserRole').mockImplementation(
  async () => ctx.role as 'user',
);

import {
  redirectIfSignedIn,
  requireAnyRole,
  requireRole,
  requireUser,
  resolveActor,
} from '../server/guard';
import { ROLES } from '../server/permissions';

afterAll(() => {
  sessionSpy.mockRestore();
  roleSpy.mockRestore();
  izinSpy.mockRestore();
});

const request = (headers?: Record<string, string>) =>
  new Request('http://localhost/whatever', { headers });

/** Invoke `fn` and return the redirect Response it throws, or null if it returned. */
async function catchRedirect(fn: () => Promise<unknown>): Promise<Response | null> {
  try {
    await fn();
    return null;
  } catch (thrown) {
    if (thrown instanceof Response) return thrown;
    throw thrown;
  }
}

beforeEach(() => {
  ctx.user = null;
  ctx.role = 'user';
  izinCtx.diizinkan = true;
});

describe('requireRole', () => {
  test('anonymous → redirect to /login', async () => {
    ctx.user = null;
    const res = await catchRedirect(() => requireRole(request(), ROLES.ADMIN));
    expect(res?.status).toBe(302);
    expect(res?.headers.get('Location')).toBe('/login');
  });

  test('stale session cookie without a session → /login with a notice', async () => {
    ctx.user = null;
    const res = await catchRedirect(() =>
      requireRole(request({ cookie: 'better-auth.session_token=abc; other=1' }), ROLES.USER),
    );
    expect(res?.headers.get('Location')).toBe('/login?notice=session');
  });

  test('banned user with a live session → /banned; expired ban passes', async () => {
    ctx.user = { id: 'b1', email: 'b1@test.local', banned: true, banExpires: null };
    ctx.role = ROLES.USER;
    const res = await catchRedirect(() => requireRole(request(), ROLES.USER));
    expect(res?.headers.get('Location')).toBe('/banned');
    ctx.user = {
      id: 'b2',
      email: 'b2@test.local',
      banned: true,
      banExpires: new Date(Date.now() - 1),
    };
    const ok = await catchRedirect(() => requireRole(request(), ROLES.USER));
    expect(ok).toBeNull();
  });

  test('wrong role → redirect to the caller’s own home', async () => {
    ctx.user = { id: 'u1', email: 'u1@test.local' };
    ctx.role = ROLES.USER; // a user hitting an admin-only area
    const res = await catchRedirect(() => requireRole(request(), ROLES.ADMIN));
    expect(res?.status).toBe(302);
    expect(res?.headers.get('Location')).toBe('/app');
  });

  test('matching role → returns user and role', async () => {
    ctx.user = { id: 'u2', email: 'u2@test.local' };
    ctx.role = ROLES.ADMIN;
    const out = (await requireRole(request(), ROLES.ADMIN)) as {
      user: { id: string };
      role: string;
    };
    expect(out.user.id).toBe('u2');
    expect(out.role).toBe(ROLES.ADMIN);
  });
});

describe('requireAnyRole', () => {
  test('super-admin is allowed into an area that lists admin + super-admin', async () => {
    ctx.user = { id: 'u3', email: 'u3@test.local' };
    ctx.role = ROLES.SUPER_ADMIN;
    const out = (await requireAnyRole(request(), [ROLES.ADMIN, ROLES.SUPER_ADMIN])) as {
      role: string;
    };
    expect(out.role).toBe(ROLES.SUPER_ADMIN);
  });

  test('role outside the allowed set → redirect home', async () => {
    ctx.user = { id: 'u4', email: 'u4@test.local' };
    ctx.role = ROLES.ADMIN;
    const res = await catchRedirect(() => requireAnyRole(request(), [ROLES.SUPER_ADMIN]));
    expect(res?.status).toBe(302);
    expect(res?.headers.get('Location')).toBe('/app');
  });
});

describe('resolveActor — akun anonymous dan daftar izin', () => {
  test('akun anonymous (demo) selalu ditolak, baru atau lama', async () => {
    ctx.user = { id: 'd1', email: 'd1@test.local', isAnonymous: true, createdAt: new Date() };
    expect(await resolveActor(request())).toBeNull();
  });

  test('email dicabut dari daftar izin: ditolak dan diarahkan ke /tidak-diizinkan', async () => {
    ctx.user = { id: 'x1', email: 'x1@test.local' };
    izinCtx.diizinkan = false;
    const req = request();
    expect(await resolveActor(req)).toBeNull();
    const res = await catchRedirect(() => requireUser(req));
    expect(res?.status).toBe(302);
    expect(res?.headers.get('Location')).toBe('/tidak-diizinkan');
  });

  test('email diizinkan: lolos dan bukan demo', async () => {
    ctx.user = { id: 'u6', email: 'u6@test.local' };
    const actor = await resolveActor(request());
    expect(actor?.user.id).toBe('u6');
    expect(actor?.isDemo).toBe(false);
  });
});

describe('redirectIfSignedIn', () => {
  test('anonymous → returns so the login page renders', async () => {
    ctx.user = null;
    expect(await catchRedirect(() => redirectIfSignedIn(request()))).toBeNull();
  });

  test('live session → bounced to that role’s home instead of logging in again', async () => {
    ctx.user = { id: 'l1', email: 'l1@test.local' };
    for (const [role, home] of [
      [ROLES.USER, '/app'],
      [ROLES.ADMIN, '/app'],
      [ROLES.SUPER_ADMIN, '/app'],
    ] as const) {
      ctx.role = role;
      const res = await catchRedirect(() => redirectIfSignedIn(request()));
      expect({ role, to: res?.headers.get('Location') }).toEqual({ role, to: home });
    }
  });

  test('banned session → login still renders (ban notice lives at /banned)', async () => {
    ctx.user = { id: 'l2', email: 'l2@test.local', banned: true, banExpires: null };
    expect(await catchRedirect(() => redirectIfSignedIn(request()))).toBeNull();
  });
});

describe('requireUser', () => {
  test('anonymous → /login; every role passes', async () => {
    const res = await catchRedirect(() => requireUser(request()));
    expect(res?.headers.get('Location')).toBe('/login');
    ctx.user = { id: 'u5', email: 'u5@test.local' };
    for (const role of Object.values(ROLES)) {
      ctx.role = role;
      const out = (await requireUser(request())) as { role: string };
      expect(out.role).toBe(role);
    }
  });
});
