import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { todayIst } from '@usms/shared';
import { smsOutbox } from '../src/modules/core-auth/index.js';
import { fakeCashfree, fakePhonepe, gatewayFetch } from './fakes/cashfree-phonepe.js';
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

/** Fees slice 18: online payments through Cashfree and PhonePe PG (docs/modules/fees.md §13). */
let t: TestApp;
let admin: string;
let principal: string;
let acc: string;
let parent: string;
let otherParent: string;
let yearId: string;
let studentId: string;
let dues: { t1: string; t2: string };

// Made-up values with no entropy, so secret scanners don't take them for real keys.
const HOOK_PASSWORD = 'p'.repeat(16);
const CF = { keyId: 'TEST10123cashfree', keySecret: 'c'.repeat(24) };
const PP = {
  keyId: 'TESTPPCLIENT01',
  keySecret: 'q'.repeat(24),
  webhookSecret: `schoolhook:${HOOK_PASSWORD}`,
};
const cf = fakeCashfree(CF);
const pp = fakePhonepe(PP);
const WEB = 'http://localhost:5173';
const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { ...(token ? bearer(token) : {}), origin: WEB },
    payload,
  });
const hook = (provider: string, w: { body: string; headers: Record<string, string> }) =>
  t.app.inject({
    method: 'POST',
    url: `/api/v1/fees/online/webhooks/${provider}/${TEST_SCHOOL}`,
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
const confirm = (orderId: string, body: object = {}) =>
  api('POST', `/fees/children/${studentId}/online-orders/${orderId}/confirm`, parent, body);
/** Cancel a receipt (principal) and let the gateway refund it. */
const cancel = (paymentId: string) =>
  api('POST', `/fees/payments/${paymentId}/cancel`, principal, { reason: 'Paid twice by mistake' });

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
  vi.stubGlobal('fetch', gatewayFetch(cf, pp));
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
    ['Ira', '9876531111'],
    ['Om', '9876532222'],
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
  parent = await parentLogin('9876531111');
  otherParent = await parentLogin('9876532222');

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

/** The page the Android app opens in the phone's browser (ADR-031): no sign-in at all. */
const link = (what: 'open' | 'confirm', token: string, school = TEST_SCHOOL) =>
  t.app.inject({
    method: 'POST',
    url: `/api/v1/fees/online/pay/${school}/${what}`,
    payload: { token },
  });

describe('fees online: Cashfree', () => {
  it('settings: app id + secret, sandbox; no webhook secret needed; keys checked', async () => {
    const bad = await api('PUT', '/fees/online/settings', principal, {
      provider: 'cashfree',
      keyId: 'has spaces',
      keySecret: CF.keySecret,
      onlineFee: null,
    });
    expect(bad.statusCode).toBe(400);
    const res = await api('PUT', '/fees/online/settings', principal, {
      provider: 'cashfree',
      ...CF,
      sandbox: true,
      onlineFee: null,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      provider: 'cashfree',
      keyId: CF.keyId,
      hasKeySecret: true,
      hasWebhookSecret: false,
      testMode: true,
      ready: true,
      webhookPath: `/api/v1/fees/online/webhooks/cashfree/${TEST_SCHOOL}`,
    });
    expect(res.body).not.toContain(CF.keySecret);
    expect((await api('POST', '/fees/online/settings/check', principal)).json()).toEqual({
      ok: true,
      message: 'The keys work.',
    });
    await setFlag('fees.online_payments', true);
    expect((await childFees()).online.provider).toBe('cashfree');
  });

  it('start: our id is the order id, the session goes to the browser, the return URL is the web app', async () => {
    const key = randomUUID();
    const res = await start(dues.t1, key);
    expect(res.statusCode, res.body).toBe(201);
    const c = res.json();
    const ref = `fee_${key.replace(/-/g, '')}`;
    expect(c.checkout).toMatchObject({
      providerOrderId: ref,
      token: `session_${ref}`,
      sandbox: true,
      amountPaise: 600_000,
    });
    const sent = cf.orders.get(ref)!.body as {
      order_amount: number;
      customer_details: { customer_phone: string };
      order_meta: { return_url: string };
    };
    expect(sent.order_amount).toBe(6000);
    expect(sent.customer_details.customer_phone).toBe('9876531111');
    expect(sent.order_meta.return_url).toBe(`${WEB}/family?paid=${ref}`);
    // A replay gives the same session, no second order.
    expect((await start(dues.t1, key)).json().checkout.token).toBe(c.checkout.token);
    expect(cf.orders.size).toBe(1);
    expect((await start(dues.t1, randomUUID(), otherParent)).statusCode).toBe(404);
  });

  it('the app’s link opens one payment, once, in time, without the child’s name', async () => {
    const before = (await t.db.feeOnlineOrder.findMany()).map((o) => o.id);
    const key = randomUUID();
    const fromApp = (k = key, token = parent) =>
      t.app.inject({
        method: 'POST',
        url: `/api/v1/fees/children/${studentId}/online-orders`,
        // The app's own address: it exists only inside the app, so no bank may be sent there.
        headers: { ...bearer(token), origin: 'https://localhost', host: 'school.test' },
        payload: { upToDueId: dues.t2, idempotencyKey: k, browser: true },
      });
    const res = await fromApp();
    expect(res.statusCode, res.body).toBe(201);
    const path = res.json().payPath as string;
    expect(path).toMatch(new RegExp(`^/pay/${TEST_SCHOOL}#[\\w-]{43}$`));
    const ref = res.json().checkout.providerOrderId as string;
    const back = (cf.orders.get(ref)!.body as { order_meta: { return_url: string } }).order_meta;
    expect(back.return_url).toBe(`http://school.test/pay/${TEST_SCHOOL}?back=1`);
    // Only a hash is stored, and the website never gets a link.
    const token = path.split('#')[1]!;
    const row = await t.db.feeOnlineOrder.findFirstOrThrow({ where: { idempotencyKey: key } });
    expect(JSON.stringify(row)).not.toContain(token);
    expect((await start(dues.t1, randomUUID())).json().payPath).toBeNull();

    // A new link for the same order ends the old one; not before it is opened can it confirm.
    const again = (await fromApp()).json();
    expect(again.orderId).toBe(res.json().orderId);
    const now = again.payPath.split('#')[1] as string;
    expect((await link('open', token)).statusCode).toBe(404);
    expect((await link('confirm', now)).statusCode).toBe(404);
    expect((await link('open', now, 'another-school')).statusCode).toBe(404);

    const both = await Promise.all([link('open', now), link('open', now)]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 404]);
    const open = both.find((r) => r.statusCode === 200)!;
    expect(open.json()).toMatchObject({
      provider: 'cashfree',
      checkout: { providerOrderId: ref, description: 'School fees' },
    });
    expect(open.body).not.toMatch(/Ira|Q1|Q2/);
    expect((await link('open', now)).statusCode).toBe(404);
    expect((await link('confirm', now)).json()).toEqual({ status: 'created' });

    // Too late to open.
    const late = (await fromApp(randomUUID())).json();
    await t.db.feeOnlineOrder.update({
      where: { id: late.orderId },
      data: { payLinkUntil: new Date(Date.now() - 1000) },
    });
    expect((await link('open', late.payPath.split('#')[1])).statusCode).toBe(404);
    await t.db.feeOnlineOrder.deleteMany({ where: { id: { notIn: before } } });
  });

  it('confirm asks Cashfree: nothing yet → still open; a dropped try then a success → one receipt', async () => {
    const o = await t.db.feeOnlineOrder.findFirstOrThrow({ where: { provider: 'cashfree' } });
    expect((await confirm(o.id)).json().status).toBe('created');
    cf.pay(o.providerOrderId, { status: 'USER_DROPPED' });
    expect((await confirm(o.id)).json().status).toBe('failed');
    const paid = cf.pay(o.providerOrderId, { group: 'credit_card' });
    const ok = await confirm(o.id);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().status).toBe('paid');
    expect((await confirm(o.id)).json().receipt).toEqual(ok.json().receipt);
    const p = await t.db.feePayment.findFirstOrThrow({ where: { studentId } });
    expect(p).toMatchObject({
      mode: 'online',
      amountPaise: 600_000,
      gateway: 'cashfree',
      gatewayMethod: 'card',
      reference: String(paid.cf_payment_id),
    });
    // The success webhook for the same payment changes nothing.
    const w = cf.webhook('PAYMENT_SUCCESS_WEBHOOK', {
      order: { order_id: o.providerOrderId },
      payment: { ...paid },
      customer_details: { customer_phone: '9876531111' },
    });
    expect((await hook('cashfree', w)).statusCode).toBe(200);
    expect(await t.db.feePayment.count({ where: { studentId } })).toBe(1);
    const stored = await t.db.feeGatewayEvent.findFirstOrThrow({ where: { provider: 'cashfree' } });
    expect(JSON.stringify(stored.payload)).not.toContain('9876531111');
  });

  it('a signed webhook alone completes a payment; forged and stale ones are refused', async () => {
    const c = (await start(dues.t2)).json();
    const paid = cf.pay(c.checkout.providerOrderId);
    const w = cf.webhook('PAYMENT_SUCCESS_WEBHOOK', {
      order: { order_id: c.checkout.providerOrderId },
      payment: paid,
    });
    expect((await hook('cashfree', { ...w, body: w.body.replace('upi', 'card') })).statusCode).toBe(
      401,
    );
    const stale = cf.webhook(
      'PAYMENT_SUCCESS_WEBHOOK',
      { order: { order_id: c.checkout.providerOrderId }, payment: paid },
      String(Date.now() - 60 * 60_000),
    );
    expect((await hook('cashfree', stale)).statusCode).toBe(401);
    // The account is Cashfree: a PhonePe webhook path is unknown.
    expect((await hook('phonepe', w)).statusCode).toBe(404);
    expect((await hook('cashfree', w)).statusCode).toBe(200);
    expect((await t.db.feeOnlineOrder.findUniqueOrThrow({ where: { id: c.orderId } })).status).toBe(
      'paid',
    );
  });

  it('cancelling refunds through Cashfree by order; the refund webhook settles it', async () => {
    const p = await t.db.feePayment.findFirstOrThrow({
      where: { studentId, gateway: 'cashfree', gatewayMethod: 'upi', status: 'paid' },
    });
    const order = await t.db.feeOnlineOrder.findUniqueOrThrow({ where: { paymentId: p.id } });
    const res = await cancel(p.id);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().refund).toMatchObject({ amountPaise: 600_000, status: 'pending' });
    const r = cf.refunds.at(-1)!;
    expect(r).toMatchObject({ orderId: order.providerOrderId, refund_amount: 6000 });
    expect(r.refund_id).toMatch(/^rf_[0-9a-f]{32}$/);
    const w = cf.webhook('REFUND_STATUS_WEBHOOK', {
      refund: {
        cf_refund_id: r.cf_refund_id,
        cf_payment_id: p.reference,
        refund_status: 'SUCCESS',
      },
    });
    expect((await hook('cashfree', w)).statusCode).toBe(200);
    expect((await api('GET', `/fees/payments/${p.id}`, acc)).json().refund.status).toBe(
      'processed',
    );
  });
});

describe('fees online: PhonePe PG', () => {
  it('settings: client id, version, secret and the webhook username:password', async () => {
    const base = {
      provider: 'phonepe',
      keyId: PP.keyId,
      keySecret: PP.keySecret,
      sandbox: true,
      onlineFee: null,
    };
    const noVersion = await api('PUT', '/fees/online/settings', principal, {
      ...base,
      webhookSecret: PP.webhookSecret,
    });
    expect(noVersion.statusCode).toBe(400);
    expect(noVersion.body).toContain('clientVersion');
    const badHook = await api('PUT', '/fees/online/settings', principal, {
      ...base,
      clientVersion: 1,
      webhookSecret: 'no-colon',
    });
    expect(badHook.statusCode).toBe(400);
    const res = await api('PUT', '/fees/online/settings', principal, {
      ...base,
      clientVersion: 1,
      webhookSecret: PP.webhookSecret,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      provider: 'phonepe',
      clientVersion: 1,
      testMode: true,
      ready: true,
      hasWebhookSecret: true,
    });
    expect(res.body).not.toContain(HOOK_PASSWORD);
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'fees.gateway.update' },
      orderBy: { at: 'desc' },
    });
    expect(JSON.stringify(audit)).not.toContain(PP.keySecret);
    expect(JSON.stringify(audit)).not.toContain(HOOK_PASSWORD);
    expect((await api('POST', '/fees/online/settings/check', principal)).json().ok).toBe(true);
  });

  it('an order started on Cashfree cannot be confirmed after the switch', async () => {
    const any = await t.db.feeOnlineOrder.findFirstOrThrow({ where: { provider: 'cashfree' } });
    const old = await t.db.feeOnlineOrder.create({
      data: {
        schoolId: t.schoolId,
        studentId,
        academicYearId: yearId,
        userId: any.userId,
        idempotencyKey: randomUUID(),
        provider: 'cashfree',
        providerOrderId: `fee_${randomUUID().replace(/-/g, '')}`,
        installments: ['Q2'],
        duesPaise: 600_000,
        feePaise: 0,
        totalPaise: 600_000,
      },
    });
    expect((await confirm(old.id)).statusCode).toBe(409);
    await t.db.feeOnlineOrder.delete({ where: { id: old.id } });
  });

  it('start returns the PhonePe pay page; confirm reads the order status; one receipt', async () => {
    const res = await start(dues.t2);
    expect(res.statusCode, res.body).toBe(201);
    const c = res.json();
    expect(c.checkout.token).toBe(
      `https://mercury-uat.phonepe.com/transact/${c.checkout.providerOrderId}`,
    );
    expect(pp.orders.get(c.checkout.providerOrderId)?.amount).toBe(600_000);
    expect((await confirm(c.orderId)).json().status).toBe('created');
    // The same payment through the app's link: paid on the page, no receipt shown there.
    const key = (await t.db.feeOnlineOrder.findUniqueOrThrow({ where: { id: c.orderId } }))
      .idempotencyKey;
    const app = await api('POST', `/fees/children/${studentId}/online-orders`, parent, {
      upToDueId: dues.t2,
      idempotencyKey: key,
      browser: true,
    });
    const secret = app.json().payPath.split('#')[1] as string;
    expect((await link('open', secret)).statusCode).toBe(200);
    const paid = pp.pay(c.checkout.providerOrderId);
    expect((await link('confirm', secret)).json()).toEqual({ status: 'paid' });
    expect((await link('confirm', secret)).json()).toEqual({ status: 'paid' });
    const ok = await confirm(c.orderId);
    expect(ok.json().status, ok.body).toBe('paid');
    const p = await t.db.feePayment.findFirstOrThrow({
      where: { studentId, gateway: 'phonepe' },
    });
    expect(p).toMatchObject({
      amountPaise: 600_000,
      gatewayMethod: 'upi',
      reference: paid.transactionId,
    });

    // The completed webhook for it is accepted once and changes nothing; a wrong password is refused.
    const w = pp.webhook('checkout.order.completed', {
      orderId: 'OMO1',
      merchantOrderId: c.checkout.providerOrderId,
      state: 'COMPLETED',
      amount: 600_000,
      paymentDetails: [{ ...paid, instrument: { maskedAccountNumber: 'XX9876' } }],
    });
    expect(
      (await hook('phonepe', { ...w, headers: { ...w.headers, authorization: 'x'.repeat(64) } }))
        .statusCode,
    ).toBe(401);
    expect((await hook('phonepe', w)).statusCode).toBe(200);
    expect((await hook('phonepe', w)).statusCode).toBe(200);
    expect(await t.db.feePayment.count({ where: { studentId, gateway: 'phonepe' } })).toBe(1);
    const ev = await t.db.feeGatewayEvent.findFirstOrThrow({ where: { provider: 'phonepe' } });
    expect(JSON.stringify(ev.payload)).not.toContain('XX9876');
  });

  it('cancelling refunds against our merchant order id; pg.refund.completed settles it', async () => {
    const p = await t.db.feePayment.findFirstOrThrow({
      where: { studentId, gateway: 'phonepe', status: 'paid' },
    });
    const order = await t.db.feeOnlineOrder.findUniqueOrThrow({ where: { paymentId: p.id } });
    const res = await cancel(p.id);
    expect(res.statusCode, res.body).toBe(200);
    const r = pp.refunds.at(-1)!;
    expect(r).toMatchObject({ originalMerchantOrderId: order.providerOrderId, amount: 600_000 });
    const w = pp.webhook('pg.refund.completed', {
      merchantRefundId: r.merchantRefundId,
      originalMerchantOrderId: order.providerOrderId,
      refundId: r.refundId,
      state: 'COMPLETED',
      amount: 600_000,
    });
    expect((await hook('phonepe', w)).statusCode).toBe(200);
    expect((await api('GET', `/fees/payments/${p.id}`, acc)).json().refund.status).toBe(
      'processed',
    );
  });
});
