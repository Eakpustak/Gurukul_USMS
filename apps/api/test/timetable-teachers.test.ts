import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst, type TeacherLesson } from '@usms/shared';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Timetable slice 4: a teacher's week and today's classes. */
let t: TestApp;
let admin: string;
let office: string;
let meena: string;
let acc: string;
const sec = {} as Record<'1A' | '6A' | '6B', string>;
const sub = {} as Record<'ENG' | 'MATH', string>;
const staff = {} as Record<'Meena' | 'Ravi', string>;
/** Senior: Mon–Fri P1 08:00, P2 08:40 · Primary (class 1): Mon–Fri P1 07:30 (an earlier bell). */
const per = {} as Record<'S1' | 'S2' | 'J1', string>;
let term1: string;

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** The next date (after today) on a weekday: 1 = Monday … 7 = Sunday. */
const next = (weekday: number) => {
  for (let i = 1; i <= 7; i++) {
    const d = addDays(TODAY, i);
    if (((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7) + 1 === weekday) return d;
  }
  throw new Error('unreachable');
};
const call = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });
const ok = async (p: ReturnType<typeof call>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.json();
};
const cell = (
  s: keyof typeof sec,
  weekday: number,
  periodId: string,
  lessons: object[],
  versionId?: string,
) =>
  ok(
    call('PUT', `/timetable/sections/${sec[s]}/cells`, office, {
      ...(versionId ? { versionId } : {}),
      weekday,
      periodId,
      lessons,
    }),
  );
const brief = (ls: TeacherLesson[]) =>
  ls.map(
    (l) =>
      `${l.weekday} ${l.start} ${l.subject.code} ${l.sections.map((s) => s.label).join('+')}${l.group ? ` (${l.group})` : ''}`,
  );

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'staff', 'timetable']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  const teacherUser = await createUser(t.db, 'teacher');
  meena = (await login(t.app, teacherUser.email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;

  const start = addDays(TODAY, -30);
  const y = Number(start.slice(0, 4));
  await call('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(start, 360),
    makeCurrent: true,
  });
  await call('POST', '/academics/classes/quick-setup', admin, {
    classes: [
      { name: '1', sections: ['A'] },
      { name: '6', sections: ['A', 'B'] },
    ],
  });
  const classes = (await call('GET', '/academics/classes', admin)).json().data as Array<{
    id: string;
    name: string;
    sections: Array<{ id: string; name: string }>;
  }>;
  const cls = (n: string) => classes.find((c) => c.name === n)!;
  sec['1A'] = cls('1').sections[0]!.id;
  sec['6A'] = cls('6').sections.find((s) => s.name === 'A')!.id;
  sec['6B'] = cls('6').sections.find((s) => s.name === 'B')!.id;
  for (const [code, name] of [
    ['ENG', 'English'],
    ['MATH', 'Mathematics'],
  ] as const)
    sub[code] = (await call('POST', '/academics/subjects', admin, { code, name })).json().id;
  for (const c of [cls('1'), cls('6')])
    await call('PUT', `/academics/classes/${c.id}/subjects`, admin, {
      subjects: [{ subjectId: sub.ENG }, { subjectId: sub.MATH }],
    });
  for (const first of ['Meena', 'Ravi'] as const)
    staff[first] = (
      await call('POST', '/staff', admin, {
        firstName: first,
        gender: 'female',
        designation: 'TGT',
      })
    ).json().id;
  await t.db.staff.update({ where: { id: staff.Meena }, data: { userId: teacherUser.id } });

  const senior = await ok(
    call('POST', '/timetable/bell-schedules', office, {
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
  const primary = await ok(
    call('POST', '/timetable/bell-schedules', office, {
      name: 'Primary',
      classNames: ['1'],
      plans: [
        { weekdays: [1, 2, 3, 4, 5], periods: [{ name: 'P1', start: '07:30', end: '08:00' }] },
      ],
    }),
    201,
  );
  per.S1 = senior.plans[0].periods[0].id;
  per.S2 = senior.plans[0].periods[1].id;
  per.J1 = primary.plans[0].periods[0].id;
  term1 = (await ok(call('GET', '/timetable/versions', office))).data[0].id;

  // Meena: Mon P2 MATH 6-A; Mon P1 (primary, earlier) ENG 1-A; Tue P1 MATH 6-A + 6-B combined;
  // Wed P1 a split group. Ravi: Mon P1 ENG 6-A.
  await cell('6A', 1, per.S2, [
    { subjectId: sub.MATH, teacherId: staff.Meena, sectionIds: [sec['6A']] },
  ]);
  await cell('1A', 1, per.J1, [
    { subjectId: sub.ENG, teacherId: staff.Meena, sectionIds: [sec['1A']] },
  ]);
  await cell('6A', 1, per.S1, [
    { subjectId: sub.ENG, teacherId: staff.Ravi, sectionIds: [sec['6A']] },
  ]);
  await cell('6A', 2, per.S1, [
    { subjectId: sub.MATH, teacherId: staff.Meena, sectionIds: [sec['6A'], sec['6B']] },
  ]);
  await cell('6B', 3, per.S1, [
    { subjectId: sub.MATH, teacherId: staff.Meena, group: 'Maths club', sectionIds: [sec['6B']] },
    { subjectId: sub.ENG, teacherId: staff.Ravi, group: 'Reading', sectionIds: [sec['6B']] },
  ]);
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  await t.close();
});

describe('timetable: teacher views', () => {
  it('a teacher’s own week: every class across bells in time order', async () => {
    const w = await ok(call('GET', '/timetable/teacher-week', meena));
    expect(w.teacher).toMatchObject({ id: staff.Meena, name: 'Meena' });
    expect(w.meId).toBe(staff.Meena);
    expect(w.days).toEqual([1, 2, 3, 4, 5]);
    expect(brief(w.lessons)).toEqual([
      '1 07:30 ENG Class 1-A',
      '1 08:40 MATH Class 6-A',
      '2 08:00 MATH Class 6-A+Class 6-B',
      '3 08:00 MATH Class 6-B (Maths club)',
    ]);
    expect(w.periodsPerWeek).toBe(4);
    expect(w.teachers.map((x: { name: string }) => x.name)).toEqual(['Meena', 'Ravi']);
  });

  it('anyone who reads the grid can open another teacher’s week', async () => {
    const r = await ok(call('GET', `/timetable/teacher-week?staffId=${staff.Ravi}`, meena));
    expect(brief(r.lessons)).toEqual(['1 08:00 ENG Class 6-A', '3 08:00 ENG Class 6-B (Reading)']);
    // Office isn't on the staff list: the first teacher is shown.
    const o = await ok(call('GET', '/timetable/teacher-week', office));
    expect(o).toMatchObject({ meId: null, teacher: { name: 'Meena' } });
    expect(
      (
        await call(
          'GET',
          '/timetable/teacher-week?staffId=01900000-0000-7000-8000-000000000000',
          office,
        )
      ).statusCode,
    ).toBe(404);
    expect((await call('GET', '/timetable/teacher-week', acc)).statusCode).toBe(403);
    expect((await call('GET', '/timetable/today', acc)).statusCode).toBe(403);
  });

  it('a draft’s week is for the office; teachers see published versions', async () => {
    const draft = await ok(call('POST', '/timetable/versions', office, { name: 'Term 2' }), 201);
    const bells = await ok(call('GET', `/timetable/bell-schedules?versionId=${draft.id}`, office));
    const s2 = bells.data.find((b: { name: string }) => b.name === 'Senior').plans[0].periods[1].id;
    await cell(
      '6A',
      1,
      s2,
      [{ subjectId: sub.ENG, teacherId: staff.Meena, sectionIds: [sec['6A']] }],
      draft.id,
    );
    const w = await ok(
      call('GET', `/timetable/teacher-week?staffId=${staff.Meena}&versionId=${draft.id}`, office),
    );
    expect(brief(w.lessons)[1]).toBe('1 08:40 ENG Class 6-A');
    expect(
      (await call('GET', `/timetable/teacher-week?versionId=${draft.id}`, meena)).statusCode,
    ).toBe(404);

    // Published from next Monday: today's classes follow the version in effect on the day.
    const monday = next(1);
    const later = addDays(monday, 7);
    await ok(
      call('PUT', `/timetable/versions/${draft.id}`, office, { name: 'Term 2', startsOn: later }),
    );
    await ok(call('POST', `/timetable/versions/${draft.id}/publish`, office));
    const before = await ok(call('GET', `/timetable/today?date=${monday}`, meena));
    expect(before).toMatchObject({ isStaff: true, closed: null, version: { id: term1 } });
    expect(brief(before.lessons)).toEqual(['1 07:30 ENG Class 1-A', '1 08:40 MATH Class 6-A']);
    const after = await ok(call('GET', `/timetable/today?date=${later}`, meena));
    expect(after.version).toMatchObject({ name: 'Term 2' });
    expect(brief(after.lessons)).toEqual(['1 07:30 ENG Class 1-A', '1 08:40 ENG Class 6-A']);
  });

  it('closed days and people without classes', async () => {
    expect(await ok(call('GET', `/timetable/today?date=${next(7)}`, meena))).toMatchObject({
      closed: { kind: 'weekly' },
      lessons: [],
    });
    expect(
      await ok(call('GET', `/timetable/today?date=${addDays(TODAY, 800)}`, meena)),
    ).toMatchObject({ closed: { kind: 'no-year' } });
    // A school day with no timetable in effect yet (before the year's first version started).
    await t.db.ttVersion.update({
      where: { id: term1 },
      data: { startsOn: new Date(`${addDays(TODAY, -5)}T00:00:00Z`) },
    });
    const early = addDays(TODAY, -20);
    const res = await ok(call('GET', `/timetable/today?date=${early}`, meena));
    if (res.closed?.kind !== 'weekly') expect(res.closed).toEqual({ kind: 'no-timetable' });
    // The office has no staff record: no classes, but no error either.
    expect(await ok(call('GET', `/timetable/today?date=${next(1)}`, office))).toMatchObject({
      isStaff: false,
      closed: null,
      lessons: [],
    });
  });
});
