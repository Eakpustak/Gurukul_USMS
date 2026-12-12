import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Prisma.TransactionClient;

/** Prisma queries for scholarship schemes and scholarships (`rte_schemes`, `rte_scholarships`). */
export const scholarshipsRepo = {
  schemes(db: Q) {
    return db.rteScheme.findMany({ orderBy: [{ active: 'desc' }, { name: 'asc' }] });
  },
  scheme(db: Q, id: string) {
    return db.rteScheme.findUnique({ where: { id } });
  },
  createScheme(tx: Q, data: Prisma.RteSchemeUncheckedCreateInput) {
    return tx.rteScheme.create({ data });
  },
  updateScheme(tx: Q, id: string, data: Prisma.RteSchemeUncheckedUpdateInput) {
    return tx.rteScheme.update({ where: { id }, data });
  },
  list(db: Q, where: { yearId: string; schemeId?: string }) {
    return db.rteScholarship.findMany({
      where,
      include: { scheme: { select: { name: true } } },
      orderBy: { appliedOn: 'desc' },
      take: 5000,
    });
  },
  find(db: Q, id: string) {
    return db.rteScholarship.findUnique({
      where: { id },
      include: { scheme: { select: { name: true } } },
    });
  },
  /** Locks the row for a move. */
  async lock(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw`SELECT id FROM rte_scholarships WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.rteScholarship.findUnique({ where: { id } });
  },
  create(tx: Q, data: Prisma.RteScholarshipUncheckedCreateInput) {
    return tx.rteScholarship.create({ data });
  },
  update(tx: Q, id: string, data: Prisma.RteScholarshipUncheckedUpdateInput) {
    return tx.rteScholarship.update({ where: { id }, data });
  },
  openRte(db: Q, studentIds: string[]) {
    return db.rteStudent.findMany({
      where: { studentId: { in: studentIds }, endedOn: null },
      select: { studentId: true },
    });
  },
};
