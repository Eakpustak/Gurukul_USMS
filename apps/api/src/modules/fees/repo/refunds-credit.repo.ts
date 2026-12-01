import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

export type CreditRefundRow = NonNullable<Awaited<ReturnType<typeof creditRefundsRepo.find>>>;

/** Refunds of advance credit (`fees_credit_refunds`, slice 15). */
export const creditRefundsRepo = {
  find(db: Q, id: string) {
    return db.feeCreditRefund.findUnique({ where: { id } });
  },

  list(db: Q, where: { status?: string; studentId?: string }, take: number) {
    return db.feeCreditRefund.findMany({
      where: {
        ...(where.status ? { status: where.status } : {}),
        ...(where.studentId ? { studentId: where.studentId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take,
    });
  },

  count(db: Q, status: string) {
    return db.feeCreditRefund.count({ where: { status } });
  },

  /** Refunds asked for and not decided yet (they don't hold the credit until approved). */
  pendingPaise(db: Q, studentId: string, yearId: string) {
    return db.feeCreditRefund
      .aggregate({
        where: { studentId, academicYearId: yearId, status: 'pending' },
        _sum: { amountPaise: true },
      })
      .then((r) => r._sum.amountPaise ?? 0);
  },

  create(
    tx: Tx,
    data: {
      studentId: string;
      yearId: string;
      amountPaise: number;
      mode: string;
      reason: string;
      requestedBy: string | null;
    },
  ) {
    const { yearId, ...rest } = data;
    return tx.feeCreditRefund.create({ data: { ...rest, academicYearId: yearId } });
  },

  async transition(tx: Tx, id: string, from: string[], data: Record<string, unknown>) {
    const r = await tx.feeCreditRefund.updateMany({ where: { id, status: { in: from } }, data });
    return r.count === 1;
  },

  /** The due that holds the credit (no installment, never fined). */
  addDue(
    tx: Tx,
    d: {
      studentId: string;
      yearId: string;
      name: string;
      dueOn: Date;
      classLabel: string;
      amountPaise: number;
      raisedBy: string | null;
    },
  ) {
    return tx.feeDue.create({
      data: {
        studentId: d.studentId,
        kind: 'refund',
        installmentId: null,
        academicYearId: d.yearId,
        name: d.name,
        dueOn: d.dueOn,
        classLabel: d.classLabel,
        totalPaise: d.amountPaise,
        raisedBy: d.raisedBy,
      },
    });
  },

  /** Fully covered by the student's credit (paid allocations sum to its total). */
  async dueCovered(tx: Tx, dueId: string) {
    const due = await tx.feeDue.findUniqueOrThrow({
      where: { id: dueId },
      select: {
        totalPaise: true,
        allocations: { where: { payment: { status: 'paid' } }, select: { amountPaise: true } },
      },
    });
    return due.allocations.reduce((t, a) => t + a.amountPaise, 0) === due.totalPaise;
  },

  /** A withdrawn refund's due asks for nothing more (settle then releases the credit). */
  voidDue(tx: Tx, dueId: string) {
    return tx.$executeRaw`UPDATE fees_dues SET reduced_paise = total_paise WHERE id = ${dueId}::uuid`;
  },
};
