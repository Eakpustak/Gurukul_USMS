import type { FastifyBaseLogger } from 'fastify';
import nodemailer from 'nodemailer';
import type { Sender } from './index.js';
import { maskEmail } from './mask.js';

/**
 * Email over SMTP (Zoho: smtp.zoho.in:465, Gmail Workspace: smtp.gmail.com:465, SES…).
 * One pooled connection; the code is in the body, never in the log.
 */
export function smtpEmail(
  opts: { host: string; port: number; secure: boolean; user: string; pass: string; from: string },
  log: FastifyBaseLogger,
): Sender {
  const transport = nodemailer.createTransport({
    host: opts.host,
    port: opts.port,
    secure: opts.secure,
    auth: { user: opts.user, pass: opts.pass },
    pool: true,
    maxConnections: 2,
    connectionTimeout: 10_000,
    socketTimeout: 15_000,
  });
  return {
    enabled: true,
    async send(to, text, sendOpts) {
      try {
        await transport.sendMail({
          from: opts.from,
          to,
          subject: sendOpts?.subject ?? 'Your EakPustak Gurukul sign-in code',
          text,
        });
      } catch (err) {
        log.error(
          { to: maskEmail(to), err: (err as Error).message },
          'smtp server refused the message',
        );
        throw err;
      }
    },
  };
}
