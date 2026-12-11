import type { AdmissionStage } from '@usms/shared';
import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;
const withClass = { schoolClass: { select: { name: true, stream: true } } } as const;
export type ApplicationRow = Prisma.AdmissionApplicationGetPayload<{ include: typeof withClass }>;

export const toDbDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const fromDbDate = (d: Date) => d.toISOString().slice(0, 10);

/** adm_applications (admissions.md §5). */
export const admissionsRepo = {
  list(db: Q, where: { yearId: string; stage?: AdmissionStage; classId?: string; q?: string }) {
    const q = where.q?.trim();
    const digits = q?.replace(/\D/g, '');
    const seq = q && /^a-?\d+$/i.test(q) ? Number(q.replace(/\D/g, '')) : undefined;
    return db.admissionApplication.findMany({
      where: {
        yearId: where.yearId,
        ...(where.stage ? { stage: where.stage } : {}),
        ...(where.classId ? { classId: where.classId } : {}),
        ...(q
          ? {
              OR: [
                { firstName: { contains: q, mode: 'insensitive' as const } },
                { lastName: { contains: q, mode: 'insensitive' as const } },
                { guardianName: { contains: q, mode: 'insensitive' as const } },
                ...(digits && digits.length >= 4 ? [{ guardianPhone: { contains: digits } }] : []),
                ...(seq ? [{ seq }] : []),
              ],
            }
          : {}),
      },
      include: withClass,
      orderBy: [{ stageChangedAt: 'desc' }, { seq: 'desc' }],
      take: 500,
    });
  },

  /** Applications per stage for the year (and class), ignoring the stage filter. */
  async counts(db: Q, yearId: string, classId?: string) {
    const rows = await db.admissionApplication.groupBy({
      by: ['stage'],
      where: { yearId, ...(classId ? { classId } : {}) },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.stage, r._count._all]));
  },

  find(db: Q, id: string) {
    return db.admissionApplication.findUnique({ where: { id }, include: withClass });
  },

  /** Locks the application for a move or an edit. */
  lock(tx: Tx, id: string) {
    return tx.$queryRaw<Array<{ id: string; stage: string }>>`
      SELECT id, stage FROM adm_applications WHERE id = ${id}::uuid FOR UPDATE`;
  },

  /** Next number in the year, one at a time per school and year. */
  async nextSeq(tx: Tx, yearId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`adm_seq:${yearId}`}))`;
    const r = await tx.admissionApplication.aggregate({ where: { yearId }, _max: { seq: true } });
    return (r._max.seq ?? 0) + 1;
  },

  create(tx: Tx, data: Prisma.AdmissionApplicationUncheckedCreateInput) {
    return tx.admissionApplication.create({ data, include: withClass });
  },

  update(tx: Tx, id: string, data: Prisma.AdmissionApplicationUncheckedUpdateInput) {
    return tx.admissionApplication.update({ where: { id }, data, include: withClass });
  },

  names(db: Q, ids: string[]) {
    if (!ids.length) return Promise.resolve(new Map<string, string>());
    return db.user
      .findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } })
      .then((rows) => new Map(rows.map((u) => [u.id, u.name])));
  },
};
