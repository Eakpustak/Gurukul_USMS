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

/** Exams slice 9: hall tickets (exams.md §13 (21)–(24)). */
let t: TestApp;
let admin: string;
let office: string;
let classTeacher: string;
let otherTeacher: string;
let parent: string;
let annual: string;
let halfYearly: string;
let unitTest: string;
let secA: string;
let secB: string;
const kids: Record<string, string> = {};
const FLAG = 'exams.parent_hall_tickets';
const PARENT_PHONE = '9876509863';
/** 1×1 PNG. */
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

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
const ticketsUrl = (examId: string, sectionId: string, studentId?: string) =>
  `/exams/${examId}/sections/${sectionId}/hall-tickets.pdf${studentId ? `?studentId=${studentId}` : ''}`;
const childUrl = (studentId: string, examId: string) =>
  `/exams/children/${studentId}/exams/${examId}/hall-ticket.pdf`;

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'attendance', 'exams'])
    await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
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
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [
      { name: '9', sections: ['A', 'B'] },
      { name: '10', sections: ['A'] },
    ],
  });
  const classes = (await api('GET', '/academics/classes', admin)).json().data;
  const c9 = classes.find((c: { name: string }) => c.name === '9');
  const c10 = classes.find((c: { name: string }) => c.name === '10');
  secA = c9.sections.find((s: { name: string }) => s.name === 'A').id;
  secB = c9.sections.find((s: { name: string }) => s.name === 'B').id;
  const staff = (
    await api('POST', '/staff', admin, { firstName: 'Kavya', gender: 'female', designation: 'TGT' })
  ).json();
  await t.db.staff.update({ where: { id: staff.id }, data: { userId: cta.id } });
  expect(
    (await api('PUT', `/staff/${staff.id}/class-teacher`, admin, { sectionIds: [secA] }))
      .statusCode,
  ).toBe(200);
  const eng = (
    await api('POST', '/academics/subjects', admin, { code: 'ENG', name: 'English' })
  ).json().id;
  for (const c of [c9, c10])
    await api('PUT', `/academics/classes/${c.id}/subjects`, admin, {
      subjects: [{ subjectId: eng }],
    });
  for (const [name, phone, rollNo] of [
    ['Asha', PARENT_PHONE, 1],
    ['Bilal', '9876509864', 2],
    ['Chitra', '9876509865', 3],
  ] as const) {
    const res = await api('POST', '/students', admin, {
      student: { firstName: name, gender: 'female', dob: '2011-01-01' },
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
  const photo = await api('PUT', `/students/${kids.Asha}/photo`, admin, {
    fileName: 'asha.png',
    file: PNG,
  });
  expect(photo.statusCode, photo.body).toBe(200);

  const exam = async (name: string, from: number, to: number, classId: string | null) => {
    const res = await api('POST', '/exams', office, {
      yearId: year.json().id,
      name,
      kind: 'term',
      startsOn: addDays(TODAY, from),
      endsOn: addDays(TODAY, to),
    });
    expect(res.statusCode, res.body).toBe(201);
    if (classId) {
      const ds = await api('PUT', `/exams/${res.json().id}/classes/${classId}/papers`, office, {
        papers: [{ subjectId: eng, date: addDays(TODAY, from + 1), maxMarks: 80 }],
      });
      expect(ds.statusCode, ds.body).toBe(200);
      const pub = await api('POST', `/exams/${res.json().id}/publish`, office);
      expect(pub.statusCode, pub.body).toBe(200);
    }
    return res.json().id as string;
  };
  halfYearly = await exam('Half-yearly', -10, -5, c9.id);
  annual = await exam('Annual', 10, 20, c9.id);
  // Papers for class 10 only: class 9 has nothing to sit.
  unitTest = await exam('Unit test 3', 5, 8, c10.id);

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

describe('exams: hall ticket settings', () => {
  it('office writes the instructions; teachers read them', async () => {
    const read = await api('GET', '/exams/hall-tickets/settings', classTeacher);
    expect(read.statusCode, read.body).toBe(200);
    expect(read.json()).toEqual({ instructions: null, canManage: false });
    expect(
      (await api('PUT', '/exams/hall-tickets/settings', classTeacher, { instructions: 'x' }))
        .statusCode,
    ).toBe(403);
    expect(
      (await api('PUT', '/exams/hall-tickets/settings', office, { instructions: 'x'.repeat(1501) }))
        .statusCode,
    ).toBe(400);
    const put = await api('PUT', '/exams/hall-tickets/settings', office, {
      instructions: '  Reach 30 minutes early. No phones in the hall.  ',
    });
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json()).toEqual({
      instructions: 'Reach 30 minutes early. No phones in the hall.',
      canManage: true,
    });
  });
});

describe('exams: hall tickets', () => {
  it('office prints a section two to a page, with photo, instructions and dates', async () => {
    const res = await api('GET', ticketsUrl(annual, secA), office);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(pdfPages(res.rawPayload)).toBe(2);
    const text = pdfText(res.rawPayload);
    for (const x of ['HALL TICKET', 'Annual', 'Asha', 'Bilal', 'Chitra', 'Reach 30 minutes early'])
      expect(text, x).toContain(x);
    // Asha has a photo; Bilal gets a box to paste one.
    expect(
      pdfText((await api('GET', ticketsUrl(annual, secA, kids.Asha), office)).rawPayload),
    ).not.toContain('Paste photo');
    expect(
      pdfText((await api('GET', ticketsUrl(annual, secA, kids.Bilal), office)).rawPayload),
    ).toContain('Paste photo');
  });

  it('class teachers print their own section only; no papers for the class → 409', async () => {
    expect((await api('GET', ticketsUrl(annual, secA), classTeacher)).statusCode).toBe(200);
    expect((await api('GET', ticketsUrl(annual, secB), classTeacher)).statusCode).toBe(403);
    expect((await api('GET', ticketsUrl(annual, secA), otherTeacher)).statusCode).toBe(403);
    expect((await api('GET', ticketsUrl(annual, secA), parent)).statusCode).toBe(403);
    const none = await api('GET', ticketsUrl(unitTest, secA), office);
    expect(none.statusCode).toBe(409);
    expect(none.json().detail).toMatch(/no papers for Class 9 yet/);
    // An empty section has nobody to print.
    expect((await api('GET', ticketsUrl(annual, secB), office)).statusCode).toBe(409);
  });

  it('parents: flag off → 403; on → upcoming exams only, own child only', async () => {
    await setFlag(false);
    expect((await api('GET', `/exams/children/${kids.Asha}/hall-tickets`, parent)).statusCode).toBe(
      403,
    );
    await setFlag(true);
    const list = await api('GET', `/exams/children/${kids.Asha}/hall-tickets`, parent);
    expect(list.statusCode, list.body).toBe(200);
    expect(list.json().data).toEqual([
      {
        examId: annual,
        name: 'Annual',
        firstPaperOn: addDays(TODAY, 11),
        lastPaperOn: addDays(TODAY, 11),
      },
    ]);
    const pdf = await api('GET', childUrl(kids.Asha!, annual), parent);
    expect(pdf.statusCode, pdf.body).toBe(200);
    expect(pdfPages(pdf.rawPayload)).toBe(1);
    expect(pdfText(pdf.rawPayload)).toContain('Asha');
    // Over already, not their class's exam, or another family's child.
    expect((await api('GET', childUrl(kids.Asha!, halfYearly), parent)).statusCode).toBe(404);
    expect((await api('GET', childUrl(kids.Asha!, unitTest), parent)).statusCode).toBe(404);
    expect((await api('GET', childUrl(kids.Bilal!, annual), parent)).statusCode).toBe(404);
  });
});
