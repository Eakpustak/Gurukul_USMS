import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { todayIst } from '@usms/shared';
import { smsOutbox } from '../src/modules/core-auth/index.js';
import { fakeRazorpay } from './fakes/razorpay.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  TEST_SCHOOL,
  type TestApp,
} from './helpers.js';

/** Fees slice 11: online payments through Razorpay (docs/modules/fees.md §13). */
let t: TestApp;
let admin: string;
let principal: string;
let acc: string;
let parent: string;
let otherParent: string;
let yearId: string;
let studentId: string;
let dues: { t1: string; t2: string };

const KEYS = {
  keyId: 'rzp_test_Gurukul123',
  keySecret: 'test-key-secret-0123456789',
  webhookSecret: 'test-webhook-secret-abcdef',
};
const rzp = fakeRazorpay(KEYS);
const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const hook = (w: { body: string; headers: Record<string, string> }, school = TEST_SCHOOL) =>
  t.app.inject({
    method: 'POST',
    url: `/api/v1/fees/online/webhooks/razorpay/${school}`,
    headers: w.headers,
    payload: w.body,
  });
const setFlag = async (key: string, enabled: boolean) => {
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key } },
    data: { enabled },
  });
  await t.ctx.registry.reload();
};
const childFees = async (token = parent) =>
  (await api('GET', `/fees/children/${studentId}`, token)).json();
const start = (upToDueId: string, key = randomUUID(), token = parent) =>
  api('POST', `/fees/children/${studentId}/online-orders`, token, {
    upToDueId,
    idempotencyKey: key,
  });
const confirm = (orderId: string, body: object) =>
  api('POST', `/fees/children/${studentId}/online-orders/${orderId}/confirm`, parent, body);

async function parentLogin(phone: string) {
  await t.db.otpChallenge.deleteMany();
  smsOutbox.length = 0;
  await api('POST', '/auth/otp/request', undefined, { phone });
  const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
  const v = await api('POST', '/auth/otp/verify', undefined, { phone, code });
  expect(v.statusCode, v.body).toBe(200);
  return v.json().accessToken as string;
}

beforeAll(async () => {
  vi.stubGlobal('fetch', rzp.fetch);
  t = await createTestApp();
  for (const m of ['academics', 'students', 'fees']) await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;

  const startDay = addDays(TODAY, -60);
  const y = Number(startDay.slice(0, 4));
  yearId = (
    await api('POST', '/academic-years', admin, {
      label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
      startDate: startDay,
      endDate: addDays(startDay, 364),
      makeCurrent: true,
    })
  ).json().id;
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '4', sections: ['A'] }],
  });
  const cls = (await api('GET', '/academics/classes', admin)).json().data[0];
  const ids: string[] = [];
  for (const [name, phone] of [
    ['Ira', '9876501111'],
    ['Om', '9876502222'],
  ] as const) {
    const res = await api('POST', '/students', admin, {
      admittedOn: '2020-04-01',
      student: { firstName: name, gender: 'female', dob: '2016-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone, relation: 'mother' }],
      enrollment: { sectionId: cls.sections[0].id, rollNo: ids.length + 1 },
    });
    expect(res.statusCode, res.body).toBe(201);
    ids.push(res.json().id);
    const g = res.json().guardians[0].id;
    expect((await api('POST', `/students/guardians/${g}/access`, admin)).statusCode).toBe(200);
  }
  studentId = ids[0]!;
  parent = await parentLogin('9876501111');
  otherParent = await parentLogin('9876502222');

  const tuition = (
    await api('POST', '/fees/heads', acc, { name: 'Tuition fee', frequency: 'half_yearly' })
  ).json().id;
  await api('PUT', `/fees/structures/${cls.id}`, acc, {
    items: [{ headId: tuition, amountPaise: 600_000 }],
  });
  const mk = async (name: string, dueOn: string) =>
    (await api('POST', '/fees/installments', acc, { yearId, name, dueOn })).json().id as string;
  const i1 = await mk('Q1', addDays(startDay, 10));
  const i2 = await mk('Q2', addDays(TODAY, 20));
  await api('PUT', `/fees/plan/${tuition}`, acc, {
    yearId,
    installments: [
      { installmentId: i1, periods: 1 },
      { installmentId: i2, periods: 1 },
    ],
  });
  for (const id of [i1, i2]) {
    const r = await api('POST', `/fees/installments/${id}/raise`, acc);
    expect(r.statusCode, r.body).toBe(200);
  }
  const d = await t.db.feeDue.findMany({
    where: { studentId },
    orderBy: { installment: { dueOn: 'asc' } },
  });
  dues = { t1: d[0]!.id, t2: d[1]!.id };
  await setFlag('fees.parent_view', true);
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await setFlag('fees.online_payments', false);
  await setFlag('fees.parent_view', false);
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees online: gateway settings', () => {
  it('only the principal sets the gateway; key ids are checked', async () => {
    const body = { provider: 'razorpay', ...KEYS, onlineFee: null };
    expect((await api('PUT', '/fees/online/settings', acc, body)).statusCode).toBe(403);
    expect(
      (await api('PUT', '/fees/online/settings', principal, { ...body, keyId: 'abc' })).statusCode,
    ).toBe(400);
  });

  it('secrets are sealed at rest, never sent back and never audited', async () => {
    const res = await api('PUT', '/fees/online/settings', principal, {
      provider: 'razorpay',
      ...KEYS,
      onlineFee: { kind: 'percent', basisPoints: 150 },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      provider: 'razorpay',
      keyId: KEYS.keyId,
      hasKeySecret: true,
      hasWebhookSecret: true,
      testMode: true,
      ready: true,
      webhookPath: `/api/v1/fees/online/webhooks/razorpay/${TEST_SCHOOL}`,
    });
    expect(res.body).not.toContain(KEYS.keySecret);
    const row = await t.db.feeGatewayAccount.findFirstOrThrow();
    expect(row.keySecretEnc).not.toContain(KEYS.keySecret);
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'fees.gateway.update' },
      orderBy: { at: 'desc' },
    });
    expect(JSON.stringify(audit)).not.toContain(KEYS.keySecret);
    expect(JSON.stringify(audit)).not.toContain(KEYS.webhookSecret);

    // Blank secrets keep the saved ones.
    const again = await api('PUT', '/fees/online/settings', principal, {
      provider: 'razorpay',
      keyId: KEYS.keyId,
      keySecret: '',
      onlineFee: { kind: 'percent', basisPoints: 150 },
    });
    expect(again.json().ready).toBe(true);
    expect((await api('POST', '/fees/online/settings/check', principal)).json()).toEqual({
      ok: true,
      message: 'The keys work.',
    });
  });
});

describe('fees online: parents pay', () => {
  it('nothing is offered while fees.online_payments is off', async () => {
    expect((await childFees()).online).toBeNull();
    expect((await start(dues.t1)).statusCode).toBe(403);
  });

  it('offers whole installments, oldest first, with the convenience fee', async () => {
    await setFlag('fees.online_payments', true);
    const online = (await childFees()).online;
    expect(online.provider).toBe('razorpay');
    expect(online.options).toEqual([
      {
        dueId: dues.t1,
        installments: ['Q1'],
        dueNow: true,
        duesPaise: 600_000,
        feePaise: 9_000,
        totalPaise: 609_000,
      },
      {
        dueId: dues.t2,
        installments: ['Q1', 'Q2'],
        dueNow: false,
        duesPaise: 1_200_000,
        feePaise: 18_000,
        totalPaise: 1_218_000,
      },
    ]);
    // Another family's parent can't pay for this child.
    expect((await start(dues.t1, randomUUID(), otherParent)).statusCode).toBe(404);
  });

  it('starts one gateway order per attempt for the exact total', async () => {
    const key = randomUUID();
    const res = await start(dues.t1, key);
    expect(res.statusCode, res.body).toBe(201);
    const c = res.json();
    expect(c).toMatchObject({ duesPaise: 600_000, feePaise: 9_000, totalPaise: 609_000 });
    expect(c.checkout).toMatchObject({ keyId: KEYS.keyId, amountPaise: 609_000, currency: 'INR' });
    expect(rzp.orders.get(c.checkout.providerOrderId)?.amount).toBe(609_000);
    const replay = (await start(dues.t1, key)).json();
    expect(replay.orderId).toBe(c.orderId);
    expect(rzp.orders.size).toBe(1);
  });

  it('a forged checkout callback is refused; a real one issues the receipt once', async () => {
    const order = await t.db.feeOnlineOrder.findFirstOrThrow();
    const paid = rzp.pay(order.providerOrderId);
    const bad = await confirm(order.id, {
      providerPaymentId: paid.paymentId,
      signature: 'f'.repeat(64),
    });
    expect(bad.statusCode).toBe(400);

    const ok = await confirm(order.id, {
      providerPaymentId: paid.paymentId,
      signature: paid.signature,
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().status).toBe('paid');
    expect(ok.json().receipt.receiptNo).toMatch(/\/0+1$/);
    const again = await confirm(order.id, {
      providerPaymentId: paid.paymentId,
      signature: paid.signature,
    });
    expect(again.json().receipt).toEqual(ok.json().receipt);

    // The same capture by webhook changes nothing.
    const w = rzp.webhook('payment.captured', { payment: rzp.payments.get(paid.paymentId)! });
    expect((await hook(w)).statusCode).toBe(200);
    expect((await hook(w)).statusCode).toBe(200);
    expect(await t.db.feePayment.count({ where: { studentId } })).toBe(1);
    expect(await t.db.feeGatewayEvent.count()).toBe(1);

    const p = await t.db.feePayment.findFirstOrThrow({ where: { studentId } });
    expect(p).toMatchObject({
      mode: 'online',
      amountPaise: 600_000,
      feePaise: 9_000,
      gateway: 'razorpay',
      gatewayMethod: 'upi',
      reference: paid.paymentId,
      collectedBy: null,
      status: 'paid',
    });
    const f = await childFees();
    expect(f.installments[0].outstandingPaise).toBe(0);
    expect(f.online.options).toHaveLength(1);
    // Scoped to this parent: other test files leave their own notifications behind.
    const n = await t.db.notification.findFirst({
      where: { type: 'fees.paid_online', userId: order.userId! },
    });
    expect(n?.link).toBe(`/family/receipts/${studentId}/${p.id}`);
    const receipt = (await api('GET', `/fees/payments/${p.id}/receipt`, acc)).json();
    expect(receipt).toMatchObject({ mode: 'online', feePaise: 9_000, gateway: 'razorpay' });
  });

  it('a webhook alone completes a payment; bad signatures and unknown schools are refused', async () => {
    const c = (await start(dues.t2)).json();
    const paid = rzp.pay(c.checkout.providerOrderId, { method: 'card' });
    const w = rzp.webhook('order.paid', { payment: rzp.payments.get(paid.paymentId)! });
    expect((await hook({ ...w, body: w.body.replace('card', 'upi') })).statusCode).toBe(401);
    // An unknown school has no modules on: refused before anything is stored.
    expect((await hook(w, 'no-such-school')).statusCode).toBe(403);
    expect((await hook(w)).statusCode).toBe(200);
    const o = await t.db.feeOnlineOrder.findUniqueOrThrow({ where: { id: c.orderId } });
    expect(o.status).toBe('paid');
    expect((await childFees()).online.options).toEqual([]);
  });

  it('a failed payment marks the order; an amount that differs is not counted', async () => {
    // Nothing is owed now; raise nothing more, so test with orders made directly.
    const base = {
      studentId,
      academicYearId: yearId,
      userId: (await t.db.feeOnlineOrder.findFirstOrThrow()).userId,
      provider: 'razorpay',
      installments: ['Q2'],
      duesPaise: 1_000,
      feePaise: 0,
      totalPaise: 1_000,
    };
    const mk = async () => {
      const id = `order_test${Math.random().toString(16).slice(2, 10)}`;
      rzp.orders.set(id, { id, amount: 1_000, notes: {} });
      return t.db.feeOnlineOrder.create({
        data: { ...base, schoolId: t.schoolId, idempotencyKey: randomUUID(), providerOrderId: id },
      });
    };
    const a = await mk();
    const failed = rzp.webhook('payment.failed', {
      payment: {
        id: 'pay_x1',
        order_id: a.providerOrderId,
        amount: 1_000,
        status: 'failed',
        error_description: 'Bank declined',
      },
    });
    expect((await hook(failed)).statusCode).toBe(200);
    expect(await t.db.feeOnlineOrder.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({
      status: 'failed',
      failureReason: 'Bank declined',
    });

    const b = await mk();
    const odd = rzp.webhook('payment.captured', {
      payment: {
        id: 'pay_x2',
        order_id: b.providerOrderId,
        amount: 999,
        status: 'captured',
        method: 'upi',
      },
    });
    expect((await hook(odd)).statusCode).toBe(200);
    expect((await t.db.feeOnlineOrder.findUniqueOrThrow({ where: { id: b.id } })).status).toBe(
      'mismatch',
    );
    expect(await t.db.feePayment.count({ where: { studentId } })).toBe(2);

    const list = (await api('GET', '/fees/online/orders', acc)).json().data;
    expect(list.map((o: { status: string }) => o.status).sort()).toEqual([
      'failed',
      'mismatch',
      'paid',
      'paid',
    ]);
  });
});

describe('fees online: cancel and refund', () => {
  it('cancelling an online receipt refunds what the parent paid, through the gateway', async () => {
    const p = await t.db.feePayment.findFirstOrThrow({
      where: { studentId, gatewayMethod: 'upi', status: 'paid' },
    });
    rzp.state.refuseRefunds = true;
    const res = await api('POST', `/fees/payments/${p.id}/cancel`, principal, {
      reason: 'Paid twice by mistake',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().status).toBe('cancelled');
    expect(res.json().refund).toMatchObject({
      amountPaise: 609_000,
      status: 'failed',
      failureReason: 'Refund amount exceeds the balance',
    });

    rzp.state.refuseRefunds = false;
    expect((await api('POST', `/fees/payments/${p.id}/refund`, acc)).statusCode).toBe(403);
    const retry = await api('POST', `/fees/payments/${p.id}/refund`, principal);
    expect(retry.json().refund).toMatchObject({ status: 'pending', failureReason: null });
    expect(rzp.refunds.at(-1)).toMatchObject({ payment_id: p.reference, amount: 609_000 });

    const r = rzp.refunds.at(-1)!;
    expect(
      (await hook(rzp.webhook('refund.processed', { refund: { ...r, status: 'processed' } })))
        .statusCode,
    ).toBe(200);
    const after = (await api('GET', `/fees/payments/${p.id}`, acc)).json();
    expect(after.refund.status).toBe('processed');
    // The installment is owed again.
    expect((await childFees()).installments[0].outstandingPaise).toBe(600_000);
  });

  it('the counter cannot record an online payment; reports list it under Online', async () => {
    const res = await api('POST', '/fees/payments', acc, {
      studentId,
      yearId,
      amountPaise: 100,
      mode: 'online',
      idempotencyKey: randomUUID(),
    });
    expect(res.statusCode).toBe(400);
    const rep = (
      await api('GET', `/fees/reports/collection?from=${TODAY}&to=${TODAY}`, principal)
    ).json();
    expect(rep.byCollector.map((c: { label: string }) => c.label)).toContain('Online');
  });
});
