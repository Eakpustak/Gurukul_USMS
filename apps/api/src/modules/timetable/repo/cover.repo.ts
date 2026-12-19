import type { Tx } from '../../../platform/context.js';
import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Tx;

const person = { select: { id: true, firstName: true, middleName: true, lastName: true } } as const;
const include = { absent: person, substitute: person } as const;
export type CoverRow = Awaited<ReturnType<typeof coverRepo.onDate>>[number];

export const toDbDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const fromDbDate = (d: Date) => d.toISOString().slice(0, 10);

/** Substitutes (`tt_covers`, slice 5). */
export const coverRepo = {
  onDate(db: Q, date: string) {
    return db.ttCover.findMany({
      where: { date: toDbDate(date) },
      include,
      orderBy: [{ startMin: 'asc' }],
    });
  },

  find(db: Q, id: string) {
    return db.ttCover.findUnique({ where: { id }, include });
  },

  between(db: Q, from: string, to: string) {
    return db.ttCover.findMany({
      where: { date: { gte: toDbDate(from), lte: toDbDate(to) } },
      include,
    });
  },

  /** Substitutions each of these staff took between two dates (fair-share order). */
  async takenBetween(db: Q, from: string, to: string) {
    const rows = await db.ttCover.groupBy({
      by: ['substituteId'],
      where: { date: { gte: toDbDate(from), lte: toDbDate(to) } },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.substituteId, r._count._all]));
  },

  /** One substitute at a time per school and date (clash checks then the write). */
  async lockDate(tx: Tx, date: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`tt-cover:${date}`}, 0))`;
  },

  upsert(
    tx: Tx,
    lessonId: string,
    date: string,
    data: Omit<Prisma.TtCoverUncheckedCreateInput, 'lessonId' | 'date'>,
  ) {
    return tx.ttCover.upsert({
      where: { lessonId_date: { lessonId, date: toDbDate(date) } },
      create: { ...data, lessonId, date: toDbDate(date) },
      update: {
        substituteId: data.substituteId,
        reason: data.reason,
        note: data.note,
        updatedBy: data.updatedBy,
      },
      include,
    });
  },

  async awayOn(db: Q, date: string) {
    const rows = await db.ttAway.findMany({
      where: { date: toDbDate(date) },
      select: { staffId: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => r.staffId);
  },
  markAway(tx: Tx, date: string, staffId: string, createdBy: string | null) {
    return tx.ttAway.create({ data: { date: toDbDate(date), staffId, createdBy } });
  },
  unmarkAway(tx: Tx, date: string, staffId: string) {
    return tx.ttAway.deleteMany({ where: { date: toDbDate(date), staffId } });
  },

  remove(tx: Tx, id: string) {
    return tx.ttCover.delete({ where: { id } });
  },
};
