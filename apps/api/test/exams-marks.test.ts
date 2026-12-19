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

/** Exams slice 2: marks entry per paper and section (docs/modules/exams.md, rules §13). */
let t: TestApp;
let admin: string;
let office: string;
let acc: string;
let mathsTeacher: string;
let classTeacherB: string;
let otherTeacher: string;
let principal: string;
let classTeacherA: string;
const ids = {} as Record<'maths' | 'ctA', string>;
let examId: string;
let class6: string;
let secA: string;
let secB: string;
const sub = {} as Record<'ENG' | 'MATH', string>;
const kids: Record<string, string> = {};
const paper = {} as Record<'ENG' | 'MATH', string>;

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
const sheetUrl = (p: 'ENG' | 'MATH', section: string) =>
  `/exams/papers/${paper[p]}/sections/${section}/marks`;
const dateSheet = (over: Partial<Record<'ENG' | 'MATH', object | null>> = {}) => ({
  papers: (
    [
      ['ENG', { subjectId: sub.ENG, date: addDays(TODAY, 3), maxMarks: 40, passMarks: 13 }],
      ['MATH', { subjectId: sub.MATH, date: addDays(TODAY, -1), maxMarks: 40, passMarks: 13 }],
    ] as const
  )
    .map(([k, v]) => (k in over ? over[k] && { ...v, ...over[k] } : v))
    .filter(Boolean),
});
const staffFor = async (userId: string, first: string) => {
  const s = (
    await api('POST', '/staff', admin, { firstName: first, gender: 'female', designation: 'TGT' })
  ).json();
  await t.db.staff.update({ where: { id: s.id }, data: { userId } });
  return s.id as string;
};
const auditCount = () => t.db.auditLog.count({ where: { action: 'exams.marks.update' } });

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'exams']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  const mt = await createUser(t.db, 'teacher');
  mathsTeacher = (await login(t.app, mt.email)).token;
  const ctb = await createUser(t.db, 'class_teacher');
  classTeacherB = (await login(t.app, ctb.email)).token;
  otherTeacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  const cta = await createUser(t.db, 'teacher');
  classTeacherA = (await login(t.app, cta.email)).token;
  ids.maths = mt.id;
  ids.ctA = cta.id;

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
  const teach = await api('PUT', `/staff/${await staffFor(mt.id, 'Meena')}/subjects`, admin, {
    assignments: [{ sectionId: secA, subjectId: sub.MATH }],
  });
  expect(teach.statusCode, teach.body).toBe(200);
  const ct = await api('PUT', `/staff/${await staffFor(ctb.id, 'Ravi')}/class-teacher`, admin, {
    sectionIds: [secB],
  });
  expect(ct.statusCode, ct.body).toBe(200);
  const ctA = await api('PUT', `/staff/${await staffFor(cta.id, 'Kavya')}/class-teacher`, admin, {
    sectionIds: [secA],
  });
  expect(ctA.statusCode, ctA.body).toBe(200);

  const exam = await api('POST', '/exams', office, {
    yearId: year.json().id,
    name: 'Unit Test 1',
    kind: 'unit_test',
    startsOn: addDays(TODAY, -5),
    endsOn: addDays(TODAY, 5),
  });
  expect(exam.statusCode, exam.body).toBe(201);
  examId = exam.json().id;
  const ds = await api('PUT', `/exams/${examId}/classes/${class6}/papers`, office, dateSheet());
  expect(ds.statusCode, ds.body).toBe(200);
  for (const p of ds.json().papers as Array<{ id: string; subjectId: string }>)
    paper[p.subjectId === sub.ENG ? 'ENG' : 'MATH'] = p.id;
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  await t.close();
});

describe('exams: who enters which mark sheet', () => {
  const sheets = async (token: string) => {
    const res = await api('GET', `/exams/${examId}/mark-sheets`, token);
    expect(res.statusCode, res.body).toBe(200);
    return (
      res.json().data as Array<{ subject: { code: string }; sectionName: string; students: number }>
    ).map((s) => `${s.sectionName}:${s.subject.code}:${s.students}`);
  };

  it('subject teacher: own subject and section; class teacher: every subject of their section', async () => {
    expect(await sheets(office)).toEqual(['A:MATH:3', 'A:ENG:3', 'B:MATH:1', 'B:ENG:1']);
    expect(await sheets(mathsTeacher)).toEqual(['A:MATH:3']);
    expect(await sheets(classTeacherB)).toEqual(['B:MATH:1', 'B:ENG:1']);
    expect(await sheets(otherTeacher)).toEqual([]);
    expect((await api('GET', `/exams/${examId}/mark-sheets`, acc)).statusCode).toBe(403);
  });

  it("a sheet outside the teacher's scope is refused; a section of another class is not found", async () => {
    expect((await api('GET', sheetUrl('ENG', secA), mathsTeacher)).statusCode).toBe(403);
    expect((await api('GET', sheetUrl('MATH', secB), mathsTeacher)).statusCode).toBe(403);
    const none = `/exams/papers/${paper.MATH}/sections/${examId}/marks`;
    expect((await api('GET', none, office)).statusCode).toBe(404);
    const res = await api('GET', sheetUrl('MATH', secA), mathsTeacher);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      sheet: { maxMarks: 40, students: 3, entered: 0, sectionName: 'A', classLabel: 'Class 6' },
      passMarks: 13,
      halfMarks: false,
      open: true,
    });
    expect(res.json().rows.map((r: { name: string }) => r.name.split(' ')[0])).toEqual([
      'Asha',
      'Bilal',
      'Chitra',
    ]);
  });
});

describe('exams: entering marks', () => {
  it('marks open on the day of the paper', async () => {
    const res = await api('PUT', sheetUrl('ENG', secA), office, {
      marks: [{ studentId: kids.Asha, marks: 30, code: null }],
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toMatch(/Marks open on/);
    expect((await api('GET', sheetUrl('ENG', secA), office)).json().open).toBe(false);
  });

  it('the subject teacher saves marks and codes; audited once; the same again changes nothing', async () => {
    const body = {
      marks: [
        { studentId: kids.Asha, marks: 35, code: null },
        { studentId: kids.Bilal, marks: null, code: 'AB' },
        { studentId: kids.Chitra, marks: 40, code: null },
      ],
    };
    const before = await auditCount();
    const res = await api('PUT', sheetUrl('MATH', secA), mathsTeacher, body);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().sheet.entered).toBe(3);
    expect(res.json().rows.map((r: { marks: number | null; code: string | null }) => r)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ studentId: kids.Bilal, marks: null, code: 'AB' }),
        expect.objectContaining({ studentId: kids.Asha, marks: 35, code: null }),
      ]),
    );
    expect(await auditCount()).toBe(before + 1);
    expect((await api('PUT', sheetUrl('MATH', secA), mathsTeacher, body)).statusCode).toBe(200);
    expect(await auditCount()).toBe(before + 1);
    const list = (await api('GET', `/exams/${examId}/mark-sheets`, mathsTeacher)).json().data;
    expect(list[0]).toMatchObject({ students: 3, entered: 3 });
  });

  it('refuses over max, halves when the school counts whole marks, students of other sections', async () => {
    const one = (m: object) => api('PUT', sheetUrl('MATH', secA), mathsTeacher, { marks: [m] });
    let res = await one({ studentId: kids.Asha, marks: 41, code: null });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors[0]).toMatchObject({ path: 'marks.0.marks', message: 'More than 40' });
    res = await one({ studentId: kids.Asha, marks: 32.5, code: null });
    expect(res.json().errors[0].message).toBe('Whole marks only');
    res = await one({ studentId: kids.Dev, marks: 20, code: null });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors[0].path).toBe('marks.0.studentId');
    res = await one({ studentId: kids.Asha, marks: 20, code: 'AB' });
    expect(res.statusCode).toBe(400);
    res = await api('PUT', sheetUrl('MATH', secA), otherTeacher, {
      marks: [{ studentId: kids.Asha, marks: 1, code: null }],
    });
    expect(res.statusCode).toBe(403);
  });

  it('clearing a row removes the mark', async () => {
    const res = await api('PUT', sheetUrl('MATH', secA), mathsTeacher, {
      marks: [{ studentId: kids.Chitra, marks: null, code: null }],
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().sheet.entered).toBe(2);
    expect(await t.db.examMark.count({ where: { studentId: kids.Chitra } })).toBe(0);
  });

  it('half marks: a school setting the office changes; can’t go back to whole while halves exist', async () => {
    expect(
      (await api('PUT', '/exams/settings', mathsTeacher, { halfMarks: true })).statusCode,
    ).toBe(403);
    let res = await api('PUT', '/exams/settings', office, { halfMarks: true });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ halfMarks: true, canManage: true });
    const half = { marks: [{ studentId: kids.Chitra, marks: 32.5, code: null }] };
    expect((await api('PUT', sheetUrl('MATH', secA), mathsTeacher, half)).statusCode).toBe(200);
    res = await api('PUT', '/exams/settings', office, { halfMarks: false });
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toMatch(/1 mark has a half/);
    await api('PUT', sheetUrl('MATH', secA), mathsTeacher, {
      marks: [{ studentId: kids.Chitra, marks: 33, code: null }],
    });
    expect((await api('PUT', '/exams/settings', office, { halfMarks: false })).statusCode).toBe(
      200,
    );
    expect(
      await t.db.auditLog.count({ where: { action: 'exams.settings.update' } }),
    ).toBeGreaterThanOrEqual(2);
  });
});

describe('exams: marks keep their paper', () => {
  it("the date sheet can't drop a paper with marks or lower its max below them", async () => {
    const url = `/exams/${examId}/classes/${class6}/papers`;
    let res = await api('PUT', url, office, dateSheet({ MATH: null }));
    expect(res.statusCode).toBe(409);
    res = await api('PUT', url, office, dateSheet({ MATH: { maxMarks: 30, passMarks: 10 } }));
    expect(res.statusCode).toBe(400);
    expect(res.json().errors[0].path).toBe('papers.1.maxMarks');
    // Other changes keep the paper (and its marks) in place.
    res = await api('PUT', url, office, dateSheet({ MATH: { startTime: '10:00', maxMarks: 50 } }));
    expect(res.statusCode, res.body).toBe(200);
    const math = res.json().papers.find((p: { subjectId: string }) => p.subjectId === sub.MATH);
    expect(math.id).toBe(paper.MATH);
    expect(await t.db.examMark.count({ where: { paperId: paper.MATH } })).toBe(3);
  });

  it("an exam with marks can't be removed", async () => {
    const res = await api('DELETE', `/exams/${examId}`, office);
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toMatch(/3 marks entered/);
  });
});

describe('exams: submit → check → lock (exams.md §13 (3))', () => {
  const act = (token: string, action: string, reason?: string) =>
    api('POST', `/exams/papers/${paper.MATH}/sections/${secA}/status`, token, { action, reason });
  const notes = (userId: string, type: string) =>
    t.db.notification.count({ where: { userId, type } });

  it('a sheet can be submitted only once its day has come and everyone has a mark', async () => {
    let res = await api('POST', `/exams/papers/${paper.ENG}/sections/${secA}/status`, office, {
      action: 'submit',
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toMatch(/Marks open on/);
    await api('PUT', sheetUrl('MATH', secA), mathsTeacher, {
      marks: [{ studentId: kids.Chitra, marks: null, code: null }],
    });
    res = await act(mathsTeacher, 'submit');
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toMatch(/1 student has no mark yet/);
    await api('PUT', sheetUrl('MATH', secA), mathsTeacher, {
      marks: [{ studentId: kids.Chitra, marks: null, code: 'ML' }],
    });
  });

  it('the subject teacher submits; marks freeze; the class teacher is told', async () => {
    const res = await act(mathsTeacher, 'submit');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      sheet: { status: 'submitted' },
      canEdit: false,
      actions: [],
      submitted: { by: expect.any(String) },
      checked: null,
    });
    const put = await api('PUT', sheetUrl('MATH', secA), mathsTeacher, {
      marks: [{ studentId: kids.Asha, marks: 36, code: null }],
    });
    expect(put.statusCode).toBe(409);
    expect(put.json().detail).toMatch(/submitted/);
    expect(await notes(ids.ctA, 'exams.sheet.submitted')).toBe(1);
    expect((await act(mathsTeacher, 'submit')).statusCode).toBe(409);
    const list = (await api('GET', `/exams/${examId}/mark-sheets`, office)).json().data;
    expect(list[0]).toMatchObject({
      subject: { code: 'MATH' },
      sectionName: 'A',
      status: 'submitted',
    });
  });

  it('the class teacher sends it back with a reason; the subject teacher fixes and resubmits', async () => {
    expect((await api('GET', sheetUrl('MATH', secA), classTeacherA)).json().actions).toEqual([
      'check',
      'return',
    ]);
    let res = await act(classTeacherA, 'return');
    expect(res.statusCode).toBe(400);
    expect(res.json().errors[0].path).toBe('reason');
    res = await act(classTeacherA, 'return', 'Chitra was present; please recheck');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      sheet: { status: 'draft' },
      note: 'Chitra was present; please recheck',
      submitted: null,
    });
    expect(await notes(ids.maths, 'exams.sheet.return')).toBe(1);
    const fix = await api('PUT', sheetUrl('MATH', secA), mathsTeacher, {
      marks: [{ studentId: kids.Chitra, marks: 31, code: null }],
    });
    expect(fix.statusCode, fix.body).toBe(200);
    res = await act(mathsTeacher, 'submit');
    expect(res.json()).toMatchObject({ sheet: { status: 'submitted' }, note: null });
    expect(await notes(ids.ctA, 'exams.sheet.submitted')).toBe(2);
  });

  it('the class teacher checks; only the principal locks; max and pass marks are frozen', async () => {
    expect((await act(otherTeacher, 'check')).statusCode).toBe(403);
    let res = await act(classTeacherA, 'check');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ sheet: { status: 'checked' }, actions: [] });
    expect((await act(classTeacherA, 'lock')).statusCode).toBe(403);
    expect((await act(office, 'lock')).statusCode).toBe(403);
    const ds = await api(
      'PUT',
      `/exams/${examId}/classes/${class6}/papers`,
      office,
      dateSheet({ MATH: { startTime: '10:00', maxMarks: 60 } }),
    );
    expect(ds.statusCode).toBe(400);
    expect(ds.json().errors[0].message).toMatch(/submitted/);
    expect((await api('GET', sheetUrl('MATH', secA), principal)).json().actions).toEqual([
      'lock',
      'return',
    ]);
    res = await act(principal, 'lock');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      sheet: { status: 'locked' },
      actions: ['unlock'],
      submitted: { by: expect.any(String) },
      checked: { by: expect.any(String) },
      locked: { by: expect.any(String) },
    });
    const put = await api('PUT', sheetUrl('MATH', secA), principal, {
      marks: [{ studentId: kids.Asha, marks: 36, code: null }],
    });
    expect(put.statusCode).toBe(409);
    expect(put.json().detail).toMatch(/locked/);
  });

  it('the principal unlocks with a reason, audited; marks open again', async () => {
    expect((await act(principal, 'unlock')).statusCode).toBe(400);
    const res = await act(principal, 'unlock', 'Re-totalling asked by a parent');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ sheet: { status: 'draft' }, locked: null, checked: null });
    expect(await notes(ids.maths, 'exams.sheet.unlock')).toBe(1);
    const put = await api('PUT', sheetUrl('MATH', secA), mathsTeacher, {
      marks: [{ studentId: kids.Asha, marks: 36, code: null }],
    });
    expect(put.statusCode, put.body).toBe(200);
    const audit = await t.db.auditLog.findMany({
      where: { action: { startsWith: 'exams.sheet.' }, entityId: paper.MATH },
      orderBy: { at: 'asc' },
    });
    expect(audit.map((a) => a.action)).toEqual([
      'exams.sheet.submit',
      'exams.sheet.return',
      'exams.sheet.submit',
      'exams.sheet.check',
      'exams.sheet.lock',
      'exams.sheet.unlock',
    ]);
    expect(audit.at(-1)!.after).toMatchObject({ reason: 'Re-totalling asked by a parent' });
  });
});
