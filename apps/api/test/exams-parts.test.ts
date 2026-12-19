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

/** Exams slice 10: paper parts (exams.md §13 (1), (25)–(28)). */
let t: TestApp;
let admin: string;
let office: string;
let principal: string;
let examId: string;
let classId: string;
let secA: string;
let sci: string;
let eng: string;
let paperSci: string;
let paperEng: string;
const kids: Record<string, string> = {};

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const api = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  token?: string,
  payload?: object,
) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: token ? bearer(token) : {},
    payload,
  });
const PARTS = [
  { name: 'Theory', maxMarks: 70 },
  { name: 'Practical', maxMarks: 30 },
];
const papers = (sciParts: object[], sciMax = 100) =>
  api('PUT', `/exams/${examId}/classes/${classId}/papers`, office, {
    papers: [
      {
        subjectId: sci,
        date: addDays(TODAY, -3),
        maxMarks: sciMax,
        passMarks: 33,
        parts: sciParts,
      },
      { subjectId: eng, date: addDays(TODAY, -2), maxMarks: 80, passMarks: 27 },
    ],
  });
const sheetUrl = (paperId: string) => `/exams/papers/${paperId}/sections/${secA}/marks`;
const part = (p: number, marks: number | null, code: 'AB' | 'ML' | 'EX' | null = null) => ({
  part: p,
  marks,
  code,
});
const putParts = (rows: Array<[string, ReturnType<typeof part>[]]>) =>
  api('PUT', sheetUrl(paperSci), office, {
    marks: rows.map(([name, parts]) => ({
      studentId: kids[name],
      marks: null,
      code: null,
      parts,
    })),
  });
type Row = {
  studentId: string;
  marks: number | null;
  code: string | null;
  parts: Array<{ marks: number | null; code: string | null }> | null;
};
const rowsOf = (body: { rows: Row[] }) =>
  Object.fromEntries(
    Object.entries(kids).map(([n, id]) => [n, body.rows.find((r) => r.studentId === id)!]),
  );

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'exams']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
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
    classes: [{ name: '5', sections: ['A'] }],
  });
  const c = (await api('GET', '/academics/classes', admin)).json().data[0];
  classId = c.id;
  secA = c.sections[0].id;
  sci = (await api('POST', '/academics/subjects', admin, { code: 'SCI', name: 'Science' })).json()
    .id;
  eng = (await api('POST', '/academics/subjects', admin, { code: 'ENG', name: 'English' })).json()
    .id;
  await api('PUT', `/academics/classes/${classId}/subjects`, admin, {
    subjects: [{ subjectId: sci }, { subjectId: eng }],
  });
  for (const [name, phone, rollNo] of [
    ['Asha', '9876509871', 1],
    ['Bilal', '9876509872', 2],
    ['Chitra', '9876509873', 3],
    ['Dev', '9876509874', 4],
  ] as const) {
    const res = await api('POST', '/students', admin, {
      student: { firstName: name, gender: 'female', dob: '2016-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone, relation: 'mother' }],
      enrollment: { sectionId: secA, rollNo },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids[name] = res.json().id;
  }
  const exam = await api('POST', '/exams', office, {
    yearId: year.json().id,
    name: 'Term 1',
    kind: 'term',
    startsOn: addDays(TODAY, -5),
    endsOn: addDays(TODAY, -1),
  });
  expect(exam.statusCode, exam.body).toBe(201);
  examId = exam.json().id;
});

afterAll(async () => {
  await api('PUT', '/exams/settings', office, { halfMarks: false });
  await resetSchoolData(t.db);
  await t.close();
});

describe('exams: paper parts on the date sheet', () => {
  it('parts add up to the paper; one part or a wrong sum is refused', async () => {
    const one = await papers([{ name: 'Theory', maxMarks: 100 }]);
    expect(one.statusCode).toBe(400);
    const sum = await papers([
      { name: 'Theory', maxMarks: 70 },
      { name: 'Practical', maxMarks: 20 },
    ]);
    expect(sum.statusCode).toBe(400);
    expect(sum.body).toContain('The parts add up to 90, not 100');
    const ok = await papers(PARTS);
    expect(ok.statusCode, ok.body).toBe(200);
    const sciPaper = ok.json().papers.find((p: { subjectId: string }) => p.subjectId === sci);
    const engPaper = ok.json().papers.find((p: { subjectId: string }) => p.subjectId === eng);
    expect(sciPaper.parts).toEqual(PARTS);
    expect(engPaper.parts).toEqual([]);
    paperSci = sciPaper.id;
    paperEng = engPaper.id;
  });
});

describe('exams: marks part by part', () => {
  it('the grid shows the parts; papers take parts or whole marks, not the other', async () => {
    const sheet = await api('GET', sheetUrl(paperSci), office);
    expect(sheet.statusCode, sheet.body).toBe(200);
    expect(sheet.json().parts).toEqual(PARTS);
    expect(rowsOf(sheet.json()).Asha!.parts).toEqual([
      { marks: null, code: null },
      { marks: null, code: null },
    ]);
    const whole = await api('PUT', sheetUrl(paperSci), office, {
      marks: [{ studentId: kids.Asha, marks: 60, code: null }],
    });
    expect(whole.statusCode).toBe(400);
    expect(whole.body).toContain('part by part');
    const onPlain = await api('PUT', sheetUrl(paperEng), office, {
      marks: [{ studentId: kids.Asha, marks: null, code: null, parts: [part(0, 10)] }],
    });
    expect(onPlain.statusCode).toBe(400);
    expect((await putParts([['Asha', [part(0, 71)]]])).body).toContain('More than 70');
    expect((await putParts([['Asha', [part(1, 25.5)]]])).body).toContain('Whole marks only');
    expect((await putParts([['Asha', [part(2, 5)]]])).statusCode).toBe(400);
  });

  it('the paper is the parts added up; AB counts 0; partial or mixed ML stays pending', async () => {
    const res = await putParts([
      ['Asha', [part(0, 52), part(1, 25)]],
      ['Bilal', [part(0, 40)]],
      ['Chitra', [part(0, null, 'AB'), part(1, null, 'AB')]],
      ['Dev', [part(0, null, 'ML'), part(1, 20)]],
    ]);
    expect(res.statusCode, res.body).toBe(200);
    const r = rowsOf(res.json());
    expect(r.Asha).toMatchObject({ marks: 77, code: null });
    expect(r.Bilal).toMatchObject({
      marks: null,
      code: null,
      parts: [
        { marks: 40, code: null },
        { marks: null, code: null },
      ],
    });
    expect(r.Chitra).toMatchObject({ marks: null, code: 'AB' });
    expect(r.Dev).toMatchObject({ marks: null, code: null });
    expect(res.json().sheet.entered).toBe(2);
    const submit = await api('POST', `${sheetUrl(paperSci).replace('/marks', '/status')}`, office, {
      action: 'submit',
    });
    expect(submit.statusCode).toBe(409);
    expect(submit.json().detail).toMatch(/2 students have no mark for the paper yet/);
  });

  it('half marks in parts count when turning half marks off', async () => {
    expect((await api('PUT', '/exams/settings', office, { halfMarks: true })).statusCode).toBe(200);
    const res = await putParts([['Bilal', [part(1, 10.5)]]]);
    expect(res.statusCode, res.body).toBe(200);
    expect(rowsOf(res.json()).Bilal).toMatchObject({ marks: 50.5, code: null });
    expect((await api('PUT', '/exams/settings', office, { halfMarks: false })).statusCode).toBe(
      409,
    );
    await putParts([['Bilal', [part(1, 10)]]]);
    expect((await api('PUT', '/exams/settings', office, { halfMarks: false })).statusCode).toBe(
      200,
    );
  });

  it('fixing the pending rows lets the sheet go; a part cleared makes it pending again', async () => {
    const res = await putParts([['Dev', [part(1, null, 'ML')]]]);
    expect(rowsOf(res.json()).Dev).toMatchObject({ marks: null, code: 'ML' });
    const cleared = await putParts([['Asha', [part(1, null)]]]);
    expect(rowsOf(cleared.json()).Asha).toMatchObject({ marks: null, code: null });
    const back = await putParts([['Asha', [part(1, 25)]]]);
    expect(rowsOf(back.json()).Asha).toMatchObject({ marks: 77 });
    const status = (token: string, action: string) =>
      api('POST', sheetUrl(paperSci).replace('/marks', '/status'), token, { action });
    expect((await status(office, 'submit')).statusCode).toBe(200);
    expect((await status(principal, 'check')).statusCode).toBe(200);
    expect((await status(principal, 'lock')).statusCode).toBe(200);
  });

  it('with marks in, the split is fixed but parts can be renamed', async () => {
    const resplit = await papers([
      { name: 'Theory', maxMarks: 80 },
      { name: 'Practical', maxMarks: 20 },
    ]);
    expect(resplit.statusCode).toBe(400);
    expect(resplit.body).toContain('parts can’t change');
    const renamed = await papers([
      { name: 'Written', maxMarks: 70 },
      { name: 'Lab', maxMarks: 30 },
    ]);
    expect(renamed.statusCode, renamed.body).toBe(200);
  });

  it('results use the paper total out of its max', async () => {
    const r = await api('POST', '/exams/results', office, {
      yearId: (await api('GET', `/exams/${examId}`, office)).json().year.id,
      name: 'Term 1',
      parts: [{ examIds: [examId], weight: 100 }],
    });
    expect(r.statusCode, r.body).toBe(201);
    const sheet = await api('GET', `/exams/results/${r.json().id}/sheet?sectionId=${secA}`, office);
    expect(sheet.statusCode, sheet.body).toBe(200);
    const asha = sheet.json().rows.find((x: { studentId: string }) => x.studentId === kids.Asha);
    const sciCell = asha.cells.find((c: { subjectId: string }) => c.subjectId === sci);
    expect(sciCell).toMatchObject({ marks: 77, maxMarks: 100, percent: 77 });
  });
});
