import type { AdmissionStage } from '@usms/shared';
import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';
import { tenant } from '../../../platform/tenant.js';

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
    return tx.$queryRaw<Array<{ id: string; stage: string; erased_at: Date | null }>>`
      SELECT id, stage, erased_at FROM adm_applications WHERE id = ${id}::uuid FOR UPDATE`;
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

  /** Seats and test stage per class of a year (adm_class_plans; no row = no limit, no test). */
  async plans(db: Q, yearId: string) {
    const rows = await db.admissionClassPlan.findMany({ where: { yearId } });
    return new Map(
      rows.map((r) => [
        r.classId,
        { seats: r.seats, test: r.test, formFeePaise: r.formFeePaise, rteSeats: r.rteSeats },
      ]),
    );
  },

  upsertPlan(
    tx: Tx,
    yearId: string,
    classId: string,
    data: {
      seats: number | null;
      test: boolean;
      formFeePaise: number | null;
      rteSeats: number | null;
      updatedBy: string | null;
    },
  ) {
    return tx.admissionClassPlan.upsert({
      where: { schoolId_yearId_classId: { schoolId: tenant.requireSchoolId(), yearId, classId } },
      create: { yearId, classId, ...data },
      update: data,
    });
  },

  /** Applications per class and stage for a year. */
  async byClass(db: Q, yearId: string) {
    const rows = await db.admissionApplication.groupBy({
      by: ['classId', 'stage'],
      where: { yearId },
      _count: { _all: true },
    });
    const m = new Map<string, Map<string, number>>();
    for (const r of rows) {
      const c = m.get(r.classId) ?? new Map<string, number>();
      c.set(r.stage, r._count._all);
      m.set(r.classId, c);
    }
    return m;
  },

  /**
   * Seats taken in a class (offered or admitted), counted one move at a time so two offers
   * can't take the last seat.
   */
  async takenLocked(tx: Tx, yearId: string, classId: string, rte?: boolean) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`adm_seats:${yearId}:${classId}`}))`;
    return tx.admissionApplication.count({
      where: {
        yearId,
        classId,
        stage: { in: ['offered', 'admitted'] },
        ...(rte === undefined ? {} : { rte }),
      },
    });
  },

  /** RTE applications offered or admitted, per class of a year (rte.md §13 (3)). */
  async rteTaken(db: Q, yearId: string) {
    const rows = await db.admissionApplication.groupBy({
      by: ['classId'],
      where: { yearId, rte: true, stage: { in: ['offered', 'admitted'] } },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.classId, r._count._all]));
  },

  /**
   * Erases child and parent details of applications never admitted whose year ended before
   * `endedBefore` (§13 (19)). Returns how many per year.
   */
  async eraseEnded(tx: Tx, endedBefore: Date, at: Date) {
    const where = {
      erasedAt: null,
      stage: { not: 'admitted' },
      year: { endDate: { lt: endedBefore } },
    } as const;
    const perYear = await tx.admissionApplication.groupBy({
      by: ['yearId'],
      where,
      _count: { _all: true },
    });
    if (!perYear.length) return [];
    await tx.admissionApplication.updateMany({
      where,
      data: {
        erasedAt: at,
        firstName: null,
        lastName: null,
        dob: null,
        gender: null,
        previousSchool: null,
        guardianName: null,
        guardianRelation: null,
        guardianPhone: null,
        guardianEmail: null,
        note: null,
        stageNote: null,
      },
    });
    return perYear.map((r) => ({ yearId: r.yearId, count: r._count._all }));
  },

  /** Public form codes are kept 30 days for the limits, then deleted (§5). */
  deleteCodesBefore(db: Q, before: Date) {
    return db.admissionFormCode.deleteMany({ where: { createdAt: { lt: before } } });
  },

  names(db: Q, ids: string[]) {
    if (!ids.length) return Promise.resolve(new Map<string, string>());
    return db.user
      .findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } })
      .then((rows) => new Map(rows.map((u) => [u.id, u.name])));
  },
};
