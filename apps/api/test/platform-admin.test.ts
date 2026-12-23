import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, createTestApp, createUser, login, TEST_SCHOOL, type TestApp } from './helpers.js';
import { tenant } from '../src/platform/tenant.js';
import { upsertOperator } from '../src/platform-admin/service.js';
import { stepAt, totpCode } from '../src/platform/auth/totp.js';

/** Platform console slice 1 (ADR-025): operators manage schools, never a school's data. */
let t: TestApp;
const H = { 'x-usms-platform': '1' };
const NEW_PASSWORD = 'console-pass-2026';
let email: string;
let session: string;

type Method = 'GET' | 'POST' | 'PATCH';
const call = (method: Method, url: string, payload?: object, cookie = session) =>
  t.app.inject({
    method,
    url: `/api/v1/platform${url}`,
    headers: H,
    cookies: cookie ? { usms_platform: cookie } : {},
    payload,
  });
const ok = async (p: ReturnType<typeof call>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.statusCode === 204 ? null : res.json();
};
const signIn = async (password: string) => {
  const res = await call('POST', '/login', { email, password }, '');
  const cookie = res.cookies.find((c) => c.name === 'usms_platform')?.value ?? '';
  return { res, cookie };
};

beforeAll(async () => {
  t = await createTestApp();
  email = `op.${Date.now()}@eakpustak.test`;
  const made = await upsertOperator(t.db, email, 'Asha Operator');
  const first = await signIn(made.temporaryPassword);
  expect(first.res.statusCode, first.res.body).toBe(200);
  expect(first.res.json().operator.mustChangePassword).toBe(true);
  const cookie = first.res.cookies.find((c) => c.name === 'usms_platform')!;
  expect(cookie.httpOnly).toBe(true);
  expect(cookie.sameSite).toBe('Strict');
  expect(cookie.path).toBe('/api/v1/platform');
  session = first.cookie;
  // Temporary password: nothing but "me" and "set my password" until it's changed.
  expect((await call('GET', '/schools')).json().code).toBe('PASSWORD_CHANGE_REQUIRED');
  await ok(call('POST', '/me/password', { current: made.temporaryPassword, next: NEW_PASSWORD }));
});
afterAll(async () => {
  await t?.close();
});

describe('platform console — access', () => {
  it('needs its own session and header; school and console sessions never cross', async () => {
    expect((await call('GET', '/schools', undefined, '')).statusCode).toBe(401);
    const noHeader = await t.app.inject({
      method: 'GET',
      url: '/api/v1/platform/schools',
      cookies: { usms_platform: session },
    });
    expect(noHeader.statusCode).toBe(403);

    // A school Super Admin's token is not a console session…
    const admin = await createUser(t.db, 'super_admin');
    const { token } = await login(t.app, admin.email);
    const asSchool = await t.app.inject({
      method: 'GET',
      url: '/api/v1/platform/schools',
      headers: { ...H, ...bearer(token) },
    });
    expect(asSchool.statusCode).toBe(401);
    // …and a console session is not a school token.
    const asOperator = await t.app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: bearer(session),
    });
    expect(asOperator.statusCode).toBe(401);

    // Request code (role usms_app, inside a school) can't read operators at all.
    await expect(
      tenant.run(t.schoolId, () => t.db.$queryRaw`SELECT count(*) FROM platform_operators`),
    ).rejects.toThrow(/permission denied/);
  });

  it('wrong passwords lock the account for a while, with the same answer as a bad password', async () => {
    const other = `op.lock.${Date.now()}@eakpustak.test`;
    const made = await upsertOperator(t.db, other, 'Lock Test');
    for (let i = 0; i < 5; i++) {
      const res = await call('POST', '/login', { email: other, password: 'wrong' }, '');
      expect(res.statusCode).toBe(401);
    }
    const locked = await call(
      'POST',
      '/login',
      { email: other, password: made.temporaryPassword },
      '',
    );
    expect(locked.statusCode).toBe(401);
    // The CLI reset unlocks.
    const again = await upsertOperator(t.db, other, 'Lock Test');
    const res = await call(
      'POST',
      '/login',
      { email: other, password: again.temporaryPassword },
      '',
    );
    expect(res.statusCode, res.body).toBe(200);
  });

  it('authenticator app: set up, confirm, then every sign-in asks for a fresh code', async () => {
    const { secret, uri } = await ok(call('POST', '/me/totp/setup'));
    expect(uri).toContain('otpauth://totp/');
    // Not on until a code confirms it.
    expect((await signIn(NEW_PASSWORD)).res.json().status).toBe('signed-in');
    await ok(call('POST', '/me/totp/enable', { code: '000000' }), 400);
    const code = totpCode(secret, stepAt(Date.now()));
    expect((await ok(call('POST', '/me/totp/enable', { code }))).totpEnabled).toBe(true);

    const step1 = await signIn(NEW_PASSWORD);
    const r1 = step1.res.json();
    expect(r1.status).toBe('totp');
    expect(step1.cookie).toBe(''); // no session yet
    // The code that turned it on can't be used again; a wrong one is refused.
    expect(
      (await call('POST', '/login/totp', { challenge: r1.challenge, code }, '')).statusCode,
    ).toBe(401);
    const next = totpCode(secret, stepAt(Date.now()) + 1);
    const done = await call('POST', '/login/totp', { challenge: r1.challenge, code: next }, '');
    expect(done.statusCode, done.body).toBe(200);
    const fresh = done.cookies.find((c) => c.name === 'usms_platform')!.value;
    expect((await call('GET', '/me', undefined, fresh)).json().totpEnabled).toBe(true);

    await ok(call('POST', '/me/totp/disable', { password: 'nope' }), 400);
    expect(
      (await ok(call('POST', '/me/totp/disable', { password: NEW_PASSWORD }))).totpEnabled,
    ).toBe(false);
  });

  it('sign-out ends the session', async () => {
    const { cookie } = await signIn(NEW_PASSWORD);
    await ok(call('POST', '/logout', undefined, cookie), 204);
    expect((await call('GET', '/me', undefined, cookie)).statusCode).toBe(401);
  });
});

describe('platform console — schools', () => {
  const slug = `pa-${Date.now().toString(36)}`;
  let schoolId: string;
  let adminEmail: string;
  let adminPassword: string;

  it('lists schools with counts only, no personal data', async () => {
    const { data } = await ok(call('GET', '/schools'));
    const mine = data.find((s: { slug: string }) => s.slug === TEST_SCHOOL);
    expect(mine).toMatchObject({ status: 'active' });
    expect(Object.keys(mine).sort()).toEqual(
      [
        'colours',
        'createdAt',
        'deleteAfter',
        'id',
        'lastSignInAt',
        'lightShade',
        'logins',
        'modulesOn',
        'name',
        'parentLanguages',
        'plan',
        'setup',
        'slug',
        'staff',
        'status',
        'students',
      ].sort(),
    );
  });

  it('adds a school with modules, roles and a first Super Admin who signs in there', async () => {
    adminEmail = `owner.${Date.now()}@school.test`;
    const body = await ok(
      call('POST', '/schools', {
        slug: slug.toUpperCase(),
        name: 'Sunrise Public School',
        adminName: 'Priya Rao',
        adminEmail,
      }),
      201,
    );
    expect(body.school).toMatchObject({ slug, name: 'Sunrise Public School', status: 'active' });
    expect(body.school.logins).toBe(1);
    expect(body.school.modulesOn).toBeGreaterThan(0);
    // A new school starts its setup guide at zero.
    expect(body.school.setup.done).toBe(0);
    expect(body.school.setup.total).toBeGreaterThanOrEqual(5);
    schoolId = body.school.id;
    adminPassword = body.admin.temporaryPassword;

    const signedIn = await login(t.app, adminEmail, adminPassword, slug);
    expect(signedIn.body.user.mustChangePassword).toBe(true);
    // Not a login at the other school.
    await expect(login(t.app, adminEmail, adminPassword, TEST_SCHOOL)).rejects.toThrow(/401/);

    // The address is taken now.
    const dup = await call('POST', '/schools', {
      slug,
      name: 'Another',
      adminName: 'X Y',
      adminEmail: 'x@y.test',
    });
    expect(dup.statusCode).toBe(400);
  });

  it('suspends (sign-in and open sessions stop) and reactivates a school', async () => {
    const { token } = await login(t.app, adminEmail, adminPassword, slug);
    const me = () => t.app.inject({ method: 'GET', url: '/api/v1/me', headers: bearer(token) });
    expect((await me()).statusCode).toBe(200);

    const s = await ok(call('PATCH', `/schools/${schoolId}`, { status: 'suspended' }));
    expect(s.status).toBe('suspended');
    expect((await me()).statusCode).toBe(401);
    await expect(login(t.app, adminEmail, adminPassword, slug)).rejects.toThrow(/401/);

    await ok(call('PATCH', `/schools/${schoolId}`, { status: 'active', name: 'Sunrise School' }));
    expect((await me()).statusCode).toBe(200);
    await ok(call('PATCH', `/schools/${schoolId}`, {}), 400);
    await ok(call('PATCH', '/schools/00000000-0000-7000-8000-000000000000', { name: 'Nope' }), 404);
  });

  it('switches on parent app languages for a school, which its people then see', async () => {
    const { token } = await login(t.app, adminEmail, adminPassword, slug);
    const languages = async () =>
      (
        await t.app.inject({
          method: 'GET',
          url: '/api/v1/system/bootstrap',
          headers: bearer(token),
        })
      ).json().settings.parentLanguages;
    expect(await languages()).toEqual([]);
    const set = (parentLanguages: string[]) =>
      call('PATCH', `/schools/${schoolId}`, { parentLanguages });
    expect((await ok(set(['or', 'hi']))).parentLanguages).toEqual(['hi', 'or']);
    expect(await languages()).toEqual(['hi', 'or']);
    // The sign-in page offers them before anyone has signed in.
    const methods = await t.app.inject({
      method: 'GET',
      url: '/api/v1/auth/methods',
      headers: { 'x-school': slug },
    });
    expect(methods.json().languages).toEqual(['hi', 'or']);
    await ok(set(['fr']), 400);
    await ok(set(['hi', 'hi']), 400);
    expect((await ok(set([]))).parentLanguages).toEqual([]);
    expect(
      await t.db.platformAuditLog.count({ where: { action: 'platform.school.languages' } }),
    ).toBe(2);
  });

  it('gives a school its own colours, which its people then see', async () => {
    const { token } = await login(t.app, adminEmail, adminPassword, slug);
    const seen = async () =>
      (
        await t.app.inject({
          method: 'GET',
          url: '/api/v1/system/bootstrap',
          headers: bearer(token),
        })
      ).json().settings.colours;
    expect(await seen()).toBeNull();
    const set = (colours: unknown) => call('PATCH', `/schools/${schoolId}`, { colours });
    const maroon = { primary: '#9F1239', secondary: '#7c2d12', tertiary: '#ca8a04' };
    const stored = { ...maroon, primary: '#9f1239' };
    expect((await ok(set(maroon))).colours).toEqual(stored);
    expect(await seen()).toEqual(stored);
    // All three or none, and nothing but colours.
    await ok(set({ primary: '#9f1239' }), 400);
    await ok(set({ ...maroon, tertiary: 'red;background:url(x)' }), 400);
    await expect(
      t.db.school.update({ where: { id: schoolId }, data: { colours: ['#9f1239'] } }),
    ).rejects.toThrow();
    // A school's own Super Admin can't: only the console has this route.
    const own = await t.app.inject({
      method: 'PATCH',
      url: `/api/v1/platform/schools/${schoolId}`,
      headers: bearer(token),
      payload: { colours: null },
    });
    expect(own.statusCode).toBe(403);
    expect((await ok(set(null))).colours).toBeNull();
    expect(await seen()).toBeNull();
    expect(
      await t.db.platformAuditLog.count({ where: { action: 'platform.school.colours' } }),
    ).toBe(2);
  });

  it('sets how bright the Light theme is for a school, without touching its colours', async () => {
    const { token } = await login(t.app, adminEmail, adminPassword, slug);
    const seen = async () =>
      (
        await t.app.inject({
          method: 'GET',
          url: '/api/v1/system/bootstrap',
          headers: bearer(token),
        })
      ).json().settings;
    expect(await seen()).toMatchObject({ lightShade: 'soft', colours: null });
    const set = (lightShade: string) => call('PATCH', `/schools/${schoolId}`, { lightShade });
    expect(await ok(set('dim'))).toMatchObject({ lightShade: 'dim', colours: null });
    expect((await seen()).lightShade).toBe('dim');
    await ok(set('neon'), 400);
    await ok(set('dim')); // nothing changed, nothing logged
    await ok(set('soft'));
    expect(await t.db.platformAuditLog.count({ where: { action: 'platform.school.light' } })).toBe(
      2,
    );
  });

  it('gives a Super Admin a new temporary password after the operator re-enters theirs', async () => {
    const { data } = await ok(call('GET', `/schools/${schoolId}/admins`));
    expect(data).toEqual([
      expect.objectContaining({ name: 'Priya Rao', email: adminEmail, status: 'active' }),
    ]);
    // Name, email and status only.
    expect(Object.keys(data[0]).sort()).toEqual(
      ['email', 'id', 'mustChangePassword', 'name', 'status'].sort(),
    );
    const adminId = data[0].id as string;
    const { token } = await login(t.app, adminEmail, adminPassword, slug);
    const me = () => t.app.inject({ method: 'GET', url: '/api/v1/me', headers: bearer(token) });
    expect((await me()).statusCode).toBe(200);

    const url = `/schools/${schoolId}/admins/${adminId}/reset`;
    const bad = await ok(call('POST', url, { password: 'not-mine' }), 400);
    expect(bad.errors[0].path).toBe('password');
    // Only the school's Super Admins: another user id isn't found.
    await ok(
      call('POST', `/schools/${schoolId}/admins/00000000-0000-7000-8000-000000000000/reset`, {
        password: NEW_PASSWORD,
      }),
      404,
    );
    const r = await ok(call('POST', url, { password: NEW_PASSWORD }));
    expect(r.email).toBe(adminEmail);
    expect(r.temporaryPassword).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    expect(r.temporaryPassword).not.toBe(adminPassword);

    // Old password stops, sessions end, the new one must be changed at sign-in.
    await expect(login(t.app, adminEmail, adminPassword, slug)).rejects.toThrow(/401/);
    const signedIn = await login(t.app, adminEmail, r.temporaryPassword, slug);
    expect(signedIn.body.user.mustChangePassword).toBe(true);
    adminPassword = r.temporaryPassword;
    // The school's own audit log shows it, without the password.
    const rows = await tenant.run(schoolId, () =>
      t.db.auditLog.findMany({ where: { action: 'school.owner.reset', entityId: adminId } }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.actorRole).toBe('platform');
    expect(JSON.stringify(rows[0])).not.toContain(r.temporaryPassword);
    // Signed out everywhere.
    expect((await me()).statusCode).toBe(401);

    // Lost phone (ADR-027): only when ticked, their authenticator app comes off too.
    const secret = { totpEnabled: true, totpSecret: 'sealed' };
    const user = () =>
      tenant.run(schoolId, () => t.db.user.findUniqueOrThrow({ where: { id: adminId } }));
    await tenant.run(schoolId, () => t.db.user.update({ where: { id: adminId }, data: secret }));
    await ok(call('POST', url, { password: NEW_PASSWORD }));
    expect((await user()).totpEnabled).toBe(true);
    const lost = await ok(call('POST', url, { password: NEW_PASSWORD, twoStep: true }));
    adminPassword = lost.temporaryPassword;
    expect(await user()).toMatchObject({ totpEnabled: false, totpSecret: null });
    expect((await user()).twoStepDueAt!.getTime()).toBeLessThanOrEqual(Date.now());
    // Back to a fresh grace period for the tests that follow.
    await tenant.run(schoolId, () =>
      t.db.user.update({ where: { id: adminId }, data: { twoStepDueAt: null } }),
    );
  });

  it('keeps a trail of what operators did', async () => {
    const { data } = await ok(call('GET', '/audit?limit=50'));
    const actions = data
      .filter((e: { operator: string | null }) => e.operator === 'Asha Operator')
      .map((e: { action: string }) => e.action);
    for (const a of [
      'platform.signin',
      'platform.password.change',
      'platform.totp.enable',
      'platform.school.create',
      'platform.school.suspend',
      'platform.school.reactivate',
      'platform.school.admin_reset',
    ])
      expect(actions).toContain(a);
    const created = data.find((e: { action: string }) => e.action === 'platform.school.create');
    expect(created.school).toBe('Sunrise School');
  });
});
