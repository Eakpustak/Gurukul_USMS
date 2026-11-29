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
 * Teacher dashboard: the class-teacher view (docs/modules/attendance.md §6 `GET /my-class`).
 * One day marked last month and today; no weekly offs, so today is always a school day.
 */
let t: TestApp;
let admin: string;
let office: string;
let classTeacher: string;
let subjectTeacher: string;
let otherTeacher: string;
let secA: string;
const kids: Record<string, string> = {};

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();
const PREV_DAY = addDays(`${TODAY.slice(0, 7)}-01`, -5);

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

const mark = async (date: string, statuses: Record<string, string>) => {
  const res = await api('PUT', `/attendance/sections/${secA}/${date}`, office, {
    records: Object.entries(statuses).map(([name, status]) => ({ studentId: kids[name], status })),
    reason: 'Entered from the paper register',
  });
  expect(res.statusCode, res.body).toBe(200);
};

const leave = (name: string, from: number, to: number, status: 'approved' | 'pending') =>
  t.db.leaveRequest.create({
    data: {
      schoolId: t.schoolId,
      studentId: kids[name]!,
      fromDate: new Date(`${addDays(TODAY, from)}T00:00:00Z`),
      toDate: new Date(`${addDays(TODAY, to)}T00:00:00Z`),
      reason: 'Family function',
      status,
      ...(status === 'approved' ? { decidedAt: new Date() } : {}),
    },
  });

const staffFor = async (userId: string, first: string) => {
  const s = (
    await api('POST', '/staff', admin, { firstName: first, gender: 'male', designation: 'TGT' })
  ).json();
  await t.db.staff.update({ where: { id: s.id }, data: { userId } });
  return s.id as string;
};

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'attendance']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  const ct = await createUser(t.db, 'teacher');
  classTeacher = (await login(t.app, ct.email)).token;
  const st = await createUser(t.db, 'teacher');
  subjectTeacher = (await login(t.app, st.email)).token;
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
    classes: [{ name: '6', sections: ['A'] }],
  });
  secA = (await api('GET', '/academics/classes', admin)).json().data[0].sections[0].id;

  for (const [name, rollNo] of [
    ['Asha', 1],
    ['Bilal', 2],
    ['Chitra', 3],
    ['Dev', 4],
  ] as const) {
    const res = await api('POST', '/students', admin, {
      student: { firstName: name, gender: 'female', dob: '2015-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone: '9000055555', relation: 'mother' }],
      enrollment: { sectionId: secA, rollNo },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids[name] = res.json().id;
  }

  const ctStaff = await staffFor(ct.id, 'Ravi');
  await api('PUT', `/staff/${ctStaff}/class-teacher`, admin, { sectionIds: [secA] });
  // A subject teacher of the same section can read it, but it isn't "their class".
  const stStaff = await staffFor(st.id, 'Meena');
  const subj = (
    await api('POST', '/academics/subjects', admin, { code: 'MAT', name: 'Maths' })
  ).json();
  const classId = (await api('GET', '/academics/classes', admin)).json().data[0].id;
  await api('PUT', `/academics/classes/${classId}/subjects`, admin, {
    subjects: [{ subjectId: subj.id }],
  });
  const teach = await api('PUT', `/staff/${stStaff}/subjects`, admin, {
    assignments: [{ sectionId: secA, subjectId: subj.id }],
  });
  expect(teach.statusCode, teach.body).toBe(200);

  await mark(PREV_DAY, { Asha: 'present', Bilal: 'absent', Chitra: 'present', Dev: 'present' });
  await mark(TODAY, { Asha: 'present', Bilal: 'absent', Chitra: 'late', Dev: 'leave' });

  await leave('Dev', -1, 2, 'approved'); // on leave today
  await leave('Asha', 3, 4, 'approved'); // upcoming
  await leave('Chitra', 20, 21, 'approved'); // too far ahead
  await leave('Bilal', 5, 5, 'pending');
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('attendance — class-teacher view', () => {
  it("shows the class teacher's section: today, away, leave and the year so far", async () => {
    const res = await api('GET', '/attendance/my-class', classTeacher);
    expect(res.statusCode, res.body).toBe(200);
    const m = res.json();
    expect(m).toMatchObject({ today: TODAY, open: true, closed: null, lowPercent: 75 });
    expect(m.sections).toHaveLength(1);
    const s = m.sections[0];
    expect(s).toMatchObject({ sectionId: secA, sectionName: 'A', students: 4, pendingLeave: 1 });
    expect(s.marked.counts).toEqual({ present: 1, absent: 1, late: 1, half_day: 0, leave: 1 });
    expect(s.away).toEqual([
      { studentId: kids.Bilal, name: 'Bilal', rollNo: 2, status: 'absent' },
      { studentId: kids.Chitra, name: 'Chitra', rollNo: 3, status: 'late' },
    ]);
    expect(s.onLeave).toEqual([
      { studentId: kids.Dev, name: 'Dev', rollNo: 4, toDate: addDays(TODAY, 2) },
    ]);
    expect(s.upcomingLeave).toEqual([
      {
        studentId: kids.Asha,
        name: 'Asha',
        rollNo: 1,
        fromDate: addDays(TODAY, 3),
        toDate: addDays(TODAY, 4),
      },
    ]);
    // Year: (3 + 2) attended of 7 counted (leave excused); Bilal absent both days.
    expect(s.year).toMatchObject({ markedDays: 2, percent: 71.4 });
    expect(s.year.low).toEqual([{ studentId: kids.Bilal, name: 'Bilal', rollNo: 2, percent: 0 }]);
  });

  it('subject sections, other teachers and the office get no class', async () => {
    for (const token of [subjectTeacher, otherTeacher, office]) {
      const res = await api('GET', '/attendance/my-class', token);
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toMatchObject({ open: true, sections: [] });
    }
  });

  it('is off with the module', async () => {
    await setModule(t, 'attendance', false);
    expect((await api('GET', '/attendance/my-class', classTeacher)).statusCode).toBe(403);
    await setModule(t, 'attendance', true);
  });
});
