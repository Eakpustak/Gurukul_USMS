import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Prisma.TransactionClient;

/** Prisma queries for the RTE tables (`rte_*`). */
export const rteRepo = {
  list(db: Q, ended: boolean) {
    return db.rteStudent.findMany({
      where: { endedOn: ended ? { not: null } : null },
      orderBy: { allottedOn: 'desc' },
      take: 2000,
    });
  },
  counts(db: Q) {
    return Promise.all([
      db.rteStudent.count({ where: { endedOn: null } }),
      db.rteStudent.count({ where: { endedOn: { not: null } } }),
    ]);
  },
  find(db: Q, id: string) {
    return db.rteStudent.findUnique({ where: { id } });
  },
  openFor(db: Q, studentId: string) {
    return db.rteStudent.findFirst({ where: { studentId, endedOn: null } });
  },
  open(db: Q) {
    return db.rteStudent.findMany({ where: { endedOn: null }, select: { studentId: true } });
  },
  create(
    tx: Q,
    data: {
      studentId: string;
      allottedOn: Date;
      allotmentRef: string | null;
      note: string | null;
      createdBy: string | null;
    },
  ) {
    return tx.rteStudent.create({ data });
  },
  /** Ends an open record; false when it was already ended. */
  async end(tx: Q, id: string, endedOn: Date, reason: string, by: string | null) {
    const r = await tx.rteStudent.updateMany({
      where: { id, endedOn: null },
      data: { endedOn, endReason: reason, endedBy: by },
    });
    return r.count === 1;
  },
  settings(db: Q) {
    return db.rteSettings.findFirst();
  },
  async putSettings(tx: Q, headIds: string[], by: string | null) {
    const existing = await tx.rteSettings.findFirst({ select: { id: true } });
    return existing
      ? tx.rteSettings.update({ where: { id: existing.id }, data: { headIds, updatedBy: by } })
      : tx.rteSettings.create({ data: { headIds, updatedBy: by } });
  },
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
