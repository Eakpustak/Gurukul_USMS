import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

export type HomeworkRow = Prisma.HomeworkGetPayload<{ include: { subject: true } }>;
export type HandInRow = Prisma.HomeworkHandInGetPayload<{ include: { files: true } }>;

export const toDbDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const fromDbDate = (d: Date) => d.toISOString().slice(0, 10);

/** hw_assignments: homework per section and subject. Removed rows stay (status `removed`). */
export const homeworkRepo = {
  find(db: Db | Tx, id: string) {
    return db.homework.findFirst({ where: { id, status: 'active' }, include: { subject: true } });
  },

  /** Active homework of some sections, latest due first, optionally within due dates. */
  list(db: Db | Tx, sectionIds: string[], from?: string, to?: string) {
    return db.homework.findMany({
      where: {
        sectionId: { in: sectionIds },
        status: 'active',
        ...(from || to
          ? {
              dueOn: {
                ...(from ? { gte: toDbDate(from) } : {}),
                ...(to ? { lte: toDbDate(to) } : {}),
              },
            }
          : {}),
      },
      include: { subject: true },
      orderBy: [{ dueOn: 'desc' }, { createdAt: 'desc' }],
      take: 300,
    });
  },

  create(db: Tx, data: Prisma.HomeworkUncheckedCreateInput) {
    return db.homework.create({ data, include: { subject: true } });
  },

  update(db: Tx, id: string, data: Prisma.HomeworkUncheckedUpdateInput) {
    return db.homework.update({ where: { id }, data, include: { subject: true } });
  },

  /* ---------- hw_hand_ins / hw_hand_in_files (slice 2) ---------- */

  handIn(db: Db | Tx, homeworkId: string, studentId: string) {
    return db.homeworkHandIn.findUnique({
      where: { homeworkId_studentId: { homeworkId, studentId } },
      include: { files: { orderBy: { createdAt: 'asc' } } },
    });
  },

  /** The child's hand-in, made as an empty draft if there is none, and locked until commit. */
  async lockHandIn(tx: Tx, homeworkId: string, studentId: string, actorId: string | null) {
    await tx.homeworkHandIn.upsert({
      where: { homeworkId_studentId: { homeworkId, studentId } },
      create: { homeworkId, studentId, createdBy: actorId },
      update: {},
    });
    await tx.$queryRaw`SELECT id FROM hw_hand_ins WHERE homework_id = ${homeworkId}::uuid AND student_id = ${studentId}::uuid FOR UPDATE`;
    return (await homeworkRepo.handIn(tx, homeworkId, studentId))!;
  },

  updateHandIn(tx: Tx, id: string, data: Prisma.HomeworkHandInUncheckedUpdateInput) {
    return tx.homeworkHandIn.update({ where: { id }, data });
  },

  addHandInFile(tx: Tx, data: Prisma.HomeworkHandInFileUncheckedCreateInput) {
    return tx.homeworkHandInFile.create({ data });
  },

  removeHandInFile(tx: Tx, id: string) {
    return tx.homeworkHandInFile.delete({ where: { id } });
  },

  /** Handed-in work for one homework (drafts aren't shown to staff). */
  handedIn(db: Db | Tx, homeworkId: string) {
    return db.homeworkHandIn.findMany({
      where: { homeworkId, status: 'handed_in' },
      include: { files: { orderBy: { createdAt: 'asc' } } },
    });
  },

  /** Handed-in count per homework. */
  async handedInCounts(db: Db | Tx, homeworkIds: string[]) {
    if (!homeworkIds.length) return new Map<string, number>();
    const rows = await db.homeworkHandIn.groupBy({
      by: ['homeworkId'],
      where: { homeworkId: { in: homeworkIds }, status: 'handed_in' },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.homeworkId, r._count._all]));
  },

  /** A child's hand-ins (status only) among some homework. */
  childHandIns(db: Db | Tx, studentId: string, homeworkIds: string[]) {
    return db.homeworkHandIn.findMany({
      where: { studentId, homeworkId: { in: homeworkIds } },
      select: { homeworkId: true, status: true, late: true },
    });
  },
};
