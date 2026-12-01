import type { GatewayProvider } from '@usms/shared';
import type { PaymentGateway } from './gateway.js';
import { razorpay } from './razorpay.js';

export { GatewayError, type GatewayEvent, type PaymentGateway } from './gateway.js';

export interface GatewayKeys {
  keyId: string;
  keySecret: string;
  webhookSecret: string | null;
}

/** The adapter for a provider. Cashfree and PhonePe PG come in later slices. */
export function createGateway(provider: GatewayProvider, keys: GatewayKeys): PaymentGateway {
  switch (provider) {
    case 'razorpay':
      return razorpay(keys);
    default:
      throw new Error(`No adapter for ${provider} yet`);
  }
}
