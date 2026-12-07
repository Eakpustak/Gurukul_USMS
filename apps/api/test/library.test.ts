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

/** Library slice 1 (docs/modules/library.md, rules §13). */
let t: TestApp;
let admin: string;
let office: string;
let mathsTeacher: string;
let classTeacherB: string;
let otherTeacher: string;
let accountant: string;
let parentA: { token: string; id: string };
let parentB: { token: string; id: string };
let class6: string;
let class7: string;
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
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n').toString('base64');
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
const titles = async (token: string, studentId: string) =>
  ((await api('GET', `/library/children/${studentId}`, token)).json().data as { title: string }[])
    .map((r) => r.title)
    .sort();

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'library']) await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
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
    classes: [
      { name: '6', sections: ['A', 'B'] },
      { name: '7', sections: ['A'] },
    ],
  });
  const classes = (await api('GET', '/academics/classes', admin)).json().data;
  const c6 = classes.find((c: { name: string }) => c.name === '6');
  class6 = c6.id;
  class7 = classes.find((c: { name: string }) => c.name === '7').id;
  secA = c6.sections.find((s: { name: string }) => s.name === 'A').id;
  secB = c6.sections.find((s: { name: string }) => s.name === 'B').id;
  for (const [code, name] of [
    ['ENG', 'English'],
    ['MATH', 'Mathematics'],
  ] as const)
    sub[code] = (await api('POST', '/academics/subjects', admin, { code, name })).json().id;
  for (const id of [class6, class7])
    await api('PUT', `/academics/classes/${id}/subjects`, admin, {
      subjects: [{ subjectId: sub.ENG }, { subjectId: sub.MATH }],
    });
  for (const [name, sectionId, phone] of [
    ['Asha', secA, '9876500811'],
    ['Dev', secB, '9876500822'],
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
  parentA = await parentLogin('9876500811');
  parentB = await parentLogin('9876500822');
  // Meena teaches Maths in 6-A; Ravi is class teacher of 6-B.
  await api('PUT', `/staff/${await staffFor(mt.id, 'Meena')}/subjects`, admin, {
    assignments: [{ sectionId: secA, subjectId: sub.MATH }],
  });
  await api('PUT', `/staff/${await staffFor(ctb.id, 'Ravi')}/class-teacher`, admin, {
    sectionIds: [secB],
  });
});
afterAll(async () => {
  await t?.close();
});

const res = (over: object = {}) => ({
  title: 'Fractions notes',
  category: 'notes',
  subjectId: sub.MATH,
  audience: { schoolWide: false, classIds: [], sectionIds: [secA] },
  file: { fileName: 'fractions.pdf', data: PDF },
  ...over,
});

describe('library — adding material', () => {
  it('a subject teacher adds their subject for their sections only', async () => {
    const made = await api('POST', '/library/resources', mathsTeacher, res());
    expect(made.statusCode, made.body).toBe(201);
    expect(made.json()).toMatchObject({
      status: 'draft',
      kind: 'file',
      canManage: true,
      targets: [{ sectionId: secA, label: 'Class 6-A' }],
    });
    expect(made.json().file).toMatchObject({ fileName: 'fractions.pdf', mime: 'application/pdf' });

    for (const bad of [
      res({ subjectId: sub.ENG }),
      res({ audience: { schoolWide: false, classIds: [], sectionIds: [secB] } }),
      res({ audience: { schoolWide: false, classIds: [class6], sectionIds: [] } }),
      res({ audience: { schoolWide: true, classIds: [], sectionIds: [] } }),
    ])
      expect((await api('POST', '/library/resources', mathsTeacher, bad)).statusCode).toBe(403);
    expect((await api('POST', '/library/resources', accountant, res())).statusCode).toBe(403);
  });

  it('a class teacher adds any subject (or none) for their own section', async () => {
    const r = await api(
      'POST',
      '/library/resources',
      classTeacherB,
      res({
        title: 'Class 6-B reading list',
        category: 'other',
        subjectId: null,
        audience: { schoolWide: false, classIds: [], sectionIds: [secB] },
        file: undefined,
        url: 'https://ncert.nic.in/textbook.php',
      }),
    );
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json()).toMatchObject({
      kind: 'link',
      file: null,
      url: 'https://ncert.nic.in/textbook.php',
    });
  });

  it('checks files, links and the audience', async () => {
    const notPdf = await api(
      'POST',
      '/library/resources',
      office,
      res({
        file: { fileName: 'x.pdf', data: Buffer.from('not a pdf at all').toString('base64') },
      }),
    );
    expect(notPdf.statusCode).toBe(400);
    expect(
      (
        await api(
          'POST',
          '/library/resources',
          office,
          res({ file: undefined, url: 'http://x.org' }),
        )
      ).statusCode,
    ).toBe(400);
    expect(
      (await api('POST', '/library/resources', office, res({ url: 'https://x.org' }))).statusCode,
    ).toBe(400);
    expect(
      (
        await api(
          'POST',
          '/library/resources',
          office,
          res({ audience: { schoolWide: false, classIds: [], sectionIds: [] } }),
        )
      ).statusCode,
    ).toBe(400);
  });
});

describe('library — who sees what', () => {
  let mathsId: string;
  let wholeSchool: string;
  let class7Only: string;

  beforeAll(async () => {
    mathsId = (await api('GET', '/library/resources', mathsTeacher))
      .json()
      .data.find((r: { title: string }) => r.title === 'Fractions notes').id;
    wholeSchool = (
      await api(
        'POST',
        '/library/resources',
        office,
        res({
          title: 'School syllabus',
          category: 'other',
          subjectId: null,
          audience: { schoolWide: true, classIds: [], sectionIds: [] },
          viewOnly: true,
        }),
      )
    ).json().id;
    class7Only = (
      await api(
        'POST',
        '/library/resources',
        office,
        res({
          title: 'Class 7 paper',
          category: 'question_paper',
          audience: { schoolWide: false, classIds: [class7], sectionIds: [] },
        }),
      )
    ).json().id;
  });

  it('drafts stay with whoever may manage them; parents see nothing yet', async () => {
    const other = (await api('GET', '/library/resources', otherTeacher)).json().data;
    expect(other).toEqual([]);
    expect((await api('GET', `/library/resources/${mathsId}`, otherTeacher)).statusCode).toBe(404);
    const officeSees = (await api('GET', '/library/resources', office)).json().data;
    expect(officeSees.length).toBe(4);
    expect(await titles(parentA.token, kids.Asha!)).toEqual([]);
  });

  it('published material reaches staff and the right parents only', async () => {
    for (const [id, token] of [
      [mathsId, mathsTeacher],
      [wholeSchool, office],
      [class7Only, office],
    ] as const)
      expect((await api('POST', `/library/resources/${id}/publish`, token)).statusCode).toBe(200);
    // The 6-B class teacher's link is still a draft.
    expect((await api('GET', '/library/resources', otherTeacher)).json().data).toHaveLength(3);

    expect(await titles(parentA.token, kids.Asha!)).toEqual(['Fractions notes', 'School syllabus']);
    expect(await titles(parentB.token, kids.Dev!)).toEqual(['School syllabus']);
    expect((await api('GET', `/library/children/${kids.Dev}`, parentA.token)).statusCode).toBe(404);

    const mine = (await api('GET', `/library/children/${kids.Asha}`, parentA.token)).json().data;
    const syllabus = mine.find((r: { title: string }) => r.title === 'School syllabus');
    expect(syllabus.file.viewUrl).toMatch(/\/api\/v1\/files\//);
    // View only: no download link for parents, but staff still get one.
    expect(syllabus.file.downloadUrl).toBeNull();
    const staffView = (await api('GET', `/library/resources/${wholeSchool}`, office)).json();
    expect(staffView.file.downloadUrl).toMatch(/dl=1/);
    expect(syllabus.canManage).toBe(false);
  });

  it('a teacher can change their own material but not the office’s; archive hides it', async () => {
    expect(
      (await api('PATCH', `/library/resources/${wholeSchool}`, mathsTeacher, { title: 'Mine now' }))
        .statusCode,
    ).toBe(403);
    const moved = await api('PATCH', `/library/resources/${mathsId}`, mathsTeacher, {
      title: 'Fractions: notes and examples',
    });
    expect(moved.statusCode, moved.body).toBe(200);
    expect(
      (
        await api('PATCH', `/library/resources/${mathsId}`, mathsTeacher, {
          audience: { schoolWide: false, classIds: [], sectionIds: [secB] },
        })
      ).statusCode,
    ).toBe(403);
    // Published material can't be deleted, only archived.
    expect((await api('DELETE', `/library/resources/${mathsId}`, mathsTeacher)).statusCode).toBe(
      409,
    );
    expect(
      (await api('POST', `/library/resources/${mathsId}/archive`, mathsTeacher)).statusCode,
    ).toBe(200);
    expect(await titles(parentA.token, kids.Asha!)).toEqual(['School syllabus']);
    expect(
      (await api('POST', `/library/resources/${mathsId}/publish`, mathsTeacher)).statusCode,
    ).toBe(200);
    expect(await titles(parentA.token, kids.Asha!)).toEqual([
      'Fractions: notes and examples',
      'School syllabus',
    ]);
  });

  it('replacing a file retires the old link; drafts can be deleted; all audited', async () => {
    const before = (await api('GET', `/library/resources/${class7Only}`, office)).json().file
      .viewUrl;
    const replaced = await api('PUT', `/library/resources/${class7Only}/file`, office, {
      fileName: 'paper-v2.pdf',
      data: PDF,
    });
    expect(replaced.statusCode, replaced.body).toBe(200);
    expect(replaced.json().file.fileName).toBe('paper-v2.pdf');
    expect((await t.app.inject({ method: 'GET', url: before })).statusCode).toBe(404);

    const draft = (
      await api(
        'POST',
        '/library/resources',
        office,
        res({ title: 'Scratch draft', description: 'Private note for Mrs Rao' }),
      )
    ).json().id;
    expect((await api('DELETE', `/library/resources/${draft}`, office)).statusCode).toBe(204);
    expect((await api('GET', `/library/resources/${draft}`, office)).statusCode).toBe(404);

    const trail = await t.db.auditLog.findMany({ where: { entity: 'library_resource' } });
    expect(new Set(trail.map((a) => a.action))).toEqual(
      new Set([
        'library.resource.create',
        'library.resource.publish',
        'library.resource.update',
        'library.resource.archive',
        'library.resource.file_replace',
        'library.resource.delete',
      ]),
    );
    expect(JSON.stringify(trail)).not.toContain('Mrs Rao');
  });

  it('is off when the module is off', async () => {
    await setModule(t, 'library', false);
    expect((await api('GET', '/library/options', office)).statusCode).toBe(403);
    await setModule(t, 'library', true);
  });
});
