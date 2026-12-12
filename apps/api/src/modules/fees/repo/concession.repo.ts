import { DbNull, type Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

const withHeads = {
  heads: { select: { headId: true, head: { select: { name: true } } } },
} as const;

export type ConcessionRow = NonNullable<Awaited<ReturnType<typeof concessionRepo.find>>>;

/** Concessions (`fees_concessions` + `_heads`) and the school's fee rules (`fees_settings`). */
export const concessionRepo = {
  find(db: Q, id: string) {
    return db.feeConcession.findUnique({ where: { id }, include: withHeads });
  },

  /** Newest first. */
  list(db: Q, where: { yearId: string; status?: string; studentId?: string }, take: number) {
    return db.feeConcession.findMany({
      where: {
        academicYearId: where.yearId,
        ...(where.status ? { status: where.status } : {}),
        ...(where.studentId ? { studentId: where.studentId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take,
      include: withHeads,
    });
  },

  async counts(db: Q, yearId: string, studentId?: string) {
    const rows = await db.feeConcession.groupBy({
      by: ['status'],
      where: { academicYearId: yearId, ...(studentId ? { studentId } : {}) },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.status, r._count._all]));
  },

  create(
    tx: Tx,
    data: {
      studentId: string;
      yearId: string;
      kind: string;
      mode: string;
      value: number;
      reason: string;
      status: string;
      headIds: string[];
      requestedBy: string | null;
      decidedBy: string | null;
      decidedAt: Date | null;
    },
  ) {
    return tx.feeConcession.create({
      data: {
        studentId: data.studentId,
        academicYearId: data.yearId,
        kind: data.kind,
        mode: data.mode,
        value: data.value,
        reason: data.reason,
        status: data.status,
        requestedBy: data.requestedBy,
        decidedBy: data.decidedBy,
        decidedAt: data.decidedAt,
        heads: { create: data.headIds.map((headId) => ({ headId })) },
      },
      include: withHeads,
    });
  },

  /** Moves a concession on only if it is still in `from` (guards against a double decision). */
  async transition(
    tx: Tx,
    id: string,
    from: string[],
    data: {
      status: string;
      decidedBy?: string | null;
      decidedAt?: Date;
      decisionNote?: string | null;
      cancelledBy?: string | null;
      cancelledAt?: Date;
      cancelNote?: string | null;
    },
  ) {
    const r = await tx.feeConcession.updateMany({ where: { id, status: { in: from } }, data });
    return r.count === 1;
  },

  /** Approved concessions of a year, with their heads (for raising dues). */
  approvedInYear(db: Q, yearId: string) {
    return db.feeConcession.findMany({
      where: { academicYearId: yearId, status: 'approved' },
      select: { studentId: true, mode: true, value: true, heads: { select: { headId: true } } },
    });
  },

  /** Waiting or approved RTE concessions of a year for these students (rte module). */
  rteInYear(db: Q, yearId: string, studentIds: string[]) {
    return db.feeConcession.findMany({
      where: {
        academicYearId: yearId,
        kind: 'rte',
        status: { in: ['pending', 'approved'] },
        studentId: { in: studentIds },
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true, studentId: true, status: true },
    });
  },

  /** Is a head named by any concession (any status)? Then it can't be deleted. */
  countForHead(db: Q, headId: string) {
    return db.feeConcessionHead.count({ where: { headId } });
  },

  settings(db: Q) {
    return db.feeSettings.findFirst();
  },

  putSettings(
    tx: Tx,
    schoolId: string,
    data: {
      concessionApproval: boolean;
      concessionStacking: string;
      lateFine: object | null;
      reminders: object | null;
      updatedBy: string | null;
    },
  ) {
    const row = {
      ...data,
      lateFine: data.lateFine ?? DbNull,
      reminders: data.reminders ?? DbNull,
    };
    return tx.feeSettings.upsert({ where: { schoolId }, create: row, update: row });
  },

  /** Display names of requesters / deciders. */
  async names(db: Q, userIds: Array<string | null>) {
    const ids = [...new Set(userIds.filter((x): x is string => Boolean(x)))];
    if (!ids.length) return new Map<string, string>();
    const rows = await db.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, r.name]));
  },
};
