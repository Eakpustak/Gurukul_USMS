import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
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
 * Attendance P1: monthly register (docs/modules/attendance.md §register). Marks go into the
 * previous month (all past days, inside the year), so the suite passes on any date.
 */
let t: TestApp;
let admin: string;
let office: string;
let teacher: string;
let otherTeacher: string;
let secA: string;
const kids: Record<string, string> = {};

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();
const PREV = addDays(`${TODAY.slice(0, 7)}-01`, -1).slice(0, 7);
const DAYS_IN_PREV = Number(addDays(`${TODAY.slice(0, 7)}-01`, -1).slice(8, 10));

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

const mark = async (date: string, statuses: Record<string, string>) => {
  const res = await api('PUT', `/attendance/sections/${secA}/${date}`, office, {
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
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  const tUser = await createUser(t.db, 'teacher');
  teacher = (await login(t.app, tUser.email)).token;
  otherTeacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;

  const start = addDays(TODAY, -200);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(TODAY, 100),
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  await api('PUT', `/academic-years/${year.json().id}/week`, admin, {
    weeklyOff: [],
    offSaturdays: [],
  });
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '7', sections: ['A'] }],
  });
  secA = (await api('GET', '/academics/classes', admin)).json().data[0].sections[0].id;

  for (const [name, rollNo] of [
    ['Asha', 1],
    ['Bilal', 2],
    ['Chitra', 3],
    ['Esha', 4],
  ] as const) {
    const res = await api('POST', '/students', admin, {
      student: { firstName: name, gender: 'female', dob: '2014-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone: '9000044444', relation: 'mother' }],
      enrollment: { sectionId: secA, rollNo },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids[name] = res.json().id;
  }

  const staff = (
    await api('POST', '/staff', admin, { firstName: 'Ravi', gender: 'male', designation: 'TGT' })
  ).json();
  await t.db.staff.update({ where: { id: staff.id }, data: { userId: tUser.id } });
  await api('PUT', `/staff/${staff.id}/class-teacher`, admin, { sectionIds: [secA] });

  await mark(`${PREV}-10`, { Asha: 'present', Bilal: 'absent', Chitra: 'late', Esha: 'present' });
  await mark(`${PREV}-11`, { Asha: 'half_day', Bilal: 'absent', Chitra: 'leave', Esha: 'absent' });
  // Esha leaves the school after the 11th.
  await t.db.student.update({ where: { id: kids.Esha }, data: { status: 'left' } });
  await mark(`${PREV}-12`, { Asha: 'present', Bilal: 'present', Chitra: 'present' });
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

type Row = { studentId: string; onRoll: boolean; marks: (string | null)[]; percent: number | null };

describe('attendance — monthly register', () => {
  it('lists every school day of the month with marks, counts and %', async () => {
    const res = await api('GET', `/attendance/register/${secA}?month=${PREV}`, office);
    expect(res.statusCode, res.body).toBe(200);
    const r = res.json();
    expect(r).toMatchObject({ sectionId: secA, month: PREV, lowPercent: 75 });
    // No weekly offs or holidays: every day of the month is a school day.
    expect(r.days).toHaveLength(DAYS_IN_PREV);
    expect(
      r.days.filter((d: { marked: boolean }) => d.marked).map((d: { date: string }) => d.date),
    ).toEqual([`${PREV}-10`, `${PREV}-11`, `${PREV}-12`]);

    const byId = new Map<string, Row>(r.students.map((s: Row) => [s.studentId, s]));
    const day = (s: Row, d: number) => s.marks[d - 1];
    const asha = byId.get(kids.Asha!)!;
    expect([day(asha, 10), day(asha, 11), day(asha, 12), day(asha, 13)]).toEqual([
      'present',
      'half_day',
      'present',
      null,
    ]);
    // Late = present, Half-day = ½, Leave excused, unmarked days don't count.
    expect(asha.percent).toBe(83.3);
    expect(byId.get(kids.Bilal!)!.percent).toBe(33.3);
    expect(byId.get(kids.Chitra!)!.percent).toBe(100);
    expect(r.totals).toMatchObject({
      schoolDays: DAYS_IN_PREV,
      markedDays: 3,
      counts: { present: 5, absent: 3, late: 1, half_day: 1, leave: 1 },
      percent: 65, // (5 + 1 + 0.5) / 10
    });
  });

  it('keeps a student who left with their marks, after the roster', async () => {
    const r = (await api('GET', `/attendance/register/${secA}?month=${PREV}`, office)).json();
    expect(r.students.map((s: Row) => s.studentId)).toEqual([
      kids.Asha,
      kids.Bilal,
      kids.Chitra,
      kids.Esha,
    ]);
    const esha = r.students[3];
    expect(esha).toMatchObject({ onRoll: false, name: 'Esha', percent: 50 });
    expect(esha.marks[11]).toBeNull(); // the 12th: not on the roster any more
  });

  it('defaults to this month and refuses months outside the year', async () => {
    const now = (await api('GET', `/attendance/register/${secA}`, office)).json();
    expect(now.month).toBe(TODAY.slice(0, 7));
    expect(now.days.at(-1).date).toBe(TODAY); // never past today
    expect(now.lastMonth).toBe(TODAY.slice(0, 7));
    const res = await api('GET', `/attendance/register/${secA}?month=1999-06`, office);
    expect(res.statusCode).toBe(409);
  });

  it('a teacher sees their own section only', async () => {
    expect(
      (await api('GET', `/attendance/register/${secA}?month=${PREV}`, teacher)).statusCode,
    ).toBe(200);
    expect(
      (await api('GET', `/attendance/register/${secA}?month=${PREV}`, otherTeacher)).statusCode,
    ).toBe(403);
    const unknown = '0190a000-0000-7000-8000-000000000000';
    expect((await api('GET', `/attendance/register/${unknown}`, office)).statusCode).toBe(404);
  });
});

describe('attendance — school month summary', () => {
  it('gives each section its %, days marked and students below 75 %, lowest first', async () => {
    const res = await api('GET', `/attendance/summary?month=${PREV}`, office);
    expect(res.statusCode, res.body).toBe(200);
    const s = res.json();
    expect(s).toMatchObject({ month: PREV, schoolDays: DAYS_IN_PREV, lowPercent: 75 });
    expect(s.sections).toEqual([
      expect.objectContaining({
        sectionId: secA,
        sectionName: 'A',
        students: 3, // Esha has left
        markedDays: 3,
        percent: 65,
        low: 2,
      }),
    ]);
    expect(s.totals).toMatchObject({ percent: 65, low: 2 });
    expect(
      s.low.map((l: { studentId: string; percent: number }) => [l.studentId, l.percent]),
    ).toEqual([
      [kids.Bilal, 33.3],
      [kids.Esha, 50],
    ]);
  });

  it('a teacher sees only their sections; months outside the year are refused', async () => {
    expect(
      (await api('GET', `/attendance/summary?month=${PREV}`, teacher)).json().sections,
    ).toHaveLength(1);
    const other = (await api('GET', `/attendance/summary?month=${PREV}`, otherTeacher)).json();
    expect(other).toMatchObject({ sections: [], low: [], totals: { percent: null, low: 0 } });
    expect((await api('GET', '/attendance/summary?month=1999-06', office)).statusCode).toBe(409);
    expect((await api('GET', '/attendance/summary', office)).json().month).toBe(TODAY.slice(0, 7));
  });
});
