import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

const paidOnly = { payment: { status: 'paid' } } as const;

export type DueForFines = Awaited<ReturnType<typeof finesRepo.duesOf>>[number];

/** Late fines (`fees_fines`) and waivers, read together with a student's dues. */
export const finesRepo = {
  /**
   * A student's dues in a year, oldest due first, with what paid receipts cover, the active fine
   * (with its payments and waivers) and every waiver of the installment.
   */
  duesOf(db: Q, studentId: string, yearId: string) {
    return db.feeDue.findMany({
      where: { studentId, installment: { academicYearId: yearId } },
      orderBy: [{ installment: { dueOn: 'asc' } }, { raisedAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        totalPaise: true,
        raisedAt: true,
        installment: { select: { name: true, dueOn: true } },
        allocations: { where: paidOnly, select: { amountPaise: true } },
        fines: {
          where: { status: 'active' },
          select: {
            id: true,
            amountPaise: true,
            daysLate: true,
            allocations: { where: paidOnly, select: { amountPaise: true } },
            waivers: { select: { amountPaise: true, waivesAll: true } },
          },
        },
        waivers: { select: { amountPaise: true, waivesAll: true, fineId: true } },
      },
    });
  },

  /** Every student's dues of a year, as `duesOf` (for the defaulters list). */
  duesOfYear(db: Q, yearId: string) {
    return db.feeDue.findMany({
      where: { installment: { academicYearId: yearId } },
      orderBy: [{ installment: { dueOn: 'asc' } }, { raisedAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        studentId: true,
        totalPaise: true,
        raisedAt: true,
        installment: { select: { name: true, dueOn: true } },
        allocations: { where: paidOnly, select: { amountPaise: true } },
        fines: {
          where: { status: 'active' },
          select: {
            id: true,
            amountPaise: true,
            daysLate: true,
            allocations: { where: paidOnly, select: { amountPaise: true } },
            waivers: { select: { amountPaise: true, waivesAll: true } },
          },
        },
        waivers: { select: { amountPaise: true, waivesAll: true, fineId: true } },
      },
    });
  },

  /** Approved concession kinds per student in a year (for fine exemptions). */
  async approvedKindsOfYear(db: Q, yearId: string) {
    const rows = await db.feeConcession.findMany({
      where: { academicYearId: yearId, status: 'approved' },
      select: { studentId: true, kind: true },
    });
    const out = new Map<string, Set<string>>();
    for (const r of rows) out.set(r.studentId, (out.get(r.studentId) ?? new Set()).add(r.kind));
    return out;
  },

  /** Kinds of the student's approved concessions in a year (for fine exemptions). */
  async approvedKinds(db: Q, studentId: string, yearId: string) {
    const rows = await db.feeConcession.findMany({
      where: { studentId, academicYearId: yearId, status: 'approved' },
      select: { kind: true },
    });
    return new Set(rows.map((r) => r.kind));
  },

  createFine(
    tx: Tx,
    data: {
      studentId: string;
      dueId: string;
      grossPaise: number;
      waivedPaise: number;
      amountPaise: number;
      daysLate: number;
      rule: object;
    },
  ) {
    return tx.feeFine.create({ data: { ...data, status: 'active' } });
  },

  voidFine(tx: Tx, id: string) {
    return tx.feeFine.updateMany({
      where: { id, status: 'active' },
      data: { status: 'void', voidedAt: new Date() },
    });
  },

  addWaiver(
    tx: Tx,
    data: {
      dueId: string;
      fineId: string | null;
      amountPaise: number | null;
      waivesAll: boolean;
      reason: string;
      createdBy: string | null;
    },
  ) {
    return tx.feeFineWaiver.create({ data });
  },

  findDue(db: Q, id: string) {
    return db.feeDue.findUnique({
      where: { id },
      select: {
        id: true,
        studentId: true,
        installment: { select: { name: true, academicYearId: true } },
      },
    });
  },
};
