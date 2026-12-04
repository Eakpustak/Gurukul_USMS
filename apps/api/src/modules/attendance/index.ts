// Public API of attendance — the ONLY file other modules may import (MODULES.md §5).
import { attendancePercent, emptyCounts, type AttendanceCounts } from '@usms/shared';
import type { Db } from '../../platform/db/index.js';
import { attendanceRepo } from './repo/attendance.repo.js';

/**
 * Days attended per student over a date range (e.g. a report card), with the register's rule:
 * leave is excused (not counted), late counts as present, a half-day as half. `percent` is null
 * when nothing was marked.
 */
export async function attendanceTotals(
  db: Db,
  studentIds: string[],
  from: string,
  to: string,
): Promise<Map<string, { attended: number; days: number; percent: number | null }>> {
  const by = new Map<string, AttendanceCounts>(studentIds.map((id) => [id, emptyCounts()]));
  for (const r of await attendanceRepo.studentRangeCounts(db, studentIds, from, to))
    by.get(r.studentId)![r.status as keyof AttendanceCounts] += r.n;
  return new Map(
    [...by].map(([id, c]) => [
      id,
      {
        attended: c.present + c.late + c.half_day / 2,
        days: c.present + c.absent + c.late + c.half_day,
        percent: attendancePercent(c),
      },
    ]),
  );
}
