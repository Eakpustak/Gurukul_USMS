import type { AttendanceStatus, CorrectionStatus, LeaveStatus } from '@usms/shared';
import type { Db, Prisma } from '../../../platform/db/index.js';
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

  /** A section's sessions between two dates (inclusive) with every mark, oldest first. */
  sectionRecords(db: Q, sectionId: string, from: string, to: string) {
    return db.attendanceSession.findMany({
      where: { sectionId, date: { gte: toDbDate(from), lte: toDbDate(to) } },
      orderBy: { date: 'asc' },
      select: { date: true, records: { select: { studentId: true, status: true } } },
    });
  },

  /** Sessions of these sections in a date range, with per-status counts (section totals). */
  async rangeSessionCounts(db: Q, sectionIds: string[], from: string, to: string) {
    if (!sectionIds.length) return { sessions: [], counts: [] };
    const sessions = await db.attendanceSession.findMany({
      where: { sectionId: { in: sectionIds }, date: { gte: toDbDate(from), lte: toDbDate(to) } },
      select: { id: true, sectionId: true },
    });
    const counts = sessions.length
      ? await db.attendanceRecord.groupBy({
          by: ['sessionId', 'status'],
          where: { sessionId: { in: sessions.map((s) => s.id) } },
          _count: { _all: true },
        })
      : [];
    return {
      sessions,
      counts: counts.map((c) => ({ sessionId: c.sessionId, status: c.status, n: c._count._all })),
    };
  },

  /** Per-student status counts over these sessions. */
  /** Each student's marks by status over days in a range, whichever section they were in. */
  async studentRangeCounts(db: Q, studentIds: string[], from: string, to: string) {
    if (!studentIds.length) return [];
    const rows = await db.attendanceRecord.groupBy({
      by: ['studentId', 'status'],
      where: {
        studentId: { in: studentIds },
        session: { date: { gte: toDbDate(from), lte: toDbDate(to) } },
      },
      _count: { _all: true },
    });
    return rows.map((r) => ({ studentId: r.studentId, status: r.status, n: r._count._all }));
  },

  async studentCounts(db: Q, sessionIds: string[]) {
    if (!sessionIds.length) return [];
    const rows = await db.attendanceRecord.groupBy({
      by: ['studentId', 'status'],
      where: { sessionId: { in: sessionIds } },
      _count: { _all: true },
    });
    return rows.map((r) => ({ studentId: r.studentId, status: r.status, n: r._count._all }));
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
  /** Sets these students' statuses in a session (notes kept) and touches the session. */
  async setStatuses(
    tx: Tx,
    sessionId: string,
    changes: Array<{ studentId: string; to: AttendanceStatus }>,
    actorId: string | null,
  ) {
    for (const c of changes) {
      await tx.attendanceRecord.update({
        where: { sessionId_studentId: { sessionId, studentId: c.studentId } },
        data: { status: c.to },
      });
    }
    await tx.attendanceSession.update({ where: { id: sessionId }, data: { updatedBy: actorId } });
  },
};

export type CorrectionChange = { studentId: string; from: AttendanceStatus; to: AttendanceStatus };
export type CorrectionRow = NonNullable<Awaited<ReturnType<typeof correctionRepo.find>>>;

/** Teachers' correction requests (`att_corrections`). */
export const correctionRepo = {
  find(db: Q, id: string) {
    return db.attendanceCorrection.findUnique({ where: { id } });
  },

  create(tx: Tx, data: Prisma.AttendanceCorrectionUncheckedCreateInput) {
    return tx.attendanceCorrection.create({ data });
  },

  /** Moves a request on only if it is still `from` (two reviewers at once: one wins). */
  async transition(
    tx: Tx,
    id: string,
    from: CorrectionStatus,
    data: Prisma.AttendanceCorrectionUncheckedUpdateManyInput,
  ) {
    const r = await tx.attendanceCorrection.updateMany({ where: { id, status: from }, data });
    return r.count === 1;
  },

  /** Waiting requests oldest first (first come, first decided); others newest first. */
  byStatus(db: Q, status: CorrectionStatus, limit: number) {
    return db.attendanceCorrection.findMany({
      where: { status },
      orderBy: status === 'pending' ? { createdAt: 'asc' } : { updatedAt: 'desc' },
      take: limit,
    });
  },

  pendingOf(db: Q, sessionId: string) {
    return db.attendanceCorrection.findMany({ where: { sessionId, status: 'pending' } });
  },

  /** Current marks of these sessions, keyed `sessionId:studentId`. */
  async marks(db: Q, sessionIds: string[]) {
    if (!sessionIds.length) return new Map<string, AttendanceStatus>();
    const rows = await db.attendanceRecord.findMany({
      where: { sessionId: { in: [...new Set(sessionIds)] } },
      select: { sessionId: true, studentId: true, status: true },
    });
    return new Map(rows.map((r) => [`${r.sessionId}:${r.studentId}`, r.status]));
  },
};

export type LeaveRow = NonNullable<Awaited<ReturnType<typeof leaveRepo.find>>>;

/** Leave requests (`att_leave_requests`). */
export const leaveRepo = {
  find(db: Q, id: string) {
    return db.leaveRequest.findUnique({ where: { id } });
  },

  create(tx: Tx, data: Prisma.LeaveRequestUncheckedCreateInput) {
    return tx.leaveRequest.create({ data });
  },

  /** Moves a request on only if it is still `from` (two reviewers at once: one wins). */
  async transition(
    tx: Tx,
    id: string,
    from: LeaveStatus,
    data: Prisma.LeaveRequestUncheckedUpdateManyInput,
  ) {
    const r = await tx.leaveRequest.updateMany({ where: { id, status: from }, data });
    return r.count === 1;
  },

  /** Waiting or approved requests of this student touching these dates. */
  overlapping(db: Q, studentId: string, from: string, to: string) {
    return db.leaveRequest.count({
      where: {
        studentId,
        status: { in: ['pending', 'approved'] },
        fromDate: { lte: toDbDate(to) },
        toDate: { gte: toDbDate(from) },
      },
    });
  },

  ofStudent(db: Q, studentId: string, limit: number) {
    return db.leaveRequest.findMany({
      where: { studentId },
      orderBy: [{ fromDate: 'desc' }, { id: 'desc' }],
      take: limit,
    });
  },

  /** Waiting requests oldest first (first come, first decided); others newest first. */
  byStatus(db: Q, status: LeaveStatus, limit: number) {
    return db.leaveRequest.findMany({
      where: { status },
      orderBy: status === 'pending' ? { createdAt: 'asc' } : { updatedAt: 'desc' },
      take: limit,
    });
  },

  /** Which of these students have approved leave covering `date`. */
  async approvedOn(db: Q, studentIds: string[], date: string) {
    if (!studentIds.length) return new Set<string>();
    const d = toDbDate(date);
    const rows = await db.leaveRequest.findMany({
      where: {
        studentId: { in: studentIds },
        status: 'approved',
        fromDate: { lte: d },
        toDate: { gte: d },
      },
      select: { studentId: true },
    });
    return new Set(rows.map((r) => r.studentId));
  },

  /** Approved leave of these students overlapping `from`..`to` (inclusive), soonest first. */
  async approvedBetween(db: Q, studentIds: string[], from: string, to: string) {
    if (!studentIds.length) return [];
    const rows = await db.leaveRequest.findMany({
      where: {
        studentId: { in: studentIds },
        status: 'approved',
        fromDate: { lte: toDbDate(to) },
        toDate: { gte: toDbDate(from) },
      },
      orderBy: [{ fromDate: 'asc' }, { createdAt: 'asc' }],
      select: { studentId: true, fromDate: true, toDate: true },
    });
    return rows.map((r) => ({
      studentId: r.studentId,
      fromDate: fromDbDate(r.fromDate),
      toDate: fromDbDate(r.toDate),
    }));
  },

  /** Waiting requests of these students. */
  pendingCount(db: Q, studentIds: string[]) {
    if (!studentIds.length) return Promise.resolve(0);
    return db.leaveRequest.count({ where: { studentId: { in: studentIds }, status: 'pending' } });
  },

  /** Display names of requesters / reviewers. */
  async names(db: Q, userIds: Array<string | null>) {
    const ids = [...new Set(userIds.filter((x): x is string => Boolean(x)))];
    if (!ids.length) return new Map<string, string>();
    const rows = await db.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, r.name]));
  },
};
