import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

const full = {
  type: true,
  staff: {
    select: {
      id: true,
      firstName: true,
      middleName: true,
      lastName: true,
      designation: true,
      userId: true,
      status: true,
    },
  },
} satisfies Prisma.StaffLeaveInclude;
export type LeaveRow = Prisma.StaffLeaveGetPayload<{ include: typeof full }>;

export const toDbDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const fromDbDate = (d: Date) => d.toISOString().slice(0, 10);

/** lv_types + lv_requests (leave.md §5). */
export const leaveRepo = {
  types(db: Db | Tx) {
    return db.staffLeaveType.findMany({ orderBy: [{ active: 'desc' }, { createdAt: 'asc' }] });
  },

  type(db: Db | Tx, id: string) {
    return db.staffLeaveType.findUnique({ where: { id } });
  },

  createType(tx: Tx, data: Prisma.StaffLeaveTypeUncheckedCreateInput) {
    return tx.staffLeaveType.create({ data });
  },

  updateType(tx: Tx, id: string, data: Prisma.StaffLeaveTypeUncheckedUpdateInput) {
    return tx.staffLeaveType.update({ where: { id }, data });
  },

  find(db: Db | Tx, id: string) {
    return db.staffLeave.findUnique({ where: { id }, include: full });
  },

  /** Newest first; `staffIds` null = everyone. */
  list(db: Db | Tx, f: { staffIds: string[] | null; status?: string }) {
    return db.staffLeave.findMany({
      where: {
        ...(f.staffIds ? { staffId: { in: f.staffIds } } : {}),
        ...(f.status ? { status: f.status } : {}),
      },
      include: full,
      orderBy: [{ fromDate: 'desc' }, { createdAt: 'desc' }],
      take: 300,
    });
  },

  /** A staff member's pending and approved leave of a year (for balances). */
  activeInYear(db: Db | Tx, staffId: string, academicYearId: string) {
    return db.staffLeave.findMany({
      where: { staffId, academicYearId, status: { in: ['pending', 'approved'] } },
    });
  },

  /** Pending or approved leave of a staff member touching these dates. */
  overlapping(db: Db | Tx, staffId: string, from: string, to: string) {
    return db.staffLeave.findMany({
      where: {
        staffId,
        status: { in: ['pending', 'approved'] },
        fromDate: { lte: toDbDate(to) },
        toDate: { gte: toDbDate(from) },
      },
    });
  },

  /** Serialises leave changes for one staff member until commit (overlaps, balances). */
  async lockStaff(tx: Tx, staffId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`leave:${staffId}`}, 0))`;
  },

  /** Everyone's pending or approved leave touching a date range (slice 2: day and month). */
  between(db: Db | Tx, from: string, to: string) {
    return db.staffLeave.findMany({
      where: {
        status: { in: ['pending', 'approved'] },
        fromDate: { lte: toDbDate(to) },
        toDate: { gte: toDbDate(from) },
      },
      include: full,
      orderBy: [{ fromDate: 'asc' }, { createdAt: 'asc' }],
    });
  },

  create(tx: Tx, data: Prisma.StaffLeaveUncheckedCreateInput) {
    return tx.staffLeave.create({ data, include: full });
  },

  update(tx: Tx, id: string, data: Prisma.StaffLeaveUncheckedUpdateInput) {
    return tx.staffLeave.update({ where: { id }, data, include: full });
  },
};
