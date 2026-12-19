import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { overlappingPapers, todayIst } from '@usms/shared';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Exams slice 1: exams per year and class date sheets (docs/modules/exams.md). */
let t: TestApp;
let admin: string;
let principal: string;
let office: string;
let teacher: string;
let acc: string;
let yearId: string;
let year: { startDate: string; endDate: string };
let class6: string;
let class7: string;
const sub = {} as Record<'ENG' | 'MATH' | 'SCI' | 'HIN' | 'SST' | 'CHEM', string>;

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const api = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

const START = addDays(TODAY, 20);
const END = addDays(TODAY, 33);
const halfYearly = () => ({
  yearId,
  name: 'Half-yearly',
  kind: 'term',
  startsOn: START,
  endsOn: END,
});
const fiveDays = () =>
  (['ENG', 'MATH', 'SCI', 'HIN', 'SST'] as const).map((code, i) => ({
    subjectId: sub[code],
    date: addDays(START, i),
    startTime: '09:30',
    durationMin: 180,
    maxMarks: 80,
    passMarks: 27,
  }));

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'exams']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;

  year = { startDate: addDays(TODAY, -60), endDate: addDays(TODAY, 300) };
  const y = Number(year.startDate.slice(0, 4));
  const res = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    ...year,
    makeCurrent: true,
  });
  expect(res.statusCode, res.body).toBe(201);
  yearId = res.json().id;
  // Papers are dated from today: no closed days, whatever the weekday.
  await api('PUT', `/academic-years/${yearId}/week`, admin, {
    weeklyOff: [],
    offSaturdays: [],
  });
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [
      { name: '6', sections: ['A'] },
      { name: '7', sections: ['A'] },
    ],
  });
  const classes = (await api('GET', '/academics/classes', admin)).json().data;
  class6 = classes[0].id;
  class7 = classes[1].id;
  const existing = (await api('GET', '/academics/subjects', admin)).json().data as Array<{
    id: string;
    code: string;
  }>;
  for (const [code, name] of [
    ['ENG', 'English'],
    ['MATH', 'Mathematics'],
    ['SCI', 'Science'],
    ['HIN', 'Hindi'],
    ['SST', 'Social Science'],
    ['CHEM', 'Chemistry'],
  ] as const) {
    const found = existing.find((s) => s.code === code);
    sub[code] = found
      ? found.id
      : (await api('POST', '/academics/subjects', admin, { code, name })).json().id;
  }
  for (const c of [class6, class7]) {
    const r = await api('PUT', `/academics/classes/${c}/subjects`, admin, {
      subjects: (['ENG', 'MATH', 'SCI', 'HIN', 'SST'] as const).map((k) => ({
        subjectId: sub[k],
        isOptional: k === 'HIN',
      })),
    });
    expect(r.statusCode, r.body).toBe(200);
  }
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('exams: the year’s exams', () => {
  let id: string;

  it('the office adds an exam; names are unique per year in any case; audited', async () => {
    expect((await api('POST', '/exams', teacher, halfYearly())).statusCode).toBe(403);
    const res = await api('POST', '/exams', office, halfYearly());
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({
      name: 'Half-yearly',
      kind: 'term',
      startsOn: START,
      endsOn: END,
      classes: 0,
      papers: 0,
    });
    id = res.json().id;
    const dup = await api('POST', '/exams', principal, { ...halfYearly(), name: 'HALF-YEARLY' });
    expect(dup.statusCode).toBe(400);
    expect(dup.json().errors[0].path).toBe('name');
    expect(
      await t.db.auditLog.count({ where: { action: 'exams.exam.create', entityId: id } }),
    ).toBe(1);
  });

  it('days must sit in the year, in order, up to 62 days', async () => {
    const bad = async (over: object) =>
      (await api('POST', '/exams', office, { ...halfYearly(), name: 'X exam', ...over }))
        .statusCode;
    expect(await bad({ startsOn: addDays(year.startDate, -1) })).toBe(400);
    expect(
      await bad({ endsOn: addDays(year.endDate, 1), startsOn: addDays(year.endDate, -2) }),
    ).toBe(400);
    expect(await bad({ endsOn: addDays(START, -1) })).toBe(400);
    expect(await bad({ endsOn: addDays(START, 62) })).toBe(400);
    expect(await bad({ kind: 'midterm' })).toBe(400);
  });

  it('lists the year’s exams by first day; teachers read; accountants are kept out', async () => {
    await api('POST', '/exams', office, {
      yearId,
      name: 'Unit Test 1',
      kind: 'unit_test',
      startsOn: addDays(TODAY, 2),
      endsOn: addDays(TODAY, 4),
    });
    const list = (await api('GET', '/exams', teacher)).json();
    expect(list.year.id).toBe(yearId);
    expect(list.canManage).toBe(false);
    expect(list.data.map((e: { name: string }) => e.name)).toEqual(['Unit Test 1', 'Half-yearly']);
    expect((await api('GET', '/exams', office)).json().canManage).toBe(true);
    expect((await api('GET', '/exams', acc)).statusCode).toBe(403);
    expect((await api('GET', `/exams?yearId=${crypto.randomUUID()}`, office)).statusCode).toBe(404);
  });

  describe('date sheet', () => {
    const put = (classId: string, papers: object[], token = office) =>
      api('PUT', `/exams/${id}/classes/${classId}/papers`, token, { papers });

    it('the office sets a class’s date sheet; teachers see it but cannot change it', async () => {
      expect((await put(class6, fiveDays(), teacher)).statusCode).toBe(403);
      const res = await put(class6, fiveDays());
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json().papers).toHaveLength(5);
      expect(res.json().papers[0]).toMatchObject({
        subjectId: sub.ENG,
        date: START,
        startTime: '09:30',
        durationMin: 180,
        maxMarks: 80,
        passMarks: 27,
      });
      const d = (await api('GET', `/exams/${id}`, teacher)).json();
      expect(d.canManage).toBe(false);
      expect(d.exam).toMatchObject({ classes: 1, papers: 5 });
      expect(d.classes.map((c: { label: string }) => c.label)).toEqual(['Class 6', 'Class 7']);
      expect(d.classes[0].subjects.map((s: { code: string }) => s.code)).toEqual([
        'ENG',
        'HIN',
        'MATH',
        'SCI',
        'SST',
      ]);
      expect(d.classes[1].papers).toEqual([]);
    });

    it('saving the same date sheet again changes nothing and is not audited', async () => {
      const before = await t.db.auditLog.count({ where: { action: 'exams.datesheet.update' } });
      expect((await put(class6, fiveDays())).statusCode).toBe(200);
      expect(await t.db.auditLog.count({ where: { action: 'exams.datesheet.update' } })).toBe(
        before,
      );
    });

    it('refuses bad rows and names the row', async () => {
      const rows = fiveDays();
      const [a, b, c] = [rows[0]!, rows[1]!, rows[2]!];
      const path = async (papers: object[]) => {
        const r = await put(class7, papers);
        expect(r.statusCode, r.body).toBe(400);
        return r.json().errors[0].path as string;
      };
      expect(await path([...rows, { ...a, subjectId: sub.CHEM }])).toBe('papers.5.subjectId');
      expect(await path([a, { ...b, subjectId: sub.ENG }])).toBe('papers.1.subjectId');
      expect(await path([a, { ...b, date: addDays(END, 1) }])).toBe('papers.1.date');
      expect(await path([{ ...a, passMarks: 81 }])).toBe('papers.0.passMarks');
      expect(await path([{ ...a, maxMarks: 0 }])).toBe('papers.0.maxMarks');
      expect(await path([{ ...a, maxMarks: 12.5 }])).toBe('papers.0.maxMarks');
      // Maths starts at 11:00 while English (09:30, 3 hours) is still running.
      expect(await path([a, { ...b, date: START, startTime: '11:00' }])).toBe('papers.0.startTime');
      // Afternoon paper the same day is fine; untimed papers never clash.
      const ok = await put(class7, [
        a,
        { ...b, date: START, startTime: '13:00', durationMin: 120 },
        { ...c, date: START, startTime: null, durationMin: null, passMarks: null },
      ]);
      expect(ok.statusCode, ok.body).toBe(200);
      expect(ok.json().papers.map((p: { startTime: string | null }) => p.startTime)).toEqual([
        '09:30',
        '13:00',
        null,
      ]);
    });

    it('a class of another year is not found; an empty list clears the sheet', async () => {
      expect((await put(crypto.randomUUID(), [])).statusCode).toBe(404);
      const cleared = await put(class7, []);
      expect(cleared.json().papers).toEqual([]);
      const audit = await t.db.auditLog.findFirstOrThrow({
        where: { action: 'exams.datesheet.update' },
        orderBy: { at: 'desc' },
      });
      expect(audit.after).toMatchObject({ class: 'Class 7', papers: [] });
    });
  });

  it('moving the exam’s days is refused while papers would fall outside', async () => {
    const res = await api('PATCH', `/exams/${id}`, office, { startsOn: addDays(START, 1) });
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toMatch(/1 paper falls outside/);
    expect(
      (await api('PATCH', `/exams/${id}`, office, { endsOn: addDays(START, -1) })).statusCode,
    ).toBe(400);
    const ok = await api('PATCH', `/exams/${id}`, office, {
      name: 'Half-yearly exam',
      endsOn: addDays(END, 2),
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({ name: 'Half-yearly exam', endsOn: addDays(END, 2) });
  });

  it('removing an exam removes its date sheets; audited', async () => {
    expect((await api('DELETE', `/exams/${id}`, teacher)).statusCode).toBe(403);
    expect((await api('DELETE', `/exams/${id}`, principal)).statusCode).toBe(200);
    expect(await t.db.examPaper.count({ where: { examId: id } })).toBe(0);
    expect((await api('GET', `/exams/${id}`, office)).statusCode).toBe(404);
    const audit = await t.db.auditLog.findFirstOrThrow({ where: { action: 'exams.exam.delete' } });
    expect(audit.before).toMatchObject({ name: 'Half-yearly exam', papers: 5 });
  });
});

describe('overlappingPapers', () => {
  it('flags timed papers that overlap on the same day only', () => {
    const p = (date: string, startTime: string | null, durationMin: number | null) => ({
      date,
      startTime,
      durationMin,
    });
    expect(
      overlappingPapers([
        p('2026-12-01', '09:00', 120),
        p('2026-12-01', '11:00', 60),
        p('2026-12-01', '10:30', null),
        p('2026-12-02', '09:30', 60),
        p('2026-12-01', null, null),
      ]),
    ).toEqual([0, 2]);
  });
});
