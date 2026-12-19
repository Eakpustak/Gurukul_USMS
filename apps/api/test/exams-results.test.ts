import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GRADE_PRESETS, todayIst } from '@usms/shared';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Exams slice 5: results made of weighted exams, worked out per section (exams.md §13 (5)–(7)). */
let t: TestApp;
let admin: string;
let office: string;
let principal: string;
let acc: string;
let classTeacherA: string;
let otherTeacher: string;
let yearId: string;
let class6: string;
let secA: string;
let secB: string;
const sub = {} as Record<'ENG' | 'MATH', string>;
const exam = {} as Record<'UT1' | 'HY', string>;
const paper = {} as Record<string, string>; // `${exam}:${subject}`
const kids: Record<string, string> = {};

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
type Mark = number | 'AB' | 'ML' | 'EX';
const enter = async (key: string, section: string, marks: Record<string, Mark>) => {
  const res = await api('PUT', `/exams/papers/${paper[key]}/sections/${section}/marks`, office, {
    marks: Object.entries(marks).map(([name, m]) => ({
      studentId: kids[name],
      marks: typeof m === 'number' ? m : null,
      code: typeof m === 'number' ? null : m,
    })),
  });
  expect(res.statusCode, res.body).toBe(200);
};
const sheet = async (resultId: string, token = office, sectionId = secA) => {
  const res = await api('GET', `/exams/results/${resultId}/sheet?sectionId=${sectionId}`, token);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};
type Row = {
  name: string;
  percent: number | null;
  grade: string | null;
  outcome: string | null;
  failedSubjects: number;
  cells: Array<{
    percent: number | null;
    marks: number | null;
    code: string | null;
    failed: boolean;
  }>;
};
const byName = (rows: Row[]): Record<string, Row> =>
  Object.fromEntries(rows.map((r) => [r.name.split(' ')[0], r]));

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'exams']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  const cta = await createUser(t.db, 'class_teacher');
  classTeacherA = (await login(t.app, cta.email)).token;
  otherTeacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;

  const start = addDays(TODAY, -60);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(TODAY, 300),
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  // Papers are dated from today: no closed days, whatever the weekday.
  await api('PUT', `/academic-years/${year.json().id}/week`, admin, {
    weeklyOff: [],
    offSaturdays: [],
  });
  yearId = year.json().id;
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '6', sections: ['A', 'B'] }],
  });
  const c = (await api('GET', '/academics/classes', admin)).json().data[0];
  class6 = c.id;
  secA = c.sections.find((s: { name: string }) => s.name === 'A').id;
  secB = c.sections.find((s: { name: string }) => s.name === 'B').id;
  for (const [code, name] of [
    ['ENG', 'English'],
    ['MATH', 'Mathematics'],
  ] as const)
    sub[code] = (await api('POST', '/academics/subjects', admin, { code, name })).json().id;
  await api('PUT', `/academics/classes/${class6}/subjects`, admin, {
    subjects: [{ subjectId: sub.ENG }, { subjectId: sub.MATH }],
  });
  for (const [name, sectionId, rollNo] of [
    ['Asha', secA, 1],
    ['Bilal', secA, 2],
    ['Chitra', secA, 3],
    ['Dev', secB, 1],
  ] as const) {
    const res = await api('POST', '/students', admin, {
      student: { firstName: name, gender: 'female', dob: '2014-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone: '9000066666', relation: 'mother' }],
      enrollment: { sectionId, rollNo },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids[name] = res.json().id;
  }
  const staff = (
    await api('POST', '/staff', admin, { firstName: 'Kavya', gender: 'female', designation: 'TGT' })
  ).json();
  await t.db.staff.update({ where: { id: staff.id }, data: { userId: cta.id } });
  const ct = await api('PUT', `/staff/${staff.id}/class-teacher`, admin, { sectionIds: [secA] });
  expect(ct.statusCode, ct.body).toBe(200);

  for (const [key, name, kind, from, max, pass] of [
    ['UT1', 'Unit Test 1', 'unit_test', -20, 20, 7],
    ['HY', 'Half-yearly', 'term', -10, 80, 27],
  ] as const) {
    const e = await api('POST', '/exams', office, {
      yearId,
      name,
      kind,
      startsOn: addDays(TODAY, from),
      endsOn: addDays(TODAY, from + 5),
    });
    expect(e.statusCode, e.body).toBe(201);
    exam[key] = e.json().id;
    const ds = await api('PUT', `/exams/${exam[key]}/classes/${class6}/papers`, office, {
      papers: (['ENG', 'MATH'] as const).map((s, i) => ({
        subjectId: sub[s],
        date: addDays(TODAY, from + i),
        maxMarks: max,
        passMarks: pass,
      })),
    });
    expect(ds.statusCode, ds.body).toBe(200);
    for (const p of ds.json().papers as Array<{ id: string; subjectId: string }>)
      paper[`${key}:${p.subjectId === sub.ENG ? 'ENG' : 'MATH'}`] = p.id;
  }
  const scale = await api('POST', '/exams/grade-scales', office, {
    name: GRADE_PRESETS[0]!.name,
    bands: GRADE_PRESETS[0]!.bands,
  });
  expect(scale.statusCode, scale.body).toBe(201);
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  await t.close();
});

describe('exams: defining results', () => {
  let hy: string;
  let term: string;

  it('lists the year’s exams to build from; teachers read, accountants can’t', async () => {
    const res = await api('GET', '/exams/results', classTeacherA);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      data: [],
      exams: [{ name: 'Unit Test 1' }, { name: 'Half-yearly' }],
      canManage: false,
      canView: true,
    });
    expect((await api('GET', '/exams/results', acc)).statusCode).toBe(403);
    expect(
      (
        await api('POST', '/exams/results', classTeacherA, {
          yearId,
          name: 'Half-yearly',
          parts: [{ examIds: [exam.HY], weight: 100 }],
        })
      ).statusCode,
    ).toBe(403);
  });

  it('refuses weights not adding to 100, an exam twice, best of N ≥ exams, other exams', async () => {
    const bad = async (parts: object[], path: string) => {
      const res = await api('POST', '/exams/results', office, { yearId, name: 'Bad', parts });
      expect(res.statusCode, res.body).toBe(400);
      expect(JSON.stringify(res.json().errors)).toContain(path);
    };
    await bad([{ examIds: [exam.HY], weight: 90 }], 'parts');
    await bad(
      [
        { examIds: [exam.HY], weight: 50 },
        { examIds: [exam.HY], weight: 50 },
      ],
      'parts.1.examIds',
    );
    await bad([{ examIds: [exam.HY, exam.UT1], weight: 100, bestOf: 2 }], 'parts.0.bestOf');
    await bad([{ examIds: [yearId], weight: 100 }], 'parts.0.examIds');
  });

  it('adds a one-exam result and a weighted one; names are unique in any case; audited', async () => {
    const one = await api('POST', '/exams/results', office, {
      yearId,
      name: 'Half-yearly',
      parts: [{ examIds: [exam.HY], weight: 100 }],
    });
    expect(one.statusCode, one.body).toBe(201);
    hy = one.json().id;
    const two = await api('POST', '/exams/results', office, {
      yearId,
      name: 'Term 1',
      parts: [
        { examIds: [exam.UT1], weight: 10 },
        { examIds: [exam.HY], weight: 90 },
      ],
    });
    expect(two.statusCode, two.body).toBe(201);
    term = two.json().id;
    expect(two.json().parts).toEqual([
      { weight: 10, bestOf: null, exams: [{ id: exam.UT1, name: 'Unit Test 1' }] },
      { weight: 90, bestOf: null, exams: [{ id: exam.HY, name: 'Half-yearly' }] },
    ]);
    const dup = await api('POST', '/exams/results', office, {
      yearId,
      name: 'term 1',
      parts: [{ examIds: [exam.HY], weight: 100 }],
    });
    expect(dup.statusCode).toBe(400);
    expect(dup.json().errors[0].path).toMatch(/name/);

    const audits = () =>
      t.db.auditLog.count({ where: { action: 'exams.result.update', entityId: term } });
    const n = await audits();
    const same = await api('PUT', `/exams/results/${term}`, office, {
      name: 'Term 1',
      parts: [
        { examIds: [exam.UT1], weight: 10 },
        { examIds: [exam.HY], weight: 90 },
      ],
    });
    expect(same.statusCode, same.body).toBe(200);
    expect(await audits()).toBe(n);
    expect(
      await t.db.auditLog.count({
        where: { action: 'exams.result.create', entityId: { in: [hy, term] } },
      }),
    ).toBe(2);
  });

  it('an exam in a result can’t be removed', async () => {
    const res = await api('DELETE', `/exams/${exam.UT1}`, office);
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toMatch(/part of Term 1/);
  });

  describe('result sheets', () => {
    it('marks missing → pending; everyone marked → pass, compartment, fail', async () => {
      await enter('HY:ENG', secA, { Asha: 60, Bilal: 20 });
      let s = await sheet(hy);
      expect(s).toMatchObject({
        section: { classLabel: 'Class 6', sectionName: 'A' },
        subjects: [{ code: 'ENG' }, { code: 'MATH' }],
        scale: { name: GRADE_PRESETS[0]!.name },
        rules: { overallPassPercent: 33, compartmentMaxPapers: 2 },
        sheets: { total: 2, locked: 0 },
        singleExam: true,
      });
      expect(s.rows.every((r: Row) => r.outcome === 'pending')).toBe(true);

      await enter('HY:ENG', secA, { Chitra: 'AB' });
      await enter('HY:MATH', secA, { Asha: 70, Bilal: 50, Chitra: 'ML' });
      s = await sheet(hy);
      const r = byName(s.rows);
      expect(r.Asha).toMatchObject({ percent: 81.25, grade: 'A2', outcome: 'pass' });
      expect(r.Asha!.cells.map((c) => [c.marks, c.percent])).toEqual([
        [60, 75],
        [70, 87.5],
      ]);
      expect(r.Bilal).toMatchObject({ percent: 43.75, failedSubjects: 1, outcome: 'compartment' });
      expect(r.Bilal!.cells[0]).toMatchObject({ marks: 20, failed: true });
      expect(r.Chitra).toMatchObject({ percent: 0, outcome: 'fail', grade: 'E' });
      expect(r.Chitra!.cells.map((c) => [c.code, c.percent])).toEqual([
        ['AB', 0],
        ['ML', null],
      ]);
    });

    it('weighted: UT 1 10 % + Half-yearly 90 %', async () => {
      await enter('UT1:ENG', secA, { Asha: 20, Bilal: 10, Chitra: 14 });
      await enter('UT1:MATH', secA, { Asha: 10, Bilal: 'EX', Chitra: 7 });
      const s = await sheet(term);
      expect(s.singleExam).toBe(false);
      expect(s.sheets).toEqual({ total: 4, locked: 0 });
      const r = byName(s.rows);
      // ENG 0.1 × 100 + 0.9 × 75 = 77.5; MATH 0.1 × 50 + 0.9 × 87.5 = 83.75.
      expect(r.Asha!.cells.map((c) => [c.percent, c.marks])).toEqual([
        [77.5, null],
        [83.75, null],
      ]);
      expect(r.Asha).toMatchObject({ outcome: 'pass' });
      // MATH: UT 1 exempt → the half-yearly alone (62.5).
      expect(r.Bilal!.cells[1]!.percent).toBe(62.5);
    });

    it('counts locked mark sheets', async () => {
      const url = `/exams/papers/${paper['HY:ENG']}/sections/${secA}/status`;
      for (const [token, action] of [
        [office, 'submit'],
        [principal, 'check'],
        [principal, 'lock'],
      ] as const) {
        const res = await api('POST', url, token, { action });
        expect(res.statusCode, res.body).toBe(200);
      }
      expect((await sheet(hy)).sheets).toEqual({ total: 2, locked: 1 });
    });

    it('class teachers see their own section only; other teachers none', async () => {
      const s = await sheet(hy, classTeacherA);
      expect(s.sections.map((x: { sectionName: string }) => x.sectionName)).toEqual(['A']);
      const b = await api('GET', `/exams/results/${hy}/sheet?sectionId=${secB}`, classTeacherA);
      expect(b.statusCode).toBe(403);
      const none = await api('GET', `/exams/results/${hy}/sheet`, otherTeacher);
      expect(none.statusCode, none.body).toBe(200);
      expect(none.json()).toMatchObject({ sections: [], section: null, rows: [] });
      expect((await api('GET', `/exams/results/${hy}/sheet`, acc)).statusCode).toBe(403);
      const all = await api('GET', `/exams/results/${hy}/sheet`, office);
      expect(all.json().sections.map((x: { sectionName: string }) => x.sectionName)).toEqual([
        'A',
        'B',
      ]);
      expect(
        (await api('GET', `/exams/results/${hy}/sheet?sectionId=${yearId}`, office)).statusCode,
      ).toBe(404);
    });

    it('a result is removed (marks stay), audited', async () => {
      const res = await api('DELETE', `/exams/results/${term}`, office);
      expect(res.statusCode, res.body).toBe(200);
      expect(
        await t.db.auditLog.count({ where: { action: 'exams.result.delete', entityId: term } }),
      ).toBe(1);
      expect((await api('GET', `/exams/results/${term}/sheet`, office)).statusCode).toBe(404);
      expect(await t.db.examMark.count()).toBeGreaterThan(0);
    });
  });
});
