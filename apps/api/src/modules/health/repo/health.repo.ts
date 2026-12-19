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
  // ---------- Slice 3: sick-room visits ----------
  visitsOn(db: Q, date: Date) {
    return db.healthVisit.findMany({ where: { visitDate: date }, orderBy: { seenAt: 'desc' } });
  },
  visitsOf(db: Q, studentId: string, take: number) {
    return db.healthVisit.findMany({ where: { studentId }, orderBy: { seenAt: 'desc' }, take });
  },
  createVisit(tx: Q, data: Prisma.HealthVisitUncheckedCreateInput) {
    return tx.healthVisit.create({ data });
  },
  setVisitTold(tx: Q, id: string, parentsTold: number) {
    return tx.healthVisit.update({ where: { id }, data: { parentsTold } });
  },

  // ---------- Slice 5: vaccinations and check-ups ----------
  recordsOf(db: Q, studentId: string, kind?: 'vaccination' | 'checkup') {
    return db.healthRecord.findMany({
      where: { studentId, removedAt: null, erasedAt: null, ...(kind ? { kind } : {}) },
      orderBy: [{ onDate: 'desc' }, { createdAt: 'desc' }],
    });
  },
  record(db: Q, id: string) {
    return db.healthRecord.findUnique({ where: { id } });
  },
  createRecord(tx: Q, data: Prisma.HealthRecordUncheckedCreateInput) {
    return tx.healthRecord.create({ data });
  },
  /** Removes only a live entry; false when someone already did. */
  async removeRecord(tx: Q, id: string, by: string | null, reason: string) {
    const r = await tx.healthRecord.updateMany({
      where: { id, removedAt: null, erasedAt: null },
      data: { removedAt: new Date(), removedBy: by, removeReason: reason },
    });
    return r.count === 1;
  },

  /** A child's live vaccinations and check-ups, and sick-room visits, for their data copy. */
  liveRecords(db: Q, studentId: string) {
    return db.healthRecord.findMany({
      where: { studentId, removedAt: null, erasedAt: null },
      orderBy: { onDate: 'asc' },
    });
  },
  allVisitsOf(db: Q, studentId: string) {
    return db.healthVisit.findMany({
      where: { studentId, erasedAt: null },
      orderBy: { seenAt: 'asc' },
    });
  },

  // ---------- Slice 4: erasure ----------
  /** Erases every piece of health content of these students; counts per table. */
  async eraseStudents(tx: Q, studentIds: string[], at: Date) {
    if (!studentIds.length) return { profiles: 0, suggestions: 0, visits: 0, records: 0 };
    const studentId = { in: studentIds };
    // A suggestion still waiting is closed first (a pending one can't be erased).
    await tx.healthSuggestion.updateMany({
      where: { studentId, status: 'pending' },
      data: { status: 'withdrawn', decidedAt: at },
    });
    const [profiles, suggestions, visits, records] = await Promise.all([
      tx.healthProfile.updateMany({
        where: { studentId, erasedAt: null },
        data: { sealed: null, hasAlert: false, erasedAt: at },
      }),
      tx.healthSuggestion.updateMany({
        where: { studentId, erasedAt: null },
        data: { sealed: null, erasedAt: at },
      }),
      tx.healthVisit.updateMany({
        where: { studentId, erasedAt: null },
        data: { sealed: null, erasedAt: at },
      }),
      tx.healthRecord.updateMany({
        where: { studentId, erasedAt: null },
        data: { sealed: null, erasedAt: at },
      }),
    ]);
    return {
      profiles: profiles.count,
      suggestions: suggestions.count,
      visits: visits.count,
      records: records.count,
    };
  },

  async userName(db: Q, userId: string | null) {
    if (!userId) return null;
    const u = await db.user.findUnique({ where: { id: userId }, select: { name: true } });
    return u?.name ?? null;
  },
};
