import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { phonepe } from '../src/modules/fees/integrations/phonepe.js';

/**
 * Against PhonePe PG's real sandbox (fees.md §13 rule 6). Runs only with sandbox keys in the
 * environment: PHONEPE_TEST_CLIENT_ID, PHONEPE_TEST_CLIENT_SECRET and PHONEPE_TEST_CLIENT_VERSION.
 * Never live keys.
 */
const keyId = process.env.PHONEPE_TEST_CLIENT_ID;
const keySecret = process.env.PHONEPE_TEST_CLIENT_SECRET;
const clientVersion = Number(process.env.PHONEPE_TEST_CLIENT_VERSION ?? 1);
const run = Boolean(keyId && keySecret);

describe.skipIf(!run)('PhonePe PG sandbox', () => {
  // Built lazily: the describe body runs at collection even when skipped.
  const gw = () =>
    phonepe({
      keyId: keyId!,
      keySecret: keySecret!,
      clientVersion,
      webhookSecret: null,
      sandbox: true,
    });

  it('accepts the keys and creates a payment with a pay page', async () => {
    await gw().checkKeys();
    const ref = `usms_${randomUUID().replace(/-/g, '')}`;
    const o = await gw().createOrder({
      amountPaise: 100,
      ref,
      notes: { purpose: 'sandbox test' },
      customer: { id: 'sandbox', phone: null, name: null },
      returnUrl: 'https://example.com/family',
      notifyUrl: null,
    });
    expect(o.orderId).toBe(ref);
    expect(o.checkoutToken).toMatch(/^https:\/\//);
    const p = await gw().orderPayment(ref);
    expect(p === null || p.status === 'created').toBe(true);
  });

  it('refuses wrong keys with a clear message', async () => {
    const bad = phonepe({
      keyId: keyId!,
      keySecret: 'wrong',
      clientVersion,
      webhookSecret: null,
      sandbox: true,
    });
    await expect(bad.checkKeys()).rejects.toThrow(/refused the keys/);
  });
});
