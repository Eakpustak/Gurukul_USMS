import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst, type Lesson } from '@usms/shared';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Timetable slice 2: the weekly grid (timetable.md §13 (2)–(3)). */
let t: TestApp;
let admin: string;
let office: string;
let teacher: string;
let acc: string;
const sec = {} as Record<'6A' | '6B' | '7A' | '1A', string>;
const sub = {} as Record<'ENG' | 'MATH' | 'HIN' | 'SKT' | 'PE', string>;
const staff = {} as Record<'Meena' | 'Ravi' | 'Sunil' | 'Asha' | 'Gita' | 'Old', string>;
let senior: { id: string; plans: Plan[] };
let primary: { id: string; plans: Plan[] };
/** Period ids: S = Senior (Mon–Fri P1, P2, Break, P3; Sat P1), J = Primary (Mon–Fri P1, P2). */
const per = {} as Record<'S1' | 'S2' | 'SBreak' | 'S3' | 'SSat1' | 'J1' | 'J2', string>;

type Period = { id: string; name: string; kind: string; start: string; end: string };
type Plan = { id: string; weekdays: number[]; periods: Period[] };
type LessonIn = {
  id?: string;
  subjectId: string;
  teacherId: string | null;
  group?: string | null;
  sectionIds: string[];
  makeSubjectTeacher?: boolean;
};

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const call = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });
const grid = async (s: keyof typeof sec, token = office) => {
  const res = await call('GET', `/timetable/sections/${sec[s]}/grid`, token);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};
const put = (s: keyof typeof sec, weekday: number, periodId: string, lessons: LessonIn[]) =>
  call('PUT', `/timetable/sections/${sec[s]}/cells`, office, { weekday, periodId, lessons });
const ok = async (p: ReturnType<typeof put>) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};
const refused = async (p: ReturnType<typeof put>, path: string, msg?: RegExp) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(400);
  expect(res.json().errors[0].path).toBe(path);
  if (msg) expect(res.json().errors[0].message).toMatch(msg);
};
const cellOf = (g: { lessons: Lesson[] }, weekday: number, periodId: string): Lesson[] =>
  g.lessons.filter((l) => l.weekday === weekday && l.periodId === periodId);
const p = (name: string, start: string, end: string, kind = 'period') => ({
  name,
  kind,
  start,
  end,
});
/** Audit rows of this file only (other suites leave theirs behind). */
const startedAt = new Date();
const cells = () =>
  t.db.auditLog.count({ where: { action: 'timetable.cell.set', at: { gte: startedAt } } });
/** A bell body from a schedule as read, for edits. */
const bellBody = (s: { plans: Plan[] }, over: object = {}) => ({
  name: 'Senior',
  classNames: [],
  isDefault: true,
  plans: s.plans,
  ...over,
});

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'staff', 'timetable']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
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
      { name: '7', sections: ['A'] },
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
  sec['7A'] = cls('7').sections[0]!.id;
  for (const [code, name] of [
    ['ENG', 'English'],
    ['MATH', 'Mathematics'],
    ['HIN', 'Hindi'],
    ['SKT', 'Sanskrit'],
    ['PE', 'Physical education'],
  ] as const)
    sub[code] = (await call('POST', '/academics/subjects', admin, { code, name })).json().id;
  const takes = async (n: string, codes: Array<keyof typeof sub>) =>
    expect(
      (
        await call('PUT', `/academics/classes/${cls(n).id}/subjects`, admin, {
          subjects: codes.map((c) => ({ subjectId: sub[c] })),
        })
      ).statusCode,
    ).toBe(200);
  await takes('6', ['ENG', 'MATH', 'HIN', 'SKT', 'PE']);
  await takes('7', ['ENG', 'MATH', 'PE']);
  await takes('1', ['ENG', 'MATH']);
  for (const first of ['Meena', 'Ravi', 'Sunil', 'Asha', 'Gita', 'Old'] as const)
    staff[first] = (
      await call('POST', '/staff', admin, {
        firstName: first,
        gender: 'female',
        designation: 'TGT',
      })
    ).json().id;
  await t.db.staff.update({
    where: { id: staff.Old },
    data: { status: 'left', leftOn: new Date(`${TODAY}T00:00:00Z`) },
  });
  expect(
    (
      await call('PUT', `/staff/${staff.Meena}/subjects`, admin, {
        assignments: [{ sectionId: sec['6A'], subjectId: sub.MATH }],
      })
    ).statusCode,
  ).toBe(200);

  const s = await call('POST', '/timetable/bell-schedules', office, {
    name: 'Senior',
    plans: [
      {
        weekdays: [1, 2, 3, 4, 5],
        periods: [
          p('P1', '08:00', '08:40'),
          p('P2', '08:40', '09:20'),
          p('Break', '09:20', '09:35', 'break'),
          p('P3', '09:35', '10:15'),
        ],
      },
      { weekdays: [6], periods: [p('P1', '08:00', '08:40')] },
    ],
  });
  expect(s.statusCode, s.body).toBe(201);
  senior = s.json();
  const j = await call('POST', '/timetable/bell-schedules', office, {
    name: 'Primary',
    classNames: ['1'],
    plans: [
      {
        weekdays: [1, 2, 3, 4, 5],
        periods: [p('P1', '08:20', '09:00'), p('P2', '09:00', '09:40')],
      },
    ],
  });
  expect(j.statusCode, j.body).toBe(201);
  primary = j.json();
  const [wk, sat] = senior.plans;
  per.S1 = wk!.periods[0]!.id;
  per.S2 = wk!.periods[1]!.id;
  per.SBreak = wk!.periods[2]!.id;
  per.S3 = wk!.periods[3]!.id;
  per.SSat1 = sat!.periods[0]!.id;
  per.J1 = primary.plans[0]!.periods[0]!.id;
  per.J2 = primary.plans[0]!.periods[1]!.id;
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  await t.close();
});

describe('timetable: the weekly grid', () => {
  it('a section’s grid: its bell, its subjects with their subject teacher, active staff', async () => {
    const g = await grid('6A', teacher);
    expect(g).toMatchObject({
      section: { label: 'Class 6-A', className: '6' },
      schedule: { name: 'Senior' },
      lessons: [],
      canManage: false,
    });
    expect(g.subjects.find((x: { code: string }) => x.code === 'MATH').teacher).toMatchObject({
      name: expect.stringMatching(/^Meena/),
    });
    expect(g.teachers.map((x: { name: string }) => x.name.split(' ')[0]).sort()).toEqual([
      'Asha',
      'Gita',
      'Meena',
      'Ravi',
      'Sunil',
    ]);
    expect(g.sections.find((x: { id: string }) => x.id === sec['1A']).scheduleId).toBe(primary.id);
    expect((await grid('1A')).schedule.name).toBe('Primary');
    expect((await call('GET', `/timetable/sections/${sec['6A']}/grid`, acc)).statusCode).toBe(403);
    expect(
      (
        await call('PUT', `/timetable/sections/${sec['6A']}/cells`, teacher, {
          weekday: 1,
          periodId: per.S1,
          lessons: [],
        })
      ).statusCode,
    ).toBe(403);
  });

  it('sets a period; the same again changes nothing', async () => {
    const lesson = { subjectId: sub.MATH, teacherId: staff.Meena, sectionIds: [sec['6A']] };
    const g = await ok(put('6A', 1, per.S1, [lesson]));
    expect(cellOf(g, 1, per.S1)).toMatchObject([
      {
        subject: { code: 'MATH' },
        teacher: { id: staff.Meena },
        group: null,
        sections: [{ label: 'Class 6-A' }],
      },
    ]);
    const n = await cells();
    await ok(put('6A', 1, per.S1, [{ ...lesson, id: cellOf(g, 1, per.S1)[0]!.id }]));
    expect(await cells()).toBe(n);
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'timetable.cell.set', at: { gte: startedAt } },
      orderBy: { at: 'asc' },
    });
    expect(audit.after).toMatchObject({
      section: 'Class 6-A',
      day: 'Mon',
      period: 'P1',
      lessons: [
        { subject: 'MATH', teacher: expect.stringMatching(/^Meena/), sections: ['Class 6-A'] },
      ],
    });
  });

  it('refuses periods off the class’s bell, breaks, wrong days, subjects, former staff', async () => {
    const one = (over: Partial<LessonIn> = {}) => [
      { subjectId: sub.ENG, teacherId: staff.Ravi, sectionIds: [sec['6A']], ...over },
    ];
    await refused(put('6A', 2, per.J1, one()), 'periodId', /isn't on this class's bell/);
    await refused(put('6A', 2, per.SBreak, one()), 'periodId', /Break is a break/);
    await refused(put('6A', 6, per.S2, one()), 'periodId', /isn't on Sat/);
    await refused(put('6A', 2, per.S1, one({ sectionIds: [sec['6B']] })), 'lessons.0.sectionIds');
    await refused(
      put('6A', 2, per.S1, one({ sectionIds: [sec['6A'], sec['1A']] })),
      'lessons.0.sectionIds',
      /Class 1-A is on another bell/,
    );
    await refused(
      put('6A', 2, per.S1, one({ subjectId: sub.HIN, sectionIds: [sec['6A'], sec['7A']] })),
      'lessons.0.subjectId',
      /Class 7-A doesn't take/,
    );
    await refused(put('6A', 2, per.S1, one({ teacherId: staff.Old })), 'lessons.0.teacherId');
  });

  it('a teacher can’t be in two places at once, also across bells by time', async () => {
    await refused(
      put('6B', 1, per.S1, [
        { subjectId: sub.MATH, teacherId: staff.Meena, sectionIds: [sec['6B']] },
      ]),
      'lessons.0.teacherId',
      /^Meena.* teaches Class 6-A MATH then \(Mon 08:00–08:40\)\.$/,
    );
    // Primary P1 (08:20–09:00) overlaps Senior P1 (08:00–08:40).
    await refused(
      put('1A', 1, per.J1, [
        { subjectId: sub.MATH, teacherId: staff.Meena, sectionIds: [sec['1A']] },
      ]),
      'lessons.0.teacherId',
      /Class 6-A MATH/,
    );
    // Primary P2 (09:00–09:40) is free for her; then Senior P2 (08:40–09:20) overlaps it.
    await ok(
      put('1A', 1, per.J2, [
        { subjectId: sub.MATH, teacherId: staff.Meena, sectionIds: [sec['1A']] },
      ]),
    );
    await refused(
      put('6A', 1, per.S2, [
        { subjectId: sub.MATH, teacherId: staff.Meena, sectionIds: [sec['6A']] },
      ]),
      'lessons.0.teacherId',
      /Class 1-A MATH then \(Mon 09:00–09:40\)/,
    );
    // The same period on another day is fine.
    await ok(
      put('6B', 2, per.S1, [
        { subjectId: sub.MATH, teacherId: staff.Meena, sectionIds: [sec['6B']] },
      ]),
    );
  });

  it('combined: one lesson for several sections; leaving it keeps it for the others', async () => {
    const pe = {
      subjectId: sub.PE,
      teacherId: staff.Sunil,
      sectionIds: [sec['6A'], sec['6B'], sec['7A']],
    };
    await refused(put('6A', 2, per.S1, [pe]), 'lessons.0.sectionIds', /Class 6-B has MATH then/);
    const g = await ok(put('6A', 3, per.S1, [pe]));
    const lesson = cellOf(g, 3, per.S1)[0]!;
    expect(lesson.sections.map((s: { label: string }) => s.label)).toEqual([
      'Class 6-A',
      'Class 6-B',
      'Class 7-A',
    ]);
    expect(cellOf(await grid('7A'), 3, per.S1)[0]!.id).toBe(lesson.id);
    // 6-B takes English instead; PE stays for 6-A and 7-A.
    await ok(
      put('6B', 3, per.S1, [
        { subjectId: sub.ENG, teacherId: staff.Ravi, sectionIds: [sec['6B']] },
      ]),
    );
    const a = cellOf(await grid('6A'), 3, per.S1);
    expect(a).toHaveLength(1);
    expect(a[0]!.sections.map((s: { label: string }) => s.label)).toEqual([
      'Class 6-A',
      'Class 7-A',
    ]);
    // 7-A clears its cell: the lesson is 6-A's alone.
    await ok(put('7A', 3, per.S1, []));
    expect(cellOf(await grid('6A'), 3, per.S1)[0]!.sections).toHaveLength(1);
    expect(cellOf(await grid('7A'), 3, per.S1)).toEqual([]);
  });

  it('split: groups share a period; a whole-class lesson can’t join them', async () => {
    const hindi = { subjectId: sub.HIN, teacherId: staff.Asha, sectionIds: [sec['6A'], sec['6B']] };
    const sanskrit = {
      subjectId: sub.SKT,
      teacherId: staff.Gita,
      sectionIds: [sec['6A'], sec['6B']],
    };
    const noGroup = await put('6A', 4, per.S2, [hindi, sanskrit]);
    expect(noGroup.statusCode).toBe(400);
    expect(noGroup.json().errors.map((e: { path: string }) => e.path)).toEqual([
      'lessons.0.group',
      'lessons.1.group',
    ]);
    const g = await ok(
      put('6A', 4, per.S2, [
        { ...hindi, group: 'Hindi' },
        { ...sanskrit, group: 'Sanskrit' },
      ]),
    );
    expect(
      cellOf(g, 4, per.S2)
        .map((l) => l.group)
        .sort(),
    ).toEqual(['Hindi', 'Sanskrit']);
    expect(cellOf(await grid('6B'), 4, per.S2)).toHaveLength(2);
    // 6-B already has a whole-class lesson on Friday P1: groups with 6-B can't go there.
    await ok(
      put('6B', 5, per.S1, [{ subjectId: sub.ENG, teacherId: null, sectionIds: [sec['6B']] }]),
    );
    await refused(
      put('6A', 5, per.S1, [
        { ...hindi, group: 'Hindi' },
        { ...sanskrit, group: 'Sanskrit', sectionIds: [sec['6A']] },
      ]),
      'lessons.0.sectionIds',
      /Class 6-B has ENG then/,
    );
    // The same teacher in two groups at once is a clash.
    await refused(
      put('6A', 5, per.S2, [
        { ...hindi, group: 'Hindi', sectionIds: [sec['6A']] },
        { ...sanskrit, teacherId: staff.Asha, group: 'Sanskrit', sectionIds: [sec['6A']] },
      ]),
      'lessons.0.teacherId',
    );
  });

  it('makes the teacher the subject teacher only where nobody is', async () => {
    const g = await ok(
      put('6B', 6, per.SSat1, [
        {
          subjectId: sub.MATH,
          teacherId: staff.Ravi,
          sectionIds: [sec['6B']],
          makeSubjectTeacher: true,
        },
      ]),
    );
    expect(g.subjects.find((x: { code: string }) => x.code === 'MATH').teacher).toMatchObject({
      id: staff.Ravi,
    });
    expect(
      await t.db.auditLog.count({ where: { action: 'staff.teaching.add', entityId: staff.Ravi } }),
    ).toBe(1);
    const res = await put('6A', 6, per.SSat1, [
      {
        subjectId: sub.MATH,
        teacherId: staff.Sunil,
        sectionIds: [sec['6A']],
        makeSubjectTeacher: true,
      },
    ]);
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toMatch(/already has a subject teacher: Meena/);
    // Nothing of that save stayed.
    expect(cellOf(await grid('6A'), 6, per.SSat1)).toEqual([]);
  });

  it('bell edits can’t strand lessons; harmless edits still save', async () => {
    const edit = (plans: Plan[], over: object = {}) =>
      call('PUT', `/timetable/bell-schedules/${senior.id}`, office, bellBody({ plans }, over));
    const [wk, sat] = senior.plans as [Plan, Plan];
    const conflict = async (res: Awaited<ReturnType<typeof edit>>, msg: RegExp) => {
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json().detail).toMatch(msg);
    };
    await conflict(
      await edit([{ ...wk, periods: wk.periods.slice(1) }, sat]),
      /P1 \(Mon, Tue, Wed, Thu, Fri\) has lessons/,
    );
    await conflict(
      await edit([
        { ...wk, periods: [{ ...wk.periods[0]!, kind: 'break' }, ...wk.periods.slice(1)] },
        sat,
      ]),
      /can't become a break/,
    );
    await conflict(await edit([{ ...wk, weekdays: [1, 2, 3, 4] }, sat]), /has lessons on Fri/);
    await conflict(await edit([wk]), /has lessons/);
    // Class 6 to Primary would move its lessons off their bell.
    const move = await call('PUT', `/timetable/bell-schedules/${primary.id}`, office, {
      name: 'Primary',
      classNames: ['1', '6'],
      plans: primary.plans,
    });
    await conflict(move, /Class 6 has lessons on Senior/);
    await conflict(
      await call('DELETE', `/timetable/bell-schedules/${senior.id}`, office),
      /Senior has lessons/,
    );
    // Renaming a period and moving P3 (no lessons) is fine; lessons keep their period.
    const fine = await edit([
      {
        ...wk,
        periods: [
          { ...wk.periods[0]!, name: 'Period 1' },
          ...wk.periods.slice(1, 3),
          { ...wk.periods[3]!, start: '09:40', end: '10:20' },
        ],
      },
      sat,
    ]);
    expect(fine.statusCode, fine.body).toBe(200);
    expect(fine.json().plans[0].periods[0]).toMatchObject({ id: per.S1, name: 'Period 1' });
    expect(cellOf(await grid('6A'), 1, per.S1)).toHaveLength(1);
  });

  it('clearing a cell removes its lesson; switched off → MODULE_DISABLED with lessons kept', async () => {
    const before = (await grid('1A')).lessons.length;
    const g = await ok(put('1A', 1, per.J2, []));
    expect(g.lessons).toHaveLength(before - 1);
    await setModule(t, 'timetable', false);
    const off = await call('GET', `/timetable/sections/${sec['6A']}/grid`, office);
    expect(off.statusCode).toBe(403);
    expect(off.json().code).toBe('MODULE_DISABLED');
    await setModule(t, 'timetable', true);
    expect((await grid('6A')).lessons.length).toBeGreaterThan(0);
  });
});
