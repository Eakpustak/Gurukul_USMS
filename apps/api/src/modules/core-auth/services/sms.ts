import type { FastifyBaseLogger } from 'fastify';
import type { SmsDriver } from '../../../platform/config/index.js';

/**
 * Delivery of sign-in codes. One interface per channel; real providers (SMS gateway, WhatsApp,
 * SMTP/API email) plug in behind it once chosen (PRD §12 Q6). `core.notifications` gets a full
 * channel router later and can reuse these drivers.
 */
export interface Sender {
  readonly enabled: boolean;
  send(to: string, text: string): Promise<void>;
}

export type Channel = 'sms' | 'email';

/** Messages "sent" by the `memory` driver (tests read sign-in codes from here). */
export const smsOutbox: Array<{ to: string; text: string; at: Date }> = [];
export const emailOutbox: Array<{ to: string; text: string; at: Date }> = [];

const maskPhone = (phone: string) => `******${phone.slice(-4)}`;
const maskEmail = (email: string) => {
  const [user = '', domain = ''] = email.split('@');
  return `${user.slice(0, 1)}***@${domain}`;
};

export function createSender(channel: Channel, driver: SmsDriver, log: FastifyBaseLogger): Sender {
  const outbox = channel === 'sms' ? smsOutbox : emailOutbox;
  const mask = channel === 'sms' ? maskPhone : maskEmail;
  switch (driver) {
    case 'memory':
      return {
        enabled: true,
        async send(to, text) {
          outbox.push({ to, text, at: new Date() });
        },
      };
    case 'console':
      // Development only (config refuses it in production). Address masked; the text is the code.
      return {
        enabled: true,
        async send(to, text) {
          log.warn({ to: mask(to) }, `[${channel}:console] ${text}`);
        },
      };
    case 'none':
      return {
        enabled: false,
        async send() {
          throw new Error(`${channel} is not configured`);
        },
      };
  }
}
