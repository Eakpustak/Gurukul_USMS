import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Prisma.TransactionClient;

/** rep_saved; the only place this module talks to Prisma. */
export const reportsRepo = {
  saved(db: Q, userId: string) {
    return db.savedReport.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } });
  },
  find(db: Q, id: string) {
    return db.savedReport.findUnique({ where: { id } });
  },
  byName(db: Q, userId: string, name: string) {
    return db.savedReport.findFirst({
      where: { userId, name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    });
  },
  create(tx: Q, data: Omit<Prisma.SavedReportUncheckedCreateInput, 'schoolId'>) {
    return tx.savedReport.create({ data });
  },
  remove(tx: Q, id: string) {
    return tx.savedReport.delete({ where: { id } });
  },
};
