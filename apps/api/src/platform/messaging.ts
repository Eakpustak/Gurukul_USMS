import { todayIst } from '@usms/shared';
import type { Db } from './db/index.js';
import { tenant } from './tenant.js';

export type MessagingMode = 'billed' | 'credits';

export interface MessagingPlanView {
  mode: MessagingMode;
  smsPartPaise: number;
  emailPaise: number;
  emailCredits: number;
}

/** Price of one unit (an SMS part or an email) on a plan: paise (billed) or credits. */
export const unitPrice = (plan: MessagingPlanView, channel: 'sms' | 'email') =>
  plan.mode === 'billed'
    ? channel === 'sms'
      ? plan.smsPartPaise
      : plan.emailPaise
    : channel === 'sms'
      ? 1
      : plan.emailCredits;

/** First day of the IST month of `d`, as a date column value. */
const monthOf = (d: Date) => new Date(`${todayIst(d).slice(0, 7)}-01T00:00:00Z`);

/**
 * Messages on EakPustak's account (communication.md §13 (19)–(25)). Plans, the credit ledger and
 * usage are platform tables the request role can't read, so every call runs outside the school
 * (`tenant.platform`) and takes the school id explicitly. Holds and settlements per message are
 * written so that calling them again changes nothing.
 */
export class Messaging {
  constructor(private readonly db: Db) {}

  private P<T>(fn: () => Promise<T>) {
    return tenant.platform(fn);
  }

  plan(schoolId: string): Promise<MessagingPlanView | null> {
    return this.P(async () => {
      const p = await this.db.messagingPlan.findUnique({ where: { schoolId } });
      return p
        ? {
            mode: p.mode as MessagingMode,
            smsPartPaise: p.smsPartPaise,
            emailPaise: p.emailPaise,
            emailCredits: p.emailCredits,
          }
        : null;
    });
  }

  balance(schoolId: string): Promise<number> {
    return this.P(async () => {
      const r = await this.db.messagingCredit.aggregate({
        where: { schoolId },
        _sum: { credits: true },
      });
      return r._sum.credits ?? 0;
    });
  }

  /**
   * Holds `credits` for a message if the balance covers them (one school at a time, under an
   * advisory lock). Returns what is left after the hold, or null when there aren't enough.
   */
  hold(schoolId: string, messageId: string, credits: number): Promise<number | null> {
    return this.P(() =>
      this.db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`messaging:${schoolId}`}))`;
        const r = await tx.messagingCredit.aggregate({
          where: { schoolId },
          _sum: { credits: true },
        });
        const left = r._sum.credits ?? 0;
        if (credits > left) return null;
        if (credits > 0) {
          await tx.messagingCredit.create({
            data: { schoolId, kind: 'hold', credits: -credits, messageId },
          });
        }
        return left - credits;
      }),
    );
  }

  /**
   * A message has finished (or failed to be created: `units` 0): record its usage and bring its
   * credits to what was really used. Safe to call again (e.g. after "send failed again").
   */
  settle(
    schoolId: string,
    m: { messageId: string; channel: 'sms' | 'email'; createdAt: Date; units: number },
  ): Promise<void> {
    return this.P(async () => {
      // A message's mode and price are fixed when it is first settled, so sending failed ones
      // again later can't reprice units already on an invoice (communication.md §13 (29)).
      // First time: the plan's price now; with no plan, free.
      const before = await this.db.messagingUsage.findUnique({ where: { messageId: m.messageId } });
      const plan = before ? null : await this.db.messagingPlan.findUnique({ where: { schoolId } });
      const mode = (before?.mode ?? plan?.mode ?? 'credits') as MessagingMode;
      const price = before
        ? before.unitPrice
        : plan
          ? unitPrice(
              {
                mode,
                smsPartPaise: plan.smsPartPaise,
                emailPaise: plan.emailPaise,
                emailCredits: plan.emailCredits,
              },
              m.channel,
            )
          : 0;
      // Credits: whatever the message holds beyond what it used goes back (or is taken).
      const net = await this.db.messagingCredit.aggregate({
        where: { messageId: m.messageId },
        _sum: { credits: true },
      });
      const held = net._sum.credits ?? 0;
      const used = mode === 'credits' ? m.units * price : 0;
      const diff = -used - held;
      if (diff !== 0) {
        await this.db.messagingCredit.create({
          data: {
            schoolId,
            kind: diff > 0 ? 'release' : 'hold',
            credits: diff,
            messageId: m.messageId,
          },
        });
      }
      if (!m.units && !before) return;
      const data = {
        channel: m.channel,
        mode,
        units: m.units,
        unitPrice: price,
        amountPaise: mode === 'billed' ? m.units * price : 0,
        credits: used,
      };
      await this.db.messagingUsage.upsert({
        where: { messageId: m.messageId },
        create: { messageId: m.messageId, schoolId, month: monthOf(m.createdAt), ...data },
        update: data,
      });
    });
  }

  /** Units, amount and credits used in the IST month containing `on`, per channel. */
  month(schoolId: string, on = new Date()) {
    return this.P(async () => {
      const rows = await this.db.messagingUsage.groupBy({
        by: ['channel'],
        where: { schoolId, month: monthOf(on) },
        _sum: { units: true, amountPaise: true, credits: true },
      });
      const pick = (c: 'sms' | 'email') => {
        const r = rows.find((x) => x.channel === c);
        return {
          units: r?._sum.units ?? 0,
          amountPaise: r?._sum.amountPaise ?? 0,
          credits: r?._sum.credits ?? 0,
        };
      };
      return { month: todayIst(on).slice(0, 7), sms: pick('sms'), email: pick('email') };
    });
  }
}
