import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

const withFiles = {
  subject: true,
  files: { orderBy: { createdAt: 'asc' } },
  resources: { orderBy: { createdAt: 'asc' } },
} as const;
export type HomeworkRow = Prisma.HomeworkGetPayload<{ include: typeof withFiles }>;
export type HandInRow = Prisma.HomeworkHandInGetPayload<{ include: { files: true } }>;

export const toDbDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const fromDbDate = (d: Date) => d.toISOString().slice(0, 10);

/** hw_assignments: homework per section and subject. Removed rows stay (status `removed`). */
export const homeworkRepo = {
  find(db: Db | Tx, id: string) {
    return db.homework.findFirst({ where: { id, status: 'active' }, include: withFiles });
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
      include: withFiles,
      orderBy: [{ dueOn: 'desc' }, { createdAt: 'desc' }],
      take: 300,
    });
  },

  /** Active homework set for a section on some days (public API `homeworkSetOn`). */
  setOn(db: Db | Tx, sectionId: string, dates: string[]) {
    return db.homework.findMany({
      where: { sectionId, status: 'active', setOn: { in: dates.map(toDbDate) } },
      select: { setOn: true, title: true, dueOn: true, subject: { select: { name: true } } },
      orderBy: [{ createdAt: 'asc' }],
    });
  },

  create(db: Tx, data: Prisma.HomeworkUncheckedCreateInput) {
    return db.homework.create({ data, include: withFiles });
  },

  update(db: Tx, id: string, data: Prisma.HomeworkUncheckedUpdateInput) {
    return db.homework.update({ where: { id }, data, include: withFiles });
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

  /** Handed-in or reviewed work for one homework, and drafts the teacher sent back. */
  staffHandIns(db: Db | Tx, homeworkId: string) {
    return db.homeworkHandIn.findMany({
      where: {
        homeworkId,
        OR: [{ status: { in: ['handed_in', 'reviewed'] } }, { returnNote: { not: null } }],
      },
      include: { files: { orderBy: { createdAt: 'asc' } } },
    });
  },

  /** Handed-in count per homework. */
  async handedInCounts(db: Db | Tx, homeworkIds: string[]) {
    if (!homeworkIds.length) return new Map<string, number>();
    const rows = await db.homeworkHandIn.groupBy({
      by: ['homeworkId'],
      where: { homeworkId: { in: homeworkIds }, status: { in: ['handed_in', 'reviewed'] } },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.homeworkId, r._count._all]));
  },

  /** A child's hand-ins (status only) among some homework. */
  childHandIns(db: Db | Tx, studentId: string, homeworkIds: string[]) {
    return db.homeworkHandIn.findMany({
      where: { studentId, homeworkId: { in: homeworkIds } },
      select: { homeworkId: true, status: true, late: true, reviewMark: true, returnNote: true },
    });
  },

  /* ---------- hw_assignment_files (slice 3) ---------- */

  addHomeworkFile(tx: Tx, data: Prisma.HomeworkFileUncheckedCreateInput) {
    return tx.homeworkFile.create({ data });
  },

  removeHomeworkFile(tx: Tx, id: string) {
    return tx.homeworkFile.delete({ where: { id } });
  },

  /* ---------- hw_assignment_resources (library links) ---------- */

  addResource(tx: Tx, data: Prisma.HomeworkResourceUncheckedCreateInput) {
    return tx.homeworkResource.create({ data });
  },

  removeResource(tx: Tx, id: string) {
    return tx.homeworkResource.delete({ where: { id } });
  },

  /** Locks a homework row until commit (attachments count, close / reopen). */
  async lock(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM hw_assignments WHERE id = ${id}::uuid FOR UPDATE`;
    return homeworkRepo.find(tx, id);
  },
};
