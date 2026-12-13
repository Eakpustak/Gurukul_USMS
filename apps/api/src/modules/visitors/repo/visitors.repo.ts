import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Prisma.TransactionClient;

/** Prisma queries for the visitors tables (`vis_*`). */
export const visitorsRepo = {
  onDay(db: Q, day: Date, q?: string) {
    const digits = q?.replace(/\D/g, '') ?? '';
    const where: Prisma.VisitorVisitWhereInput = { visitDate: day };
    if (q) {
      const or: Prisma.VisitorVisitWhereInput[] = [
        { name: { contains: q, mode: 'insensitive' } },
        { toMeet: { contains: q, mode: 'insensitive' } },
      ];
      if (digits.length >= 3) or.push({ phone: { contains: digits } });
      const n = Number(q.replace(/^#/, ''));
      if (Number.isInteger(n) && n > 0 && n < 100_000) or.push({ number: n });
      where.OR = or;
    }
    return db.visitorVisit.findMany({ where, orderBy: [{ number: 'desc' }] });
  },
  find(db: Q, id: string) {
    return db.visitorVisit.findUnique({ where: { id } });
  },
  /** Next number for the day; call inside the check-in transaction (locks the day's numbering). */
  async nextNumber(tx: Q, day: Date) {
    const key = day.toISOString().slice(0, 10);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('vis:' || app_school_id()::text || ':' || ${key}))`;
    const db = tx;
    const top = await db.visitorVisit.aggregate({
      where: { visitDate: day },
      _max: { number: true },
    });
    return (top._max.number ?? 0) + 1;
  },
  create(tx: Q, data: Prisma.VisitorVisitUncheckedCreateInput) {
    return tx.visitorVisit.create({ data });
  },
  update(tx: Q, id: string, data: Prisma.VisitorVisitUncheckedUpdateInput) {
    return tx.visitorVisit.update({ where: { id }, data });
  },
  /** Checks a visitor out only if still inside; false when someone else already did. */
  async checkOut(tx: Q, id: string, by: string | null) {
    const r = await tx.visitorVisit.updateMany({
      where: { id, outAt: null },
      data: { outAt: new Date(), outBy: by },
    });
    return r.count === 1;
  },
  /**
   * Erases personal details of visits on or before `onOrBefore` (visitors.md §13 (4)); returns
   * how many and the photos to erase. Date, number, purpose, people and times stay.
   */
  async eraseUpTo(tx: Q, onOrBefore: Date, at: Date) {
    const where = { erasedAt: null, visitDate: { lte: onOrBefore } };
    const photos = await tx.visitorVisit.findMany({
      where: { ...where, photoFileId: { not: null } },
      select: { photoFileId: true },
    });
    const r = await tx.visitorVisit.updateMany({
      where,
      data: {
        erasedAt: at,
        name: null,
        phone: null,
        toMeet: null,
        purposeNote: null,
        idType: null,
        idLast4: null,
        photoFileId: null,
      },
    });
    return { count: r.count, photoIds: photos.map((p) => p.photoFileId!) };
  },
  /** Display names of the staff who recorded visits. */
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
