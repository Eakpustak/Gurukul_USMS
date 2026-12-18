// Public API of leave — the ONLY file other modules may import (MODULES.md §5).
import type { Db } from '../../platform/db/index.js';
import { schoolDays } from '../core-settings/index.js';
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

/**
 * Half-days without pay falling between `from` and `to`, per staff member (payroll run). A leave's
 * unpaid part is its last school days: the balance covers the first ones (leave.md §13 (3)).
 */
export async function unpaidLeaveHalves(db: Db, from: string, to: string) {
  const out = new Map<string, number>();
  for (const r of await leaveRepo.between(db, from, to)) {
    if (r.status !== 'approved' || !r.unpaidHalves) continue;
    const dates = await schoolDays(db, fromDbDate(r.fromDate), fromDbDate(r.toDate));
    // Each school day of the leave as halves, last first; the unpaid ones come off the end.
    const halves = dates.flatMap((d) => (r.halfDay ? [d] : [d, d])).reverse();
    const inRange = halves.slice(0, r.unpaidHalves).filter((d) => d >= from && d <= to).length;
    if (inRange) out.set(r.staffId, (out.get(r.staffId) ?? 0) + inRange);
  }
  return out;
}
