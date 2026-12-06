import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

const withCounts = { _count: { select: { schedules: true, lessons: true } } } as const;

export type VersionRow = NonNullable<Awaited<ReturnType<typeof versionRepo.find>>>;

/** Timetable versions (`tt_versions`): the school's bells and grid for a year from a date. */
export const versionRepo = {
  ofYear(db: Q, academicYearId: string) {
    return db.ttVersion.findMany({
      where: { academicYearId },
      include: withCounts,
      orderBy: [{ startsOn: 'desc' }, { createdAt: 'desc' }],
    });
  },

  /** Every version of the school (for the default copy source of a new year). */
  all(db: Q) {
    return db.ttVersion.findMany({
      include: withCounts,
      orderBy: [{ startsOn: 'desc' }, { createdAt: 'desc' }],
    });
  },

  find(db: Q, id: string) {
    return db.ttVersion.findUnique({ where: { id }, include: withCounts });
  },

  create(tx: Tx, data: Prisma.TtVersionUncheckedCreateInput) {
    return tx.ttVersion.create({ data });
  },

  update(tx: Tx, id: string, data: Prisma.TtVersionUncheckedUpdateInput) {
    return tx.ttVersion.update({ where: { id }, data });
  },

  /** Lessons first: they hold their periods (restrict), which go with the bells. */
  async remove(tx: Tx, id: string) {
    await tx.ttLesson.deleteMany({ where: { versionId: id } });
    await tx.ttVersion.delete({ where: { id } });
  },

  /** A version's bells with plans and periods, and its lessons with sections (to copy). */
  async contents(db: Q, id: string) {
    const schedules = await db.ttBellSchedule.findMany({
      where: { versionId: id },
      orderBy: { createdAt: 'asc' },
      include: {
        plans: {
          orderBy: { position: 'asc' },
          include: { periods: { orderBy: { position: 'asc' } } },
        },
      },
    });
    const lessons = await db.ttLesson.findMany({
      where: { versionId: id },
      include: { sections: { select: { sectionId: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return { schedules, lessons };
  },

  createSchedule(
    tx: Tx,
    versionId: string,
    s: { name: string; classNames: string[]; isDefault: boolean; actorId: string | null },
  ) {
    return tx.ttBellSchedule.create({
      data: {
        versionId,
        name: s.name,
        classNames: s.classNames,
        isDefault: s.isDefault,
        createdBy: s.actorId,
        updatedBy: s.actorId,
      },
    });
  },

  createPlan(tx: Tx, scheduleId: string, weekdays: number[], position: number) {
    return tx.ttDayPlan.create({ data: { scheduleId, weekdays, position } });
  },

  createPeriod(
    tx: Tx,
    planId: string,
    p: { position: number; name: string; kind: string; startMin: number; endMin: number },
  ) {
    return tx.ttPeriod.create({ data: { ...p, planId } });
  },

  createLesson(
    tx: Tx,
    versionId: string,
    l: {
      weekday: number;
      periodId: string;
      subjectId: string;
      staffId: string | null;
      groupName: string | null;
      actorId: string | null;
    },
    sectionIds: string[],
  ) {
    return tx.ttLesson.create({
      data: {
        versionId,
        weekday: l.weekday,
        periodId: l.periodId,
        subjectId: l.subjectId,
        staffId: l.staffId,
        groupName: l.groupName,
        createdBy: l.actorId,
        updatedBy: l.actorId,
        sections: { create: sectionIds.map((sectionId) => ({ sectionId })) },
      },
    });
  },
};
