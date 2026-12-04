import { createHmac } from 'node:crypto';
import {
  GatewayError,
  header,
  rupees,
  sameText,
  stripPayer,
  toPaise,
  type GatewayEvent,
  type GatewayPayment,
  type PaymentGateway,
} from './gateway.js';

const BASE = {
  sandbox: 'https://sandbox.cashfree.com/pg',
  production: 'https://api.cashfree.com/pg',
};
/** Cashfree PG API version sent on every call (x-api-version). */
export const CASHFREE_API_VERSION = '2025-01-01';
const TIMEOUT_MS = 15_000;
/** Webhooks older than this are refused (replays). */
const WEBHOOK_MAX_AGE_MS = 15 * 60_000;

type CfStatus =
  'SUCCESS' | 'NOT_ATTEMPTED' | 'FAILED' | 'USER_DROPPED' | 'VOID' | 'CANCELLED' | 'PENDING';

interface CfPayment {
  cf_payment_id: string | number;
  order_id?: string | null;
  payment_status: CfStatus;
  payment_amount: number;
  payment_group?: string | null;
  payment_message?: string | null;
  payment_time?: string | null;
}

const STATUS: Record<CfStatus, GatewayPayment['status']> = {
  SUCCESS: 'captured',
  PENDING: 'created',
  NOT_ATTEMPTED: 'created',
  FAILED: 'failed',
  USER_DROPPED: 'failed',
  VOID: 'failed',
  CANCELLED: 'failed',
};
/** Cashfree's payment groups → our method names (as Razorpay's: upi, card, netbanking…). */
const method = (g: string | null | undefined) =>
  !g
    ? null
    : g.includes('card')
      ? 'card'
      : g === 'net_banking'
        ? 'netbanking'
        : g.includes('upi')
          ? 'upi'
          : g;

const payment = (p: CfPayment, orderId: string): GatewayPayment => ({
  id: String(p.cf_payment_id),
  orderId: p.order_id ?? orderId,
  status: STATUS[p.payment_status] ?? 'created',
  amountPaise: toPaise(p.payment_amount),
  method: method(p.payment_group),
  error: STATUS[p.payment_status] === 'failed' ? (p.payment_message ?? null) : null,
});

type CfRefundStatus =
  'SUCCESS' | 'PENDING' | 'PENDING_APPROVAL' | 'CANCELLED' | 'ONHOLD' | 'REJECTED';
const refundStatus = (s: CfRefundStatus | string): 'pending' | 'processed' | 'failed' =>
  s === 'SUCCESS' ? 'processed' : s === 'CANCELLED' || s === 'REJECTED' ? 'failed' : 'pending';

/** Fields with the payer's details, dropped before a webhook is stored. */
const CF_PII = [
  'customer_details',
  'customer_email',
  'customer_phone',
  'customer_name',
  'payment_method',
  'auth_id',
  'bank_reference',
];

/**
 * Cashfree Payments PG (Orders API + JS SDK v3 checkout; fees slice 18). The app id and secret
 * go in `x-client-id` / `x-client-secret`; sandbox keys use `sandbox.cashfree.com`. Cashfree
 * signs webhooks with the same secret: base64(HMAC-SHA256(timestamp + raw body)), headers
 * `x-webhook-signature` and `x-webhook-timestamp`. Events used: PAYMENT_SUCCESS_WEBHOOK,
 * PAYMENT_FAILED_WEBHOOK, PAYMENT_USER_DROPPED_WEBHOOK, REFUND_STATUS_WEBHOOK. Payments are
 * captured automatically. Amounts are rupees with 2 decimals on the wire. `fetchImpl` is for
 * tests.
 */
export function cashfree(
  keys: { keyId: string; keySecret: string; sandbox: boolean },
  fetchImpl: typeof fetch = (...a) => globalThis.fetch(...a),
  now: () => number = Date.now,
): PaymentGateway {
  const base = keys.sandbox ? BASE.sandbox : BASE.production;

  async function call<T>(method: 'GET' | 'POST', path: string, body?: object): Promise<T> {
    let res: Response;
    try {
      res = await fetchImpl(`${base}${path}`, {
        method,
        headers: {
          'x-client-id': keys.keyId,
          'x-client-secret': keys.keySecret,
          'x-api-version': CASHFREE_API_VERSION,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new GatewayError("Couldn't reach Cashfree. Try again in a minute.", 0);
    }
    const json = (await res.json().catch(() => ({}))) as { message?: string };
    if (!res.ok) {
      const msg =
        res.status === 401
          ? 'Cashfree refused the keys. Check the app id, the secret and sandbox / live.'
          : (json.message ?? `Cashfree answered ${res.status}.`);
      throw new GatewayError(msg, res.status);
    }
    return json as T;
  }

  const order = (id: string) => `/orders/${encodeURIComponent(id)}`;

  return {
    provider: 'cashfree',
    confirmBy: 'lookup',
    sandbox: keys.sandbox,

    async createOrder(o) {
      if (!o.customer.phone)
        throw new GatewayError('Cashfree needs a mobile number for the payer.', 400);
      const r = await call<{ order_id: string; payment_session_id: string }>('POST', '/orders', {
        order_id: o.ref,
        order_amount: rupees(o.amountPaise),
        order_currency: 'INR',
        customer_details: {
          customer_id: o.customer.id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 50),
          customer_phone: o.customer.phone.replace(/\D/g, '').slice(-10),
          ...(o.customer.name ? { customer_name: o.customer.name.slice(0, 100) } : {}),
        },
        order_meta: {
          return_url: o.returnUrl,
          ...(o.notifyUrl?.startsWith('https://') ? { notify_url: o.notifyUrl } : {}),
        },
        order_tags: o.notes,
      });
      return { orderId: r.order_id, checkoutToken: r.payment_session_id };
    },

    // Cashfree's checkout hands back no signature: confirm by asking for the order's payments.
    verifyCheckout() {
      return false;
    },

    async orderPayment(orderId) {
      const list = await call<CfPayment[]>('GET', `${order(orderId)}/payments`);
      if (!Array.isArray(list) || !list.length) return null;
      const best =
        list.find((p) => p.payment_status === 'SUCCESS') ??
        [...list].sort((a, b) => (b.payment_time ?? '').localeCompare(a.payment_time ?? ''))[0]!;
      return payment(best, orderId);
    },

    async fetchPayment(paymentId, orderId) {
      return payment(
        await call<CfPayment>('GET', `${order(orderId)}/payments/${encodeURIComponent(paymentId)}`),
        orderId,
      );
    },

    // Captured automatically: there is nothing to capture, only to look at.
    async capture(paymentId, orderId) {
      return this.fetchPayment(paymentId, orderId);
    },

    async refund(r) {
      const out = await call<{ cf_refund_id: string | number; refund_status: CfRefundStatus }>(
        'POST',
        `${order(r.orderId)}/refunds`,
        {
          refund_amount: rupees(r.amountPaise),
          refund_id: r.ref.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40),
          refund_note: `Refund ${r.notes.receipt ?? ''}`.trim().slice(0, 100),
        },
      );
      return { refundId: String(out.cf_refund_id), status: refundStatus(out.refund_status) };
    },

    async checkKeys() {
      // Bad keys → 401; good keys → 404 for an order that doesn't exist.
      try {
        await call('GET', order('usms-key-check'));
      } catch (e) {
        if (e instanceof GatewayError && e.status === 404) return;
        throw e;
      }
    },

    parseWebhook(rawBody, headers) {
      const sig = header(headers, 'x-webhook-signature');
      const ts = header(headers, 'x-webhook-timestamp');
      if (!sig || !ts) return null;
      const expected = createHmac('sha256', keys.keySecret)
        .update(ts + rawBody)
        .digest('base64');
      if (!sameText(expected, sig)) return null;
      // Milliseconds since the epoch (seconds accepted too).
      const raw = Number(ts);
      const at = raw < 1e12 ? raw * 1000 : raw;
      if (Number.isFinite(at) && Math.abs(now() - at) > WEBHOOK_MAX_AGE_MS) return null;
      let body: {
        type?: string;
        event_time?: string;
        data?: {
          order?: { order_id: string };
          payment?: CfPayment;
          refund?: {
            cf_refund_id: string | number;
            cf_payment_id: string | number;
            refund_status: CfRefundStatus;
            status_description?: string | null;
          };
        };
      };
      try {
        body = JSON.parse(rawBody);
      } catch {
        return null;
      }
      const type = body.type ?? 'unknown';
      const orderId = body.data?.order?.order_id;
      const p = body.data?.payment;
      const rf = body.data?.refund;
      let event: GatewayEvent = { kind: 'ignored' };
      if (type === 'PAYMENT_SUCCESS_WEBHOOK' && orderId && p)
        event = {
          kind: 'captured',
          orderId,
          paymentId: String(p.cf_payment_id),
          amountPaise: toPaise(p.payment_amount),
          method: method(p.payment_group),
        };
      else if (
        (type === 'PAYMENT_FAILED_WEBHOOK' || type === 'PAYMENT_USER_DROPPED_WEBHOOK') &&
        orderId &&
        p
      )
        event = {
          kind: 'failed',
          orderId,
          paymentId: String(p.cf_payment_id),
          reason:
            type === 'PAYMENT_USER_DROPPED_WEBHOOK'
              ? 'The payment was left unfinished.'
              : (p.payment_message ?? null),
        };
      else if (type === 'REFUND_STATUS_WEBHOOK' && rf) {
        const status = refundStatus(rf.refund_status);
        event = {
          kind: 'refund',
          paymentId: String(rf.cf_payment_id),
          refundId: String(rf.cf_refund_id),
          status,
          reason:
            status === 'failed'
              ? (rf.status_description ?? 'The gateway could not refund this payment.')
              : null,
        };
      }
      // No event id from Cashfree: the same event resent has the same type, entity and time.
      const entity = p?.cf_payment_id ?? rf?.cf_refund_id ?? '';
      const state = p?.payment_status ?? rf?.refund_status ?? '';
      const eventId = `${type}:${entity}:${state}:${body.event_time ?? ts}`;
      return { eventId, type, payload: stripPayer(body, CF_PII), event };
    },
  };
}
