import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

const withPlans = {
  plans: {
    orderBy: { position: 'asc' as const },
    include: { periods: { orderBy: { position: 'asc' as const } } },
  },
};

export type ScheduleRow = NonNullable<Awaited<ReturnType<typeof bellRepo.find>>>;

/** Bell schedules (`tt_bell_schedules`) with their day plans and periods. */
export const bellRepo = {
  /** A version's schedules, default first. */
  list(db: Q, versionId: string) {
    return db.ttBellSchedule.findMany({
      where: { versionId },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      include: withPlans,
    });
  },

  find(db: Q, id: string) {
    return db.ttBellSchedule.findUnique({ where: { id }, include: withPlans });
  },

  create(tx: Tx, data: Prisma.TtBellScheduleUncheckedCreateInput) {
    return tx.ttBellSchedule.create({ data });
  },

  update(tx: Tx, id: string, data: Prisma.TtBellScheduleUncheckedUpdateInput) {
    return tx.ttBellSchedule.update({ where: { id }, data });
  },

  remove(tx: Tx, id: string) {
    return tx.ttBellSchedule.delete({ where: { id } });
  },

  clearDefault(tx: Tx, versionId: string, keepId?: string) {
    return tx.ttBellSchedule.updateMany({
      where: { versionId, isDefault: true, ...(keepId ? { id: { not: keepId } } : {}) },
      data: { isDefault: false },
    });
  },

  upsertPlan(
    tx: Tx,
    scheduleId: string,
    id: string | undefined,
    weekdays: number[],
    position: number,
  ) {
    return id
      ? tx.ttDayPlan.update({ where: { id }, data: { weekdays, position } })
      : tx.ttDayPlan.create({ data: { scheduleId, weekdays, position } });
  },

  removePlans(tx: Tx, ids: string[]) {
    return ids.length ? tx.ttDayPlan.deleteMany({ where: { id: { in: ids } } }) : null;
  },

  upsertPeriod(
    tx: Tx,
    planId: string,
    id: string | undefined,
    data: { position: number; name: string; kind: string; startMin: number; endMin: number },
  ) {
    return id
      ? tx.ttPeriod.update({ where: { id }, data: { ...data, planId } })
      : tx.ttPeriod.create({ data: { ...data, planId } });
  },

  removePeriods(tx: Tx, ids: string[]) {
    return ids.length ? tx.ttPeriod.deleteMany({ where: { id: { in: ids } } }) : null;
  },

  /** Serialises timetable edits of the school (bells, then the grid: `gridRepo.lock`). */
  async lock(tx: Tx) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'tt-bell-schedules'}), hashtext(app_school_id()::text))`;
  },
};
