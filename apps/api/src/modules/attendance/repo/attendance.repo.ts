import type { AttendanceStatus } from '@usms/shared';
import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

/** `YYYY-MM-DD` ↔ the `@db.Date` value Prisma reads and writes (midnight UTC). */
export const toDbDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
export const fromDbDate = (d: Date) => d.toISOString().slice(0, 10);

export const attendanceRepo = {
  findSession(db: Q, sectionId: string, date: string) {
    return db.attendanceSession.findFirst({
      where: { sectionId, date: toDbDate(date) },
      include: { records: { select: { studentId: true, status: true, note: true } } },
    });
  },

  /** Sessions of these sections on one date, with status counts. */
  async daySessions(db: Q, sectionIds: string[], date: string) {
    if (!sectionIds.length) return [];
    const sessions = await db.attendanceSession.findMany({
      where: { sectionId: { in: sectionIds }, date: toDbDate(date) },
      select: { id: true, sectionId: true, submittedAt: true },
    });
    if (!sessions.length) return [];
    const counts = await db.attendanceRecord.groupBy({
      by: ['sessionId', 'status'],
      where: { sessionId: { in: sessions.map((s) => s.id) } },
      _count: { _all: true },
    });
    return sessions.map((s) => ({
      ...s,
      counts: counts
        .filter((c) => c.sessionId === s.id)
        .map((c) => ({ status: c.status, n: c._count._all })),
    }));
  },

  /** One student's marks between two dates (inclusive), oldest first. */
  studentRecords(db: Q, studentId: string, from: string, to: string) {
    return db.attendanceRecord.findMany({
      where: { studentId, date: { gte: toDbDate(from), lte: toDbDate(to) } },
      orderBy: { date: 'asc' },
      select: { date: true, status: true },
    });
  },

  /** Creates the day's session or touches it; returns its id. */
  async upsertSession(
    tx: Tx,
    data: { sectionId: string; academicYearId: string; date: string; actorId: string | null },
  ) {
    const date = toDbDate(data.date);
    return tx.attendanceSession.upsert({
      where: { sectionId_date: { sectionId: data.sectionId, date } },
      create: {
        sectionId: data.sectionId,
        academicYearId: data.academicYearId,
        date,
        markedBy: data.actorId,
      },
      update: { updatedBy: data.actorId },
      select: { id: true, submittedAt: true, updatedAt: true },
    });
  },

  /** Replaces the records of these students in a session. */
  async replaceRecords(
    tx: Tx,
    sessionId: string,
    date: string,
    records: Array<{ studentId: string; status: AttendanceStatus; note: string | null }>,
  ) {
    await tx.attendanceRecord.deleteMany({
      where: { sessionId, studentId: { in: records.map((r) => r.studentId) } },
    });
    await tx.attendanceRecord.createMany({
      data: records.map((r) => ({ sessionId, date: toDbDate(date), ...r })),
    });
  },
};
