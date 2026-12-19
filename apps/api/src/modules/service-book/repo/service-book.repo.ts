import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Prisma.TransactionClient;

/** sb_entries; the only place this module talks to Prisma. */
export const serviceBookRepo = {
  async userNames(db: Q, ids: string[]) {
    const rows = ids.length
      ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : [];
    return new Map(rows.map((u) => [u.id, u.name]));
  },
  entries(db: Q, staffId: string) {
    return db.serviceBookEntry.findMany({
      where: { staffId },
      orderBy: [{ onDate: 'asc' }, { createdAt: 'asc' }],
    });
  },
  async counts(db: Q) {
    const rows = await db.serviceBookEntry.groupBy({
      by: ['staffId'],
      where: { struckAt: null },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.staffId, r._count._all]));
  },
  find(db: Q, id: string) {
    return db.serviceBookEntry.findUnique({ where: { id } });
  },
  create(tx: Q, data: Omit<Prisma.ServiceBookEntryUncheckedCreateInput, 'schoolId'>) {
    return tx.serviceBookEntry.create({ data });
  },
  strike(tx: Q, id: string, data: { struckBy: string | null; struckReason: string }) {
    return tx.serviceBookEntry.update({ where: { id }, data: { ...data, struckAt: new Date() } });
  },
};
