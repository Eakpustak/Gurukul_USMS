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

/**
 * Phase 2 exit check (docs/PHASES.md): one school day, end to end through the same endpoints
 * the phone uses. A class teacher marks a 30-child register; the parent of the absent child is
 * told and sees it; the office sends the class a notice; the parent reads it the same day.
 */
let t: TestApp;
let office: string;
let classTeacher: string;
let otherTeacher: string;
let parent: { token: string; id: string };
let sectionId: string;
let asha: string;
const roster: string[] = [];

const FLAG = 'attendance.absence-alerts';
const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: token ? bearer(token) : {},
    payload,
  });

const drain = async () => {
  while ((await t.ctx.events.dispatchOnce()) > 0);
};
const bell = (type: string) =>
  t.db.notification.findMany({ where: { userId: parent.id, type }, orderBy: { createdAt: 'asc' } });

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'attendance', 'communication'])
    await setModule(t, m, true);
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key: FLAG } },
    data: { enabled: true },
  });
  await t.ctx.registry.reload();
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();

  const admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  const ct = await createUser(t.db, 'class_teacher');
  classTeacher = (await login(t.app, ct.email)).token;
  otherTeacher = (await login(t.app, (await createUser(t.db, 'class_teacher')).email)).token;

  const start = addDays(TODAY, -100);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(TODAY, 200),
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  // Any weekday is a school day, so the test runs on whatever day it is.
  await api('PUT', `/academic-years/${year.json().id}/week`, admin, {
    weeklyOff: [],
    offSaturdays: [],
  });
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '6', sections: ['A', 'B'] }],
  });
  const sections = (await api('GET', '/academics/classes', admin)).json().data[0].sections;
  sectionId = sections[0].id;

  // A full section: 30 children; Asha's mother has the parent app.
  const letter = (i: number) => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? 'a' : '');
  for (let i = 0; i < 30; i++) {
    const res = await api('POST', '/students', admin, {
      student: {
        firstName: i === 0 ? 'Asha' : `Child ${letter(i)}`,
        gender: 'female',
        dob: '2015-01-01',
      },
      guardians: [
        { name: `Guardian ${letter(i)}`, phone: `98765${String(10000 + i)}`, relation: 'mother' },
      ],
      enrollment: { sectionId, rollNo: i + 1 },
    });
    expect(res.statusCode, res.body).toBe(201);
    roster.push(res.json().id);
    if (i === 0) {
      asha = res.json().id;
      const g = res.json().guardians[0].id as string;
      expect((await api('POST', `/students/guardians/${g}/access`, admin)).statusCode).toBe(200);
    }
  }
  // Asha's guardian (phone 9876510000) signs in with a code.
  await t.db.otpChallenge.deleteMany();
  smsOutbox.length = 0;
  await api('POST', '/auth/otp/request', undefined, { phone: '9876510000' });
  const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
  const res = await api('POST', '/auth/otp/verify', undefined, { phone: '9876510000', code });
  expect(res.statusCode, res.body).toBe(200);
  parent = { token: res.json().accessToken, id: res.json().user.id };

  const staff = (
    await api('POST', '/staff', admin, { firstName: 'Kavya', gender: 'female', designation: 'TGT' })
  ).json();
  await t.db.staff.update({ where: { id: staff.id }, data: { userId: ct.id } });
  await api('PUT', `/staff/${staff.id}/class-teacher`, admin, { sectionIds: [sectionId] });
});
afterAll(async () => {
  // Other suites count attendance alerts across the school; leave none behind.
  await t.db.notification.deleteMany({ where: { userId: parent.id } });
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key: FLAG } },
    data: { enabled: false },
  });
  await resetSchoolData(t.db);
  await t.close();
});

describe('Phase 2 exit: one school day', () => {
  it('the class teacher sees only their class waiting and marks it in one save', async () => {
    const day = (await api('GET', '/attendance/day', classTeacher)).json();
    expect(day.sections.map((s: { sectionId: string }) => s.sectionId)).toEqual([sectionId]);

    const sheet = await api('GET', `/attendance/sections/${sectionId}/${TODAY}`, classTeacher);
    expect(sheet.statusCode, sheet.body).toBe(200);
    expect(sheet.json().rows).toHaveLength(30);

    // "All present", tap Asha to absent, Save: one request.
    const save = await api('PUT', `/attendance/sections/${sectionId}/${TODAY}`, classTeacher, {
      records: roster.map((studentId) => ({
        studentId,
        status: studentId === asha ? 'absent' : 'present',
      })),
    });
    expect(save.statusCode, save.body).toBe(200);
    expect(save.json().marked).not.toBeNull();

    // Another class's teacher cannot mark this one, nor see it.
    expect(
      (await api('GET', `/attendance/sections/${sectionId}/${TODAY}`, otherTeacher)).statusCode,
    ).toBe(403);
  });

  it("the class teacher's My class tile shows the day", async () => {
    const mine = (await api('GET', '/attendance/my-class', classTeacher)).json();
    expect(mine.sections[0]).toMatchObject({
      sectionId,
      away: [{ studentId: asha, status: 'absent' }],
    });
    expect(mine.sections[0].marked).not.toBeNull();
  });

  it("Asha's parent gets an absence alert and sees today's mark", async () => {
    await drain();
    const alerts = await bell('attendance.absent');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.title).toBe('Asha is marked absent today');
    // Same day: the alert goes out as the outbox drains, seconds after the save.
    expect(Date.now() - alerts[0]!.createdAt.getTime()).toBeLessThan(60_000);

    const child = await api('GET', `/attendance/children/${asha}`, parent.token);
    expect(child.statusCode, child.body).toBe(200);
    expect(child.json().todayStatus).toMatchObject({ open: true, status: 'absent' });
  });

  it('the office sends the class a notice; the parent is told, reads it, and it shows as read', async () => {
    const res = await api('POST', '/notices', office, {
      title: 'Class 6-A: science fair on Friday',
      body: 'Bring your model by 9 am.',
      audience: 'sections',
      audienceSections: [sectionId],
      publish: true,
    });
    expect(res.statusCode, res.body).toBe(201);
    const id = res.json().id as string;

    const told = await t.db.notification.findMany({
      where: { userId: parent.id, dedupeKey: `communication.notice:${id}` },
    });
    expect(told).toHaveLength(1);
    const inbox = (await api('GET', '/notices', parent.token)).json().data as Array<{ id: string }>;
    expect(inbox.map((n) => n.id)).toContain(id);

    expect((await api('GET', `/notices/${id}`, parent.token)).statusCode).toBe(200);
    expect((await api('POST', `/notices/${id}/read`, parent.token)).statusCode).toBe(200);
    const receipts = (await api('GET', `/notices/${id}`, office)).json().receipts;
    expect(receipts).toMatchObject({ read: 1 });
  });
});
