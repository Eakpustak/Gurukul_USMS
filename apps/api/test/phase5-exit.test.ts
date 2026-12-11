import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COMMUNICATION_FLAGS, todayIst } from '@usms/shared';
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

/**
 * Phase 5 exit check (docs/PHASES.md): the homework loop works end to end, SMS delivery reports
 * are visible, and leave approvals flow, through the same endpoints the teachers, the office, the
 * principal and the parent app use.
 *
 * Class 6-A, four children. Meena teaches Maths in 6-A, Kavya is 6-A's class teacher, Gopal
 * teaches 6-B. Homework: Meena sets Maths; Asha's mother hands in an answer and a photo, Meena
 * sends it back, she redoes it, Meena marks it Well done and closes the homework. SMS: the office
 * sends a holiday SMS to 6-A's parents on the school's own gateway; one number is refused and sent
 * again, then the provider reports three delivered and one not delivered. Leave: Meena asks for a
 * day's casual leave on a Monday, the principal (not the office) approves it, her period that
 * day shows as to be covered, and the office puts in Kavya (Gopal teaches then), who is told and
 * sees it on Today's classes.
 */
let t: TestApp;
const tok = {} as Record<'admin' | 'office' | 'principal' | 'meena' | 'kavya' | 'gopal', string>;
const uid = {} as Record<'meena' | 'principal' | 'kavya', string>;
const staff = {} as Record<'meena' | 'kavya' | 'gopal', string>;
const parent = {} as Record<'asha' | 'bilal', { token: string; id: string }>;
const kids = {} as Record<string, string>;
const sub = {} as Record<'ENG' | 'MATH', string>;
let secA: string;
let secB: string;
let mathsP1: string;

const KIDS = [
  ['Asha', '9876512001'],
  ['Bilal', '9876512002'],
  ['Chirag', '9876512003'],
  ['Diya', '9876512004'],
] as const;

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** A Monday at least a week ahead: the leave day. */
const MON = (() => {
  let d = addDays(TODAY, 7);
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = addDays(d, 1);
  return d;
})();

/** A stand-in SMS gateway: records what it gets; numbers in `refuse` get a 500. */
let gateway: Server;
let gatewayUrl: string;
const received: Array<{ to: string; text: string; ref?: string; callbackUrl?: string }> = [];
const refuse = new Set<string>();

const api = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  token?: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.json();
};
const told = (userId: string, type: string) => t.db.notification.count({ where: { userId, type } });
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
).toString('base64');

async function parentLogin(phone: string) {
  await t.db.otpChallenge.deleteMany();
  smsOutbox.length = 0;
  await api('POST', '/auth/otp/request', undefined, { phone });
  const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
  const res = await ok(api('POST', '/auth/otp/verify', undefined, { phone, code }));
  return { token: res.accessToken as string, id: res.user.id as string };
}

/** Waits for the delivery loop to finish a message. */
async function settled(id: string) {
  for (let i = 0; i < 100; i++) {
    const m = await ok(api('GET', `/notices/messages/${id}`, tok.office));
    if (m.status === 'done') return m;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error('message never finished');
}

beforeAll(async () => {
  gateway = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw);
      if (refuse.has(body.to)) {
        res.statusCode = 500;
        res.end();
        return;
      }
      received.push(body);
      res.end('{}');
    });
  });
  await new Promise<void>((r) => gateway.listen(0, '127.0.0.1', r));
  gatewayUrl = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}/send`;

  t = await createTestApp();
  for (const m of [
    'academics',
    'students',
    'staff',
    'homework',
    'communication',
    'timetable',
    'leave',
  ])
    await setModule(t, m, true);
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key: COMMUNICATION_FLAGS.messages } },
    data: { enabled: true },
  });
  await t.ctx.registry.reload();
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  await t.db.notification.deleteMany({
    where: {
      OR: [
        { type: { startsWith: 'homework.' } },
        { type: { startsWith: 'leave.' } },
        { type: { startsWith: 'timetable.cover' } },
      ],
    },
  });

  tok.admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  tok.office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  const pu = await createUser(t.db, 'principal');
  uid.principal = pu.id;
  tok.principal = (await login(t.app, pu.email)).token;
  const users = {
    meena: await createUser(t.db, 'teacher'),
    kavya: await createUser(t.db, 'class_teacher'),
    gopal: await createUser(t.db, 'teacher'),
  };
  for (const [k, u] of Object.entries(users))
    tok[k as keyof typeof users] = (await login(t.app, u.email)).token;
  uid.meena = users.meena.id;
  uid.kavya = users.kavya.id;

  const start = addDays(TODAY, -60);
  const y = Number(start.slice(0, 4));
  await ok(
    api('POST', '/academic-years', tok.admin, {
      label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
      startDate: start,
      endDate: addDays(TODAY, 300),
      makeCurrent: true,
    }),
    201,
  );
  await api('POST', '/academics/classes/quick-setup', tok.admin, {
    classes: [{ name: '6', sections: ['A', 'B'] }],
  });
  const c = (await ok(api('GET', '/academics/classes', tok.admin))).data[0];
  secA = c.sections.find((s: { name: string }) => s.name === 'A').id;
  secB = c.sections.find((s: { name: string }) => s.name === 'B').id;
  for (const [code, name] of [
    ['ENG', 'English'],
    ['MATH', 'Mathematics'],
  ] as const)
    sub[code] = (await ok(api('POST', '/academics/subjects', tok.admin, { code, name }), 201)).id;
  await ok(
    api('PUT', `/academics/classes/${c.id}/subjects`, tok.admin, {
      subjects: [{ subjectId: sub.ENG }, { subjectId: sub.MATH }],
    }),
  );

  // Meena: Maths in 6-A. Kavya: class teacher of 6-A, English. Gopal: English in 6-B.
  for (const [k, first] of [
    ['meena', 'Meena'],
    ['kavya', 'Kavya'],
    ['gopal', 'Gopal'],
  ] as const) {
    staff[k] = (
      await ok(
        api('POST', '/staff', tok.admin, {
          firstName: first,
          gender: 'female',
          designation: 'TGT',
        }),
        201,
      )
    ).id;
    await t.db.staff.update({ where: { id: staff[k] }, data: { userId: users[k].id } });
  }
  await ok(
    api('PUT', `/staff/${staff.meena}/subjects`, tok.admin, {
      assignments: [{ sectionId: secA, subjectId: sub.MATH }],
    }),
  );
  await ok(
    api('PUT', `/staff/${staff.kavya}/subjects`, tok.admin, {
      assignments: [{ sectionId: secA, subjectId: sub.ENG }],
    }),
  );
  await ok(api('PUT', `/staff/${staff.kavya}/class-teacher`, tok.admin, { sectionIds: [secA] }));
  await ok(
    api('PUT', `/staff/${staff.gopal}/subjects`, tok.admin, {
      assignments: [{ sectionId: secB, subjectId: sub.ENG }],
    }),
  );

  for (const [i, [name, phone]] of KIDS.entries()) {
    const res = await ok(
      api('POST', '/students', tok.admin, {
        student: { firstName: name, gender: i % 2 ? 'male' : 'female', dob: '2014-01-01' },
        guardians: [{ name: `Parent of ${name}`, phone, relation: 'mother' }],
        enrollment: { sectionId: secA, rollNo: i + 1 },
      }),
      201,
    );
    kids[name] = res.id;
    if (i < 2)
      await ok(api('POST', `/students/guardians/${res.guardians[0].id}/access`, tok.admin));
  }
  parent.asha = await parentLogin(KIDS[0][1]);
  parent.bilal = await parentLogin(KIDS[1][1]);

  // After the parents have signed in (their codes come from the memory outbox): the school's
  // own SMS gateway, and the API's public address for delivery reports.
  await t.db.platformService.deleteMany({ where: { kind: { in: ['sms', 'email'] } } });
  await t.db.platformService.create({
    data: { schoolId: t.schoolId, kind: 'sms', settings: { url: gatewayUrl } },
  });
  await t.ctx.services.reload();
  (t.ctx.config as { PUBLIC_API_URL?: string }).PUBLIC_API_URL = 'https://api.test';

  // Monday timetable: P1 Maths 6-A (Meena), P2 English 6-A (Kavya), P1 English 6-B (Gopal).
  const bells = await ok(
    api('POST', '/timetable/bell-schedules', tok.office, {
      name: 'Middle',
      plans: [
        {
          weekdays: [1, 2, 3, 4, 5],
          periods: [
            { name: 'P1', start: '08:00', end: '08:40' },
            { name: 'P2', start: '08:40', end: '09:20' },
          ],
        },
      ],
    }),
    201,
  );
  const [p1, p2] = bells.plans[0].periods.map((p: { id: string }) => p.id);
  const cell = async (section: string, periodId: string, subjectId: string, who: string) => {
    const g = await ok(
      api('PUT', `/timetable/sections/${section}/cells`, tok.office, {
        weekday: 1,
        periodId,
        lessons: [{ subjectId, teacherId: who, sectionIds: [section] }],
      }),
    );
    return (g.lessons as Array<{ id: string; periodId: string; weekday: number }>).find(
      (l) => l.periodId === periodId && l.weekday === 1,
    )!.id;
  };
  mathsP1 = await cell(secA, p1, sub.MATH, staff.meena);
  await cell(secA, p2, sub.ENG, staff.kavya);
  await cell(secB, p1, sub.ENG, staff.gopal);
});

afterAll(async () => {
  delete (t.ctx.config as { PUBLIC_API_URL?: string }).PUBLIC_API_URL;
  await t.db.platformService.deleteMany({ where: { kind: { in: ['sms', 'email'] } } });
  await t.ctx.services.reload();
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  await t.close();
  await new Promise((r) => gateway.close(r));
});

describe('Phase 5 exit: the homework loop', () => {
  let hwId: string;
  const parentUrl = () => `/homework/children/${kids.Asha}/${hwId}`;
  const staffUrl = () => `/homework/${hwId}/hand-ins/${kids.Asha}`;

  it('Meena sets Maths for 6-A; both parents with the app are told and see it', async () => {
    // Not her subject, not her section.
    const eng = { sectionId: secA, subjectId: sub.ENG, title: 'Essay', dueOn: addDays(TODAY, 2) };
    expect((await api('POST', '/homework', tok.meena, eng)).statusCode).toBe(403);
    const made = await ok(
      api('POST', '/homework', tok.meena, {
        sectionId: secA,
        subjectId: sub.MATH,
        title: 'Fractions, exercise 4.2',
        details: 'Questions 1 to 10. Show your working.',
        dueOn: addDays(TODAY, 2),
      }),
      201,
    );
    hwId = made.id;
    expect(made).toMatchObject({ subjectName: 'Mathematics', setOn: TODAY, canManage: true });
    expect(await told(parent.asha.id, 'homework.homework.set')).toBe(1);
    expect(await told(parent.bilal.id, 'homework.homework.set')).toBe(1);
    const card = await ok(api('GET', `/homework/children/${kids.Asha}`, parent.asha.token));
    expect(card.data.map((h: { id: string }) => h.id)).toContain(hwId);
    // Another family can't open Asha's.
    expect((await api('GET', parentUrl(), parent.bilal.token)).statusCode).toBe(404);
  });

  it('Asha’s mother hands in an answer and a photo; it is final and Meena sees it', async () => {
    await ok(api('PUT', `${parentUrl()}/hand-in`, parent.asha.token, { text: 'Q1 3/4, Q2 2/3' }));
    await ok(
      api('POST', `${parentUrl()}/hand-in/files`, parent.asha.token, {
        fileName: 'page1.png',
        file: PNG,
      }),
    );
    const done = await ok(api('POST', `${parentUrl()}/hand-in/submit`, parent.asha.token));
    expect(done.handIn).toMatchObject({ status: 'handed_in', late: false });
    expect(
      (await api('PUT', `${parentUrl()}/hand-in`, parent.asha.token, { text: 'more' })).statusCode,
    ).toBe(409);

    const list = await ok(api('GET', `/homework/${hwId}/hand-ins`, tok.meena));
    expect(list.counts).toMatchObject({ handedIn: 1, late: 0, notYet: 3 });
    const row = list.students.find((s: { studentId: string }) => s.studentId === kids.Asha);
    expect(row.handIn.files).toHaveLength(1);
    // Gopal doesn't teach 6-A.
    expect((await api('GET', `/homework/${hwId}/hand-ins`, tok.gopal)).statusCode).toBe(404);
  });

  it('Meena sends it back with a note; it is redone, marked Well done and the homework closed', async () => {
    const back = await ok(
      api('POST', `${staffUrl()}/send-back`, tok.meena, { note: 'Show how you got Q2.' }),
    );
    expect(back.counts).toMatchObject({ sentBack: 1 });
    expect(await told(parent.asha.id, 'homework.hand_in.returned')).toBe(1);
    const draft = (await ok(api('GET', parentUrl(), parent.asha.token))).handIn;
    expect(draft).toMatchObject({ status: 'draft' });
    expect(draft.returned.note).toBe('Show how you got Q2.');

    await ok(api('PUT', `${parentUrl()}/hand-in`, parent.asha.token, { text: 'Q2: 4/6 = 2/3' }));
    await ok(api('POST', `${parentUrl()}/hand-in/submit`, parent.asha.token));
    const reviewed = await ok(
      api('PUT', `${staffUrl()}/review`, tok.meena, { mark: 'well_done', remark: 'Much clearer.' }),
    );
    expect(reviewed.counts).toMatchObject({ reviewed: 1 });
    expect(await told(parent.asha.id, 'homework.hand_in.reviewed')).toBe(1);
    const mine = (await ok(api('GET', parentUrl(), parent.asha.token))).handIn;
    expect(mine).toMatchObject({ status: 'reviewed' });
    expect(mine.review).toMatchObject({ mark: 'well_done', remark: 'Much clearer.' });

    await ok(api('POST', `/homework/${hwId}/close`, tok.meena));
    // Closed: Bilal's mother can't hand in any more.
    const bilal = `/homework/children/${kids.Bilal}/${hwId}`;
    expect(
      (await api('PUT', `${bilal}/hand-in`, parent.bilal.token, { text: 'late answer' }))
        .statusCode,
    ).toBe(409);

    const trail = await t.db.auditLog.findMany({
      where: { entity: 'homework_hand_in' },
      orderBy: { at: 'asc' },
    });
    expect(trail.map((a) => a.action)).toEqual(
      expect.arrayContaining(['homework.hand_in.send_back', 'homework.hand_in.review']),
    );
    // Remarks and notes stay out of the audit log.
    expect(JSON.stringify(trail)).not.toMatch(/Much clearer|how you got/);
  });
});

describe('Phase 5 exit: SMS delivery reports', () => {
  it('a holiday SMS to 6-A, one number sent again, then delivered / not delivered from the provider', async () => {
    const template = await ok(
      api('POST', '/notices/messages/templates', tok.office, {
        name: 'Holiday notice',
        dltTemplateId: '1107161234567890999',
        senderId: 'EKPSTK',
        body: 'Dear parent, school is closed on {#var#} for {#var#}. - {#var#}',
      }),
      201,
    );
    refuse.add(KIDS[3][1]);
    const sent = await ok(
      api('POST', '/notices/messages', tok.office, {
        channel: 'sms',
        audience: 'sections',
        audienceSections: [secA],
        templateId: template.id,
        slots: [
          { kind: 'text', value: 'Monday' },
          { kind: 'text', value: 'Guru Nanak Jayanti' },
          { kind: 'school_name' },
        ],
      }),
    );
    let m = await settled(sent.message.id);
    expect(m.account).toBe('school');
    expect(m.counts).toMatchObject({ total: 4, sent: 3, failed: 1, delivered: 0 });

    refuse.clear();
    await ok(api('POST', `/notices/messages/${m.id}/retry`, tok.office));
    m = await settled(m.id);
    expect(m.counts).toMatchObject({ total: 4, sent: 4, failed: 0 });
    expect(received).toHaveLength(4);
    expect(received.every((r) => r.ref && r.callbackUrl?.startsWith('https://api.test/'))).toBe(
      true,
    );

    // The provider reports back through each message's signed link.
    const report = (to: string, payload: object) =>
      t.app.inject({
        method: 'POST',
        url: new URL(received.find((r) => r.to === to)!.callbackUrl!).pathname,
        payload,
      });
    for (const [, phone] of KIDS.slice(0, 3))
      expect((await report(phone, { status: 'delivered' })).statusCode).toBe(200);
    expect(
      (await report(KIDS[3][1], { status: 'undelivered', error: 'Number not reachable' }))
        .statusCode,
    ).toBe(200);

    const log = await ok(api('GET', `/notices/messages/${m.id}`, tok.office));
    expect(log.counts).toMatchObject({ sent: 4, delivered: 3, undelivered: 1 });
    expect(log.deliveries.find((d: { to: string }) => d.to === KIDS[3][1])).toMatchObject({
      name: 'Parent of Diya',
      status: 'sent',
      report: 'undelivered',
      error: 'Number not reachable',
    });
    const list = await ok(api('GET', '/notices/messages', tok.office));
    expect(list.data[0].counts).toMatchObject({ delivered: 3, undelivered: 1 });
    // Teachers can't see the log.
    expect((await api('GET', `/notices/messages/${m.id}`, tok.meena)).statusCode).toBe(403);
  });
});

describe('Phase 5 exit: leave approvals and cover', () => {
  let leaveId: string;

  it('Meena asks for Monday off; the principal is told and only the principal decides', async () => {
    const types = (await ok(api('POST', '/leave/types/starters', tok.office))).data as Array<{
      id: string;
      name: string;
    }>;
    const asked = await ok(
      api('POST', '/leave/requests', tok.meena, {
        typeId: types.find((x) => x.name === 'Casual leave')!.id,
        fromDate: MON,
        toDate: MON,
        reason: 'Family function.',
      }),
      201,
    );
    leaveId = asked.id;
    expect(asked).toMatchObject({ status: 'pending', days: 1 });
    expect(await told(uid.principal, 'leave.request.created')).toBe(1);

    // Her periods that day, to be covered.
    const periods = await ok(api('GET', `/leave/requests/${leaveId}/periods`, tok.meena));
    expect(periods).toMatchObject({ timetable: true, total: 1 });

    expect(
      (await api('POST', `/leave/requests/${leaveId}/approve`, tok.office, {})).statusCode,
    ).toBe(403);
    expect(
      (await api('POST', `/leave/requests/${leaveId}/approve`, tok.meena, {})).statusCode,
    ).toBe(403);
    const approved = await ok(
      api('POST', `/leave/requests/${leaveId}/approve`, tok.principal, { note: 'Enjoy.' }),
    );
    expect(approved).toMatchObject({ status: 'approved', unpaidDays: 0 });
    expect(await told(uid.meena, 'leave.request.approved')).toBe(1);
    const bal = await ok(api('GET', '/leave/balance', tok.meena));
    expect(bal.data.find((x: { typeName: string }) => x.typeName === 'Casual leave')).toEqual(
      expect.objectContaining({ taken: 1, waiting: 0 }),
    );
    const day = await ok(api('GET', `/leave/day?date=${MON}`, tok.principal));
    expect(
      day.data.map((x: { staffName: string; status: string }) => `${x.staffName} ${x.status}`),
    ).toEqual(['Meena approved']);
  });

  it('the office puts a free teacher in; Kavya is told and sees it on Today’s classes', async () => {
    const board = await ok(api('GET', `/timetable/cover?date=${MON}`, tok.office));
    expect(board).toMatchObject({ covered: 0, open: 1 });
    expect(board.away[0]).toMatchObject({
      staff: { id: staff.meena },
      leave: { typeName: 'Casual leave' },
    });

    const free = await ok(
      api('GET', `/timetable/cover/free?date=${MON}&lessonId=${mathsP1}`, tok.office),
    );
    // Gopal teaches 6-B in P1, so he's busy; Kavya is free then and knows 6-A.
    expect(free.data.map((x: { name: string }) => x.name)).toEqual(['Kavya']);
    expect(
      (
        await api('PUT', '/timetable/cover', tok.office, {
          date: MON,
          lessonId: mathsP1,
          substituteId: staff.gopal,
          reason: 'leave',
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await api('PUT', '/timetable/cover', tok.meena, {
          date: MON,
          lessonId: mathsP1,
          substituteId: staff.kavya,
          reason: 'leave',
        })
      ).statusCode,
    ).toBe(403);

    const cover = await ok(
      api('PUT', '/timetable/cover', tok.office, {
        date: MON,
        lessonId: mathsP1,
        substituteId: staff.kavya,
        reason: 'leave',
        note: 'Worksheet on the desk',
      }),
    );
    expect(cover).toMatchObject({ substitute: { name: 'Kavya' }, reason: 'leave' });
    expect(await told(uid.kavya, 'timetable.cover.assigned')).toBe(1);
    const today = await ok(api('GET', `/timetable/today?date=${MON}`, tok.kavya));
    expect(today.covering).toEqual([
      expect.objectContaining({ start: '08:00', subjectName: 'Mathematics', forName: 'Meena' }),
    ]);
    const after = await ok(api('GET', `/timetable/cover?date=${MON}`, tok.office));
    expect(after).toMatchObject({ covered: 1, open: 0 });

    const trail = (
      await t.db.auditLog.findMany({
        where: {
          action: {
            in: ['leave.request.create', 'leave.request.approve', 'timetable.cover.assign'],
          },
        },
        orderBy: { at: 'asc' },
      })
    ).map((a) => a.action);
    expect(trail.slice(-3)).toEqual([
      'leave.request.create',
      'leave.request.approve',
      'timetable.cover.assign',
    ]);
  });
});
