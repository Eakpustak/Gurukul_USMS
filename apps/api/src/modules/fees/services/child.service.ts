import {
  FEES_FLAGS,
  todayIst,
  type ChildFees,
  type FeeReceipt,
  type PaymentMode,
  type PaymentStatus,
} from '@usms/shared';
import type { PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { isGuardianOf } from '../../students/index.js';
import { paymentsRepo } from '../repo/payments.repo.js';
import { duesService } from './dues.service.js';
import { onlineService } from './online.service.js';
import { paymentsService } from './payments.service.js';

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Parents' view of their own children's fees (fees slice 8, flag `fees.parent_view`). Only a
 * linked guardian sees a child (others get 404). Concessions show as an amount only; cancelled
 * receipts are marked without the reason; internal notes stay with staff.
 */
export function childService(ctx: PlatformContext) {
  const dues = duesService(ctx);
  const pay = paymentsService(ctx);
  const online = onlineService(ctx);

  async function guard(who: Principal, studentId: string) {
    if (!ctx.registry.flag(FEES_FLAGS.parentView))
      throw new AppError('FORBIDDEN', 403, "The school hasn't shared fees in the app yet.");
    if (!(await isGuardianOf(ctx.db, who.userId, studentId))) throw errors.notFound('Student');
  }

  return {
    async fees(who: Principal, studentId: string, yearId?: string): Promise<ChildFees> {
      await guard(who, studentId);
      const d = await dues.studentDues(who, studentId, yearId);
      const receipts = await paymentsRepo.list(ctx.db, { studentId, yearId: d.year.id }, 200);
      return {
        student: { id: d.student.id, firstName: d.student.name.split(' ')[0] ?? d.student.name },
        year: d.year,
        today: todayIst(),
        owedTodayPaise: d.owedTodayPaise,
        creditPaise: d.creditPaise,
        pendingPaise: d.pendingPaise,
        installments: d.dues.map((x) => {
          // A one-off charge has no head lines: it is its own line (slice 13).
          const lines =
            x.kind !== 'installment'
              ? [{ name: x.installment.name, periods: 1, grossPaise: x.totalPaise }]
              : x.lines.map((l) => ({
                  name: l.name,
                  periods: l.periods,
                  grossPaise: l.amountPaise * l.periods,
                }));
          const grossPaise = lines.reduce((t, l) => t + l.grossPaise, 0);
          return {
            name: x.installment.name,
            dueOn: x.installment.dueOn,
            lines,
            grossPaise,
            concessionPaise: grossPaise - x.totalPaise,
            totalPaise: x.totalPaise,
            kind: x.kind,
            reducedPaise: x.reducedPaise,
            paidPaise: x.paidPaise,
            outstandingPaise: x.outstandingPaise,
            fine: {
              status: x.fine.status,
              paise: x.fine.paise,
              daysLate: x.fine.daysLate,
              outstandingPaise: x.fine.outstandingPaise,
              waived: x.fine.waivedAll,
            },
          };
        }),
        receipts: receipts.map((r) => ({
          id: r.id,
          receiptNo: r.receiptNo,
          receivedOn: ymd(r.receivedOn),
          mode: r.mode as PaymentMode,
          amountPaise: r.amountPaise,
          status: r.status as PaymentStatus,
        })),
        online: await online.forChild(who, studentId, d.year.id),
      };
    },

    /** A receipt of the child's, as printed, without internal notes or the cancel reason. */
    async receipt(who: Principal, studentId: string, paymentId: string): Promise<FeeReceipt> {
      await guard(who, studentId);
      const r = await pay.receipt(paymentId).catch(() => null);
      if (!r || r.student?.id !== studentId) throw errors.notFound('Receipt');
      return {
        ...r,
        note: null,
        bounceNote: null,
        cancelReason: null,
        cancelledBy: null,
        clearedBy: null,
        refund: r.refund ? { ...r.refund, failureReason: null } : null,
      };
    },
  };
}
