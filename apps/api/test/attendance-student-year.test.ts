import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import {
  allowParentPasswords,
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/**
 * Attendance P1: one student's year (docs/modules/attendance.md §student year). Marks go
 * into the previous month, so the suite passes on any date.
 */
let t: TestApp;
let admin: string;
let office: string;
let teacher: string;
let parent: string;
let yearId: string;
let secA: string;
let secB: string;
const kids: Record<string, string> = {};

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();
const START = addDays(TODAY, -200);
const PREV = addDays(`${TODAY.slice(0, 7)}-01`, -1).slice(0, 7);
const monthsSince = (from: string, to: string) =>
  (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
  Number(to.slice(5, 7)) -
  Number(from.slice(5, 7)) +
  1;
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1;

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

const mark = async (sectionId: string, date: string, statuses: Record<string, string>) => {
  const res = await api('PUT', `/attendance/sections/${sectionId}/${date}`, office, {
    records: Object.entries(statuses).map(([name, status]) => ({ studentId: kids[name], status })),
    reason: 'Entered from the paper register',
  });
  expect(res.statusCode, res.body).toBe(200);
};

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'attendance']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  await allowParentPasswords(t);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  const tUser = await createUser(t.db, 'teacher');
  teacher = (await login(t.app, tUser.email)).token;
  parent = (await login(t.app, (await createUser(t.db, 'parent')).email)).token;

  const y = Number(START.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: START,
    endDate: addDays(TODAY, 100),
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  yearId = year.json().id;
  await api('PUT', `/academic-years/${yearId}/week`, admin, { weeklyOff: [], offSaturdays: [] });
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '7', sections: ['A', 'B'] }],
  });
  const sections = (await api('GET', '/academics/classes', admin)).json().data[0].sections;
  secA = sections.find((s: { name: string }) => s.name === 'A').id;
  secB = sections.find((s: { name: string }) => s.name === 'B').id;

  for (const [name, sectionId, rollNo] of [
    ['Asha', secA, 1],
    ['Bilal', secA, 2],
    ['Farah', secB, 1],
  ] as const) {
    const res = await api('POST', '/students', admin, {
      student: { firstName: name, gender: 'female', dob: '2014-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone: '9000055555', relation: 'mother' }],
      enrollment: { sectionId, rollNo },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids[name] = res.json().id;
  }

  const staff = (
    await api('POST', '/staff', admin, { firstName: 'Ravi', gender: 'male', designation: 'TGT' })
  ).json();
  await t.db.staff.update({ where: { id: staff.id }, data: { userId: tUser.id } });
  await api('PUT', `/staff/${staff.id}/class-teacher`, admin, { sectionIds: [secA] });

  await mark(secA, `${PREV}-10`, { Asha: 'present', Bilal: 'absent' });
  await mark(secA, `${PREV}-11`, { Asha: 'absent', Bilal: 'absent' });
  await mark(secA, `${PREV}-12`, { Asha: 'leave', Bilal: 'present' });
  await mark(secA, `${PREV}-13`, { Asha: 'half_day', Bilal: 'present' });
  await mark(secB, `${PREV}-10`, { Farah: 'present' });
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('attendance — student year', () => {
  it('gives the year by month, totals and the days away, newest first', async () => {
    const res = await api('GET', `/attendance/students/${kids.Asha}/year`, office);
    expect(res.statusCode, res.body).toBe(200);
    const r = res.json();
    expect(r).toMatchObject({
      studentId: kids.Asha,
      name: 'Asha',
      year: { id: yearId },
      placement: { sectionId: secA, classLabel: 'Class 7', sectionName: 'A', rollNo: 1 },
      today: TODAY,
      lowPercent: 75,
    });
    expect(r.years.map((y: { id: string }) => y.id)).toEqual([yearId]);
    // Every month that has started, from the year's first to this one.
    expect(r.months).toHaveLength(monthsSince(START, TODAY));
    expect(r.months[0].month).toBe(START.slice(0, 7));
    const prev = r.months.find((m: { month: string }) => m.month === PREV);
    expect(prev).toMatchObject({
      markedDays: 4,
      counts: { present: 1, absent: 1, late: 0, half_day: 1, leave: 1 },
      percent: 50, // (1 + ½) ÷ 3; leave is excused
    });
    // No weekly offs or holidays: every day so far is a school day.
    expect(r.totals).toMatchObject({
      schoolDays: daysBetween(START, TODAY),
      markedDays: 4,
      percent: 50,
    });
    expect(r.away).toEqual([
      { date: `${PREV}-13`, status: 'half_day' },
      { date: `${PREV}-12`, status: 'leave' },
      { date: `${PREV}-11`, status: 'absent' },
    ]);
  });

  it("a class teacher sees their own section's students only; others are not found", async () => {
    expect(
      (await api('GET', `/attendance/students/${kids.Bilal}/year`, teacher)).json(),
    ).toMatchObject(
      { studentId: kids.Bilal, totals: { percent: 50 } }, // 2 present, 2 absent
    );
    expect((await api('GET', `/attendance/students/${kids.Farah}/year`, teacher)).statusCode).toBe(
      404,
    );
    expect((await api('GET', `/attendance/students/${kids.Farah}/year`, office)).statusCode).toBe(
      200,
    );
  });

  it('parents, unknown students and years the student was not in are kept out', async () => {
    expect((await api('GET', `/attendance/students/${kids.Asha}/year`, parent)).statusCode).toBe(
      403,
    );
    expect(
      (await api('GET', '/attendance/students/0190a4a0-0000-7000-8000-000000000009/year', office))
        .statusCode,
    ).toBe(404);
    const ny = Number(START.slice(0, 4)) + 1; // the label after the current year's
    const other = await api('POST', '/academic-years', admin, {
      label: `${ny}-${String((ny + 1) % 100).padStart(2, '0')}`,
      startDate: addDays(TODAY, 101),
      endDate: addDays(TODAY, 400),
    });
    expect(other.statusCode, other.body).toBe(201);
    expect(
      (await api('GET', `/attendance/students/${kids.Asha}/year?yearId=${other.json().id}`, office))
        .statusCode,
    ).toBe(404);
  });
});
