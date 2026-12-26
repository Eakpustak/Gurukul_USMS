import {
  ATTENDANCE_FLAGS,
  ATTENDANCE_STATUS_LABEL,
  todayIst,
  type AttendanceMarkedEvent,
  familyLink,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { notify, recipientsOf, words } from '../../core-notifications/index.js';
import { parentLogins } from '../../students/index.js';
import { leaveRepo } from '../repo/attendance.repo.js';

/**
 * `attendance.marked` → in-app alert to the parents of each child marked absent today, and a
 * follow-up to those same parents if a later save the same day clears the absence (a teacher's
 * slip shouldn't leave a parent worried). Behind `attendance.absence-alerts` (default off). Only today's register
 * alerts: amending a past day stays quiet. Idempotent through dedupe keys (outbox redelivery).
 * Notification text carries the child's first name only — the parent's own child.
 */
export function absenceAlerts(ctx: PlatformContext) {
  return async (raw: unknown) => {
    if (!ctx.registry.flag(ATTENDANCE_FLAGS.absenceAlerts)) return;
    const e = raw as AttendanceMarkedEvent;
    if (e.amended || e.date !== todayIst()) return;
    const cleared = e.clearedStudents ?? [];
    const ids = [...e.absentStudentIds, ...cleared.map((c) => c.studentId)];
    if (!ids.length) return;
    const kids = new Map((await parentLogins(ctx.db, ids)).map((k) => [k.studentId, k]));
    // The parents asked for this leave: no need to tell them their child is away.
    const onLeave = await leaveRepo.approvedOn(ctx.db, e.absentStudentIds, e.date);

    for (const studentId of e.absentStudentIds) {
      const k = kids.get(studentId);
      if (!k?.userIds.length || onLeave.has(studentId)) continue;
      await notify(ctx.db, {
        userIds: k.userIds,
        type: 'attendance.absent',
        title: words('{name} is marked absent today', { name: k.firstName }),
        body: words('If this is not right, please contact the class teacher.'),
        link: familyLink('attendance.child', studentId),
        dedupeKey: `attendance.absent:${studentId}:${e.date}`,
      });
    }
    for (const c of cleared) {
      const k = kids.get(c.studentId);
      // Only parents who were told about the absence hear about the correction.
      const told = new Set(
        await recipientsOf(ctx.db, `attendance.absent:${c.studentId}:${e.date}`),
      );
      const userIds = k?.userIds.filter((u) => told.has(u)) ?? [];
      if (!k || !userIds.length) continue;
      await notify(ctx.db, {
        userIds,
        type: 'attendance.corrected',
        title: words("{name}'s attendance today was corrected", { name: k.firstName }),
        body: words('Now marked {status}.', { status: ATTENDANCE_STATUS_LABEL[c.status] }, [
          'status',
        ]),
        link: familyLink('attendance.child', c.studentId),
        dedupeKey: `attendance.corrected:${c.studentId}:${e.date}`,
      });
    }
  };
}
