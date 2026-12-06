import { timingSafeEqual } from 'node:crypto';
import type { GatewayProvider } from '@usms/shared';

/**
 * One interface for every payment gateway (API.md §5, fees.md §13 rule 6, ADR-023). Card and
 * UPI details never reach us: the parent pays on the gateway's hosted checkout; we keep its
 * order, payment and refund ids. A new gateway = one adapter file here + a case in `index.ts`.
 * Adapters: Razorpay (slice 11), Cashfree and PhonePe PG (slice 18).
 */
export interface PaymentGateway {
  readonly provider: GatewayProvider;
  /**
   * How a finished checkout is checked: `signature` = the checkout hands back a signed payment id
   * (Razorpay); `lookup` = we ask the gateway for the order's payment (Cashfree, PhonePe PG).
   * Either way the money counts only after the server has asked the gateway.
   */
  readonly confirmBy: 'signature' | 'lookup';
  /** Sandbox account (no real money). */
  readonly sandbox: boolean;
  /**
   * A checkout order for an exact amount (paise, INR). `ref` is ours and unique per attempt
   * (letters, digits, `_`; ≤ 40); gateways that take the merchant's order id use it as the id.
   */
  createOrder(o: {
    amountPaise: number;
    ref: string;
    notes: Record<string, string>;
    /** The payer, for gateways that need one (Cashfree: id + phone). */
    customer: { id: string; phone: string | null; name: string | null };
    /** Where the parent's browser comes back after paying (redirect flows). */
    returnUrl: string;
    /** Where the gateway may post events for this order (https only); null = account setting. */
    notifyUrl: string | null;
  }): Promise<{
    orderId: string;
    /** What the browser checkout opens with: Cashfree's payment session id, PhonePe's pay URL. */
    checkoutToken: string | null;
  }>;
  /** The checkout's success callback is genuine (signature over order and payment). */
  verifyCheckout(c: { orderId: string; paymentId: string; signature: string }): boolean;
  /** The order's payment as the gateway sees it now (the successful one, else the latest). */
  orderPayment(orderId: string): Promise<GatewayPayment | null>;
  /** The payment as the gateway sees it now. */
  fetchPayment(paymentId: string, orderId: string): Promise<GatewayPayment>;
  /** Capture an authorised payment (when the account doesn't capture automatically). */
  capture(paymentId: string, orderId: string, amountPaise: number): Promise<GatewayPayment>;
  /** Refund all or part of a captured payment. `ref` is ours, unique per refund. */
  refund(r: {
    paymentId: string;
    orderId: string;
    amountPaise: number;
    ref: string;
    notes: Record<string, string>;
  }): Promise<{ refundId: string; status: 'pending' | 'processed' | 'failed' }>;
  /** Keys work (a harmless call). */
  checkKeys(): Promise<void>;
  /**
   * A webhook: verifies its authenticity, then gives the event in our terms.
   * null = signature / credentials wrong or missing (answer 401, store nothing).
   */
  parseWebhook(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>,
  ): null | { eventId: string; type: string; payload: unknown; event: GatewayEvent };
}

export interface GatewayPayment {
  id: string;
  orderId: string | null;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
  amountPaise: number;
  /** upi | card | netbanking | wallet | … */
  method: string | null;
  error: string | null;
}

export type GatewayEvent =
  | {
      kind: 'captured';
      orderId: string;
      paymentId: string;
      amountPaise: number;
      method: string | null;
    }
  | { kind: 'failed'; orderId: string; paymentId: string; reason: string | null }
  | {
      kind: 'refund';
      paymentId: string;
      refundId: string;
      status: 'pending' | 'processed' | 'failed';
      reason: string | null;
    }
  | { kind: 'ignored' };

/** A gateway call failed: `status` is the HTTP status (0 = network), message is safe to show. */
export class GatewayError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export const header = (h: Record<string, string | string[] | undefined>, name: string) => {
  const v = h[name];
  return Array.isArray(v) ? v[0] : v;
};

/** Constant-time string compare. */
export const sameText = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Paise → rupees with 2 decimals (gateways that take rupees). */
export const rupees = (paise: number) => Math.round(paise) / 100;
/** Rupees (number or string) → paise. */
export const toPaise = (r: number | string) => Math.round(Number(r) * 100);

/** Payer contact details are not ours to keep (no PII beyond what we need). */
export function stripPayer(body: unknown, keys: string[]): unknown {
  const drop = new Set(keys);
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object')
      return Object.fromEntries(
        Object.entries(v)
          .filter(([k]) => !drop.has(k))
          .map(([k, x]) => [k, walk(x)]),
      );
    return v;
  };
  return walk(body);
}
