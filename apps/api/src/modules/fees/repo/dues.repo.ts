import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

/** Raised dues (`fees_dues` + `_lines`) and the student ledger (`fees_ledger_entries`). */
export const duesRepo = {
  /** Students already raised for an installment, with their totals. */
  raisedFor(db: Q, installmentId: string) {
    return db.feeDue.findMany({
      where: { installmentId },
      select: { studentId: true, totalPaise: true },
    });
  },

  /** Count and total raised per installment. */
  async raisedByInstallment(db: Q, installmentIds: string[]) {
    if (!installmentIds.length) return new Map<string, { count: number; paise: number }>();
    const rows = await db.feeDue.groupBy({
      by: ['installmentId'],
      where: { installmentId: { in: installmentIds } },
      _count: { _all: true },
      _sum: { totalPaise: true },
    });
    return new Map(
      rows.map((r) => [r.installmentId, { count: r._count._all, paise: r._sum.totalPaise ?? 0 }]),
    );
  },

  countForInstallment(db: Q, installmentId: string) {
    return db.feeDue.count({ where: { installmentId } });
  },

  countLinesForHead(db: Q, headId: string) {
    return db.feeDueLine.count({ where: { headId } });
  },

  /** Inserts dues, their lines and one ledger entry each. Unique (student, installment). */
  async raise(
    tx: Tx,
    input: {
      installmentId: string;
      yearId: string;
      /** The installment's name and due date, copied onto each due. */
      name: string;
      dueOn: Date;
      description: string;
      actorId: string | null;
      dues: Array<{
        studentId: string;
        classLabel: string;
        totalPaise: number;
        lines: Array<{
          headId: string;
          name: string;
          periods: number;
          amountPaise: number;
          offPaise: number;
          totalPaise: number;
        }>;
        /** Transport / hostel months charged on this due. */
        months?: Array<{ month: string; farePaise: number; source: 'transport' | 'hostel' }>;
      }>;
    },
  ) {
    const created = await tx.feeDue.createManyAndReturn({
      data: input.dues.map((d) => ({
        studentId: d.studentId,
        installmentId: input.installmentId,
        academicYearId: input.yearId,
        name: input.name,
        dueOn: input.dueOn,
        classLabel: d.classLabel,
        totalPaise: d.totalPaise,
        raisedBy: input.actorId,
      })),
      select: { id: true, studentId: true },
    });
    const idOf = new Map(created.map((c) => [c.studentId, c.id]));
    await tx.feeDueLine.createMany({
      data: input.dues.flatMap((d) =>
        d.lines.map((l) => ({
          dueId: idOf.get(d.studentId)!,
          headId: l.headId,
          headName: l.name,
          periods: l.periods,
          amountPaise: l.amountPaise,
          offPaise: l.offPaise,
          totalPaise: l.totalPaise,
        })),
      ),
    });
    await tx.feeLedgerEntry.createMany({
      data: input.dues.map((d) => ({
        studentId: d.studentId,
        academicYearId: input.yearId,
        kind: 'due',
        amountPaise: d.totalPaise,
        description: input.description,
        refType: 'fee_due',
        refId: idOf.get(d.studentId)!,
        createdBy: input.actorId,
      })),
    });
    // Transport and hostel months charged on these dues (transport.md §13 (10)–(14), hostel.md §13 (2)).
    const months = input.dues.flatMap((d) =>
      (d.months ?? []).map((m) => ({
        source: m.source,
        studentId: d.studentId,
        academicYearId: input.yearId,
        month: m.month,
        farePaise: m.farePaise,
        dueId: idOf.get(d.studentId)!,
      })),
    );
    if (months.length) await tx.feeTransportMonth.createMany({ data: months });
    return created.length;
  },

  /** Transport (or hostel) months already charged in a year, per student. */
  async transportCharged(
    db: Q,
    yearId: string,
    source: 'transport' | 'hostel' = 'transport',
  ): Promise<Map<string, Set<string>>> {
    const rows = await db.feeTransportMonth.findMany({
      where: { academicYearId: yearId, source },
      select: { studentId: true, month: true },
    });
    const out = new Map<string, Set<string>>();
    for (const r of rows) {
      const set = out.get(r.studentId) ?? new Set<string>();
      set.add(r.month);
      out.set(r.studentId, set);
    }
    return out;
  },

  /** Keep installment dues' copied name and due date in step with the installment. */
  syncInstallment(tx: Tx, installmentId: string, data: { name: string; dueOn: Date }) {
    return tx.feeDue.updateMany({ where: { installmentId }, data });
  },

  /** A student's raised dues in a year (by due date) with lines. */
  duesOf(db: Q, studentId: string, yearId: string) {
    return db.feeDue.findMany({
      where: { studentId, academicYearId: yearId },
      orderBy: [{ dueOn: 'asc' }, { raisedAt: 'asc' }, { id: 'asc' }],
      include: {
        installment: { select: { id: true, name: true, dueOn: true } },
        lines: { orderBy: { headName: 'asc' } },
      },
    });
  },

  ledgerOf(db: Q, studentId: string, yearId: string) {
    return db.feeLedgerEntry.findMany({
      where: { studentId, academicYearId: yearId },
      orderBy: [{ at: 'asc' }, { id: 'asc' }],
    });
  },
};
