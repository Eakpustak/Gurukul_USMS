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

/** Fees slice 14: carrying balances into the next academic year (docs/modules/fees.md §13). */
let t: TestApp;
let admin: string;
let principal: string;
let acc: string;
let yA: string;
let yB: string;
let bStart: string;
const kids = {} as Record<'Asha' | 'Bilal' | 'Chitra' | 'Dev', string>;

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const api = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });
const dues = async (studentId: string, yearId: string) =>
  (await api('GET', `/fees/students/${studentId}/dues?yearId=${yearId}`, acc)).json();
const pay = (studentId: string, amountPaise: number) =>
  api('POST', '/fees/payments', acc, {
    studentId,
    yearId: yA,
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

  const aStart = addDays(TODAY, -200);
  const y = Number(aStart.slice(0, 4));
  const label = (n: number) => `${n}-${String((n + 1) % 100).padStart(2, '0')}`;
  yA = (
    await api('POST', '/academic-years', admin, {
      label: label(y),
      startDate: aStart,
      endDate: addDays(aStart, 364),
      makeCurrent: true,
    })
  ).json().id;
  bStart = addDays(aStart, 365);
  yB = (
    await api('POST', '/academic-years', admin, {
      label: label(y + 1),
      startDate: bStart,
      endDate: addDays(bStart, 364),
    })
  ).json().id;
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [
      { name: '4', sections: ['A'] },
      { name: '5', sections: ['A'] },
    ],
  });
  const classes = (await api('GET', `/academics/classes?yearId=${yA}`, admin)).json().data;
  const c4 = classes.find((c: { name: string }) => c.name === '4');
  let roll = 1;
  for (const name of ['Asha', 'Bilal', 'Chitra', 'Dev'] as const) {
    const res = await api('POST', '/students', admin, {
      admittedOn: '2020-04-01',
      student: { firstName: name, gender: 'female', dob: '2016-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone: '9876533333', relation: 'mother' }],
      enrollment: { sectionId: c4.sections[0].id, rollNo: roll++ },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids[name] = res.json().id;
  }
  expect((await api('POST', '/academics/rollover', admin, { toYearId: yB })).statusCode).toBe(200);
  const next = (await api('GET', `/academics/classes?yearId=${yB}`, admin)).json().data;
  const c5 = next.find((c: { name: string }) => c.name === '5');
  const promo = await api('POST', '/students/promotion', admin, {
    fromYearId: yA,
    toYearId: yB,
    items: [
      ...(['Asha', 'Bilal', 'Chitra'] as const).map((n) => ({
        studentId: kids[n],
        action: 'promote',
        sectionId: c5.sections[0].id,
      })),
      { studentId: kids.Dev, action: 'leave' },
    ],
  });
  expect(promo.statusCode, promo.body).toBe(200);

  const tuition = (
    await api('POST', '/fees/heads', acc, { name: 'Tuition fee', frequency: 'half_yearly' })
  ).json().id;
  await api('PUT', `/fees/structures/${c4.id}`, acc, {
    items: [{ headId: tuition, amountPaise: 500_000 }],
  });
  const mk = async (name: string, dueOn: string) =>
    (await api('POST', '/fees/installments', acc, { yearId: yA, name, dueOn })).json().id as string;
  const t1 = await mk('Term 1', addDays(aStart, 10));
  const t2 = await mk('Term 2', addDays(TODAY, -10));
  await api('PUT', `/fees/plan/${tuition}`, acc, {
    yearId: yA,
    installments: [
      { installmentId: t1, periods: 1 },
      { installmentId: t2, periods: 1 },
    ],
  });
  for (const id of [t1, t2]) {
    const r = await api('POST', `/fees/installments/${id}/raise`, acc);
    expect(r.statusCode, r.body).toBe(200);
  }
  // Asha owes everything; Bilal paid ₹2,000 too much; Chitra paid exactly; Dev (left) owes.
  expect((await pay(kids.Bilal, 1_200_000)).statusCode).toBe(201);
  expect((await pay(kids.Chitra, 1_000_000)).statusCode).toBe(201);
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees: year-end carry forward', () => {
  it('previews who owes or holds credit, and who is not in the new year', async () => {
    expect(
      (await api('GET', `/fees/carry-forward?fromYearId=${yA}&toYearId=${yB}`, principal))
        .statusCode,
    ).toBe(403);
    expect(
      (await api('GET', `/fees/carry-forward?fromYearId=${yB}&toYearId=${yA}`, acc)).statusCode,
    ).toBe(400);
    const p = (await api('GET', `/fees/carry-forward?fromYearId=${yA}&toYearId=${yB}`, acc)).json();
    const by = Object.fromEntries(p.rows.map((r: { name: string }) => [r.name.split(' ')[0], r]));
    expect(by.Asha).toMatchObject({ owedPaise: 1_000_000, creditPaise: 0, status: 'ready' });
    expect(by.Bilal).toMatchObject({ owedPaise: 0, creditPaise: 200_000, status: 'ready' });
    expect(by.Dev).toMatchObject({ owedPaise: 1_000_000, status: 'not_in_new_year' });
    expect(by.Chitra).toBeUndefined();
    // Without years: from the current one to the next.
    const d = (await api('GET', '/fees/carry-forward', acc)).json();
    expect([d.from.id, d.to.id]).toEqual([yA, yB]);
    expect(d.years.map((x: { id: string }) => x.id)).toEqual([yA, yB]);
    expect(p.totals).toEqual({
      ready: 2,
      owedPaise: 1_000_000,
      creditPaise: 200_000,
      notInNewYear: 1,
    });
  });

  it('moves dues and credit; the old year closes at zero; not receipts', async () => {
    const res = await api('POST', '/fees/carry-forward', acc, { fromYearId: yA, toYearId: yB });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      carried: 2,
      owedPaise: 1_000_000,
      creditPaise: 200_000,
      skipped: 1,
    });

    const ashaOld = await dues(kids.Asha, yA);
    expect(ashaOld.balancePaise).toBe(0);
    expect(ashaOld.owedTodayPaise).toBe(0);
    expect(ashaOld.ledger.at(-1)).toMatchObject({ kind: 'carry_out', amountPaise: -1_000_000 });
    const ashaNew = await dues(kids.Asha, yB);
    expect(ashaNew.dues).toEqual([
      expect.objectContaining({
        kind: 'carry',
        installment: expect.objectContaining({ id: null, dueOn: bStart }),
        totalPaise: 1_000_000,
        outstandingPaise: 1_000_000,
        fine: expect.objectContaining({ status: 'none' }),
      }),
    ]);
    expect(ashaNew.dues[0].installment.name).toMatch(/^Previous year dues/);

    const bilalOld = await dues(kids.Bilal, yA);
    expect(bilalOld).toMatchObject({ balancePaise: 0, creditPaise: 0 });
    const bilalNew = await dues(kids.Bilal, yB);
    expect(bilalNew).toMatchObject({ creditPaise: 200_000, balancePaise: -200_000 });

    // Dev stays owing in the old year.
    expect((await dues(kids.Dev, yA)).owedTodayPaise).toBe(1_000_000);

    // Carries are not receipts: not on the counter, not in collection.
    const list = (await api('GET', `/fees/payments?studentId=${kids.Asha}`, acc)).json();
    expect(list.data).toEqual([]);
    const rep = (
      await api('GET', `/fees/reports/collection?from=${TODAY}&to=${TODAY}`, acc)
    ).json();
    expect(rep.totals.paise).toBe(2_200_000);
    const carryPay = await t.db.feePayment.findFirstOrThrow({
      where: { studentId: kids.Asha, mode: 'carry' },
    });
    expect(
      (
        await api('POST', `/fees/payments/${carryPay.id}/cancel`, principal, {
          reason: 'Try to undo',
        })
      ).statusCode,
    ).toBe(409);
  });

  it('running it again moves nothing more; history shows what moved', async () => {
    const again = await api('POST', '/fees/carry-forward', acc, { fromYearId: yA, toYearId: yB });
    expect(again.json()).toMatchObject({ carried: 0, skipped: 1 });
    const p = (await api('GET', `/fees/carry-forward?fromYearId=${yA}&toYearId=${yB}`, acc)).json();
    expect(p.totals.ready).toBe(0);
    expect(p.carried).toEqual({ count: 2, owedPaise: 1_000_000, creditPaise: 200_000 });
  });
});
