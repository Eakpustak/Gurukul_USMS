import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst, type Lesson, type TtVersion } from '@usms/shared';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Timetable slice 3: versions with a start date (timetable.md §13 (4)). */
let t: TestApp;
let admin: string;
let office: string;
let teacher: string;
const sec = {} as Record<'6A' | '6B', string>;
const sub = {} as Record<'ENG' | 'MATH', string>;
const staff = {} as Record<'Meena' | 'Ravi', string>;
let yearStart: string;
let yearEnd: string;
let nextYearId: string;
/** Version ids by name. */
const v = {} as Record<'first' | 'term2', string>;

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const call = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1/timetable${url}`, headers: bearer(token), payload });
const ok = async (p: ReturnType<typeof call>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.json();
};
const refused = async (p: ReturnType<typeof call>, path: string, msg?: RegExp) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(400);
  expect(res.json().errors[0].path).toBe(path);
  if (msg) expect(res.json().errors[0].message).toMatch(msg);
};
const conflict = async (p: ReturnType<typeof call>, msg: RegExp) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(409);
  expect(res.json().detail ?? res.json().title ?? res.body).toMatch(msg);
};
const versions = async (token = office): Promise<{ data: TtVersion[]; defaultId: string }> =>
  ok(call('GET', '/versions', token));
const version = async (id: string) => (await versions()).data.find((x) => x.id === id)!;
const bells = (versionId: string) =>
  ok(call('GET', `/bell-schedules?versionId=${versionId}`, office));
/** The first weekday period ("P1") of a version's Senior bell. */
const p1 = async (versionId: string) =>
  (await bells(versionId)).data[0].plans[0].periods[0].id as string;
const grid = (s: keyof typeof sec, versionId: string, token = office) =>
  call('GET', `/sections/${sec[s]}/grid?versionId=${versionId}`, token);
const put = (
  s: keyof typeof sec,
  versionId: string,
  periodId: string,
  subjectId: string,
  teacherId: string,
) =>
  call('PUT', `/sections/${sec[s]}/cells`, office, {
    versionId,
    weekday: 1,
    periodId,
    lessons: [{ subjectId, teacherId, sectionIds: [sec[s]] }],
  });
const monP1 = async (s: keyof typeof sec, versionId: string) => {
  const g = await ok(grid(s, versionId));
  const per = g.schedule.plans[0].periods[0].id;
  return (g.lessons as Lesson[]).filter((l) => l.weekday === 1 && l.periodId === per);
};
const startedAt = new Date();
const audits = (action: string) =>
  t.db.auditLog.count({ where: { action, at: { gte: startedAt } } });

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'staff', 'timetable']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
  const root = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(admin), payload });

  yearStart = addDays(TODAY, -30);
  yearEnd = addDays(yearStart, 360);
  const y = Number(yearStart.slice(0, 4));
  const label = (n: number) => `${n}-${String((n + 1) % 100).padStart(2, '0')}`;
  await root('POST', '/academic-years', {
    label: label(y),
    startDate: yearStart,
    endDate: yearEnd,
    makeCurrent: true,
  });
  nextYearId = (
    await root('POST', '/academic-years', {
      label: label(y + 1),
      startDate: addDays(yearEnd, 1),
      endDate: addDays(yearEnd, 365),
    })
  ).json().id;
  await root('POST', '/academics/classes/quick-setup', {
    classes: [{ name: '6', sections: ['A', 'B'] }],
  });
  const six = (await root('GET', '/academics/classes')).json().data[0] as {
    id: string;
    sections: Array<{ id: string; name: string }>;
  };
  sec['6A'] = six.sections.find((s) => s.name === 'A')!.id;
  sec['6B'] = six.sections.find((s) => s.name === 'B')!.id;
  for (const [code, name] of [
    ['ENG', 'English'],
    ['MATH', 'Mathematics'],
  ] as const)
    sub[code] = (await root('POST', '/academics/subjects', { code, name })).json().id;
  await root('PUT', `/academics/classes/${six.id}/subjects`, {
    subjects: [{ subjectId: sub.ENG }, { subjectId: sub.MATH }],
  });
  for (const first of ['Meena', 'Ravi'] as const)
    staff[first] = (
      await root('POST', '/staff', { firstName: first, gender: 'female', designation: 'TGT' })
    ).json().id;
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  await t.close();
});

describe('timetable: versions with a start date', () => {
  it('the first bell makes the year’s first version, live from the start of the year', async () => {
    expect(await versions(teacher)).toMatchObject({ data: [], defaultId: null, canManage: false });
    expect((await ok(call('GET', '/bell-schedules', teacher))).version).toBeNull();

    const s = await ok(
      call('POST', '/bell-schedules', office, {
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
    const list = await versions(teacher);
    expect(list.data).toHaveLength(1);
    expect(list.data[0]).toMatchObject({
      name: 'Timetable',
      status: 'published',
      state: 'current',
      startsOn: yearStart,
      endsOn: yearEnd,
      bells: 1,
    });
    v.first = list.data[0]!.id;
    expect(list.defaultId).toBe(v.first);
    expect(await audits('timetable.version.create')).toBe(1);

    // The grid and bells default to it; lessons go into it.
    expect((await ok(call('GET', '/bell-schedules', teacher))).version.id).toBe(v.first);
    await ok(put('6A', v.first, s.plans[0].periods[0].id, sub.MATH, staff.Meena));
    expect(await monP1('6A', v.first)).toHaveLength(1);
    expect((await version(v.first)).lessons).toBe(1);
  });

  it('a new draft copies the live version; teachers don’t see drafts', async () => {
    await refused(call('POST', '/versions', office, { name: 'timetable' }), 'name', /this name/);
    await refused(
      call('POST', '/versions', office, { name: 'Term 2', startsOn: addDays(yearEnd, 5) }),
      'startsOn',
      /Pick a day in/,
    );
    expect((await call('POST', '/versions', teacher, { name: 'Term 2' })).statusCode).toBe(403);

    const d = await ok(call('POST', '/versions', office, { name: 'Term 2' }), 201);
    expect(d).toMatchObject({
      status: 'draft',
      state: 'draft',
      startsOn: null,
      bells: 1,
      lessons: 1,
    });
    v.term2 = d.id;
    expect((await versions(teacher)).data.map((x) => x.name)).toEqual(['Timetable']);
    expect((await grid('6A', v.term2, teacher)).statusCode).toBe(404);
    expect((await versions()).data.map((x) => x.name)).toEqual(['Term 2', 'Timetable']);
    // The live version is still the default.
    expect((await versions()).defaultId).toBe(v.first);
  });

  it('a draft changes on its own: bells, lessons and clashes stay within the version', async () => {
    const draftP1 = await p1(v.term2);
    const liveP1 = await p1(v.first);
    expect(draftP1).not.toBe(liveP1);

    // Earlier bell in the draft only.
    const b = (await bells(v.term2)).data[0];
    const plans = b.plans.map((p: { periods: object[] }, i: number) =>
      i === 0
        ? {
            ...p,
            periods: [
              { ...p.periods[0], start: '07:50', end: '08:30' },
              { ...p.periods[1], start: '08:30', end: '09:10' },
            ],
          }
        : p,
    );
    await ok(
      call('PUT', `/bell-schedules/${b.id}`, office, { name: 'Senior', isDefault: true, plans }),
    );
    expect((await bells(v.term2)).data[0].plans[0].periods[0].start).toBe('07:50');
    expect((await bells(v.first)).data[0].plans[0].periods[0].start).toBe('08:00');

    // Meena moves to 6-B in the draft; in the live version she stays in 6-A.
    await refused(
      put('6B', v.term2, draftP1, sub.MATH, staff.Meena),
      'lessons.0.teacherId',
      /Meena teaches/,
    );
    await ok(put('6A', v.term2, draftP1, sub.ENG, staff.Ravi));
    await ok(put('6B', v.term2, draftP1, sub.MATH, staff.Meena));
    expect((await monP1('6A', v.first))[0]).toMatchObject({ teacher: { name: 'Meena' } });
    expect((await monP1('6A', v.term2))[0]).toMatchObject({ teacher: { name: 'Ravi' } });
    // Ravi teaches 6-A in the draft, which doesn't touch the live 6-B.
    await ok(put('6B', v.first, liveP1, sub.ENG, staff.Ravi));

    // A period of another version isn't on this one's bell.
    await refused(
      put('6A', v.term2, liveP1, sub.ENG, staff.Ravi),
      'periodId',
      /isn't on this class's bell/,
    );
    const cells = await t.db.auditLog.findFirst({
      where: { action: 'timetable.cell.set', at: { gte: startedAt } },
      orderBy: { at: 'desc' },
    });
    expect(cells?.after).toMatchObject({ version: 'Timetable' });
  });

  it('publishing needs a start in the year that leaves days already run alone', async () => {
    await refused(
      call('POST', `/versions/${v.term2}/publish`, office),
      'startsOn',
      /day it starts/,
    );
    const set = (startsOn: string | null, name = 'Term 2') =>
      call('PUT', `/versions/${v.term2}`, office, { name, startsOn });
    await refused(set(addDays(yearStart, -1)), 'startsOn', /Pick a day in/);
    // Drafts may plan any day of the year; publishing checks history.
    await ok(set(addDays(TODAY, -1)));
    await refused(
      call('POST', `/versions/${v.term2}/publish`, office),
      'startsOn',
      /already ran on Timetable/,
    );
    await ok(set(yearStart));
    await refused(
      call('POST', `/versions/${v.term2}/publish`, office),
      'startsOn',
      /already starts on/,
    );

    await ok(set(addDays(TODAY, 10)));
    const pub = await ok(call('POST', `/versions/${v.term2}/publish`, office));
    expect(pub).toMatchObject({
      status: 'published',
      state: 'upcoming',
      startsOn: addDays(TODAY, 10),
    });
    await conflict(call('POST', `/versions/${v.term2}/publish`, office), /already published/);
    expect(await version(v.first)).toMatchObject({ state: 'current', endsOn: addDays(TODAY, 9) });
    expect((await versions(teacher)).data.map((x) => x.name)).toEqual(['Term 2', 'Timetable']);
    expect((await versions(teacher)).defaultId).toBe(v.first);
    expect((await grid('6A', v.term2, teacher)).statusCode).toBe(200);
    expect(await audits('timetable.version.publish')).toBe(1);
  });

  it('an upcoming version can move or go; a started one can’t', async () => {
    const set = (id: string, name: string, startsOn: string | null) =>
      call('PUT', `/versions/${id}`, office, { name, startsOn });
    await refused(set(v.term2, 'Term 2', null), 'startsOn', /needs the day it starts/);
    await refused(set(v.term2, 'Term 2', addDays(TODAY, -2)), 'startsOn', /already ran/);
    expect(await ok(set(v.term2, 'Term 2', addDays(TODAY, 12)))).toMatchObject({
      startsOn: addDays(TODAY, 12),
    });
    // Same again: nothing written.
    const updates = await audits('timetable.version.update');
    await ok(set(v.term2, 'Term 2', addDays(TODAY, 12)));
    expect(await audits('timetable.version.update')).toBe(updates);

    // The live one: renaming is fine, its start and existence aren't.
    await ok(set(v.first, 'Term 1', yearStart));
    await refused(set(v.first, 'Term 1', addDays(yearStart, 1)), 'startsOn', /in use since/);
    await conflict(call('DELETE', `/versions/${v.first}`, office), /stays for history/);

    // An empty draft can't be published; drafts and upcoming versions can be removed.
    const empty = await ok(
      call('POST', '/versions', office, {
        name: 'Blank',
        copyFromId: null,
        startsOn: addDays(TODAY, 20),
      }),
      201,
    );
    expect(empty).toMatchObject({ bells: 0, lessons: 0 });
    await conflict(call('POST', `/versions/${empty.id}/publish`, office), /no bell schedule/);
    await ok(call('DELETE', `/versions/${empty.id}`, office));

    const spare = await ok(
      call('POST', '/versions', office, {
        name: 'Spare',
        copyFromId: v.term2,
        startsOn: addDays(TODAY, 15),
      }),
      201,
    );
    expect(spare).toMatchObject({ bells: 1, lessons: 2 });
    await ok(call('POST', `/versions/${spare.id}/publish`, office));
    await ok(call('DELETE', `/versions/${spare.id}`, office));
    expect((await versions()).data.map((x) => x.name)).toEqual(['Term 2', 'Term 1']);
    expect(await audits('timetable.version.delete')).toBe(2);
  });

  it('a version that has ended stays as it was', async () => {
    const now = await ok(
      call('POST', '/versions', office, { name: 'From today', startsOn: TODAY }),
      201,
    );
    await ok(call('POST', `/versions/${now.id}/publish`, office));
    const list = await versions();
    expect(list.defaultId).toBe(now.id);
    expect(await version(v.first)).toMatchObject({ state: 'past', endsOn: addDays(TODAY, -1) });
    expect(await version(now.id)).toMatchObject({ state: 'current', endsOn: addDays(TODAY, 11) });

    const b = (await bells(v.first)).data[0];
    await conflict(
      call('PUT', `/bell-schedules/${b.id}`, office, {
        name: 'Senior 2',
        isDefault: true,
        plans: b.plans,
      }),
      /ended on .* stays as it was/,
    );
    await conflict(put('6A', v.first, await p1(v.first), sub.ENG, staff.Ravi), /stays as it was/);
    await conflict(call('DELETE', `/versions/${now.id}`, office), /stays for history/);
    // The old week still reads as it was, without edit buttons.
    expect((await monP1('6A', v.first))[0]).toMatchObject({ teacher: { name: 'Meena' } });
    expect((await ok(grid('6A', v.first))).canManage).toBe(false);
    expect((await bells(v.first)).canManage).toBe(false);
    expect((await bells(now.id)).canManage).toBe(true);
  });

  it('a new year starts from the last bells, without lessons', async () => {
    const next = await ok(
      call('POST', '/versions', office, { yearId: nextYearId, name: 'Timetable' }),
      201,
    );
    expect(next).toMatchObject({ yearId: nextYearId, bells: 1, lessons: 0, status: 'draft' });
    // Term 2 starts last, so its earlier bell is the one carried.
    expect((await bells(next.id)).data[0].plans[0].periods[0].start).toBe('07:50');
    await refused(grid('6A', next.id), 'versionId', /another year/);
    const listed = await ok(call('GET', `/versions?yearId=${nextYearId}`, office));
    expect(listed.data.map((x: TtVersion) => x.name)).toEqual(['Timetable']);
  });
});
