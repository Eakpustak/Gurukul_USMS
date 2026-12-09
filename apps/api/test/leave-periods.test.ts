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

/** Staff leave slice 2: periods left uncovered, who's away on a day, the month. */
let t: TestApp;
let admin: string;
let principal: string;
let office: string;
let teacher: string;
let leaveId: string;
const staff = {} as Record<'Meena' | 'Ravi', string>;

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** The Monday at least a week ahead. */
const MON = (() => {
  let d = addDays(TODAY, 7);
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = addDays(d, 1);
  return d;
})();
const TUE = addDays(MON, 1);
const WED = addDays(MON, 2);
const api = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.json();
};

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'staff', 'timetable', 'leave']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  const tu = await createUser(t.db, 'teacher');
  teacher = (await login(t.app, tu.email)).token;

  const start = addDays(TODAY, -30);
  const y = Number(start.slice(0, 4));
  await ok(
    api('POST', '/academic-years', admin, {
      label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
      startDate: start,
      endDate: addDays(TODAY, 300),
      makeCurrent: true,
    }),
    201,
  );
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '6', sections: ['A', 'B'] }],
  });
  const cls = (await ok(api('GET', '/academics/classes', admin))).data[0] as {
    id: string;
    sections: Array<{ id: string; name: string }>;
  };
  const sec = (n: string) => cls.sections.find((s) => s.name === n)!.id;
  const sub = {} as Record<'ENG' | 'MATH', string>;
  for (const [code, name] of [
    ['ENG', 'English'],
    ['MATH', 'Mathematics'],
  ] as const)
    sub[code] = (await ok(api('POST', '/academics/subjects', admin, { code, name }), 201)).id;
  await api('PUT', `/academics/classes/${cls.id}/subjects`, admin, {
    subjects: [{ subjectId: sub.ENG }, { subjectId: sub.MATH }],
  });
  for (const first of ['Meena', 'Ravi'] as const)
    staff[first] = (
      await ok(
        api('POST', '/staff', admin, { firstName: first, gender: 'female', designation: 'TGT' }),
        201,
      )
    ).id;
  await t.db.staff.update({ where: { id: staff.Meena }, data: { userId: tu.id } });

  const senior = await ok(
    api('POST', '/timetable/bell-schedules', office, {
      name: 'Senior',
      plans: [
        {
          weekdays: [1, 2, 3, 4, 5],
          periods: [
            { name: 'P1', start: '08:00', end: '08:40' },
            { name: 'P2', start: '08:40', end: '09:20' },
          ],
        },
      ],
    }),
    201,
  );
  const [p1, p2] = senior.plans[0].periods.map((p: { id: string }) => p.id);
  const cell = (section: string, weekday: number, periodId: string, lessons: object[]) =>
    ok(api('PUT', `/timetable/sections/${section}/cells`, office, { weekday, periodId, lessons }));
  // Meena: Mon P2 MATH 6-A, Mon P1 ENG 6-B, Tue P1 MATH 6-A + 6-B. Ravi: Mon P1 ENG 6-A.
  await cell(sec('A'), 1, p2, [
    { subjectId: sub.MATH, teacherId: staff.Meena, sectionIds: [sec('A')] },
  ]);
  await cell(sec('B'), 1, p1, [
    { subjectId: sub.ENG, teacherId: staff.Meena, sectionIds: [sec('B')] },
  ]);
  await cell(sec('A'), 2, p1, [
    { subjectId: sub.MATH, teacherId: staff.Meena, sectionIds: [sec('A'), sec('B')] },
  ]);
  await cell(sec('A'), 1, p1, [
    { subjectId: sub.ENG, teacherId: staff.Ravi, sectionIds: [sec('A')] },
  ]);

  const types = (await ok(api('POST', '/leave/types/starters', office))).data as Array<{
    id: string;
    name: string;
  }>;
  const casual = types.find((x) => x.name === 'Casual leave')!.id;
  leaveId = (
    await ok(
      api('POST', '/leave/requests', teacher, { typeId: casual, fromDate: MON, toDate: WED }),
      201,
    )
  ).id;
  // Ravi (no login) is away on Monday's first half, asked by the office and approved.
  const ravi = await ok(
    api('POST', '/leave/requests', office, {
      staffId: staff.Ravi,
      typeId: casual,
      fromDate: MON,
      toDate: MON,
      halfDay: 'first',
    }),
    201,
  );
  await ok(api('POST', `/leave/requests/${ravi.id}/approve`, principal, {}));
});

afterAll(async () => {
  await setModule(t, 'timetable', true);
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  await t.close();
});

describe('leave: periods left uncovered (slice 2)', () => {
  it('lists each school day of a leave with the teacher’s periods from the timetable', async () => {
    const r = await ok(api('GET', `/leave/requests/${leaveId}/periods`, teacher));
    expect(r.timetable).toBe(true);
    expect(r.total).toBe(3);
    expect(
      r.days.map(
        (d: {
          date: string;
          periods: Array<{ start: string; subjectName: string; sections: string[] }>;
        }) => [d.date, d.periods.map((p) => `${p.start} ${p.subjectName} ${p.sections.join('+')}`)],
      ),
    ).toEqual([
      [MON, ['08:00 English Class 6-B', '08:40 Mathematics Class 6-A']],
      [TUE, ['08:00 Mathematics Class 6-A+Class 6-B']],
      [WED, []],
    ]);
    // The principal sees it too; another teacher's leave stays hidden from staff.
    await ok(api('GET', `/leave/requests/${leaveId}/periods`, principal));
  });

  it('who is away on a day, with what to cover: principal and office only', async () => {
    const d = await ok(api('GET', `/leave/day?date=${MON}`, principal));
    expect(d).toMatchObject({ date: MON, schoolDay: true, timetable: true });
    const brief = d.data.map(
      (x: { staffName: string; status: string; halfDay: string | null; periods: unknown[] }) =>
        `${x.staffName} ${x.status} ${x.halfDay ?? 'full'} ${x.periods.length}`,
    );
    expect(brief.sort()).toEqual(['Meena pending full 2', 'Ravi approved first 1']);
    await ok(api('GET', `/leave/day?date=${MON}`, office));
    expect((await api('GET', `/leave/day?date=${MON}`, teacher)).statusCode).toBe(403);
    const sunday = await ok(api('GET', `/leave/day?date=${addDays(MON, -1)}`, principal));
    expect(sunday).toMatchObject({ schoolDay: false, data: [] });
  });

  it('the month lists only school days with someone away', async () => {
    const m = await ok(api('GET', `/leave/month?month=${MON.slice(0, 7)}`, principal));
    const days = Object.fromEntries(
      m.days.map((d: { date: string; people: Array<{ staffName: string }> }) => [
        d.date,
        d.people.map((p) => p.staffName).sort(),
      ]),
    );
    expect(days[MON]).toEqual(['Meena', 'Ravi']);
    if (TUE.slice(0, 7) === MON.slice(0, 7)) expect(days[TUE]).toEqual(['Meena']);
    expect(days[addDays(MON, -1)]).toBeUndefined();
    expect((await api('GET', '/leave/month?month=2026-13', principal)).statusCode).toBe(400);
    expect((await api('GET', `/leave/month?month=${MON.slice(0, 7)}`, teacher)).statusCode).toBe(
      403,
    );
  });

  it('with the timetable off, days are listed without periods', async () => {
    await setModule(t, 'timetable', false);
    const r = await ok(api('GET', `/leave/requests/${leaveId}/periods`, teacher));
    expect(r).toMatchObject({ timetable: false, total: 0 });
    expect(r.days.map((d: { date: string }) => d.date)).toEqual([MON, TUE, WED]);
    await setModule(t, 'timetable', true);
  });
});
