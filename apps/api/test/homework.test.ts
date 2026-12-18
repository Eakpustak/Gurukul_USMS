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
/** Audit entries from earlier test files stay (the log is append-only); count only this file's. */
const SINCE = new Date();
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
  await t.db.notification.deleteMany({ where: { type: { startsWith: 'homework.' } } });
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

/* ---------- Slice 2: hand-ins (homework.md §13 (2)–(3)) ---------- */

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n').toString('base64');
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
).toString('base64');

describe('homework — hand-ins', () => {
  let hwId: string;
  const base = () => `/homework/children/${kids.Asha}/${hwId}`;

  beforeAll(async () => {
    const res = await api(
      'POST',
      '/homework',
      office,
      hw(secA, sub.MATH, { title: 'Fractions worksheet' }),
    );
    expect(res.statusCode, res.body).toBe(201);
    hwId = res.json().id;
  });

  it('a parent drafts text and files for their own child only', async () => {
    const empty = await api('GET', base(), parentA.token);
    expect(empty.statusCode, empty.body).toBe(200);
    expect(empty.json().handIn).toBeNull();
    // Another parent, or a child not in the homework's section, gets 404.
    expect((await api('GET', base(), parentB.token)).statusCode).toBe(404);
    expect(
      (await api('GET', `/homework/children/${kids.Dev}/${hwId}`, parentB.token)).statusCode,
    ).toBe(404);
    // Staff can't hand in.
    expect((await api('PUT', `${base()}/hand-in`, office, { text: 'x' })).statusCode).toBe(403);

    // Nothing to hand in yet.
    const none = await api('POST', `${base()}/hand-in/submit`, parentA.token);
    expect(none.statusCode).toBe(400);

    const saved = await api('PUT', `${base()}/hand-in`, parentA.token, {
      text: 'Q1: 3/4. Q2: 1/2.',
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().handIn).toMatchObject({ status: 'draft', text: 'Q1: 3/4. Q2: 1/2.' });

    const pdf = await api('POST', `${base()}/hand-in/files`, parentA.token, {
      fileName: 'page1.pdf',
      file: PDF,
    });
    expect(pdf.statusCode, pdf.body).toBe(200);
    expect(pdf.json().handIn.files).toHaveLength(1);
    expect(pdf.json().handIn.files[0]).toMatchObject({
      fileName: 'page1.pdf',
      mime: 'application/pdf',
    });
    expect(pdf.json().handIn.files[0].url).toMatch(/\/api\/v1\/files\//);

    // Not a photo or PDF.
    const bad = await api('POST', `${base()}/hand-in/files`, parentA.token, {
      fileName: 'notes.txt',
      file: Buffer.from('just some text, not an image').toString('base64'),
    });
    expect(bad.statusCode).toBe(400);

    // Up to 5 files.
    for (let i = 0; i < 4; i++)
      expect(
        (
          await api('POST', `${base()}/hand-in/files`, parentA.token, {
            fileName: `p${i}.png`,
            file: PNG,
          })
        ).statusCode,
      ).toBe(200);
    const sixth = await api('POST', `${base()}/hand-in/files`, parentA.token, {
      fileName: 'p6.png',
      file: PNG,
    });
    expect(sixth.statusCode).toBe(400);
    const five = (await api('GET', base(), parentA.token)).json().handIn.files;
    expect(five).toHaveLength(5);
    const gone = await api('DELETE', `${base()}/hand-in/files/${five[4].id}`, parentA.token);
    expect(gone.statusCode, gone.body).toBe(200);
    expect(gone.json().handIn.files).toHaveLength(4);

    // Drafts aren't shown to the teacher.
    const list = (await api('GET', `/homework/${hwId}/hand-ins`, office)).json();
    expect(list.counts).toMatchObject({ handedIn: 0, late: 0, notYet: 1 });
  });

  it('hands in once, on time; then it is final and the teacher sees it', async () => {
    const res = await api('POST', `${base()}/hand-in/submit`, parentA.token);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().handIn).toMatchObject({ status: 'handed_in', late: false });
    expect(
      (await api('PUT', `${base()}/hand-in`, parentA.token, { text: 'more' })).statusCode,
    ).toBe(409);
    expect((await api('POST', `${base()}/hand-in/submit`, parentA.token)).statusCode).toBe(409);

    const child = (await api('GET', `/homework/children/${kids.Asha}`, parentA.token)).json();
    expect(child.data.find((h: { id: string }) => h.id === hwId).handIn).toMatchObject({
      status: 'handed_in',
      late: false,
    });

    // Class teacher of 6-B can't see 6-A's hand-ins; the maths teacher of 6-A can.
    expect((await api('GET', `/homework/${hwId}/hand-ins`, classTeacherB)).statusCode).toBe(404);
    const seen = await api('GET', `/homework/${hwId}/hand-ins`, mathsTeacher);
    expect(seen.statusCode, seen.body).toBe(200);
    expect(seen.json().counts).toMatchObject({ handedIn: 1, late: 0, notYet: 0 });
    expect(seen.json().students[0]).toMatchObject({ name: expect.stringContaining('Asha') });
    expect(seen.json().students[0].handIn.files).toHaveLength(4);
    const listed = (await api('GET', `/homework?sectionId=${secA}`, mathsTeacher)).json().data;
    expect(listed.find((h: { id: string }) => h.id === hwId).handIns).toBe(1);

    const trail = await t.db.auditLog.findMany({
      where: { entity: 'homework_hand_in' },
      orderBy: { at: 'asc' },
    });
    expect(trail.at(-1)!.action).toBe('homework.hand_in.submit');
    // The child's answer never goes into the audit log.
    expect(JSON.stringify(trail)).not.toContain('3/4');
  });

  it('marks work handed in after the due date as Late', async () => {
    const res = await api(
      'POST',
      '/homework',
      office,
      hw(secA, sub.ENG, { title: 'Spelling list' }),
    );
    const id = res.json().id as string;
    await t.db.homework.update({
      where: { id },
      data: {
        setOn: new Date(`${addDays(TODAY, -5)}T00:00:00Z`),
        dueOn: new Date(`${addDays(TODAY, -1)}T00:00:00Z`),
      },
    });
    const url = `/homework/children/${kids.Asha}/${id}`;
    await api('PUT', `${url}/hand-in`, parentA.token, { text: 'Done late, sorry.' });
    const late = await api('POST', `${url}/hand-in/submit`, parentA.token);
    expect(late.statusCode, late.body).toBe(200);
    expect(late.json().handIn.late).toBe(true);
    expect((await api('GET', `/homework/${id}/hand-ins`, office)).json().counts).toMatchObject({
      handedIn: 1,
      late: 1,
      notYet: 0,
    });
  });
});

/* ---------- Slice 3: review, send back, close, attachments (homework.md §13 (10)–(14)) ---------- */

describe('homework — review and send back', () => {
  let hwId: string;
  const parentUrl = () => `/homework/children/${kids.Asha}/${hwId}`;
  const staffUrl = () => `/homework/${hwId}/hand-ins/${kids.Asha}`;
  const told = (type: string) =>
    t.db.notification.findMany({ where: { userId: parentA.id, type } });

  beforeAll(async () => {
    hwId = (
      await api(
        'POST',
        '/homework',
        mathsTeacher,
        hw(secA, sub.MATH, { title: 'Ratio word problems' }),
      )
    ).json().id;
    await api('PUT', `${parentUrl()}/hand-in`, parentA.token, { text: 'Answers: 2:3, 4:5' });
    expect((await api('POST', `${parentUrl()}/hand-in/submit`, parentA.token)).statusCode).toBe(
      200,
    );
  });

  it('the teacher reviews with a mark and remark; the parent is told and sees it', async () => {
    // Only someone who may manage that homework: the English-only class teacher of 6-B can't.
    expect(
      (await api('PUT', `${staffUrl()}/review`, classTeacherB, { mark: 'good' })).statusCode,
    ).toBe(404);
    expect(
      (await api('PUT', `${staffUrl()}/review`, mathsTeacher, { mark: 'great' })).statusCode,
    ).toBe(400);
    const res = await api('PUT', `${staffUrl()}/review`, mathsTeacher, {
      mark: 'well_done',
      remark: 'Neat working, Asha!',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().counts).toMatchObject({ handedIn: 1, reviewed: 1 });
    const row = res.json().students.find((s: { studentId: string }) => s.studentId === kids.Asha);
    expect(row.handIn.review).toMatchObject({ mark: 'well_done', remark: 'Neat working, Asha!' });

    const n = await told('homework.hand_in.reviewed');
    expect(n).toHaveLength(1);
    expect(n[0]!.title).toMatch(/Well done/);
    const mine = (await api('GET', parentUrl(), parentA.token)).json().handIn;
    expect(mine.status).toBe('reviewed');
    expect(mine.review.remark).toBe('Neat working, Asha!');
    const card = (await api('GET', `/homework/children/${kids.Asha}`, parentA.token)).json().data;
    expect(card.find((h: { id: string }) => h.id === hwId).handIn).toMatchObject({
      status: 'reviewed',
      mark: 'well_done',
      returned: false,
    });
    // Reviewed work is still final for the parent.
    expect(
      (await api('PUT', `${parentUrl()}/hand-in`, parentA.token, { text: 'x' })).statusCode,
    ).toBe(409);
    // Nobody can review a child who hasn't handed in.
    expect(
      (await api('PUT', `/homework/${hwId}/hand-ins/${kids.Dev}/review`, office, { mark: 'good' }))
        .statusCode,
    ).toBe(404);
  });

  it('sends back with a note; the parent redoes it and hands in again', async () => {
    expect(
      (await api('POST', `${staffUrl()}/send-back`, mathsTeacher, { note: 'x' })).statusCode,
    ).toBe(400);
    const back = await api('POST', `${staffUrl()}/send-back`, mathsTeacher, {
      note: 'Show how you simplified each ratio.',
    });
    expect(back.statusCode, back.body).toBe(200);
    expect(back.json().counts).toMatchObject({ handedIn: 0, reviewed: 0, sentBack: 1, notYet: 1 });
    // Staff see the note, not the redo in progress.
    const row = back.json().students.find((s: { studentId: string }) => s.studentId === kids.Asha);
    expect(row.handIn).toMatchObject({ status: 'draft', text: null, review: null });
    expect(row.handIn.returned.note).toBe('Show how you simplified each ratio.');
    expect(await told('homework.hand_in.returned')).toHaveLength(1);

    const draft = (await api('GET', parentUrl(), parentA.token)).json().handIn;
    expect(draft).toMatchObject({ status: 'draft', text: 'Answers: 2:3, 4:5', review: null });
    expect(draft.returned.note).toBe('Show how you simplified each ratio.');
    await api('PUT', `${parentUrl()}/hand-in`, parentA.token, {
      text: '4/6 = 2/3 so 2:3; 8/10 = 4/5',
    });
    const again = await api('POST', `${parentUrl()}/hand-in/submit`, parentA.token);
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json().handIn).toMatchObject({ status: 'handed_in', returned: null });

    const trail = await t.db.auditLog.findMany({
      where: {
        entity: 'homework_hand_in',
        at: { gte: SINCE },
        action: { in: ['homework.hand_in.review', 'homework.hand_in.send_back'] },
      },
    });
    expect(trail).toHaveLength(2);
    // Remarks and notes stay out of the audit log.
    expect(JSON.stringify(trail)).not.toMatch(/Neat working|simplified/);
  });

  it('closing stops hand-ins and redos until reopened', async () => {
    const fresh = (
      await api('POST', '/homework', mathsTeacher, hw(secA, sub.MATH, { title: 'Closed one' }))
    ).json().id as string;
    const url = `/homework/children/${kids.Asha}/${fresh}`;
    await api('PUT', `${url}/hand-in`, parentA.token, { text: 'draft' });
    expect((await api('POST', `/homework/${fresh}/close`, otherTeacher)).statusCode).toBe(404);
    const closed = await api('POST', `/homework/${fresh}/close`, mathsTeacher);
    expect(closed.statusCode, closed.body).toBe(200);
    expect(closed.json().closedAt).not.toBeNull();
    expect((await api('GET', url, parentA.token)).json().homework.closed).toBe(true);
    expect((await api('POST', `${url}/hand-in/submit`, parentA.token)).statusCode).toBe(409);
    expect((await api('PUT', `${url}/hand-in`, parentA.token, { text: 'more' })).statusCode).toBe(
      409,
    );

    // Sending back is refused while closed (no way to hand in again).
    expect((await api('POST', `/homework/${hwId}/close`, mathsTeacher)).statusCode).toBe(200);
    expect(
      (await api('POST', `${staffUrl()}/send-back`, mathsTeacher, { note: 'Once more please' }))
        .statusCode,
    ).toBe(409);
    // Reviewing still works on closed homework.
    expect(
      (await api('PUT', `${staffUrl()}/review`, mathsTeacher, { mark: 'good' })).statusCode,
    ).toBe(200);

    expect(
      (await api('POST', `/homework/${fresh}/reopen`, mathsTeacher)).json().closedAt,
    ).toBeNull();
    expect((await api('POST', `${url}/hand-in/submit`, parentA.token)).statusCode).toBe(200);
  });

  it('the teacher attaches up to 5 worksheets; parents can open them', async () => {
    const add = (token: string) =>
      api('POST', `/homework/${hwId}/files`, token, { fileName: 'worksheet.pdf', file: PDF });
    expect((await add(classTeacherB)).statusCode).toBe(404);
    const first = await add(mathsTeacher);
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json().files).toHaveLength(1);
    expect(first.json().files[0]).toMatchObject({
      fileName: 'worksheet.pdf',
      mime: 'application/pdf',
    });
    for (let i = 0; i < 4; i++) expect((await add(mathsTeacher)).statusCode).toBe(200);
    expect((await add(mathsTeacher)).statusCode).toBe(400);

    const seen = (await api('GET', parentUrl(), parentA.token)).json().homework.files;
    expect(seen).toHaveLength(5);
    const link = await t.app.inject({ method: 'GET', url: seen[0].url });
    expect(link.statusCode).toBe(200);

    const removed = await api('DELETE', `/homework/${hwId}/files/${seen[0].id}`, mathsTeacher);
    expect(removed.statusCode, removed.body).toBe(200);
    expect(removed.json().files).toHaveLength(4);
    expect((await t.app.inject({ method: 'GET', url: seen[0].url })).statusCode).toBe(404);
  });
});

/* ---------- Library links (homework.md §13 (15)–(19)) ---------- */

describe('homework — library links', () => {
  let hwId: string;
  let forB: string;
  let link: string;
  let draft: string;
  const parentUrl = () => `/homework/children/${kids.Asha}/${hwId}`;
  const resource = async (over: object, publish = true) => {
    const made = await api('POST', '/library/resources', office, {
      title: 'Fractions notes',
      category: 'notes',
      subjectId: sub.MATH,
      audience: { schoolWide: false, classIds: [], sectionIds: [secB] },
      file: { fileName: 'fractions.pdf', data: PDF },
      ...over,
    });
    expect(made.statusCode, made.body).toBe(201);
    if (publish)
      expect(
        (await api('POST', `/library/resources/${made.json().id}/publish`, office)).statusCode,
      ).toBe(200);
    return made.json().id as string;
  };

  beforeAll(async () => {
    await setModule(t, 'library', true);
    // Made for 6-B and view only: linking shares it with the homework's parents (rule 15).
    forB = await resource({ title: 'Fractions notes (6-B)', viewOnly: true });
    link = await resource({
      title: 'Fractions video',
      category: 'video',
      audience: { schoolWide: true, classIds: [], sectionIds: [] },
      file: undefined,
      url: 'https://example.org/fractions',
    });
    draft = await resource({ title: 'Unfinished notes' }, false);
    hwId = (
      await api('POST', '/homework', mathsTeacher, hw(secA, sub.MATH, { title: 'Read the notes' }))
    ).json().id;
  });

  it('whoever may manage the homework links published material; parents open it', async () => {
    const add = (token: string, resourceId: string) =>
      api('POST', `/homework/${hwId}/resources`, token, { resourceId });
    expect((await add(classTeacherB, forB)).statusCode).toBe(404);
    expect((await add(accountant, forB)).statusCode).toBe(403);
    expect((await add(mathsTeacher, draft)).statusCode).toBe(400);
    expect((await add(mathsTeacher, crypto.randomUUID())).statusCode).toBe(400);

    const first = await add(mathsTeacher, forB);
    expect(first.statusCode, first.body).toBe(200);
    expect((await add(mathsTeacher, forB)).json().resources).toHaveLength(1); // once only
    const both = await add(mathsTeacher, link);
    expect(both.json().resources).toMatchObject([
      { id: forB, title: 'Fractions notes (6-B)', kind: 'file', viewOnly: true, available: true },
      { id: link, kind: 'link', url: 'https://example.org/fractions', viewUrl: null },
    ]);
    // Staff can still download a view-only file.
    expect(both.json().resources[0].downloadUrl).not.toBeNull();

    const seen = (await api('GET', parentUrl(), parentA.token)).json().homework.resources;
    expect(seen.map((r: { id: string }) => r.id)).toEqual([forB, link]);
    expect(seen[0].downloadUrl).toBeNull(); // view only for parents
    expect((await t.app.inject({ method: 'GET', url: seen[0].viewUrl })).statusCode).toBe(200);
    // The 6-B parent still can't see 6-A homework.
    expect(
      (await api('GET', `/homework/children/${kids.Dev}/${hwId}`, parentB.token)).statusCode,
    ).toBe(404);
  });

  it('archived material disappears for parents; staff see it greyed until unlinked', async () => {
    expect((await api('POST', `/library/resources/${forB}/archive`, office)).statusCode).toBe(200);
    const seen = (await api('GET', parentUrl(), parentA.token)).json().homework.resources;
    expect(seen.map((r: { id: string }) => r.id)).toEqual([link]);
    const staff = (await api('GET', `/homework?sectionId=${secA}`, mathsTeacher)).json().data;
    const mine = staff.find((h: { id: string }) => h.id === hwId);
    expect(mine.resources.map((r: { available: boolean }) => r.available)).toEqual([false, true]);

    const off = await api('DELETE', `/homework/${hwId}/resources/${forB}`, mathsTeacher);
    expect(off.statusCode, off.body).toBe(200);
    expect(off.json().resources.map((r: { id: string }) => r.id)).toEqual([link]);
    expect(
      (await api('DELETE', `/homework/${hwId}/resources/${forB}`, mathsTeacher)).statusCode,
    ).toBe(404);
    // The library keeps it.
    expect((await api('GET', `/library/resources/${forB}`, office)).statusCode).toBe(200);

    const trail = await t.db.auditLog.findMany({
      where: { entity: 'homework', entityId: hwId, action: { contains: 'resource' } },
      orderBy: { at: 'asc' },
    });
    expect(trail.map((e) => e.action)).toEqual([
      'homework.homework.resource_link',
      'homework.homework.resource_link',
      'homework.homework.resource_unlink',
    ]);
  });

  it('up to 5 per homework', async () => {
    for (let i = 0; i < 4; i++) {
      const id = await resource({ title: `Practice sheet ${i + 1}` });
      expect(
        (await api('POST', `/homework/${hwId}/resources`, mathsTeacher, { resourceId: id }))
          .statusCode,
      ).toBe(200);
    }
    const sixth = await resource({ title: 'Practice sheet 5' });
    const res = await api('POST', `/homework/${hwId}/resources`, mathsTeacher, {
      resourceId: sixth,
    });
    expect(res.statusCode, res.body).toBe(400);
  });

  it('with the Library module off, links are hidden and can’t be added; homework still works', async () => {
    await setModule(t, 'library', false);
    try {
      expect((await api('GET', parentUrl(), parentA.token)).json().homework.resources).toEqual([]);
      const staff = (await api('GET', `/homework?sectionId=${secA}`, mathsTeacher)).json().data;
      expect(staff.find((h: { id: string }) => h.id === hwId).resources).toEqual([]);
      expect(
        (await api('POST', `/homework/${hwId}/resources`, mathsTeacher, { resourceId: link }))
          .statusCode,
      ).toBe(409);
    } finally {
      await setModule(t, 'library', true);
    }
    expect((await api('GET', parentUrl(), parentA.token)).json().homework.resources).toHaveLength(
      5,
    );
  });
});
