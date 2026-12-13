import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Prisma.TransactionClient;
const asDate = (s: string) => new Date(`${s}T00:00:00Z`);
const include = {
  route: { select: { name: true } },
  stop: { select: { name: true, position: true, pickupTime: true, dropTime: true } },
} as const;

/** Prisma queries for `tra_riders`: students on a route and stop for a span of days. */
export const ridersRepo = {
  /** A year's spans: `now` = not ended before `today`; `ended` = ended before it. */
  list(db: Q, q: { yearId: string; routeId?: string; show: 'now' | 'ended'; today: string }) {
    const t = asDate(q.today);
    return db.transportRider.findMany({
      where: {
        yearId: q.yearId,
        ...(q.routeId ? { routeId: q.routeId } : {}),
        ...(q.show === 'now'
          ? { OR: [{ endsOn: null }, { endsOn: { gte: t } }] }
          : { endsOn: { lt: t } }),
      },
      include,
      orderBy: [{ startsOn: 'asc' }],
    });
  },
  /** A year's spans with the fares they ride at (transport fees). */
  forFees(db: Q, yearId: string, studentIds?: string[]) {
    return db.transportRider.findMany({
      where: { yearId, ...(studentIds ? { studentId: { in: studentIds } } : {}) },
      select: {
        studentId: true,
        startsOn: true,
        endsOn: true,
        route: { select: { farePaise: true } },
        stop: { select: { farePaise: true } },
      },
    });
  },
  /** A student's spans not ended before `today`, earliest first, with route vehicle details. */
  forChild(db: Q, studentId: string, today: string) {
    return db.transportRider.findMany({
      where: { studentId, OR: [{ endsOn: null }, { endsOn: { gte: asDate(today) } }] },
      orderBy: { startsOn: 'asc' },
      select: {
        yearId: true,
        startsOn: true,
        endsOn: true,
        stop: { select: { name: true, pickupTime: true, dropTime: true } },
        route: {
          select: {
            name: true,
            vehicle: {
              select: { number: true, kind: true, attendantName: true, attendantPhone: true },
            },
          },
        },
      },
    });
  },
  find(db: Q, id: string) {
    return db.transportRider.findUnique({ where: { id }, include });
  },
  /** A student's spans in a year (overlap checks). */
  ofStudent(db: Q, yearId: string, studentId: string) {
    return db.transportRider.findMany({ where: { yearId, studentId } });
  },
  /** A route's spans in a year not ended before `from` (seat checks). */
  onRouteFrom(db: Q, yearId: string, routeId: string, from: string) {
    return db.transportRider.findMany({
      where: { yearId, routeId, OR: [{ endsOn: null }, { endsOn: { gte: asDate(from) } }] },
      select: { id: true, startsOn: true, endsOn: true },
    });
  },
  /** Students riding each route on a day of a year (open spans end with their year). */
  async ridingOn(db: Q, yearId: string, day: string): Promise<Map<string, number>> {
    const d = asDate(day);
    const rows = await db.transportRider.groupBy({
      by: ['routeId'],
      where: { yearId, startsOn: { lte: d }, OR: [{ endsOn: null }, { endsOn: { gte: d } }] },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.routeId, r._count._all]));
  },
  /** Stops among `ids` any student has ever ridden from (they can't be removed). */
  async stopsUsed(db: Q, ids: string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const rows = await db.transportRider.findMany({
      where: { stopId: { in: ids } },
      select: { stopId: true },
      distinct: ['stopId'],
    });
    return new Set(rows.map((r) => r.stopId));
  },
  create(tx: Q, data: Prisma.TransportRiderUncheckedCreateInput) {
    return tx.transportRider.create({ data });
  },
  /** Ends an open (or later-ending) span; false when it had already ended before `on`. */
  async end(tx: Q, id: string, on: string, reason: string | null, by: string | null) {
    const d = asDate(on);
    const r = await tx.transportRider.updateMany({
      where: { id, OR: [{ endsOn: null }, { endsOn: { gte: d } }] },
      data: { endsOn: d, endReason: reason, endedBy: by },
    });
    return r.count === 1;
  },
  /** Same-day correction: a span's route / stop replaced before it began. */
  replace(
    tx: Q,
    id: string,
    data: { routeId: string; stopId: string; overSeatsReason: string | null },
  ) {
    return tx.transportRider.update({ where: { id }, data });
  },
};
