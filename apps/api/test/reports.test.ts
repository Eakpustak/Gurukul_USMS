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

/**
 * Reports (docs/modules/reports.md, rules §13): income vs expense on a cash basis by month from
 * expenses and payroll here (fees are covered end to end in phase8-exit); saved reports.
 */
let t: TestApp;
let admin: string;
let principal: string;
let acc: { token: string; id: string };
let office: string;
const TODAY = todayIst();
const MONTH = TODAY.slice(0, 7);
const shift = (m: string, n: number) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
const LAST = shift(MONTH, -1);
const api = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  token?: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.headers['content-type']?.toString().includes('json') ? res.json() : res;
};

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['staff', 'payroll', 'expenses', 'reports']) await setModule(t, m, true);
  await setModule(t, 'fees', false);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  const au = await createUser(t.db, 'accountant');
  acc = { token: (await login(t.app, au.email)).token, id: au.id };
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;

  // Expenses: one last month and one this month counted, one waiting, one cancelled.
  const cats = (await ok(api('POST', '/expenses/categories/starters', acc.token))).categories;
  const cat = (n: string) => cats.find((c: { name: string }) => c.name.startsWith(n)).id;
  const spend = (spentOn: string, categoryId: string, amountPaise: number) =>
    ok(
      api('POST', '/expenses', acc.token, {
        spentOn,
        categoryId,
        payee: 'Vendor',
        amountPaise,
        mode: 'cash',
      }),
      201,
    );
  await spend(`${LAST}-15`, cat('Electricity'), 400_000);
  await spend(`${MONTH}-01`, cat('Stationery'), 250_000);
  await spend(`${MONTH}-01`, cat('Repairs'), 900_000); // above ₹5,000: waits
  const gone = await spend(`${MONTH}-01`, cat('Stationery'), 100_000);
  await ok(api('POST', `/expenses/${gone.id}/cancel`, acc.token, { reason: 'Entered twice' }));

  // Payroll: one person on ₹20,000 Basic with PF; last month's run approved.
  const s = await ok(
    api('POST', '/staff', admin, { firstName: 'Meena', gender: 'female', designation: 'TGT' }),
    201,
  );
  const setup = await ok(api('GET', '/payroll/setup', acc.token));
  const basic = setup.heads.find((h: { isBasic: boolean }) => h.isBasic).id;
  await ok(
    api('PUT', '/payroll/statutory', acc.token, {
      pf: {
        on: true,
        employeeBp: 1200,
        employerBp: 1200,
        ceilingPaise: 1_500_000,
        headIds: [basic],
      },
      esi: { on: false, employeeBp: 75, employerBp: 325, ceilingPaise: 2_100_000 },
      pt: { on: false, slabs: [] },
    }),
  );
  await ok(
    api('POST', '/payroll/salaries', acc.token, {
      staffId: s.id,
      fromMonth: shift(MONTH, -3),
      lines: [{ headId: basic, amountPaise: 2_000_000 }],
    }),
    201,
  );
  const run = await ok(api('POST', '/payroll/runs', acc.token, { month: LAST }));
  await ok(api('POST', `/payroll/runs/${run.run.id}/approve`, principal));
  // This month's run is only prepared: not counted until approved.
  await ok(api('POST', '/payroll/runs', acc.token, { month: MONTH }));
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('reports — income vs expense', () => {
  it('counted expenses on their date and approved payroll in its month; others left out', async () => {
    const r = await ok(api('GET', `/reports/income-expense?from=${LAST}&to=${MONTH}`, acc.token));
    expect(r.sources).toEqual({ fees: false, expenses: true, payroll: true });
    const [last, now] = r.months;
    // PF 12 % of ₹15,000 ceiling = ₹1,800 each side; net = 20,000 − 1,800.
    expect(last).toMatchObject({
      month: LAST,
      income: { feesPaise: 0, netPaise: 0 },
      expense: {
        expensesPaise: 400_000,
        salariesPaise: 1_820_000,
        employerPaise: 180_000,
        totalPaise: 2_400_000,
        byCategory: [{ name: 'Electricity and water', paise: 400_000 }],
      },
      netPaise: -2_400_000,
    });
    expect(now.expense).toMatchObject({
      expensesPaise: 250_000,
      salariesPaise: 0,
      totalPaise: 250_000,
    });
    expect(r.totals.expense.totalPaise).toBe(2_650_000);
    expect(r.totals.expense.byCategory.map((c: { name: string }) => c.name)).toEqual([
      'Electricity and water',
      'Stationery and printing',
    ]);
  });

  it('only the principal and accountant see it; at most 24 months; CSV', async () => {
    await ok(api('GET', `/reports/income-expense?from=${MONTH}&to=${MONTH}`, principal));
    await ok(api('GET', `/reports/income-expense?from=${MONTH}&to=${MONTH}`, office), 403);
    await ok(api('GET', `/reports/income-expense?from=${MONTH}&to=${LAST}`, acc.token), 400);
    await ok(
      api('GET', `/reports/income-expense?from=${shift(MONTH, -24)}&to=${MONTH}`, acc.token),
      400,
    );
    const csv = await ok(
      api('GET', `/reports/income-expense.csv?from=${LAST}&to=${MONTH}`, principal),
    );
    const rows = csv.body.trim().split('\r\n');
    expect(rows[0]).toBe(
      'Month,Fees received,Fees cancelled,Income,Expenses,Salaries (net),School PF / ESI,Fee refunds,Total expense,Surplus',
    );
    expect(rows[1]).toBe(`${LAST},0.00,0.00,0.00,4000.00,18200.00,1800.00,0.00,24000.00,-24000.00`);
    expect(rows.at(-1)).toMatch(/^Total,/);
  });

  it('a module that is off adds nothing', async () => {
    await setModule(t, 'payroll', false);
    const r = await ok(api('GET', `/reports/income-expense?from=${LAST}&to=${LAST}`, acc.token));
    expect(r.sources.payroll).toBe(false);
    expect(r.months[0].expense.salariesPaise).toBe(0);
    await setModule(t, 'payroll', true);
  });
});

describe('reports — saved', () => {
  it('each person saves, reopens and removes their own', async () => {
    const body = {
      name: 'Last two months',
      kind: 'income-expense',
      filters: { from: LAST, to: MONTH },
    };
    const s = await ok(api('POST', '/reports/saved', acc.token, body), 201);
    await ok(api('POST', '/reports/saved', acc.token, { ...body, name: 'LAST TWO MONTHS' }), 400);
    await ok(api('POST', '/reports/saved', principal, body), 201);
    const mine = await ok(api('GET', '/reports/saved', acc.token));
    expect(mine.data).toHaveLength(1);
    expect(mine.data[0]).toMatchObject({
      name: 'Last two months',
      filters: { from: LAST, to: MONTH },
    });
    await ok(api('DELETE', `/reports/saved/${s.id}`, principal), 404);
    await ok(api('DELETE', `/reports/saved/${s.id}`, acc.token));
    expect((await ok(api('GET', '/reports/saved', acc.token))).data).toHaveLength(0);
    expect((await ok(api('GET', '/reports/saved', principal))).data).toHaveLength(1);
  });
});
