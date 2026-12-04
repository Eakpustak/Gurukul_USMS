import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { phonepe } from './phonepe.js';

const NOW = 1_765_000_000_000;
// A fresh client id per test keeps the module's token cache from leaking between tests.
const keys = () => ({
  keyId: `TESTCLIENT_${randomUUID().slice(0, 8)}`,
  keySecret: 'pp-secret',
  clientVersion: 1,
  webhookSecret: 'hookuser:hookpass',
  sandbox: true,
});

function phonepeServer(routes: (url: string, init: RequestInit) => [number, unknown] | undefined) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init: init! });
    if (url.endsWith('/v1/oauth/token'))
      return new Response(
        JSON.stringify({
          access_token: 'tok_1',
          expires_at: NOW / 1000 + 3600,
          token_type: 'O-Bearer',
        }),
        { status: 200 },
      );
    const [status, body] = routes(url, init!) ?? [404, { code: 'NOT_FOUND' }];
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

describe('PhonePe PG adapter', () => {
  it('gets an O-Bearer token once and creates a payment with our merchant order id (paise)', async () => {
    const s = phonepeServer((url) =>
      url.endsWith('/checkout/v2/pay')
        ? [
            200,
            {
              orderId: 'OMO123',
              state: 'PENDING',
              redirectUrl: 'https://mercury-uat.phonepe.com/pay/1',
            },
          ]
        : undefined,
    );
    const gw = phonepe(keys(), s.fetchImpl, () => NOW);
    const make = (ref: string) =>
      gw.createOrder({
        amountPaise: 609_050,
        ref,
        notes: { studentId: 's1', yearId: 'y1' },
        customer: { id: 'u', phone: null, name: null },
        returnUrl: 'https://app.test/family?paid=' + ref,
        notifyUrl: null,
      });
    expect(await make('fee_abc')).toEqual({
      orderId: 'fee_abc',
      checkoutToken: 'https://mercury-uat.phonepe.com/pay/1',
    });
    await make('fee_def');
    const tokenCalls = s.calls.filter((c) => c.url.endsWith('/oauth/token'));
    expect(tokenCalls).toHaveLength(1);
    expect(tokenCalls[0]!.url).toBe(
      'https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token',
    );
    expect(String(tokenCalls[0]!.init.body)).toContain('grant_type=client_credentials');
    const pay = s.calls.find((c) => c.url.endsWith('/checkout/v2/pay'))!;
    expect(new Headers(pay.init.headers).get('authorization')).toBe('O-Bearer tok_1');
    expect(JSON.parse(String(pay.init.body))).toMatchObject({
      merchantOrderId: 'fee_abc',
      amount: 609_050,
      metaInfo: { udf1: 's1', udf2: 'y1' },
      paymentFlow: {
        type: 'PG_CHECKOUT',
        merchantUrls: { redirectUrl: 'https://app.test/family?paid=fee_abc' },
      },
    });
  });

  it("reads an order's status: the completed attempt wins, methods mapped; unknown order → null", async () => {
    const s = phonepeServer((url) =>
      url.includes('/checkout/v2/order/fee_abc/status')
        ? [
            200,
            {
              orderId: 'OMO123',
              state: 'COMPLETED',
              amount: 609_050,
              paymentDetails: [
                {
                  transactionId: 'T1',
                  paymentMode: 'CARD',
                  amount: 609_050,
                  state: 'FAILED',
                  errorCode: 'X',
                  timestamp: 1,
                },
                {
                  transactionId: 'T2',
                  paymentMode: 'UPI_INTENT',
                  amount: 609_050,
                  state: 'COMPLETED',
                  timestamp: 2,
                },
              ],
            },
          ]
        : [400, { code: 'INVALID_MERCHANT_ORDER_ID', message: 'No entry found' }],
    );
    const gw = phonepe(keys(), s.fetchImpl, () => NOW);
    expect(await gw.orderPayment('fee_abc')).toEqual({
      id: 'T2',
      orderId: 'fee_abc',
      status: 'captured',
      amountPaise: 609_050,
      method: 'upi',
      error: null,
    });
    expect((await gw.fetchPayment('T1', 'fee_abc')).status).toBe('failed');
    await expect(gw.orderPayment('fee_zzz')).rejects.toThrow();
  });

  it('refunds against our merchant order id', async () => {
    const s = phonepeServer((url) =>
      url.endsWith('/payments/v2/refund')
        ? [200, { refundId: 'OMR1', amount: 609_050, state: 'PENDING' }]
        : undefined,
    );
    const out = await phonepe(keys(), s.fetchImpl, () => NOW).refund({
      paymentId: 'T2',
      orderId: 'fee_abc',
      amountPaise: 609_050,
      ref: 'rf_0193abcd',
      notes: {},
    });
    expect(out).toEqual({ refundId: 'OMR1', status: 'pending' });
    const body = JSON.parse(String(s.calls.at(-1)!.init.body));
    expect(body).toEqual({
      merchantRefundId: 'rf_0193abcd',
      originalMerchantOrderId: 'fee_abc',
      amount: 609_050,
    });
  });

  it('wrong keys: a clear message', async () => {
    const fetchImpl = (async () => new Response('{"code":"401"}', { status: 401 })) as typeof fetch;
    await expect(phonepe(keys(), fetchImpl, () => NOW).checkKeys()).rejects.toThrow(
      /refused the keys/,
    );
  });

  it('webhooks: Authorization = SHA256(username:password); completed, failed and refund events', () => {
    const gw = phonepe(keys(), phonepeServer(() => undefined).fetchImpl, () => NOW);
    const auth = createHash('sha256').update('hookuser:hookpass').digest('hex');
    const body = JSON.stringify({
      event: 'checkout.order.completed',
      payload: {
        orderId: 'OMO123',
        merchantOrderId: 'fee_abc',
        state: 'COMPLETED',
        amount: 609_050,
        paymentDetails: [
          {
            transactionId: 'T2',
            paymentMode: 'UPI_QR',
            amount: 609_050,
            state: 'COMPLETED',
            instrument: { type: 'ACCOUNT', maskedAccountNumber: 'XX1234' },
          },
        ],
      },
    });
    const ok = gw.parseWebhook(body, { authorization: auth });
    expect(ok?.event).toEqual({
      kind: 'captured',
      orderId: 'fee_abc',
      paymentId: 'T2',
      amountPaise: 609_050,
      method: 'upi',
    });
    expect(JSON.stringify(ok?.payload)).not.toContain('XX1234');
    expect(gw.parseWebhook(body, { authorization: 'deadbeef' })).toBeNull();
    expect(gw.parseWebhook(body, {})).toBeNull();
    const refund = JSON.stringify({
      event: 'pg.refund.completed',
      payload: {
        merchantRefundId: 'rf_1',
        originalMerchantOrderId: 'fee_abc',
        refundId: 'OMR1',
        state: 'COMPLETED',
        amount: 609_050,
      },
    });
    expect(gw.parseWebhook(refund, { authorization: auth })?.event).toEqual({
      kind: 'refund',
      paymentId: 'fee_abc',
      refundId: 'OMR1',
      status: 'processed',
      reason: null,
    });
    const failed = JSON.stringify({
      event: 'checkout.order.failed',
      payload: {
        merchantOrderId: 'fee_abc',
        state: 'FAILED',
        amount: 609_050,
        paymentDetails: [
          { transactionId: 'T3', amount: 609_050, state: 'FAILED', errorCode: 'PAYMENT_DECLINED' },
        ],
      },
    });
    expect(gw.parseWebhook(failed, { authorization: auth })?.event).toMatchObject({
      kind: 'failed',
      orderId: 'fee_abc',
      paymentId: 'T3',
      reason: 'PAYMENT_DECLINED',
    });
  });
});
