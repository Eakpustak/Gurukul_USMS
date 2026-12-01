import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  GatewayError,
  type GatewayEvent,
  type GatewayPayment,
  type PaymentGateway,
} from './gateway.js';

const BASE = 'https://api.razorpay.com/v1';
const TIMEOUT_MS = 15_000;

const hmac = (secret: string, data: string) =>
  createHmac('sha256', secret).update(data).digest('hex');
const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const header = (h: Record<string, string | string[] | undefined>, name: string) => {
  const v = h[name];
  return Array.isArray(v) ? v[0] : v;
};

interface RzpPayment {
  id: string;
  order_id?: string | null;
  status: GatewayPayment['status'];
  amount: number;
  method?: string | null;
  error_description?: string | null;
}

const payment = (p: RzpPayment): GatewayPayment => ({
  id: p.id,
  orderId: p.order_id ?? null,
  status: p.status,
  amountPaise: p.amount,
  method: p.method ?? null,
  error: p.error_description ?? null,
});

/**
 * Razorpay (Orders API + Standard Checkout). Test keys (`rzp_test_…`) use Razorpay's sandbox;
 * no separate URL. Webhook events used: payment.captured, order.paid, payment.failed,
 * refund.processed, refund.failed. `fetchImpl` is for tests.
 */
export function razorpay(
  keys: { keyId: string; keySecret: string; webhookSecret: string | null },
  fetchImpl: typeof fetch = (...a) => globalThis.fetch(...a),
): PaymentGateway {
  const auth = `Basic ${Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString('base64')}`;

  async function call<T>(method: 'GET' | 'POST', path: string, body?: object): Promise<T> {
    let res: Response;
    try {
      res = await fetchImpl(`${BASE}${path}`, {
        method,
        headers: { authorization: auth, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new GatewayError("Couldn't reach Razorpay. Try again in a minute.", 0);
    }
    const json = (await res.json().catch(() => ({}))) as { error?: { description?: string } };
    if (!res.ok) {
      const msg =
        res.status === 401
          ? 'Razorpay refused the keys. Check the key id and secret.'
          : (json.error?.description ?? `Razorpay answered ${res.status}.`);
      throw new GatewayError(msg, res.status);
    }
    return json as T;
  }

  return {
    provider: 'razorpay',

    async createOrder(o) {
      const r = await call<{ id: string }>('POST', '/orders', {
        amount: o.amountPaise,
        currency: 'INR',
        receipt: o.receipt.slice(0, 40),
        notes: o.notes,
      });
      return { orderId: r.id };
    },

    verifyCheckout(c) {
      return same(hmac(keys.keySecret, `${c.orderId}|${c.paymentId}`), c.signature);
    },

    async fetchPayment(id) {
      return payment(await call<RzpPayment>('GET', `/payments/${encodeURIComponent(id)}`));
    },

    async capture(id, amountPaise) {
      return payment(
        await call<RzpPayment>('POST', `/payments/${encodeURIComponent(id)}/capture`, {
          amount: amountPaise,
          currency: 'INR',
        }),
      );
    },

    async refund(id, amountPaise, notes) {
      const r = await call<{ id: string; status: 'pending' | 'processed' | 'failed' }>(
        'POST',
        `/payments/${encodeURIComponent(id)}/refund`,
        { amount: amountPaise, notes },
      );
      return { refundId: r.id, status: r.status };
    },

    async checkKeys() {
      await call('GET', '/orders?count=1');
    },

    parseWebhook(rawBody, headers) {
      const sig = header(headers, 'x-razorpay-signature');
      if (!keys.webhookSecret || !sig || !same(hmac(keys.webhookSecret, rawBody), sig)) return null;
      let body: {
        event?: string;
        created_at?: number;
        payload?: {
          payment?: { entity: RzpPayment };
          order?: { entity: { id: string } };
          refund?: {
            entity: { id: string; payment_id: string; status: 'pending' | 'processed' | 'failed' };
          };
        };
      };
      try {
        body = JSON.parse(rawBody);
      } catch {
        return null;
      }
      const type = body.event ?? 'unknown';
      const p = body.payload?.payment?.entity;
      const refund = body.payload?.refund?.entity;
      let event: GatewayEvent = { kind: 'ignored' };
      if ((type === 'payment.captured' || type === 'order.paid') && p?.order_id)
        event = {
          kind: 'captured',
          orderId: p.order_id,
          paymentId: p.id,
          amountPaise: p.amount,
          method: p.method ?? null,
        };
      else if (type === 'payment.failed' && p?.order_id)
        event = {
          kind: 'failed',
          orderId: p.order_id,
          paymentId: p.id,
          reason: p.error_description ?? null,
        };
      else if ((type === 'refund.processed' || type === 'refund.failed') && refund)
        event = {
          kind: 'refund',
          paymentId: refund.payment_id,
          refundId: refund.id,
          status: type === 'refund.processed' ? 'processed' : 'failed',
          reason: type === 'refund.failed' ? 'The gateway could not refund this payment.' : null,
        };
      // Razorpay may send the same event more than once; its id makes processing idempotent.
      const eventId =
        header(headers, 'x-razorpay-event-id') ??
        `${type}:${p?.id ?? refund?.id ?? ''}:${body.created_at ?? ''}`;
      return { eventId, type, payload: stripPayer(body), event };
    },
  };
}

/** Payer contact details are not ours to keep (no PII beyond what we need). */
function stripPayer(body: unknown): unknown {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object')
      return Object.fromEntries(
        Object.entries(v)
          .filter(
            ([k]) =>
              !['email', 'contact', 'vpa', 'card', 'bank_account', 'customer_details'].includes(k),
          )
          .map(([k, x]) => [k, walk(x)]),
      );
    return v;
  };
  return walk(body);
}
