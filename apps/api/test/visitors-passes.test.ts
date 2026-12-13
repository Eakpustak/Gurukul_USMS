import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Visitors slice 3 (visitors.md §13 (6)–(8)): gate passes for children leaving early. */
let t: TestApp;
let admin: string;
let office: string;
let principal: string;
let gate: string;
let gateUser: string;
let principalUser: string;
let teacher: string;
let sectionA: string;
let riya: string;
let riyaMother: string;
let riyaParentUser: string;
let kabir: string;
let asha: string;
let uncle: string;

const TODAY = todayIst();
const addDays = (s: string, n: number) =>
  new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);

const api = (method: 'GET' | 'POST' | 'PATCH', url: string, token?: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: token ? bearer(token) : {},
    payload,
  });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.body ? res.json() : null;
};
const since = new Date();
const audits = (action: string) =>
  t.db.auditLog.findMany({ where: { action, at: { gte: since } }, orderBy: { at: 'asc' } });
const admit = async (firstName: string, phone: string) =>
  ok(
    api('POST', '/students', admin, {
      admittedOn: addDays(TODAY, -60),
      student: { firstName, lastName: 'Test', gender: 'female', dob: '2014-05-02' },
      guardians: [{ name: `${firstName} Mother`, relation: 'mother', phone, isPrimary: true }],
      enrollment: { sectionId: sectionA },
    }),
    201,
  );

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  for (const m of ['academics', 'students', 'attendance', 'visitors']) await setModule(t, m, true);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  const p = await createUser(t.db, 'principal');
  principalUser = p.id;
  principal = (await login(t.app, p.email)).token;
  const g = await createUser(t.db, 'gate_security');
  gateUser = g.id;
  gate = (await login(t.app, g.email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'class_teacher')).email)).token;

  const start = addDays(TODAY, -100);
  const y = Number(start.slice(0, 4));
  const year = (
    await ok(
      api('POST', '/academic-years', admin, {
        label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
        startDate: start,
        endDate: addDays(start, 364),
        makeCurrent: true,
      }),
      201,
    )
  ).id;
  await ok(
    api('POST', '/academics/classes/quick-setup', admin, {
      yearId: year,
      classes: [{ name: '3', sections: ['A'] }],
    }),
  );
  sectionA = (await ok(api('GET', `/academics/classes?yearId=${year}`, admin))).data[0].sections[0]
    .id;
  const r = await admit('Riya', '9833300001');
  riya = r.id;
  riyaMother = r.guardians[0].id;
  await ok(api('POST', `/students/guardians/${riyaMother}/access`, admin));
  riyaParentUser = (await t.db.guardian.findUnique({ where: { id: riyaMother } }))!.userId!;
  kabir = (await admit('Kabir', '9833300002')).id;
  asha = (await admit('Asha', '9833300003')).id;
  const list = await ok(
    api('POST', '/visitors/pickup', office, {
      studentId: riya,
      name: 'Vikram Sharma',
      relation: 'Uncle',
      phone: '9833322222',
    }),
    201,
  );
  uncle = list.people[0].id;
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('visitors — gate passes (slice 3)', () => {
  let riyaPass: string;

  it('the gate asks for a pass for a listed person; approvers are told; nothing goes to parents yet', async () => {
    const pass = await ok(
      api('POST', '/visitors/passes', gate, {
        studentId: riya,
        collector: { kind: 'listed', personId: uncle },
        reason: 'Doctor’s appointment',
      }),
      201,
    );
    expect(pass).toMatchObject({
      date: TODAY,
      number: 1,
      student: { id: riya, name: 'Riya Test', classLabel: 'Class 3 A' },
      collector: { kind: 'listed', name: 'Vikram Sharma', relation: 'Uncle', phone: '9833322222' },
      reason: 'Doctor’s appointment',
      status: 'requested',
      decidedAt: null,
      leftAt: null,
    });
    riyaPass = pass.id;
    const asked = await t.db.notification.findMany({
      where: { userId: principalUser, type: 'visitors.pass.requested' },
    });
    expect(asked).toHaveLength(1);
    expect(
      await t.db.notification.count({
        where: { userId: riyaParentUser, type: 'visitors.pass.approved' },
      }),
    ).toBe(0);

    // One open pass per child a day; the gate can't approve or hand over yet.
    const twice = await api('POST', '/visitors/passes', gate, {
      studentId: riya,
      collector: { kind: 'guardian', guardianId: riyaMother },
      reason: 'Again',
    });
    expect(twice.statusCode).toBe(409);
    expect(twice.json().reason).toBe('pass_open');
    expect((await api('POST', `/visitors/passes/${riyaPass}/approve`, gate, {})).statusCode).toBe(
      403,
    );
    const early = await api('POST', `/visitors/passes/${riyaPass}/handover`, gate);
    expect(early.statusCode).toBe(409);
    expect(early.json().reason).toBe('wrong_status');
  });

  it('the office approves; parents are told; the gate hands the child over; the register shows Left early', async () => {
    const ok1 = await ok(api('POST', `/visitors/passes/${riyaPass}/approve`, office, {}));
    expect(ok1.status).toBe('approved');
    expect(ok1.decidedBy).toBeTruthy();
    const told = await t.db.notification.findMany({
      where: { userId: riyaParentUser, type: 'visitors.pass.approved' },
    });
    expect(told).toHaveLength(1);
    expect(told[0]!.title).toBe('Riya may leave school early with Vikram Sharma (Uncle)');
    // The approver's own notice is cleared.
    const asked = await t.db.notification.findFirst({
      where: { userId: principalUser, type: 'visitors.pass.requested' },
    });
    expect(asked?.readAt).toBeTruthy();
    expect(
      (await api('POST', `/visitors/passes/${riyaPass}/approve`, principal, {})).statusCode,
    ).toBe(409);

    const left = await ok(api('POST', `/visitors/passes/${riyaPass}/handover`, gate));
    expect(left.status).toBe('left');
    expect(left.leftAt).toBeTruthy();

    const sheet = await ok(api('GET', `/attendance/sections/${sectionA}/${TODAY}`, admin));
    const row = sheet.rows.find((x: { studentId: string }) => x.studentId === riya);
    expect(row.leftEarly).toEqual({
      at: expect.stringMatching(/^\d\d:\d\d$/),
      with: 'Vikram Sharma (Uncle)',
    });
    expect(
      sheet.rows.find((x: { studentId: string }) => x.studentId === kabir).leftEarly,
    ).toBeNull();
  });

  it('someone not on the list needs name, mobile, relation and last 4 of an ID; the office can refuse', async () => {
    const noId = await api('POST', '/visitors/passes', gate, {
      studentId: kabir,
      collector: { kind: 'other', name: 'Neighbour', relation: 'Neighbour', phone: '9833344444' },
      reason: 'Family emergency',
    });
    expect(noId.statusCode).toBe(400);
    const pass = await ok(
      api('POST', '/visitors/passes', gate, {
        studentId: kabir,
        collector: {
          kind: 'other',
          name: 'Ramu Kaka',
          relation: 'Neighbour',
          phone: '98333 44444',
          idType: 'aadhaar',
          idLast4: '9876',
        },
        reason: 'Family emergency',
      }),
      201,
    );
    expect(pass).toMatchObject({
      number: 2,
      status: 'requested',
      collector: { kind: 'other', idType: 'aadhaar', idLast4: '9876', phone: '9833344444' },
    });
    expect(
      (await api('POST', `/visitors/passes/${pass.id}/refuse`, office, { note: '' })).statusCode,
    ).toBe(400);
    const refused = await ok(
      api('POST', `/visitors/passes/${pass.id}/refuse`, office, {
        note: 'Parents did not confirm on the phone',
      }),
    );
    expect(refused).toMatchObject({
      status: 'refused',
      decisionNote: 'Parents did not confirm on the phone',
    });
    const gateTold = await t.db.notification.findMany({
      where: { userId: gateUser, type: 'visitors.pass.refused' },
    });
    expect(gateTold).toHaveLength(1);
    // A refused pass is closed: a new one may be asked.
    expect((await api('POST', `/visitors/passes/${pass.id}/handover`, gate)).statusCode).toBe(409);
  });

  it('the office issues a pass at once for a guardian; it can be cancelled before handover', async () => {
    const pass = await ok(
      api('POST', '/visitors/passes', office, {
        studentId: asha,
        collector: {
          kind: 'guardian',
          guardianId: (await t.db.studentGuardian.findFirst({ where: { studentId: asha } }))!
            .guardianId,
        },
        reason: 'Fever',
      }),
      201,
    );
    expect(pass).toMatchObject({
      status: 'approved',
      collector: { kind: 'guardian', name: 'Asha Mother', relation: 'Mother' },
    });
    // A guardian of another child or a removed listed person is refused.
    const wrong = await api('POST', '/visitors/passes', gate, {
      studentId: kabir,
      collector: { kind: 'guardian', guardianId: riyaMother },
      reason: 'Fever',
    });
    expect(wrong.statusCode).toBe(400);
    const notListed = await api('POST', '/visitors/passes', gate, {
      studentId: kabir,
      collector: { kind: 'listed', personId: uncle },
      reason: 'Fever',
    });
    expect(notListed.statusCode).toBe(400);

    const cancelled = await ok(
      api('POST', `/visitors/passes/${pass.id}/cancel`, gate, { reason: 'Mother changed plans' }),
    );
    expect(cancelled).toMatchObject({ status: 'cancelled', cancelReason: 'Mother changed plans' });
    expect(
      (await api('POST', `/visitors/passes/${pass.id}/cancel`, gate, { reason: 'Again' }))
        .statusCode,
    ).toBe(409);
  });

  it('lists the day waiting first, with what each role may do; an old open pass is closed for action', async () => {
    const w = await ok(
      api('POST', '/visitors/passes', gate, {
        studentId: asha,
        collector: {
          kind: 'other',
          name: 'Driver',
          relation: 'Driver',
          phone: '9833355555',
          idType: 'other',
          idLast4: 'DL99',
        },
        reason: 'Going home',
      }),
      201,
    );
    const day = await ok(api('GET', '/visitors/passes', gate));
    expect(day).toMatchObject({ date: TODAY, canRequest: true, canApprove: false });
    expect(day.passes.map((p: { status: string }) => p.status)).toEqual([
      'requested',
      'left',
      'refused',
      'cancelled',
    ]);
    expect((await ok(api('GET', '/visitors/passes', office))).canApprove).toBe(true);
    expect(
      (await ok(api('GET', `/visitors/passes?date=${addDays(TODAY, -1)}`, office))).passes,
    ).toEqual([]);

    // Move the waiting pass to yesterday: it can no longer be approved or handed over.
    await t.db.visitorGatePass.update({
      where: { id: w.id },
      data: { passDate: new Date(`${addDays(TODAY, -1)}T00:00:00Z`) },
    });
    const old = await api('POST', `/visitors/passes/${w.id}/approve`, office, {});
    expect(old.statusCode).toBe(409);
    expect(old.json().reason).toBe('past_day');
  });

  it('audits without names or phones; teachers and signed-out users get nothing', async () => {
    expect(await audits('visitors.pass.request')).toHaveLength(3);
    expect(await audits('visitors.pass.issue')).toHaveLength(1);
    expect(await audits('visitors.pass.approve')).toHaveLength(1);
    expect(await audits('visitors.pass.refuse')).toHaveLength(1);
    expect(await audits('visitors.pass.handover')).toHaveLength(1);
    expect(await audits('visitors.pass.cancel')).toHaveLength(1);
    const text = JSON.stringify(
      await t.db.auditLog.findMany({
        where: { action: { startsWith: 'visitors.pass.' }, at: { gte: since } },
      }),
    );
    expect(text).not.toContain('Vikram');
    expect(text).not.toContain('9833344444');
    expect((await api('GET', '/visitors/passes', teacher)).statusCode).toBe(403);
    expect(
      (
        await api('POST', '/visitors/passes', teacher, {
          studentId: kabir,
          collector: { kind: 'guardian', guardianId: riyaMother },
          reason: 'x x',
        })
      ).statusCode,
    ).toBe(403);
    expect((await api('GET', '/visitors/passes')).statusCode).toBe(401);
  });
});
