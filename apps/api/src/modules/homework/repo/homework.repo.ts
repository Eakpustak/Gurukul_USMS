import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

export type HomeworkRow = Prisma.HomeworkGetPayload<{ include: { subject: true } }>;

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
};
