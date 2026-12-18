import type { Db } from '../../../platform/db/index.js';
import type { Prisma } from '../../../platform/db/index.js';

const reportSelect = {
  id: true,
  studentId: true,
  purpose: true,
  forText: true,
  receivedFrom: true,
  academicYearId: true,
  receiptNo: true,
  mode: true,
  amountPaise: true,
  status: true,
  collectedBy: true,
  paidAt: true,
  cancelledAt: true,
  allocations: {
    where: { OR: [{ fineId: null }, { fine: { status: 'active' } }] },
    select: {
      amountPaise: true,
      fineId: true,
      dueId: true,
      due: { select: { lines: { select: { headId: true, headName: true, totalPaise: true } } } },
    },
  },
} satisfies Prisma.FeePaymentSelect;

export type ReportPayment = Awaited<ReturnType<typeof reportsRepo.countedBetween>>[number];

/** Reads for fee reports (slice 9). */
export const reportsRepo = {
  /** Receipts that counted (paid, or paid then cancelled) in [from, to). */
  countedBetween(db: Db, from: Date, to: Date) {
    return db.feePayment.findMany({
      where: {
        paidAt: { gte: from, lt: to },
        status: { in: ['paid', 'cancelled'] },
        mode: { notIn: ['carry', 'opening'] },
      },
      orderBy: { paidAt: 'asc' },
      select: reportSelect,
    });
  },

  /** A student's receipts still paid, received in [from, to) (a fee certificate). */
  paidByStudentBetween(db: Db, studentId: string, from: Date, to: Date) {
    return db.feePayment.findMany({
      where: {
        studentId,
        purpose: 'fees',
        status: 'paid',
        paidAt: { gte: from, lt: to },
        mode: { notIn: ['carry', 'opening'] },
      },
      orderBy: { paidAt: 'asc' },
      select: { ...reportSelect, feePaise: true },
    });
  },

  /** Receipts cancelled in [from, to). */
  /** Fee credit refunds paid out in [from, to) (income vs expense, cash basis). */
  creditRefundsPaidBetween(db: Db, from: Date, to: Date) {
    return db.feeCreditRefund.findMany({
      where: { status: 'paid', paidAt: { gte: from, lt: to } },
      select: { paidAt: true, amountPaise: true },
    });
  },

  cancelledBetween(db: Db, from: Date, to: Date) {
    return db.feePayment.findMany({
      where: { cancelledAt: { gte: from, lt: to }, status: 'cancelled' },
      orderBy: { cancelledAt: 'asc' },
      select: reportSelect,
    });
  },
};
