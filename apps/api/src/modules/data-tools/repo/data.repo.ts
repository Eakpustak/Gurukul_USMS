import { DbNull, type Db, type Prisma } from '../../../platform/db/index.js';

export const dataRepo = {
  create(db: Db, data: Prisma.DataJobUncheckedCreateInput) {
    return db.dataJob.create({ data });
  },
  find(db: Db, id: string) {
    return db.dataJob.findUnique({ where: { id } });
  },
  findByIdempotencyKey(db: Db, key: string) {
    return db.dataJob.findUnique({ where: { idempotencyKey: key } });
  },
  list(db: Db, kind: string, take = 30) {
    return db.dataJob.findMany({
      where: { kind },
      orderBy: { createdAt: 'desc' },
      take,
      omit: { rows: true, outcomes: true, issues: true },
    });
  },
  /** Moves a job between states only if it's still in `from` (no double commits). */
  async transition(db: Db, id: string, from: string, data: Prisma.DataJobUpdateInput) {
    const r = await db.dataJob.updateMany({
      where: {
        id,
        status: from,
        ...(from === 'validated' ? { expiresAt: { gt: new Date() } } : {}),
      },
      data,
    });
    return r.count === 1;
  },
  update(db: Db, id: string, data: Prisma.DataJobUpdateInput) {
    return db.dataJob.update({ where: { id }, data });
  },
  /** Purges personal data from validated jobs that have expired. */
  expireStale(db: Db) {
    return db.dataJob.updateMany({
      where: { status: 'validated', expiresAt: { lte: new Date() } },
      data: { status: 'expired', rows: DbNull, outcomes: DbNull },
    });
  },
};
