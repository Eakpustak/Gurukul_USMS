import {
  ATTENDANCE_PERMISSIONS,
  emptyCounts,
  todayIst,
  type AttendanceCounts,
  type AttendanceDay,
  type AttendanceMarkedEvent,
  type ChildAttendance,
  type AttendanceSave,
  type AttendanceSheet,
  type AttendanceStatus,
  type ClosedDay,
} from '@usms/shared';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { getSectionPlacement, listYearClasses } from '../../academics/index.js';
import { academicYearOn, schoolDay, schoolDays } from '../../core-settings/index.js';
import { isGuardianOf, rosterCounts, sectionRoster } from '../../students/index.js';
import { attendanceRepo, correctionRepo, fromDbDate, leaveRepo } from '../repo/attendance.repo.js';
import { leftEarlyOn } from '../../visitors/index.js';
import { allowedSections as allowedSectionsOf, allows } from './scope.js';

const P = ATTENDANCE_PERMISSIONS;

/** "Today" is the school's local date (IST until schools get a time zone setting). */
const today = () => todayIst();

const countsOf = (list: Array<{ status: AttendanceStatus; n: number }>): AttendanceCounts => {
  const c = emptyCounts();
  for (const x of list) c[x.status] += x.n;
  return c;
};

const closedMessage = (c: ClosedDay) =>
  c.kind === 'future'
    ? "Attendance can't be taken for a future date."
    : c.kind === 'weekly'
      ? 'The school is closed that day (weekly off).'
      : c.kind === 'holiday'
        ? `The school is closed that day (${c.title}).`
        : 'That date is outside the academic year.';

export function attendanceService(ctx: PlatformContext) {
  const changed = (data: { date: string; sectionId: string }) =>
    ctx.sse.broadcast('attendance.changed', data);

  /** Is the school open on `date`, and the reason if not. Future dates are closed. */
  async function dayState(date: string): Promise<ClosedDay | null> {
    if (date > today()) return { kind: 'future' };
    const d = await schoolDay(ctx.db, date);
    return d.open ? null : d.reason;
  }

  const allowedSections = (who: Principal, permission: string, yearId: string) =>
    allowedSectionsOf(ctx, who, permission, yearId);

  /** Section + checks shared by the sheet and save: exists, readable, date within its year. */
  async function load(who: Principal, sectionId: string, date: string) {
    const placement = await getSectionPlacement(ctx.db, sectionId);
    if (!placement) throw errors.notFound('Section');
    if (!allows(await allowedSections(who, P.read, placement.yearId), sectionId)) {
      throw errors.forbidden(P.read);
    }
    const year = await academicYearOn(ctx.db, date);
    let closed = await dayState(date);
    // The date must fall in the year the section belongs to (sections are per year).
    if (!closed && year?.id !== placement.yearId) closed = { kind: 'no-year' };
    const isPast = date < today();
    const edit = await allowedSections(who, isPast ? P.amend : P.mark, placement.yearId);
    const canEdit = !closed && allows(edit, sectionId);
    const ask =
      isPast && !closed && !canEdit
        ? await allowedSections(who, P.correctionRequest, placement.yearId)
        : new Set<string>();
    return {
      placement,
      closed,
      isPast,
      canEdit,
      mayAskCorrection: allows(ask, sectionId),
      editPermission: isPast ? P.amend : P.mark,
    };
  }

  async function sheet(who: Principal, sectionId: string, date: string): Promise<AttendanceSheet> {
    const { placement, closed, isPast, canEdit, mayAskCorrection } = await load(
      who,
      sectionId,
      date,
    );
    const [roster, session] = await Promise.all([
      sectionRoster(ctx.db, sectionId),
      attendanceRepo.findSession(ctx.db, sectionId, date),
    ]);
    const pending = session ? (await correctionRepo.pendingOf(ctx.db, session.id)).length : 0;
    const onLeave = await leaveRepo.approvedOn(
      ctx.db,
      roster.map((s) => s.studentId),
      date,
    );
    // Gate passes (visitors.md §13 (8)): shown beside the child; the mark doesn't change.
    const left = ctx.registry.isEnabled('visitors')
      ? await leftEarlyOn(
          ctx,
          roster.map((s) => s.studentId),
          date,
        )
      : new Map<string, { at: string; with: string }>();
    const byStudent = new Map(session?.records.map((r) => [r.studentId, r]) ?? []);
    const rows = roster.map((s) => {
      const r = byStudent.get(s.studentId);
      return {
        ...s,
        status: r?.status ?? null,
        note: r?.note ?? null,
        onLeave: onLeave.has(s.studentId),
        leftEarly: left.get(s.studentId) ?? null,
      };
    });
    return {
      sectionId,
      classLabel: placement.classLabel,
      sectionName: placement.sectionName,
      date,
      open: !closed,
      closed,
      canEdit,
      needsReason: canEdit && isPast,
      // Only a marked day can be corrected (an unmarked one is taken by the office).
      canRequestCorrection: mayAskCorrection && Boolean(session),
      pendingCorrections: pending,
      marked: session
        ? {
            submittedAt: session.submittedAt.toISOString(),
            updatedAt: session.updatedAt.toISOString(),
            counts: countsOf(
              rows.filter((r) => r.status).map((r) => ({ status: r.status!, n: 1 })),
            ),
          }
        : null,
      rows,
    };
  }

  return {
    /** Sections visible to the caller on one date, marked or not. */
    async day(who: Principal, date = today()): Promise<AttendanceDay> {
      const closed = await dayState(date);
      const year = await academicYearOn(ctx.db, date);
      if (!year) {
        return {
          date,
          today: today(),
          open: false,
          closed: closed ?? { kind: 'no-year' },
          sections: [],
        };
      }
      const allowed = await allowedSections(who, P.read, year.id);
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
      const markable = await allowedSections(who, P.mark, year.id);
      const ids = sections.map((s) => s.sectionId);
      const [counts, sessions] = await Promise.all([
        rosterCounts(ctx.db, ids),
        attendanceRepo.daySessions(ctx.db, ids, date),
      ]);
      const bySection = new Map(sessions.map((s) => [s.sectionId, s]));
      return {
        date,
        today: today(),
        open: !closed,
        closed,
        sections: sections.map((s) => {
          const session = bySection.get(s.sectionId);
          return {
            ...s,
            students: counts.get(s.sectionId) ?? 0,
            canMark: allows(markable, s.sectionId),
            marked: session
              ? { submittedAt: session.submittedAt.toISOString(), counts: countsOf(session.counts) }
              : null,
          };
        }),
      };
    },

    sheet,

    /**
     * A parent's view of one child for a month (default: this month): today's mark and each
     * school day so far. Not their child → 404 (never reveal who else is enrolled). Teacher
     * notes are internal and left out.
     */
    async child(who: Principal, studentId: string, month?: string): Promise<ChildAttendance> {
      if (!(await isGuardianOf(ctx.db, who.userId, studentId))) throw errors.notFound('Student');
      const now = today();
      const m = month ?? now.slice(0, 7);
      const from = `${m}-01`;
      const last = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0));
      const end = last.toISOString().slice(0, 10);
      const to = end < now ? end : now;
      const [open, marks, closedToday] = await Promise.all([
        from <= to ? schoolDays(ctx.db, from, to) : Promise.resolve([]),
        from <= to ? attendanceRepo.studentRecords(ctx.db, studentId, from, to) : [],
        dayState(now),
      ]);
      const byDate = new Map(marks.map((r) => [fromDbDate(r.date), r.status]));
      const counts = countsOf(marks.map((r) => ({ status: r.status, n: 1 })));
      // This month's marks already include today; another month needs one more lookup.
      const todayMark =
        m === now.slice(0, 7)
          ? (byDate.get(now) ?? null)
          : ((await attendanceRepo.studentRecords(ctx.db, studentId, now, now))[0]?.status ?? null);
      return {
        studentId,
        month: m,
        today: now,
        todayStatus: { open: !closedToday, closed: closedToday, status: todayMark },
        // A day the school marked is shown even if the calendar later closed it.
        days: [...new Set([...open, ...byDate.keys()])]
          .sort()
          .map((date) => ({ date, status: byDate.get(date) ?? null })),
        counts,
      };
    },

    /**
     * Saves a whole section's day. Today: `mark`. A past day: `amend` + reason, audited as an
     * amendment (no silent edits to history). Every rostered student exactly once.
     */
    async save(
      who: Principal,
      sectionId: string,
      date: string,
      body: AttendanceSave,
      meta: AuditRequestMeta,
    ): Promise<AttendanceSheet> {
      const { placement, closed, isPast, canEdit, editPermission } = await load(
        who,
        sectionId,
        date,
      );
      if (closed) throw errors.conflict(closedMessage(closed));
      if (!canEdit) throw errors.forbidden(editPermission);
      const reason = body.reason?.trim();
      if (isPast && !reason) {
        throw new AppError('VALIDATION_ERROR', 400, 'Say why this past day is being changed.', {
          errors: [{ path: 'reason', message: 'Say why this past day is being changed.' }],
        });
      }

      const roster = await sectionRoster(ctx.db, sectionId);
      const onRoster = new Set(roster.map((s) => s.studentId));
      const seen = new Set<string>();
      const problems: Array<{ path: string; message: string }> = [];
      body.records.forEach((r, i) => {
        if (!onRoster.has(r.studentId))
          problems.push({ path: `records.${i}.studentId`, message: 'Not in this section.' });
        else if (seen.has(r.studentId))
          problems.push({ path: `records.${i}.studentId`, message: 'Listed twice.' });
        seen.add(r.studentId);
      });
      const missing = roster.filter((s) => !seen.has(s.studentId));
      if (missing.length) {
        problems.push({
          path: 'records',
          message: `${missing.length} student${missing.length === 1 ? ' is' : 's are'} not marked.`,
        });
      }
      if (problems.length) {
        throw new AppError('VALIDATION_ERROR', 400, 'Every student needs exactly one mark.', {
          errors: problems,
        });
      }

      const records = body.records.map((r) => ({
        studentId: r.studentId,
        status: r.status,
        note: r.note?.trim() || null,
      }));

      await ctx.db.$transaction(async (tx) => {
        const before = await attendanceRepo.findSession(tx, sectionId, date);
        const prev = new Map(before?.records.map((r) => [r.studentId, r]) ?? []);
        const session = await attendanceRepo.upsertSession(tx, {
          sectionId,
          academicYearId: placement.yearId,
          date,
          actorId: meta.actorId,
        });
        await attendanceRepo.replaceRecords(tx, session.id, date, records);

        // Audit: statuses by student id only — never names or note text (no PII in audit).
        const changes = records
          .filter((r) => prev.get(r.studentId)?.status !== r.status)
          .map((r) => ({
            studentId: r.studentId,
            from: prev.get(r.studentId)?.status ?? null,
            to: r.status,
          }));
        const notesChanged = records.filter(
          (r) => (prev.get(r.studentId)?.note ?? null) !== r.note,
        ).length;
        await ctx.audit.record(tx, meta, {
          action: !before ? 'attendance.mark' : isPast ? 'attendance.amend' : 'attendance.update',
          entity: 'attendance_session',
          entityId: session.id,
          before: before
            ? { counts: countsOf(before.records.map((r) => ({ status: r.status, n: 1 }))) }
            : null,
          after: {
            sectionId,
            date,
            counts: countsOf(records.map((r) => ({ status: r.status, n: 1 }))),
            changes,
            notesChanged,
            ...(isPast ? { reason } : {}),
          },
        });
        await ctx.events.publish(tx, 'attendance.marked', {
          sessionId: session.id,
          sectionId,
          date,
          absentStudentIds: records.filter((r) => r.status === 'absent').map((r) => r.studentId),
          clearedStudents: records
            .filter((r) => prev.get(r.studentId)?.status === 'absent' && r.status !== 'absent')
            .map((r) => ({ studentId: r.studentId, status: r.status })),
          amended: isPast,
        } satisfies AttendanceMarkedEvent);
      });
      changed({ date, sectionId });
      return sheet(who, sectionId, date);
    },
  };
}
