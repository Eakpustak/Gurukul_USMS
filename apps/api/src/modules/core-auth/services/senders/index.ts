import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../../../../platform/config/index.js';
import { httpSms } from './http-sms.js';
import { maskEmail, maskPhone } from './mask.js';
import { smtpEmail } from './smtp-email.js';

/**
 * Delivery of sign-in codes. One interface per channel; each provider is a driver chosen by
 * `SMS_DRIVER` / `EMAIL_DRIVER`. A new gateway = one file here + one case below (+ its env keys
 * in config). `core.notifications` gets a full channel router later and can reuse these drivers.
 */
export interface Sender {
  readonly enabled: boolean;
  send(to: string, text: string): Promise<void>;
}

export type Channel = 'sms' | 'email';

/** Messages "sent" by the `memory` driver (tests read sign-in codes from here). */
export const smsOutbox: Array<{ to: string; text: string; at: Date }> = [];
export const emailOutbox: Array<{ to: string; text: string; at: Date }> = [];

const off: Sender = {
  enabled: false,
  async send() {
    throw new Error('channel is not configured');
  },
};

function memory(outbox: typeof smsOutbox): Sender {
  return {
    enabled: true,
    async send(to, text) {
      outbox.push({ to, text, at: new Date() });
    },
  };
}

/** Development only (config refuses it in production). Address masked; the text is the code. */
function consoleSender(channel: Channel, log: FastifyBaseLogger): Sender {
  const mask = channel === 'sms' ? maskPhone : maskEmail;
  return {
    enabled: true,
    async send(to, text) {
      log.warn({ to: mask(to) }, `[${channel}:console] ${text}`);
    },
  };
}

export function createSender(channel: Channel, config: Config, log: FastifyBaseLogger): Sender {
  if (channel === 'sms') {
    switch (config.smsDriver) {
      case 'memory':
        return memory(smsOutbox);
      case 'console':
        return consoleSender('sms', log);
      case 'http':
        return httpSms({ url: config.SMS_HTTP_URL!, token: config.SMS_HTTP_TOKEN }, log);
      case 'none':
        return off;
    }
  }
  switch (config.emailDriver) {
    case 'memory':
      return memory(emailOutbox);
    case 'console':
      return consoleSender('email', log);
    case 'smtp':
      return smtpEmail(
        {
          host: config.SMTP_HOST!,
          port: config.SMTP_PORT,
          secure: config.SMTP_SECURE ?? config.SMTP_PORT === 465,
          user: config.SMTP_USER!,
          pass: config.SMTP_PASS!,
          from: config.SMTP_FROM!,
        },
        log,
      );
    case 'none':
      return off;
  }
}
