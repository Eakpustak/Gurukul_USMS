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

/** Fees slice 3: concessions and the school's concession rules (docs/modules/fees.md §13). */
let t: TestApp;
let admin: string;
let principal: string;
let principalId: string;
let accountant: string;
let accountantId: string;
let office: string;
let teacher: string;
let yearId: string;
let asha: string;
let bilal: string;
let tuition: string;
let bus: string;
let exam: string;

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

const head = async (name: string, frequency: string) => {
  const res = await api('POST', '/fees/heads', accountant, { name, frequency });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
};

const concession = async (body: object, token = accountant) => {
  const res = await api('POST', '/fees/concessions', token, {
    studentId: asha,
    yearId,
    kind: 'sibling',
    reason: 'Elder sister in Class 8',
    ...body,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
};

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'fees']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  const p = await createUser(t.db, 'principal');
  principal = (await login(t.app, p.email)).token;
  principalId = p.id;
  const a = await createUser(t.db, 'accountant');
  accountant = (await login(t.app, a.email)).token;
  accountantId = a.id;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;

  const start = addDays(TODAY, -100);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(TODAY, 200),
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  yearId = year.json().id;
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '5', sections: ['A'] }],
  });
  const cls = (await api('GET', '/academics/classes', admin)).json().data[0];

  for (const [name, roll] of [
    ['Asha', 1],
    ['Bilal', 2],
  ] as const) {
    const res = await api('POST', '/students', admin, {
      student: { firstName: name, gender: 'female', dob: '2015-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone: '9000055555', relation: 'mother' }],
      enrollment: { sectionId: cls.sections[0].id, rollNo: roll },
    });
    expect(res.statusCode, res.body).toBe(201);
    if (name === 'Asha') asha = res.json().id;
    else bilal = res.json().id;
  }

  tuition = await head('Tuition fee', 'monthly');
  bus = await head('Bus fee', 'monthly');
  exam = await head('Exam fee', 'half_yearly');
  const put = await api('PUT', `/fees/structures/${cls.id}`, accountant, {
    items: [
      { headId: tuition, amountPaise: 200_000 },
      { headId: bus, amountPaise: 80_000 },
    ],
  });
  expect(put.statusCode, put.body).toBe(200);
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees: concessions', () => {
  let pending: { id: string };

  it('starts with the default rules: approval needed, concessions stack', async () => {
    const res = await api('GET', '/fees/concessions', office);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      settings: { concessionApproval: true, concessionStacking: 'stack' },
      data: [],
      canWrite: false,
      canApprove: false,
    });
  });

  it('an accountant adds a % concession: it waits, the principal is told, audited', async () => {
    pending = await concession({ mode: 'percent', value: 1250, headIds: [tuition] });
    expect(pending).toMatchObject({
      status: 'pending',
      student: { id: asha, classLabel: 'Class 5 A' },
      heads: [{ id: tuition, name: 'Tuition fee' }],
      // 12.5 % of ₹2,000 = ₹250 a month
      yearlyOffPaise: 25_000 * 12,
    });
    const note = await t.db.notification.findFirst({
      where: { userId: principalId, dedupeKey: `fees.concession:${pending.id}` },
    });
    expect(note?.title).toContain('12.5%');
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'fees.concession.create', entityId: pending.id },
    });
    expect(audit?.after).toMatchObject({ mode: 'percent', value: 1250, status: 'pending' });

    // Not applied while pending.
    const fees = (await api('GET', `/fees/students/${asha}`, accountant)).json();
    expect(fees).toMatchObject({ grossYearlyPaise: 280_000 * 12, offYearlyPaise: 0 });
  });

  it('checks the input: heads the class charges, a student in a class, sane values', async () => {
    const bad = async (body: object, path: string) => {
      const res = await api('POST', '/fees/concessions', accountant, {
        studentId: asha,
        yearId,
        kind: 'merit',
        mode: 'flat',
        value: 10_000,
        headIds: [tuition],
        reason: 'Topper',
        ...body,
      });
      expect(res.statusCode, res.body).toBe(400);
      expect(res.json().errors[0].path).toBe(path);
    };
    await bad({ headIds: [exam] }, 'headIds.0'); // Class 5 doesn't charge it
    await bad({ mode: 'percent', value: 10_001 }, 'value');
    await bad({ value: 0 }, 'value');
    await bad({ kind: 'friend' }, 'kind');
    await bad({ headIds: [] }, 'headIds');
    expect(
      (
        await api('POST', '/fees/concessions', accountant, {
          studentId: '0190a4a0-0000-7000-8000-000000000001',
          yearId,
          kind: 'merit',
          mode: 'flat',
          value: 100,
          headIds: [tuition],
          reason: 'Topper',
        })
      ).statusCode,
    ).toBe(404);
  });

  it('who may do what: office and teachers can not add; only approvers decide', async () => {
    const body = {
      studentId: asha,
      yearId,
      kind: 'rte',
      mode: 'percent',
      value: 10_000,
      headIds: [tuition],
      reason: 'RTE quota',
    };
    expect((await api('POST', '/fees/concessions', office, body)).statusCode).toBe(403);
    expect((await api('GET', '/fees/concessions', teacher)).statusCode).toBe(403);
    expect(
      (
        await api('POST', `/fees/concessions/${pending.id}/decide`, accountant, {
          decision: 'approve',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await api('PUT', '/fees/settings', accountant, {
          concessionApproval: false,
          concessionStacking: 'stack',
        })
      ).statusCode,
    ).toBe(403);
  });

  it('the principal approves: it applies, the accountant is told, the review note clears', async () => {
    const res = await api('POST', `/fees/concessions/${pending.id}/decide`, principal, {
      decision: 'approve',
      note: 'Sibling verified',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ status: 'approved', decisionNote: 'Sibling verified' });
    expect(
      await t.db.notification.count({
        where: { userId: accountantId, dedupeKey: `fees.concession.decided:${pending.id}` },
      }),
    ).toBe(1);
    const review = await t.db.notification.findFirst({
      where: { userId: principalId, dedupeKey: `fees.concession:${pending.id}` },
    });
    expect(review?.readAt).not.toBeNull();

    const fees = (await api('GET', `/fees/students/${asha}`, office)).json();
    expect(fees.offYearlyPaise).toBe(25_000 * 12);
    expect(fees.netYearlyPaise).toBe((280_000 - 25_000) * 12);
    expect(fees.heads.find((h: { headId: string }) => h.headId === tuition)).toMatchObject({
      amountPaise: 200_000,
      offPaise: 25_000,
      netPaise: 175_000,
    });

    // Deciding twice is refused.
    expect(
      (
        await api('POST', `/fees/concessions/${pending.id}/decide`, principal, {
          decision: 'reject',
        })
      ).statusCode,
    ).toBe(409);
  });

  it('no one approves their own concession', async () => {
    const own = await concession(
      { mode: 'flat', value: 5_000, headIds: [bus], kind: 'staff_ward', reason: 'Staff ward' },
      admin,
    );
    expect(own.status).toBe('pending');
    const res = await api('POST', `/fees/concessions/${own.id}/decide`, admin, {
      decision: 'approve',
    });
    expect(res.statusCode).toBe(409);
    // The principal declines it instead.
    const no = await api('POST', `/fees/concessions/${own.id}/decide`, principal, {
      decision: 'reject',
      note: 'Not a staff ward',
    });
    expect(no.json().status).toBe('rejected');
  });

  it('stacking: % on the full amount, then ₹, never below ₹0; "biggest" takes the largest', async () => {
    await api('PUT', '/fees/settings', principal, {
      concessionApproval: false,
      concessionStacking: 'stack',
    });
    // Applies at once now.
    const flat = await concession({
      mode: 'flat',
      value: 30_000,
      headIds: [tuition, bus],
      kind: 'other',
      reason: 'Hardship',
    });
    expect(flat.status).toBe('approved');

    let fees = (await api('GET', `/fees/students/${asha}`, accountant)).json();
    const off = (id: string) =>
      fees.heads.find((h: { headId: string }) => h.headId === id).offPaise as number;
    // Tuition: 12.5 % of ₹2,000 = ₹250, + ₹300 = ₹550. Bus: ₹300.
    expect(off(tuition)).toBe(55_000);
    expect(off(bus)).toBe(30_000);

    await api('PUT', '/fees/settings', principal, {
      concessionApproval: false,
      concessionStacking: 'biggest',
    });
    fees = (await api('GET', `/fees/students/${asha}`, accountant)).json();
    expect(fees.stacking).toBe('biggest');
    expect(off(tuition)).toBe(30_000); // ₹300 > ₹250
    expect(fees.offYearlyPaise).toBe((30_000 + 30_000) * 12);

    const audit = await t.db.auditLog.findFirst({
      where: { action: 'fees.settings.update' },
      orderBy: { at: 'desc' },
    });
    expect(audit?.before).toMatchObject({ concessionStacking: 'stack' });
    expect(audit?.after).toMatchObject({ concessionStacking: 'biggest' });

    // A 100 % concession can't take a charge below ₹0 when stacked.
    await api('PUT', '/fees/settings', principal, {
      concessionApproval: false,
      concessionStacking: 'stack',
    });
    await concession({
      mode: 'percent',
      value: 10_000,
      headIds: [bus],
      kind: 'rte',
      reason: 'RTE',
    });
    fees = (await api('GET', `/fees/students/${asha}`, accountant)).json();
    expect(off(bus)).toBe(80_000);
    expect(fees.heads.find((h: { headId: string }) => h.headId === bus).netPaise).toBe(0);
  });

  it('cancelling keeps the record and stops it applying; lists filter by status', async () => {
    const res = await api('POST', `/fees/concessions/${pending.id}/cancel`, accountant, {
      note: 'Sister left the school',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ status: 'cancelled', cancelNote: 'Sister left the school' });
    expect(
      (await api('POST', `/fees/concessions/${pending.id}/cancel`, accountant, {})).statusCode,
    ).toBe(409);

    const list = (await api('GET', '/fees/concessions?status=cancelled', principal)).json();
    expect(list.data.map((c: { id: string }) => c.id)).toEqual([pending.id]);
    expect(list.counts).toMatchObject({ cancelled: 1, rejected: 1, approved: 2, pending: 0 });
    expect(list.canApprove).toBe(true);

    // Bilal has none; his fees are the class fees.
    const b = (await api('GET', `/fees/students/${bilal}`, accountant)).json();
    expect(b).toMatchObject({ offYearlyPaise: 0, netYearlyPaise: 280_000 * 12, concessions: [] });
  });

  it('a head named in a concession can not be deleted', async () => {
    // Take bus off the class so only the concessions hold it.
    const cls = (await api('GET', '/fees/structures', accountant)).json().classes[0];
    await api('PUT', `/fees/structures/${cls.classId}`, accountant, {
      items: [{ headId: tuition, amountPaise: 200_000 }],
    });
    const res = await t.app.inject({
      method: 'DELETE',
      url: `/api/v1/fees/heads/${bus}`,
      headers: bearer(accountant),
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toContain('concession');
  });
});
