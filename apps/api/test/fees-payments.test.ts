import { randomUUID } from 'node:crypto';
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

/** Fees slice 5: counter collection, receipts, clearance and cancellation (fees.md §13). */
let t: TestApp;
let admin: string;
let principal: string;
let accountant: string;
let office: string;
let teacher: string;
let yearId: string;
let yearLabel: string;
let tuition: string;
let t1: string;
let t2: string;
let t3: string;
const kids: Record<string, string> = {};

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

const pay = async (name: string, amountPaise: number, extra: object = {}, token = accountant) => {
  const res = await api('POST', '/fees/payments', token, {
    studentId: kids[name],
    yearId,
    amountPaise,
    mode: 'cash',
    idempotencyKey: randomUUID(),
    ...extra,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
};
const dues = async (name: string) =>
  (await api('GET', `/fees/students/${kids[name]}/dues`, accountant)).json();
const outstanding = async (name: string) =>
  (await dues(name)).dues.map((d: { outstandingPaise: number }) => d.outstandingPaise);

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'fees']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;

  const start = addDays(TODAY, -150);
  const y = Number(start.slice(0, 4));
  yearLabel = `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  const year = await api('POST', '/academic-years', admin, {
    label: yearLabel,
    startDate: start,
    endDate: addDays(start, 364),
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
      admittedOn: '2020-04-01',
      student: { firstName: name, gender: 'female', dob: '2015-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone: '9000055555', relation: 'mother' }],
      enrollment: { sectionId: cls.sections[0].id, rollNo: roll },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids[name] = res.json().id;
  }
  tuition = (
    await api('POST', '/fees/heads', accountant, { name: 'Tuition fee', frequency: 'monthly' })
  ).json().id;
  await api('PUT', `/fees/structures/${cls.id}`, accountant, {
    items: [{ headId: tuition, amountPaise: 200_000 }],
  });
  const mk = async (name: string, days: number) =>
    (
      await api('POST', '/fees/installments', accountant, {
        yearId,
        name,
        dueOn: addDays(start, days),
      })
    ).json().id as string;
  t1 = await mk('Term 1', 10);
  t2 = await mk('Term 2', 120);
  t3 = await mk('Term 3', 240);
  await api('PUT', `/fees/plan/${tuition}`, accountant, {
    yearId,
    installments: [t1, t2, t3].map((installmentId) => ({ installmentId, periods: 4 })),
  });
  for (const id of [t1, t2])
    expect((await api('POST', `/fees/installments/${id}/raise`, accountant)).statusCode).toBe(200);
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees: counter collection', () => {
  let first: { id: string; receiptNo: string };
  let second: { id: string };

  it('cash gets a receipt from the year series at once and pays the oldest dues first', async () => {
    first = await pay('Asha', 500_000);
    expect(first).toMatchObject({
      status: 'paid',
      receiptNo: `${yearLabel}/000001`,
      receivedOn: TODAY,
      allocations: [{ installment: 'Term 1', amountPaise: 500_000 }],
      creditPaise: 0,
    });
    expect(await outstanding('Asha')).toEqual([300_000, 800_000]);
    const d = await dues('Asha');
    expect(d.balancePaise).toBe(1_600_000 - 500_000);
    expect(d.ledger.at(-1)).toMatchObject({ kind: 'payment', amountPaise: -500_000 });
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'fees.payment.create', entityId: first.id },
    });
    expect(audit?.after).toMatchObject({ amountPaise: 500_000, receiptNo: `${yearLabel}/000001` });
  });

  it('paying more than is owed keeps the rest as credit, used when the next dues are raised', async () => {
    second = await pay('Asha', 1_500_000, { mode: 'upi', reference: 'UPI123' });
    expect(second).toMatchObject({
      receiptNo: `${yearLabel}/000002`,
      allocations: [
        { installment: 'Term 1', amountPaise: 300_000 },
        { installment: 'Term 2', amountPaise: 800_000 },
      ],
      creditPaise: 400_000,
    });
    expect((await dues('Asha')).creditPaise).toBe(400_000);

    expect((await api('POST', `/fees/installments/${t3}/raise`, accountant)).statusCode).toBe(200);
    const d = await dues('Asha');
    expect(d.dues.map((x: { outstandingPaise: number }) => x.outstandingPaise)).toEqual([
      0, 0, 400_000,
    ]);
    expect(d.creditPaise).toBe(0);
    expect(d.balancePaise).toBe(2_400_000 - 2_000_000);
  });

  it('a retry with the same key returns the first payment; nothing is charged twice', async () => {
    const key = randomUUID();
    const body = {
      studentId: kids.Bilal,
      yearId,
      amountPaise: 100_000,
      mode: 'cash',
      idempotencyKey: key,
    };
    const a = await api('POST', '/fees/payments', accountant, body);
    const b = await api('POST', '/fees/payments', accountant, body);
    expect(b.json().id).toBe(a.json().id);
    expect(await t.db.feePayment.count({ where: { idempotencyKey: key } })).toBe(1);
    expect(
      (await api('POST', '/fees/payments', accountant, { ...body, amountPaise: 200_000 }))
        .statusCode,
    ).toBe(409);
  });

  it('a cheque waits to clear with no receipt; clearing issues it; a bounce changes nothing', async () => {
    const before = await dues('Bilal');
    const cheque = await pay('Bilal', 300_000, {
      mode: 'cheque',
      reference: '004512',
      bankName: 'State Bank',
      instrumentDate: TODAY,
    });
    expect(cheque).toMatchObject({ status: 'pending', receiptNo: null, allocations: [] });
    let d = await dues('Bilal');
    expect(d.balancePaise).toBe(before.balancePaise);
    expect(d.pendingPaise).toBe(300_000);
    expect((await api('GET', `/fees/payments/${cheque.id}/receipt`, accountant)).statusCode).toBe(
      404,
    );

    const cleared = await api('POST', `/fees/payments/${cheque.id}/clear`, accountant);
    expect(cleared.statusCode, cleared.body).toBe(200);
    expect(cleared.json()).toMatchObject({ status: 'paid', receiptNo: `${yearLabel}/000004` });
    d = await dues('Bilal');
    expect(d.balancePaise).toBe(before.balancePaise - 300_000);
    expect(d.pendingPaise).toBe(0);

    const bad = await pay('Bilal', 250_000, { mode: 'bank_transfer', reference: 'UTR9' });
    const bounced = await api('POST', `/fees/payments/${bad.id}/bounce`, accountant, {
      note: 'Not in statement',
    });
    expect(bounced.json()).toMatchObject({ status: 'bounced', receiptNo: null });
    expect((await dues('Bilal')).balancePaise).toBe(before.balancePaise - 300_000);
    expect((await api('POST', `/fees/payments/${bad.id}/clear`, accountant)).statusCode).toBe(409);
  });

  it('who may do what: office collects; only the principal cancels; teachers are kept out', async () => {
    await pay('Bilal', 10_000, {}, office);
    expect((await api('GET', '/fees/payments', teacher)).statusCode).toBe(403);
    expect(
      (await api('POST', `/fees/payments/${first.id}/cancel`, accountant, { reason: 'Wrong' }))
        .statusCode,
    ).toBe(403);
    expect(
      (await api('POST', `/fees/payments/${first.id}/cancel`, principal, { reason: '' }))
        .statusCode,
    ).toBe(400);
  });

  it('cancelling a receipt keeps its number, reverses it on the ledger and re-opens the dues', async () => {
    const res = await api('POST', `/fees/payments/${first.id}/cancel`, principal, {
      reason: 'Entered for the wrong child',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      status: 'cancelled',
      receiptNo: first.receiptNo,
      cancelReason: 'Entered for the wrong child',
      allocations: [],
    });
    const d = await dues('Asha');
    expect(d.dues.map((x: { outstandingPaise: number }) => x.outstandingPaise)).toEqual([
      500_000, 0, 400_000,
    ]);
    expect(d.ledger.at(-1)).toMatchObject({ kind: 'reversal', amountPaise: 500_000 });
    expect(
      (await api('POST', `/fees/payments/${first.id}/cancel`, principal, { reason: 'Again' }))
        .statusCode,
    ).toBe(409);
  });

  it('a receipt shows the school, amount in words and the balance; lists filter', async () => {
    const r = (await api('GET', `/fees/payments/${second.id}/receipt`, office)).json();
    expect(r).toMatchObject({
      receiptNo: `${yearLabel}/000002`,
      yearLabel,
      amountInWords: 'Rupees Fifteen Thousand Only',
      student: { name: 'Asha', classLabel: 'Class 5 A' },
    });
    expect(r.school.name).toBeTruthy();
    expect(r.balancePaise).toBe(900_000);

    const today = (await api('GET', `/fees/payments?on=${TODAY}`, accountant)).json();
    expect(today.data.length).toBeGreaterThanOrEqual(5);
    expect(today.canCollect).toBe(true);
    expect(today.canCancel).toBe(false);
    const cancelled = (await api('GET', '/fees/payments?status=cancelled', principal)).json();
    expect(cancelled.data.map((p: { id: string }) => p.id)).toEqual([first.id]);
    expect(cancelled.canCancel).toBe(true);
  });

  it('the receipt series shows in Settings → Numbering', async () => {
    const n = (await api('GET', '/settings/numbering', admin)).json();
    expect(n.data.find((s: { key: string }) => s.key === 'receipt')).toMatchObject({
      pattern: '{AY}/{SEQ:6}',
      reset: 'yearly',
      preview: `${yearLabel}/000006`,
    });
  });

  it('the app can not delete payments or change an amount', async () => {
    await expect(
      tenant.run(t.schoolId, () => t.db.$executeRaw`DELETE FROM fees_payments`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      tenant.run(t.schoolId, () => t.db.$executeRaw`UPDATE fees_payments SET amount_paise = 1`),
    ).rejects.toThrow(/fixed/);
    await expect(
      tenant.run(t.schoolId, () => t.db.$executeRaw`DELETE FROM fees_payment_allocations`),
    ).rejects.toThrow(/permission denied/);
  });
});
