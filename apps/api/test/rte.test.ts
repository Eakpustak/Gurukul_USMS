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
  t.db.auditLog.findMany({ where: { action }, orderBy: { at: 'asc' } });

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
