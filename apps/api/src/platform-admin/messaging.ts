import type { z } from 'zod';
import type {
  MessagingCreditCreateSchema,
  MessagingPlanPutSchema,
  MessagingView,
} from '@usms/shared';
import type { PlatformContext } from '../platform/context.js';
import { errors } from '../platform/errors/index.js';
import { tenant } from '../platform/tenant.js';
import { platformRepo } from './repo/platform.repo.js';
import type { OperatorPrincipal } from './service.js';

type Where = { ip: string | null };

/**
 * Messages on EakPustak's account, per school (communication.md §13 (19)–(25)): the plan (billed
 * per SMS part / email, or prepaid credits) and the credit packs. Operators only; nothing here
 * reads a school's own data.
 */
export function messagingService(ctx: PlatformContext) {
  const db = ctx.db;
  const P = <T>(fn: () => Promise<T>) => tenant.platform(fn);
  const audit = (
    who: OperatorPrincipal,
    action: string,
    w: Where,
    schoolId: string,
    detail: object,
  ) =>
    platformRepo.audit(db, {
      operatorId: who.operatorId,
      action,
      schoolId,
      detail: detail as never,
      ip: w.ip,
    });

  async function school(id: string) {
    const s = await P(() => platformRepo.school(db, id));
    if (!s) throw errors.notFound('School');
    return s;
  }

  async function view(schoolId: string): Promise<MessagingView> {
    await school(schoolId);
    const [plan, creditsLeft, month, credits] = await Promise.all([
      P(() => db.messagingPlan.findUnique({ where: { schoolId } })),
      ctx.messaging.balance(schoolId),
      ctx.messaging.month(schoolId),
      P(() =>
        db.messagingCredit.findMany({
          where: { schoolId, kind: { in: ['pack', 'adjust'] } },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
      ),
    ]);
    return {
      plan: plan
        ? {
            mode: plan.mode as 'billed' | 'credits',
            smsPartPaise: plan.smsPartPaise,
            emailPaise: plan.emailPaise,
            emailCredits: plan.emailCredits,
            note: plan.note,
            updatedAt: plan.updatedAt.toISOString(),
          }
        : null,
      creditsLeft,
      month,
      credits: credits.map((c) => ({
        id: c.id,
        kind: c.kind as 'pack' | 'adjust',
        credits: c.credits,
        pricePaise: c.pricePaise,
        reference: c.reference,
        note: c.note,
        createdAt: c.createdAt.toISOString(),
      })),
    };
  }

  return {
    view,

    async savePlan(
      who: OperatorPrincipal,
      schoolId: string,
      body: z.output<typeof MessagingPlanPutSchema>,
      w: Where,
    ) {
      await school(schoolId);
      const data = {
        mode: body.mode,
        smsPartPaise: body.mode === 'billed' ? body.smsPartPaise : 0,
        emailPaise: body.mode === 'billed' ? body.emailPaise : 0,
        emailCredits: body.mode === 'credits' ? body.emailCredits : 0,
        note: body.note,
        updatedBy: who.operatorId,
      };
      await P(async () => {
        const before = await db.messagingPlan.findUnique({ where: { schoolId } });
        await db.messagingPlan.upsert({
          where: { schoolId },
          create: { schoolId, ...data },
          update: data,
        });
        await audit(who, 'messaging.plan.save', w, schoolId, {
          before: before
            ? {
                mode: before.mode,
                smsPartPaise: before.smsPartPaise,
                emailPaise: before.emailPaise,
                emailCredits: before.emailCredits,
              }
            : null,
          after: {
            mode: data.mode,
            smsPartPaise: data.smsPartPaise,
            emailPaise: data.emailPaise,
            emailCredits: data.emailCredits,
          },
        });
      });
      return view(schoolId);
    },

    /** Back to the school's own accounts only; credits left stay for a later plan. */
    async removePlan(who: OperatorPrincipal, schoolId: string, w: Where) {
      await school(schoolId);
      await P(async () => {
        const n = await db.messagingPlan.deleteMany({ where: { schoolId } });
        if (!n.count) throw errors.notFound('Messaging plan');
        await audit(who, 'messaging.plan.remove', w, schoolId, {});
      });
      return view(schoolId);
    },

    async addCredits(
      who: OperatorPrincipal,
      schoolId: string,
      body: z.output<typeof MessagingCreditCreateSchema>,
      w: Where,
    ) {
      await school(schoolId);
      if (body.kind === 'adjust' && body.credits < 0) {
        const left = await ctx.messaging.balance(schoolId);
        if (left + body.credits < 0)
          throw errors.conflict(`Only ${left} credits are left; a correction can't go below zero.`);
      }
      await P(async () => {
        const row = await db.messagingCredit.create({
          data: {
            schoolId,
            kind: body.kind,
            credits: body.credits,
            pricePaise: body.kind === 'pack' ? body.pricePaise : null,
            reference: body.reference,
            note: body.note,
            createdBy: who.operatorId,
          },
        });
        await audit(who, `messaging.credits.${body.kind}`, w, schoolId, {
          id: row.id,
          credits: body.credits,
          pricePaise: row.pricePaise,
          reference: body.reference,
        });
      });
      return view(schoolId);
    },
  };
}
