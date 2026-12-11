import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../../../../platform/config/index.js';
import { httpSms } from './http-sms.js';
import { maskEmail, maskPhone } from './mask.js';
import { smtpEmail } from './smtp-email.js';
import type { ServiceConfig, Services } from '../../../../platform/services.js';

/**
 * Delivery of sign-in codes. One interface per channel; each provider is a driver chosen by
 * `SMS_DRIVER` / `EMAIL_DRIVER`. A new gateway = one file here + one case below (+ its env keys
 * in config). `core.notifications` gets a full channel router later and can reuse these drivers.
 */
export interface Sender {
  readonly enabled: boolean;
  send(to: string, text: string, opts?: SendOptions): Promise<void>;
}

/** Extras for messages other than sign-in codes (communication messages). */
export interface SendOptions {
  /** Email subject (default: the sign-in code subject). */
  subject?: string;
  /** SMS: the DLT-registered template id the text matches (Indian SMS rules). */
  dltTemplateId?: string;
  /** SMS: the DLT sender id (header), e.g. EKPSTK. */
  dltSenderId?: string;
  /** SMS: our id for this message, echoed back by delivery reports. */
  ref?: string;
  /** SMS: where the gateway posts the delivery report (signed link for this message). */
  callbackUrl?: string;
}

export type Channel = 'sms' | 'email';

/** Messages "sent" by the `memory` driver (tests read sign-in codes from here). */
export const smsOutbox: Array<{ to: string; text: string; at: Date; opts?: SendOptions }> = [];
export const emailOutbox: Array<{ to: string; text: string; at: Date; opts?: SendOptions }> = [];

const off: Sender = {
  enabled: false,
  async send() {
    throw new Error('channel is not configured');
  },
};

function memory(outbox: typeof smsOutbox): Sender {
  return {
    enabled: true,
    async send(to, text, opts) {
      outbox.push({ to, text, at: new Date(), ...(opts ? { opts } : {}) });
    },
  };
}

/** Development only (config refuses it in production). Address masked; the text is the code. */
function consoleSender(channel: Channel, log: FastifyBaseLogger): Sender {
  const mask = channel === 'sms' ? maskPhone : maskEmail;
  return {
    enabled: true,
    async send(to, text, opts) {
      // Sign-in codes are shown (that's the point in development); other messages may name a
      // child, so only their size is logged.
      log.warn(
        { to: mask(to) },
        opts
          ? `[${channel}:console] message of ${text.length} characters`
          : `[${channel}:console] ${text}`,
      );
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

/** What the platform console stores for each channel (ADR-025). */
export interface EmailSettings {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  from: string;
}
export interface SmsSettings {
  url: string;
}

/** Builds a sender from console settings, or null when they're incomplete. */
export function senderFromSettings(
  channel: Channel,
  cfg: ServiceConfig,
  log: FastifyBaseLogger,
): Sender | null {
  if (channel === 'email') {
    const s = cfg.settings as Partial<EmailSettings>;
    if (!s.host || !s.user || !s.from || !cfg.secret) return null;
    const port = s.port ?? 465;
    return smtpEmail(
      {
        host: s.host,
        port,
        secure: s.secure ?? port === 465,
        user: s.user,
        pass: cfg.secret,
        from: s.from,
      },
      log,
    );
  }
  const s = cfg.settings as Partial<SmsSettings>;
  if (!s.url) return null;
  return httpSms({ url: s.url, token: cfg.secret ?? undefined }, log);
}

/**
 * Per-school senders: the school's own setup from the platform console, else the platform
 * default, else `.env` (SMS_DRIVER / EMAIL_DRIVER). Call `services.refresh()` before reading
 * `enabled` so the cache is current. Built clients are reused until their settings change.
 */
export function createSenders(
  services: Services,
  config: Config,
  log: FastifyBaseLogger,
): Record<Channel, Sender> {
  const fallback = {
    sms: createSender('sms', config, log),
    email: createSender('email', config, log),
  };
  const built = new Map<string, Sender | null>();
  const pick = (channel: Channel): Sender => {
    const cfg = services.get(channel);
    if (!cfg) return fallback[channel];
    const key = `${channel}:${cfg.version}`;
    if (!built.has(key)) built.set(key, senderFromSettings(channel, cfg, log));
    return built.get(key) ?? off;
  };
  const dynamic = (channel: Channel): Sender => ({
    get enabled() {
      return pick(channel).enabled;
    },
    send: (to, text, opts) => pick(channel).send(to, text, opts),
  });
  return { sms: dynamic('sms'), email: dynamic('email') };
}

/** Platform console "Send test": the given settings (or `.env` when null) send one message. */
export async function sendTestMessage(
  channel: Channel,
  cfg: ServiceConfig | null,
  config: Config,
  log: FastifyBaseLogger,
  to: string,
) {
  const sender = cfg ? senderFromSettings(channel, cfg, log) : createSender(channel, config, log);
  if (!sender?.enabled) throw new Error('This service isn’t set up completely.');
  await sender.send(
    to,
    channel === 'sms'
      ? 'Test message from EakPustak Gurukul: text messages are working.'
      : 'Test message from EakPustak Gurukul: email is working. Sign-in codes will arrive like this.',
  );
}
