import type { GatewayProvider } from '@usms/shared';

/**
 * One interface for every payment gateway (API.md §5, fees.md §13 rule 6, ADR-023). Card and
 * UPI details never reach us: the parent pays on the gateway's hosted checkout; we keep its
 * order, payment and refund ids. A new gateway = one adapter file here + a case in `index.ts`.
 */
export interface PaymentGateway {
  readonly provider: GatewayProvider;
  /** A checkout order for an exact amount (paise, INR). */
  createOrder(o: { amountPaise: number; receipt: string; notes: Record<string, string> }): Promise<{
    orderId: string;
  }>;
  /** The checkout's success callback is genuine (signature over order and payment). */
  verifyCheckout(c: { orderId: string; paymentId: string; signature: string }): boolean;
  /** The payment as the gateway sees it now. */
  fetchPayment(paymentId: string): Promise<GatewayPayment>;
  /** Capture an authorised payment (when the account doesn't capture automatically). */
  capture(paymentId: string, amountPaise: number): Promise<GatewayPayment>;
  /** Refund all or part of a captured payment. */
  refund(
    paymentId: string,
    amountPaise: number,
    notes: Record<string, string>,
  ): Promise<{ refundId: string; status: 'pending' | 'processed' | 'failed' }>;
  /** Keys work (a harmless read call). */
  checkKeys(): Promise<void>;
  /**
   * A webhook: verifies the signature over the raw body, then gives the event in our terms.
   * null = signature wrong or missing (answer 401, store nothing).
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
