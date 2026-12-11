import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Signed delivery-report links (communication slice 6): one per SMS, naming the school and the
 * delivery, so a gateway can report on that message and nothing else. The key is derived from
 * the server secret for this purpose only, so these links can't be swapped with other tokens.
 * They don't expire: providers report hours later, and a report changes only a status.
 */
export function createReportLinks(secret: string) {
  const key = createHmac('sha256', secret).update('usms/sms-report/v1').digest();
  const mac = (school: string, delivery: string) =>
    createHmac('sha256', key).update(`${school}.${delivery}`).digest('base64url');
  return {
    path: (school: string, delivery: string) =>
      `/api/v1/notices/messages/reports/${school}/${delivery}/${mac(school, delivery)}`,
    verify(school: string, delivery: string, sig: string) {
      const want = Buffer.from(mac(school, delivery));
      const got = Buffer.from(sig);
      return want.length === got.length && timingSafeEqual(want, got);
    },
  };
}
