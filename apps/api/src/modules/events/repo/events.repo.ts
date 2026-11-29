import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

/** `YYYY-MM-DD` ↔ the `@db.Date` value Prisma reads and writes (midnight UTC). */
export const toDbDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
export const fromDbDate = (d: Date) => d.toISOString().slice(0, 10);

export type EventRow = NonNullable<Awaited<ReturnType<typeof eventsRepo.find>>>;

/** School events (`evt_events`). */
export const eventsRepo = {
  find(db: Q, id: string) {
    return db.schoolEvent.findUnique({ where: { id } });
  },

  /** Events overlapping `from`..`to`, optionally only these audiences. Start date, then time. */
  between(db: Q, from: string, to: string, audiences?: string[]) {
    return db.schoolEvent.findMany({
      where: {
        startDate: { lte: toDbDate(to) },
        endDate: { gte: toDbDate(from) },
        ...(audiences ? { audience: { in: audiences } } : {}),
      },
      orderBy: [
        { startDate: 'asc' },
        { startTime: { sort: 'asc', nulls: 'first' } },
        { title: 'asc' },
      ],
    });
  },

  create(tx: Tx, data: Prisma.SchoolEventUncheckedCreateInput) {
    return tx.schoolEvent.create({ data });
  },

  update(tx: Tx, id: string, data: Prisma.SchoolEventUncheckedUpdateInput) {
    return tx.schoolEvent.update({ where: { id }, data });
  },

  remove(tx: Tx, id: string) {
    return tx.schoolEvent.delete({ where: { id } });
  },
};
