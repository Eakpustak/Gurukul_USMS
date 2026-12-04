import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

export type ScaleRow = NonNullable<Awaited<ReturnType<typeof gradingRepo.find>>>;

/** Grade scales (`exam_grade_scales`) and the pass rule (`exam_settings`). */
export const gradingRepo = {
  list(db: Q) {
    return db.examGradeScale.findMany({ orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] });
  },

  find(db: Q, id: string) {
    return db.examGradeScale.findUnique({ where: { id } });
  },

  create(tx: Tx, data: Prisma.ExamGradeScaleUncheckedCreateInput) {
    return tx.examGradeScale.create({ data });
  },

  update(tx: Tx, id: string, data: Prisma.ExamGradeScaleUncheckedUpdateInput) {
    return tx.examGradeScale.update({ where: { id }, data });
  },

  remove(tx: Tx, id: string) {
    return tx.examGradeScale.delete({ where: { id } });
  },

  /** Drop the default mark from every scale but `keepId`. */
  clearDefault(tx: Tx, keepId?: string) {
    return tx.examGradeScale.updateMany({
      where: { isDefault: true, ...(keepId ? { id: { not: keepId } } : {}) },
      data: { isDefault: false },
    });
  },

  settings(db: Q) {
    return db.examSettings.findFirst();
  },

  saveRules(
    tx: Tx,
    schoolId: string,
    row: { overallPassPercent: number; compartmentMaxPapers: number; updatedBy: string | null },
  ) {
    return tx.examSettings.upsert({ where: { schoolId }, create: row, update: row });
  },

  /** Serialises scale edits of the school (default and class names are school-wide). */
  async lock(tx: Tx) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'exam-grade-scales'}), hashtext(app_school_id()::text))`;
  },
};
