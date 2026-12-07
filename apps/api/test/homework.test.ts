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

/** Homework slice 1 (docs/modules/homework.md, rules §13). */
let t: TestApp;
let admin: string;
let office: string;
let mathsTeacher: string;
let classTeacherB: string;
let otherTeacher: string;
let accountant: string;
let parentA: { token: string; id: string };
let parentB: { token: string; id: string };
let secA: string;
let secB: string;
const sub = {} as Record<'ENG' | 'MATH', string>;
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
  token?: string,
  payload?: object,
) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: token ? bearer(token) : {},
    payload,
  });
const bell = (userId: string) =>
  t.db.notification.findMany({ where: { userId, type: 'homework.homework.set' } });
const staffFor = async (userId: string, first: string) => {
  const s = (
    await api('POST', '/staff', admin, { firstName: first, gender: 'female', designation: 'TGT' })
  ).json();
  await t.db.staff.update({ where: { id: s.id }, data: { userId } });
  return s.id as string;
};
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
  for (const m of ['academics', 'students', 'staff', 'homework']) await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  await t.db.notification.deleteMany({ where: { type: 'homework.homework.set' } });
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  const mt = await createUser(t.db, 'teacher');
  mathsTeacher = (await login(t.app, mt.email)).token;
  const ctb = await createUser(t.db, 'class_teacher');
  classTeacherB = (await login(t.app, ctb.email)).token;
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
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '6', sections: ['A', 'B'] }],
  });
  const c = (await api('GET', '/academics/classes', admin)).json().data[0];
  secA = c.sections.find((s: { name: string }) => s.name === 'A').id;
  secB = c.sections.find((s: { name: string }) => s.name === 'B').id;
  for (const [code, name] of [
    ['ENG', 'English'],
    ['MATH', 'Mathematics'],
  ] as const)
    sub[code] = (await api('POST', '/academics/subjects', admin, { code, name })).json().id;
  await api('PUT', `/academics/classes/${c.id}/subjects`, admin, {
    subjects: [{ subjectId: sub.ENG }, { subjectId: sub.MATH }],
  });
  for (const [name, sectionId, phone] of [
    ['Asha', secA, '9876500711'],
    ['Dev', secB, '9876500722'],
  ] as const) {
    const res = await api('POST', '/students', admin, {
      student: { firstName: name, gender: 'female', dob: '2014-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone, relation: 'mother' }],
      enrollment: { sectionId, rollNo: 1 },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids[name] = res.json().id;
    const g = res.json().guardians[0].id as string;
    expect((await api('POST', `/students/guardians/${g}/access`, admin)).statusCode).toBe(200);
  }
  parentA = await parentLogin('9876500711');
  parentB = await parentLogin('9876500722');

  // Meena teaches Maths in 6-A; Ravi is class teacher of 6-B.
  const teach = await api('PUT', `/staff/${await staffFor(mt.id, 'Meena')}/subjects`, admin, {
    assignments: [{ sectionId: secA, subjectId: sub.MATH }],
  });
  expect(teach.statusCode, teach.body).toBe(200);
  const ct = await api('PUT', `/staff/${await staffFor(ctb.id, 'Ravi')}/class-teacher`, admin, {
    sectionIds: [secB],
  });
  expect(ct.statusCode, ct.body).toBe(200);
});
afterAll(async () => {
  await t?.close();
});

const hw = (sectionId: string, subjectId: string, over: object = {}) => ({
  sectionId,
  subjectId,
  title: 'Exercise 4.2, questions 1–10',
  details: 'Show working. Use the ruled notebook.',
  dueOn: addDays(TODAY, 2),
  ...over,
});

describe('homework — setting it', () => {
  it('a subject teacher sets their subject in their section; other subjects and sections are refused', async () => {
    const opts = (await api('GET', '/homework/options', mathsTeacher)).json();
    expect(opts.sections.map((s: { id: string }) => s.id)).toEqual([secA]);
    expect(
      opts.sections[0].subjects.map((s: { name: string; canSet: boolean }) => [s.name, s.canSet]),
    ).toEqual(
      expect.arrayContaining([
        ['Mathematics', true],
        ['English', false],
      ]),
    );

    const made = await api('POST', '/homework', mathsTeacher, hw(secA, sub.MATH));
    expect(made.statusCode, made.body).toBe(201);
    expect(made.json()).toMatchObject({
      sectionLabel: 'Class 6-A',
      subjectName: 'Mathematics',
      canManage: true,
      setOn: TODAY,
    });

    expect((await api('POST', '/homework', mathsTeacher, hw(secA, sub.ENG))).statusCode).toBe(403);
    expect((await api('POST', '/homework', mathsTeacher, hw(secB, sub.MATH))).statusCode).toBe(403);
    expect((await api('GET', `/homework?sectionId=${secB}`, mathsTeacher)).statusCode).toBe(403);
    expect((await api('GET', '/homework/options', otherTeacher)).json().sections).toEqual([]);
    expect((await api('GET', '/homework/options', accountant)).statusCode).toBe(403);
  });

  it('a class teacher sets any subject of their own section; the office anywhere', async () => {
    expect((await api('POST', '/homework', classTeacherB, hw(secB, sub.ENG))).statusCode).toBe(201);
    expect((await api('POST', '/homework', classTeacherB, hw(secB, sub.MATH))).statusCode).toBe(
      201,
    );
    expect((await api('POST', '/homework', classTeacherB, hw(secA, sub.ENG))).statusCode).toBe(403);
    expect(
      (await api('POST', '/homework', office, hw(secA, sub.ENG, { title: 'Read chapter 3' })))
        .statusCode,
    ).toBe(201);
  });

  it('checks the due date and that the class takes the subject', async () => {
    const bad = await api(
      'POST',
      '/homework',
      office,
      hw(secA, sub.ENG, { dueOn: addDays(TODAY, -1) }),
    );
    expect(bad.statusCode).toBe(400);
    expect(bad.json().errors[0].path).toBe('dueOn');
    const other = (
      await api('POST', '/academics/subjects', admin, { code: 'SAN', name: 'Sanskrit' })
    ).json().id;
    const notTaught = await api('POST', '/homework', office, hw(secA, other));
    expect(notTaught.statusCode).toBe(400);
    expect(notTaught.json().errors[0].path).toBe('subjectId');
    expect(
      (await api('POST', '/homework', office, hw(secA, sub.ENG, { title: 'ab' }))).statusCode,
    ).toBe(400);
  });
});

describe('homework — parents', () => {
  it('tells the section’s parents only, and shows their own child’s homework', async () => {
    expect(await bell(parentA.id)).toHaveLength(2);
    expect(await bell(parentB.id)).toHaveLength(2);
    const [n] = await bell(parentA.id);
    expect(n!.title).toMatch(/homework: /);
    expect(n!.body).toMatch(/^Due /);

    const a = await api('GET', `/homework/children/${kids.Asha}`, parentA.token);
    expect(a.statusCode, a.body).toBe(200);
    expect(
      a
        .json()
        .data.map((h: { subjectName: string }) => h.subjectName)
        .sort(),
    ).toEqual(['English', 'Mathematics']);
    expect((await api('GET', `/homework/children/${kids.Dev}`, parentA.token)).statusCode).toBe(
      404,
    );
    expect((await api('GET', `/homework?sectionId=${secA}`, parentA.token)).statusCode).toBe(403);
  });
});

describe('homework — changing and removing', () => {
  it('only who may set it can change it; audited; removed homework disappears for parents', async () => {
    const list = (await api('GET', `/homework?sectionId=${secA}`, mathsTeacher)).json().data;
    const maths = list.find((h: { subjectName: string }) => h.subjectName === 'Mathematics');
    const eng = list.find((h: { subjectName: string }) => h.subjectName === 'English');
    expect(maths.canManage).toBe(true);
    expect(eng.canManage).toBe(false);

    expect(
      (await api('PATCH', `/homework/${eng.id}`, mathsTeacher, { title: 'Not mine' })).statusCode,
    ).toBe(403);
    expect(
      (await api('PATCH', `/homework/${maths.id}`, classTeacherB, { title: 'Not mine' }))
        .statusCode,
    ).toBe(404);

    const moved = await api('PATCH', `/homework/${maths.id}`, mathsTeacher, {
      dueOn: addDays(TODAY, 5),
    });
    expect(moved.statusCode, moved.body).toBe(200);
    expect(moved.json().dueOn).toBe(addDays(TODAY, 5));
    expect(
      (await api('PATCH', `/homework/${maths.id}`, mathsTeacher, { dueOn: addDays(TODAY, -3) }))
        .statusCode,
    ).toBe(400);
    // Changing doesn't tell parents again.
    expect(await bell(parentA.id)).toHaveLength(2);

    expect((await api('DELETE', `/homework/${maths.id}`, mathsTeacher)).statusCode).toBe(204);
    expect((await api('DELETE', `/homework/${maths.id}`, mathsTeacher)).statusCode).toBe(404);
    const after = (await api('GET', `/homework/children/${kids.Asha}`, parentA.token)).json().data;
    expect(after.map((h: { subjectName: string }) => h.subjectName)).toEqual(['English']);

    const trail = await t.db.auditLog.findMany({
      where: { entity: 'homework', entityId: maths.id },
      orderBy: { at: 'asc' },
    });
    expect(trail.map((e) => e.action)).toEqual([
      'homework.homework.create',
      'homework.homework.update',
      'homework.homework.remove',
    ]);
    // The details text never goes into the audit log.
    expect(JSON.stringify(trail)).not.toContain('ruled notebook');
  });

  it('is off when the module is off', async () => {
    await setModule(t, 'homework', false);
    expect((await api('GET', '/homework/options', office)).statusCode).toBe(403);
    await setModule(t, 'homework', true);
  });
});
