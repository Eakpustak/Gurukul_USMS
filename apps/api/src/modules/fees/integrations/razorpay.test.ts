import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { razorpay } from './razorpay.js';

const keys = { keyId: 'rzp_test_x', keySecret: 'ks', webhookSecret: 'ws' };
const sign = (s: string, d: string) => createHmac('sha256', s).update(d).digest('hex');

describe('Razorpay adapter', () => {
  const gw = razorpay(keys, async () => new Response('{}'));

  it('verifies checkout signatures over order|payment', () => {
    const sig = sign('ks', 'order_1|pay_1');
    expect(gw.verifyCheckout({ orderId: 'order_1', paymentId: 'pay_1', signature: sig })).toBe(
      true,
    );
    expect(gw.verifyCheckout({ orderId: 'order_2', paymentId: 'pay_1', signature: sig })).toBe(
      false,
    );
    expect(gw.verifyCheckout({ orderId: 'order_1', paymentId: 'pay_1', signature: 'short' })).toBe(
      false,
    );
  });

  it('parses signed webhooks, strips payer details, refuses unsigned ones', () => {
    const body = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_1',
            order_id: 'order_1',
            amount: 500,
            status: 'captured',
            method: 'upi',
            email: 'parent@example.com',
            contact: '+919876500000',
            vpa: 'parent@upi',
          },
        },
      },
    });
    const ok = gw.parseWebhook(body, {
      'x-razorpay-signature': sign('ws', body),
      'x-razorpay-event-id': 'evt_1',
    });
    expect(ok?.event).toEqual({
      kind: 'captured',
      orderId: 'order_1',
      paymentId: 'pay_1',
      amountPaise: 500,
      method: 'upi',
    });
    expect(ok?.eventId).toBe('evt_1');
    const stored = JSON.stringify(ok?.payload);
    expect(stored).not.toContain('parent@');
    expect(stored).not.toContain('9876500000');
    expect(gw.parseWebhook(body, {})).toBeNull();
    expect(gw.parseWebhook(body, { 'x-razorpay-signature': sign('other', body) })).toBeNull();
  });
});
