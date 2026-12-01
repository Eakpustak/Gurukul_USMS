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

/** Fees slice 13: one-off charges and reductions of raised dues (docs/modules/fees.md §13). */
let t: TestApp;
let admin: string;
let principal: string;
let acc: string;
let yearId: string;
let t1: string;
const kids = {} as Record<'Asha' | 'Bilal', string>;

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const api = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });
const setFlag = async (key: string, enabled: boolean) => {
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key } },
    data: { enabled },
  });
  await t.ctx.registry.reload();
};
const dues = async (studentId: string) =>
  (await api('GET', `/fees/students/${studentId}/dues`, acc)).json();
const ask = (body: object, token = acc) => api('POST', '/fees/adjustments', token, body);
const decide = (id: string, decision: 'approve' | 'reject', token = principal) =>
  api('POST', `/fees/adjustments/${id}/decide`, token, { decision });
const dueOf = async (studentId: string, name: string) =>
  (await dues(studentId)).dues.find(
    (d: { installment: { name: string } }) => d.installment.name === name,
  );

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
    classes: [{ name: '2', sections: ['A'] }],
  });
  const cls = (await api('GET', '/academics/classes', admin)).json().data[0];
  let roll = 1;
  for (const name of ['Asha', 'Bilal'] as const) {
    const res = await api('POST', '/students', admin, {
      admittedOn: '2020-04-01',
      student: { firstName: name, gender: 'female', dob: '2018-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone: '9876522222', relation: 'mother' }],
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
  t1 = await mk('Term 1', addDays(start, 10));
  const t2 = await mk('Term 2', addDays(TODAY, 30));
  await api('PUT', `/fees/plan/${tuition}`, acc, {
    yearId,
    installments: [
      { installmentId: t1, periods: 1 },
      { installmentId: t2, periods: 1 },
    ],
  });
  for (const id of [t1, t2]) {
    const r = await api('POST', `/fees/installments/${id}/raise`, acc);
    expect(r.statusCode, r.body).toBe(200);
  }
  // A late fine rule is on: installments run fines, charges never do.
  await setFlag('fees.late_fine', true);
  const s = await api('PUT', '/fees/settings', principal, {
    concessionApproval: true,
    concessionStacking: 'stack',
    lateFine: {
      kind: 'per_day',
      amountPaise: 1_000,
      graceDays: 0,
      capPaise: null,
      exemptKinds: [],
    },
  });
  expect(s.statusCode, s.body).toBe(200);
});

afterAll(async () => {
  await setFlag('fees.late_fine', false);
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees: one-off charges', () => {
  let chargeId: string;

  it('the accountant asks; nothing changes until the principal approves', async () => {
    const bad = await ask({
      kind: 'charge',
      studentId: kids.Asha,
      yearId,
      name: 'Lost ID card',
      dueOn: addDays(TODAY, 400),
      amountPaise: 20_000,
      reason: 'Card lost on the bus',
    });
    expect(bad.statusCode).toBe(400);
    const res = await ask({
      kind: 'charge',
      studentId: kids.Asha,
      yearId,
      name: 'Lost ID card',
      dueOn: addDays(TODAY, -5),
      amountPaise: 20_000,
      reason: 'Card lost on the bus',
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ kind: 'charge', status: 'pending', dueId: null });
    chargeId = res.json().id;
    expect((await dues(kids.Asha)).dues).toHaveLength(2);
    expect(
      await t.db.notification.count({ where: { type: 'fees.adjustment.pending' } }),
    ).toBeGreaterThan(0);
    // The accountant can't approve.
    expect((await decide(chargeId, 'approve', acc)).statusCode).toBe(403);
  });

  it('no one approves their own request', async () => {
    const own = await ask(
      {
        kind: 'charge',
        studentId: kids.Bilal,
        yearId,
        name: 'Trip',
        dueOn: TODAY,
        amountPaise: 50_000,
        reason: 'Zoo trip',
      },
      admin,
    );
    expect(own.statusCode, own.body).toBe(201);
    expect((await decide(own.json().id, 'approve', admin)).statusCode).toBe(409);
    // Whoever asked can withdraw it.
    const w = await api('POST', `/fees/adjustments/${own.json().id}/cancel`, admin);
    expect(w.json().status).toBe('cancelled');
  });

  it('approved: a due of its own with its own date, on the ledger, never fined', async () => {
    const res = await decide(chargeId, 'approve');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().status).toBe('approved');
    const d = await dues(kids.Asha);
    const charge = d.dues.find((x: { kind: string }) => x.kind === 'charge');
    expect(charge).toMatchObject({
      installment: { id: null, name: 'Lost ID card', dueOn: addDays(TODAY, -5) },
      totalPaise: 20_000,
      outstandingPaise: 20_000,
      lines: [],
      fine: { status: 'none' },
    });
    expect(res.json().dueId).toBe(charge.id);
    // Raised a month ago (lateness counts from the later of due date and raise day): Term 1
    // (overdue) runs a fine; the overdue charge doesn't.
    await t.db.feeDue.updateMany({
      where: { studentId: kids.Asha },
      data: { raisedAt: new Date(`${addDays(TODAY, -30)}T00:00:00Z`) },
    });
    expect((await dueOf(kids.Asha, 'Lost ID card')).fine.status).toBe('none');
    expect((await dueOf(kids.Asha, 'Term 1')).fine.status).toBe('running');
    expect(d.ledger.at(-1)).toMatchObject({ kind: 'charge', amountPaise: 20_000 });
  });
});

describe('fees: reductions', () => {
  it('can take off at most what the due still asks, counting requests waiting', async () => {
    const term1 = await dueOf(kids.Asha, 'Term 1');
    const tooMuch = await ask({
      kind: 'reduce',
      studentId: kids.Asha,
      dueId: term1.id,
      amountPaise: 500_001,
      reason: 'Wrong amount',
    });
    expect(tooMuch.statusCode).toBe(400);
    const a = await ask({
      kind: 'reduce',
      studentId: kids.Asha,
      dueId: term1.id,
      amountPaise: 300_000,
      reason: 'Wrong amount',
    });
    expect(a.statusCode, a.body).toBe(201);
    const b = await ask({
      kind: 'reduce',
      studentId: kids.Asha,
      dueId: term1.id,
      amountPaise: 300_000,
      reason: 'Again',
    });
    expect(b.statusCode).toBe(400);
    // Another student's due is not found.
    expect(
      (
        await ask({
          kind: 'reduce',
          studentId: kids.Bilal,
          dueId: term1.id,
          amountPaise: 100,
          reason: 'Wrong child',
        })
      ).statusCode,
    ).toBe(404);

    expect((await decide(a.json().id, 'approve')).statusCode).toBe(200);
    const after = await dueOf(kids.Asha, 'Term 1');
    expect(after).toMatchObject({
      totalPaise: 500_000,
      reducedPaise: 300_000,
      outstandingPaise: 200_000,
    });
    expect((await dues(kids.Asha)).ledger.at(-1)).toMatchObject({
      kind: 'adjustment',
      amountPaise: -300_000,
    });
  });

  it('a declined request changes nothing', async () => {
    const term1 = await dueOf(kids.Asha, 'Term 1');
    const r = await ask({
      kind: 'reduce',
      studentId: kids.Asha,
      dueId: term1.id,
      amountPaise: 1_000,
      reason: 'Maybe',
    });
    expect((await decide(r.json().id, 'reject')).json().status).toBe('rejected');
    expect((await dueOf(kids.Asha, 'Term 1')).reducedPaise).toBe(300_000);
  });

  it('reducing below what was paid releases the excess as credit for the next dues', async () => {
    const p = await api('POST', '/fees/payments', acc, {
      studentId: kids.Bilal,
      yearId,
      amountPaise: 500_000,
      mode: 'cash',
      idempotencyKey: randomUUID(),
    });
    expect(p.statusCode, p.body).toBe(201);
    const term1 = await dueOf(kids.Bilal, 'Term 1');
    expect(term1.outstandingPaise).toBe(0);
    const r = await ask({
      kind: 'reduce',
      studentId: kids.Bilal,
      dueId: term1.id,
      amountPaise: 200_000,
      reason: 'Sibling discount missed',
    });
    expect((await decide(r.json().id, 'approve')).statusCode).toBe(200);
    expect(await dueOf(kids.Bilal, 'Term 1')).toMatchObject({
      reducedPaise: 200_000,
      paidPaise: 300_000,
      outstandingPaise: 0,
    });
    // The ₹2,000 released went to Term 2 (oldest dues first).
    expect((await dueOf(kids.Bilal, 'Term 2')).outstandingPaise).toBe(300_000);
    const receipt = (await api('GET', `/fees/payments/${p.json().id}`, acc)).json();
    expect(receipt.allocations).toEqual([
      expect.objectContaining({ installment: 'Term 1', kind: 'dues', amountPaise: 300_000 }),
      expect.objectContaining({ installment: 'Term 2', kind: 'dues', amountPaise: 200_000 }),
    ]);
    expect(receipt.creditPaise).toBe(0);
    // The collection report still splits the whole receipt onto the head.
    const rep = (
      await api('GET', `/fees/reports/collection?from=${TODAY}&to=${TODAY}`, acc)
    ).json();
    expect(rep.byHead).toEqual([expect.objectContaining({ label: 'Tuition fee', paise: 500_000 })]);
  });

  it('renaming an installment renames its raised dues', async () => {
    const r = await api('PATCH', `/fees/installments/${t1}`, acc, { name: 'April term' });
    expect(r.statusCode, r.body).toBe(200);
    expect(await dueOf(kids.Asha, 'April term')).toBeTruthy();
    const list = (await api('GET', '/fees/adjustments', principal)).json();
    expect(list.canApprove).toBe(true);
    expect(list.data.some((a: { name: string }) => a.name === 'April term')).toBe(true);
  });
});
