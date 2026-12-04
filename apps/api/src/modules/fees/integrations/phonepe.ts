import { createHash } from 'node:crypto';
import {
  GatewayError,
  header,
  sameText,
  stripPayer,
  type GatewayEvent,
  type GatewayPayment,
  type PaymentGateway,
} from './gateway.js';

const HOSTS = {
  sandbox: {
    token: 'https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token',
    pg: 'https://api-preprod.phonepe.com/apis/pg-sandbox',
  },
  production: {
    token: 'https://api.phonepe.com/apis/identity-manager/v1/oauth/token',
    pg: 'https://api.phonepe.com/apis/pg',
  },
};
const TIMEOUT_MS = 15_000;
/** Checkout links live this long (PhonePe allows 300–3600 s). */
const EXPIRE_AFTER_S = 1800;

type PpState = 'PENDING' | 'COMPLETED' | 'FAILED';
interface PpAttempt {
  transactionId: string;
  paymentMode?: string | null;
  timestamp?: number;
  amount: number;
  state: PpState;
  errorCode?: string | null;
  detailedErrorCode?: string | null;
}
interface PpOrder {
  orderId?: string;
  merchantOrderId?: string;
  state: PpState;
  amount: number;
  paymentDetails?: PpAttempt[];
  errorCode?: string | null;
}

const STATUS: Record<PpState, GatewayPayment['status']> = {
  COMPLETED: 'captured',
  PENDING: 'created',
  FAILED: 'failed',
};
const method = (m: string | null | undefined) =>
  !m
    ? null
    : m.startsWith('UPI')
      ? 'upi'
      : m === 'CARD'
        ? 'card'
        : m === 'NET_BANKING'
          ? 'netbanking'
          : m.toLowerCase();
const attempt = (a: PpAttempt, orderId: string): GatewayPayment => ({
  id: a.transactionId,
  orderId,
  status: STATUS[a.state] ?? 'created',
  amountPaise: Number(a.amount),
  method: method(a.paymentMode),
  error: a.state === 'FAILED' ? (a.detailedErrorCode ?? a.errorCode ?? null) : null,
});
/** The attempt that settles an order: the completed one, else the latest. */
const best = (o: PpOrder) => {
  const list = o.paymentDetails ?? [];
  return (
    list.find((a) => a.state === 'COMPLETED') ??
    [...list].sort((x, y) => (y.timestamp ?? 0) - (x.timestamp ?? 0))[0]
  );
};
const refundStatus = (s: string): 'pending' | 'processed' | 'failed' =>
  s === 'COMPLETED' ? 'processed' : s === 'FAILED' ? 'failed' : 'pending';

/** Fields with the payer's details, dropped before a webhook is stored. */
const PP_PII = ['instrument', 'rail', 'splitInstruments', 'metaInfo'];

/** OAuth tokens per account, reused until a minute before they expire. */
const tokens = new Map<string, { token: string; expiresAt: number }>();

/**
 * PhonePe PG (Standard Checkout API v2; fees slice 18). OAuth client credentials (client id,
 * client version, client secret) buy an `O-Bearer` token; payments are created with our
 * merchant order id and the parent pays on PhonePe's page (iframe or redirect), after which we
 * ask for the order's status. Webhooks carry `Authorization: SHA256(username:password)` with the
 * username and password the school set on PhonePe's dashboard (kept as `webhookSecret`
 * "username:password"). Events used: checkout.order.completed, checkout.order.failed,
 * pg.refund.completed, pg.refund.failed. Amounts are paise. `fetchImpl` is for tests.
 */
export function phonepe(
  keys: {
    keyId: string;
    keySecret: string;
    clientVersion: number;
    webhookSecret: string | null;
    sandbox: boolean;
  },
  fetchImpl: typeof fetch = (...a) => globalThis.fetch(...a),
  now: () => number = Date.now,
): PaymentGateway {
  const host = keys.sandbox ? HOSTS.sandbox : HOSTS.production;
  const cacheKey = `${keys.sandbox ? 's' : 'p'}:${keys.keyId}:${createHash('sha256').update(keys.keySecret).digest('hex').slice(0, 16)}`;

  async function send(url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new GatewayError("Couldn't reach PhonePe. Try again in a minute.", 0);
    }
  }

  async function token(): Promise<string> {
    const hit = tokens.get(cacheKey);
    if (hit && hit.expiresAt - 60_000 > now()) return hit.token;
    const res = await send(host.token, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: keys.keyId,
        client_version: String(keys.clientVersion),
        client_secret: keys.keySecret,
        grant_type: 'client_credentials',
      }).toString(),
    });
    const json = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_at?: number;
      message?: string;
    };
    if (!res.ok || !json.access_token)
      throw new GatewayError(
        res.status === 400 || res.status === 401 || res.status === 403
          ? 'PhonePe refused the keys. Check the client id, version, secret and sandbox / live.'
          : (json.message ?? `PhonePe answered ${res.status}.`),
        res.status === 200 ? 502 : res.status,
      );
    // expires_at is epoch seconds.
    const exp = json.expires_at ? json.expires_at * 1000 : now() + 15 * 60_000;
    tokens.set(cacheKey, { token: json.access_token, expiresAt: exp });
    return json.access_token;
  }

  async function call<T>(method: 'GET' | 'POST', path: string, body?: object): Promise<T> {
    const res = await send(`${host.pg}${path}`, {
      method,
      headers: {
        authorization: `O-Bearer ${await token()}`,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    if (!res.ok) {
      if (res.status === 401) tokens.delete(cacheKey);
      throw new GatewayError(json.message ?? `PhonePe answered ${res.status}.`, res.status);
    }
    return json as T;
  }

  const status = (orderId: string) =>
    call<PpOrder>('GET', `/checkout/v2/order/${encodeURIComponent(orderId)}/status?details=true`);

  return {
    provider: 'phonepe',
    confirmBy: 'lookup',
    sandbox: keys.sandbox,

    async createOrder(o) {
      const meta = Object.entries(o.notes)
        .slice(0, 10)
        .map(([, v], i) => [`udf${i + 1}`, String(v).slice(0, 256)]);
      const r = await call<{ orderId: string; redirectUrl: string }>('POST', '/checkout/v2/pay', {
        merchantOrderId: o.ref,
        amount: o.amountPaise,
        expireAfter: EXPIRE_AFTER_S,
        metaInfo: Object.fromEntries(meta),
        paymentFlow: {
          type: 'PG_CHECKOUT',
          message: 'School fees',
          merchantUrls: { redirectUrl: o.returnUrl },
        },
      });
      // Our merchant order id is what status, refunds and webhooks are keyed by.
      return { orderId: o.ref, checkoutToken: r.redirectUrl };
    },

    // PhonePe's checkout hands back no signature: confirm by asking for the order's status.
    verifyCheckout() {
      return false;
    },

    async orderPayment(orderId) {
      try {
        const a = best(await status(orderId));
        return a ? attempt(a, orderId) : null;
      } catch (e) {
        // An order nobody has paid for yet.
        if (e instanceof GatewayError && e.status === 404) return null;
        throw e;
      }
    },

    async fetchPayment(paymentId, orderId) {
      const o = await status(orderId);
      const a = (o.paymentDetails ?? []).find((x) => x.transactionId === paymentId);
      if (!a) throw new GatewayError('PhonePe has no such payment for this order.', 404);
      return attempt(a, orderId);
    },

    // Captured on completion: there is nothing to capture, only to look at.
    async capture(paymentId, orderId) {
      return this.fetchPayment(paymentId, orderId);
    },

    async refund(r) {
      const out = await call<{ refundId: string; state: string }>('POST', '/payments/v2/refund', {
        merchantRefundId: r.ref.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 63),
        originalMerchantOrderId: r.orderId,
        amount: r.amountPaise,
      });
      return { refundId: out.refundId, status: refundStatus(out.state) };
    },

    async checkKeys() {
      tokens.delete(cacheKey);
      await token();
    },

    parseWebhook(rawBody, headers) {
      const auth = header(headers, 'authorization');
      if (!keys.webhookSecret || !auth) return null;
      const expected = createHash('sha256').update(keys.webhookSecret).digest('hex');
      const got = auth
        .replace(/^SHA256\s+/i, '')
        .trim()
        .toLowerCase();
      if (!sameText(expected, got)) return null;
      let body: {
        event?: string;
        payload?: PpOrder & {
          merchantRefundId?: string;
          originalMerchantOrderId?: string;
          refundId?: string;
          timestamp?: number;
        };
      };
      try {
        body = JSON.parse(rawBody);
      } catch {
        return null;
      }
      const type = body.event ?? 'unknown';
      const p = body.payload;
      let event: GatewayEvent = { kind: 'ignored' };
      if (type === 'checkout.order.completed' && p?.merchantOrderId) {
        const a = best(p);
        if (a && a.state === 'COMPLETED')
          event = {
            kind: 'captured',
            orderId: p.merchantOrderId,
            paymentId: a.transactionId,
            amountPaise: Number(a.amount),
            method: method(a.paymentMode),
          };
      } else if (type === 'checkout.order.failed' && p?.merchantOrderId) {
        const a = best(p);
        event = {
          kind: 'failed',
          orderId: p.merchantOrderId,
          paymentId: a?.transactionId ?? p.orderId ?? p.merchantOrderId,
          reason: a?.detailedErrorCode ?? a?.errorCode ?? p.errorCode ?? null,
        };
      } else if (
        (type === 'pg.refund.completed' || type === 'pg.refund.failed') &&
        p?.refundId &&
        p.originalMerchantOrderId
      )
        event = {
          kind: 'refund',
          // We look the refund up by its id first; the order id is the fallback key.
          paymentId: p.originalMerchantOrderId,
          refundId: p.refundId,
          status: type === 'pg.refund.completed' ? 'processed' : 'failed',
          reason: type === 'pg.refund.failed' ? 'The gateway could not refund this payment.' : null,
        };
      // No event id from PhonePe: the same event resent has the same type, order / refund, state.
      const eventId = `${type}:${p?.refundId ?? p?.orderId ?? p?.merchantOrderId ?? ''}:${p?.state ?? ''}`;
      return { eventId, type, payload: stripPayer(body, PP_PII), event };
    },
  };
}
