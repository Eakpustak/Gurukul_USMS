// Public API of leave — the ONLY file other modules may import (MODULES.md §5).
import type { Db } from '../../platform/db/index.js';
import { fromDbDate, leaveRepo } from './repo/leave.repo.js';

/** Approved leave on any of these dates, per staff member (timetable substitutes). */
export async function approvedLeaveOn(db: Db, from: string, to: string) {
  const rows = await leaveRepo.between(db, from, to);
  return rows
    .filter((r) => r.status === 'approved')
    .map((r) => ({
      staffId: r.staffId,
      fromDate: fromDbDate(r.fromDate),
      toDate: fromDbDate(r.toDate),
      typeName: r.type.name,
      halfDay: (r.halfDay as 'first' | 'second' | null) ?? null,
    }));
}
