import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

/** IST calendar day → [start, end) instants. */
export const istRange = (day: string) => {
  const start = new Date(`${day}T00:00:00+05:30`);
  return { gte: start, lt: new Date(start.getTime() + 86_400_000) };
};
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);

export type CloseRow = NonNullable<Awaited<ReturnType<typeof cashbookRepo.liveClose>>>;

/** Day books (`fees_cash_closes`, `fees_cash_outs`) and the payments they summarise. */
export const cashbookRepo = {
  liveClose(db: Q, collectorId: string, day: string) {
    return db.feeCashClose.findFirst({
      where: { collectorId, day: asDate(day), status: { not: 'reopened' } },
    });
  },

  findClose(db: Q, id: string) {
    return db.feeCashClose.findUnique({ where: { id } });
  },

  /** Live closes of a day, every collector. */
  closesOn(db: Q, day: string) {
    return db.feeCashClose.findMany({ where: { day: asDate(day), status: { not: 'reopened' } } });
  },

  /** The collector's most recent live close before a day (its counted cash carries forward). */
  lastCloseBefore(db: Q, collectorId: string, day: string) {
    return db.feeCashClose.findFirst({
      where: { collectorId, day: { lt: asDate(day) }, status: { not: 'reopened' } },
      orderBy: { day: 'desc' },
    });
  },

  /** Every day (before `day`) with a live close for the collector. */
  async closedDaysBefore(db: Q, collectorId: string, day: string) {
    const rows = await db.feeCashClose.findMany({
      where: { collectorId, day: { lt: asDate(day) }, status: { not: 'reopened' } },
      select: { day: true },
    });
    return new Set(rows.map((r) => r.day.toISOString().slice(0, 10)));
  },

  cashOutsOn(db: Q, collectorId: string, day: string) {
    return db.feeCashOut.findMany({
      where: { collectorId, day: asDate(day) },
      orderBy: { createdAt: 'asc' },
    });
  },

  addCashOut(
    tx: Tx,
    data: { collectorId: string; day: string; kind: string; amountPaise: number; note: string },
  ) {
    return tx.feeCashOut.create({ data: { ...data, day: asDate(data.day) } });
  },

  /** Payments that started to count on a day, by who took them (receipt issued that day). */
  paidOn(db: Q, day: string, collectorId?: string) {
    return db.feePayment.findMany({
      where: {
        paidAt: istRange(day),
        ...(collectorId ? { collectedBy: collectorId } : {}),
      },
      select: { collectedBy: true, mode: true, amountPaise: true },
    });
  },

  /** Cash receipts cancelled on a day, by who took them. */
  cashCancelledOn(db: Q, day: string, collectorId?: string) {
    return db.feePayment.findMany({
      where: {
        mode: 'cash',
        status: 'cancelled',
        cancelledAt: istRange(day),
        ...(collectorId ? { collectedBy: collectorId } : {}),
      },
      select: { collectedBy: true, amountPaise: true },
    });
  },

  /** Collectors with cash outs on a day. */
  async cashOutCollectorsOn(db: Q, day: string) {
    const rows = await db.feeCashOut.findMany({
      where: { day: asDate(day) },
      distinct: ['collectorId'],
      select: { collectorId: true },
    });
    return rows.map((r) => r.collectorId);
  },

  /**
   * Days before `day` on which the collector's cash moved (cash receipts, their cancellations,
   * cash outs): these must be closed, in order.
   */
  async cashDaysBefore(db: Q, collectorId: string, day: string) {
    const before = new Date(`${day}T00:00:00+05:30`);
    const rows = await db.$queryRaw<Array<{ d: Date }>>`
      SELECT DISTINCT (paid_at AT TIME ZONE 'Asia/Kolkata')::date AS d FROM fees_payments
        WHERE collected_by = ${collectorId}::uuid AND mode = 'cash' AND paid_at < ${before}
      UNION
      SELECT DISTINCT (cancelled_at AT TIME ZONE 'Asia/Kolkata')::date FROM fees_payments
        WHERE collected_by = ${collectorId}::uuid AND mode = 'cash' AND status = 'cancelled'
          AND cancelled_at < ${before}
      UNION
      SELECT DISTINCT day FROM fees_cash_outs
        WHERE collector_id = ${collectorId}::uuid AND day < ${asDate(day)}::date`;
    return rows.map((r) => r.d.toISOString().slice(0, 10)).sort();
  },

  createClose(
    tx: Tx,
    data: {
      collectorId: string;
      day: string;
      status: string;
      openingPaise: number;
      cashInPaise: number;
      cashCancelledPaise: number;
      cashOutPaise: number;
      expectedPaise: number;
      countedPaise: number;
      differencePaise: number;
      byMode: Array<{ mode: string; count: number; paise: number }>;
      totalPaise: number;
      reason: string | null;
    },
  ) {
    return tx.feeCashClose.create({ data: { ...data, day: asDate(data.day) } });
  },

  async transition(tx: Tx, id: string, from: string[], data: Record<string, unknown>) {
    const r = await tx.feeCashClose.updateMany({ where: { id, status: { in: from } }, data });
    return r.count === 1;
  },

  /** Serialises closing and cash movements for one collector. */
  async lockCollector(tx: Tx, collectorId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cash:${collectorId}`}))`;
  },
};
