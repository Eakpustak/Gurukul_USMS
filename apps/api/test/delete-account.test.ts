import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { smsOutbox } from '../src/modules/core-auth/index.js';
import { notify } from '../src/modules/core-notifications/index.js';
import { tenant } from '../src/platform/tenant.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** A parent deletes their own login; the child's record stays (ADR-030 (9)). */
let t: TestApp;
let office: string;
let studentId: string;
let guardianId: string;
const PHONE = '9876500077';

const api = (
  method: 'GET' | 'POST' | 'DELETE' | 'PUT',
  url: string,
  token?: string,
  payload?: object,
) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: token ? bearer(token) : {},
    payload,
  });
const signIn = async () => {
  await t.db.otpChallenge.deleteMany();
  await api('POST', '/auth/otp/request', undefined, { phone: PHONE });
  const code = smsOutbox
    .filter((m) => m.to === PHONE)
    .at(-1)
    ?.text.slice(0, 6);
  const res = await api('POST', '/auth/otp/verify', undefined, { phone: PHONE, code });
  expect(res.statusCode, res.body).toBe(200);
  return { token: res.json().accessToken as string, userId: res.json().user.id as string };
};
const turnOn = async () => {
  const res = await api('POST', `/students/guardians/${guardianId}/access`, office);
  expect(res.statusCode, res.body).toBe(200);
};
const events = async () => {
  while ((await t.ctx.events.dispatchOnce()) > 0);
};

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students']) await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  const admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  await api('POST', '/academic-years', admin, {
    label: '2026-27',
    startDate: '2026-04-01',
    endDate: '2027-03-31',
    makeCurrent: true,
  });
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '5', sections: ['A'] }],
  });
  const sectionId = (await api('GET', '/academics/classes', admin)).json().data[0].sections[0].id;
  const res = await api('POST', '/students', admin, {
    student: { firstName: 'Tara', gender: 'female', dob: '2016-05-01' },
    guardians: [{ name: 'Sunita Rao', phone: PHONE, relation: 'mother' }],
    enrollment: { sectionId, rollNo: null },
  });
  expect(res.statusCode, res.body).toBe(201);
  studentId = res.json().id;
  guardianId = res.json().guardians[0].id;
});
afterAll(() => t?.close());
beforeEach(() => {
  smsOutbox.length = 0;
});

describe('deleting an account', () => {
  it('asks for a fresh sign-in; a refreshed old one is not enough', async () => {
    await turnOn();
    const p = await signIn();
    expect((await api('GET', '/me/account', p.token)).json()).toEqual({
      allowed: true,
      signInAgain: false,
    });
    const [s] = await t.db.session.findMany({ where: { userId: p.userId } });
    await t.db.session.update({
      where: { id: s!.id },
      data: { createdAt: new Date(Date.now() - 16 * 60_000) },
    });
    expect((await api('GET', '/me/account', p.token)).json().signInAgain).toBe(true);
    expect((await api('DELETE', '/me/account', p.token)).statusCode).toBe(409);
    expect((await t.db.user.findUniqueOrThrow({ where: { id: p.userId } })).phone).toBe(PHONE);
  });

  it('removes the login and its traces at once, and keeps the child’s record', async () => {
    const old = await signIn();
    const p = await signIn();
    await tenant.run(t.schoolId, () =>
      notify(t.db, { userIds: [p.userId], type: 'x.y', title: 'About Tara' }),
    );
    const res = await api('DELETE', '/me/account', p.token);
    expect(res.statusCode, res.body).toBe(200);

    for (const { token } of [old, p]) expect((await api('GET', '/me', token)).statusCode).toBe(401);
    await events();
    expect(await t.db.user.findUniqueOrThrow({ where: { id: p.userId } })).toMatchObject({
      name: 'Erased',
      phone: null,
      email: null,
      passwordHash: null,
      status: 'disabled',
      lastLoginAt: null,
    });
    const where = { where: { userId: p.userId } };
    expect(await t.db.session.count(where)).toBe(0);
    expect(await t.db.authDevice.count(where)).toBe(0);
    expect(await t.db.otpChallenge.count(where)).toBe(0);
    expect(await t.db.notification.count(where)).toBe(0);
    expect(await t.db.pushDevice.count(where)).toBe(0);

    const child = (await api('GET', `/students/${studentId}`, office)).json();
    expect(child.firstName).toBe('Tara');
    expect(child.guardians[0]).toMatchObject({
      name: 'Sunita Rao',
      phone: PHONE,
      appAccess: 'none',
    });

    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'auth.account.delete', entityId: p.userId },
    });
    expect(JSON.stringify(audit)).not.toMatch(/Sunita|98765/);
    // No code goes to a deleted account.
    smsOutbox.length = 0;
    await api('POST', '/auth/otp/request', undefined, { phone: PHONE });
    expect(smsOutbox).toHaveLength(0);
  });

  it('the office can turn the app on again, as a new account', async () => {
    await turnOn();
    const p = await signIn();
    expect((await api('GET', '/notifications', p.token)).json().data).toEqual([]);
    expect((await api('GET', '/students/mine', p.token)).statusCode).not.toBe(401);
  });

  it('is not for staff, also when they are parents too', async () => {
    const teacher = await createUser(t.db, 'teacher');
    const token = (await login(t.app, teacher.email)).token;
    expect((await api('GET', '/me/account', token)).json().allowed).toBe(false);
    expect((await api('DELETE', '/me/account', token)).statusCode).toBe(409);
    const role = await t.db.role.findFirstOrThrow({
      where: { key: 'parent', schoolId: t.schoolId },
    });
    await tenant.run(t.schoolId, async () => {
      await t.db.userRole.create({ data: { userId: teacher.id, roleId: role.id } });
    });
    expect((await api('DELETE', '/me/account', token)).statusCode).toBe(409);
    expect((await api('GET', '/me', token)).statusCode).toBe(200);
  });

  it('needs a sign-in', async () => {
    expect((await api('DELETE', '/me/account')).statusCode).toBe(401);
  });
});
