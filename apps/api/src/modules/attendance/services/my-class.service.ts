import {
  ATTENDANCE_LOW_PERCENT,
  ATTENDANCE_PERMISSIONS,
  attendancePercent,
  emptyCounts,
  todayIst,
  type AttendanceCounts,
  type AttendanceStatus,
  type MyClass,
  type MyClassSection,
} from '@usms/shared';
import type { PlatformContext, Principal } from '../../../platform/context.js';
import { listYearClasses } from '../../academics/index.js';
import { academicYearOn, schoolDay } from '../../core-settings/index.js';
import { sectionRoster } from '../../students/index.js';
import { attendanceRepo, leaveRepo } from '../repo/attendance.repo.js';
import { allowedSections, allows } from './scope.js';

/** How far ahead "upcoming leave" looks. */
const UPCOMING_DAYS = 7;
const AWAY: ReadonlySet<AttendanceStatus> = new Set(['absent', 'late', 'half_day']);

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * The class-teacher view: for each section the caller is *class teacher* of this year (subject
 * sections don't count), today's register, who is away or on leave, waiting leave, and the
 * year so far with students below the low mark. Read-only.
 */
export function myClassService(ctx: PlatformContext) {
  async function section(
    s: { sectionId: string; classLabel: string; sectionName: string },
    today: string,
    yearFrom: string,
    yearTo: string,
  ): Promise<MyClassSection> {
    const roster = await sectionRoster(ctx.db, s.sectionId);
    const ids = roster.map((r) => r.studentId);
    const [session, leave, pendingLeave, range] = await Promise.all([
      attendanceRepo.findSession(ctx.db, s.sectionId, today),
      leaveRepo.approvedBetween(ctx.db, ids, today, addDays(today, UPCOMING_DAYS)),
      leaveRepo.pendingCount(ctx.db, ids),
      yearFrom <= yearTo
        ? attendanceRepo.rangeSessionCounts(ctx.db, [s.sectionId], yearFrom, yearTo)
        : Promise.resolve({ sessions: [], counts: [] }),
    ]);
    const perStudent = await attendanceRepo.studentCounts(
      ctx.db,
      range.sessions.map((x) => x.id),
    );

    const who = (id: string) => {
      const r = roster.find((x) => x.studentId === id)!;
      return { studentId: id, name: r.name, rollNo: r.rollNo };
    };
    const onRoll = new Set(ids);

    const todayCounts = emptyCounts();
    const status = new Map(session?.records.map((r) => [r.studentId, r.status]) ?? []);
    for (const st of status.values()) todayCounts[st] += 1;
    const away = roster
      .filter((r) => AWAY.has(status.get(r.studentId) as AttendanceStatus))
      .map((r) => ({ ...who(r.studentId), status: status.get(r.studentId)! }));

    // A student may have back-to-back requests: keep the furthest end today, the first upcoming.
    const leaveToday = new Map<string, string>();
    const upcoming = new Map<string, { fromDate: string; toDate: string }>();
    for (const l of leave) {
      if (l.fromDate <= today) {
        const prev = leaveToday.get(l.studentId);
        if (!prev || l.toDate > prev) leaveToday.set(l.studentId, l.toDate);
      } else if (!upcoming.has(l.studentId)) {
        upcoming.set(l.studentId, { fromDate: l.fromDate, toDate: l.toDate });
      }
    }

    const counts = new Map<string, AttendanceCounts>();
    for (const r of perStudent) {
      if (!onRoll.has(r.studentId)) continue; // left the section: not this teacher's concern now
      if (!counts.has(r.studentId)) counts.set(r.studentId, emptyCounts());
      counts.get(r.studentId)![r.status] += r.n;
    }
    const total = emptyCounts();
    for (const c of range.counts) total[c.status] += c.n;
    const low = roster
      .map((r) => {
        const c = counts.get(r.studentId);
        return { ...who(r.studentId), percent: c ? attendancePercent(c) : null };
      })
      .filter((r): r is typeof r & { percent: number } => r.percent !== null)
      .filter((r) => r.percent < ATTENDANCE_LOW_PERCENT)
      .sort((a, b) => a.percent - b.percent || a.name.localeCompare(b.name));

    return {
      ...s,
      students: roster.length,
      marked: session
        ? { submittedAt: session.submittedAt.toISOString(), counts: todayCounts }
        : null,
      away,
      onLeave: [...leaveToday].map(([id, toDate]) => ({ ...who(id), toDate })),
      upcomingLeave: [...upcoming]
        .map(([id, d]) => ({ ...who(id), ...d }))
        .sort((a, b) => a.fromDate.localeCompare(b.fromDate) || a.name.localeCompare(b.name)),
      pendingLeave,
      year: { markedDays: range.sessions.length, percent: attendancePercent(total), low },
    };
  }

  return {
    async myClass(who: Principal): Promise<MyClass> {
      const today = todayIst();
      const year = await academicYearOn(ctx.db, today);
      if (!year) {
        return {
          today,
          open: false,
          closed: { kind: 'no-year' },
          yearLabel: null,
          sections: [],
          lowPercent: ATTENDANCE_LOW_PERCENT,
        };
      }
      const [day, mine, readable] = await Promise.all([
        schoolDay(ctx.db, today),
        ctx.scopes.classSections(who.userId, year.id),
        allowedSections(ctx, who, ATTENDANCE_PERMISSIONS.read, year.id),
      ]);
      const own = new Set(mine);
      const sections = (await listYearClasses(ctx.db, year.id)).flatMap((c) =>
        c.sections
          .filter((s) => own.has(s.id) && allows(readable, s.id))
          .map((s) => ({ sectionId: s.id, classLabel: c.label, sectionName: s.name })),
      );
      const yearTo = year.endDate < today ? year.endDate : today;
      return {
        today,
        open: day.open,
        closed: day.open ? null : day.reason,
        yearLabel: year.label,
        sections: await Promise.all(sections.map((s) => section(s, today, year.startDate, yearTo))),
        lowPercent: ATTENDANCE_LOW_PERCENT,
      };
    },
  };
}
