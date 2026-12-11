import type { FastifyBaseLogger } from 'fastify';
import type { Sender } from './index.js';
import { maskPhone } from './mask.js';

/**
 * Generic SMS gateway: `POST <url>` with JSON `{ to, text }` (plus `templateId` / `senderId`
 * for DLT-registered messages, `ref` and `callbackUrl` when a delivery report is wanted) and an
 * optional bearer token. The report is `POST <callbackUrl>` with `{ status, error? }`.
 * Fits a small relay in front of any provider (MSG91, Fast2SMS, an Android gateway…).
 * Never logs the message text (it holds the code) or the full number.
 */
export function httpSms(
  opts: { url: string; token?: string; timeoutMs?: number },
  log: FastifyBaseLogger,
): Sender {
  return {
    enabled: true,
    async send(to, text, sendOpts) {
      const res = await fetch(opts.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
        },
        body: JSON.stringify({
          to,
          text,
          ...(sendOpts?.dltTemplateId ? { templateId: sendOpts.dltTemplateId } : {}),
          ...(sendOpts?.dltSenderId ? { senderId: sendOpts.dltSenderId } : {}),
          ...(sendOpts?.ref ? { ref: sendOpts.ref } : {}),
          ...(sendOpts?.callbackUrl ? { callbackUrl: sendOpts.callbackUrl } : {}),
        }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
      });
      if (!res.ok) {
        log.error({ to: maskPhone(to), status: res.status }, 'sms gateway refused the message');
        throw new Error(`SMS gateway answered ${res.status}`);
      }
    },
  };
}
