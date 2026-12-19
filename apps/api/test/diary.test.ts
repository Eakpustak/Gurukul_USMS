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

/** Class diary slice 1 (docs/modules/diary.md, rules §13). */
let t: TestApp;
let admin: string;
let office: string;
let mathsTeacher: string;
let classTeacherA: string;
let otherTeacher: string;
let accountant: string;
let parentA: { token: string; id: string };
let parentB: { token: string; id: string };
let secA: string;
let secB: string;
let yearStart: string;
const sub = {} as Record<'ENG' | 'MATH', string>;
const kids: Record<string, string> = {};

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const YESTERDAY = addDays(TODAY, -1);
const api = (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT',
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
  t.db.notification.findMany({ where: { userId, type: 'diary.page.published' } });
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
const line = (sectionId: string, over: object = {}) => ({
  sectionId,
  date: TODAY,
  kind: 'classwork',
  subjectId: sub.MATH,
  text: 'Fractions: like and unlike fractions, page 42.',
  ...over,
});

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'homework', 'diary'])
    await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  await t.db.notification.deleteMany({ where: { type: { startsWith: 'diary.' } } });
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  const mt = await createUser(t.db, 'teacher');
  mathsTeacher = (await login(t.app, mt.email)).token;
  const cta = await createUser(t.db, 'class_teacher');
  classTeacherA = (await login(t.app, cta.email)).token;
  otherTeacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;

  yearStart = addDays(TODAY, -60);
  const y = Number(yearStart.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: yearStart,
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
    ['Asha', secA, '9876500931'],
    ['Dev', secB, '9876500942'],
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
  parentA = await parentLogin('9876500931');
  parentB = await parentLogin('9876500942');

  // Meena teaches Maths in 6-A; Kavya is class teacher of 6-A.
  const teach = await api('PUT', `/staff/${await staffFor(mt.id, 'Meena')}/subjects`, admin, {
    assignments: [{ sectionId: secA, subjectId: sub.MATH }],
  });
  expect(teach.statusCode, teach.body).toBe(200);
  const ct = await api('PUT', `/staff/${await staffFor(cta.id, 'Kavya')}/class-teacher`, admin, {
    sectionIds: [secA],
  });
  expect(ct.statusCode, ct.body).toBe(200);
});
afterAll(async () => {
  await t?.close();
});

describe('diary — writing a page', () => {
  it('a subject teacher writes their subject in their section; nothing else', async () => {
    const opts = (await api('GET', '/diary/options', mathsTeacher)).json();
    expect(opts.sections.map((s: { id: string }) => s.id)).toEqual([secA]);
    expect(opts.sections[0]).toMatchObject({ canWriteGeneral: false, canPublish: false });
    expect(
      opts.sections[0].subjects.map((s: { name: string; canWrite: boolean }) => [
        s.name,
        s.canWrite,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ['Mathematics', true],
        ['English', false],
      ]),
    );

    const added = await api('POST', '/diary/lines', mathsTeacher, line(secA));
    expect(added.statusCode, added.body).toBe(201);
    expect(added.json()).toMatchObject({
      sectionLabel: 'Class 6-A',
      date: TODAY,
      status: 'draft',
      canWrite: true,
      canPublish: false,
      lines: [{ kind: 'classwork', subjectName: 'Mathematics', canEdit: true, edited: false }],
    });

    for (const bad of [
      line(secA, { subjectId: sub.ENG }),
      line(secA, { kind: 'reminder', subjectId: null, text: 'Bring the art kit.' }),
      line(secB),
    ])
      expect((await api('POST', '/diary/lines', mathsTeacher, bad)).statusCode).toBe(403);
    expect(
      (await api('GET', `/diary/page?sectionId=${secB}&date=${TODAY}`, mathsTeacher)).statusCode,
    ).toBe(403);
    expect((await api('GET', '/diary/options', otherTeacher)).json().sections).toEqual([]);
    expect((await api('GET', '/diary/options', accountant)).statusCode).toBe(403);
  });

  it('the class teacher writes any line in their section; the office anywhere', async () => {
    const opts = (await api('GET', '/diary/options', classTeacherA)).json();
    expect(opts.sections[0]).toMatchObject({ id: secA, canWriteGeneral: true, canPublish: true });
    for (const body of [
      line(secA, { subjectId: sub.ENG, text: 'Read the poem “The Kite” aloud.' }),
      line(secA, { kind: 'reminder', subjectId: null, text: 'Bring the art kit tomorrow.' }),
      line(secA, { kind: 'remark', subjectId: null, text: 'A calm, focused day.' }),
    ])
      expect((await api('POST', '/diary/lines', classTeacherA, body)).statusCode).toBe(201);
    expect((await api('POST', '/diary/lines', classTeacherA, line(secB))).statusCode).toBe(403);
    const b = await api(
      'POST',
      '/diary/lines',
      office,
      line(secB, { kind: 'reminder', subjectId: null, text: 'School closes at noon on Friday.' }),
    );
    expect(b.statusCode, b.body).toBe(201);
  });

  it('checks the day, the subject and that classwork has a subject', async () => {
    const ahead = await api(
      'POST',
      '/diary/lines',
      office,
      line(secA, { date: addDays(TODAY, 1) }),
    );
    expect(ahead.statusCode).toBe(400);
    expect(ahead.json().errors[0].path).toBe('date');
    const before = await api(
      'POST',
      '/diary/lines',
      office,
      line(secA, { date: addDays(yearStart, -1) }),
    );
    expect(before.statusCode).toBe(400);
    const noSubject = await api('POST', '/diary/lines', office, line(secA, { subjectId: null }));
    expect(noSubject.statusCode).toBe(400);
    const other = (
      await api('POST', '/academics/subjects', admin, { code: 'SAN', name: 'Sanskrit' })
    ).json().id;
    const notTaught = await api('POST', '/diary/lines', office, line(secA, { subjectId: other }));
    expect(notTaught.statusCode).toBe(400);
    expect(notTaught.json().errors[0].path).toBe('subjectId');
  });

  it('a draft line can be changed or removed without leaving history', async () => {
    const page = (
      await api(
        'POST',
        '/diary/lines',
        classTeacherA,
        line(secA, { date: YESTERDAY, kind: 'reminder', subjectId: null, text: 'Bring a tiffin.' }),
      )
    ).json();
    const id = page.lines[0].id;
    const changed = await api('PATCH', `/diary/lines/${id}`, classTeacherA, {
      text: 'Bring a tiffin and water.',
    });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json().lines[0]).toMatchObject({
      text: 'Bring a tiffin and water.',
      edited: false,
      history: [],
    });
    // Meena can't touch the class teacher's general line.
    expect(
      (await api('PATCH', `/diary/lines/${id}`, mathsTeacher, { text: 'Changed by Meena' }))
        .statusCode,
    ).toBe(403);
    const gone = await api('DELETE', `/diary/lines/${id}`, classTeacherA);
    expect(gone.statusCode).toBe(200);
    expect(gone.json()).toMatchObject({ lines: [], removed: [] });
    expect(await t.db.diaryLine.count({ where: { id } })).toBe(0);
  });
});

describe('diary — publishing and parents', () => {
  it('drafts are hidden from parents; only the class teacher or office publishes', async () => {
    expect((await api('GET', `/diary/children/${kids.Asha}`, parentA.token)).json().data).toEqual(
      [],
    );
    const page = (await api('GET', `/diary/page?sectionId=${secA}&date=${TODAY}`, office)).json();
    expect(page.status).toBe('draft');
    expect((await api('POST', `/diary/pages/${page.id}/publish`, mathsTeacher)).statusCode).toBe(
      403,
    );

    const pub = await api('POST', `/diary/pages/${page.id}/publish`, classTeacherA);
    expect(pub.statusCode, pub.body).toBe(200);
    expect(pub.json()).toMatchObject({ status: 'published', canPublish: false });
    expect((await api('POST', `/diary/pages/${page.id}/publish`, classTeacherA)).statusCode).toBe(
      409,
    );

    // Asha's parent is told once; Dev's (6-B) isn't.
    const told = await bell(parentA.id);
    expect(told).toHaveLength(1);
    expect(told[0]!.title).toContain('Class 6-A');
    expect(await bell(parentB.id)).toHaveLength(0);

    const seen = (await api('GET', `/diary/children/${kids.Asha}`, parentA.token)).json();
    expect(seen.data).toHaveLength(1);
    expect(seen.data[0].date).toBe(TODAY);
    expect(seen.data[0].lines.map((l: { kind: string }) => l.kind)).toEqual([
      'classwork',
      'classwork',
      'reminder',
      'remark',
    ]);
    // 6-B's page is still a draft, and a parent can't read another child's diary.
    expect((await api('GET', `/diary/children/${kids.Dev}`, parentB.token)).json().data).toEqual(
      [],
    );
    expect((await api('GET', `/diary/children/${kids.Dev}`, parentA.token)).statusCode).toBe(404);
  });

  it("an empty page can't be published", async () => {
    const page = (
      await api(
        'POST',
        '/diary/lines',
        office,
        line(secB, { date: YESTERDAY, kind: 'remark', subjectId: null, text: 'Quiet day.' }),
      )
    ).json();
    await api('DELETE', `/diary/lines/${page.lines[0].id}`, office);
    expect((await api('POST', `/diary/pages/${page.id}/publish`, office)).statusCode).toBe(409);
  });

  it('changes after publishing keep the earlier wording; parents see the latest', async () => {
    const page = (
      await api('GET', `/diary/page?sectionId=${secA}&date=${TODAY}`, mathsTeacher)
    ).json();
    const maths = page.lines.find(
      (l: { subjectName: string | null }) => l.subjectName === 'Mathematics',
    );
    const reminder = page.lines.find((l: { kind: string }) => l.kind === 'reminder');
    expect(maths.canEdit).toBe(true);
    expect(reminder.canEdit).toBe(false);

    const edited = await api('PATCH', `/diary/lines/${maths.id}`, mathsTeacher, {
      text: 'Fractions: like and unlike fractions, pages 42–43.',
    });
    expect(edited.statusCode, edited.body).toBe(200);
    const m = edited.json().lines.find((l: { id: string }) => l.id === maths.id);
    expect(m).toMatchObject({
      edited: true,
      text: 'Fractions: like and unlike fractions, pages 42–43.',
    });
    expect(m.history).toEqual([
      expect.objectContaining({
        action: 'edited',
        text: 'Fractions: like and unlike fractions, page 42.',
      }),
    ]);

    const removed = await api('DELETE', `/diary/lines/${reminder.id}`, classTeacherA);
    expect(removed.json().lines.some((l: { id: string }) => l.id === reminder.id)).toBe(false);
    expect(removed.json().removed).toEqual([
      expect.objectContaining({
        id: reminder.id,
        history: [
          expect.objectContaining({ action: 'removed', text: 'Bring the art kit tomorrow.' }),
        ],
      }),
    ]);
    // A removed line can't be changed again.
    expect(
      (await api('PATCH', `/diary/lines/${reminder.id}`, classTeacherA, { text: 'Back again' }))
        .statusCode,
    ).toBe(404);

    // A line added after publishing shows straight away; parents aren't told again.
    const late = await api(
      'POST',
      '/diary/lines',
      classTeacherA,
      line(secA, { kind: 'reminder', subjectId: null, text: 'PT shoes on Monday.' }),
    );
    expect(late.statusCode).toBe(201);
    expect(await bell(parentA.id)).toHaveLength(1);

    const parent = (await api('GET', `/diary/children/${kids.Asha}`, parentA.token)).json().data[0];
    expect(parent.lines.map((l: { text: string }) => l.text)).toEqual([
      'Fractions: like and unlike fractions, pages 42–43.',
      'Read the poem “The Kite” aloud.',
      'A calm, focused day.',
      'PT shoes on Monday.',
    ]);
    expect(parent.lines[0].edited).toBe(true);
    expect(JSON.stringify(parent)).not.toContain('history');

    // Audited in order, never with the text.
    const trail = await t.db.auditLog.findMany({
      where: { entity: 'diary_line', entityId: maths.id },
      orderBy: { at: 'asc' },
    });
    expect(trail.map((e) => e.action)).toEqual(['diary.line.add', 'diary.line.update']);
    const all = await t.db.auditLog.findMany({ where: { action: { startsWith: 'diary.' } } });
    expect(all.some((e) => e.action === 'diary.page.publish')).toBe(true);
    expect(JSON.stringify(all)).not.toContain('Fractions');
    expect(JSON.stringify(all)).not.toContain('art kit');
  });

  it('shows homework set that day while the Homework module is on', async () => {
    const hw = await api('POST', '/homework', mathsTeacher, {
      sectionId: secA,
      subjectId: sub.MATH,
      title: 'Exercise 3.1, questions 1–5',
      dueOn: addDays(TODAY, 2),
    });
    expect(hw.statusCode, hw.body).toBe(201);
    const page = (await api('GET', `/diary/page?sectionId=${secA}&date=${TODAY}`, office)).json();
    expect(page.homework).toEqual([
      {
        subjectName: 'Mathematics',
        title: 'Exercise 3.1, questions 1–5',
        dueOn: addDays(TODAY, 2),
      },
    ]);
    const parent = (await api('GET', `/diary/children/${kids.Asha}`, parentA.token)).json();
    expect(parent.data[0].homework).toHaveLength(1);

    await setModule(t, 'homework', false);
    expect(
      (await api('GET', `/diary/page?sectionId=${secA}&date=${TODAY}`, office)).json().homework,
    ).toEqual([]);
    await setModule(t, 'homework', true);
  });

  it('is off when the module is off', async () => {
    await setModule(t, 'diary', false);
    expect((await api('GET', '/diary/options', office)).statusCode).toBe(403);
    await setModule(t, 'diary', true);
  });
});

describe('diary — parents confirm "Seen" (slice 2)', () => {
  const pageOf = async (sectionId: string, date: string, token = office) =>
    (await api('GET', `/diary/page?sectionId=${sectionId}&date=${date}`, token)).json();
  const asked = (userId: string) =>
    t.db.notification.findMany({ where: { userId, type: 'diary.page.ack_requested' } });

  it('the class teacher asks on a published page; parents are told once', async () => {
    const page = await pageOf(secA, TODAY);
    expect(page).toMatchObject({ ackRequested: false, acks: null, canAsk: true });
    expect(
      (await api('POST', `/diary/pages/${page.id}/ack`, mathsTeacher, { ask: true })).statusCode,
    ).toBe(403);

    const res = await api('POST', `/diary/pages/${page.id}/ack`, classTeacherA, { ask: true });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      ackRequested: true,
      acks: { seen: 0, current: 0, total: 1 },
    });
    await api('POST', `/diary/pages/${page.id}/ack`, classTeacherA, { ask: true });
    expect(await asked(parentA.id)).toHaveLength(1);
    expect(await asked(parentB.id)).toHaveLength(0);
  });

  it('a parent taps Seen; staff see who has, and a change asks for it again', async () => {
    const page = await pageOf(secA, TODAY);
    const card = (await api('GET', `/diary/children/${kids.Asha}`, parentA.token)).json().data[0];
    expect(card).toMatchObject({ id: page.id, ackRequested: true, seen: null });

    const url = `/diary/children/${kids.Asha}/pages/${page.id}/seen`;
    // Another parent can't confirm for Asha, nor for their own child on 6-A's page.
    expect((await api('POST', url, parentB.token)).statusCode).toBe(404);
    expect(
      (await api('POST', `/diary/children/${kids.Dev}/pages/${page.id}/seen`, parentB.token))
        .statusCode,
    ).toBe(404);
    // Staff can't use the parent route.
    expect((await api('POST', url, office)).statusCode).toBe(403);

    const seen = await api('POST', url, parentA.token);
    expect(seen.statusCode, seen.body).toBe(200);
    expect(seen.json().current).toBe(true);

    const acks = (await api('GET', `/diary/pages/${page.id}/acks`, mathsTeacher)).json();
    expect(acks.data).toEqual([
      expect.objectContaining({
        name: expect.stringContaining('Asha'),
        seen: expect.objectContaining({ current: true }),
      }),
    ]);
    expect((await pageOf(secA, TODAY)).acks).toEqual({ seen: 1, current: 1, total: 1 });
    expect((await api('GET', `/diary/pages/${page.id}/acks`, otherTeacher)).statusCode).toBe(404);

    // A change after that: the Seen is for an earlier version until the parent confirms again.
    const v = (await pageOf(secA, TODAY)).version;
    const maths = page.lines.find(
      (l: { subjectName: string | null }) => l.subjectName === 'Mathematics',
    );
    const changed = await api('PATCH', `/diary/lines/${maths.id}`, mathsTeacher, {
      text: 'Fractions: like and unlike fractions, pages 42–44.',
    });
    expect(changed.json()).toMatchObject({
      version: v + 1,
      acks: { seen: 1, current: 0, total: 1 },
    });
    const again = (await api('GET', `/diary/children/${kids.Asha}`, parentA.token)).json().data[0];
    expect(again.seen.current).toBe(false);
    await api('POST', url, parentA.token);
    expect((await pageOf(secA, TODAY)).acks).toEqual({ seen: 1, current: 1, total: 1 });

    const trail = await t.db.auditLog.findMany({
      where: { entity: 'diary_page', entityId: page.id },
      orderBy: { at: 'asc' },
    });
    expect(trail.map((e) => e.action)).toEqual([
      'diary.page.publish',
      'diary.page.ack_request',
      'diary.page.seen',
      'diary.page.seen',
    ]);
  });

  it('asking on a draft says so when published; stopping asking refuses Seen', async () => {
    const draft = (
      await api(
        'POST',
        '/diary/lines',
        office,
        line(secB, {
          date: addDays(TODAY, -2),
          kind: 'reminder',
          subjectId: null,
          text: 'Sign the trip form.',
        }),
      )
    ).json();
    expect(
      (await api('POST', `/diary/pages/${draft.id}/ack`, office, { ask: true })).json().acks,
    ).toBeNull();
    expect(await asked(parentB.id)).toHaveLength(0);
    await api('POST', `/diary/pages/${draft.id}/publish`, office);
    const told = await t.db.notification.findFirst({
      where: {
        userId: parentB.id,
        type: 'diary.page.published',
        data: { path: ['pageId'], equals: draft.id },
      },
    });
    expect(told?.body).toContain('Seen');

    const url = `/diary/children/${kids.Dev}/pages/${draft.id}/seen`;
    expect(
      (await api('POST', `/diary/pages/${draft.id}/ack`, office, { ask: false })).json(),
    ).toMatchObject({
      ackRequested: false,
      acks: null,
    });
    expect((await api('POST', url, parentB.token)).statusCode).toBe(409);
  });
});

describe('diary: notes about chosen children (issue #41)', () => {
  const send = (token: string, over: object = {}) =>
    api('POST', '/diary/notes', token, {
      sectionId: secA,
      date: TODAY,
      studentIds: [kids.Asha],
      text: 'Please send the reading book tomorrow.',
      ...over,
    });
  const child = async (token: string, id: string) =>
    (await api('GET', `/diary/children/${id}`, token)).json();
  const notesBell = (userId: string) =>
    t.db.notification.findMany({ where: { userId, type: 'diary.note.sent' } });
  let noteId: string;

  it('the class teacher sends one; only that child’s parents see it and are told', async () => {
    const res = await send(classTeacherA);
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().data).toEqual([
      expect.objectContaining({ studentId: kids.Asha, subjectName: null, canRemove: true }),
    ]);
    noteId = res.json().data[0].id;
    expect((await child(parentA.token, kids.Asha!)).notes).toEqual([
      {
        id: noteId,
        date: TODAY,
        subjectName: null,
        text: 'Please send the reading book tomorrow.',
      },
    ]);
    expect((await child(parentB.token, kids.Dev!)).notes).toEqual([]);
    const told = await notesBell(parentA.id);
    expect(told).toHaveLength(1);
    // The text stays out of the notification and the audit log.
    expect(JSON.stringify(told)).not.toContain('reading book');
    expect(await notesBell(parentB.id)).toHaveLength(0);
    const audit = await t.db.auditLog.findFirstOrThrow({ where: { action: 'diary.note.send' } });
    expect(JSON.stringify(audit)).not.toContain('reading book');
  });

  it('a subject teacher only for their subject, and sees only their own notes', async () => {
    expect((await send(mathsTeacher)).statusCode).toBe(403);
    expect((await send(mathsTeacher, { subjectId: sub.ENG })).statusCode).toBe(403);
    const res = await send(mathsTeacher, { subjectId: sub.MATH, text: 'Practise tables.' });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().data.map((n: { text: string }) => n.text)).toEqual(['Practise tables.']);
    expect((await api('DELETE', `/diary/notes/${noteId}`, mathsTeacher)).statusCode).toBe(404);
    expect((await send(otherTeacher, { subjectId: sub.MATH })).statusCode).toBe(403);
    expect((await send(parentA.token)).statusCode).toBe(403);
  });

  it('students of another section and days ahead are refused', async () => {
    const other = await send(office, { studentIds: [kids.Asha, kids.Dev] });
    expect(other.statusCode).toBe(400);
    expect(other.json().errors[0].path).toBe('studentIds');
    expect((await send(office, { date: addDays(TODAY, 1) })).statusCode).toBe(400);
  });

  it('a note taken back disappears for the parents', async () => {
    expect((await api('DELETE', `/diary/notes/${noteId}`, classTeacherA)).statusCode).toBe(200);
    const left = (await child(parentA.token, kids.Asha!)).notes as Array<{ id: string }>;
    expect(left.map((n) => n.id)).not.toContain(noteId);
    expect((await api('DELETE', `/diary/notes/${noteId}`, classTeacherA)).statusCode).toBe(404);
  });
});
