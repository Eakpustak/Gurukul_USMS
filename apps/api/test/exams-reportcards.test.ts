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

/** Exams slice 7: report cards (exams.md §13 (14)–(17), ADR-024). */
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
/** Audit rows of this file only (other suites leave theirs behind). */
const startedAt = new Date();
const kids: Record<string, string> = {};
const FLAG = 'exams.parent_results';
const PARENT_PHONE = '9876509843';
/** 1×1 PNG. */
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.alloc(4),
  Buffer.from('WEBPVP8 '),
  Buffer.alloc(20),
]).toString('base64');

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
const remarksUrl = () => `/exams/results/${resultId}/sections/${secA}/remarks`;
const cardsUrl = (studentId?: string) =>
  `/exams/results/${resultId}/sections/${secA}/report-cards.pdf${studentId ? `?studentId=${studentId}` : ''}`;
const childCardUrl = (studentId: string) =>
  `/exams/children/${studentId}/results/${resultId}/report-card.pdf`;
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
    classes: [{ name: '7', sections: ['A', 'B'] }],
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
    ['Bilal', '9876509844', 2],
    ['Chitra', '9876509845', 3],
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

describe('exams: report card settings', () => {
  it('defaults, and only the principal changes them', async () => {
    const res = await api('GET', '/exams/report-cards/settings', office);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      showAttendance: true,
      showRemarks: true,
      showRank: false,
      signature: 'lines',
      logoUrl: null,
      signatureUrl: null,
      canManage: false,
    });
    const body = { showAttendance: true, showRemarks: true, showRank: true, signature: 'lines' };
    expect((await api('PUT', '/exams/report-cards/settings', office, body)).statusCode).toBe(403);
    // A signature image needs an upload first.
    const early = await api('PUT', '/exams/report-cards/settings', principal, {
      ...body,
      signature: 'image',
    });
    expect(early.statusCode).toBe(409);
    const ok = await api('PUT', '/exams/report-cards/settings', principal, body);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({ showRank: true, canManage: true });
  });

  it('logo and signature: PNG / JPG only; a signature in use cannot be removed', async () => {
    const webp = await api('PUT', '/exams/report-cards/images/logo', principal, {
      fileName: 'logo.webp',
      file: WEBP,
    });
    expect(webp.statusCode).toBe(400);
    for (const image of ['logo', 'signature'])
      expect(
        (
          await api('PUT', `/exams/report-cards/images/${image}`, principal, {
            fileName: `${image}.png`,
            file: PNG,
          })
        ).statusCode,
      ).toBe(200);
    const res = await api('PUT', '/exams/report-cards/settings', principal, {
      showAttendance: true,
      showRemarks: true,
      showRank: true,
      signature: 'image',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      signature: 'image',
      logoUrl: expect.any(String),
      signatureUrl: expect.any(String),
    });
    expect(
      (await api('DELETE', '/exams/report-cards/images/signature', principal)).statusCode,
    ).toBe(409);
    const audit = await t.db.auditLog.findMany({
      where: { action: { startsWith: 'exams.reportcard.' }, at: { gte: startedAt } },
    });
    expect(audit.map((a) => a.action).sort()).toEqual([
      'exams.reportcard.settings',
      'exams.reportcard.settings',
      'exams.reportcard.signature.set',
    ]);
    // The logo is the school's own: every document shares it.
    expect(
      await t.db.auditLog.count({
        where: { action: 'settings.logo.set', at: { gte: startedAt } },
      }),
    ).toBe(1);
    expect((await api('GET', '/settings/logo', office)).json().url).toEqual(expect.any(String));
  });
});

describe('exams: class teacher remarks', () => {
  it('the class teacher writes remarks for their own section; others cannot', async () => {
    const put = (token: string, remarks: object[]) => api('PUT', remarksUrl(), token, { remarks });
    expect((await put(otherTeacher, [{ studentId: kids.Asha!, remark: 'Hi' }])).statusCode).toBe(
      403,
    );
    expect((await put(office, [{ studentId: kids.Asha!, remark: 'Hi' }])).statusCode).toBe(403);
    expect(
      (await put(classTeacher, [{ studentId: kids.Asha!, remark: 'x'.repeat(301) }])).statusCode,
    ).toBe(400);
    const res = await put(classTeacher, [
      { studentId: kids.Asha!, remark: 'Reads widely and asks good questions.' },
      { studentId: kids.Bilal!, remark: 'Needs practice with grammar.' },
    ]);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ canWrite: true, shown: true });
    // Blank clears a remark.
    const cleared = await put(classTeacher, [{ studentId: kids.Bilal!, remark: '' }]);
    const rows = cleared.json().rows as Array<{ studentId: string; remark: string | null }>;
    expect(rows.find((r) => r.studentId === kids.Bilal)?.remark).toBeNull();
    expect(rows.find((r) => r.studentId === kids.Asha)?.remark).toMatch(/^Reads widely/);
    // Office prints, so it reads them, but can't write.
    const o = await api('GET', remarksUrl(), office);
    expect(o.statusCode).toBe(200);
    expect(o.json().canWrite).toBe(false);
    expect((await api('GET', remarksUrl(), otherTeacher)).statusCode).toBe(403);
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'exams.remarks.update', entityId: resultId },
      orderBy: { at: 'desc' },
    });
    expect(JSON.stringify(audit)).not.toContain('grammar');
  });
});

describe('exams: report card PDFs', () => {
  it('no cards before the class is published', async () => {
    expect((await api('GET', cardsUrl(), principal)).statusCode).toBe(409);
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
    // Published: remarks are frozen.
    const late = await api('PUT', remarksUrl(), classTeacher, {
      remarks: [{ studentId: kids.Asha!, remark: 'Late' }],
    });
    expect(late.statusCode).toBe(409);
    expect((await api('GET', remarksUrl(), classTeacher)).json().canWrite).toBe(false);
  });

  it("one student's card: school, marks, grade, outcome, rank, attendance, remark", async () => {
    const res = await api('GET', cardsUrl(kids.Asha!), classTeacher);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/^inline; filename=".*\.pdf"$/);
    const pdf = res.rawPayload;
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdfPages(pdf)).toBe(1);
    const text = pdfText(pdf);
    for (const s of [
      'REPORT CARD',
      'Asha',
      'Class',
      '7 - A',
      'English',
      '60',
      '80',
      'Pass',
      // Asha and Chitra tie on 75 %: both first; Bilal third.
      'Rank in section',
      '1 of 3',
      '1 of 2 days (50 %)',
      'Reads widely and asks good questions.',
      'Principal',
      'Parent / guardian',
    ])
      expect(text, s).toContain(s);
  });

  it('a whole section in one PDF, a page each; own-class teachers only their sections', async () => {
    const res = await api('GET', cardsUrl(), office);
    expect(res.statusCode, res.body).toBe(200);
    expect(pdfPages(res.rawPayload)).toBe(3);
    const text = pdfText(res.rawPayload);
    expect(text).toContain('Bilal');
    expect(text).toContain('3 of 3');
    expect((await api('GET', cardsUrl(), otherTeacher)).statusCode).toBe(403);
    expect((await api('GET', cardsUrl(kids.Asha!), parent)).statusCode).toBe(403);
  });

  it('parents: their own child, flag on, published only', async () => {
    expect((await api('GET', childCardUrl(kids.Asha!), parent)).statusCode).toBe(403);
    await setFlag(true);
    const res = await api('GET', childCardUrl(kids.Asha!), parent);
    expect(res.statusCode, res.body).toBe(200);
    expect(pdfText(res.rawPayload)).toContain('Asha');
    expect((await api('GET', childCardUrl(kids.Bilal!), parent)).statusCode).toBe(404);
    expect((await publish('unpublish', 'Fixing a mark')).statusCode).toBe(200);
    expect((await api('GET', childCardUrl(kids.Asha!), parent)).statusCode).toBe(404);
  });
});
