import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { cashfree } from '../src/modules/fees/integrations/cashfree.js';

/**
 * Against Cashfree's real sandbox (fees.md §13 rule 6). Runs only with sandbox keys in the
 * environment: CASHFREE_TEST_APP_ID and CASHFREE_TEST_SECRET. Never live keys.
 */
const keyId = process.env.CASHFREE_TEST_APP_ID;
const keySecret = process.env.CASHFREE_TEST_SECRET;
const run = Boolean(keyId && keySecret);

describe.skipIf(!run)('Cashfree sandbox', () => {
  // Built lazily: the describe body runs at collection even when skipped.
  const gw = () => cashfree({ keyId: keyId!, keySecret: keySecret!, sandbox: true });

  it('accepts the keys and creates an order with a payment session', async () => {
    await gw().checkKeys();
    const ref = `usms_${randomUUID().replace(/-/g, '')}`;
    const o = await gw().createOrder({
      amountPaise: 100,
      ref,
      notes: { purpose: 'sandbox test' },
      customer: { id: 'sandbox', phone: '9999999999', name: 'Sandbox Parent' },
      returnUrl: 'https://example.com/family',
      notifyUrl: null,
    });
    expect(o.orderId).toBe(ref);
    expect(o.checkoutToken).toBeTruthy();
    expect(await gw().orderPayment(ref)).toBeNull();
  });

  it('refuses wrong keys with a clear message', async () => {
    const bad = cashfree({ keyId: keyId!, keySecret: 'wrong', sandbox: true });
    await expect(bad.checkKeys()).rejects.toThrow(/refused the keys/);
  });
});
