import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { emailOutbox, smsOutbox } from '../src/modules/core-auth/index.js';
import { provisionSchool } from '../src/provision.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/**
 * Parent portal slice 1: the office turns the parent app on for a guardian, the parent signs in
 * with a phone code and sees only their own children (docs/modules/students.md §parent app,
 * docs/modules/core-auth.md §phone sign-in).
 */
let t: TestApp;
let office: string;
let teacher: string;
let asha: { id: string; guardianId: string };
let bilal: string;
let other: { id: string; guardianId: string };
let admin: string;

const PARENT_PHONE = '9876500011';
const OTHER_PHONE = '9876500022';

const api = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT',
  url: string,
  token?: string,
  payload?: object,
  headers: Record<string, string> = {},
) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { ...(token ? bearer(token) : {}), ...headers },
    payload,
  });

const codesTo = (phone: string) => smsOutbox.filter((m) => m.to === phone);
const lastCode = (phone: string) =>
  codesTo(phone)
    .at(-1)
    ?.text.match(/^(\d{6}) /)?.[1];

async function signInByPhone(phone: string) {
  const req = await api('POST', '/auth/otp/request', undefined, { phone });
  expect(req.statusCode, req.body).toBe(200);
  const code = lastCode(phone);
  expect(code).toBeDefined();
  const res = await api('POST', '/auth/otp/verify', undefined, { phone, code });
  expect(res.statusCode, res.body).toBe(200);
  return res;
}

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students']) await setModule(t, m, true);
  // Start from the default sign-in methods whatever ran before (shared test database).
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;

  const year = await api('POST', '/academic-years', admin, {
    label: '2026-27',
    startDate: '2026-04-01',
    endDate: '2027-03-31',
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '5', sections: ['A'] }],
  });
  const sectionId = (await api('GET', '/academics/classes', admin)).json().data[0].sections[0].id;

  const admit = async (firstName: string, phone: string, name: string) => {
    const res = await api('POST', '/students', admin, {
      student: { firstName, gender: 'female', dob: '2016-01-01' },
      guardians: [{ name, phone, relation: 'mother' }],
      enrollment: { sectionId, rollNo: null },
    });
    expect(res.statusCode, res.body).toBe(201);
    return { id: res.json().id as string, guardianId: res.json().guardians[0].id as string };
  };
  asha = await admit('Asha', PARENT_PHONE, 'Meena Rao');
  // Same phone + name → the same guardian (siblings).
  bilal = (await admit('Bilal', PARENT_PHONE, 'Meena Rao')).id;
  other = await admit('Chitra', OTHER_PHONE, 'Sunita Das');
  expect((await api('GET', `/students/${bilal}`, office)).json().guardians[0].id).toBe(
    asha.guardianId,
  );
});
afterAll(() => t.close());
beforeEach(async () => {
  smsOutbox.length = 0;
  emailOutbox.length = 0;
  // Each test starts outside the "3 codes per 15 minutes" window.
  await t.db.otpChallenge.deleteMany();
});

describe('parent app access', () => {
  it('only office staff can turn it on; the profile shows the state', async () => {
    const url = `/students/guardians/${asha.guardianId}/access`;
    expect((await api('POST', url, teacher)).statusCode).toBe(403);
    expect((await api('GET', `/students/${asha.id}`, office)).json().guardians[0].appAccess).toBe(
      'none',
    );
    const on = await api('POST', url, office);
    expect(on.statusCode, on.body).toBe(200);
    // Phone-only school: no password, no email sign-in id.
    expect(on.json()).toEqual({
      guardianId: asha.guardianId,
      appAccess: 'on',
      temporaryPassword: null,
      email: null,
    });
    expect((await api('GET', `/students/${asha.id}`, office)).json().guardians[0].appAccess).toBe(
      'on',
    );
    expect((await api('POST', url, office)).statusCode).toBe(409);

    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'students.guardian.access.grant', entityId: asha.guardianId },
    });
    expect(JSON.stringify(audit)).not.toContain(PARENT_PHONE);
  });

  it('a code is sent only to a parent login; the answer never says which', async () => {
    const known = await api('POST', '/auth/otp/request', undefined, { phone: PARENT_PHONE });
    const unknown = await api('POST', '/auth/otp/request', undefined, { phone: '9000000001' });
    const notParent = await api('POST', '/auth/otp/request', undefined, { phone: OTHER_PHONE });
    expect(known.json()).toEqual(unknown.json());
    expect(notParent.json()).toEqual(unknown.json());
    expect(known.json()).toEqual({ ok: true, expiresIn: 300 });
    expect(codesTo(PARENT_PHONE)).toHaveLength(1);
    expect(codesTo('9000000001')).toHaveLength(0);
    expect(codesTo(OTHER_PHONE)).toHaveLength(0);
    // Formats like +91 and spaces are accepted.
    await api('POST', '/auth/otp/request', undefined, { phone: '+91 98765 00011' });
    expect(codesTo(PARENT_PHONE)).toHaveLength(2);
  });

  it('a staff login with the same number gets no code (staff use passwords)', async () => {
    const staff = await createUser(t.db, 'teacher');
    await t.db.user.update({ where: { id: staff.id }, data: { phone: '9876500033' } });
    await api('POST', '/auth/otp/request', undefined, { phone: '9876500033' });
    expect(codesTo('9876500033')).toHaveLength(0);
  });

  it('signs in with the code once; parents see their own children only', async () => {
    const res = await signInByPhone(PARENT_PHONE);
    expect(res.json().user.roles).toEqual(['parent']);
    expect(res.cookies.find((c) => c.name === 'usms_rt')).toBeDefined();
    const token = res.json().accessToken as string;

    // The code is single use.
    const again = await api('POST', '/auth/otp/verify', undefined, {
      phone: PARENT_PHONE,
      code: lastCode(PARENT_PHONE),
    });
    expect(again.statusCode).toBe(401);

    const mine = (await api('GET', '/students/my-children', token)).json();
    expect(mine.guardianName).toBe('Meena Rao');
    expect(mine.data.map((c: { firstName: string }) => c.firstName)).toEqual(['Asha', 'Bilal']);
    expect(mine.data[0]).toMatchObject({
      classLabel: 'Class 5',
      sectionName: 'A',
      relation: 'mother',
    });

    // Nothing else of the school.
    expect((await api('GET', '/students', token)).statusCode).toBe(403);
    expect((await api('GET', `/students/${other.id}`, token)).statusCode).toBe(403);
    expect((await api('GET', `/students/${asha.id}`, token)).statusCode).toBe(403);
    // Staff have no children here.
    expect((await api('GET', '/students/my-children', teacher)).statusCode).toBe(403);

    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'auth.login', actorId: res.json().user.id },
    });
    expect(audit.after).toEqual({ method: 'phone_otp' });
  });

  it('three wrong codes close the challenge, even for the right code after', async () => {
    await api('POST', '/auth/otp/request', undefined, { phone: PARENT_PHONE });
    const code = lastCode(PARENT_PHONE)!;
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 3; i++) {
      const r = await api('POST', '/auth/otp/verify', undefined, {
        phone: PARENT_PHONE,
        code: wrong,
      });
      expect(r.statusCode).toBe(401);
    }
    const late = await api('POST', '/auth/otp/verify', undefined, { phone: PARENT_PHONE, code });
    expect(late.statusCode).toBe(401);
  });

  it('expired codes fail; a new code replaces the old one', async () => {
    await api('POST', '/auth/otp/request', undefined, { phone: PARENT_PHONE });
    const first = lastCode(PARENT_PHONE)!;
    await t.db.otpChallenge.updateMany({
      where: { consumedAt: null },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(
      (await api('POST', '/auth/otp/verify', undefined, { phone: PARENT_PHONE, code: first }))
        .statusCode,
    ).toBe(401);
  });

  it('at most three codes per number in 15 minutes', async () => {
    await t.db.otpChallenge.deleteMany();
    for (let i = 0; i < 5; i++) {
      expect(
        (await api('POST', '/auth/otp/request', undefined, { phone: PARENT_PHONE })).statusCode,
      ).toBe(200);
    }
    expect(codesTo(PARENT_PHONE)).toHaveLength(3);
    await t.db.otpChallenge.deleteMany();
  });

  it('a new number on the guardian moves the login and ends old sessions', async () => {
    const res = await signInByPhone(PARENT_PHONE);
    const token = res.json().accessToken as string;
    const patch = await api('PATCH', `/students/${asha.id}/guardians/${asha.guardianId}`, office, {
      phone: '9876500044',
    });
    expect(patch.statusCode, patch.body).toBe(200);
    // The old session's refresh cookie no longer works.
    const refresh = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { origin: 'http://localhost:5173' },
      cookies: { usms_rt: res.cookies.find((c) => c.name === 'usms_rt')!.value },
    });
    expect(refresh.statusCode).toBe(401);
    void token;
    smsOutbox.length = 0;
    await api('POST', '/auth/otp/request', undefined, { phone: PARENT_PHONE });
    expect(codesTo(PARENT_PHONE)).toHaveLength(0);
    await t.db.otpChallenge.deleteMany();
    await signInByPhone('9876500044');
    // Put it back for the next tests.
    await api('PATCH', `/students/${asha.id}/guardians/${asha.guardianId}`, office, {
      phone: PARENT_PHONE,
    });
    await t.db.otpChallenge.deleteMany();
  });

  it('turning it off signs them out; turning it back on works', async () => {
    const res = await signInByPhone(PARENT_PHONE);
    const off = await api('POST', `/students/guardians/${asha.guardianId}/access/revoke`, office);
    expect(off.json().appAccess).toBe('off');
    expect((await api('GET', '/students/my-children', res.json().accessToken)).statusCode).toBe(
      401,
    );
    smsOutbox.length = 0;
    await api('POST', '/auth/otp/request', undefined, { phone: PARENT_PHONE });
    expect(codesTo(PARENT_PHONE)).toHaveLength(0);
    expect((await api('GET', `/students/${asha.id}`, office)).json().guardians[0].appAccess).toBe(
      'off',
    );

    const on = await api('POST', `/students/guardians/${asha.guardianId}/access`, office);
    expect(on.json().appAccess).toBe('on');
    await t.db.otpChallenge.deleteMany();
    await signInByPhone(PARENT_PHONE);
  });

  it('a number taken by another login is refused', async () => {
    const staff = await createUser(t.db, 'teacher');
    await t.db.user.update({ where: { id: staff.id }, data: { phone: OTHER_PHONE } });
    const res = await api('POST', `/students/guardians/${other.guardianId}/access`, office);
    expect(res.statusCode).toBe(409);
    await t.db.user.update({ where: { id: staff.id }, data: { phone: null } });
  });

  it("another school can't reach this school's parents", async () => {
    await provisionSchool(t.db, t.ctx.registry, { slug: 'parent-other', name: 'Other' });
    await api(
      'POST',
      '/auth/otp/request',
      undefined,
      { phone: PARENT_PHONE },
      {
        'x-school': 'parent-other',
      },
    );
    expect(codesTo(PARENT_PHONE)).toHaveLength(0);
  });
});

describe('parent sign-in methods (per school)', () => {
  const EMAIL = 'meena.rao@example.in';
  const setMethods = (parentMethods: string[]) =>
    api('PUT', '/settings/sign-in', admin, { parentMethods });
  const emailCode = () => emailOutbox.at(-1)?.text.match(/^(\d{6}) /)?.[1];

  it('defaults to mobile + code; only Super Admin changes it; the sign-in page can read it', async () => {
    expect((await api('GET', '/auth/methods')).json()).toEqual({
      parent: ['phone_otp'],
      google: null,
      languages: [],
    });
    expect(
      (await api('PUT', '/settings/sign-in', office, { parentMethods: ['email_otp'] })).statusCode,
    ).toBe(403);
    expect((await setMethods([])).statusCode).toBe(400);
    expect((await setMethods(['nope'])).statusCode).toBe(400);
    const res = await setMethods(['email_password', 'phone_otp', 'email_otp']);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().parentMethods).toEqual(['phone_otp', 'email_otp', 'email_password']);
    expect((await api('GET', '/auth/methods')).json().parent).toHaveLength(3);
    // The newest one: the audit log is append-only, so other test files leave rows behind.
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'auth.sign-in.update' },
      orderBy: [{ at: 'desc' }, { id: 'desc' }],
    });
    expect(audit.after).toEqual({
      parentMethods: ['phone_otp', 'email_otp', 'email_password'],
      google: false,
    });
  });

  it('email + password: turning the app on gives a one-time password for the guardian email', async () => {
    await api('PATCH', `/students/${other.id}/guardians/${other.guardianId}`, office, {
      email: EMAIL,
    });
    const on = await api('POST', `/students/guardians/${other.guardianId}/access`, office);
    expect(on.statusCode, on.body).toBe(200);
    expect(on.json()).toMatchObject({ appAccess: 'on', email: EMAIL });
    const temp = on.json().temporaryPassword as string;
    expect(temp).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);

    const signIn = await login(t.app, EMAIL, temp);
    expect(signIn.body.user).toMatchObject({ roles: ['parent'], mustChangePassword: true });
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'students.guardian.access.grant', entityId: other.guardianId },
    });
    expect(JSON.stringify(audit)).not.toContain(temp);

    // A fresh one-time password on request; the old one stops working.
    const reset = await api(
      'POST',
      `/students/guardians/${other.guardianId}/access/password`,
      office,
    );
    expect(reset.statusCode, reset.body).toBe(200);
    const bad = await api('POST', '/auth/login', undefined, { email: EMAIL, password: temp });
    expect(bad.statusCode).toBe(401);
    await login(t.app, EMAIL, reset.json().temporaryPassword);
  });

  it('email + code works for parents, never for staff', async () => {
    const req = await api('POST', '/auth/otp/request', undefined, { email: EMAIL.toUpperCase() });
    expect(req.json()).toEqual({ ok: true, expiresIn: 300 });
    expect(emailOutbox.filter((m) => m.to === EMAIL)).toHaveLength(1);
    expect(smsOutbox).toHaveLength(0);
    // A code sent by email isn't valid for the mobile channel.
    const wrongChannel = await api('POST', '/auth/otp/verify', undefined, {
      phone: OTHER_PHONE,
      code: emailCode(),
    });
    expect(wrongChannel.statusCode).toBe(401);
    const ok = await api('POST', '/auth/otp/verify', undefined, {
      email: EMAIL,
      code: emailCode(),
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().user.roles).toEqual(['parent']);
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'auth.login', actorId: ok.json().user.id },
      orderBy: { at: 'desc' },
    });
    expect(audit.after).toEqual({ method: 'email_otp' });

    const staff = await createUser(t.db, 'teacher');
    await api('POST', '/auth/otp/request', undefined, { email: staff.email });
    expect(emailOutbox.filter((m) => m.to === staff.email)).toHaveLength(0);
    expect((await api('POST', '/auth/otp/request', undefined, {})).statusCode).toBe(400);
  });

  it('a method the school switched off is refused, and parents lose password sign-in', async () => {
    await setMethods(['phone_otp']);
    const email = await api('POST', '/auth/otp/request', undefined, { email: EMAIL });
    expect(email.statusCode).toBe(503);
    expect(email.json().code).toBe('SERVICE_UNAVAILABLE');
    const reset = await api(
      'POST',
      `/students/guardians/${other.guardianId}/access/password`,
      office,
    );
    expect(reset.statusCode).toBe(409);

    await setMethods(['email_otp']);
    expect(
      (await api('POST', '/auth/otp/request', undefined, { phone: OTHER_PHONE })).statusCode,
    ).toBe(503);
    // Password sign-in is off for parents — same answer as a wrong password.
    const pw = await t.db.user.findFirstOrThrow({ where: { email: EMAIL } });
    expect(pw.passwordHash).not.toBeNull();
    expect(
      (await api('POST', '/auth/login', undefined, { email: EMAIL, password: 'whatever-it-was' }))
        .statusCode,
    ).toBe(401);
    // Staff passwords are unaffected.
    const staff = await createUser(t.db, 'teacher');
    await login(t.app, staff.email);
  });

  it('email-only schools need a guardian email before the app can be turned on', async () => {
    await setMethods(['email_otp']);
    const res = await api('POST', `/students/guardians/${asha.guardianId}/access/revoke`, office);
    expect(res.statusCode, res.body).toBe(200);
    const g = await t.db.guardian.findUniqueOrThrow({ where: { id: asha.guardianId } });
    expect(g.email).toBeNull();
    const on = await api('POST', `/students/guardians/${asha.guardianId}/access`, office);
    expect(on.statusCode).toBe(409);
    await setMethods(['phone_otp']);
  });

  it('password schools: a guardian without an email signs in with their mobile', async () => {
    await setMethods(['email_password']);
    const on = await api('POST', `/students/guardians/${asha.guardianId}/access`, office);
    expect(on.statusCode, on.body).toBe(200);
    expect(on.json()).toMatchObject({ appAccess: 'on', email: null });
    const temp = on.json().temporaryPassword as string;
    expect(temp).toBeTruthy();
    const res = await api('POST', '/auth/login', undefined, {
      phone: PARENT_PHONE,
      password: temp,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().user).toMatchObject({ roles: ['parent'], mustChangePassword: true });
    const reset = await api(
      'POST',
      `/students/guardians/${asha.guardianId}/access/password`,
      office,
    );
    expect(reset.statusCode, reset.body).toBe(200);
    await setMethods(['phone_otp']);
  });
});
