import { todayIst } from '@usms/shared';
import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

/** Year-end carry forward (`fees_carry_forwards`, slice 14) and the bulk reads it needs. */
export const carryRepo = {
  /** Students with anything on a year's ledger. */
  async studentsOfYear(db: Q, yearId: string) {
    const rows = await db.feeLedgerEntry.findMany({
      where: { academicYearId: yearId },
      distinct: ['studentId'],
      select: { studentId: true },
    });
    return rows.map((r) => r.studentId);
  },

  /** Paid payments of a year with what they already cover (advance credit = the rest). */
  paidOfYear(db: Q, yearId: string) {
    return db.feePayment.findMany({
      where: { academicYearId: yearId, status: 'paid', purpose: 'fees' },
      select: {
        studentId: true,
        amountPaise: true,
        allocations: {
          where: { OR: [{ fineId: null }, { fine: { status: 'active' } }] },
          select: { amountPaise: true },
        },
      },
    });
  },

  async pendingOfYear(db: Q, yearId: string) {
    const rows = await db.feePayment.groupBy({
      by: ['studentId'],
      where: { academicYearId: yearId, status: 'pending', purpose: 'fees' },
      _sum: { amountPaise: true },
    });
    return new Map(rows.map((r) => [r.studentId!, r._sum.amountPaise ?? 0]));
  },

  carriedFrom(db: Q, yearId: string) {
    return db.feeCarryForward.findMany({
      where: { fromYearId: yearId },
      select: { kind: true, amountPaise: true },
    });
  },

  /** A carry payment: moves money between years; no receipt, no collector. */
  addPayment(tx: Tx, p: { studentId: string; yearId: string; amountPaise: number; key: string }) {
    const day = new Date(`${todayIst()}T00:00:00Z`);
    return tx.feePayment.create({
      data: {
        studentId: p.studentId,
        academicYearId: p.yearId,
        mode: 'carry',
        amountPaise: p.amountPaise,
        status: 'paid',
        receiptNo: null,
        receivedOn: day,
        idempotencyKey: p.key,
        collectedBy: null,
        paidAt: new Date(),
      },
    });
  },

  /** A carry due (no installment, never fined). */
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
        kind: 'carry',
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

  record(
    tx: Tx,
    r: {
      studentId: string;
      fromYearId: string;
      toYearId: string;
      kind: 'dues' | 'credit';
      amountPaise: number;
      paymentId: string;
      dueId: string;
      createdBy: string | null;
    },
  ) {
    return tx.feeCarryForward.create({ data: r });
  },
};
