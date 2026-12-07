import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

const full = {
  subject: true,
  targets: {
    include: { schoolClass: true, section: true },
    orderBy: [{ schoolClass: { sortOrder: 'asc' } }, { section: { name: 'asc' } }],
  },
} satisfies Prisma.LibraryResourceInclude;
export type ResourceRow = Prisma.LibraryResourceGetPayload<{ include: typeof full }>;

/** lib_resources + lib_resource_targets (library.md §5). */
export const libraryRepo = {
  find(db: Db | Tx, id: string) {
    return db.libraryResource.findUnique({ where: { id }, include: full });
  },

  /** Resources by id, for other modules' links (no targets needed). */
  byIds(db: Db | Tx, ids: string[]) {
    return db.libraryResource.findMany({ where: { id: { in: ids } } });
  },

  /** A year's resources, newest first, with optional filters (status filter applied by caller). */
  list(
    db: Db | Tx,
    yearId: string,
    f: { classId?: string; subjectId?: string; category?: string; status?: string; q?: string },
  ) {
    return db.libraryResource.findMany({
      where: {
        academicYearId: yearId,
        ...(f.status ? { status: f.status } : {}),
        ...(f.subjectId ? { subjectId: f.subjectId } : {}),
        ...(f.category ? { category: f.category } : {}),
        ...(f.classId
          ? { OR: [{ schoolWide: true }, { targets: { some: { classId: f.classId } } }] }
          : {}),
        ...(f.q
          ? {
              AND: [
                {
                  OR: [
                    { title: { contains: f.q, mode: 'insensitive' } },
                    { description: { contains: f.q, mode: 'insensitive' } },
                  ],
                },
              ],
            }
          : {}),
      },
      include: full,
      orderBy: [{ updatedAt: 'desc' }],
      take: 500,
    });
  },

  /** Published material for a child: school-wide, their class (whole) or their section. */
  forChild(db: Db | Tx, yearId: string, classId: string, sectionId: string) {
    return db.libraryResource.findMany({
      where: {
        academicYearId: yearId,
        status: 'published',
        OR: [
          { schoolWide: true },
          { targets: { some: { classId, sectionId: null } } },
          { targets: { some: { sectionId } } },
        ],
      },
      include: full,
      orderBy: [{ publishedAt: 'desc' }],
      take: 200,
    });
  },

  create(tx: Tx, data: Prisma.LibraryResourceUncheckedCreateInput) {
    return tx.libraryResource.create({ data, include: full });
  },

  update(tx: Tx, id: string, data: Prisma.LibraryResourceUncheckedUpdateInput) {
    return tx.libraryResource.update({ where: { id }, data, include: full });
  },

  async setTargets(
    tx: Tx,
    resourceId: string,
    targets: Array<{ classId: string; sectionId: string | null }>,
  ) {
    await tx.libraryResourceTarget.deleteMany({ where: { resourceId } });
    if (targets.length)
      await tx.libraryResourceTarget.createMany({
        data: targets.map((t) => ({ resourceId, ...t })),
      });
  },

  async remove(tx: Tx, id: string) {
    await tx.libraryResourceTarget.deleteMany({ where: { resourceId: id } });
    await tx.libraryResource.delete({ where: { id } });
  },
};
