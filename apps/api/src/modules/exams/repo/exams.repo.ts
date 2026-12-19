import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

/** `YYYY-MM-DD` ↔ the `@db.Date` value Prisma reads and writes (midnight UTC). */
export const toDbDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
export const fromDbDate = (d: Date) => d.toISOString().slice(0, 10);

export type ExamRow = NonNullable<Awaited<ReturnType<typeof examsRepo.find>>>;
export type PaperRow = Awaited<ReturnType<typeof examsRepo.papers>>[number];
export type MarkRow = Awaited<ReturnType<typeof examsRepo.marks>>[number];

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

  /** Published exams whose days touch a window, with their papers. */
  publishedBetween(db: Q, from: string, to: string) {
    return db.exam.findMany({
      where: {
        publishedAt: { not: null },
        startsOn: { lte: toDbDate(to) },
        endsOn: { gte: toDbDate(from) },
      },
      include: {
        papers: {
          include: { subject: { select: { name: true } } },
          orderBy: [{ date: 'asc' }, { startTime: { sort: 'asc', nulls: 'last' } }],
        },
      },
      orderBy: [{ startsOn: 'asc' }, { name: 'asc' }],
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

  async remove(tx: Tx, id: string) {
    await tx.examSheet.deleteMany({ where: { paper: { examId: id } } });
    return tx.exam.delete({ where: { id } });
  },

  /**
   * Make a class's date sheet these rows, by subject: papers of subjects left out are removed,
   * existing ones updated in place (their marks stay), new ones added.
   */
  async replacePapers(
    tx: Tx,
    examId: string,
    classId: string,
    rows: Array<Omit<Prisma.ExamPaperUncheckedCreateInput, 'examId' | 'classId'>>,
  ) {
    const existing = await tx.examPaper.findMany({
      where: { examId, classId },
      select: { id: true, subjectId: true },
    });
    const keep = new Set(rows.map((r) => r.subjectId));
    const gone = existing.filter((p) => !keep.has(p.subjectId)).map((p) => p.id);
    if (gone.length) {
      // Only draft sheets can be left here (any other has marks, which block removal).
      await tx.examSheet.deleteMany({ where: { paperId: { in: gone } } });
      await tx.examPaper.deleteMany({ where: { id: { in: gone } } });
    }
    for (const r of rows) {
      const { createdBy: _c, ...update } = r;
      await tx.examPaper.upsert({
        where: { examId_classId_subjectId: { examId, classId, subjectId: r.subjectId } },
        create: { ...r, examId, classId },
        update,
      });
    }
  },

  /**
   * Per paper of an exam's class: how many students have marks (whole or in parts), the highest
   * paper mark, and whether any part marks exist (for date sheet edits).
   */
  async markStats(db: Q, examId: string, classId?: string) {
    const where = { paper: { examId, ...(classId ? { classId } : {}) } };
    const [rows, parts] = await Promise.all([
      db.examMark.groupBy({
        by: ['paperId'],
        where,
        _count: { _all: true },
        _max: { marks: true },
      }),
      db.examPartMark.groupBy({ by: ['paperId', 'studentId'], where }),
    ]);
    const out = new Map<string, { count: number; max: number | null; partMarks: boolean }>(
      rows.map((r) => [
        r.paperId,
        {
          count: r._count._all,
          max: r._max.marks === null ? null : Number(r._max.marks),
          partMarks: false,
        },
      ]),
    );
    // Students with part marks only (not every part yet) still count as marked.
    const partStudents = new Map<string, number>();
    for (const r of parts) partStudents.set(r.paperId, (partStudents.get(r.paperId) ?? 0) + 1);
    for (const [paperId, n] of partStudents) {
      const x = out.get(paperId);
      out.set(paperId, { count: Math.max(x?.count ?? 0, n), max: x?.max ?? null, partMarks: true });
    }
    return out;
  },

  findPaper(db: Q, id: string) {
    return db.examPaper.findUnique({
      where: { id },
      include: { subject: { select: { id: true, code: true, name: true } } },
    });
  },

  /** Marks of a paper: those on one section's sheet plus any of these students. */
  marks(db: Q, paperId: string, sectionId: string, studentIds: string[] = []) {
    return db.examMark.findMany({
      where: { paperId, OR: [{ sectionId }, { studentId: { in: studentIds } }] },
    });
  },

  /** How many marks each (paper, section) sheet has. */
  async enteredCounts(db: Q, paperIds: string[]) {
    if (!paperIds.length) return new Map<string, number>();
    const rows = await db.examMark.groupBy({
      by: ['paperId', 'sectionId'],
      where: { paperId: { in: paperIds } },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [`${r.paperId}:${r.sectionId}`, r._count._all]));
  },

  upsertMark(
    tx: Tx,
    paperId: string,
    studentId: string,
    data: { sectionId: string; marks: number | null; code: string | null; actorId: string | null },
  ) {
    const row = { sectionId: data.sectionId, marks: data.marks, code: data.code };
    return tx.examMark.upsert({
      where: { paperId_studentId: { paperId, studentId } },
      create: {
        ...row,
        paperId,
        studentId,
        createdBy: data.actorId,
        updatedBy: data.actorId,
      },
      update: { ...row, updatedBy: data.actorId },
    });
  },

  /** Part marks of a paper for these students. */
  partMarks(db: Q, paperId: string, studentIds: string[]) {
    if (!studentIds.length) return Promise.resolve([]);
    return db.examPartMark.findMany({ where: { paperId, studentId: { in: studentIds } } });
  },

  upsertPartMark(
    tx: Tx,
    k: { paperId: string; studentId: string; part: number },
    data: { sectionId: string; marks: number | null; code: string | null; actorId: string | null },
  ) {
    const row = { sectionId: data.sectionId, marks: data.marks, code: data.code };
    return tx.examPartMark.upsert({
      where: { paperId_studentId_part: k },
      create: { ...row, ...k, createdBy: data.actorId, updatedBy: data.actorId },
      update: { ...row, updatedBy: data.actorId },
    });
  },

  deletePartMark(tx: Tx, k: { paperId: string; studentId: string; part: number }) {
    return tx.examPartMark.deleteMany({ where: k });
  },

  deleteMarks(tx: Tx, paperId: string, studentIds: string[]) {
    return tx.examMark.deleteMany({ where: { paperId, studentId: { in: studentIds } } });
  },

  async countExamMarks(db: Q, examId: string) {
    const [whole, parts] = await Promise.all([
      db.examMark.count({ where: { paper: { examId } } }),
      db.examPartMark.count({ where: { paper: { examId } } }),
    ]);
    return whole + parts;
  },

  /** Marks with a half (for turning half marks off). */
  countHalfMarks(db: Q) {
    return db.$queryRaw<Array<{ n: bigint }>>`
      SELECT (SELECT count(*) FROM exam_marks WHERE marks IS NOT NULL AND marks <> trunc(marks))
           + (SELECT count(*) FROM exam_part_marks WHERE marks IS NOT NULL AND marks <> trunc(marks))
        AS n`.then((r) => Number(r[0]?.n ?? 0));
  },

  settings(db: Q) {
    return db.examSettings.findFirst();
  },

  saveSettings(tx: Tx, schoolId: string, row: { halfMarks: boolean; updatedBy: string | null }) {
    return tx.examSettings.upsert({ where: { schoolId }, create: row, update: row });
  },

  sheet(db: Q, paperId: string, sectionId: string) {
    return db.examSheet.findUnique({ where: { paperId_sectionId: { paperId, sectionId } } });
  },

  /** Status of each (paper, section) sheet that has left draft at least once. */
  async sheetStatuses(db: Q, paperIds: string[]) {
    if (!paperIds.length) return new Map<string, string>();
    const rows = await db.examSheet.findMany({
      where: { paperId: { in: paperIds } },
      select: { paperId: true, sectionId: true, status: true },
    });
    return new Map(rows.map((r) => [`${r.paperId}:${r.sectionId}`, r.status]));
  },

  saveSheet(
    tx: Tx,
    paperId: string,
    sectionId: string,
    data: Omit<Prisma.ExamSheetUncheckedCreateInput, 'paperId' | 'sectionId'>,
  ) {
    return tx.examSheet.upsert({
      where: { paperId_sectionId: { paperId, sectionId } },
      create: { ...data, paperId, sectionId },
      update: data,
    });
  },

  /** Display names of users. */
  async names(db: Q, userIds: Array<string | null>) {
    const ids = [...new Set(userIds.filter((x): x is string => Boolean(x)))];
    if (!ids.length) return new Map<string, string>();
    const rows = await db.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, r.name]));
  },

  /** Serialises mark entry on one paper. */
  async lockPaper(tx: Tx, paperId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`exam-paper:${paperId}`}))`;
  },

  /** Serialises date sheet edits of one exam. */
  async lockExam(tx: Tx, examId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`exam:${examId}`}))`;
  },
};
