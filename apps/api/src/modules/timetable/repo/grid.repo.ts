import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

const lessonInclude = {
  period: { select: { id: true, name: true, startMin: true, endMin: true, planId: true } },
  subject: { select: { id: true, code: true, name: true } },
  staff: { select: { id: true, firstName: true, middleName: true, lastName: true } },
  sections: { select: { sectionId: true } },
} as const;

export type LessonRow = Awaited<ReturnType<typeof gridRepo.ofSection>>[number];

/** Lessons of the weekly grid (`tt_lessons`, `tt_lesson_sections`). */
export const gridRepo = {
  /** Every lesson a section is in (any weekday) in a version. */
  ofSection(db: Q, versionId: string, sectionId: string) {
    return db.ttLesson.findMany({
      where: { versionId, sections: { some: { sectionId } } },
      include: lessonInclude,
      orderBy: [{ weekday: 'asc' }, { period: { startMin: 'asc' } }, { groupName: 'asc' }],
    });
  },

  /** A teacher's lessons in a version, optionally on one weekday. */
  ofTeacher(db: Q, versionId: string, staffId: string, weekday?: number) {
    return db.ttLesson.findMany({
      where: { versionId, staffId, ...(weekday ? { weekday } : {}) },
      include: lessonInclude,
      orderBy: [{ weekday: 'asc' }, { period: { startMin: 'asc' } }, { groupName: 'asc' }],
    });
  },

  /** Every lesson of a version on a weekday (for clash checks). */
  onDay(db: Q, versionId: string, weekday: number) {
    return db.ttLesson.findMany({ where: { versionId, weekday }, include: lessonInclude });
  },

  create(
    tx: Tx,
    data: {
      versionId: string;
      weekday: number;
      periodId: string;
      subjectId: string;
      staffId: string | null;
      groupName: string | null;
      createdBy: string | null;
    },
    sectionIds: string[],
  ) {
    return tx.ttLesson.create({
      data: {
        ...data,
        updatedBy: data.createdBy,
        sections: { create: sectionIds.map((sectionId) => ({ sectionId })) },
      },
    });
  },

  async update(
    tx: Tx,
    id: string,
    data: {
      subjectId: string;
      staffId: string | null;
      groupName: string | null;
      updatedBy: string | null;
    },
    sectionIds: string[],
  ) {
    await tx.ttLesson.update({ where: { id }, data });
    await tx.ttLessonSection.deleteMany({
      where: { lessonId: id, sectionId: { notIn: sectionIds } },
    });
    const have = await tx.ttLessonSection.findMany({
      where: { lessonId: id },
      select: { sectionId: true },
    });
    const add = sectionIds.filter((s) => !have.some((h) => h.sectionId === s));
    if (add.length)
      await tx.ttLessonSection.createMany({
        data: add.map((sectionId) => ({ lessonId: id, sectionId })),
      });
  },

  removeSection(tx: Tx, lessonId: string, sectionId: string) {
    return tx.ttLessonSection.deleteMany({ where: { lessonId, sectionId } });
  },

  remove(tx: Tx, id: string) {
    return tx.ttLesson.delete({ where: { id } });
  },

  /** Lessons on these periods: weekday and sections, for bell edits. */
  onPeriods(db: Q, periodIds: string[]) {
    if (!periodIds.length) return Promise.resolve([]);
    return db.ttLesson.findMany({
      where: { periodId: { in: periodIds } },
      select: {
        periodId: true,
        weekday: true,
        sections: { select: { sectionId: true } },
      },
    });
  },

  /** Serialises grid edits of the school, so two saves can't create a clash together. */
  async lock(tx: Tx) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'tt-grid'}), hashtext(app_school_id()::text))`;
  },
};
