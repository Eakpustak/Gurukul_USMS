import type { Db, Prisma } from '../../../platform/db/index.js';
import { tenant } from '../../../platform/tenant.js';

type Q = Db | Prisma.TransactionClient;

/** Prisma queries for health profiles (`hlt_profiles`). */
export const healthRepo = {
  find(db: Q, studentId: string) {
    return db.healthProfile.findUnique({
      where: { schoolId_studentId: { schoolId: tenant.requireSchoolId(), studentId } },
    });
  },
  ofStudents(db: Q, studentIds: string[]) {
    return db.healthProfile.findMany({ where: { studentId: { in: studentIds }, hasAlert: true } });
  },
  upsert(tx: Q, studentId: string, sealed: string | null, hasAlert: boolean, by: string | null) {
    return tx.healthProfile.upsert({
      where: { schoolId_studentId: { schoolId: tenant.requireSchoolId(), studentId } },
      create: { studentId, sealed, hasAlert, updatedBy: by },
      update: { sealed, hasAlert, updatedBy: by },
    });
  },
  pendingOf(db: Q, studentId: string) {
    return db.healthSuggestion.findFirst({ where: { studentId, status: 'pending' } });
  },
  latestOf(db: Q, studentId: string) {
    return db.healthSuggestion.findFirst({ where: { studentId }, orderBy: { createdAt: 'desc' } });
  },
  suggestion(db: Q, id: string) {
    return db.healthSuggestion.findUnique({ where: { id } });
  },
  /** Waiting ones, oldest first; and those decided since `since`, newest first. */
  async suggestions(db: Q, since: Date) {
    const [pending, decided] = await Promise.all([
      db.healthSuggestion.findMany({ where: { status: 'pending' }, orderBy: { createdAt: 'asc' } }),
      db.healthSuggestion.findMany({
        where: { status: { not: 'pending' }, decidedAt: { gte: since } },
        orderBy: { decidedAt: 'desc' },
        take: 200,
      }),
    ]);
    return { pending, decided };
  },
  createSuggestion(tx: Q, data: Prisma.HealthSuggestionUncheckedCreateInput) {
    return tx.healthSuggestion.create({ data });
  },
  /** Decides only a pending one; false when someone already did. */
  async decide(
    tx: Q,
    id: string,
    data: { status: string; decidedBy: string | null; declineReason?: string | null },
  ) {
    const r = await tx.healthSuggestion.updateMany({
      where: { id, status: 'pending' },
      data: { ...data, decidedAt: new Date() },
    });
    return r.count === 1;
  },
  async names(db: Q, userIds: Array<string | null>) {
    const ids = [...new Set(userIds.filter((x): x is string => Boolean(x)))];
    if (!ids.length) return new Map<string, string>();
    const rows = await db.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, r.name]));
  },
  async userName(db: Q, userId: string | null) {
    if (!userId) return null;
    const u = await db.user.findUnique({ where: { id: userId }, select: { name: true } });
    return u?.name ?? null;
  },
};
