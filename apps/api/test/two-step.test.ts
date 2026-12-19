import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { totpCode } from '../src/platform/auth/totp.js';
import {
  allowParentPasswords,
  bearer,
  createTestApp,
  createUser,
  login,
  ORIGIN,
  PASSWORD,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Two-step sign-in (ADR-027). */
let t: TestApp;
const step = () => Math.floor(Date.now() / 30_000);

beforeAll(async () => {
  t = await createTestApp();
  await setModule(t, 'staff', true);
  await resetSchoolData(t.db);
  await allowParentPasswords(t);
  await t.db.staffAssignment.deleteMany();
  await t.db.staff.deleteMany();
});
afterAll(() => t.close());

const api = (method: 'GET' | 'POST', url: string, token?: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { origin: ORIGIN, ...(token ? bearer(token) : {}) },
    ...(payload ? { payload } : {}),
  });
const signIn = (email: string) =>
  api('POST', '/auth/login', undefined, { email, password: PASSWORD });

/** Turns two-step on and returns the app's secret, recovery codes and next unused step. */
async function turnOn(token: string) {
  const setup = await api('POST', '/me/two-step/setup', token);
  expect(setup.statusCode, setup.body).toBe(200);
  const { secret, uri } = setup.json();
  expect(uri).toContain('EakPustak%20Gurukul');
  const at = step();
  const on = await api('POST', '/me/two-step/enable', token, { code: totpCode(secret, at) });
  expect(on.statusCode, on.body).toBe(200);
  return { secret: secret as string, codes: on.json().recoveryCodes as string[], at };
}
const overdue = (id: string) =>
  t.db.user.update({ where: { id }, data: { twoStepDueAt: new Date(Date.now() - 1000) } });

describe('two-step sign-in', () => {
  it('gives roles that need it 14 days, then lets them do nothing else', async () => {
    const u = await createUser(t.db, 'principal');
    const { token, body } = await login(t.app, u.email);
    expect(body.user.twoStep).toMatchObject({ enabled: false, required: true });
    const days = (Date.parse(body.user.twoStep.dueAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThanOrEqual(14);
    expect((await api('GET', '/staff', token)).statusCode).toBe(200);

    // Signing in again doesn't start the days over.
    const again = await login(t.app, u.email);
    expect(again.body.user.twoStep.dueAt).toBe(body.user.twoStep.dueAt);

    await overdue(u.id);
    const blocked = await api('GET', '/staff', token);
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe('TWO_STEP_REQUIRED');
    expect((await api('GET', '/system/bootstrap', token)).statusCode).toBe(200);
    await turnOn(token);
    expect((await api('GET', '/staff', token)).statusCode).toBe(200);
  });

  it('leaves other staff free to choose, and parents out of it', async () => {
    const teacher = await login(t.app, (await createUser(t.db, 'teacher')).email);
    expect(teacher.body.user.twoStep).toEqual({ enabled: false, required: false, dueAt: null });
    const { secret, at } = await turnOn(teacher.token);
    const off = await api('POST', '/me/two-step/disable', teacher.token, {
      code: totpCode(secret, at + 1),
    });
    expect(off.json()).toMatchObject({ enabled: false, recoveryCodesLeft: 0 });

    const parent = await login(t.app, (await createUser(t.db, 'parent')).email);
    expect((await api('POST', '/me/two-step/setup', parent.token)).statusCode).toBe(409);
  });

  it('asks for a code after the password; each code and recovery code works once', async () => {
    const u = await createUser(t.db, 'accountant');
    const other = await login(t.app, u.email);
    const { token } = await login(t.app, u.email);
    const { secret, codes, at } = await turnOn(token);
    expect(codes).toHaveLength(10);
    // Other devices are signed out, this one stays.
    expect((await api('GET', '/me', other.token)).statusCode).toBe(401);
    expect((await api('GET', '/me', token)).statusCode).toBe(200);

    const first = await signIn(u.email);
    expect(first.json()).toEqual({ twoStepNeeded: true, challenge: expect.any(String) });
    expect(first.cookies).toHaveLength(0);
    const { challenge } = first.json();
    // Half a sign-in opens nothing.
    expect((await api('GET', '/me', challenge)).statusCode).toBe(401);

    const send = (code: string) => api('POST', '/auth/two-step', undefined, { challenge, code });
    // The code that turned it on was used.
    expect((await send(totpCode(secret, at))).statusCode).toBe(401);
    const ok = await send(totpCode(secret, at + 1));
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().user.twoStep).toEqual({ enabled: true, required: true, dueAt: null });
    expect((await send(totpCode(secret, at + 1))).statusCode).toBe(401);

    expect((await send(codes[0]!.toUpperCase())).statusCode).toBe(200);
    expect((await send(codes[0]!)).statusCode).toBe(401);
    const mine = await api('GET', '/me/two-step', ok.json().accessToken);
    expect(mine.json()).toMatchObject({ enabled: true, required: true, recoveryCodesLeft: 9 });

    // Their role needs it, so it can't be turned off; new codes replace the old.
    const tok = ok.json().accessToken;
    expect((await api('POST', '/me/two-step/disable', tok, { code: codes[1]! })).statusCode).toBe(
      409,
    );
    const fresh = await api('POST', '/me/two-step/recovery-codes', tok, { code: codes[1]! });
    expect(fresh.json().recoveryCodes).toHaveLength(10);
    expect((await send(codes[2]!)).statusCode).toBe(401);

    // Nothing readable is kept.
    const row = await t.db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(row.totpSecret).not.toContain(secret);
    const logs = JSON.stringify(await t.db.auditLog.findMany({ where: { entityId: u.id } }));
    expect(logs).not.toContain(secret);
    expect(logs).not.toContain(codes[0]!);
  });

  it('locks the account after five wrong codes, even with the right password', async () => {
    const u = await createUser(t.db, 'teacher');
    const { codes } = await turnOn((await login(t.app, u.email)).token);
    const { challenge } = (await signIn(u.email)).json();
    for (let i = 0; i < 5; i++) {
      const r = await api('POST', '/auth/two-step', undefined, { challenge, code: 'aaaaa-aaaaa' });
      expect(r.statusCode).toBe(401);
    }
    const right = await api('POST', '/auth/two-step', undefined, { challenge, code: codes[0]! });
    expect(right.statusCode).toBe(401);
    expect((await signIn(u.email)).statusCode).toBe(401);
  });

  it('lets a Super Admin reset staff after their own password, but not another Super Admin', async () => {
    const admin = await login(t.app, (await createUser(t.db, 'super_admin')).email);
    const addStaff = async (email: string, role: string) => {
      const made = await api('POST', '/staff', admin.token, {
        firstName: 'Lata',
        gender: 'female',
        designation: 'Clerk',
        phone: '98110 00009',
        email,
      });
      expect(made.statusCode, made.body).toBe(201);
      const user = await createUser(t.db, role);
      await t.db.staff.update({ where: { id: made.json().id }, data: { userId: user.id } });
      return { staffId: made.json().id as string, user };
    };
    const acc = await addStaff('lata.acc@test.in', 'accountant');
    const accToken = (await login(t.app, acc.user.email)).token;
    await turnOn(accToken);

    const url = `/staff/${acc.staffId}/access/two-step-reset`;
    const office = await login(t.app, (await createUser(t.db, 'admin_staff')).email);
    expect((await api('POST', url, office.token, { password: PASSWORD })).statusCode).toBe(403);
    expect((await api('POST', url, admin.token, { password: 'not-mine' })).statusCode).toBe(400);
    const done = await api('POST', url, admin.token, { password: PASSWORD });
    expect(done.statusCode, done.body).toBe(200);
    expect(done.json().login.twoStep).toBe(false);
    expect((await api('GET', '/me', accToken)).statusCode).toBe(401);
    expect(
      await t.db.auditLog.count({
        where: { action: 'staff.access.two-step-reset', entityId: acc.staffId },
      }),
    ).toBe(1);

    // No second grace period: they set it up again before anything else.
    const back = await login(t.app, acc.user.email);
    const blocked = await api('GET', '/staff', back.token);
    expect(blocked.json().code).toBe('TWO_STEP_REQUIRED');

    const boss = await addStaff('lata.boss@test.in', 'super_admin');
    await turnOn((await login(t.app, boss.user.email)).token);
    const no = await api('POST', `/staff/${boss.staffId}/access/two-step-reset`, admin.token, {
      password: PASSWORD,
    });
    expect(no.statusCode).toBe(409);
  });
});
