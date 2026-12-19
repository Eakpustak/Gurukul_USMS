import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PlatformSchoolCreateSchema } from '@usms/shared';
import { provisionSchool } from '../src/provision.js';
import { upsertOperator } from '../src/platform-admin/service.js';
import { tenant } from '../src/platform/tenant.js';
import { stepAt, totpCode } from '../src/platform/auth/totp.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  ORIGIN,
  PASSWORD,
  TEST_SCHOOL,
  type TestApp,
} from './helpers.js';

/** Android app, backend step 1 (ADR-030): finding a school, sign-in without cookies, versions. */
let t: TestApp;
let schoolB: string;
const APP = 'https://localhost';
const OTHER = 'mobile-other';
const newToken = () => randomBytes(32).toString('base64url');

const post = (url: string, payload: object, school: string | null = TEST_SCHOOL, headers = {}) =>
  t.app.inject({
    method: 'POST',
    url: `/api/v1${url}`,
    payload,
    headers: { origin: APP, ...(school ? { 'x-school': school } : {}), ...headers },
  });
const signIn = async (email: string, school = TEST_SCHOOL, extra = {}) => {
  const res = await post('/auth/mobile/login', { email, password: PASSWORD, ...extra }, school);
  expect(res.statusCode, res.body).toBe(200);
  return res;
};
const refresh = (refreshToken: string, nextToken = newToken(), school = TEST_SCHOOL) =>
  post('/auth/mobile/refresh', { refreshToken, nextToken }, school);
const me = (token: string, school = TEST_SCHOOL) =>
  t.app.inject({
    method: 'GET',
    url: '/api/v1/me',
    headers: { origin: APP, 'x-school': school, ...bearer(token) },
  });

beforeAll(async () => {
  t = await createTestApp();
  schoolB = await provisionSchool(t.db, t.ctx.registry, { slug: OTHER, name: 'Other School' });
  await t.ctx.registry.reload();
  t.ctx.schools.invalidate();
});
afterAll(async () => {
  await t?.db.platformAppVersion.deleteMany();
  await t?.close();
});

describe('finding a school by its code', () => {
  it('gives only what a sign-in page shows', async () => {
    const res = await post('/mobile/schools/resolve', { code: ` ${OTHER.toUpperCase()} ` }, null);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      slug: OTHER,
      name: 'Other School',
      logoUrl: null,
      colours: null,
      lightShade: 'soft',
    });
  });

  it('shows that school’s logo, which the app may load from its own origin', async () => {
    const admin = (
      await login(t.app, (await createUser(t.db, 'super_admin', schoolB)).email, PASSWORD, OTHER)
    ).token;
    const file =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const put = await t.app.inject({
      method: 'PUT',
      url: '/api/v1/settings/logo',
      headers: bearer(admin),
      payload: { fileName: 'logo.png', file },
    });
    expect(put.statusCode, put.body).toBe(200);
    const found = (await post('/mobile/schools/resolve', { code: OTHER }, null)).json();
    const img = await t.app.inject({ method: 'GET', url: found.logoUrl, headers: { origin: APP } });
    expect(img.statusCode).toBe(200);
    expect(img.headers['cross-origin-resource-policy']).toBe('cross-origin');
  });

  it('answers the same for an unknown and a paused school', async () => {
    const ask = async (code: string) => {
      const res = await post('/mobile/schools/resolve', { code }, null);
      const { requestId: _, ...body } = res.json();
      return { status: res.statusCode, body };
    };
    const unknown = await ask('no-such-school');
    expect(unknown.status).toBe(404);
    await t.db.school.update({ where: { id: schoolB }, data: { status: 'suspended' } });
    t.ctx.schools.invalidate();
    const paused = await ask(OTHER);
    await t.db.school.update({ where: { id: schoolB }, data: { status: 'active' } });
    t.ctx.schools.invalidate();
    expect(paused).toEqual(unknown);
  });

  it('refuses anything that isn’t a code, such as a web address from a QR', async () => {
    for (const code of ['https://evil.example', 'a/b', '../x', '', 'x'.repeat(60)])
      expect((await post('/mobile/schools/resolve', { code }, null)).statusCode, code).toBe(400);
  });

  it('keeps names like "api" for the installation', () => {
    const body = { name: 'A School', adminName: 'An Admin', adminEmail: 'a@b.in' };
    expect(PlatformSchoolCreateSchema.safeParse({ ...body, slug: 'api' }).success).toBe(false);
    expect(PlatformSchoolCreateSchema.safeParse({ ...body, slug: 'dps-ranchi' }).success).toBe(
      true,
    );
  });
});

describe('app sign-in', () => {
  it('returns the tokens in the body and sets no cookie', async () => {
    const u = await createUser(t.db, 'teacher');
    const res = await signIn(u.email);
    const body = res.json();
    expect(res.cookies).toHaveLength(0);
    expect(body.user).toMatchObject({ id: u.id, roles: ['teacher'] });
    expect(body.refreshToken).toHaveLength(43);
    expect((await me(body.accessToken)).statusCode).toBe(200);
    const s = await t.db.session.findFirstOrThrow({ where: { userId: u.id } });
    expect(s.client).toBe('android');
    expect(s.refreshHash).not.toContain(body.refreshToken);
    const log = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'auth.login', actorId: u.id },
    });
    expect(log.after).toEqual({ client: 'android' });
    expect(JSON.stringify(log)).not.toContain(body.refreshToken);
  });

  it('needs a school, the right one, and the right password', async () => {
    const u = await createUser(t.db, 'teacher');
    const creds = { email: u.email, password: PASSWORD };
    expect((await post('/auth/mobile/login', creds, null)).statusCode).toBe(400);
    const wrongSchool = await post('/auth/mobile/login', creds, OTHER);
    const noSchool = await post('/auth/mobile/login', creds, 'no-such-school');
    const wrongPassword = await post('/auth/mobile/login', { ...creds, password: 'nope-nope-1' });
    for (const r of [wrongSchool, noSchool, wrongPassword]) {
      expect(r.statusCode).toBe(401);
      expect(r.json().detail).toBe('Email or password is incorrect.');
    }
  });

  it('locks after five misses, shared with the website', async () => {
    const u = await createUser(t.db, 'teacher');
    for (let i = 0; i < 5; i++)
      await post('/auth/mobile/login', { email: u.email, password: 'wrong-password' });
    const right = { email: u.email, password: PASSWORD };
    expect((await post('/auth/mobile/login', right)).statusCode).toBe(401);
    expect((await post('/auth/login', right)).statusCode).toBe(401);
  });

  it('asks for the authenticator code before giving any token', async () => {
    const u = await createUser(t.db, 'principal');
    const { accessToken } = (await signIn(u.email)).json();
    const setup = await post('/me/two-step/setup', {}, TEST_SCHOOL, bearer(accessToken));
    const { secret } = setup.json();
    const now = stepAt(Date.now());
    const on = await post(
      '/me/two-step/enable',
      { code: totpCode(secret, now) },
      TEST_SCHOOL,
      bearer(accessToken),
    );
    expect(on.statusCode, on.body).toBe(200);
    const half = (await signIn(u.email)).json();
    expect(half).toEqual({ twoStepNeeded: true, challenge: expect.any(String) });
    expect((await me(half.challenge)).statusCode).toBe(401);
    const finish = (code: string, school = TEST_SCHOOL) =>
      post('/auth/mobile/two-step', { challenge: half.challenge, code }, school);
    const [recovery] = on.json().recoveryCodes;
    expect((await finish(recovery, OTHER)).statusCode).toBe(401);
    const done = await finish(recovery);
    expect(done.statusCode, done.body).toBe(200);
    expect(done.json().refreshToken).toHaveLength(43);
    expect((await finish(recovery)).statusCode).toBe(401);
  });

  it('reports a new phone once, and knows it again by its device token', async () => {
    const u = await createUser(t.db, 'teacher');
    await login(t.app, u.email);
    const { deviceToken } = (await signIn(u.email)).json();
    const again = (await signIn(u.email, TEST_SCHOOL, { deviceToken })).json();
    expect(again.deviceToken).toBe(deviceToken);
    const alerts = await t.db.auditLog.count({
      where: { action: 'auth.new-device', actorId: u.id },
    });
    expect(alerts).toBe(1);
  });
});

describe('app sessions', () => {
  const age = (userId: string) =>
    t.db.session.updateMany({
      where: { userId, rotatedAt: { not: null } },
      data: { rotatedAt: new Date(Date.now() - 60_000) },
    });

  it('swaps the refresh token, and repeats the answer when it was lost', async () => {
    const u = await createUser(t.db, 'teacher');
    const first = (await signIn(u.email)).json();
    const next = newToken();
    expect((await refresh(first.refreshToken, next)).statusCode).toBe(200);
    // The answer never arrived; a minute later the app asks again with the same pair.
    await age(u.id);
    const again = await refresh(first.refreshToken, next);
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json().refreshToken).toBe(next);
    expect((await me(again.json().accessToken)).statusCode).toBe(200);
    expect(await t.db.session.count({ where: { userId: u.id } })).toBe(2);
    expect((await refresh(next)).statusCode).toBe(200);
  });

  it('an old token with another next token is theft: the whole sign-in ends', async () => {
    const u = await createUser(t.db, 'teacher');
    const first = (await signIn(u.email)).json();
    const second = (await refresh(first.refreshToken)).json();
    await age(u.id);
    expect((await refresh(first.refreshToken)).statusCode).toBe(401);
    expect((await refresh(second.refreshToken)).statusCode).toBe(401);
    expect((await me(second.accessToken)).statusCode).toBe(401);
  });

  it('repeating doesn’t work once the next token has been used or ended', async () => {
    const u = await createUser(t.db, 'teacher');
    const first = (await signIn(u.email)).json();
    const next = newToken();
    await refresh(first.refreshToken, next);
    const third = (await refresh(next)).json();
    await age(u.id);
    expect((await refresh(first.refreshToken, next)).statusCode).toBe(401);
    expect((await refresh(third.refreshToken)).statusCode).toBe(401);
  });

  it('can’t take over a token that is already in use', async () => {
    const a = (await signIn((await createUser(t.db, 'teacher')).email)).json();
    const b = (await signIn((await createUser(t.db, 'teacher')).email)).json();
    expect((await refresh(a.refreshToken, b.refreshToken)).statusCode).toBe(401);
    expect((await refresh(b.refreshToken)).statusCode).toBe(200);
  });

  it('belongs to one school', async () => {
    const a = (await signIn((await createUser(t.db, 'teacher')).email)).json();
    const b = (await signIn((await createUser(t.db, 'teacher', schoolB)).email, OTHER)).json();
    expect((await refresh(a.refreshToken, newToken(), OTHER)).statusCode).toBe(401);
    expect((await refresh(b.refreshToken)).statusCode).toBe(401);
    expect((await me(a.accessToken, OTHER)).statusCode).toBe(401);
    expect((await me(b.accessToken)).statusCode).toBe(401);
    // Being refused elsewhere ended neither of them.
    expect((await refresh(a.refreshToken)).statusCode).toBe(200);
    expect((await refresh(b.refreshToken, newToken(), OTHER)).statusCode).toBe(200);
  });

  it('web cookies and app tokens are never interchangeable', async () => {
    const u = await createUser(t.db, 'teacher');
    const app = (await signIn(u.email)).json();
    const web = await login(t.app, u.email);
    const asCookie = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { origin: ORIGIN },
      cookies: { usms_rt: app.refreshToken },
    });
    expect(asCookie.statusCode).toBe(401);
    expect((await refresh(web.refresh)).statusCode).toBe(401);
    await post('/auth/mobile/logout', { refreshToken: web.refresh });
    expect((await me(web.token)).statusCode).toBe(200);
  });

  it('signs out this phone only', async () => {
    const u = await createUser(t.db, 'teacher');
    const app = (await signIn(u.email)).json();
    const web = await login(t.app, u.email);
    const out = await post('/auth/mobile/logout', { refreshToken: app.refreshToken });
    expect(out.statusCode).toBe(200);
    expect((await me(app.accessToken)).statusCode).toBe(401);
    expect((await refresh(app.refreshToken)).statusCode).toBe(401);
    expect((await me(web.token)).statusCode).toBe(200);
  });

  it('ends at the next refresh when the login is switched off', async () => {
    const u = await createUser(t.db, 'teacher');
    const { refreshToken } = (await signIn(u.email)).json();
    await t.db.user.update({ where: { id: u.id }, data: { status: 'disabled' } });
    expect((await refresh(refreshToken)).statusCode).toBe(401);
  });
});

describe('the app’s origin', () => {
  const preflight = (origin: string) =>
    t.app.inject({
      method: 'OPTIONS',
      url: '/api/v1/students',
      headers: {
        origin,
        'access-control-request-method': 'PATCH',
        'access-control-request-headers': 'authorization,x-school',
      },
    });

  it('may call with a token but never with cookies; the website is unchanged', async () => {
    const app = await preflight(APP);
    expect(app.headers['access-control-allow-origin']).toBe(APP);
    expect(app.headers['access-control-allow-credentials']).toBeUndefined();
    expect(app.headers['access-control-allow-headers']).toContain('x-school');
    const web = await preflight(ORIGIN);
    expect(web.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(web.headers['access-control-allow-credentials']).toBe('true');
    const evil = await preflight('https://evil.example');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('is refused on the cookie endpoints', async () => {
    const web = await login(t.app, (await createUser(t.db, 'teacher')).email);
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { origin: APP },
      cookies: { usms_rt: web.refresh },
    });
    expect(res.statusCode).toBe(403);
  });
});

it('live updates reach the app from its own address', async () => {
  const { accessToken } = (await signIn((await createUser(t.db, 'teacher')).email)).json() as {
    accessToken: string;
  };
  const address = await t.app.listen({ port: 0, host: '127.0.0.1' });
  const stop = new AbortController();
  const res = await fetch(`${address}/api/v1/stream`, {
    headers: { origin: APP, 'x-school': TEST_SCHOOL, ...bearer(accessToken) },
    signal: stop.signal,
  });
  stop.abort();
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/event-stream');
  expect(res.headers.get('access-control-allow-origin')).toBe(APP);
  expect(res.headers.get('access-control-allow-credentials')).toBeNull();
});

describe('app versions', () => {
  it('can’t be read or changed from inside a school', async () => {
    await expect(
      tenant.run(t.schoolId, () => t.db.$queryRaw`SELECT count(*) FROM platform_app_versions`),
    ).rejects.toThrow(/permission denied/);
  });

  const ask = async (version?: string) =>
    (
      await t.app.inject({
        method: 'GET',
        url: `/api/v1/app-version${version ? `?version=${version}` : ''}`,
      })
    ).json();

  it('never blocks anyone until an operator sets it, then tells old apps to update', async () => {
    expect(await ask('0.0.1')).toEqual({
      latest: null,
      minimum: null,
      storeUrl: null,
      update: 'none',
    });

    const email = `app.${Date.now()}@eakpustak.test`;
    const { temporaryPassword } = await upsertOperator(t.db, email, 'App Operator');
    const H = { 'x-usms-platform': '1' };
    const signedIn = await t.app.inject({
      method: 'POST',
      url: '/api/v1/platform/login',
      headers: H,
      payload: { email, password: temporaryPassword },
    });
    const usms_platform = signedIn.cookies.find((c) => c.name === 'usms_platform')!.value;
    await t.db.platformOperator.update({ where: { email }, data: { mustChangePassword: false } });
    const save = (payload: object, cookies: Record<string, string> = { usms_platform }) =>
      t.app.inject({
        method: 'PUT',
        url: '/api/v1/platform/app-version',
        headers: H,
        cookies,
        payload,
      });
    const storeUrl = 'https://play.google.com/store/apps/details?id=com.eakpustak.gurukul';
    const good = { latest: '1.10.0', minimum: '1.2.0', storeUrl };

    expect((await save(good, {})).statusCode).toBe(401);
    expect((await save({ ...good, minimum: '2.0.0' })).statusCode).toBe(400);
    expect((await save({ ...good, storeUrl: 'https://evil.example/app' })).statusCode).toBe(400);
    const saved = await save(good);
    expect(saved.statusCode, saved.body).toBe(200);
    expect(
      await t.db.platformAuditLog.count({ where: { action: 'platform.app-version' } }),
    ).toBeGreaterThan(0);

    expect((await ask('1.1.9')).update).toBe('required');
    expect((await ask('1.9.0')).update).toBe('optional');
    expect((await ask('1.10.0')).update).toBe('none');
    expect((await ask('1.11.0')).update).toBe('none');
    expect(await ask()).toMatchObject({ ...good, update: 'none' });
  });
});
