import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

/** Co-scholastic areas and grades (slice 8). */
export const coschRepo = {
  list(db: Q) {
    return db.examCoschArea.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
  },

  find(db: Q, id: string) {
    return db.examCoschArea.findUnique({ where: { id } });
  },

  /** Students graded per area (any result). */
  async gradedCounts(db: Q) {
    const rows = await db.examCoschGrade.groupBy({ by: ['areaId'], _count: { _all: true } });
    return new Map(rows.map((r) => [r.areaId, r._count._all]));
  },

  /** Grades in use for an area (any result). */
  async usedGrades(db: Q, areaId: string) {
    const rows = await db.examCoschGrade.groupBy({ by: ['grade'], where: { areaId } });
    return rows.map((r) => r.grade);
  },

  async nextSort(db: Q) {
    const r = await db.examCoschArea.aggregate({ _max: { sortOrder: true } });
    return (r._max.sortOrder ?? 0) + 1;
  },

  create(
    tx: Tx,
    data: {
      name: string;
      grades: object[];
      classNames: string[];
      sortOrder: number;
      updatedBy: string | null;
    },
  ) {
    return tx.examCoschArea.create({ data });
  },

  update(
    tx: Tx,
    id: string,
    data: { name: string; grades: object[]; classNames: string[]; updatedBy: string | null },
  ) {
    return tx.examCoschArea.update({ where: { id }, data });
  },

  remove(tx: Tx, id: string) {
    return tx.examCoschArea.delete({ where: { id } });
  },

  grades(db: Q, resultId: string, studentIds: string[]) {
    if (!studentIds.length) return Promise.resolve([]);
    return db.examCoschGrade.findMany({
      where: { resultId, studentId: { in: studentIds } },
      select: { studentId: true, areaId: true, grade: true },
    });
  },

  save(
    tx: Tx,
    k: { resultId: string; studentId: string; areaId: string },
    grade: string,
    by: string | null,
  ) {
    return tx.examCoschGrade.upsert({
      where: { resultId_studentId_areaId: k },
      create: { ...k, grade, writtenBy: by },
      update: { grade, writtenBy: by },
    });
  },

  async clear(tx: Tx, k: { resultId: string; studentId: string; areaId: string }) {
    return (await tx.examCoschGrade.deleteMany({ where: k })).count > 0;
  },
};
