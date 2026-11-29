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
 * Attendance P1: correction requests (docs/modules/attendance.md §corrections). A teacher asks
 * to change a past, marked day; the office approves (applied as an audited amendment) or
 * declines with a note. The year has no weekly offs, so any past weekday is a school day.
 */
let t: TestApp;
let office: { id: string; token: string };
let teacher: { id: string; token: string };
let otherTeacher: string;
let secA: string;
let secB: string;
const kids: Record<string, string> = {};

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();
const DAY = addDays(TODAY, -3);
const UNMARKED = addDays(TODAY, -4);

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

const ask = (
  changes: Array<{ studentId: string; to: string }>,
  token = teacher.token,
  date = DAY,
) =>
  api('POST', '/attendance/corrections', token, {
    sectionId: secA,
    date,
    changes,
    reason: 'Marked absent by mistake, she was in class',
  });

const marks = async (date = DAY) => {
  const sheet = (await api('GET', `/attendance/sections/${secA}/${date}`, office.token)).json();
  return Object.fromEntries(
    sheet.rows.map((r: { studentId: string; status: string }) => [r.studentId, r.status]),
  );
};

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'attendance']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  const admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  const o = await createUser(t.db, 'admin_staff');
  office = { id: o.id, token: (await login(t.app, o.email)).token };
  const tu = await createUser(t.db, 'teacher');
  teacher = { id: tu.id, token: (await login(t.app, tu.email)).token };
  const tu2 = await createUser(t.db, 'teacher');
  otherTeacher = (await login(t.app, tu2.email)).token;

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
    classes: [{ name: '8', sections: ['A', 'B'] }],
  });
  const c8 = (await api('GET', '/academics/classes', admin)).json().data[0];
  secA = c8.sections[0].id;
  secB = c8.sections[1].id;

  for (const [name, rollNo] of [
    ['Asha', 1],
    ['Bilal', 2],
    ['Chitra', 3],
  ] as const) {
    const res = await api('POST', '/students', admin, {
      student: { firstName: name, gender: 'female', dob: '2013-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone: '9000055555', relation: 'mother' }],
      enrollment: { sectionId: secA, rollNo },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids[name] = res.json().id;
  }

  // Teacher 1 → 8-A, teacher 2 → 8-B.
  for (const [user, sec] of [
    [tu.id, secA],
    [tu2.id, secB],
  ] as const) {
    const staff = (
      await api('POST', '/staff', admin, { firstName: 'T', gender: 'male', designation: 'TGT' })
    ).json();
    await t.db.staff.update({ where: { id: staff.id }, data: { userId: user } });
    await api('PUT', `/staff/${staff.id}/class-teacher`, admin, { sectionIds: [sec] });
  }

  const marked = await api('PUT', `/attendance/sections/${secA}/${DAY}`, office.token, {
    records: [
      { studentId: kids.Asha, status: 'absent' },
      { studentId: kids.Bilal, status: 'present' },
      { studentId: kids.Chitra, status: 'present' },
    ],
    reason: 'Entered from the paper register',
  });
  expect(marked.statusCode, marked.body).toBe(200);
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

let first: string;

describe('attendance corrections — asking', () => {
  it('the sheet offers a correction to the teacher, not to the office', async () => {
    const mine = (await api('GET', `/attendance/sections/${secA}/${DAY}`, teacher.token)).json();
    expect(mine).toMatchObject({
      canEdit: false,
      canRequestCorrection: true,
      pendingCorrections: 0,
    });
    const desk = (await api('GET', `/attendance/sections/${secA}/${DAY}`, office.token)).json();
    expect(desk).toMatchObject({ canEdit: true, canRequestCorrection: false });
    const unmarked = (
      await api('GET', `/attendance/sections/${secA}/${UNMARKED}`, teacher.token)
    ).json();
    expect(unmarked.canRequestCorrection).toBe(false);
  });

  it('refuses today, unmarked days, no-op changes and other sections', async () => {
    expect(
      (await ask([{ studentId: kids.Asha!, to: 'present' }], teacher.token, TODAY)).statusCode,
    ).toBe(409);
    expect(
      (await ask([{ studentId: kids.Asha!, to: 'present' }], teacher.token, UNMARKED)).statusCode,
    ).toBe(409);
    const noop = await ask([{ studentId: kids.Bilal!, to: 'present' }]);
    expect(noop.statusCode).toBe(400);
    expect((await ask([{ studentId: kids.Asha!, to: 'present' }], otherTeacher)).statusCode).toBe(
      403,
    );
  });

  it('records the request with the marks as they were and tells the office', async () => {
    const res = await ask([{ studentId: kids.Asha!, to: 'present' }]);
    expect(res.statusCode, res.body).toBe(201);
    const c = res.json();
    first = c.id;
    expect(c).toMatchObject({
      status: 'pending',
      date: DAY,
      classLabel: 'Class 8',
      sectionName: 'A',
      changes: [
        { studentId: kids.Asha, name: 'Asha', from: 'absent', to: 'present', now: 'absent' },
      ],
      stale: false,
      canDecide: false,
      canWithdraw: true,
    });
    const told = await t.db.notification.findFirstOrThrow({
      where: { userId: office.id, type: 'attendance.correction.requested' },
    });
    expect(told.link).toBe('/attendance?tab=corrections');
    // Only one waiting request per student per day.
    expect((await ask([{ studentId: kids.Asha!, to: 'late' }])).statusCode).toBe(409);
    expect(
      (await api('GET', `/attendance/sections/${secA}/${DAY}`, teacher.token)).json(),
    ).toMatchObject({ pendingCorrections: 1 });
  });

  it('lists: the office can decide, the teacher sees their own, others nothing', async () => {
    const desk = (await api('GET', '/attendance/corrections', office.token)).json();
    expect(desk.pendingCount).toBe(1);
    expect(desk.data[0]).toMatchObject({ id: first, canDecide: true, canWithdraw: false });
    const mine = (await api('GET', '/attendance/corrections', teacher.token)).json();
    expect(mine).toMatchObject({ pendingCount: 0, data: [{ id: first, canDecide: false }] });
    expect((await api('GET', '/attendance/corrections', otherTeacher)).json().data).toEqual([]);
  });
});

describe('attendance corrections — deciding', () => {
  it('teachers cannot decide; declining needs a note', async () => {
    expect(
      (await api('POST', `/attendance/corrections/${first}/approve`, teacher.token, {})).statusCode,
    ).toBe(403);
    expect(
      (await api('POST', `/attendance/corrections/${first}/reject`, office.token, {})).statusCode,
    ).toBe(400);
  });

  it('approving applies the change as an audited amendment and tells the teacher', async () => {
    const res = await api('POST', `/attendance/corrections/${first}/approve`, office.token, {});
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ status: 'approved', canDecide: false });
    expect((await marks())[kids.Asha!]).toBe('present');
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'attendance.amend', after: { path: ['correctionId'], equals: first } },
    });
    expect(audit.after).toMatchObject({
      changes: [{ studentId: kids.Asha, from: 'absent', to: 'present' }],
      reason: 'Marked absent by mistake, she was in class',
    });
    expect(
      await t.db.notification.count({
        where: { userId: teacher.id, type: 'attendance.correction.approved' },
      }),
    ).toBe(1);
    // The office's "new request" notification is done with.
    const desk = await t.db.notification.findFirstOrThrow({
      where: { userId: office.id, type: 'attendance.correction.requested' },
    });
    expect(desk.readAt).not.toBeNull();
    expect(
      (await api('POST', `/attendance/corrections/${first}/approve`, office.token, {})).statusCode,
    ).toBe(409);
  });

  it('refuses to approve once the day changed since the request', async () => {
    const c = (await ask([{ studentId: kids.Bilal!, to: 'late' }])).json();
    await api('PUT', `/attendance/sections/${secA}/${DAY}`, office.token, {
      records: [
        { studentId: kids.Asha, status: 'present' },
        { studentId: kids.Bilal, status: 'half_day' },
        { studentId: kids.Chitra, status: 'present' },
      ],
      reason: 'Left at noon',
    });
    const list = (await api('GET', '/attendance/corrections', office.token)).json();
    expect(list.data.find((x: { id: string }) => x.id === c.id)).toMatchObject({ stale: true });
    expect(
      (await api('POST', `/attendance/corrections/${c.id}/approve`, office.token, {})).statusCode,
    ).toBe(409);
    expect((await marks())[kids.Bilal!]).toBe('half_day');
    const no = await api('POST', `/attendance/corrections/${c.id}/reject`, office.token, {
      note: 'Already fixed from the office',
    });
    expect(no.statusCode, no.body).toBe(200);
    expect(no.json()).toMatchObject({
      status: 'rejected',
      decisionNote: 'Already fixed from the office',
    });
  });

  it('only the teacher who asked can withdraw, while waiting', async () => {
    const c = (await ask([{ studentId: kids.Chitra!, to: 'late' }])).json();
    expect(
      (await api('POST', `/attendance/corrections/${c.id}/withdraw`, otherTeacher)).statusCode,
    ).toBe(404);
    const res = await api('POST', `/attendance/corrections/${c.id}/withdraw`, teacher.token);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().status).toBe('withdrawn');
    expect(
      (await api('POST', `/attendance/corrections/${c.id}/withdraw`, teacher.token)).statusCode,
    ).toBe(409);
    expect((await marks())[kids.Chitra!]).toBe('present');
  });
});
