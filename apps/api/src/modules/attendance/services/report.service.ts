import {
  ATTENDANCE_LOW_PERCENT,
  ATTENDANCE_PERMISSIONS,
  attendancePercent,
  emptyCounts,
  todayIst,
  type AttendanceCounts,
  type AttendanceRegister,
  type AttendanceStatus,
  type AttendanceStudentYear,
  type AttendanceSummary,
} from '@usms/shared';
import type { PlatformContext, Principal } from '../../../platform/context.js';
import { errors } from '../../../platform/errors/index.js';
import { getSectionPlacement, listYearClasses } from '../../academics/index.js';
import { academicYearOn, getAcademicYear, schoolDays } from '../../core-settings/index.js';
import { placements, rosterCounts, sectionRoster, studentYears } from '../../students/index.js';
import { attendanceRepo, fromDbDate } from '../repo/attendance.repo.js';
import { allowedSections, allows } from './scope.js';

const LOW_LIST_LIMIT = 100;

const lastDayOf = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0))
    .toISOString()
    .slice(0, 10);

const add = (into: AttendanceCounts, from: AttendanceCounts) => {
  for (const k of Object.keys(into) as AttendanceStatus[]) into[k] += from[k];
};

/** The month clipped to the year and to today; null when nothing of it has happened yet. */
function monthRange(m: string, year: { startDate: string; endDate: string }, today: string) {
  const monthStart = `${m}-01`;
  const from = monthStart > year.startDate ? monthStart : year.startDate;
  let to = lastDayOf(m);
  if (to > year.endDate) to = year.endDate;
  if (to > today) to = today;
  return from <= to ? { from, to } : null;
}

/** Year bounds as months, the default month, and a check that `month` is inside. */
function monthWithin(year: { startDate: string; endDate: string }, today: string, month?: string) {
  const firstMonth = year.startDate.slice(0, 7);
  const lastMonth = (year.endDate < today ? year.endDate : today).slice(0, 7);
  const now = today.slice(0, 7);
  // Default: this month, or the year's last month once the year is over.
  const m = month ?? (now > lastMonth ? lastMonth : now < firstMonth ? firstMonth : now);
  if (m < firstMonth || m > lastMonth) {
    throw errors.conflict(`Pick a month from ${firstMonth} to ${lastMonth} (the academic year).`);
  }
  return { m, firstMonth, lastMonth };
}

/**
 * Attendance reports (read-only): a section's monthly register, the school's month summary and
 * one student's year.
 */
export function reportService(ctx: PlatformContext) {
  return {
    /**
     * The school (or a teacher's own sections) for a month: % per section, days marked, and
     * students below the low mark. Same % rule as the register.
     */
    async summary(who: Principal, month?: string): Promise<AttendanceSummary> {
      const today = todayIst();
      const year = await academicYearOn(ctx.db, month ? `${month}-15` : today);
      if (!year)
        throw errors.conflict('No academic year covers that month. Set it up in Settings.');
      const { m, firstMonth, lastMonth } = monthWithin(year, today, month);
      const range = monthRange(m, year, today);

      const allowed = await allowedSections(ctx, who, ATTENDANCE_PERMISSIONS.read, year.id);
      const sections = (await listYearClasses(ctx.db, year.id)).flatMap((c) =>
        c.sections
          .filter((s) => allows(allowed, s.id))
          .map((s) => ({
            sectionId: s.id,
            classLabel: c.label,
            sectionName: s.name,
            sortOrder: c.sortOrder,
          })),
      );
      const ids = sections.map((s) => s.sectionId);
      const [open, roll, { sessions, counts }] = await Promise.all([
        range ? schoolDays(ctx.db, range.from, range.to) : Promise.resolve([]),
        rosterCounts(ctx.db, ids),
        range
          ? attendanceRepo.rangeSessionCounts(ctx.db, ids, range.from, range.to)
          : Promise.resolve({ sessions: [], counts: [] }),
      ]);

      const perStudent = new Map<string, AttendanceCounts>();
      for (const r of await attendanceRepo.studentCounts(
        ctx.db,
        sessions.map((s) => s.id),
      )) {
        if (!perStudent.has(r.studentId)) perStudent.set(r.studentId, emptyCounts());
        perStudent.get(r.studentId)![r.status] += r.n;
      }
      const lowIds = [...perStudent]
        .filter(([, c]) => {
          const p = attendancePercent(c);
          return p !== null && p < ATTENDANCE_LOW_PERCENT;
        })
        .map(([id]) => id);
      const where = await placements(ctx.db, lowIds);
      const low = lowIds
        .map((id) => {
          const p = where.get(id);
          const c = perStudent.get(id)!;
          return {
            studentId: id,
            name: p?.name ?? 'Former student',
            sectionId: p?.sectionId ?? null,
            classLabel: p?.classLabel ?? null,
            sectionName: p?.sectionName ?? null,
            counts: c,
            percent: attendancePercent(c)!,
          };
        })
        .sort((a, b) => a.percent - b.percent || a.name.localeCompare(b.name));
      const lowBySection = new Map<string, number>();
      for (const l of low) {
        if (l.sectionId) lowBySection.set(l.sectionId, (lowBySection.get(l.sectionId) ?? 0) + 1);
      }

      const sectionOf = new Map(sessions.map((s) => [s.id, s.sectionId]));
      const bySection = new Map<string, { days: number; counts: AttendanceCounts }>(
        ids.map((id) => [id, { days: 0, counts: emptyCounts() }]),
      );
      for (const s of sessions) bySection.get(s.sectionId)!.days += 1;
      for (const c of counts) bySection.get(sectionOf.get(c.sessionId)!)!.counts[c.status] += c.n;

      const total = emptyCounts();
      const rows = sections.map((s) => {
        const b = bySection.get(s.sectionId)!;
        add(total, b.counts);
        return {
          ...s,
          students: roll.get(s.sectionId) ?? 0,
          markedDays: b.days,
          counts: b.counts,
          percent: attendancePercent(b.counts),
          low: lowBySection.get(s.sectionId) ?? 0,
        };
      });

      return {
        month: m,
        today,
        yearLabel: year.label,
        firstMonth,
        lastMonth,
        schoolDays: open.length,
        sections: rows,
        totals: { counts: total, percent: attendancePercent(total), low: low.length },
        low: low.slice(0, LOW_LIST_LIMIT),
        lowPercent: ATTENDANCE_LOW_PERCENT,
      };
    },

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
      const { m, firstMonth, lastMonth } = monthWithin(year, today, month);
      const range = monthRange(m, year, today);

      const [open, sessions, roster] = await Promise.all([
        range ? schoolDays(ctx.db, range.from, range.to) : Promise.resolve([]),
        range ? attendanceRepo.sectionRecords(ctx.db, sectionId, range.from, range.to) : [],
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

    /**
     * One student's academic year (default: the current year, else their latest): month by
     * month, totals and the days they were away. Marks from every section that year count.
     * Own-class readers see students placed in their sections that year; others get 404, so
     * the year view never confirms a student outside the reader's classes.
     */
    async studentYear(
      who: Principal,
      studentId: string,
      yearId?: string,
    ): Promise<AttendanceStudentYear> {
      const student = await studentYears(ctx.db, studentId);
      if (!student || !student.years.length) throw errors.notFound('Student');
      const today = todayIst();
      const current = yearId ? null : await academicYearOn(ctx.db, today);
      const placed =
        student.years.find((y) => y.yearId === (yearId ?? current?.id)) ??
        (yearId ? undefined : student.years[0]);
      if (!placed) throw errors.notFound('Student');
      const allowed = await allowedSections(ctx, who, ATTENDANCE_PERMISSIONS.read, placed.yearId);
      if (!allows(allowed, placed.sectionId)) throw errors.notFound('Student');
      const year = await getAcademicYear(ctx.db, placed.yearId);
      if (!year) throw errors.notFound('Student');

      const to = year.endDate < today ? year.endDate : today;
      const started = year.startDate <= to;
      const [open, marks] = await Promise.all([
        started ? schoolDays(ctx.db, year.startDate, to) : Promise.resolve([]),
        started ? attendanceRepo.studentRecords(ctx.db, studentId, year.startDate, to) : [],
      ]);

      const months = new Map<
        string,
        { schoolDays: number; markedDays: number; counts: AttendanceCounts }
      >();
      const monthOf = (m: string) => {
        if (!months.has(m)) months.set(m, { schoolDays: 0, markedDays: 0, counts: emptyCounts() });
        return months.get(m)!;
      };
      // Every month that has started, even one with no school days.
      if (started) {
        for (let m = year.startDate.slice(0, 7); m <= to.slice(0, 7);) {
          monthOf(m);
          const [y, mm] = m.split('-').map(Number) as [number, number];
          m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`;
        }
      }
      for (const d of open) monthOf(d.slice(0, 7)).schoolDays += 1;
      const total = emptyCounts();
      const away: AttendanceStudentYear['away'] = [];
      for (const r of marks) {
        const date = fromDbDate(r.date);
        const b = monthOf(date.slice(0, 7));
        b.markedDays += 1;
        b.counts[r.status] += 1;
        total[r.status] += 1;
        if (r.status !== 'present') away.push({ date, status: r.status });
      }

      return {
        studentId,
        name: student.name,
        year: { id: year.id, label: year.label },
        years: student.years.map((y) => ({ id: y.yearId, label: y.yearLabel })),
        placement: {
          sectionId: placed.sectionId,
          classLabel: placed.classLabel,
          sectionName: placed.sectionName,
          rollNo: placed.rollNo,
        },
        today,
        months: [...months]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([month, b]) => ({ month, ...b, percent: attendancePercent(b.counts) })),
        totals: {
          schoolDays: open.length,
          markedDays: marks.length,
          counts: total,
          percent: attendancePercent(total),
        },
        away: away.reverse(),
        lowPercent: ATTENDANCE_LOW_PERCENT,
      };
    },
  };
}
