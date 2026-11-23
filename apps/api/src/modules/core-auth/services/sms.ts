import type { FastifyBaseLogger } from 'fastify';
import type { SmsDriver } from '../../../platform/config/index.js';

/**
 * Sends a text message. Only sign-in codes use it for now; `core.notifications` gets a channel
 * router with real providers later (PRD §12 Q6). Real drivers plug in behind this interface.
 */
export interface SmsSender {
  readonly enabled: boolean;
  send(to: string, text: string): Promise<void>;
}

/** Messages "sent" by the `memory` driver (tests read sign-in codes from here). */
export const smsOutbox: Array<{ to: string; text: string; at: Date }> = [];

const masked = (phone: string) => `******${phone.slice(-4)}`;

export function createSmsSender(driver: SmsDriver, log: FastifyBaseLogger): SmsSender {
  switch (driver) {
    case 'memory':
      return {
        enabled: true,
        async send(to, text) {
          smsOutbox.push({ to, text, at: new Date() });
        },
      };
    case 'console':
      // Development only (config refuses it in production). Phone masked; the text is the code.
      return {
        enabled: true,
        async send(to, text) {
          log.warn({ to: masked(to) }, `[sms:console] ${text}`);
        },
      };
    case 'none':
      return {
        enabled: false,
        async send() {
          throw new Error('SMS is not configured');
        },
      };
  }
}
