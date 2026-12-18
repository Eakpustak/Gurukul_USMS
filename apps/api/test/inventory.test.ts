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

/** Inventory slices 1–3 (inventory.md §13): store, write-offs, asset register. */
let t: TestApp;
/** Audit entries from earlier test files stay (the log is append-only); count only this file's. */
const SINCE = new Date();
let keeper: string;
let keeperId: string;
let principal: string;
let accountant: string;
let office: string;
let ravi: string;
let chalk: string;

const TODAY = todayIst();
const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.body ? res.json() : null;
};
const item = async () =>
  (await ok(api('GET', '/inventory/items', keeper))).data.find(
    (i: { id: string }) => i.id === chalk,
  );

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  for (const k of ['staff', 'inventory']) await setModule(t, k, true);
  const admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  const k = await createUser(t.db, 'store_keeper');
  keeperId = k.id;
  keeper = (await login(t.app, k.email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  ravi = (
    await ok(
      api('POST', '/staff', admin, {
        firstName: 'Ravi',
        lastName: 'Nayak',
        gender: 'male',
        designation: 'TGT',
      }),
      201,
    )
  ).id;
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('inventory — the store (slices 1–2)', () => {
  it('stock in with the bill, issue to staff or a room, low stock alert', async () => {
    await ok(
      api('POST', '/inventory/items', accountant, { name: 'Chalk', unit: 'box', reorderLevel: 5 }),
      403,
    );
    await ok(
      api('POST', '/inventory/items', keeper, { name: 'Chalk', unit: 'box', reorderLevel: 5 }),
      201,
    );
    await ok(
      api('POST', '/inventory/items', keeper, { name: 'Chalk', unit: 'box', reorderLevel: 1 }),
      400,
    );
    chalk = (await ok(api('GET', '/inventory/items', accountant))).data[0].id;
    await ok(
      api('POST', '/inventory/stock-in', keeper, {
        itemId: chalk,
        qty: 20,
        unitPricePaise: 4_500,
        supplier: 'Sahu Stationers',
        billNo: 'B-77',
        onDate: TODAY,
      }),
      201,
    );
    expect(await item()).toMatchObject({ onHand: 20, low: false, lastPricePaise: 4_500 });
    const i1 = await ok(
      api('POST', '/inventory/issue', keeper, {
        itemId: chalk,
        qty: 4,
        toStaffId: ravi,
        onDate: TODAY,
      }),
      201,
    );
    expect(i1).toMatchObject({ kind: 'issue', qty: -4, to: 'Ravi Nayak' });
    await ok(
      api('POST', '/inventory/issue', keeper, { itemId: chalk, qty: 1, onDate: TODAY }),
      400,
    );
    expect(
      (
        await ok(
          api('POST', '/inventory/issue', keeper, {
            itemId: chalk,
            qty: 99,
            toPlace: 'Class 6 A',
            onDate: TODAY,
          }),
          409,
        )
      ).reason,
    ).toBe('not_enough');
    await ok(
      api('POST', '/inventory/issue', keeper, {
        itemId: chalk,
        qty: 11,
        toPlace: 'Science lab',
        onDate: TODAY,
      }),
      201,
    );
    expect(await item()).toMatchObject({ onHand: 5, low: true });
    const low = await t.db.notification.findMany({
      where: { type: 'inventory.low', userId: keeperId },
    });
    expect(low).toHaveLength(1);
    expect((await ok(api('GET', '/inventory/items?low=1', keeper))).counts).toMatchObject({
      items: 1,
      low: 1,
    });
  });

  it('a count with more goes in; with less waits for the principal', async () => {
    await ok(
      api('POST', '/inventory/count', keeper, {
        itemId: chalk,
        counted: 7,
        reason: 'Found in the staff room',
      }),
      201,
    );
    expect((await item()).onHand).toBe(7);
    const w = await ok(
      api('POST', '/inventory/count', keeper, {
        itemId: chalk,
        counted: 4,
        reason: 'Damp, thrown away',
      }),
      201,
    );
    expect(w).toMatchObject({ kind: 'adjust', qty: -3, status: 'pending' });
    expect((await item()).onHand).toBe(7);
    await ok(
      api('POST', `/inventory/write-offs/${w.id}/decide`, keeper, { decision: 'approve' }),
      403,
    );
    const d = await ok(
      api('POST', `/inventory/write-offs/${w.id}/decide`, principal, {
        decision: 'approve',
        note: 'OK',
      }),
    );
    expect(d).toMatchObject({ status: 'done', decisionNote: 'OK' });
    expect((await item()).onHand).toBe(4);
    await ok(
      api('POST', `/inventory/write-offs/${w.id}/decide`, principal, { decision: 'reject' }),
      409,
    );
    const hist = await ok(api('GET', `/inventory/movements?itemId=${chalk}`, accountant));
    expect(hist.data.map((m: { kind: string }) => m.kind)).toEqual([
      'adjust',
      'adjust',
      'issue',
      'issue',
      'in',
    ]);
  });
});

describe('inventory — assets (slice 3)', () => {
  it('tags, custodian and location; disposal only with the principal', async () => {
    const a = await ok(
      api('POST', '/inventory/assets', keeper, {
        name: 'Desktop computer',
        category: 'Computers',
        location: 'Computer lab',
        custodianStaffId: ravi,
        pricePaise: 3_500_000,
      }),
      201,
    );
    expect(a).toMatchObject({
      tag: 'AST-0001',
      custodian: { name: 'Ravi Nayak' },
      condition: 'good',
      status: 'in_use',
    });
    const b = await ok(
      api('POST', '/inventory/assets', keeper, { name: 'Projector', tag: 'PRJ-1' }),
      201,
    );
    await ok(api('POST', '/inventory/assets', keeper, { name: 'Other', tag: 'PRJ-1' }), 400);
    expect((await ok(api('POST', '/inventory/assets', keeper, { name: 'Bench' }), 201)).tag).toBe(
      'AST-0002',
    );
    const moved = await ok(
      api('PUT', `/inventory/assets/${a.id}`, keeper, {
        name: 'Desktop computer',
        location: 'Office',
        condition: 'fair',
      }),
    );
    expect(moved).toMatchObject({ location: 'Office', condition: 'fair', custodian: null });
    await ok(api('POST', '/inventory/assets', office, { name: 'X' }), 403);
    expect(
      (await ok(api('GET', '/inventory/assets?q=office', office))).data.map(
        (x: { tag: string }) => x.tag,
      ),
    ).toEqual(['AST-0001']);

    const p = await ok(
      api('POST', `/inventory/assets/${b.id}/dispose`, keeper, {
        reason: 'Lamp burnt out, not worth repair',
      }),
    );
    expect(p.status).toBe('disposal_pending');
    await ok(api('PUT', `/inventory/assets/${b.id}`, keeper, { name: 'Projector' }), 409);
    const no = await ok(
      api('POST', `/inventory/assets/${b.id}/decide`, principal, {
        decision: 'reject',
        note: 'Get a quote first',
      }),
    );
    expect(no).toMatchObject({ status: 'in_use', disposeReason: null });
    await ok(
      api('POST', `/inventory/assets/${b.id}/dispose`, keeper, { reason: 'Quote too high' }),
    );
    const yes = await ok(
      api('POST', `/inventory/assets/${b.id}/decide`, principal, { decision: 'approve' }),
    );
    expect(yes).toMatchObject({ status: 'disposed', disposedOn: TODAY });
    expect((await ok(api('GET', '/inventory/assets', accountant))).counts).toEqual({
      inUse: 2,
      pending: 0,
      disposed: 1,
    });
    const audits = await t.db.auditLog.findMany({
      where: { action: { startsWith: 'inventory.asset.dispose' }, at: { gte: SINCE } },
      select: { action: true },
    });
    expect(audits.map((x) => x.action).sort()).toEqual([
      'inventory.asset.dispose_approve',
      'inventory.asset.dispose_reject',
      'inventory.asset.dispose_request',
      'inventory.asset.dispose_request',
    ]);
  });
});
