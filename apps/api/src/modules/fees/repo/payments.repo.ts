import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

const withAllocations = {
  allocations: {
    // Payments against a withdrawn (void) fine no longer count.
    where: { OR: [{ fineId: null }, { fine: { status: 'active' } }] },
    select: {
      dueId: true,
      fineId: true,
      amountPaise: true,
      due: { select: { name: true, dueOn: true } },
      fine: {
        select: {
          due: { select: { id: true, name: true, dueOn: true } },
        },
      },
    },
  },
  refund: {
    select: { id: true, amountPaise: true, status: true, failureReason: true, updatedAt: true },
  },
} satisfies Prisma.FeePaymentInclude;

export type PaymentRow = NonNullable<Awaited<ReturnType<typeof paymentsRepo.find>>>;

/** Counter payments (`fees_payments`) and their allocations to dues. */
export const paymentsRepo = {
  find(db: Q, id: string) {
    return db.feePayment.findUnique({ where: { id }, include: withAllocations });
  },

  findByKey(db: Q, idempotencyKey: string) {
    return db.feePayment.findFirst({ where: { idempotencyKey }, include: withAllocations });
  },

  list(
    db: Q,
    where: { status?: string; on?: Date; studentId?: string; yearId?: string },
    take: number,
  ) {
    return db.feePayment.findMany({
      where: {
        // Carries between years (slice 14) and opening balances (slice 16) are not receipts.
        mode: { notIn: ['carry', 'opening'] },
        ...(where.status ? { status: where.status } : {}),
        ...(where.on ? { receivedOn: where.on } : {}),
        ...(where.studentId ? { studentId: where.studentId } : {}),
        ...(where.yearId ? { academicYearId: where.yearId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take,
      include: withAllocations,
    });
  },

  countPending(db: Q) {
    return db.feePayment.count({ where: { status: 'pending' } });
  },

  receiptTaken(db: Q, receiptNo: string) {
    return db.feePayment
      .findFirst({ where: { receiptNo }, select: { id: true } })
      .then((r) => r !== null);
  },

  /** Paid admission form fees of these applications (admissions.md §13 (29)). */
  formFeesOf(db: Q, applicationIds: string[]) {
    if (!applicationIds.length) return Promise.resolve([]);
    return db.feePayment.findMany({
      where: { purpose: 'admission_form', status: 'paid', applicationId: { in: applicationIds } },
      select: {
        id: true,
        applicationId: true,
        receiptNo: true,
        amountPaise: true,
        mode: true,
        paidAt: true,
      },
    });
  },

  /** Serialises an application's form fee (held until the transaction ends). */
  async lockApplication(tx: Tx, applicationId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`fees:form:${applicationId}`}))`;
  },

  /** Serialises money changes for one student (held until the transaction ends). */
  async lockStudent(tx: Tx, studentId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`fees:${studentId}`}))`;
  },

  create(
    tx: Tx,
    data: {
      /** Null only for an admission form fee (`purpose`). */
      studentId: string | null;
      yearId: string;
      purpose?: 'fees' | 'admission_form';
      applicationId?: string | null;
      receivedFrom?: string | null;
      forText?: string | null;
      mode: string;
      amountPaise: number;
      reference: string | null;
      bankName: string | null;
      instrumentDate: Date | null;
      note: string | null;
      status: string;
      receiptNo: string | null;
      receivedOn: Date;
      idempotencyKey: string;
      collectedBy: string | null;
      paidAt: Date | null;
      /** Online payments only. */
      feePaise?: number;
      gateway?: string | null;
      gatewayMethod?: string | null;
    },
  ) {
    const { yearId, ...rest } = data;
    return tx.feePayment.create({ data: { ...rest, academicYearId: yearId } });
  },

  /** Moves a payment on only if it is still in `from` (guards against double clicks). */
  async transition(tx: Tx, id: string, from: string, data: Record<string, unknown>) {
    const r = await tx.feePayment.updateMany({ where: { id, status: from }, data });
    return r.count === 1;
  },

  addLedger(
    tx: Tx,
    e: {
      studentId: string;
      yearId: string;
      kind:
        | 'payment'
        | 'reversal'
        | 'fine'
        | 'waiver'
        | 'fine_void'
        | 'carry_out'
        | 'carry_in'
        | 'refund'
        | 'opening';
      amountPaise: number;
      description: string;
      refType?: string;
      refId: string;
      createdBy: string | null;
    },
  ) {
    return tx.feeLedgerEntry.create({
      data: {
        studentId: e.studentId,
        academicYearId: e.yearId,
        kind: e.kind,
        amountPaise: e.amountPaise,
        description: e.description,
        refType: e.refType ?? 'fee_payment',
        refId: e.refId,
        createdBy: e.createdBy,
      },
    });
  },

  /** A student's raised dues in a year, oldest due first, with what paid receipts cover. */
  duesWithPaid(db: Q, studentId: string, yearId: string) {
    return db.feeDue.findMany({
      where: { studentId, academicYearId: yearId },
      orderBy: [{ dueOn: 'asc' }, { raisedAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        totalPaise: true,
        reducedPaise: true,
        allocations: {
          where: { payment: { status: 'paid' } },
          select: { amountPaise: true },
        },
      },
    });
  },

  /** Paid payments of a student and year, oldest first, with what they already cover. */
  paidWithAllocated(db: Q, studentId: string, yearId: string) {
    return db.feePayment.findMany({
      where: { studentId, academicYearId: yearId, status: 'paid' },
      orderBy: [{ paidAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        amountPaise: true,
        allocations: {
          where: { OR: [{ fineId: null }, { fine: { status: 'active' } }] },
          select: { amountPaise: true },
        },
      },
    });
  },

  /** What each paid payment has on a due (net of releases), newest payment first. */
  async paidOnDue(db: Q, dueId: string) {
    const rows = await db.feePaymentAllocation.findMany({
      where: { dueId, payment: { status: 'paid' } },
      select: { paymentId: true, amountPaise: true, payment: { select: { paidAt: true } } },
    });
    const by = new Map<string, { paymentId: string; amountPaise: number; at: number }>();
    for (const r of rows) {
      const x = by.get(r.paymentId) ?? {
        paymentId: r.paymentId,
        amountPaise: 0,
        at: r.payment.paidAt?.getTime() ?? 0,
      };
      x.amountPaise += r.amountPaise;
      by.set(r.paymentId, x);
    }
    return [...by.values()].sort((a, b) => b.at - a.at || b.paymentId.localeCompare(a.paymentId));
  },

  addAllocations(
    tx: Tx,
    rows: Array<{
      paymentId: string;
      dueId: string | null;
      fineId?: string | null;
      amountPaise: number;
    }>,
  ) {
    return rows.length ? tx.feePaymentAllocation.createMany({ data: rows }) : null;
  },

  pendingPaise(db: Q, studentId: string, yearId: string) {
    return db.feePayment
      .aggregate({
        where: { studentId, academicYearId: yearId, status: 'pending' },
        _sum: { amountPaise: true },
      })
      .then((r) => r._sum.amountPaise ?? 0);
  },

  balancePaise(db: Q, studentId: string, yearId: string) {
    return db.feeLedgerEntry
      .aggregate({
        where: { studentId, academicYearId: yearId },
        _sum: { amountPaise: true },
      })
      .then((r) => r._sum.amountPaise ?? 0);
  },

  /** Students of a year who have a paid payment (they may hold credit). */
  async studentsWithPaid(db: Q, yearId: string, studentIds: string[]) {
    if (!studentIds.length) return [];
    const rows = await db.feePayment.findMany({
      where: { academicYearId: yearId, status: 'paid', studentId: { in: studentIds } },
      distinct: ['studentId'],
      select: { studentId: true },
    });
    return rows.flatMap((r) => (r.studentId ? [r.studentId] : []));
  },
};
