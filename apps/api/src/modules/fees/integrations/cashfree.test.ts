import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { cashfree } from './cashfree.js';

const keys = { keyId: 'TEST123abc', keySecret: 'cf-secret', sandbox: true };
const NOW = 1_765_000_000_000;
const sign = (ts: string, body: string) =>
  createHmac('sha256', keys.keySecret)
    .update(ts + body)
    .digest('base64');

function recorder(reply: (url: string, init: RequestInit) => [number, unknown]) {
  const calls: Array<{ url: string; init: RequestInit; body: unknown }> = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init: init!, body: init?.body ? JSON.parse(String(init.body)) : null });
    const [status, body] = reply(url, init!);
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

describe('Cashfree adapter', () => {
  it('creates an order in rupees with our id, the payer and the return URL (sandbox host)', async () => {
    const r = recorder(() => [200, { order_id: 'fee_abc', payment_session_id: 'session_1' }]);
    const gw = cashfree(keys, r.fetchImpl);
    const o = await gw.createOrder({
      amountPaise: 609_050,
      ref: 'fee_abc',
      notes: { studentId: 's1' },
      customer: { id: 'user-1', phone: '+91 98765 01111', name: 'Parent of Ira' },
      returnUrl: 'https://app.test/family?paid=fee_abc',
      notifyUrl: 'https://api.test/api/v1/fees/online/webhooks/cashfree/demo',
    });
    expect(o).toEqual({ orderId: 'fee_abc', checkoutToken: 'session_1' });
    const c = r.calls[0]!;
    expect(c.url).toBe('https://sandbox.cashfree.com/pg/orders');
    const h = new Headers(c.init.headers);
    expect(h.get('x-client-id')).toBe('TEST123abc');
    expect(h.get('x-client-secret')).toBe('cf-secret');
    expect(h.get('x-api-version')).toBeTruthy();
    expect(c.body).toMatchObject({
      order_id: 'fee_abc',
      order_amount: 6090.5,
      order_currency: 'INR',
      customer_details: { customer_id: 'user-1', customer_phone: '9876501111' },
      order_meta: {
        return_url: 'https://app.test/family?paid=fee_abc',
        notify_url: 'https://api.test/api/v1/fees/online/webhooks/cashfree/demo',
      },
    });
  });

  it('needs a payer phone; live keys use the live host', async () => {
    const r = recorder(() => [200, {}]);
    const live = cashfree({ ...keys, sandbox: false }, r.fetchImpl);
    await expect(
      live.createOrder({
        amountPaise: 100,
        ref: 'x_1',
        notes: {},
        customer: { id: 'u', phone: null, name: null },
        returnUrl: 'https://app.test',
        notifyUrl: null,
      }),
    ).rejects.toThrow(/mobile number/);
    await live.checkKeys().catch(() => undefined);
    expect(r.calls[0]!.url).toMatch(/^https:\/\/api\.cashfree\.com\/pg\//);
  });

  it("finds the order's successful payment, maps status, amount and method", async () => {
    const r = recorder(() => [
      200,
      [
        {
          cf_payment_id: 11,
          payment_status: 'FAILED',
          payment_amount: 10,
          payment_group: 'upi',
          payment_message: 'Declined',
          payment_time: '2026-12-04T10:00:00+05:30',
        },
        {
          cf_payment_id: 12,
          payment_status: 'SUCCESS',
          payment_amount: 6090.5,
          payment_group: 'credit_card',
          payment_time: '2026-12-04T10:05:00+05:30',
        },
      ],
    ]);
    const p = await cashfree(keys, r.fetchImpl).orderPayment('fee_abc');
    expect(r.calls[0]!.url).toBe('https://sandbox.cashfree.com/pg/orders/fee_abc/payments');
    expect(p).toEqual({
      id: '12',
      orderId: 'fee_abc',
      status: 'captured',
      amountPaise: 609_050,
      method: 'card',
      error: null,
    });
    const none = recorder(() => [200, []]);
    expect(await cashfree(keys, none.fetchImpl).orderPayment('fee_x')).toBeNull();
  });

  it('refunds by order with our refund id and maps the status', async () => {
    const r = recorder(() => [200, { cf_refund_id: 'cfr_1', refund_status: 'PENDING' }]);
    const out = await cashfree(keys, r.fetchImpl).refund({
      paymentId: '12',
      orderId: 'fee_abc',
      amountPaise: 609_050,
      ref: 'rf_0193abcd',
      notes: { receipt: 'R-2026-0001' },
    });
    expect(out).toEqual({ refundId: 'cfr_1', status: 'pending' });
    expect(r.calls[0]!.url).toBe('https://sandbox.cashfree.com/pg/orders/fee_abc/refunds');
    expect(r.calls[0]!.body).toMatchObject({ refund_amount: 6090.5, refund_id: 'rf_0193abcd' });
  });

  it('checks keys: 404 for a missing order means the keys work, 401 does not', async () => {
    const ok = recorder(() => [404, { message: 'order not found', code: 'order_not_found' }]);
    await expect(cashfree(keys, ok.fetchImpl).checkKeys()).resolves.toBeUndefined();
    const bad = recorder(() => [401, { message: 'authentication Failed' }]);
    await expect(cashfree(keys, bad.fetchImpl).checkKeys()).rejects.toThrow(/refused the keys/);
  });

  it('verifies webhook signatures (timestamp + body), refuses stale or forged ones, strips the payer', () => {
    const gw = cashfree(keys, recorder(() => [200, {}]).fetchImpl, () => NOW);
    const body = JSON.stringify({
      type: 'PAYMENT_SUCCESS_WEBHOOK',
      event_time: '2026-12-04T10:05:00+05:30',
      data: {
        order: { order_id: 'fee_abc', order_amount: 6090.5 },
        payment: {
          cf_payment_id: 12,
          payment_status: 'SUCCESS',
          payment_amount: 6090.5,
          payment_group: 'upi',
        },
        customer_details: { customer_phone: '9876501111', customer_email: 'p@example.com' },
      },
    });
    const ts = String(NOW);
    const ok = gw.parseWebhook(body, {
      'x-webhook-signature': sign(ts, body),
      'x-webhook-timestamp': ts,
    });
    expect(ok?.event).toEqual({
      kind: 'captured',
      orderId: 'fee_abc',
      paymentId: '12',
      amountPaise: 609_050,
      method: 'upi',
    });
    expect(JSON.stringify(ok?.payload)).not.toContain('9876501111');
    expect(
      gw.parseWebhook(body, { 'x-webhook-signature': 'nope', 'x-webhook-timestamp': ts }),
    ).toBeNull();
    expect(gw.parseWebhook(body, {})).toBeNull();
    const old = String(NOW - 60 * 60_000);
    expect(
      gw.parseWebhook(body, { 'x-webhook-signature': sign(old, body), 'x-webhook-timestamp': old }),
    ).toBeNull();
  });

  it('reads failed, dropped and refund webhooks', () => {
    const gw = cashfree(keys, recorder(() => [200, {}]).fetchImpl, () => NOW);
    const ts = String(NOW);
    const parse = (o: object) => {
      const b = JSON.stringify(o);
      return gw.parseWebhook(b, { 'x-webhook-signature': sign(ts, b), 'x-webhook-timestamp': ts })!
        .event;
    };
    expect(
      parse({
        type: 'PAYMENT_USER_DROPPED_WEBHOOK',
        data: {
          order: { order_id: 'fee_abc' },
          payment: { cf_payment_id: 13, payment_status: 'USER_DROPPED', payment_amount: 1 },
        },
      }),
    ).toMatchObject({ kind: 'failed', orderId: 'fee_abc', paymentId: '13' });
    expect(
      parse({
        type: 'REFUND_STATUS_WEBHOOK',
        data: { refund: { cf_refund_id: 'cfr_1', cf_payment_id: 12, refund_status: 'SUCCESS' } },
      }),
    ).toEqual({
      kind: 'refund',
      paymentId: '12',
      refundId: 'cfr_1',
      status: 'processed',
      reason: null,
    });
  });
});
