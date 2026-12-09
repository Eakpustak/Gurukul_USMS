import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';
import { tenant } from '../../../platform/tenant.js';

const full = {
  lines: {
    include: { subject: true, revisions: { orderBy: { createdAt: 'asc' } } },
    orderBy: [{ createdAt: 'asc' }],
  },
} satisfies Prisma.DiaryPageInclude;
export type PageRow = Prisma.DiaryPageGetPayload<{ include: typeof full }>;
export type LineRow = PageRow['lines'][number];

export const toDbDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const fromDbDate = (d: Date) => d.toISOString().slice(0, 10);

/** dia_pages + dia_lines + dia_line_revisions (diary.md §5). */
export const diaryRepo = {
  page(db: Db | Tx, sectionId: string, date: string) {
    return db.diaryPage.findFirst({ where: { sectionId, date: toDbDate(date) }, include: full });
  },

  pageById(db: Db | Tx, id: string) {
    return db.diaryPage.findUnique({ where: { id }, include: full });
  },

  /** A line with its page (no lines of the page). */
  line(db: Db | Tx, id: string) {
    return db.diaryLine.findUnique({ where: { id }, include: { page: true } });
  },

  /** Published pages of a section from a day on, newest first. */
  published(db: Db | Tx, sectionId: string, from: string) {
    return db.diaryPage.findMany({
      where: { sectionId, status: 'published', date: { gte: toDbDate(from) } },
      include: full,
      orderBy: [{ date: 'desc' }],
    });
  },

  /** The section's page for the day, made as an empty draft if there is none, locked until commit. */
  async lockPage(
    tx: Tx,
    academicYearId: string,
    sectionId: string,
    date: string,
    actorId: string | null,
  ) {
    const p = await tx.diaryPage.upsert({
      where: {
        schoolId_sectionId_date: {
          schoolId: tenant.requireSchoolId(),
          sectionId,
          date: toDbDate(date),
        },
      },
      create: { academicYearId, sectionId, date: toDbDate(date), createdBy: actorId },
      update: {},
    });
    return (await diaryRepo.lockPageById(tx, p.id))!;
  },

  /** Locks a page row until commit. */
  async lockPageById(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM dia_pages WHERE id = ${id}::uuid FOR UPDATE`;
    return diaryRepo.pageById(tx, id);
  },

  updatePage(tx: Tx, id: string, data: Prisma.DiaryPageUncheckedUpdateInput) {
    return tx.diaryPage.update({ where: { id }, data });
  },

  addLine(tx: Tx, data: Prisma.DiaryLineUncheckedCreateInput) {
    return tx.diaryLine.create({ data });
  },

  updateLine(tx: Tx, id: string, data: Prisma.DiaryLineUncheckedUpdateInput) {
    return tx.diaryLine.update({ where: { id }, data });
  },

  deleteLine(tx: Tx, id: string) {
    return tx.diaryLine.delete({ where: { id } });
  },

  addRevision(tx: Tx, data: Prisma.DiaryLineRevisionUncheckedCreateInput) {
    return tx.diaryLineRevision.create({ data });
  },
};
