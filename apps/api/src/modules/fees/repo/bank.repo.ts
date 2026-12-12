import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

const RECEIPT_MODES = ['upi', 'card', 'bank_transfer', 'cheque', 'online'];

/** Bank reconciliation (`fees_bank_*`, slice 17). */
export const bankRepo = {
  statementBySha(db: Q, sha: string) {
    return db.feeBankStatement.findFirst({ where: { fileSha256: sha }, select: { id: true } });
  },

  statements(db: Q, take: number) {
    return db.feeBankStatement.findMany({ orderBy: { createdAt: 'desc' }, take });
  },

  async period(db: Q) {
    const r = await db.feeBankStatement.aggregate({
      _min: { fromDate: true },
      _max: { toDate: true },
    });
    return r._min.fromDate && r._max.toDate ? { from: r._min.fromDate, to: r._max.toDate } : null;
  },

  async addStatement(
    tx: Tx,
    s: {
      fileName: string;
      fileSha256: string;
      fromDate: Date;
      toDate: Date;
      uploadedBy: string | null;
      lines: Array<{
        row: number;
        valueDate: Date;
        amountPaise: number;
        narration: string;
        reference: string;
        dedupeKey: string;
      }>;
    },
  ) {
    const existing = new Set(
      (
        await tx.feeBankLine.findMany({
          where: { dedupeKey: { in: s.lines.map((l) => l.dedupeKey) } },
          select: { dedupeKey: true },
        })
      ).map((r) => r.dedupeKey),
    );
    const seen = new Set<string>();
    const fresh = s.lines.filter((l) => {
      if (existing.has(l.dedupeKey) || seen.has(l.dedupeKey)) return false;
      seen.add(l.dedupeKey);
      return true;
    });
    const statement = await tx.feeBankStatement.create({
      data: {
        fileName: s.fileName,
        fileSha256: s.fileSha256,
        fromDate: s.fromDate,
        toDate: s.toDate,
        added: fresh.length,
        duplicates: s.lines.length - fresh.length,
        uploadedBy: s.uploadedBy,
      },
    });
    if (fresh.length)
      await tx.feeBankLine.createMany({
        data: fresh.map((l) => ({ ...l, statementId: statement.id })),
      });
    return { added: fresh.length, duplicates: s.lines.length - fresh.length };
  },

  lines(db: Q, status: string | undefined, take: number) {
    return db.feeBankLine.findMany({
      where: status ? { status } : {},
      orderBy: [{ valueDate: 'desc' }, { row: 'asc' }],
      take,
      include: { matches: true },
    });
  },

  unmatchedLines(db: Q) {
    return db.feeBankLine.findMany({
      where: { status: 'unmatched' },
      orderBy: { valueDate: 'asc' },
    });
  },

  line(db: Q, id: string) {
    return db.feeBankLine.findUnique({ where: { id }, include: { matches: true } });
  },

  counts(db: Q) {
    return db.feeBankLine.groupBy({ by: ['status'], _count: { _all: true } });
  },

  /** Receipts that should reach the bank, paid in [from, to) (instants). */
  receiptsBetween(db: Q, from: Date, to: Date) {
    return db.feePayment.findMany({
      where: { status: 'paid', mode: { in: RECEIPT_MODES }, paidAt: { gte: from, lt: to } },
      select: {
        id: true,
        receiptNo: true,
        mode: true,
        amountPaise: true,
        feePaise: true,
        reference: true,
        paidAt: true,
        studentId: true,
        forText: true,
        academicYearId: true,
      },
    });
  },

  receiptsByIds(db: Q, ids: string[]) {
    return db.feePayment.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        receiptNo: true,
        mode: true,
        amountPaise: true,
        feePaise: true,
        reference: true,
        paidAt: true,
        status: true,
        studentId: true,
        forText: true,
        academicYearId: true,
      },
    });
  },

  depositsBetween(db: Q, from: Date, to: Date) {
    return db.feeCashOut.findMany({
      where: { kind: 'bank_deposit', day: { gte: from, lte: to } },
      select: { id: true, collectorId: true, day: true, amountPaise: true, note: true, kind: true },
    });
  },

  depositsByIds(db: Q, ids: string[]) {
    return db.feeCashOut.findMany({
      where: { id: { in: ids } },
      select: { id: true, collectorId: true, day: true, amountPaise: true, note: true, kind: true },
    });
  },

  /** Payment / cash-out ids already found on a line, and those explained. */
  async taken(db: Q) {
    const [m, e] = await Promise.all([
      db.feeBankMatch.findMany({ select: { paymentId: true, cashOutId: true } }),
      db.feeBankExplained.findMany({ select: { paymentId: true, cashOutId: true, note: true } }),
    ]);
    return {
      matched: new Set(
        m.flatMap((x) => [x.paymentId, x.cashOutId]).filter((x): x is string => !!x),
      ),
      explained: new Map(e.flatMap((x) => [[x.paymentId ?? x.cashOutId!, x.note] as const])),
    };
  },

  match(
    tx: Tx,
    lineId: string,
    items: Array<{ paymentId: string | null; cashOutId: string | null; amountPaise: number }>,
    data: { chargesPaise: number; autoMatched: boolean; resolvedBy: string | null },
  ) {
    return Promise.all([
      tx.feeBankMatch.createMany({
        data: items.map((i) => ({ ...i, lineId, createdBy: data.resolvedBy })),
      }),
      tx.feeBankLine.update({
        where: { id: lineId },
        data: { status: 'matched', note: null, resolvedAt: new Date(), ...data },
      }),
    ]);
  },

  async reopen(tx: Tx, lineId: string) {
    await tx.feeBankMatch.deleteMany({ where: { lineId } });
    await tx.feeBankLine.update({
      where: { id: lineId },
      data: {
        status: 'unmatched',
        chargesPaise: 0,
        note: null,
        autoMatched: false,
        resolvedBy: null,
        resolvedAt: null,
      },
    });
  },

  async explainLine(tx: Tx, lineId: string, note: string, by: string | null) {
    const r = await tx.feeBankLine.updateMany({
      where: { id: lineId, status: 'unmatched' },
      data: { status: 'explained', note, resolvedBy: by, resolvedAt: new Date() },
    });
    return r.count === 1;
  },

  explainItem(
    tx: Tx,
    e: {
      paymentId: string | null;
      cashOutId: string | null;
      note: string;
      createdBy: string | null;
    },
  ) {
    return tx.feeBankExplained.create({ data: e });
  },
};
