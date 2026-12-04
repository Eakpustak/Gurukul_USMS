import { createHash, createHmac, randomBytes } from 'node:crypto';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const rid = (p: string) => `${p}${randomBytes(6).toString('hex')}`;

/**
 * A stand-in for Cashfree's PG API (orders, payments, refunds) behind `fetch`, so the real
 * adapter runs in tests.
 */
export function fakeCashfree(keys: { keyId: string; keySecret: string }) {
  const orders = new Map<string, { order_id: string; order_amount: number; body: unknown }>();
  const payments = new Map<
    string,
    Array<{
      cf_payment_id: number;
      payment_status: string;
      payment_amount: number;
      payment_group: string;
      payment_time: string;
    }>
  >();
  const refunds: Array<{
    orderId: string;
    refund_id: string;
    refund_amount: number;
    cf_refund_id: string;
  }> = [];
  let next = 1000;

  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/pg/, '');
    const method = init?.method ?? 'GET';
    const h = new Headers(init?.headers);
    if (h.get('x-client-id') !== keys.keyId || h.get('x-client-secret') !== keys.keySecret)
      return json(401, { message: 'authentication Failed', code: 'request_failed' });
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    let m: RegExpMatchArray | null;
    if (method === 'POST' && path === '/orders') {
      orders.set(body.order_id, { order_id: body.order_id, order_amount: body.order_amount, body });
      return json(200, {
        order_id: body.order_id,
        cf_order_id: next++,
        payment_session_id: `session_${body.order_id}`,
        order_status: 'ACTIVE',
      });
    }
    if ((m = path.match(/^\/orders\/([^/]+)\/payments$/)) && method === 'GET') {
      if (!orders.has(m[1]!))
        return json(404, { message: 'order not found', code: 'order_not_found' });
      return json(200, payments.get(m[1]!) ?? []);
    }
    if ((m = path.match(/^\/orders\/([^/]+)\/payments\/([^/]+)$/)) && method === 'GET') {
      const p = (payments.get(m[1]!) ?? []).find((x) => String(x.cf_payment_id) === m![2]);
      return p ? json(200, { ...p, order_id: m[1] }) : json(404, { message: 'payment not found' });
    }
    if ((m = path.match(/^\/orders\/([^/]+)\/refunds$/)) && method === 'POST') {
      const r = {
        orderId: m[1]!,
        refund_id: body.refund_id,
        refund_amount: body.refund_amount,
        cf_refund_id: rid('cfr_'),
      };
      refunds.push(r);
      return json(200, { ...r, refund_status: 'PENDING' });
    }
    if ((m = path.match(/^\/orders\/([^/]+)$/)) && method === 'GET')
      return orders.has(m[1]!)
        ? json(200, orders.get(m[1]!))
        : json(404, { message: 'order not found', code: 'order_not_found' });
    return json(404, { message: 'not found' });
  };

  return {
    fetch,
    orders,
    refunds,
    /** The parent pays in Cashfree's checkout. */
    pay(orderId: string, o: { status?: string; group?: string } = {}) {
      const order = orders.get(orderId)!;
      const p = {
        cf_payment_id: next++,
        payment_status: o.status ?? 'SUCCESS',
        payment_amount: order.order_amount,
        payment_group: o.group ?? 'upi',
        payment_time: new Date().toISOString(),
      };
      payments.set(orderId, [...(payments.get(orderId) ?? []), p]);
      return p;
    },
    /** A signed webhook as Cashfree sends it. */
    webhook(type: string, data: object, ts = String(Date.now())) {
      const body = JSON.stringify({ type, event_time: new Date().toISOString(), data });
      return {
        body,
        headers: {
          'content-type': 'application/json',
          'x-webhook-timestamp': ts,
          'x-webhook-signature': createHmac('sha256', keys.keySecret)
            .update(ts + body)
            .digest('base64'),
        },
      };
    },
  };
}

/** A stand-in for PhonePe PG's API (OAuth, checkout v2, order status, refunds). */
export function fakePhonepe(keys: { keyId: string; keySecret: string; webhookSecret: string }) {
  const orders = new Map<
    string,
    {
      merchantOrderId: string;
      amount: number;
      redirectUrl: string;
      paymentDetails: Array<{
        transactionId: string;
        paymentMode: string;
        amount: number;
        state: string;
        timestamp: number;
      }>;
    }
  >();
  const refunds: Array<{
    merchantRefundId: string;
    originalMerchantOrderId: string;
    amount: number;
    refundId: string;
  }> = [];
  const token = `tok_${randomBytes(4).toString('hex')}`;

  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    if (url.pathname.endsWith('/v1/oauth/token')) {
      const f = new URLSearchParams(String(init?.body ?? ''));
      if (f.get('client_id') !== keys.keyId || f.get('client_secret') !== keys.keySecret)
        return json(401, { code: '401', message: 'Invalid client' });
      return json(200, {
        access_token: token,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        token_type: 'O-Bearer',
      });
    }
    if (new Headers(init?.headers).get('authorization') !== `O-Bearer ${token}`)
      return json(401, { code: 'AUTHORIZATION_FAILED', message: 'Token is not valid' });
    const path = url.pathname.replace(/^\/apis\/pg-sandbox/, '').replace(/^\/apis\/pg/, '');
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    let m: RegExpMatchArray | null;
    if (method === 'POST' && path === '/checkout/v2/pay') {
      const o = {
        merchantOrderId: body.merchantOrderId,
        amount: body.amount,
        redirectUrl: `https://mercury-uat.phonepe.com/transact/${body.merchantOrderId}`,
        paymentDetails: [],
      };
      orders.set(o.merchantOrderId, o);
      return json(200, { orderId: rid('OMO'), state: 'PENDING', redirectUrl: o.redirectUrl });
    }
    if ((m = path.match(/^\/checkout\/v2\/order\/([^/]+)\/status$/)) && method === 'GET') {
      const o = orders.get(m[1]!);
      if (!o) return json(400, { code: 'INVALID_MERCHANT_ORDER_ID', message: 'No entry found' });
      const done = o.paymentDetails.find((p) => p.state === 'COMPLETED');
      const state = done
        ? 'COMPLETED'
        : o.paymentDetails.at(-1)?.state === 'FAILED'
          ? 'FAILED'
          : 'PENDING';
      return json(200, {
        orderId: 'OMO1',
        state,
        amount: o.amount,
        paymentDetails: o.paymentDetails,
      });
    }
    if (method === 'POST' && path === '/payments/v2/refund') {
      const r = { ...body, refundId: rid('OMR') };
      refunds.push(r);
      return json(200, { refundId: r.refundId, amount: body.amount, state: 'PENDING' });
    }
    return json(404, { code: 'NOT_FOUND' });
  };

  return {
    fetch,
    orders,
    refunds,
    pay(merchantOrderId: string, o: { state?: string; mode?: string } = {}) {
      const order = orders.get(merchantOrderId)!;
      const p = {
        transactionId: rid('T'),
        paymentMode: o.mode ?? 'UPI_INTENT',
        amount: order.amount,
        state: o.state ?? 'COMPLETED',
        timestamp: Date.now(),
      };
      order.paymentDetails.push(p);
      return p;
    },
    /** A webhook as PhonePe sends it: Authorization = SHA256(username:password). */
    webhook(event: string, payload: object) {
      return {
        body: JSON.stringify({ event, payload }),
        headers: {
          'content-type': 'application/json',
          authorization: createHash('sha256').update(keys.webhookSecret).digest('hex'),
        },
      };
    },
  };
}

/** One `fetch` for both fakes, by host. */
export function gatewayFetch(
  cf: ReturnType<typeof fakeCashfree>,
  pp: ReturnType<typeof fakePhonepe>,
) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const host = new URL(String(input)).host;
    if (host.includes('cashfree')) return cf.fetch(input, init);
    if (host.includes('phonepe')) return pp.fetch(input, init);
    return json(599, { message: `unexpected host ${host}` });
  }) as typeof globalThis.fetch;
}
