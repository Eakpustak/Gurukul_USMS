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

/** Fees slice 15: refunds of advance credit (docs/modules/fees.md §13). */
let t: TestApp;
let admin: string;
let principal: string;
let acc: string;
let yearId: string;
let t2: string;
const kids = {} as Record<'Asha' | 'Bilal', string>;

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const api = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });
const dues = async (studentId: string) =>
  (await api('GET', `/fees/students/${studentId}/dues`, acc)).json();
const ask = (studentId: string, amountPaise: number, mode: 'cash' | 'bank_transfer') =>
  api('POST', '/fees/refunds', acc, { studentId, yearId, amountPaise, mode, reason: 'Paid extra' });
const decide = (id: string, decision: 'approve' | 'reject', token = principal) =>
  api('POST', `/fees/refunds/${id}/decide`, token, { decision });
const pay = (studentId: string, amountPaise: number) =>
  api('POST', '/fees/payments', acc, {
    studentId,
    yearId,
    amountPaise,
    mode: 'cash',
    idempotencyKey: randomUUID(),
  });

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'fees']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;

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
    classes: [{ name: '6', sections: ['A'] }],
  });
  const cls = (await api('GET', '/academics/classes', admin)).json().data[0];
  let roll = 1;
  for (const name of ['Asha', 'Bilal'] as const) {
    const res = await api('POST', '/students', admin, {
      admittedOn: '2020-04-01',
      student: { firstName: name, gender: 'female', dob: '2014-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone: '9876544444', relation: 'mother' }],
      enrollment: { sectionId: cls.sections[0].id, rollNo: roll++ },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids[name] = res.json().id;
  }
  const tuition = (
    await api('POST', '/fees/heads', acc, { name: 'Tuition fee', frequency: 'half_yearly' })
  ).json().id;
  await api('PUT', `/fees/structures/${cls.id}`, acc, {
    items: [{ headId: tuition, amountPaise: 500_000 }],
  });
  const mk = async (name: string, dueOn: string) =>
    (await api('POST', '/fees/installments', acc, { yearId, name, dueOn })).json().id as string;
  const t1 = await mk('Term 1', addDays(start, 10));
  t2 = await mk('Term 2', addDays(TODAY, 60));
  await api('PUT', `/fees/plan/${tuition}`, acc, {
    yearId,
    installments: [
      { installmentId: t1, periods: 1 },
      { installmentId: t2, periods: 1 },
    ],
  });
  expect((await api('POST', `/fees/installments/${t1}/raise`, acc)).statusCode).toBe(200);
  // Asha paid ₹2,000 too much; Bilal ₹1,000.
  expect((await pay(kids.Asha, 700_000)).statusCode).toBe(201);
  expect((await pay(kids.Bilal, 600_000)).statusCode).toBe(201);
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees: credit refunds', () => {
  let ashaRefund: string;

  it('can ask for at most the credit, less refunds already asked for', async () => {
    expect((await ask(kids.Asha, 200_001, 'cash')).statusCode).toBe(400);
    const r = await ask(kids.Asha, 150_000, 'cash');
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json()).toMatchObject({ status: 'pending', amountPaise: 150_000, mode: 'cash' });
    ashaRefund = r.json().id;
    expect((await ask(kids.Asha, 100_000, 'cash')).statusCode).toBe(400);
    // Only the principal decides; the accountant can't.
    expect((await decide(ashaRefund, 'approve', acc)).statusCode).toBe(403);
    expect((await dues(kids.Asha)).creditPaise).toBe(200_000);
  });

  it('approved: the credit is set aside, so new dues use only the rest', async () => {
    const res = await decide(ashaRefund, 'approve');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().status).toBe('approved');
    const d = await dues(kids.Asha);
    expect(d.creditPaise).toBe(50_000);
    expect(d.dues.find((x: { kind: string }) => x.kind === 'refund')).toMatchObject({
      totalPaise: 150_000,
      outstandingPaise: 0,
    });
    expect(d.ledger.at(-1)).toMatchObject({ kind: 'refund', amountPaise: 150_000 });
    // Term 2 raised now takes the ₹500 left, not the money set aside.
    expect((await api('POST', `/fees/installments/${t2}/raise`, acc)).statusCode).toBe(200);
    const after = await dues(kids.Asha);
    expect(
      after.dues.find((x: { installment: { name: string } }) => x.installment.name === 'Term 2')
        .outstandingPaise,
    ).toBe(450_000);
    expect(after.creditPaise).toBe(0);
    const dash = (await api('GET', '/fees/dashboard', acc)).json();
    expect(dash.attention.creditRefundsToPay).toBe(1);
  });

  it("paid in cash: out of the payer's day book", async () => {
    expect((await api('POST', `/fees/refunds/${ashaRefund}/pay`, principal, {})).statusCode).toBe(
      403,
    );
    const res = await api('POST', `/fees/refunds/${ashaRefund}/pay`, acc, {});
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ status: 'paid', paidBy: expect.any(String) });
    const book = (await api('GET', '/fees/cashbook', acc)).json();
    expect(book.mine.cashOuts).toEqual([
      expect.objectContaining({ kind: 'refund', amountPaise: 150_000 }),
    ]);
    // Cash in today: ₹7,000 + ₹6,000; ₹1,500 went back out.
    expect(book.mine.expectedPaise).toBe(1_300_000 - 150_000);
    expect((await api('POST', `/fees/refunds/${ashaRefund}/cancel`, principal)).statusCode).toBe(
      409,
    );
  });

  it('withdrawn after approval: the credit comes back; bank transfers need a reference', async () => {
    // Term 2 took Bilal's ₹1,000; he pays ₹5,000 more, ₹1,000 of it ahead again.
    expect((await pay(kids.Bilal, 500_000)).statusCode).toBe(201);
    expect((await dues(kids.Bilal)).creditPaise).toBe(100_000);
    const r = await ask(kids.Bilal, 100_000, 'bank_transfer');
    expect(r.statusCode, r.body).toBe(201);
    await decide(r.json().id, 'approve');
    expect((await dues(kids.Bilal)).creditPaise).toBe(0);
    // Only an approver withdraws an approved refund.
    expect((await api('POST', `/fees/refunds/${r.json().id}/cancel`, acc)).statusCode).toBe(403);
    const w = await api('POST', `/fees/refunds/${r.json().id}/cancel`, principal);
    expect(w.json().status).toBe('cancelled');
    expect((await dues(kids.Bilal)).creditPaise).toBe(100_000);

    const again = (await ask(kids.Bilal, 100_000, 'bank_transfer')).json();
    await decide(again.id, 'approve');
    expect((await api('POST', `/fees/refunds/${again.id}/pay`, acc, {})).statusCode).toBe(400);
    const paid = await api('POST', `/fees/refunds/${again.id}/pay`, acc, {
      reference: 'UTR123456',
    });
    expect(paid.json()).toMatchObject({ status: 'paid', reference: 'UTR123456' });
    const list = (await api('GET', '/fees/refunds', principal)).json();
    expect(list).toMatchObject({ pendingCount: 0, toPayCount: 0, canApprove: true, canPay: false });
  });
});
