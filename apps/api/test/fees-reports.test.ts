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

/** Fees slice 9: collection reports and the defaulters list (fees.md §13). */
let t: TestApp;
let admin: string;
let principal: string;
let acc: string;
let office: string;
let yearId: string;
let class6: string;
const kids: Record<string, string> = {};

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();
const YESTERDAY = addDays(TODAY, -1);

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });
const pay = async (name: string, amountPaise: number, mode = 'cash') => {
  const r = await api('POST', '/fees/payments', acc, {
    studentId: kids[name],
    yearId,
    amountPaise,
    mode,
    idempotencyKey: randomUUID(),
  });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().id as string;
};
const bucket = (list: Array<{ label: string }>, label: string) =>
  list.find((b) => b.label === label);

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'fees']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;

  const start = addDays(TODAY, -150);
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
    classes: [
      { name: '5', sections: ['A'] },
      { name: '6', sections: ['A'] },
    ],
  });
  const classes = (await api('GET', '/academics/classes', admin)).json().data;
  const c5 = classes.find((c: { name: string }) => c.name === '5');
  const c6 = classes.find((c: { name: string }) => c.name === '6');
  class6 = c6.id;
  let roll = 1;
  for (const [name, cls, phone] of [
    ['Asha', c5, '9000000101'],
    ['Bilal', c5, '9000000102'],
    ['Chitra', c6, '9000000103'],
  ] as const) {
    const res = await api('POST', '/students', admin, {
      admittedOn: '2020-04-01',
      student: { firstName: name, gender: 'female', dob: '2015-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone, relation: 'mother' }],
      enrollment: { sectionId: cls.sections[0].id, rollNo: roll++ },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids[name] = res.json().id;
  }
  const head = async (name: string) =>
    (await api('POST', '/fees/heads', acc, { name, frequency: 'monthly' })).json().id as string;
  const tuition = await head('Tuition fee');
  const bus = await head('Bus fee');
  await api('PUT', `/fees/structures/${c5.id}`, acc, {
    items: [
      { headId: tuition, amountPaise: 200_000 },
      { headId: bus, amountPaise: 50_000 },
    ],
  });
  await api('PUT', `/fees/structures/${c6.id}`, acc, {
    items: [{ headId: tuition, amountPaise: 200_000 }],
  });
  const mk = async (name: string, dueOn: string) =>
    (await api('POST', '/fees/installments', acc, { yearId, name, dueOn })).json().id as string;
  const t1 = await mk('Term 1', addDays(start, 10));
  const t2 = await mk('Term 2', addDays(TODAY, 30));
  for (const h of [tuition, bus])
    await api('PUT', `/fees/plan/${h}`, acc, {
      yearId,
      installments: [
        { installmentId: t1, periods: 6 },
        { installmentId: t2, periods: 6 },
      ],
    });
  expect((await api('POST', `/fees/installments/${t1}/raise`, acc)).statusCode).toBe(200);

  await pay('Asha', 1_000_000); // of ₹15,000: tuition 8,000 + bus 2,000
  await pay('Bilal', 1_600_000, 'upi'); // all ₹15,000 + ₹1,000 ahead
  const chitra = await pay('Chitra', 600_000);
  // Chitra's receipt was issued yesterday and is cancelled today.
  await t.db.feePayment.update({
    where: { id: chitra },
    data: { paidAt: new Date(`${YESTERDAY}T11:00:00+05:30`) },
  });
  const c = await api('POST', `/fees/payments/${chitra}/cancel`, principal, {
    reason: 'Wrong child',
  });
  expect(c.statusCode, c.body).toBe(200);
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees: collection report', () => {
  it('only the principal and accountant read reports; bad ranges are refused', async () => {
    const url = `/fees/reports/collection?from=${TODAY}&to=${TODAY}`;
    expect((await api('GET', url, office)).statusCode).toBe(403);
    expect((await api('GET', url, principal)).statusCode).toBe(200);
    expect(
      (await api('GET', `/fees/reports/collection?from=${TODAY}&to=${YESTERDAY}`, acc)).statusCode,
    ).toBe(400);
    expect(
      (await api('GET', `/fees/reports/collection?from=${addDays(TODAY, -400)}&to=${TODAY}`, acc))
        .statusCode,
    ).toBe(400);
  });

  it('a cancellation comes off on its own day; the day the receipt was issued keeps it', async () => {
    const r = (
      await api('GET', `/fees/reports/collection?from=${YESTERDAY}&to=${TODAY}`, acc)
    ).json();
    expect(r.totals).toEqual({
      count: 3,
      paise: 3_200_000,
      cancelledCount: 1,
      cancelledPaise: 600_000,
      netPaise: 2_600_000,
    });
    expect(r.byDay).toEqual([
      expect.objectContaining({ key: YESTERDAY, count: 1, paise: 600_000, cancelledPaise: 0 }),
      expect.objectContaining({
        key: TODAY,
        count: 2,
        paise: 2_600_000,
        cancelledPaise: 600_000,
        netPaise: 2_000_000,
      }),
    ]);
    const today = (
      await api('GET', `/fees/reports/collection?from=${TODAY}&to=${TODAY}`, acc)
    ).json();
    expect(today.totals).toMatchObject({
      paise: 2_600_000,
      cancelledPaise: 600_000,
      netPaise: 2_000_000,
    });
    expect(
      today.entries.map((e: { kind: string; amountPaise: number }) => [e.kind, e.amountPaise]),
    ).toEqual([
      ['receipt', 1_000_000],
      ['receipt', 1_600_000],
      ['cancelled', -600_000],
    ]);
  });

  it('breaks it down by mode, class and head (part payments split in proportion)', async () => {
    const r = (
      await api('GET', `/fees/reports/collection?from=${YESTERDAY}&to=${TODAY}`, acc)
    ).json();
    expect(bucket(r.byMode, 'Cash')).toMatchObject({
      paise: 1_600_000,
      cancelledPaise: 600_000,
      netPaise: 1_000_000,
    });
    expect(bucket(r.byMode, 'UPI')).toMatchObject({ paise: 1_600_000, netPaise: 1_600_000 });
    expect(bucket(r.byClass, 'Class 5 A')).toMatchObject({ paise: 2_600_000 });
    expect(bucket(r.byClass, 'Class 6 A')).toMatchObject({
      paise: 600_000,
      cancelledPaise: 600_000,
      netPaise: 0,
    });
    expect(bucket(r.byHead, 'Tuition fee')).toMatchObject({
      paise: 800_000 + 1_200_000 + 600_000,
      cancelledPaise: 600_000,
    });
    expect(bucket(r.byHead, 'Bus fee')).toMatchObject({ paise: 200_000 + 300_000 });
    expect(bucket(r.byHead, 'Advance (not used yet)')).toMatchObject({ paise: 100_000 });
    const heads = r.byHead.reduce((t: number, b: { paise: number }) => t + b.paise, 0);
    expect(heads).toBe(r.totals.paise);
    expect(r.byCollector).toHaveLength(1);
  });
});

describe('fees: defaulters', () => {
  it('lists who owes on overdue installments, most owed first, with a parent to call', async () => {
    const res = await api('GET', '/fees/reports/defaulters', acc);
    expect(res.statusCode, res.body).toBe(200);
    const d = res.json();
    expect(d.overdueDays).toBe(0);
    expect(d.data.map((x: { name: string }) => x.name)).toEqual(['Chitra', 'Asha']);
    expect(d.data[0]).toMatchObject({
      classLabel: 'Class 6 A',
      overduePaise: 1_200_000,
      guardian: { phone: '9000000103' },
      installments: [{ name: 'Term 1', outstandingPaise: 1_200_000 }],
    });
    expect(d.data[1]).toMatchObject({ overduePaise: 500_000 });
    expect(d.totals).toEqual({ students: 2, overduePaise: 1_700_000, finePaise: 0 });
  });

  it('filters by class and by days overdue', async () => {
    const byClass = (await api('GET', `/fees/reports/defaulters?classId=${class6}`, acc)).json();
    expect(byClass.data.map((x: { name: string }) => x.name)).toEqual(['Chitra']);
    const longer = (await api('GET', '/fees/reports/defaulters?overdueDays=200', acc)).json();
    expect(longer.data).toEqual([]);
    expect((await api('GET', '/fees/reports/defaulters', office)).statusCode).toBe(403);
  });
});
