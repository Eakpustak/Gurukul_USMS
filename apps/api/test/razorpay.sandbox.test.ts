import { describe, expect, it } from 'vitest';
import { razorpay } from '../src/modules/fees/integrations/razorpay.js';

/**
 * Against Razorpay's real sandbox (fees.md §13 rule 6). Runs only with test keys in the
 * environment: RAZORPAY_TEST_KEY_ID (rzp_test_…) and RAZORPAY_TEST_KEY_SECRET. Never live keys.
 */
const keyId = process.env.RAZORPAY_TEST_KEY_ID;
const keySecret = process.env.RAZORPAY_TEST_KEY_SECRET;
const run = Boolean(keyId?.startsWith('rzp_test_') && keySecret);

describe.skipIf(!run)('Razorpay sandbox', () => {
  // Built lazily: the describe body runs at collection even when skipped.
  const gw = () => razorpay({ keyId: keyId!, keySecret: keySecret!, webhookSecret: null });

  it('accepts the keys and creates an order for an exact amount', async () => {
    await gw().checkKeys();
    const { orderId } = await gw().createOrder({
      amountPaise: 100,
      ref: 'usms-sandbox-check',
      notes: { purpose: 'sandbox test' },
      customer: { id: 'sandbox', phone: '9999999999', name: 'Sandbox' },
      returnUrl: 'https://example.com/family',
      notifyUrl: null,
    });
    expect(orderId).toMatch(/^order_/);
  });

  it('refuses wrong keys with a clear message', async () => {
    const bad = razorpay({ keyId: keyId!, keySecret: 'wrong', webhookSecret: null });
    await expect(bad.checkKeys()).rejects.toThrow(/refused the keys/);
  });
});
