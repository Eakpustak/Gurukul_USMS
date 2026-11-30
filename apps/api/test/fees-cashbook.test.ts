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

/** Fees slice 6: day-end cashbook per collector (rules in docs/modules/fees.md §13). */
let t: TestApp;
let admin: string;
let principal: string;
let principalId: string;
let acc: string;
let accId: string;
let office: string;
let officeId: string;
let acc2: string;
let acc2Id: string;
let yearId: string;
let asha: string;

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();
const YESTERDAY = addDays(TODAY, -1);

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

const pay = (token: string, amountPaise: number, mode = 'cash', extra: object = {}) =>
  api('POST', '/fees/payments', token, {
    studentId: asha,
    yearId,
    amountPaise,
    mode,
    idempotencyKey: randomUUID(),
    ...extra,
  });
const book = async (token: string, day = TODAY) => {
  const res = await api('GET', `/fees/cashbook?day=${day}`, token);
  expect(res.statusCode, res.body).toBe(200);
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
  acc = (await login(t.app, a.email)).token;
  accId = a.id;
  const o = await createUser(t.db, 'admin_staff');
  office = (await login(t.app, o.email)).token;
  officeId = o.id;
  const a2 = await createUser(t.db, 'accountant');
  acc2 = (await login(t.app, a2.email)).token;
  acc2Id = a2.id;

  const start = addDays(TODAY, -150);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(start, 364),
    makeCurrent: true,
  });
  yearId = year.json().id;
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '5', sections: ['A'] }],
  });
  const cls = (await api('GET', '/academics/classes', admin)).json().data[0];
  const s = await api('POST', '/students', admin, {
    admittedOn: '2020-04-01',
    student: { firstName: 'Asha', gender: 'female', dob: '2015-01-01' },
    guardians: [{ name: 'Parent', phone: '9000055555', relation: 'mother' }],
    enrollment: { sectionId: cls.sections[0].id, rollNo: 1 },
  });
  asha = s.json().id;
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees: cashbook', () => {
  let cashReceipt: string;

  it('each collector sees their own book: opening, cash taken, by mode; readers see everyone', async () => {
    const r = await pay(acc, 500_000);
    expect(r.statusCode, r.body).toBe(201);
    cashReceipt = r.json().id;
    expect((await pay(acc, 300_000, 'upi')).statusCode).toBe(201);
    expect((await pay(office, 200_000)).statusCode).toBe(201);

    const mine = (await book(acc)).mine;
    expect(mine).toMatchObject({
      status: 'open',
      openingPaise: 0,
      cashInPaise: 500_000,
      expectedPaise: 500_000,
      totalPaise: 800_000,
    });
    expect(mine.byMode).toEqual([
      { mode: 'cash', count: 1, paise: 500_000 },
      { mode: 'upi', count: 1, paise: 300_000 },
    ]);
    const all = await book(acc);
    expect(all.canReadAll).toBe(true);
    expect(all.all.map((b: { collector: { id: string } }) => b.collector.id).sort()).toEqual(
      [accId, officeId].sort(),
    );
    const o = await book(office);
    expect(o).toMatchObject({ canReadAll: false, all: [], mine: { cashInPaise: 200_000 } });
  });

  it('cash handed over or banked leaves the drawer; never more than is in it', async () => {
    const out = await api('POST', '/fees/cashbook/cash-outs', acc, {
      kind: 'handover',
      amountPaise: 300_000,
      note: 'To the principal',
    });
    expect(out.statusCode, out.body).toBe(200);
    expect(out.json().mine).toMatchObject({ cashOutPaise: 300_000, expectedPaise: 200_000 });
    const tooMuch = await api('POST', '/fees/cashbook/cash-outs', acc, {
      kind: 'bank_deposit',
      amountPaise: 200_001,
      note: 'Slip 44',
    });
    expect(tooMuch.statusCode).toBe(400);
  });

  it('closing with the right cash locks the counter for the day', async () => {
    const res = await api('POST', '/fees/cashbook/close', acc, {
      day: TODAY,
      countedPaise: 200_000,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().mine).toMatchObject({
      status: 'closed',
      countedPaise: 200_000,
      differencePaise: 0,
    });

    expect((await pay(acc, 100)).statusCode).toBe(409);
    expect(
      (
        await api('POST', '/fees/cashbook/cash-outs', acc, {
          kind: 'handover',
          amountPaise: 100,
          note: 'x to y',
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (await api('POST', '/fees/cashbook/close', acc, { day: TODAY, countedPaise: 200_000 }))
        .statusCode,
    ).toBe(409);
    // Cancelling the accountant's cash receipt would change a closed book.
    expect(
      (
        await api('POST', `/fees/payments/${cashReceipt}/cancel`, principal, {
          reason: 'Wrong child',
        })
      ).statusCode,
    ).toBe(409);
    // Others can still collect.
    expect((await pay(office, 50_000)).statusCode).toBe(201);
  });

  it('a cash difference needs a reason and waits for the principal', async () => {
    const noReason = await api('POST', '/fees/cashbook/close', office, {
      day: TODAY,
      countedPaise: 240_000,
    });
    expect(noReason.statusCode).toBe(400);
    expect(noReason.json().errors[0].path).toBe('reason');

    const res = await api('POST', '/fees/cashbook/close', office, {
      day: TODAY,
      countedPaise: 240_000,
      reason: 'Gave ₹100 change from my own pocket',
    });
    expect(res.json().mine).toMatchObject({
      status: 'awaiting_approval',
      expectedPaise: 250_000,
      differencePaise: -10_000,
    });
    const closeId = res.json().mine.close.id;
    expect(
      await t.db.notification.count({
        where: { userId: principalId, dedupeKey: `fees.cashclose:${closeId}` },
      }),
    ).toBe(1);
    expect((await pay(office, 100)).statusCode).toBe(409);
    expect(
      (await api('POST', `/fees/cashbook/closes/${closeId}/approve`, office, {})).statusCode,
    ).toBe(403);

    const ok = await api('POST', `/fees/cashbook/closes/${closeId}/approve`, principal, {
      note: 'Fine',
    });
    expect(ok.statusCode, ok.body).toBe(200);
    const row = ok
      .json()
      .all.find((b: { collector: { id: string } }) => b.collector.id === officeId);
    expect(row).toMatchObject({ status: 'closed', close: { approvalNote: 'Fine' } });
  });

  it('the principal reopens a day with a reason; the collector can work again', async () => {
    const mine = (await book(acc)).mine;
    expect(
      (
        await api('POST', `/fees/cashbook/closes/${mine.close.id}/reopen`, principal, {
          reason: '',
        })
      ).statusCode,
    ).toBe(400);
    const res = await api('POST', `/fees/cashbook/closes/${mine.close.id}/reopen`, principal, {
      reason: 'Late payment from a parent',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((await book(acc)).mine.status).toBe('open');
    expect((await pay(acc, 100_000)).statusCode).toBe(201);
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'fees.cash.reopen', entityId: mine.close.id },
    });
    expect(audit?.after).toMatchObject({ reason: 'Late payment from a parent' });
  });

  it('days close in order and counted cash carries forward to the next day', async () => {
    const r = await pay(acc2, 100_000);
    // Move it to yesterday.
    const y = new Date(`${YESTERDAY}T10:00:00+05:30`);
    await t.db.feePayment.update({
      where: { id: r.json().id },
      data: { paidAt: y, receivedOn: new Date(`${YESTERDAY}T00:00:00Z`) },
    });
    expect((await book(acc2)).unclosedDays).toEqual([YESTERDAY]);
    const early = await api('POST', '/fees/cashbook/close', acc2, { day: TODAY, countedPaise: 0 });
    expect(early.statusCode).toBe(409);

    const y1 = await api('POST', '/fees/cashbook/close', acc2, {
      day: YESTERDAY,
      countedPaise: 100_000,
    });
    expect(y1.statusCode, y1.body).toBe(200);
    expect((await pay(acc2, 50_000)).statusCode).toBe(201);
    const today = (await book(acc2)).mine;
    expect(today).toMatchObject({
      openingPaise: 100_000,
      cashInPaise: 50_000,
      expectedPaise: 150_000,
    });
    expect((await book(acc2)).unclosedDays).toEqual([]);
    expect(
      (await api('POST', '/fees/cashbook/close', acc2, { day: addDays(TODAY, 1), countedPaise: 0 }))
        .statusCode,
    ).toBe(400);
    expect(acc2Id).toBeTruthy();
  });
});
