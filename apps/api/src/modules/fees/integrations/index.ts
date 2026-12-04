import type { GatewayProvider } from '@usms/shared';
import { cashfree } from './cashfree.js';
import type { PaymentGateway } from './gateway.js';
import { phonepe } from './phonepe.js';
import { razorpay } from './razorpay.js';

export { GatewayError, type GatewayEvent, type PaymentGateway } from './gateway.js';

export interface GatewayKeys {
  keyId: string;
  keySecret: string;
  webhookSecret: string | null;
  /** Sandbox account (Cashfree, PhonePe PG; Razorpay tells by its key id). */
  sandbox: boolean;
  /** PhonePe PG client version. */
  clientVersion: number | null;
}

/** The adapter for a provider (fees.md §13 rule 6). */
export function createGateway(provider: GatewayProvider, keys: GatewayKeys): PaymentGateway {
  switch (provider) {
    case 'razorpay':
      return razorpay(keys);
    case 'cashfree':
      return cashfree(keys);
    case 'phonepe':
      return phonepe({ ...keys, clientVersion: keys.clientVersion ?? 1 });
  }
}
