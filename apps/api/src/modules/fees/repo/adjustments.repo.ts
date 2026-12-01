import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

const withDue = {
  due: { select: { name: true, dueOn: true } },
} as const;

export type AdjustmentRow = NonNullable<Awaited<ReturnType<typeof adjustmentsRepo.find>>>;

/** One-off charges and reductions of raised dues (`fees_adjustments`, slice 13). */
export const adjustmentsRepo = {
  find(db: Q, id: string) {
    return db.feeAdjustment.findUnique({ where: { id }, include: withDue });
  },

  list(db: Q, where: { status?: string; studentId?: string; yearId?: string }, take: number) {
    return db.feeAdjustment.findMany({
      where: {
        ...(where.status ? { status: where.status } : {}),
        ...(where.studentId ? { studentId: where.studentId } : {}),
        ...(where.yearId ? { academicYearId: where.yearId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take,
      include: withDue,
    });
  },

  countPending(db: Q) {
    return db.feeAdjustment.count({ where: { status: 'pending' } });
  },

  /** Reductions of a due still waiting for approval. */
  pendingReducePaise(db: Q, dueId: string) {
    return db.feeAdjustment
      .aggregate({
        where: { dueId, kind: 'reduce', status: 'pending' },
        _sum: { amountPaise: true },
      })
      .then((r) => r._sum.amountPaise ?? 0);
  },

  create(
    tx: Tx,
    data: {
      studentId: string;
      yearId: string;
      kind: 'charge' | 'reduce';
      dueId: string | null;
      name: string | null;
      dueOn: Date | null;
      amountPaise: number;
      reason: string;
      requestedBy: string | null;
    },
  ) {
    const { yearId, ...rest } = data;
    return tx.feeAdjustment.create({ data: { ...rest, academicYearId: yearId }, include: withDue });
  },

  async transition(tx: Tx, id: string, from: string[], data: Record<string, unknown>) {
    const r = await tx.feeAdjustment.updateMany({ where: { id, status: { in: from } }, data });
    return r.count === 1;
  },

  due(db: Q, id: string) {
    return db.feeDue.findUnique({
      where: { id },
      select: {
        id: true,
        studentId: true,
        academicYearId: true,
        name: true,
        dueOn: true,
        totalPaise: true,
        reducedPaise: true,
      },
    });
  },

  /** A charge's due (no installment, no lines) and its ledger entry. */
  async addCharge(
    tx: Tx,
    c: {
      studentId: string;
      yearId: string;
      name: string;
      dueOn: Date;
      classLabel: string;
      amountPaise: number;
      raisedBy: string | null;
      description: string;
      actorId: string | null;
    },
  ) {
    const due = await tx.feeDue.create({
      data: {
        studentId: c.studentId,
        kind: 'charge',
        installmentId: null,
        academicYearId: c.yearId,
        name: c.name,
        dueOn: c.dueOn,
        classLabel: c.classLabel,
        totalPaise: c.amountPaise,
        raisedBy: c.raisedBy,
      },
    });
    await tx.feeLedgerEntry.create({
      data: {
        studentId: c.studentId,
        academicYearId: c.yearId,
        kind: 'charge',
        amountPaise: c.amountPaise,
        description: c.description,
        refType: 'fee_due',
        refId: due.id,
        createdBy: c.actorId,
      },
    });
    return due;
  },

  /** Takes an approved reduction off a due (guarded: never below 0) and puts it on the ledger. */
  async reduce(
    tx: Tx,
    r: {
      dueId: string;
      studentId: string;
      yearId: string;
      amountPaise: number;
      adjustmentId: string;
      description: string;
      actorId: string | null;
    },
  ) {
    const n = await tx.$executeRaw`
      UPDATE fees_dues SET reduced_paise = reduced_paise + ${r.amountPaise}
      WHERE id = ${r.dueId}::uuid AND reduced_paise + ${r.amountPaise} <= total_paise`;
    if (n !== 1) return false;
    await tx.feeLedgerEntry.create({
      data: {
        studentId: r.studentId,
        academicYearId: r.yearId,
        kind: 'adjustment',
        amountPaise: -r.amountPaise,
        description: r.description,
        refType: 'fee_adjustment',
        refId: r.adjustmentId,
        createdBy: r.actorId,
      },
    });
    return true;
  },
};
