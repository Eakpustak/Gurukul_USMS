import { createHmac, randomBytes } from 'node:crypto';

/**
 * A stand-in for Razorpay's API (orders, payments, capture, refunds) behind `fetch`, so the real
 * adapter runs in tests. Stub it with `vi.stubGlobal('fetch', fake.fetch)`.
 */
export function fakeRazorpay(keys: { keyId: string; keySecret: string; webhookSecret: string }) {
  const orders = new Map<string, { id: string; amount: number; notes: unknown }>();
  const payments = new Map<
    string,
    { id: string; order_id: string; amount: number; status: string; method: string }
  >();
  const refunds: Array<{ id: string; payment_id: string; amount: number; status: string }> = [];
  const state = { refuseRefunds: false, autoCapture: true, calls: [] as string[] };
  const id = (p: string) => `${p}_${randomBytes(7).toString('hex')}`;
  const auth = `Basic ${Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString('base64')}`;
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const sign = (secret: string, data: string) =>
    createHmac('sha256', secret).update(data).digest('hex');

  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/v1/, '');
    const method = init?.method ?? 'GET';
    state.calls.push(`${method} ${path}`);
    const headers = new Headers(init?.headers);
    if (headers.get('authorization') !== auth)
      return json(401, { error: { description: 'Authentication failed' } });
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    let m: RegExpMatchArray | null;
    if (method === 'POST' && path === '/orders') {
      const o = { id: id('order'), amount: body.amount, notes: body.notes };
      orders.set(o.id, o);
      return json(200, { ...o, status: 'created', currency: 'INR' });
    }
    if (method === 'GET' && path === '/orders') return json(200, { items: [], count: 0 });
    if ((m = path.match(/^\/payments\/([^/]+)$/)) && method === 'GET') {
      const p = payments.get(m[1]!);
      return p
        ? json(200, p)
        : json(400, { error: { description: 'The id provided does not exist' } });
    }
    if ((m = path.match(/^\/payments\/([^/]+)\/capture$/)) && method === 'POST') {
      const p = payments.get(m[1]!)!;
      p.status = 'captured';
      return json(200, p);
    }
    if ((m = path.match(/^\/payments\/([^/]+)\/refund$/)) && method === 'POST') {
      if (state.refuseRefunds)
        return json(400, { error: { description: 'Refund amount exceeds the balance' } });
      const r = { id: id('rfnd'), payment_id: m[1]!, amount: body.amount, status: 'pending' };
      refunds.push(r);
      return json(200, r);
    }
    return json(404, { error: { description: 'not found' } });
  };

  return {
    fetch: fetch as typeof globalThis.fetch,
    state,
    orders,
    payments,
    refunds,
    /** The parent pays on checkout: the payment exists at Razorpay; returns the callback fields. */
    pay(orderId: string, o: { amount?: number; method?: string; status?: string } = {}) {
      const order = orders.get(orderId)!;
      const p = {
        id: id('pay'),
        order_id: orderId,
        amount: o.amount ?? order.amount,
        status: o.status ?? (state.autoCapture ? 'captured' : 'authorized'),
        method: o.method ?? 'upi',
      };
      payments.set(p.id, p);
      return {
        paymentId: p.id,
        signature: sign(keys.keySecret, `${orderId}|${p.id}`),
      };
    },
    /** A signed webhook as Razorpay sends it. */
    webhook(event: string, entities: { payment?: object; refund?: object }, eventId = id('evt')) {
      const payload: Record<string, { entity: object }> = {};
      if (entities.payment) payload.payment = { entity: entities.payment };
      if (entities.refund) payload.refund = { entity: entities.refund };
      const body = JSON.stringify({
        entity: 'event',
        event,
        payload,
        created_at: Math.floor(Date.now() / 1000),
      });
      return {
        body,
        headers: {
          'content-type': 'application/json',
          'x-razorpay-signature': sign(keys.webhookSecret, body),
          'x-razorpay-event-id': eventId,
        },
      };
    },
  };
}
