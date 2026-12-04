import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

const withParts = {
  parts: {
    orderBy: { position: 'asc' as const },
    include: {
      exams: { include: { exam: { select: { id: true, name: true, startsOn: true } } } },
    },
  },
};

export type ResultRow = NonNullable<Awaited<ReturnType<typeof resultsRepo.find>>>;

/** Results (`exam_results`), their parts and exams. */
export const resultsRepo = {
  find(db: Q, id: string) {
    return db.examResult.findUnique({ where: { id }, include: withParts });
  },

  listForYear(db: Q, academicYearId: string) {
    return db.examResult.findMany({
      where: { academicYearId },
      include: withParts,
      orderBy: { name: 'asc' },
    });
  },

  async create(
    tx: Tx,
    data: { academicYearId: string; name: string; actorId: string | null },
    parts: Array<{ weight: number; bestOf: number | null; examIds: string[] }>,
  ) {
    const r = await tx.examResult.create({
      data: {
        academicYearId: data.academicYearId,
        name: data.name,
        createdBy: data.actorId,
        updatedBy: data.actorId,
      },
    });
    await this.writeParts(tx, r.id, parts);
    return r.id;
  },

  async update(
    tx: Tx,
    id: string,
    data: { name: string; actorId: string | null },
    parts: Array<{ weight: number; bestOf: number | null; examIds: string[] }>,
  ) {
    await tx.examResult.update({
      where: { id },
      data: { name: data.name, updatedBy: data.actorId },
    });
    await tx.examResultPart.deleteMany({ where: { resultId: id } });
    await this.writeParts(tx, id, parts);
  },

  async writeParts(
    tx: Tx,
    resultId: string,
    parts: Array<{ weight: number; bestOf: number | null; examIds: string[] }>,
  ) {
    for (const [position, p] of parts.entries()) {
      const part = await tx.examResultPart.create({
        data: { resultId, position, weight: p.weight, bestOf: p.bestOf },
      });
      await tx.examResultExam.createMany({
        data: p.examIds.map((examId) => ({ resultId, partId: part.id, examId })),
      });
    }
  },

  remove(tx: Tx, id: string) {
    return tx.examResult.delete({ where: { id } });
  },

  /** Names of the results an exam is part of. */
  async namesWithExam(db: Q, examId: string) {
    const rows = await db.examResultExam.findMany({
      where: { examId },
      select: { result: { select: { name: true } } },
    });
    return rows.map((r) => r.result.name).sort();
  },

  /** Marks of these students on these papers (wherever they were marked). */
  marks(db: Q, paperIds: string[], studentIds: string[]) {
    if (!paperIds.length || !studentIds.length) return Promise.resolve([]);
    return db.examMark.findMany({
      where: { paperId: { in: paperIds }, studentId: { in: studentIds } },
      select: { paperId: true, studentId: true, marks: true, code: true },
    });
  },
};
