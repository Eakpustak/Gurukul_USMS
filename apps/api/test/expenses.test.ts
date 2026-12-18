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

/** Expenses (expenses.md §13): categories, limit-based approval, bills, cancel with a reason. */
let t: TestApp;
const SINCE = new Date();
let acc: { token: string; id: string };
let principal: { token: string; id: string };
let office: string;
let electricity: string;
let repairs: string;
const TODAY = todayIst();
const MONTH = TODAY.slice(0, 7);
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.headers['content-type']?.toString().includes('json') ? res.json() : res;
};
const list = (q = '') => ok(api('GET', `/expenses?month=${MONTH}${q}`, acc.token));
const spend = (body: Record<string, unknown>, code = 201) =>
  ok(
    api('POST', '/expenses', acc.token, {
      spentOn: TODAY,
      categoryId: electricity,
      payee: 'TPCODL',
      amountPaise: 1_250_000,
      mode: 'bank',
      ref: 'UTR778812',
      ...body,
    }),
    code,
  );

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  await setModule(t, 'expenses', true);
  const au = await createUser(t.db, 'accountant');
  acc = { token: (await login(t.app, au.email)).token, id: au.id };
  const pu = await createUser(t.db, 'principal');
  principal = { token: (await login(t.app, pu.email)).token, id: pu.id };
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('expenses — setup', () => {
  it('starter categories and own ones; names unique; the principal sets the limit', async () => {
    const s = await ok(api('POST', '/expenses/categories/starters', acc.token));
    expect(s.categories).toHaveLength(8);
    expect(
      (await ok(api('POST', '/expenses/categories/starters', acc.token))).categories,
    ).toHaveLength(8);
    const dup = await api('POST', '/expenses/categories', acc.token, {
      name: 'electricity AND water',
    });
    expect(dup.statusCode).toBe(400);
    expect(dup.body).toContain('name');
    await ok(api('POST', '/expenses/categories', acc.token, { name: 'Sports equipment' }), 201);
    const setup = await ok(api('GET', '/expenses/setup', principal.token));
    const id = (n: string) => setup.categories.find((c: { name: string }) => c.name === n).id;
    electricity = id('Electricity and water');
    repairs = id('Repairs and maintenance');
    expect(setup.settings.approvalLimitPaise).toBe(500_000);
    expect(setup).toMatchObject({ canManageCategories: false, canManageSettings: true });
    await ok(api('PUT', '/expenses/settings', acc.token, { approvalLimitPaise: 1_000_000 }), 403);
    await ok(api('PUT', '/expenses/settings', principal.token, { approvalLimitPaise: 1_000_000 }));
    await ok(api('POST', '/expenses/categories', principal.token, { name: 'Garden' }), 403);
    await ok(api('GET', '/expenses/setup', office), 403);
  });
});

describe('expenses — recording and approval', () => {
  it('at or below the limit counts at once, with its bill; numbered vouchers', async () => {
    const e = await spend({
      categoryId: repairs,
      payee: 'Sahoo Electricals',
      amountPaise: 1_000_000,
      mode: 'cash',
      ref: null,
      description: 'Fans in 6-A',
      bill: { fileName: 'bill.png', file: PNG },
    });
    expect(e).toMatchObject({ voucherNo: 1, status: 'counted', mode: 'cash', ref: null });
    expect(e.billUrl).toBeTruthy();
    const noRef = await api('POST', '/expenses', acc.token, {
      spentOn: TODAY,
      categoryId: repairs,
      payee: 'Sahoo',
      amountPaise: 10_000,
      mode: 'upi',
    });
    expect(noRef.statusCode).toBe(400);
    expect(noRef.body).toContain('ref');
    const future = new Date(`${TODAY}T00:00:00Z`);
    future.setUTCDate(future.getUTCDate() + 1);
    await spend({ spentOn: future.toISOString().slice(0, 10) }, 400);
  });

  it('above the limit waits for the principal, who is told; approving counts it', async () => {
    const e = await spend({});
    expect(e).toMatchObject({ voucherNo: 2, status: 'pending' });
    const bell = await t.db.notification.findMany({
      where: { userId: principal.id, type: 'expenses.expense.pending' },
    });
    expect(bell).toHaveLength(1);
    let l = await list();
    expect(l.totals).toMatchObject({
      countedPaise: 1_000_000,
      pendingPaise: 1_250_000,
      pending: 1,
    });
    await ok(api('POST', `/expenses/${e.id}/approve`, acc.token, {}), 403);
    const a = await ok(api('POST', `/expenses/${e.id}/approve`, principal.token, { note: 'OK' }));
    expect(a).toMatchObject({ status: 'counted', decisionNote: 'OK' });
    await ok(api('POST', `/expenses/${e.id}/approve`, principal.token, {}), 409);
    const told = await t.db.notification.findMany({
      where: { userId: acc.id, type: 'expenses.expense.approved' },
    });
    expect(told).toHaveLength(1);
    l = await list();
    expect(l.totals.countedPaise).toBe(2_250_000);
    expect(l.totals.byCategory).toEqual([
      { name: 'Electricity and water', countedPaise: 1_250_000 },
      { name: 'Repairs and maintenance', countedPaise: 1_000_000 },
    ]);
  });

  it('declining needs a reason and never counts', async () => {
    const e = await spend({ payee: 'Decorators', amountPaise: 2_000_000 });
    await ok(api('POST', `/expenses/${e.id}/decline`, principal.token, { note: '' }), 400);
    const d = await ok(
      api('POST', `/expenses/${e.id}/decline`, principal.token, { note: 'Get three quotes first' }),
    );
    expect(d.status).toBe('declined');
    expect((await list()).totals.countedPaise).toBe(2_250_000);
  });

  it('cancelling with a reason stops it counting; never deleted; audited', async () => {
    const [counted] = (await list('&status=counted')).data;
    await ok(
      api('POST', `/expenses/${counted.id}/cancel`, principal.token, { reason: 'Twice' }),
      403,
    );
    const c = await ok(
      api('POST', `/expenses/${counted.id}/cancel`, acc.token, { reason: 'Entered twice' }),
    );
    expect(c).toMatchObject({ status: 'cancelled', cancelReason: 'Entered twice' });
    await ok(api('POST', `/expenses/${counted.id}/cancel`, acc.token, { reason: 'Again' }), 409);
    const l = await list();
    expect(l.data).toHaveLength(3);
    expect(l.totals.countedPaise).toBe(2_250_000 - counted.amountPaise);
    const actions = (
      await t.db.auditLog.findMany({ where: { entityId: counted.id, at: { gte: SINCE } } })
    ).map((a) => a.action);
    expect(actions).toContain('expenses.expense.cancel');
    const csv = await ok(api('GET', `/expenses/export.csv?month=${MONTH}`, principal.token));
    const rows = csv.body.trim().split('\r\n');
    expect(rows[0]).toBe('Voucher,Date,Category,Payee,Description,Amount,Mode,Reference,Status');
    expect(rows).toHaveLength(4);
  });

  it('the principal can’t approve an expense they recorded themselves', async () => {
    // The principal doesn't record; a Super Admin holding both must leave it to someone else.
    const admin = await createUser(t.db, 'super_admin');
    const tok = (await login(t.app, admin.email)).token;
    const e = await ok(
      api('POST', '/expenses', tok, {
        spentOn: TODAY,
        categoryId: repairs,
        payee: 'Plumber',
        amountPaise: 3_000_000,
        mode: 'cash',
      }),
      201,
    );
    expect(e.status).toBe('pending');
    await ok(api('POST', `/expenses/${e.id}/approve`, tok, {}), 403);
  });
});
