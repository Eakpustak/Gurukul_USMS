import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  ORIGIN,
  PASSWORD,
  type TestApp,
} from './helpers.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const refresh = (cookie: string, origin: string | null = ORIGIN) =>
  t.app.inject({
    method: 'POST',
    url: '/api/v1/auth/refresh',
    headers: origin ? { origin } : {},
    cookies: { usms_rt: cookie },
  });

describe('core.auth', () => {
  it('signs in, sets an httpOnly refresh cookie, and returns the user', async () => {
    const u = await createUser(t.db, 'principal');
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: u.email.toUpperCase(), password: PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ id: u.id, roles: ['principal'] });
    const cookie = res.cookies.find((c) => c.name === 'usms_rt')!;
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.path).toBe('/api/v1/auth');
    expect(cookie.sameSite).toBe('Lax');
  });

  it('rejects bad passwords with a generic problem+json message', async () => {
    const u = await createUser(t.db, 'teacher');
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: u.email, password: 'nope-nope-nope' },
    });
    expect(res.statusCode).toBe(401);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.json()).toMatchObject({
      code: 'UNAUTHENTICATED',
      detail: 'Email or password is incorrect.',
    });
    const unknown = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'ghost@test.local', password: 'whatever-123' },
    });
    expect(unknown.json().detail).toBe(res.json().detail);
  });

  it('locks the account after 5 failures, even for the right password', async () => {
    const u = await createUser(t.db, 'teacher');
    for (let i = 0; i < 5; i++) {
      await t.app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email: u.email, password: 'wrong-password' },
      });
    }
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: u.email, password: PASSWORD },
    });
    expect(res.statusCode).toBe(401);
    const row = await t.db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(row.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
  });

  it('validates the body', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'not-an-email' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('VALIDATION_ERROR');
    expect(res.json().errors.length).toBeGreaterThan(0);
  });

  it('rotates refresh tokens and detects reuse', async () => {
    const u = await createUser(t.db, 'teacher');
    const first = await login(t.app, u.email);
    const r1 = await refresh(first.refresh);
    expect(r1.statusCode).toBe(200);
    const second = r1.cookies.find((c) => c.name === 'usms_rt')!.value;
    expect(second).not.toBe(first.refresh);

    // Pretend the old token is replayed after the grace window → family revoked.
    await t.db.session.updateMany({
      where: { userId: u.id, rotatedAt: { not: null } },
      data: { rotatedAt: new Date(Date.now() - 60_000) },
    });
    expect((await refresh(first.refresh)).statusCode).toBe(401);
    expect((await refresh(second)).statusCode).toBe(401);
    const me = await t.app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: bearer(r1.json().accessToken),
    });
    expect(me.statusCode).toBe(401);
  });

  it('requires an allowed Origin on cookie endpoints (CSRF)', async () => {
    const u = await createUser(t.db, 'teacher');
    const { refresh: rt } = await login(t.app, u.email);
    expect((await refresh(rt, null)).statusCode).toBe(403);
    expect((await refresh(rt, 'https://evil.example')).statusCode).toBe(403);
  });

  it('logout revokes the session and audits it', async () => {
    const u = await createUser(t.db, 'teacher');
    const s = await login(t.app, u.email);
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { origin: ORIGIN, ...bearer(s.token) },
      cookies: { usms_rt: s.refresh },
    });
    expect(res.statusCode).toBe(200);
    expect(
      (await t.app.inject({ method: 'GET', url: '/api/v1/me', headers: bearer(s.token) }))
        .statusCode,
    ).toBe(401);
    const audits = await t.db.auditLog.findMany({
      where: { actorId: u.id },
      orderBy: { at: 'asc' },
    });
    expect(audits.map((a) => a.action)).toEqual(['auth.login', 'auth.logout']);
  });

  it('GET /me requires a token; PATCH /me saves the theme', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/api/v1/me' })).statusCode).toBe(401);
    const u = await createUser(t.db, 'teacher');
    const s = await login(t.app, u.email);
    const res = await t.app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: bearer(s.token),
      payload: { theme: 'light' },
    });
    expect(res.json().theme).toBe('light');
  });
});

describe('CORS', () => {
  // A web app on an allowed origin (CORS_ORIGINS) must be able to save, not only read.
  it.each(['PUT', 'PATCH', 'DELETE'])('preflight allows %s from an allowed origin', async (m) => {
    const res = await t.app.inject({
      method: 'OPTIONS',
      url: '/api/v1/attendance/sections/x/2026-11-30',
      headers: {
        origin: ORIGIN,
        'access-control-request-method': m,
        'access-control-request-headers': 'authorization,content-type',
      },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(String(res.headers['access-control-allow-methods']).split(/,\s*/)).toContain(m);
  });
});
