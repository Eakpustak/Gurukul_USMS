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

/** Issues #36 and #37: closed days, publishing the date sheet, exams among the events. */
let t: TestApp;
let admin: string;
let principal: string;
let office: string;
let teacher: string;
let examId: string;
let class8: string;
let class9: string;
let parentA: { token: string; id: string };
let parentB: { token: string; id: string };
const sub: Record<string, string> = {};

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();
const START = addDays(TODAY, 10);
const HOLIDAY = addDays(START, 2);
const api = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  token?: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const paper = (code: string, date: string, startTime = '09:30') => ({
  subjectId: sub[code],
  date,
  startTime,
  durationMin: 120,
  maxMarks: 80,
});
const put = (token: string, classId: string, papers: object[], closedDayReason?: string) =>
  api('PUT', `/exams/${examId}/classes/${classId}/papers`, token, { papers, closedDayReason });
const bell = (userId: string) =>
  t.db.notification.findMany({
    where: { userId, type: 'exams.datesheet.published' },
    orderBy: { createdAt: 'asc' },
  });
const events = async (token: string) =>
  (await api('GET', `/events?from=${START}&to=${addDays(START, 20)}`, token)).json()
    .events as Array<{
    id: string;
    source: string;
    title: string;
    description: string;
    startDate: string;
    endDate: string;
    audienceSections: Array<{ label: string }>;
  }>;

async function parentLogin(phone: string) {
  await t.db.otpChallenge.deleteMany();
  smsOutbox.length = 0;
  await api('POST', '/auth/otp/request', undefined, { phone });
  const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
  const res = await api('POST', '/auth/otp/verify', undefined, { phone, code });
  expect(res.statusCode, res.body).toBe(200);
  return { token: res.json().accessToken as string, id: res.json().user.id as string };
}

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'attendance', 'exams', 'events'])
    await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  await t.db.schoolEvent.deleteMany();
  await t.db.notification.deleteMany({ where: { type: 'exams.datesheet.published' } });
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
  const start = addDays(TODAY, -60);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(TODAY, 300),
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  const yearId = year.json().id as string;
  await api('PUT', `/academic-years/${yearId}/week`, admin, { weeklyOff: [], offSaturdays: [] });
  const h = await api('POST', `/academic-years/${yearId}/holidays`, admin, {
    title: 'Founders Day',
    startDate: HOLIDAY,
    endDate: HOLIDAY,
    type: 'other',
  });
  expect(h.statusCode, h.body).toBe(201);
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [
      { name: '8', sections: ['A'] },
      { name: '9', sections: ['A'] },
    ],
  });
  const classes = (await api('GET', '/academics/classes', admin)).json().data;
  class8 = classes[0].id;
  class9 = classes[1].id;
  for (const [code, name] of [
    ['ENG', 'English'],
    ['MAT', 'Mathematics'],
  ] as const)
    sub[code] = (await api('POST', '/academics/subjects', admin, { code, name })).json().id;
  for (const c of [class8, class9])
    await api('PUT', `/academics/classes/${c}/subjects`, admin, {
      subjects: Object.values(sub).map((subjectId) => ({ subjectId })),
    });
  for (const [firstName, c, phone] of [
    ['Asha', classes[0], '9876503711'],
    ['Bina', classes[1], '9876503722'],
  ] as const) {
    const res = await api('POST', '/students', admin, {
      student: { firstName, gender: 'female', dob: '2013-01-01' },
      guardians: [{ name: `Parent of ${firstName}`, phone, relation: 'mother' }],
      enrollment: { sectionId: c.sections[0].id, rollNo: null },
    });
    expect(res.statusCode, res.body).toBe(201);
    const access = await api(
      'POST',
      `/students/guardians/${res.json().guardians[0].id}/access`,
      admin,
    );
    expect(access.statusCode, access.body).toBe(200);
  }
  parentA = await parentLogin('9876503711');
  parentB = await parentLogin('9876503722');
  const exam = await api('POST', '/exams', office, {
    yearId,
    name: 'Half-yearly',
    kind: 'term',
    startsOn: START,
    endsOn: addDays(START, 10),
  });
  expect(exam.statusCode, exam.body).toBe(201);
  examId = exam.json().id;
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('exams: papers and the school calendar (issue #37)', () => {
  it('the exam lists its closed days; only the principal may use one', async () => {
    const d = (await api('GET', `/exams/${examId}`, office)).json();
    expect(d.closedDays).toEqual([{ date: HOLIDAY, why: 'Holiday: Founders Day' }]);
    expect(d.canOverrideClosed).toBe(false);
    expect((await api('GET', `/exams/${examId}`, principal)).json().canOverrideClosed).toBe(true);
  });

  it('the office cannot put a paper on a closed day, with or without a reason', async () => {
    for (const reason of [undefined, 'We want to']) {
      const res = await put(office, class8, [paper('ENG', HOLIDAY)], reason);
      expect(res.statusCode, res.body).toBe(400);
      expect(res.json().errors[0].path).toBe('papers.0.date');
      expect(res.json().detail).toContain('Founders Day');
    }
  });

  it('the principal can, with a reason; the office may then change the rest of the sheet', async () => {
    const sheet = [paper('ENG', HOLIDAY), paper('MAT', addDays(START, 3))];
    const bare = await put(principal, class8, sheet);
    expect(bare.statusCode).toBe(400);
    expect(bare.json().errors[0].path).toBe('closedDayReason');
    const ok = await put(principal, class8, sheet, 'Board fixed the day');
    expect(ok.statusCode, ok.body).toBe(200);
    expect(
      ok.json().papers.map((p: { closedDayReason: string | null }) => p.closedDayReason),
    ).toEqual(['Board fixed the day', null]);
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'exams.datesheet.update' },
      orderBy: { at: 'desc' },
    });
    expect(audit.after).toMatchObject({
      closedDays: [{ date: HOLIDAY, reason: 'Board fixed the day' }],
    });
    const again = await put(office, class8, [
      paper('ENG', HOLIDAY, '10:00'),
      paper('MAT', addDays(START, 3)),
    ]);
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json().papers[0].closedDayReason).toBe('Board fixed the day');
  });
});

describe('exams: publishing the date sheet (issues #36 and #37)', () => {
  it('nothing shows in Events and nobody is told before it is published', async () => {
    expect(await events(teacher)).toEqual([]);
    expect(await bell(parentA.id)).toHaveLength(0);
  });

  it('publishing tells the parents of classes with papers and shows the exam in Events', async () => {
    expect((await api('POST', `/exams/${examId}/publish`, teacher)).statusCode).toBe(403);
    const res = await api('POST', `/exams/${examId}/publish`, office);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().publishedAt).not.toBeNull();
    expect((await api('POST', `/exams/${examId}/publish`, office)).statusCode).toBe(409);
    expect((await bell(parentA.id)).map((n) => n.title)).toEqual(['Date sheet: Half-yearly']);
    expect(await bell(parentB.id)).toHaveLength(0);

    expect(await events(teacher)).toEqual([
      expect.objectContaining({
        id: examId,
        source: 'exam',
        title: 'Half-yearly',
        startDate: HOLIDAY,
        endDate: addDays(START, 3),
        description: expect.stringContaining('2 papers'),
      }),
    ]);
    const mine = await events(parentA.token);
    expect(mine[0]!.description.split('\n')).toEqual([
      expect.stringContaining('10:00 · English'),
      expect.stringContaining('09:30 · Mathematics'),
    ]);
    // Another class's parent doesn't see it.
    expect(await events(parentB.token)).toEqual([]);
  });

  it('a published sheet can be rescheduled: Events follows and the class is told again', async () => {
    const res = await put(office, class8, [
      paper('ENG', HOLIDAY, '10:00'),
      paper('MAT', addDays(START, 5)),
    ]);
    expect(res.statusCode, res.body).toBe(200);
    expect((await events(parentA.token))[0]!.endDate).toBe(addDays(START, 5));
    expect((await bell(parentA.id)).map((n) => n.title)).toEqual([
      'Date sheet: Half-yearly',
      'Date sheet changed: Half-yearly',
    ]);
    // Marks only: nobody needs telling.
    const marks = [paper('ENG', HOLIDAY, '10:00'), paper('MAT', addDays(START, 5))].map((p) => ({
      ...p,
      maxMarks: 100,
    }));
    expect((await put(office, class8, marks)).statusCode).toBe(200);
    expect(await bell(parentA.id)).toHaveLength(2);
  });

  it('with exams switched off, Events works without them', async () => {
    await setModule(t, 'exams', false);
    expect(await events(teacher)).toEqual([]);
    await setModule(t, 'exams', true);
  });
});
