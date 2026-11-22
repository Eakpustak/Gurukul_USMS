import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

let t: TestApp;
let admin: string;
let office: string;
let principal: string;
let secA: string;

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'staff']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staffAssignment.deleteMany();
  await t.db.staff.deleteMany();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  await t.app.inject({
    method: 'POST',
    url: '/api/v1/academic-years',
    headers: bearer(admin),
    payload: { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' },
  });
  await t.app.inject({
    method: 'POST',
    url: '/api/v1/academics/classes/quick-setup',
    headers: bearer(admin),
    payload: { classes: [{ name: '8', sections: ['A', 'B'] }] },
  });
  secA = (
    await t.app.inject({ method: 'GET', url: '/api/v1/academics/classes', headers: bearer(admin) })
  ).json().data[0].sections[0].id;
});
afterAll(() => t.close());

const api = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

const ids: Record<string, string> = {};
const add = async (firstName: string, extra: Record<string, unknown> = {}, token = office) => {
  const res = await api('POST', '/staff', token, {
    firstName,
    lastName: 'Rao',
    gender: 'female',
    designation: 'TGT',
    phone: '98110 00001',
    ...extra,
  });
  expect(res.statusCode, res.body).toBe(201);
  ids[firstName] = res.json().id;
  return res.json();
};

describe('staff register', () => {
  it('numbers staff in the school’s own pattern', async () => {
    expect((await add('Anita')).employeeCode).toBe('1');
    expect((await add('Bina', { employeeCode: 'emp-007' })).employeeCode).toBe('EMP-007');
    expect((await add('Chitra')).employeeCode).toBe('EMP-008');
    const dup = await api('POST', '/staff', office, {
      firstName: 'X',
      gender: 'male',
      designation: 'Clerk',
      employeeCode: 'EMP-008',
    });
    expect(dup.statusCode).toBe(409);
  });

  it('searches and filters, and the principal can read but not add', async () => {
    await add('Dev', { gender: 'male', designation: 'Accountant' });
    const acc = (await api('GET', '/staff?designation=accountant', principal)).json();
    expect(acc.data.map((s: { name: string }) => s.name)).toEqual(['Dev Rao']);
    expect(acc.designations).toEqual(['Accountant', 'TGT']);
    const q = (await api('GET', '/staff?q=chitra', principal)).json();
    expect(q.data[0].employeeCode).toBe('EMP-008');
    expect((await api('POST', '/staff', principal, { firstName: 'Y' })).statusCode).toBe(403);
  });
});

describe('class teacher', () => {
  it('assigns one class teacher per section', async () => {
    const ok = await api('PUT', `/staff/${ids.Anita}/class-teacher`, office, {
      sectionIds: [secA],
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().classTeacherOf).toEqual([
      { sectionId: secA, label: 'Class 8-A', yearLabel: '2026-27' },
    ]);
    const clash = await api('PUT', `/staff/${ids.Bina}/class-teacher`, office, {
      sectionIds: [secA],
    });
    expect(clash.statusCode).toBe(409);
    expect(clash.json().detail).toContain('already has a class teacher (Anita Rao)');
    const list = (await api('GET', '/staff?q=anita', office)).json();
    expect(list.data[0].classTeacherOf[0].label).toBe('Class 8-A');
  });
});

describe('app access', () => {
  let temp: string;
  const email = 'anita.rao@school.test';

  it('only Super Admin (staff:access:manage) can give logins', async () => {
    const res = await api('POST', `/staff/${ids.Anita}/access`, office, {
      email,
      roles: ['teacher'],
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().required).toBe('staff:access:manage');
  });

  it('refuses god and portal roles', async () => {
    for (const role of ['super_admin', 'parent']) {
      const res = await api('POST', `/staff/${ids.Anita}/access`, admin, { email, roles: [role] });
      expect(res.statusCode, role).toBe(403);
    }
    expect((await api('GET', `/staff/${ids.Anita}`, admin)).json().login).toBeNull();
  });

  it('creates a login with a one-time temporary password', async () => {
    const res = await api('POST', `/staff/${ids.Anita}/access`, admin, {
      email,
      roles: ['teacher', 'class_teacher'],
    });
    expect(res.statusCode, res.body).toBe(201);
    temp = res.json().temporaryPassword;
    expect(temp).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    expect(res.json().staff.login).toMatchObject({
      email,
      status: 'active',
      mustChangePassword: true,
      roles: expect.arrayContaining([expect.objectContaining({ key: 'teacher' })]),
    });
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'staff.access.grant', entityId: ids.Anita },
    });
    expect(JSON.stringify(audit)).not.toContain(temp);
    expect(JSON.stringify(audit?.after)).not.toContain(email);
  });

  it('first sign-in: must set a new password before anything else', async () => {
    const s = await login(t.app, email, temp);
    expect(s.body.user.mustChangePassword).toBe(true);
    const blocked = await api('GET', '/academics/classes', s.token);
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await api('GET', '/system/bootstrap', s.token)).statusCode).toBe(200);

    const wrong = await api('POST', '/me/password', s.token, {
      currentPassword: 'nope',
      newPassword: 'a-long-new-password',
    });
    expect(wrong.statusCode).toBe(400);
    const ok = await api('POST', '/me/password', s.token, {
      currentPassword: temp,
      newPassword: 'a-long-new-password',
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().mustChangePassword).toBe(false);
    expect((await api('GET', '/academics/classes', s.token)).statusCode).toBe(200);

    const old = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password: temp },
    });
    expect(old.statusCode).toBe(401);
  });

  it('reset signs them out everywhere and issues a new temporary password', async () => {
    const s = await login(t.app, email, 'a-long-new-password');
    const res = await api('POST', `/staff/${ids.Anita}/access/reset`, admin);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().temporaryPassword).not.toBe(temp);
    expect((await api('GET', '/me', s.token)).statusCode).toBe(401);
    expect(
      (await login(t.app, email, res.json().temporaryPassword)).body.user.mustChangePassword,
    ).toBe(true);
  });

  it('changes roles', async () => {
    const res = await api('PUT', `/staff/${ids.Anita}/access/roles`, admin, { roles: ['teacher'] });
    expect(res.json().login.roles.map((r: { key: string }) => r.key)).toEqual(['teacher']);
  });

  it('marking them as left switches the login off', async () => {
    const res = await api('PATCH', `/staff/${ids.Anita}`, office, { status: 'left' });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().login.status).toBe('disabled');
    const attempt = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password: 'a-long-new-password' },
    });
    expect(attempt.statusCode).toBe(401);
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'staff.update', entityId: ids.Anita },
      orderBy: { at: 'desc' },
    });
    expect(audit?.after).toMatchObject({ status: 'left', loginDisabled: true });
  });
});
