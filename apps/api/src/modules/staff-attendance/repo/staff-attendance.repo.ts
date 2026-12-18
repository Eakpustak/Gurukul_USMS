import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Prisma.TransactionClient;

/** sta_marks; the only place this module talks to Prisma. */
export const staffAttendanceRepo = {
  async userNames(db: Q, ids: string[]) {
    const rows = ids.length
      ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : [];
    return new Map(rows.map((u) => [u.id, u.name]));
  },
  between(db: Q, from: Date, to: Date) {
    return db.staffAttendanceMark.findMany({
      where: { date: { gte: from, lte: to } },
      orderBy: { updatedAt: 'desc' },
    });
  },
  async upsert(
    tx: Q,
    staffId: string,
    date: Date,
    data: { mark: string; note: string | null; markedBy: string | null },
  ) {
    const row = await tx.staffAttendanceMark.findFirst({
      where: { staffId, date },
      select: { id: true },
    });
    return row
      ? tx.staffAttendanceMark.update({ where: { id: row.id }, data })
      : tx.staffAttendanceMark.create({ data: { ...data, staffId, date } });
  },
};
