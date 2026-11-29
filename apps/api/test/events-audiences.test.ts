import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import { smsOutbox } from '../src/modules/core-auth/index.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Events slice 2: events for chosen sections, and telling the audience (docs/modules/events.md). */
let t: TestApp;
let admin: string;
let office: string;
let officeId: string;
let teacher: string;
let teacherId: string;
let classTeacherId: string;
let parentA: { token: string; id: string };
let parentB: { token: string; id: string };
let secA: string;
let secB: string;

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();

const api = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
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

const bell = (userId: string) =>
  t.db.notification.findMany({
    where: { userId, type: 'events.event.announced' },
    orderBy: { createdAt: 'asc' },
  });

async function parentLogin(phone: string) {
  await t.db.otpChallenge.deleteMany();
  smsOutbox.length = 0;
  await api('POST', '/auth/otp/request', undefined, { phone });
  const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
  const res = await api('POST', '/auth/otp/verify', undefined, { phone, code });
  expect(res.statusCode, res.body).toBe(200);
  return { token: res.json().accessToken as string, id: res.json().user.id as string };
}

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'events']) await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  await t.db.schoolEvent.deleteMany();
  await t.db.notification.deleteMany({ where: { type: 'events.event.announced' } });
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  const o = await createUser(t.db, 'admin_staff');
  office = (await login(t.app, o.email)).token;
  officeId = o.id;
  const tu = await createUser(t.db, 'teacher');
  teacher = (await login(t.app, tu.email)).token;
  teacherId = tu.id;
  const ct = await createUser(t.db, 'class_teacher');
  classTeacherId = ct.id;

  const start = addDays(TODAY, -100);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(TODAY, 200),
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '8', sections: ['A', 'B'] }],
  });
  const sections = (await api('GET', '/academics/classes', admin)).json().data[0].sections;
  secA = sections.find((s: { name: string }) => s.name === 'A').id;
  secB = sections.find((s: { name: string }) => s.name === 'B').id;

  const admit = async (firstName: string, sectionId: string, phone: string) => {
    const res = await api('POST', '/students', admin, {
      student: { firstName, gender: 'female', dob: '2013-01-01' },
      guardians: [{ name: `Parent of ${firstName}`, phone, relation: 'mother' }],
      enrollment: { sectionId, rollNo: null },
    });
    expect(res.statusCode, res.body).toBe(201);
    const g = res.json().guardians[0].id as string;
    expect((await api('POST', `/students/guardians/${g}/access`, admin)).statusCode).toBe(200);
  };
  await admit('Asha', secA, '9876500611');
  await admit('Bina', secB, '9876500622');
  parentA = await parentLogin('9876500611');
  parentB = await parentLogin('9876500622');

  const staff = (
    await api('POST', '/staff', admin, { firstName: 'Kavya', gender: 'female', designation: 'TGT' })
  ).json();
  await t.db.staff.update({ where: { id: staff.id }, data: { userId: ct.id } });
  await api('PUT', `/staff/${staff.id}/class-teacher`, admin, { sectionIds: [secA] });
});
afterAll(async () => {
  await t.db.schoolEvent.deleteMany();
  await resetSchoolData(t.db);
  await t.close();
});

describe('events for chosen sections', () => {
  let ptmA: string;

  it('lists current-year sections for the picker (managers only)', async () => {
    const res = await api('GET', '/events/audiences', office);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().classes).toEqual([
      {
        classLabel: 'Class 8',
        sections: [
          { id: secA, name: 'A' },
          { id: secB, name: 'B' },
        ],
      },
    ]);
    expect((await api('GET', '/events/audiences', teacher)).statusCode).toBe(403);
  });

  it('a section event needs current-year sections', async () => {
    const base = { title: 'Class 8-A PTM', category: 'ptm', audience: 'sections' };
    const date = { startDate: addDays(TODAY, 4) };
    expect((await api('POST', '/events', office, { ...base, ...date })).statusCode).toBe(400);
    const unknown = '0190a000-0000-7000-8000-000000000000';
    const res = await api('POST', '/events', office, {
      ...base,
      ...date,
      audienceSections: [unknown],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors[0].path).toBe('audienceSections');
  });

  it('only parents of the chosen sections see it, and they are told when asked', async () => {
    const res = await api('POST', '/events', office, {
      title: 'Class 8-A PTM',
      category: 'ptm',
      audience: 'sections',
      audienceSections: [secA, secA],
      startDate: addDays(TODAY, 4),
      startTime: '10:00',
      notify: true,
    });
    expect(res.statusCode, res.body).toBe(201);
    ptmA = res.json().id;
    expect(res.json().audienceSections).toEqual([{ sectionId: secA, label: 'Class 8 · A' }]);

    const titles = async (token: string) =>
      (await api('GET', '/events', token)).json().events.map((e: { title: string }) => e.title);
    expect(await titles(parentA.token)).toEqual(['Class 8-A PTM']);
    expect(await titles(parentB.token)).toEqual([]);
    expect(await titles(teacher)).toEqual(['Class 8-A PTM']);
    expect((await api('GET', `/events/${ptmA}`, parentB.token)).statusCode).toBe(404);
    expect((await api('GET', `/events/${ptmA}`, parentA.token)).statusCode).toBe(200);

    // Told: section A's parents and class teacher. Not section B, other staff, or the author.
    const [a] = await bell(parentA.id);
    expect(a).toMatchObject({
      title: 'New event: Class 8-A PTM',
      link: `/events?month=${addDays(TODAY, 4).slice(0, 7)}`,
    });
    expect(a!.body).toContain('10:00');
    expect(await bell(classTeacherId)).toHaveLength(1);
    expect(await bell(parentB.id)).toHaveLength(0);
    expect(await bell(teacherId)).toHaveLength(0);
    expect(await bell(officeId)).toHaveLength(0);
  });

  it('a change tells them again only when asked', async () => {
    const body = {
      title: 'Class 8-A PTM',
      category: 'ptm',
      audience: 'sections',
      audienceSections: [secA],
      startDate: addDays(TODAY, 5),
    };
    expect((await api('PUT', `/events/${ptmA}`, office, body)).statusCode).toBe(200);
    expect(await bell(parentA.id)).toHaveLength(1);
    expect(
      (await api('PUT', `/events/${ptmA}`, office, { ...body, notify: true })).statusCode,
    ).toBe(200);
    const list = await bell(parentA.id);
    expect(list).toHaveLength(2);
    expect(list[1]!.title).toBe('Event changed: Class 8-A PTM');
  });

  it('staff-only events tell staff, never parents; events for everyone tell both', async () => {
    await t.db.notification.deleteMany({ where: { type: 'events.event.announced' } });
    const staff = await api('POST', '/events', office, {
      title: 'Staff meeting',
      category: 'meeting',
      audience: 'staff',
      startDate: addDays(TODAY, 2),
      notify: true,
    });
    expect(staff.statusCode, staff.body).toBe(201);
    expect(await bell(teacherId)).toHaveLength(1);
    expect(await bell(parentA.id)).toHaveLength(0);

    await api('POST', '/events', office, {
      title: 'Sports day',
      category: 'sports',
      startDate: addDays(TODAY, 9),
      notify: true,
    });
    expect(await bell(parentB.id)).toHaveLength(1);
    expect(await bell(teacherId)).toHaveLength(2);

    const audit = await t.db.auditLog.findFirst({
      where: { action: 'events.event.create', entityId: staff.json().id },
    });
    expect(audit?.after).toMatchObject({ audience: 'staff', notified: expect.any(Number) });
  });
});
