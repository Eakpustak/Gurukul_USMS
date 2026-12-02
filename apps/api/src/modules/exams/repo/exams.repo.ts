import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

/** `YYYY-MM-DD` ↔ the `@db.Date` value Prisma reads and writes (midnight UTC). */
export const toDbDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
export const fromDbDate = (d: Date) => d.toISOString().slice(0, 10);

export type ExamRow = NonNullable<Awaited<ReturnType<typeof examsRepo.find>>>;
export type PaperRow = Awaited<ReturnType<typeof examsRepo.papers>>[number];

/** Exams (`exam_exams`) and their date sheets (`exam_papers`). */
export const examsRepo = {
  find(db: Q, id: string) {
    return db.exam.findUnique({ where: { id } });
  },

  listForYear(db: Q, academicYearId: string) {
    return db.exam.findMany({
      where: { academicYearId },
      orderBy: [{ startsOn: 'asc' }, { name: 'asc' }],
    });
  },

  /** Papers of some exams, by date then start time. */
  papers(db: Q, examIds: string[], classId?: string) {
    return db.examPaper.findMany({
      where: { examId: { in: examIds }, ...(classId ? { classId } : {}) },
      orderBy: [{ date: 'asc' }, { startTime: { sort: 'asc', nulls: 'last' } }],
    });
  },

  /** Papers dated outside a window. */
  countOutside(db: Q, examId: string, startsOn: string, endsOn: string) {
    return db.examPaper.count({
      where: {
        examId,
        OR: [{ date: { lt: toDbDate(startsOn) } }, { date: { gt: toDbDate(endsOn) } }],
      },
    });
  },

  create(tx: Tx, data: Prisma.ExamUncheckedCreateInput) {
    return tx.exam.create({ data });
  },

  update(tx: Tx, id: string, data: Prisma.ExamUncheckedUpdateInput) {
    return tx.exam.update({ where: { id }, data });
  },

  remove(tx: Tx, id: string) {
    return tx.exam.delete({ where: { id } });
  },

  async replacePapers(
    tx: Tx,
    examId: string,
    classId: string,
    rows: Array<Omit<Prisma.ExamPaperUncheckedCreateInput, 'examId' | 'classId'>>,
  ) {
    await tx.examPaper.deleteMany({ where: { examId, classId } });
    if (rows.length)
      await tx.examPaper.createMany({ data: rows.map((r) => ({ ...r, examId, classId })) });
  },

  /** Serialises date sheet edits of one exam. */
  async lockExam(tx: Tx, examId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`exam:${examId}`}))`;
  },
};
