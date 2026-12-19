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

/** Exams slice 6: results published per class, parents see them (exams.md §13 (8)). */
let t: TestApp;
let admin: string;
let office: string;
let principal: string;
let parent: string;
let resultId: string;
let examId: string;
let class6: string;
let secA: string;
let paperEng: string;
const kids: Record<string, string> = {};
const FLAG = 'exams.parent_results';
const PARENT_PHONE = '9876509833';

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
const publishUrl = () => `/exams/results/${resultId}/classes/${class6}/publish`;
const statusUrl = () => `/exams/papers/${paperEng}/sections/${secA}/status`;
const sheet = async (token = principal) => {
  const res = await api('GET', `/exams/results/${resultId}/sheet?sectionId=${secA}`, token);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};
const childResults = () => api('GET', `/exams/children/${kids.Asha}/results`, parent);

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'exams']) await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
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
  // Section B has no students: it has no mark sheets to lock.
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '6', sections: ['A', 'B'] }],
  });
  const c = (await api('GET', '/academics/classes', admin)).json().data[0];
  class6 = c.id;
  secA = c.sections.find((s: { name: string }) => s.name === 'A').id;
  const eng = (
    await api('POST', '/academics/subjects', admin, { code: 'ENG', name: 'English' })
  ).json().id;
  await api('PUT', `/academics/classes/${class6}/subjects`, admin, {
    subjects: [{ subjectId: eng }],
  });
  for (const [name, phone, rollNo] of [
    ['Asha', PARENT_PHONE, 1],
    ['Bilal', '9876509834', 2],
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
      { studentId: kids.Asha, marks: 60, code: null },
      { studentId: kids.Bilal, marks: 20, code: null },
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

describe('exams: publishing results', () => {
  it('only the principal publishes, and only once every mark sheet of the class is locked', async () => {
    expect((await api('POST', publishUrl(), office, { action: 'publish' })).statusCode).toBe(403);
    const early = await api('POST', publishUrl(), principal, { action: 'publish' });
    expect(early.statusCode).toBe(409);
    expect(early.json().detail).toMatch(/1 of 1 mark sheets of Class 6 aren't locked/);
    expect((await sheet()).publication).toMatchObject({
      status: 'draft',
      classSheets: { total: 1, locked: 0 },
      canPublish: false,
      canUnpublish: false,
    });

    for (const [token, action] of [
      [office, 'submit'],
      [principal, 'check'],
      [principal, 'lock'],
    ] as const)
      expect((await api('POST', statusUrl(), token, { action })).statusCode).toBe(200);
    expect((await sheet()).publication).toMatchObject({ canPublish: true });
    expect((await sheet(office)).publication).toMatchObject({ canPublish: false });
  });

  it('parents: 403 while the school hasn’t shared results; nothing before publishing', async () => {
    expect((await childResults()).statusCode).toBe(403);
    await setFlag(true);
    const res = await childResults();
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ student: { firstName: 'Asha' }, results: [] });
    // Another family's child is not found.
    expect((await api('GET', `/exams/children/${kids.Bilal}/results`, parent)).statusCode).toBe(
      404,
    );
  });

  it('publishing tells the parents; they see the result; it is frozen meanwhile', async () => {
    const n = () => t.db.notification.count({ where: { type: 'exams.result.published' } });
    const before = await n();
    const res = await api('POST', publishUrl(), principal, { action: 'publish' });
    expect(res.statusCode, res.body).toBe(200);
    expect(await n()).toBe(before + 1);
    expect((await api('POST', publishUrl(), principal, { action: 'publish' })).statusCode).toBe(
      409,
    );
    expect((await sheet()).publication).toMatchObject({
      status: 'published',
      published: { by: expect.any(String) },
      canPublish: false,
      canUnpublish: true,
    });

    const child = (await childResults()).json();
    expect(child.results).toHaveLength(1);
    expect(child.results[0]).toMatchObject({
      name: 'Half-yearly',
      classLabel: 'Class 6',
      singleExam: true,
      subjects: [{ code: 'ENG' }],
      cells: [{ marks: 60, maxMarks: 80, percent: 75 }],
      percent: 75,
      outcome: 'pass',
    });

    const unlock = await api('POST', statusUrl(), principal, { action: 'unlock', reason: 'Fix' });
    expect(unlock.statusCode).toBe(409);
    expect(unlock.json().detail).toMatch(/Half-yearly is published for Class 6/);
    expect(
      (
        await api('PUT', `/exams/results/${resultId}`, office, {
          name: 'HY',
          parts: [{ examIds: [examId], weight: 100 }],
        })
      ).statusCode,
    ).toBe(409);
    expect((await api('DELETE', `/exams/results/${resultId}`, office)).statusCode).toBe(409);
  });

  it('unpublishing needs a reason; parents stop seeing it; marks unlock again', async () => {
    const none = await api('POST', publishUrl(), principal, { action: 'unpublish' });
    expect(none.statusCode).toBe(400);
    const res = await api('POST', publishUrl(), principal, {
      action: 'unpublish',
      reason: 'English total corrected',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((await childResults()).json().results).toEqual([]);
    expect((await sheet()).publication).toMatchObject({
      status: 'unpublished',
      note: 'English total corrected',
    });
    expect(
      (await api('POST', statusUrl(), principal, { action: 'unlock', reason: 'Fix the total' }))
        .statusCode,
    ).toBe(200);
    const actions = await t.db.auditLog.findMany({
      where: { action: { startsWith: 'exams.result.' }, entityId: resultId },
      orderBy: { at: 'asc' },
      select: { action: true },
    });
    expect(actions.map((a) => a.action)).toEqual([
      'exams.result.create',
      'exams.result.publish',
      'exams.result.unpublish',
    ]);
  });
});
