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

/** Fees slice 2: installment plans and due dates (docs/modules/fees.md). */
let t: TestApp;
let admin: string;
let accountant: string;
let office: string;
let teacher: string;
let yearId: string;
let otherYearId: string;
let start: string;
let end: string;
let class5: string;
let tuition: string;
let exam: string;
let admission: string;

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();

const api = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

const head = async (name: string, frequency: string) => {
  const res = await api('POST', '/fees/heads', accountant, { name, frequency });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
};
const installment = async (name: string, dueOn: string, y = yearId) => {
  const res = await api('POST', '/fees/installments', accountant, { yearId: y, name, dueOn });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
};

beforeAll(async () => {
  t = await createTestApp();
  await setModule(t, 'fees', true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;

  start = addDays(TODAY, -100);
  end = addDays(TODAY, 200);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: end,
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  yearId = year.json().id;
  const next = await api('POST', '/academic-years', admin, {
    label: `${y + 1}-${String((y + 2) % 100).padStart(2, '0')}`,
    startDate: addDays(end, 1),
    endDate: addDays(end, 365),
  });
  expect(next.statusCode, next.body).toBe(201);
  otherYearId = next.json().id;

  const setup = await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '5', sections: ['A'] }],
  });
  expect(setup.statusCode, setup.body).toBeLessThan(300);
  class5 = (await api('GET', '/academics/classes', admin)).json().data[0].id;

  tuition = await head('Tuition fee', 'monthly');
  exam = await head('Exam fee', 'half_yearly');
  admission = await head('Admission fee', 'once');
  const put = await api('PUT', `/fees/structures/${class5}`, accountant, {
    items: [
      { headId: tuition, amountPaise: 150_050 },
      { headId: exam, amountPaise: 75_000 },
      { headId: admission, amountPaise: 500_000 },
    ],
  });
  expect(put.statusCode, put.body).toBe(200);
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees: installments', () => {
  let q1: string;
  let q2: string;
  let q3: string;

  it('an empty year has no installments; every charged head is unplanned', async () => {
    const res = await api('GET', '/fees/plan', office);
    expect(res.statusCode, res.body).toBe(200);
    const p = res.json();
    expect(p.year).toMatchObject({ id: yearId, startDate: start, endDate: end });
    expect(p.installments).toEqual([]);
    expect(p.canManage).toBe(false);
    expect(p.heads.find((h: { id: string }) => h.id === tuition)).toMatchObject({
      periodsPerYear: 12,
      plannedPeriods: 0,
      plan: [],
    });
    expect(p.classes[0]).toMatchObject({
      dues: [],
      yearlyPaise: 150_050 * 12 + 75_000 * 2 + 500_000,
      unplannedPaise: 150_050 * 12 + 75_000 * 2 + 500_000,
    });
  });

  it('the accountant adds installments, listed by due date; names unique per year; audited', async () => {
    q2 = await installment('Second', addDays(start, 120));
    q1 = await installment('First', addDays(start, 5));
    q3 = await installment('Third', addDays(start, 240));
    const dup = await api('POST', '/fees/installments', accountant, {
      yearId,
      name: ' FIRST ',
      dueOn: addDays(start, 10),
    });
    expect(dup.statusCode).toBe(400);
    expect(dup.json().errors[0].path).toBe('name');
    // Same name in another year is fine.
    await installment('First', addDays(end, 10), otherYearId);

    const p = (await api('GET', '/fees/plan', accountant)).json();
    expect(p.installments.map((i: { name: string }) => i.name)).toEqual([
      'First',
      'Second',
      'Third',
    ]);
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'fees.installment.create', entityId: q1 },
    });
    expect(audit?.after).toMatchObject({ name: 'First', dueOn: addDays(start, 5), yearId });
  });

  it('a due date must sit in the year, or up to 3 months before it starts', async () => {
    for (const dueOn of [addDays(start, -93), addDays(end, 1), 'not-a-date']) {
      const res = await api('POST', '/fees/installments', accountant, {
        yearId,
        name: 'Odd',
        dueOn,
      });
      expect(res.statusCode, dueOn).toBe(400);
    }
    // Advance collection before the year starts is allowed.
    const early = await installment('Advance', addDays(start, -92));
    expect((await api('DELETE', `/fees/installments/${early}`, accountant)).statusCode).toBe(200);
    // Moving a due date is checked the same way.
    const move = await api('PATCH', `/fees/installments/${q3}`, accountant, {
      dueOn: addDays(end, 5),
    });
    expect(move.statusCode).toBe(400);
    expect(move.json().errors[0].path).toBe('dueOn');
  });

  it('office can read but not change; teachers are kept out; unknown ids are 404', async () => {
    expect(
      (
        await api('POST', '/fees/installments', office, {
          yearId,
          name: 'X',
          dueOn: addDays(start, 1),
        })
      ).statusCode,
    ).toBe(403);
    expect((await api('GET', '/fees/plan', teacher)).statusCode).toBe(403);
    expect(
      (await api('PUT', `/fees/plan/${tuition}`, office, { yearId, installments: [] })).statusCode,
    ).toBe(403);
    expect(
      (
        await api('PATCH', '/fees/installments/0190a4a0-0000-7000-8000-000000000001', accountant, {
          name: 'X',
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await api('GET', '/fees/plan?yearId=0190a4a0-0000-7000-8000-000000000002', office))
        .statusCode,
    ).toBe(404);
  });

  it("a head plan must add up to its charges per year and use only the year's installments", async () => {
    const short = await api('PUT', `/fees/plan/${tuition}`, accountant, {
      yearId,
      installments: [
        { installmentId: q1, periods: 3 },
        { installmentId: q2, periods: 6 },
      ],
    });
    expect(short.statusCode).toBe(400);
    expect(short.json().errors[0].path).toBe('installments');
    expect(short.json().detail).toContain('12 times');

    const other = (await api('GET', `/fees/plan?yearId=${otherYearId}`, accountant)).json()
      .installments[0].id;
    const wrongYear = await api('PUT', `/fees/plan/${tuition}`, accountant, {
      yearId,
      installments: [{ installmentId: other, periods: 12 }],
    });
    expect(wrongYear.statusCode).toBe(400);
    expect(wrongYear.json().errors[0].path).toBe('installments.0.installmentId');

    for (const installments of [
      [{ installmentId: q1, periods: 0 }],
      [{ installmentId: q1, periods: 1.5 }],
      [
        { installmentId: q1, periods: 6 },
        { installmentId: q1, periods: 6 },
      ],
    ])
      expect(
        (await api('PUT', `/fees/plan/${tuition}`, accountant, { yearId, installments }))
          .statusCode,
      ).toBe(400);
  });

  it('what a class owes per installment = amount per charge × charges; nothing rounded', async () => {
    // Uneven: 3 + 6 + 3 months of tuition.
    let res = await api('PUT', `/fees/plan/${tuition}`, accountant, {
      yearId,
      installments: [
        { installmentId: q1, periods: 3 },
        { installmentId: q2, periods: 6 },
        { installmentId: q3, periods: 3 },
      ],
    });
    expect(res.statusCode, res.body).toBe(200);
    res = await api('PUT', `/fees/plan/${exam}`, accountant, {
      yearId,
      installments: [
        { installmentId: q2, periods: 1 },
        { installmentId: q3, periods: 1 },
      ],
    });
    expect(res.statusCode, res.body).toBe(200);
    // Admission not planned yet → its whole amount shows as unplanned.
    let c5 = res.json().classes[0];
    expect(c5.dues).toEqual([
      { installmentId: q1, amountPaise: 150_050 * 3 },
      { installmentId: q2, amountPaise: 150_050 * 6 + 75_000 },
      { installmentId: q3, amountPaise: 150_050 * 3 + 75_000 },
    ]);
    expect(c5.unplannedPaise).toBe(500_000);

    res = await api('PUT', `/fees/plan/${admission}`, accountant, {
      yearId,
      installments: [{ installmentId: q1, periods: 1 }],
    });
    const p = res.json();
    c5 = p.classes[0];
    expect(c5.unplannedPaise).toBe(0);
    expect(c5.dues[0].amountPaise).toBe(150_050 * 3 + 500_000);
    expect(c5.dues.reduce((s: number, d: { amountPaise: number }) => s + d.amountPaise, 0)).toBe(
      c5.yearlyPaise,
    );
    expect(p.heads.find((h: { id: string }) => h.id === tuition).plannedPeriods).toBe(12);
    expect(p.installments.find((i: { id: string }) => i.id === q1).headCount).toBe(2);

    const audit = await t.db.auditLog.findFirst({
      where: { action: 'fees.plan.update', entityId: tuition },
    });
    expect((audit?.before as { installments: unknown[] }).installments).toEqual([]);
    expect((audit?.after as { installments: unknown[] }).installments).toHaveLength(3);
  });

  it('saving the same plan again leaves no audit entry; an empty list takes a head off', async () => {
    const body = {
      yearId,
      installments: [
        { installmentId: q3, periods: 3 },
        { installmentId: q1, periods: 3 },
        { installmentId: q2, periods: 6 },
      ],
    };
    expect((await api('PUT', `/fees/plan/${tuition}`, accountant, body)).statusCode).toBe(200);
    expect(
      await t.db.auditLog.count({ where: { action: 'fees.plan.update', entityId: tuition } }),
    ).toBe(1);

    const off = await api('PUT', `/fees/plan/${admission}`, accountant, {
      yearId,
      installments: [],
    });
    expect(off.json().classes[0].unplannedPaise).toBe(500_000);
  });

  it("changing a head's frequency leaves its old plan unplanned until fixed", async () => {
    await api('PATCH', `/fees/heads/${exam}`, accountant, { frequency: 'quarterly' });
    const p = (await api('GET', '/fees/plan', accountant)).json();
    const e = p.heads.find((h: { id: string }) => h.id === exam);
    expect(e).toMatchObject({ periodsPerYear: 4, plannedPeriods: 2 });
    expect(p.classes[0].unplannedPaise).toBe(500_000 + 75_000 * 4);
    await api('PATCH', `/fees/heads/${exam}`, accountant, { frequency: 'half_yearly' });
  });

  it('deleting an installment removes the charges in it, audited with them', async () => {
    const res = await api('DELETE', `/fees/installments/${q3}`, accountant);
    expect(res.statusCode, res.body).toBe(200);
    const p = (await api('GET', '/fees/plan', accountant)).json();
    expect(p.installments).toHaveLength(2);
    expect(p.heads.find((h: { id: string }) => h.id === tuition).plannedPeriods).toBe(9);
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'fees.installment.delete', entityId: q3 },
    });
    expect((audit?.before as { heads: unknown[] }).heads).toHaveLength(2);
  });

  it('renames and re-dates an installment, audited before/after', async () => {
    const res = await api('PATCH', `/fees/installments/${q2}`, accountant, {
      name: 'Mid-year',
      dueOn: addDays(start, 130),
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ name: 'Mid-year', dueOn: addDays(start, 130) });
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'fees.installment.update', entityId: q2 },
    });
    expect(audit?.before).toMatchObject({ name: 'Second' });
  });
});

describe('fees: quick setup', () => {
  it('makes one installment per month of the year, due on the chosen day', async () => {
    const other = (await api('GET', `/fees/plan?yearId=${otherYearId}`, accountant)).json();
    // The other year already has one → refused.
    const busy = await api('POST', '/fees/installments/quick-setup', accountant, {
      yearId: otherYearId,
      every: 'month',
      dueDay: 10,
    });
    expect(busy.statusCode).toBe(409);
    await api('DELETE', `/fees/installments/${other.installments[0].id}`, accountant);

    const res = await api('POST', '/fees/installments/quick-setup', accountant, {
      yearId: otherYearId,
      every: 'month',
      dueDay: 10,
    });
    expect(res.statusCode, res.body).toBe(201);
    const p = res.json();
    const s = addDays(end, 1);
    const e = addDays(end, 365);
    const months =
      (Number(e.slice(0, 4)) - Number(s.slice(0, 4))) * 12 +
      (Number(e.slice(5, 7)) - Number(s.slice(5, 7))) +
      1;
    expect(p.installments).toHaveLength(months);
    for (const i of p.installments as Array<{ dueOn: string }>) {
      expect(i.dueOn <= e).toBe(true);
      expect(i.dueOn >= addDays(s, -92)).toBe(true);
    }
    expect(p.installments[0].dueOn).toBe(`${s.slice(0, 7)}-10`);
    expect(
      await t.db.auditLog.count({
        where: {
          action: 'fees.installment.create',
          entityId: { in: p.installments.map((i: { id: string }) => i.id) },
        },
      }),
    ).toBe(months);
  });

  it('quarterly makes Q1…Q4 style names; bad input is refused', async () => {
    for (const i of (await api('GET', `/fees/plan?yearId=${otherYearId}`, accountant)).json()
      .installments)
      await api('DELETE', `/fees/installments/${i.id}`, accountant);
    const res = await api('POST', '/fees/installments/quick-setup', accountant, {
      yearId: otherYearId,
      every: 'quarter',
      dueDay: 5,
    });
    expect(res.statusCode, res.body).toBe(201);
    const names = res.json().installments.map((i: { name: string }) => i.name);
    expect(names[0]).toMatch(/^Q1 \(/);
    expect(names.length).toBeGreaterThanOrEqual(4);
    for (const body of [
      { yearId: otherYearId, every: 'week', dueDay: 5 },
      { yearId: otherYearId, every: 'month', dueDay: 31 },
    ])
      expect(
        (await api('POST', '/fees/installments/quick-setup', accountant, body)).statusCode,
      ).toBe(400);
  });
});
