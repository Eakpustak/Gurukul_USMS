import { todayIst } from '@usms/shared';
import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

const withRows = { rows: { orderBy: { row: 'asc' } } } as const;
export type OpeningBatchRow = NonNullable<Awaited<ReturnType<typeof openingRepo.find>>>;

/** Opening balances (`fees_opening_batches`, `fees_opening_balances`, slice 16). */
export const openingRepo = {
  find(db: Q, id: string) {
    return db.feeOpeningBatch.findUnique({ where: { id }, include: withRows });
  },

  list(db: Q, take: number) {
    return db.feeOpeningBatch.findMany({ orderBy: { createdAt: 'desc' }, take, include: withRows });
  },

  /** Students of a year with an opening balance applied, or waiting in a pending batch. */
  async taken(db: Q, yearId: string) {
    const rows = await db.feeOpeningBalance.findMany({
      where: {
        academicYearId: yearId,
        OR: [{ status: 'applied' }, { status: 'pending', batch: { status: 'pending' } }],
      },
      select: { studentId: true, status: true },
    });
    return new Map(rows.map((r) => [r.studentId, r.status]));
  },

  appliedFor(db: Q, studentId: string, yearId: string) {
    return db.feeOpeningBalance
      .count({ where: { studentId, academicYearId: yearId, status: 'applied' } })
      .then((n) => n > 0);
  },

  create(
    tx: Tx,
    b: {
      yearId: string;
      dueOn: Date;
      jobId: string;
      fileSha256: string;
      requestedBy: string | null;
      rows: Array<{ row: number; studentId: string; amountPaise: number; note: string | null }>;
    },
  ) {
    return tx.feeOpeningBatch.create({
      data: {
        academicYearId: b.yearId,
        dueOn: b.dueOn,
        jobId: b.jobId,
        fileSha256: b.fileSha256,
        requestedBy: b.requestedBy,
        rows: {
          create: b.rows.map((r) => ({ ...r, academicYearId: b.yearId })),
        },
      },
      include: withRows,
    });
  },

  async transition(tx: Q, id: string, from: string[], data: Record<string, unknown>) {
    const r = await tx.feeOpeningBatch.updateMany({ where: { id, status: { in: from } }, data });
    return r.count === 1;
  },

  markRow(tx: Tx, id: string, data: { status: string; dueId?: string; paymentId?: string }) {
    return tx.feeOpeningBalance.update({ where: { id }, data });
  },

  addDue(
    tx: Tx,
    d: {
      studentId: string;
      yearId: string;
      dueOn: Date;
      classLabel: string;
      amountPaise: number;
      raisedBy: string | null;
    },
  ) {
    return tx.feeDue.create({
      data: {
        studentId: d.studentId,
        kind: 'opening',
        installmentId: null,
        academicYearId: d.yearId,
        name: 'Opening balance',
        dueOn: d.dueOn,
        classLabel: d.classLabel,
        totalPaise: d.amountPaise,
        raisedBy: d.raisedBy,
      },
    });
  },

  /** Advance credit from before: like a carry, not a receipt (no number, no collector). */
  addPayment(tx: Tx, p: { studentId: string; yearId: string; amountPaise: number; key: string }) {
    return tx.feePayment.create({
      data: {
        studentId: p.studentId,
        academicYearId: p.yearId,
        mode: 'opening',
        amountPaise: p.amountPaise,
        status: 'paid',
        receiptNo: null,
        receivedOn: new Date(`${todayIst()}T00:00:00Z`),
        idempotencyKey: p.key,
        collectedBy: null,
        paidAt: new Date(),
      },
    });
  },
};
