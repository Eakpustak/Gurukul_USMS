import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestApp, login, TEST_SCHOOL, type TestApp } from './helpers.js';
import { tenant } from '../src/platform/tenant.js';
import { purgeDeletedSchools, upsertOperator } from '../src/platform-admin/service.js';

/** Platform console: outside services (default + school override) and deleting a school. */
let t: TestApp;
const H = { 'x-usms-platform': '1' };
const PASSWORD = 'console-pass-2026';
let session: string;

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
const call = (method: Method, url: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1/platform${url}`,
    headers: H,
    cookies: { usms_platform: session },
    payload,
  });
const ok = async (p: ReturnType<typeof call>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.json();
};
const newSchool = async (tag: string) => {
  const slug = `ps-${tag}-${Date.now().toString(36)}`;
  const adminEmail = `owner.${tag}.${Date.now()}@school.test`;
  const body = await ok(
    call('POST', '/schools', { slug, name: `School ${tag}`, adminName: 'Owner One', adminEmail }),
    201,
  );
  return { id: body.school.id as string, slug, adminEmail, password: body.admin.temporaryPassword };
};

beforeAll(async () => {
  t = await createTestApp();
  const email = `op.svc.${Date.now()}@eakpustak.test`;
  const made = await upsertOperator(t.db, email, 'Services Operator');
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/v1/platform/login',
    headers: H,
    payload: { email, password: made.temporaryPassword },
  });
  session = res.cookies.find((c) => c.name === 'usms_platform')!.value;
  await ok(call('POST', '/me/password', { current: made.temporaryPassword, next: PASSWORD }));
  // Start from no console setup at all.
  await tenant.platform(() => t.db.platformService.deleteMany({}));
  await t.ctx.services.reload();
});
afterAll(async () => {
  await tenant.platform(() => t.db.platformService.deleteMany({}));
  vi.restoreAllMocks();
  await t?.close();
});

describe('platform console — services', () => {
  it('starts on the server settings; a platform default takes over; secrets never come back', async () => {
    let { data } = await ok(call('GET', '/services'));
    // Tests run with EMAIL_DRIVER / SMS_DRIVER = memory and a Google client ID.
    expect(data.map((s: { inUse: string }) => s.inUse)).toEqual(['env', 'env', 'env', 'off']);

    const bad = await call('PUT', '/services/email', { settings: { host: 'x', port: 465 } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().errors.map((e: { path: string }) => e.path)).toContain('settings.user');

    const secret = 'smtp-pass-not-real';
    const saved = await ok(
      call('PUT', '/services/email', {
        settings: {
          host: 'smtp.example.in',
          port: 465,
          secure: true,
          user: 'no-reply@example.in',
          from: '"EakPustak" <no-reply@example.in>',
        },
        secret,
      }),
    );
    expect(saved).toMatchObject({ hasSecret: true });
    expect(JSON.stringify(saved)).not.toContain(secret);
    ({ data } = await ok(call('GET', '/services')));
    expect(data[0]).toMatchObject({ kind: 'email', inUse: 'platform' });
    expect(JSON.stringify(data)).not.toContain(secret);
    const trail = await tenant.platform(() =>
      t.db.platformAuditLog.findMany({ where: { action: 'platform.service.save' } }),
    );
    expect(JSON.stringify(trail)).not.toContain(secret);
    // Saving again without a secret keeps the stored one.
    await ok(
      call('PUT', '/services/email', {
        settings: { ...saved.settings, from: 'no-reply@example.in' },
      }),
    );
    expect(t.ctx.services.get('email', null)?.secret).toBe(secret);
  });

  it("a school's own setup overrides the default for that school only, and can be removed", async () => {
    const s = await newSchool('svc');
    await ok(call('PUT', '/services/sms', { settings: { url: 'https://sms.platform.test/send' } }));
    await ok(
      call('PUT', '/services/sms', {
        schoolId: s.id,
        settings: { url: 'https://sms.school.test/send' },
        secret: 'school-token',
      }),
    );
    let { data } = await ok(call('GET', `/services?schoolId=${s.id}`));
    expect(data.find((x: { kind: string }) => x.kind === 'sms')).toMatchObject({ inUse: 'school' });
    expect(t.ctx.services.get('sms', s.id)?.settings.url).toBe('https://sms.school.test/send');
    expect(t.ctx.services.get('sms', t.schoolId)?.settings.url).toBe(
      'https://sms.platform.test/send',
    );

    // "Send test" goes through the school's gateway with its token.
    const sent: Array<{ url: string; auth: string | null; body: string }> = [];
    const real = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (!url.startsWith('https://sms.')) return real(input, init);
      sent.push({
        url,
        auth: new Headers(init?.headers).get('authorization'),
        body: String(init?.body),
      });
      return new Response('{}', { status: 200 });
    });
    await ok(call('POST', '/services/sms/test', { schoolId: s.id, to: '9876543210' }));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      url: 'https://sms.school.test/send',
      auth: 'Bearer school-token',
    });
    vi.restoreAllMocks();

    await ok(call('DELETE', `/services/sms?schoolId=${s.id}`));
    ({ data } = await ok(call('GET', `/services?schoolId=${s.id}`)));
    expect(data.find((x: { kind: string }) => x.kind === 'sms')).toMatchObject({
      inUse: 'platform',
      school: null,
    });
    expect((await call('DELETE', `/services/sms?schoolId=${s.id}`)).statusCode).toBe(404);
  });

  it('Google sign-in: the console client ID is what the sign-in page offers', async () => {
    const clientId = 'abc-123.apps.googleusercontent.com';
    expect(
      (await call('PUT', '/services/google', { settings: { clientId: 'nope' } })).statusCode,
    ).toBe(400);
    await ok(call('PUT', '/services/google', { settings: { clientId } }));
    expect(t.ctx.services.get('google', t.schoolId)?.settings.clientId).toBe(clientId);
  });

  it('request code (inside a school) cannot read the services table', async () => {
    await expect(
      tenant.run(t.schoolId, () => t.db.$queryRaw`SELECT count(*) FROM platform_services`),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('platform console — deleting a school', () => {
  it('needs the address and password; closes the school; restore opens it again', async () => {
    const s = await newSchool('del');
    const del = (body: object) => call('POST', `/schools/${s.id}/delete`, body);
    expect((await del({ confirm: 'wrong', password: PASSWORD })).statusCode).toBe(400);
    expect((await del({ confirm: s.slug, password: 'wrong' })).statusCode).toBe(400);
    const gone = await ok(del({ confirm: s.slug, password: PASSWORD }));
    expect(gone.status).toBe('suspended');
    expect(new Date(gone.deleteAfter).getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    await expect(login(t.app, s.adminEmail, s.password, s.slug)).rejects.toThrow(/401/);
    // Can't simply be switched back on, or deleted twice.
    expect((await call('PATCH', `/schools/${s.id}`, { status: 'active' })).statusCode).toBe(409);
    expect((await del({ confirm: s.slug, password: PASSWORD })).statusCode).toBe(409);

    const back = await ok(call('POST', `/schools/${s.id}/restore`));
    expect(back).toMatchObject({ status: 'active', deleteAfter: null });
    expect((await login(t.app, s.adminEmail, s.password, s.slug)).token).toBeTruthy();
  });

  it("the server's default school can't be deleted", async () => {
    const res = await call('POST', `/schools/${t.schoolId}/delete`, {
      confirm: TEST_SCHOOL,
      password: PASSWORD,
    });
    expect(res.statusCode).toBe(409);
  });

  it('after the grace period everything of the school is erased; other schools are untouched', async () => {
    const s = await newSchool('purge');
    await ok(
      call('PUT', '/services/sms', { schoolId: s.id, settings: { url: 'https://sms.x.test/a' } }),
    );
    await ok(call('POST', `/schools/${s.id}/delete`, { confirm: s.slug, password: PASSWORD }));
    const before = await t.db.user.count({ where: { schoolId: t.schoolId } });

    // Not yet due: nothing happens.
    expect(await purgeDeletedSchools(t.ctx)).toBe(0);
    await tenant.platform(() =>
      t.db.school.update({
        where: { id: s.id },
        data: { deleteAfter: new Date(Date.now() - 1000) },
      }),
    );
    expect(await purgeDeletedSchools(t.ctx)).toBe(1);

    expect(await tenant.platform(() => t.db.school.findUnique({ where: { id: s.id } }))).toBeNull();
    const leftovers = await t.db.$queryRaw<Array<{ n: bigint }>>`
      SELECT (SELECT count(*) FROM users WHERE school_id = ${s.id}::uuid)
           + (SELECT count(*) FROM roles WHERE school_id = ${s.id}::uuid)
           + (SELECT count(*) FROM module_state WHERE school_id = ${s.id}::uuid)
           + (SELECT count(*) FROM school_profile WHERE school_id = ${s.id}::uuid)
           + (SELECT count(*) FROM audit_log WHERE school_id = ${s.id}::uuid)
           + (SELECT count(*) FROM platform_services WHERE school_id = ${s.id}::uuid) AS n`;
    expect(Number(leftovers[0]!.n)).toBe(0);
    expect(await t.db.user.count({ where: { schoolId: t.schoolId } })).toBe(before);
    const purge = await tenant.platform(() =>
      t.db.platformAuditLog.findFirst({
        where: { action: 'platform.school.purge', schoolId: s.id },
      }),
    );
    expect(purge?.detail).toMatchObject({ slug: s.slug });
    // The schools list no longer has it.
    const { data } = await ok(call('GET', '/schools'));
    expect(data.some((x: { id: string }) => x.id === s.id)).toBe(false);
  });
});
