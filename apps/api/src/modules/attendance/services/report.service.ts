import {
  ATTENDANCE_LOW_PERCENT,
  ATTENDANCE_PERMISSIONS,
  attendancePercent,
  emptyCounts,
  todayIst,
  type AttendanceCounts,
  type AttendanceRegister,
  type AttendanceStatus,
} from '@usms/shared';
import type { PlatformContext, Principal } from '../../../platform/context.js';
import { errors } from '../../../platform/errors/index.js';
import { getSectionPlacement } from '../../academics/index.js';
import { getAcademicYear, schoolDays } from '../../core-settings/index.js';
import { placements, sectionRoster } from '../../students/index.js';
import { attendanceRepo, fromDbDate } from '../repo/attendance.repo.js';
import { allowedSections, allows } from './scope.js';

const lastDayOf = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0))
    .toISOString()
    .slice(0, 10);

const add = (into: AttendanceCounts, from: AttendanceCounts) => {
  for (const k of Object.keys(into) as AttendanceStatus[]) into[k] += from[k];
};

/** Monthly register of a section: student × school day, with counts and % (read-only). */
export function reportService(ctx: PlatformContext) {
  return {
    async register(who: Principal, sectionId: string, month?: string): Promise<AttendanceRegister> {
      const placement = await getSectionPlacement(ctx.db, sectionId);
      if (!placement) throw errors.notFound('Section');
      const allowed = await allowedSections(
        ctx,
        who,
        ATTENDANCE_PERMISSIONS.read,
        placement.yearId,
      );
      if (!allows(allowed, sectionId)) throw errors.forbidden(ATTENDANCE_PERMISSIONS.read);
      const year = await getAcademicYear(ctx.db, placement.yearId);
      if (!year) throw errors.notFound('Section');

      const today = todayIst();
      const firstMonth = year.startDate.slice(0, 7);
      const lastMonth = (year.endDate < today ? year.endDate : today).slice(0, 7);
      // Default: this month, or the year's last month once the year is over.
      const m =
        month ??
        (today.slice(0, 7) > lastMonth
          ? lastMonth
          : today.slice(0, 7) < firstMonth
            ? firstMonth
            : today.slice(0, 7));
      if (m < firstMonth || m > lastMonth) {
        throw errors.conflict(
          `Pick a month from ${firstMonth} to ${lastMonth} (the section's year).`,
        );
      }

      // The month, clipped to the year and to today.
      const monthStart = `${m}-01`;
      const from = monthStart > year.startDate ? monthStart : year.startDate;
      let to = lastDayOf(m);
      if (to > year.endDate) to = year.endDate;
      if (to > today) to = today;

      const [open, sessions, roster] = await Promise.all([
        from <= to ? schoolDays(ctx.db, from, to) : Promise.resolve([]),
        from <= to ? attendanceRepo.sectionRecords(ctx.db, sectionId, from, to) : [],
        sectionRoster(ctx.db, sectionId),
      ]);

      // A day the section marked is shown even if the calendar later closed it.
      const markedDates = new Map(sessions.map((s) => [fromDbDate(s.date), s.records]));
      const dates = [...new Set([...open, ...markedDates.keys()])].sort();
      const marksOf = new Map<string, Map<string, AttendanceStatus>>();
      for (const [date, records] of markedDates) {
        for (const r of records) {
          if (!marksOf.has(r.studentId)) marksOf.set(r.studentId, new Map());
          marksOf.get(r.studentId)!.set(date, r.status);
        }
      }

      // Students who left the section still have their marks this month: list them after.
      const onRoll = new Set(roster.map((s) => s.studentId));
      const leftIds = [...marksOf.keys()].filter((id) => !onRoll.has(id));
      const left = await placements(ctx.db, leftIds);
      const people = [
        ...roster.map((s) => ({ ...s, onRoll: true })),
        ...leftIds
          .map((id) => ({
            studentId: id,
            name: left.get(id)?.name ?? 'Former student',
            admissionNo: null,
            rollNo: null,
            onRoll: false,
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      ];

      const total = emptyCounts();
      const students = people.map((p) => {
        const mine = marksOf.get(p.studentId);
        const marks = dates.map((d) => mine?.get(d) ?? null);
        const counts = emptyCounts();
        for (const s of marks) if (s) counts[s] += 1;
        add(total, counts);
        return { ...p, marks, counts, percent: attendancePercent(counts) };
      });

      return {
        sectionId,
        classLabel: placement.classLabel,
        sectionName: placement.sectionName,
        month: m,
        today,
        firstMonth,
        lastMonth,
        days: dates.map((date) => ({ date, marked: markedDates.has(date) })),
        students,
        totals: {
          schoolDays: open.length,
          markedDays: markedDates.size,
          counts: total,
          percent: attendancePercent(total),
        },
        lowPercent: ATTENDANCE_LOW_PERCENT,
      };
    },
  };
}
