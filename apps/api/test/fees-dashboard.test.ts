import { randomUUID } from 'node:crypto';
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

/** Fees slice 12: the "Fees today" dashboard tile (docs/modules/fees.md §11). */
let t: TestApp;
let admin: string;
let principal: string;
let acc: string;
let office: string;
let yearId: string;
const kids: string[] = [];

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const api = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });
const dashboard = async (token: string) => {
  const res = await api('GET', '/fees/dashboard', token);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'fees']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees: dashboard tile', () => {
  it('is empty without a current year; office staff can not see it', async () => {
    expect((await api('GET', '/fees/dashboard', office)).statusCode).toBe(403);
    const d = await dashboard(acc);
    expect(d).toMatchObject({
      year: null,
      collected: { count: 0, netPaise: 0, byMode: [] },
      overdue: { students: 0, paise: 0 },
      dueSoon: null,
    });
  });

  it("shows today's collection, overdue, the next installment and what waits", async () => {
    const start = addDays(TODAY, -60);
    const y = Number(start.slice(0, 4));
    yearId = (
      await api('POST', '/academic-years', admin, {
        label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
        startDate: start,
        endDate: addDays(start, 364),
        makeCurrent: true,
      })
    ).json().id;
    await api('POST', '/academics/classes/quick-setup', admin, {
      classes: [{ name: '3', sections: ['A'] }],
    });
    const cls = (await api('GET', '/academics/classes', admin)).json().data[0];
    for (const name of ['Asha', 'Bilal']) {
      const res = await api('POST', '/students', admin, {
        admittedOn: '2020-04-01',
        student: { firstName: name, gender: 'female', dob: '2017-01-01' },
        guardians: [{ name: `Parent of ${name}`, phone: '9876511111', relation: 'mother' }],
        enrollment: { sectionId: cls.sections[0].id, rollNo: kids.length + 1 },
      });
      expect(res.statusCode, res.body).toBe(201);
      kids.push(res.json().id);
    }
    const tuition = (
      await api('POST', '/fees/heads', acc, { name: 'Tuition fee', frequency: 'half_yearly' })
    ).json().id;
    await api('PUT', `/fees/structures/${cls.id}`, acc, {
      items: [{ headId: tuition, amountPaise: 500_000 }],
    });
    const mk = async (name: string, dueOn: string) =>
      (await api('POST', '/fees/installments', acc, { yearId, name, dueOn })).json().id as string;
    const h1 = await mk('Term 1', addDays(start, 10));
    const h2 = await mk('Term 2', addDays(TODAY, 5));
    await api('PUT', `/fees/plan/${tuition}`, acc, {
      yearId,
      installments: [
        { installmentId: h1, periods: 1 },
        { installmentId: h2, periods: 1 },
      ],
    });
    for (const id of [h1, h2]) {
      const r = await api('POST', `/fees/installments/${id}/raise`, acc);
      expect(r.statusCode, r.body).toBe(200);
    }
    // Bilal pays Term 1 in cash; a cheque for Asha waits to clear; a concession waits.
    const pay = (studentId: string, mode: string, extra: object = {}) =>
      api('POST', '/fees/payments', acc, {
        studentId,
        yearId,
        amountPaise: 500_000,
        mode,
        idempotencyKey: randomUUID(),
        ...extra,
      });
    expect((await pay(kids[1]!, 'cash')).statusCode).toBe(201);
    expect(
      (await pay(kids[0]!, 'cheque', { reference: '000123', bankName: 'SBI' })).statusCode,
    ).toBe(201);
    const c = await api('POST', '/fees/concessions', acc, {
      studentId: kids[0],
      yearId,
      kind: 'merit',
      mode: 'percent',
      value: 1000,
      headIds: [tuition],
      reason: 'Topper',
    });
    expect(c.statusCode, c.body).toBe(201);

    const a = await dashboard(acc);
    expect(a.year.id).toBe(yearId);
    expect(a.collected).toEqual({
      count: 1,
      netPaise: 500_000,
      cancelledCount: 0,
      byMode: [{ mode: 'cash', count: 1, paise: 500_000 }],
    });
    // Asha owes Term 1 (the cheque doesn't count until cleared).
    expect(a.overdue).toMatchObject({ students: 1, paise: 500_000 });
    expect(a.dueSoon).toEqual({
      installment: 'Term 2',
      dueOn: addDays(TODAY, 5),
      students: 2,
      outstandingPaise: 1_000_000,
    });
    // The accountant collects but doesn't approve.
    expect(a.attention).toEqual({
      chequesPending: 1,
      concessionsPending: null,
      adjustmentsPending: null,
      creditRefundsPending: null,
      creditRefundsToPay: 0,
      cashDaysAwaiting: null,
      refundsFailed: null,
      onlineToCheck: 0,
    });

    const p = await dashboard(principal);
    expect(p.attention).toEqual({
      chequesPending: null,
      concessionsPending: 1,
      adjustmentsPending: 0,
      creditRefundsPending: 0,
      creditRefundsToPay: null,
      cashDaysAwaiting: 0,
      refundsFailed: 0,
      onlineToCheck: 0,
    });
  });
});
