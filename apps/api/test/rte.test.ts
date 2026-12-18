import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import { tenant } from '../src/platform/tenant.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** RTE slice 1 (rte.md): the RTE register and the RTE concession per year. */
let t: TestApp;
/** Audit entries from earlier test files stay (the log is append-only); count only this file's. */
const SINCE = new Date();
let admin: string;
let office: string;
let principal: string;
let teacher: string;
let accountant: string;
let tuition: string;
let transport: string;
let thisYear: string;
let yearLabel: string;
let sectionA: string;
const kids = {} as Record<'riya' | 'kabir' | 'left', string>;

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const api = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT',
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
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.json();
};
const randomId = () => '01900000-0000-7000-8000-000000000001';
const audits = (action: string) =>
  t.db.auditLog.findMany({ where: { action, at: { gte: SINCE } }, orderBy: { at: 'asc' } });

const admit = async (
  student: { firstName: string; lastName: string; gender: string },
  guardians: Array<{ name: string; relation: string; phone: string; isPrimary?: boolean }>,
) =>
  (
    await ok(
      api('POST', '/students', admin, {
        admittedOn: addDays(TODAY, -60),
        student: { ...student, dob: '2014-05-02' },
        guardians,
        enrollment: { sectionId: sectionA },
      }),
      201,
    )
  ).id as string;
const sharmas = [
  { name: 'Anita Sharma', relation: 'mother', phone: '9811100001', isPrimary: true },
  { name: 'Vikram Sharma', relation: 'father', phone: '9811100002' },
];

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'fees', 'rte']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'class_teacher')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;

  const start = addDays(TODAY, -100);
  const y = Number(start.slice(0, 4));
  yearLabel = `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  thisYear = (
    await ok(
      api('POST', '/academic-years', admin, {
        label: yearLabel,
        startDate: start,
        endDate: addDays(start, 364),
        makeCurrent: true,
      }),
      201,
    )
  ).id;
  await ok(
    api('POST', '/academics/classes/quick-setup', admin, {
      yearId: thisYear,
      classes: [{ name: '1', sections: ['A'] }],
    }),
  );
  const cls = (await ok(api('GET', `/academics/classes?yearId=${thisYear}`, admin))).data[0];
  sectionA = cls.sections[0].id;
  kids.riya = await admit({ firstName: 'Riya', lastName: 'Sharma', gender: 'female' }, sharmas);
  kids.kabir = await admit({ firstName: 'Kabir', lastName: 'Rao', gender: 'male' }, [
    { name: 'Leela Rao', relation: 'grandparent', phone: '9811100003', isPrimary: true },
  ]);
  kids.left = await admit({ firstName: 'Meera', lastName: 'Iyer', gender: 'female' }, [
    { name: 'Ravi Iyer', relation: 'father', phone: '9811100004', isPrimary: true },
  ]);
  await ok(api('PATCH', `/students/${kids.left}`, admin, { status: 'left' }));

  const head = async (name: string) =>
    (await ok(api('POST', '/fees/heads', accountant, { name, frequency: 'monthly' }), 201))
      .id as string;
  tuition = await head('Tuition fee');
  transport = await head('Transport');
  await ok(
    api('PUT', `/fees/structures/${cls.id}`, accountant, {
      items: [
        { headId: tuition, amountPaise: 150_000 },
        { headId: transport, amountPaise: 80_000 },
      ],
    }),
  );
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

const rteConcessions = (studentId: string) =>
  t.db.feeConcession.findMany({
    where: { studentId, kind: 'rte' },
    include: { heads: true },
    orderBy: { createdAt: 'asc' },
  });

describe('rte — the RTE register (slice 1)', () => {
  it('is for the office, principal and accountant; only office and principal change it', async () => {
    const list = await ok(api('GET', '/rte', accountant));
    expect(list).toMatchObject({
      year: { id: thisYear },
      data: [],
      settings: { headIds: [] },
      feesOn: true,
      counts: { current: 0, ended: 0 },
      canManage: false,
      canSettings: false,
    });
    expect(list.heads.map((h: { name: string }) => h.name)).toEqual(['Transport', 'Tuition fee']);
    expect((await api('GET', '/rte', teacher)).statusCode).toBe(403);
    const body = { studentId: kids.riya, allottedOn: addDays(TODAY, -60) };
    expect((await api('POST', '/rte', accountant, body)).statusCode).toBe(403);
    expect((await api('PUT', '/rte/settings', office, { headIds: [tuition] })).statusCode).toBe(
      403,
    );
    expect((await ok(api('GET', '/rte', office))).canManage).toBe(true);
  });

  it('marks a student RTE; without covered heads no concession is asked yet', async () => {
    const r = await ok(
      api('POST', '/rte', office, {
        studentId: kids.riya,
        allottedOn: addDays(TODAY, -60),
        allotmentRef: '  RTE/2026/ 00123 ',
        note: 'Lottery round 1',
      }),
      201,
    );
    expect(r.student).toMatchObject({
      studentId: kids.riya,
      name: 'Riya Sharma',
      classLabel: 'Class 1 A',
      allotmentRef: 'RTE/2026/ 00123',
      concession: 'none',
      endedOn: null,
    });
    expect(r.concession).toEqual({ ok: false, reason: 'no_settings' });
    // Already on the register; a left student and a future date are refused.
    expect(
      (await api('POST', '/rte', office, { studentId: kids.riya, allottedOn: TODAY })).statusCode,
    ).toBe(409);
    expect(
      (await api('POST', '/rte', office, { studentId: kids.left, allottedOn: TODAY })).statusCode,
    ).toBe(409);
    expect(
      (
        await api('POST', '/rte', office, {
          studentId: kids.kabir,
          allottedOn: addDays(TODAY, 1),
        })
      ).statusCode,
    ).toBe(400);
    expect((await audits('rte.student.create')).length).toBe(1);
  });

  it('covered heads, then Apply asks for a 100 % RTE concession on them only', async () => {
    expect(
      (await api('PUT', '/rte/settings', principal, { headIds: [randomId()] })).statusCode,
    ).toBe(400);
    await ok(api('PUT', '/rte/settings', principal, { headIds: [tuition] }));
    const res = await ok(api('POST', '/rte/apply', office, { yearId: thisYear }));
    expect(res).toEqual({ requested: 1, skipped: [] });
    const [c] = await rteConcessions(kids.riya);
    expect(c).toMatchObject({ mode: 'percent', value: 10_000, status: 'pending' });
    expect(c!.heads.map((h) => h.headId)).toEqual([tuition]);
    expect((await ok(api('GET', '/rte', office))).data[0].concession).toBe('pending');

    // The principal approves it like any concession.
    await ok(api('POST', `/fees/concessions/${c!.id}/decide`, principal, { decision: 'approve' }));
    expect((await ok(api('GET', '/rte', office))).data[0].concession).toBe('approved');
    // Applying again asks for nothing more.
    expect(await ok(api('POST', '/rte/apply', office, { yearId: thisYear }))).toEqual({
      requested: 0,
      skipped: [],
    });
  });

  it('marking a student once heads are set asks for the concession straight away', async () => {
    const r = await ok(
      api('POST', '/rte', office, { studentId: kids.kabir, allottedOn: addDays(TODAY, -50) }),
      201,
    );
    expect(r.concession).toEqual({ ok: true, status: 'pending' });
    expect(r.student.concession).toBe('pending');
    // Covered heads the class isn't charged are left out; none charged → skipped with a reason.
    await ok(api('PUT', '/rte/settings', principal, { headIds: [] }));
    expect((await api('POST', '/rte/apply', office, { yearId: thisYear })).statusCode).toBe(409);
    await ok(api('PUT', '/rte/settings', principal, { headIds: [tuition] }));
  });

  it('ends RTE (kept as ended, concession stays); a student can be marked again', async () => {
    const list = await ok(api('GET', '/rte', office));
    const riya = list.data.find((s: { studentId: string }) => s.studentId === kids.riya);
    expect(
      (await api('POST', `/rte/${riya.id}/end`, office, { endedOn: TODAY, reason: 'x' }))
        .statusCode,
    ).toBe(400);
    const ended = await ok(
      api('POST', `/rte/${riya.id}/end`, office, {
        endedOn: TODAY,
        reason: 'Moved to another state',
      }),
    );
    expect(ended).toMatchObject({ endedOn: TODAY, endReason: 'Moved to another state' });
    expect(
      (await api('POST', `/rte/${riya.id}/end`, office, { endedOn: TODAY, reason: 'Again please' }))
        .statusCode,
    ).toBe(409);
    const after = await ok(api('GET', '/rte', office));
    expect(after.counts).toEqual({ current: 1, ended: 1 });
    expect((await ok(api('GET', '/rte?ended=true', office))).data[0].studentId).toBe(kids.riya);
    // The approved concession isn't cancelled by ending RTE.
    expect((await rteConcessions(kids.riya))[0]!.status).toBe('approved');

    const again = await ok(
      api('POST', '/rte', office, { studentId: kids.riya, allottedOn: TODAY }),
      201,
    );
    expect(again.concession).toEqual({ ok: false, reason: 'already' });
    // Records are never deleted.
    await expect(
      tenant.run(t.schoolId, () => t.db.$executeRaw`DELETE FROM rte_students`),
    ).rejects.toThrow(/permission denied/);
  });

  it('without fees the register still works and concessions show as off', async () => {
    await setModule(t, 'fees', false);
    const list = await ok(api('GET', '/rte', office));
    expect(list.feesOn).toBe(false);
    expect(list.heads).toEqual([]);
    expect(list.data.every((s: { concession: string }) => s.concession === 'off')).toBe(true);
    expect((await api('POST', '/rte/apply', office, { yearId: thisYear })).statusCode).toBe(409);
    await setModule(t, 'fees', true);
  });
});

describe('rte — RTE seats in admissions (slice 2)', () => {
  let classId: string;
  const apply = (over: object = {}) =>
    api('POST', '/admissions/applications', office, {
      yearId: thisYear,
      classId,
      firstName: 'Ishaan',
      lastName: 'Patra',
      dob: '2020-03-01',
      gender: 'male',
      guardianName: 'Rekha Patra',
      guardianRelation: 'mother',
      guardianPhone: '9876500001',
      stage: 'applied',
      ...over,
    });
  const offer = (id: string, token = office, beyondSeats = false) =>
    api('POST', `/admissions/applications/${id}/stage`, token, {
      stage: 'offered',
      ...(beyondSeats ? { beyondSeats } : {}),
    });

  beforeAll(async () => {
    await setModule(t, 'admissions', true);
    classId = (await ok(api('GET', `/academics/classes?yearId=${thisYear}`, admin))).data[0].id;
  });

  it('the principal keeps RTE seats within a class’s seats', async () => {
    const put = (rteSeats: number | null, seats: number | null = 3) =>
      api('PUT', '/admissions/seats', principal, {
        yearId: thisYear,
        classes: [{ classId, seats, test: false, rteSeats }],
      });
    expect((await put(4)).statusCode).toBe(400);
    const s = await ok(put(1));
    expect(s.rteOn).toBe(true);
    expect(s.classes[0]).toMatchObject({ seats: 3, rteSeats: 1, rteTaken: 0 });
    // Left out: unchanged.
    const again = await ok(
      api('PUT', '/admissions/seats', principal, {
        yearId: thisYear,
        classes: [{ classId, seats: 3, test: false }],
      }),
    );
    expect(again.classes[0].rteSeats).toBe(1);
  });

  it('RTE applications fill only the RTE seats, others only the rest', async () => {
    const r1 = await ok(
      apply({ rte: true, rteRef: 'RTE/2026/0777', rteAllottedOn: addDays(TODAY, -5) }),
      201,
    );
    expect(r1.rte).toEqual({ ref: 'RTE/2026/0777', allottedOn: addDays(TODAY, -5) });
    expect(r1.seats.rte).toEqual({ total: 1, taken: 0 });
    // Allotment details without the RTE tick are refused.
    expect((await apply({ rteRef: 'X-1' })).statusCode).toBe(400);
    const r2 = await ok(apply({ firstName: 'Diya', rte: true }), 201);
    const g = await Promise.all(
      ['Anu', 'Bela', 'Charu'].map(async (firstName) => (await ok(apply({ firstName }), 201)).id),
    );

    await ok(offer(r1.id));
    const full = await offer(r2.id);
    expect(full.statusCode).toBe(409);
    expect(full.json().detail).toMatch(/All 1 RTE seats are taken/);
    // General seats: 3 − 1 = 2.
    await ok(offer(g[0]!));
    await ok(offer(g[1]!));
    expect((await offer(g[2]!)).json().detail).toMatch(/All 2 general seats are taken/);
    // The principal can still offer beyond the seats.
    await ok(offer(r2.id, principal, true));
    const seats = await ok(api('GET', `/admissions/seats?yearId=${thisYear}`, office));
    expect(seats.classes[0]).toMatchObject({ rteTaken: 2, offered: 4 });

    // Turning RTE off for an offered application needs a general seat.
    expect(
      (await api('PATCH', `/admissions/applications/${r2.id}`, office, { rte: false })).statusCode,
    ).toBe(409);
  });

  it('admitting an RTE application puts the student on the RTE register with the concession', async () => {
    const list = await ok(
      api('GET', `/admissions/applications?yearId=${thisYear}&stage=offered`, office),
    );
    const r1 = list.data.find((a: { firstName: string }) => a.firstName === 'Ishaan');
    const sectionId = (await ok(api('GET', `/academics/classes?yearId=${thisYear}`, admin))).data[0]
      .sections[0].id;
    const admitted = await ok(
      api('POST', `/admissions/applications/${r1.id}/admit`, admin, {
        sectionId,
        gender: 'male',
        dob: '2020-03-01',
      }),
    );
    expect(admitted.stage).toBe('admitted');
    const reg = await ok(api('GET', '/rte', office));
    const row = reg.data.find((s: { studentId: string }) => s.studentId === admitted.studentId);
    expect(row).toMatchObject({
      name: 'Ishaan Patra',
      allottedOn: addDays(TODAY, -5),
      allotmentRef: 'RTE/2026/0777',
      note: `Admitted from application ${r1.number}`,
      concession: 'pending',
    });
    // A general application admitted stays off the register.
    const anu = list.data.find((a: { firstName: string }) => a.firstName === 'Anu');
    const g = await ok(
      api('POST', `/admissions/applications/${anu.id}/admit`, admin, {
        sectionId,
        gender: 'female',
        dob: '2020-04-01',
      }),
    );
    expect(
      (await ok(api('GET', '/rte', office))).data.some(
        (s: { studentId: string }) => s.studentId === g.studentId,
      ),
    ).toBe(false);
  });

  it('with RTE off, seats are shared and RTE can’t be ticked', async () => {
    await setModule(t, 'rte', false);
    const s = await ok(api('GET', `/admissions/seats?yearId=${thisYear}`, office));
    expect(s.rteOn).toBe(false);
    expect((await apply({ firstName: 'Esha', rte: true })).statusCode).toBe(409);
    const a = await ok(apply({ firstName: 'Esha' }), 201);
    expect(a.seats.rte).toBeNull();
    await setModule(t, 'rte', true);
  });
});

describe('rte — reimbursement claims (slice 3)', () => {
  let claimId: string;
  let classOfA: string;
  const claim = (id = claimId) => ok(api('GET', `/rte/claims/${id}`, office));
  type Line = { id: string; name: string; amountPaise: number; included: boolean };

  beforeAll(async () => {
    const classes = (await ok(api('GET', `/academics/classes?yearId=${thisYear}`, admin)))
      .data as Array<{
      id: string;
      sections: Array<{ id: string }>;
    }>;
    classOfA = classes.find((c) => c.sections.some((s) => s.id === sectionA))!.id;
  });

  it('is for the office, principal and accountant; needs the state’s rate first', async () => {
    expect((await api('GET', '/rte/claims', teacher)).statusCode).toBe(403);
    const list = await ok(api('GET', '/rte/claims', accountant));
    expect(list).toMatchObject({ data: [], canManage: true, canClose: false, canRates: false });
    expect(list.rates.defaultPaise).toBeNull();
    const c = await api('POST', '/rte/claims', office, { yearId: thisYear, name: 'First half' });
    expect(c.statusCode).toBe(409);
    expect(c.json().detail).toMatch(/rate per child/);
    expect(
      (await api('PUT', '/rte/rates', office, { yearId: thisYear, defaultPaise: 1, classes: [] }))
        .statusCode,
    ).toBe(403);
  });

  it('the principal sets the year’s rate and a class’s own', async () => {
    const r = await ok(
      api('PUT', '/rte/rates', principal, {
        yearId: thisYear,
        defaultPaise: 1_200_000,
        classes: [{ classId: classOfA, amountPaise: 1_500_000 }],
      }),
    );
    expect(r.defaultPaise).toBe(1_200_000);
    expect(r.classes.find((c: { classId: string }) => c.classId === classOfA).amountPaise).toBe(
      1_500_000,
    );
    expect(
      (
        await api('PUT', '/rte/rates', principal, {
          yearId: thisYear,
          defaultPaise: null,
          classes: [{ classId: randomId(), amountPaise: 100 }],
        })
      ).statusCode,
    ).toBe(400);
    expect((await audits('rte.rates.update')).length).toBe(1);
  });

  it('a draft lists the year’s RTE children at their class’s rate; the office picks', async () => {
    const c = await ok(
      api('POST', '/rte/claims', office, { yearId: thisYear, name: 'First half' }),
      201,
    );
    claimId = c.id;
    expect(c).toMatchObject({ number: 'C-1', status: 'draft', yearLabel });
    expect(c.lines.length).toBeGreaterThan(1);
    // Ended RTE records still count for the year they were on the register.
    expect(c.lines.some((l: Line) => l.name.startsWith('Riya'))).toBe(true);
    const inA = c.lines.find((l: Line & { classLabel: string }) => l.classLabel?.endsWith(' A'));
    expect([1_500_000, 1_200_000]).toContain(inA.amountPaise);
    expect(c.totalPaise).toBe(
      c.lines.filter((l: Line) => l.included).reduce((n: number, l: Line) => n + l.amountPaise, 0),
    );
    expect(c.children).toBe(c.lines.length);

    const [first, second] = c.lines as Line[];
    const patch = (lineId: string, body: object) =>
      api('PATCH', `/rte/claims/${claimId}/lines/${lineId}`, office, body);
    expect((await patch(first!.id, { included: false })).statusCode).toBe(400);
    const out = await ok(patch(first!.id, { included: false, excludeReason: 'Not in state list' }));
    expect(out.totalPaise).toBe(c.totalPaise - first!.amountPaise);
    expect(out.children).toBe(c.children - 1);
    const half = await ok(patch(second!.id, { amountPaise: 600_000 }));
    expect(half.totalPaise).toBe(out.totalPaise - second!.amountPaise + 600_000);
    expect((await patch(second!.id, { amountPaise: 0 })).statusCode).toBe(400);
  });

  it('sent claims are fixed; the state pays in parts, never more than is owed', async () => {
    const send = (body: object) => api('POST', `/rte/claims/${claimId}/submit`, office, body);
    expect((await send({ submittedOn: addDays(TODAY, 1) })).statusCode).toBe(400);
    const sent = await ok(send({ submittedOn: TODAY, reference: 'PORTAL/7781' }));
    expect(sent).toMatchObject({ status: 'submitted', submittedRef: 'PORTAL/7781' });
    expect(sent.outstandingPaise).toBe(sent.totalPaise);
    expect(
      (
        await api('PATCH', `/rte/claims/${claimId}/lines/${sent.lines[0].id}`, office, {
          included: true,
        })
      ).statusCode,
    ).toBe(409);

    const pay = (amountPaise: number, token = accountant, receivedOn = TODAY) =>
      api('POST', `/rte/claims/${claimId}/payments`, token, {
        receivedOn,
        amountPaise,
        reference: 'UTR123',
      });
    expect((await pay(sent.totalPaise + 1)).statusCode).toBe(400);
    expect((await pay(100, accountant, addDays(TODAY, -1))).statusCode).toBe(400);
    const part = await ok(pay(500_000));
    expect(part).toMatchObject({ status: 'submitted', receivedPaise: 500_000 });
    const full = await ok(pay(sent.totalPaise - 500_000));
    expect(full).toMatchObject({ status: 'received', outstandingPaise: 0 });
    expect((await pay(1)).statusCode).toBe(409);

    // A mistake: void the second payment; the claim is back to sent.
    const voided = await ok(
      api('POST', `/rte/claims/${claimId}/payments/${full.payments[1].id}/void`, office, {
        reason: 'Typed the wrong amount',
      }),
    );
    expect(voided).toMatchObject({ status: 'submitted', receivedPaise: 500_000 });
    expect(voided.payments[1].voidReason).toBe('Typed the wrong amount');
    // Payments are never edited or deleted.
    await expect(
      tenant.run(t.schoolId, () => t.db.$executeRaw`DELETE FROM rte_claim_payments`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      tenant.run(
        t.schoolId,
        () => t.db.$executeRaw`UPDATE rte_claim_payments SET amount_paise = 1`,
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it('only the principal closes it short, with a reason; a cancelled claim frees nothing', async () => {
    const close = (token: string) =>
      api('POST', `/rte/claims/${claimId}/close`, token, { reason: 'State paid 50 % this year' });
    expect((await close(office)).statusCode).toBe(403);
    expect(
      (await api('POST', `/rte/claims/${claimId}/cancel`, office, { reason: 'Wrong year' }))
        .statusCode,
    ).toBe(409);
    const closed = await ok(close(principal));
    expect(closed).toMatchObject({ status: 'closed', closeReason: 'State paid 50 % this year' });
    const list = await ok(api('GET', `/rte/claims?yearId=${thisYear}`, principal));
    expect(list.totals).toEqual({
      claimedPaise: closed.totalPaise,
      receivedPaise: 500_000,
      outstandingPaise: 0,
    });

    // A second claim shows who is already on another claim, and can be cancelled.
    const second = await ok(
      api('POST', '/rte/claims', office, { yearId: thisYear, name: 'Second half' }),
      201,
    );
    expect(second.number).toBe('C-2');
    expect(second.lines.some((l: { otherClaims: string[] }) => l.otherClaims.includes('C-1'))).toBe(
      true,
    );
    const cancelled = await ok(
      api('POST', `/rte/claims/${second.id}/cancel`, office, { reason: 'Made by mistake' }),
    );
    expect(cancelled.status).toBe('cancelled');
    expect((await audits('rte.claim.payment')).length).toBe(2);
    expect((await audits('rte.claim.close')).length).toBe(1);
    expect((await claim()).status).toBe('closed');
  });
});

describe('rte — scholarships (slice 4)', () => {
  let schemeId: string;
  let sid: string;
  const add = (over: object = {}, token = office) =>
    api('POST', '/rte/scholarships', token, {
      schemeId,
      studentId: kids.kabir,
      yearId: thisYear,
      appliedOn: addDays(TODAY, -20),
      applicationNo: 'NSP/26/0091',
      ...over,
    });
  const move = (body: object, token = office) =>
    api('POST', `/rte/scholarships/${sid}/move`, token, body);

  it('is for the office, principal and accountant; office keeps the schemes', async () => {
    expect((await api('GET', '/rte/scholarships', teacher)).statusCode).toBe(403);
    const l = await ok(api('GET', '/rte/scholarships', accountant));
    expect(l).toMatchObject({ data: [], schemes: [], canManage: false, canReceive: true });
    const scheme = {
      name: 'Pre-matric scholarship',
      giver: 'state',
      amountPaise: 300_000,
      applyBy: addDays(TODAY, 30),
      paysTo: 'parent',
    };
    expect((await api('POST', '/rte/schemes', accountant, scheme)).statusCode).toBe(403);
    const s = await ok(api('POST', '/rte/schemes', office, scheme), 201);
    schemeId = s.id;
    expect(s).toMatchObject({ name: 'Pre-matric scholarship', active: true });
    expect(
      (await api('POST', '/rte/schemes', office, { ...scheme, name: 'pre-matric SCHOLARSHIP' }))
        .statusCode,
    ).toBe(400);
  });

  it('one live scholarship per scheme, student and year', async () => {
    expect((await add({ appliedOn: addDays(TODAY, 1) })).statusCode).toBe(400);
    const s = await ok(add(), 201);
    sid = s.id;
    expect(s).toMatchObject({
      status: 'applied',
      applicationNo: 'NSP/26/0091',
      schemeName: 'Pre-matric scholarship',
    });
    expect((await add()).statusCode).toBe(409);
  });

  it('moves forward only; sanction needs an amount, rejection a reason', async () => {
    expect((await move({ to: 'sanctioned' })).statusCode).toBe(400);
    expect((await move({ to: 'verified', on: addDays(TODAY, -30) })).statusCode).toBe(400);
    expect((await ok(move({ to: 'verified', on: addDays(TODAY, -10) }))).status).toBe('verified');
    expect((await move({ to: 'verified' })).statusCode).toBe(409);
    const sanctioned = await ok(
      move({ to: 'sanctioned', on: addDays(TODAY, -5), amountPaise: 300_000 }),
    );
    expect(sanctioned).toMatchObject({ status: 'sanctioned', sanctionedPaise: 300_000 });
    // Accountants record the money but can't move steps.
    expect((await move({ to: 'withdrawn', reason: 'Family moved' }, accountant)).statusCode).toBe(
      403,
    );
  });

  it('received records who got it; then it is final; fees are untouched', async () => {
    const feesBefore = await t.db.feeLedgerEntry.count();
    const receive = (body: object, token = accountant) =>
      api('POST', `/rte/scholarships/${sid}/receive`, token, body);
    expect(
      (await receive({ receivedOn: addDays(TODAY, -6), amountPaise: 300_000, paidTo: 'parent' }))
        .statusCode,
    ).toBe(400);
    const r = await ok(
      receive({ receivedOn: TODAY, amountPaise: 300_000, paidTo: 'parent', reference: 'DBT 7781' }),
    );
    expect(r).toMatchObject({ status: 'received', receivedPaise: 300_000, paidTo: 'parent' });
    expect(
      (await receive({ receivedOn: TODAY, amountPaise: 1, paidTo: 'school' })).statusCode,
    ).toBe(409);
    expect((await move({ to: 'rejected', reason: 'Too late' })).statusCode).toBe(409);
    expect(await t.db.feeLedgerEntry.count()).toBe(feesBefore);
    const l = await ok(api('GET', `/rte/scholarships?yearId=${thisYear}`, principal));
    expect(l.counts.received).toBe(1);
    expect(l.totals).toEqual({ sanctionedPaise: 300_000, receivedPaise: 300_000 });
    expect((await audits('rte.scholarship.receive')).length).toBe(1);
  });

  it('a rejected one can be applied for again; switched-off schemes take no new ones', async () => {
    const s = await ok(add({ studentId: kids.riya }), 201);
    sid = s.id;
    expect((await move({ to: 'rejected' })).statusCode).toBe(400);
    expect((await ok(move({ to: 'rejected', reason: 'Income certificate missing' }))).reason).toBe(
      'Income certificate missing',
    );
    await ok(add({ studentId: kids.riya }), 201);
    await ok(api('PATCH', `/rte/schemes/${schemeId}`, office, { active: false }));
    expect((await add({ studentId: kids.left })).statusCode).toBe(400);
    await expect(
      tenant.run(t.schoolId, () => t.db.$executeRaw`DELETE FROM rte_scholarships`),
    ).rejects.toThrow(/permission denied/);
  });
});
