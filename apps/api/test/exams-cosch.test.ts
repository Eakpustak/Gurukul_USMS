import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import { smsOutbox } from '../src/modules/core-auth/index.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';
import { pdfPages, pdfText } from './pdf-text.js';

/** Exams slice 8: co-scholastic areas and grades (exams.md §13 (18)–(20)). */
let t: TestApp;
let admin: string;
let office: string;
let principal: string;
let classTeacher: string;
let otherTeacher: string;
let parent: string;
let yearId: string;
let resultId: string;
let examId: string;
let class6: string;
let secA: string;
let paperEng: string;
const kids: Record<string, string> = {};
const FLAG = 'exams.parent_results';
const PARENT_PHONE = '9876509853';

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
const setFlag = async (enabled: boolean) => {
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key: FLAG } },
    data: { enabled },
  });
  await t.ctx.registry.reload();
};
const cardsUrl = (studentId?: string) =>
  `/exams/results/${resultId}/sections/${secA}/report-cards.pdf${studentId ? `?studentId=${studentId}` : ''}`;
const publish = (action: 'publish' | 'unpublish', note?: string) =>
  api('POST', `/exams/results/${resultId}/classes/${class6}/publish`, principal, {
    action,
    ...(note ? { reason: note } : {}),
  });

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'attendance', 'exams'])
    await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  const cta = await createUser(t.db, 'class_teacher');
  classTeacher = (await login(t.app, cta.email)).token;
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
  // Section B has no students: it has no mark sheets to lock.
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '8', sections: ['A', 'B'] }],
  });
  const c = (await api('GET', '/academics/classes', admin)).json().data[0];
  class6 = c.id;
  secA = c.sections.find((s: { name: string }) => s.name === 'A').id;
  const staff = (
    await api('POST', '/staff', admin, { firstName: 'Kavya', gender: 'female', designation: 'TGT' })
  ).json();
  await t.db.staff.update({ where: { id: staff.id }, data: { userId: cta.id } });
  const ct = await api('PUT', `/staff/${staff.id}/class-teacher`, admin, { sectionIds: [secA] });
  expect(ct.statusCode, ct.body).toBe(200);
  const eng = (
    await api('POST', '/academics/subjects', admin, { code: 'ENG', name: 'English' })
  ).json().id;
  await api('PUT', `/academics/classes/${class6}/subjects`, admin, {
    subjects: [{ subjectId: eng }],
  });
  for (const [name, phone, rollNo] of [
    ['Asha', PARENT_PHONE, 1],
    ['Bilal', '9876509854', 2],
    ['Chitra', '9876509855', 3],
  ] as const) {
    const res = await api('POST', '/students', admin, {
      student: { firstName: name, gender: 'female', dob: '2014-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone, relation: 'mother' }],
      enrollment: { sectionId: secA, rollNo },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids[name] = res.json().id;
    if (name === 'Asha') {
      const g = res.json().guardians[0].id;
      expect((await api('POST', `/students/guardians/${g}/access`, admin)).statusCode).toBe(200);
    }
  }

  yearId = year.json().id;
  const exam = await api('POST', '/exams', office, {
    yearId: year.json().id,
    name: 'Half-yearly',
    kind: 'term',
    startsOn: addDays(TODAY, -10),
    endsOn: addDays(TODAY, -5),
  });
  examId = exam.json().id;
  const ds = await api('PUT', `/exams/${examId}/classes/${class6}/papers`, office, {
    papers: [{ subjectId: eng, date: addDays(TODAY, -8), maxMarks: 80, passMarks: 27 }],
  });
  expect(ds.statusCode, ds.body).toBe(200);
  paperEng = ds.json().papers[0].id;
  const marks = await api('PUT', `/exams/papers/${paperEng}/sections/${secA}/marks`, office, {
    marks: [
      { studentId: kids.Asha!, marks: 60, code: null },
      { studentId: kids.Bilal!, marks: 20, code: null },
      { studentId: kids.Chitra!, marks: 60, code: null },
    ],
  });
  expect(marks.statusCode, marks.body).toBe(200);
  const r = await api('POST', '/exams/results', office, {
    yearId: year.json().id,
    name: 'Half-yearly',
    parts: [{ examIds: [examId], weight: 100 }],
  });
  expect(r.statusCode, r.body).toBe(201);
  resultId = r.json().id;

  // Attendance before the exam: Asha present one day, absent the other.
  for (const [date, status] of [
    [addDays(TODAY, -20), 'present'],
    [addDays(TODAY, -19), 'absent'],
  ] as const) {
    const s = await t.db.attendanceSession.create({
      data: {
        schoolId: t.schoolId,
        sectionId: secA,
        academicYearId: yearId,
        date: new Date(`${date}T00:00:00Z`),
      },
    });
    await t.db.attendanceRecord.create({
      data: { schoolId: t.schoolId, sessionId: s.id, studentId: kids.Asha!, date: s.date, status },
    });
  }

  await t.db.otpChallenge.deleteMany();
  smsOutbox.length = 0;
  await api('POST', '/auth/otp/request', undefined, { phone: PARENT_PHONE });
  const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
  const res = await api('POST', '/auth/otp/verify', undefined, { phone: PARENT_PHONE, code });
  expect(res.statusCode, res.body).toBe(200);
  parent = res.json().accessToken;
});

afterAll(async () => {
  await setFlag(false);
  await resetSchoolData(t.db);
  await t.close();
});

const coschUrl = () => `/exams/results/${resultId}/sections/${secA}/co-scholastic`;
const areas = async (token = office) => {
  const res = await api('GET', '/exams/co-scholastic', token);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as {
    data: Array<{ id: string; name: string; grades: Array<{ grade: string }>; graded: number }>;
    canManage: boolean;
  };
};
const area = async (name: string) => (await areas()).data.find((a) => a.name === name)!;
let art: string;
let sports: string;
let discipline: string;

describe('exams: co-scholastic areas', () => {
  it('office and principal keep the list; starters add only what is missing', async () => {
    expect((await areas(classTeacher)).canManage).toBe(false);
    expect((await api('POST', '/exams/co-scholastic/starters', classTeacher)).statusCode).toBe(403);
    const first = await api('POST', '/exams/co-scholastic/starters', office);
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json().data.map((a: { name: string }) => a.name)).toEqual([
      'Work education',
      'Art education',
      'Health & physical education',
      'Discipline',
    ]);
    expect((await api('POST', '/exams/co-scholastic/starters', office)).json().data).toHaveLength(
      4,
    );
  });

  it('each area has its own grades and classes; names and grades are unique', async () => {
    const dup = await api('POST', '/exams/co-scholastic', office, {
      name: 'art EDUCATION',
      grades: [{ grade: 'A' }, { grade: 'B' }],
    });
    expect(dup.statusCode).toBe(400);
    const twice = await api('POST', '/exams/co-scholastic', office, {
      name: 'Sports',
      grades: [{ grade: 'A' }, { grade: 'a' }],
    });
    expect(twice.statusCode).toBe(400);
    const res = await api('POST', '/exams/co-scholastic', office, {
      name: 'Sports',
      grades: ['A', 'B', 'C', 'D', 'E'].map((grade) => ({ grade })),
      classNames: ['8'],
    });
    expect(res.statusCode, res.body).toBe(201);
    sports = res.json().id;
    const a = await area('Art education');
    art = a.id;
    discipline = (await area('Discipline')).id;
    for (const id of [art, discipline]) {
      const x = (await areas()).data.find((y) => y.id === id)!;
      const put = await api('PUT', `/exams/co-scholastic/${id}`, office, {
        name: x.name,
        grades: x.grades,
        classNames: ['8'],
      });
      expect(put.statusCode, put.body).toBe(200);
    }
  });
});

describe('exams: co-scholastic grades', () => {
  it('the class teacher grades their section with each area’s own grades', async () => {
    const sheet = await api('GET', coschUrl(), classTeacher);
    expect(sheet.statusCode, sheet.body).toBe(200);
    expect(sheet.json()).toMatchObject({ canWrite: true });
    expect((await api('GET', coschUrl(), parent)).statusCode).toBe(403);
    // Only areas of class 8, in the school's order.
    expect(sheet.json().areas.map((a: { name: string }) => a.name)).toEqual([
      'Art education',
      'Discipline',
      'Sports',
    ]);
    const put = (token: string, grades: object[]) => api('PUT', coschUrl(), token, { grades });
    expect(
      (await put(otherTeacher, [{ studentId: kids.Asha!, areaId: art, grade: 'A' }])).statusCode,
    ).toBe(403);
    // E is a Sports grade, not an Art one.
    const bad = await put(classTeacher, [{ studentId: kids.Asha!, areaId: art, grade: 'E' }]);
    expect(bad.statusCode).toBe(400);
    expect(bad.body).toContain('use A, B, C');
    const work = (await area('Work education')).id;
    expect(
      (await put(classTeacher, [{ studentId: kids.Asha!, areaId: work, grade: 'A' }])).statusCode,
    ).toBe(400);
    const ok = await put(classTeacher, [
      { studentId: kids.Asha!, areaId: art, grade: 'a' },
      { studentId: kids.Asha!, areaId: sports, grade: 'E' },
      { studentId: kids.Asha!, areaId: discipline, grade: 'B' },
      { studentId: kids.Bilal!, areaId: art, grade: 'C' },
    ]);
    expect(ok.statusCode, ok.body).toBe(200);
    const asha = ok.json().rows.find((r: { studentId: string }) => r.studentId === kids.Asha);
    expect(asha.grades).toEqual({ [art]: 'A', [sports]: 'E', [discipline]: 'B' });
    const cleared = await put(classTeacher, [{ studentId: kids.Bilal!, areaId: art, grade: null }]);
    expect(
      cleared.json().rows.find((r: { studentId: string }) => r.studentId === kids.Bilal).grades,
    ).toEqual({});
  });

  it('used grades can’t be dropped and graded areas can’t be removed', async () => {
    const s = await area('Sports');
    expect(s.graded).toBe(1);
    const drop = await api('PUT', `/exams/co-scholastic/${sports}`, office, {
      name: 'Sports',
      grades: ['A', 'B', 'C'].map((grade) => ({ grade })),
      classNames: ['8'],
    });
    expect(drop.statusCode).toBe(409);
    expect(drop.json().detail).toMatch(/Students have E in Sports/);
    expect((await api('DELETE', `/exams/co-scholastic/${sports}`, office)).statusCode).toBe(409);
    const work = (await area('Work education')).id;
    expect((await api('DELETE', `/exams/co-scholastic/${work}`, office)).statusCode).toBe(200);
  });

  it('the report card prints them; grading stops once published', async () => {
    for (const [token, action] of [
      [office, 'submit'],
      [principal, 'check'],
      [principal, 'lock'],
    ] as const)
      expect(
        (await api('POST', `/exams/papers/${paperEng}/sections/${secA}/status`, token, { action }))
          .statusCode,
      ).toBe(200);
    expect((await publish('publish')).statusCode).toBe(200);
    const late = await api('PUT', coschUrl(), classTeacher, {
      grades: [{ studentId: kids.Asha!, areaId: art, grade: 'B' }],
    });
    expect(late.statusCode).toBe(409);
    const res = await api('GET', cardsUrl(kids.Asha), classTeacher);
    expect(res.statusCode, res.body).toBe(200);
    const text = pdfText(res.rawPayload);
    for (const x of ['Co-scholastic areas', 'Art education', 'Discipline', 'Sports'])
      expect(text, x).toContain(x);
    // Bilal has no grades: his card shows dashes, not a stale grade.
    const bilal = pdfText((await api('GET', cardsUrl(kids.Bilal), classTeacher)).rawPayload);
    expect(bilal).toContain('Co-scholastic areas');
    expect(pdfPages(res.rawPayload)).toBe(1);
  });
});
