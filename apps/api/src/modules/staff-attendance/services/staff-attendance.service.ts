import {
  STAFF_ATTENDANCE_PERMISSIONS as P,
  todayIst,
  type StaffMark,
  type StaffMonth,
  type StaffRegister,
  type StaffRegisterSave,
} from '@usms/shared';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError } from '../../../platform/errors/index.js';
import { schoolDay, schoolDays } from '../../core-settings/index.js';
import { approvedLeaveOn } from '../../leave/index.js';
import { listActiveStaff, staffCards } from '../../staff/index.js';
import { staffAttendanceRepo as repo } from '../repo/staff-attendance.repo.js';

const toDate = (d: string) => new Date(`${d}T00:00:00Z`);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

/**
 * The office's daily staff register (staff-attendance.md §13): present / absent / half day / late
 * per school day; approved leave fills in from the Leave module; a record only, never pay.
 */
export function staffAttendanceService(ctx: PlatformContext) {
  const db = ctx.db;

  /** Approved leave per staff member and date (empty while Leave is off). */
  async function leaveOn(from: string, to: string) {
    const out = new Map<string, { type: string; halfDay: 'first' | 'second' | null }>();
    if (!ctx.registry.isEnabled('leave')) return out;
    for (const l of await approvedLeaveOn(db, from, to))
      for (let d = l.fromDate; d <= l.toDate; d = ymd(new Date(toDate(d).getTime() + 86_400_000)))
        if (d >= from && d <= to)
          out.set(`${l.staffId}:${d}`, { type: l.typeName, halfDay: l.halfDay });
    return out;
  }

  return {
    async day(who: Principal, date = todayIst()): Promise<StaffRegister> {
      const open = await schoolDay(db, date);
      const staff = await listActiveStaff(db);
      const [cards, marks, leave] = await Promise.all([
        staffCards(
          db,
          staff.map((s) => s.id),
        ),
        repo.between(db, toDate(date), toDate(date)),
        leaveOn(date, date),
      ]);
      const byStaff = new Map(marks.map((m) => [m.staffId, m]));
      const last = marks[0];
      const names = await repo.userNames(db, last?.markedBy ? [last.markedBy] : []);
      return {
        date,
        closed: open.open
          ? null
          : {
              kind: open.reason.kind,
              title: open.reason.kind === 'holiday' ? open.reason.title : null,
            },
        rows: staff.map((s) => {
          const m = byStaff.get(s.id);
          return {
            staff: {
              id: s.id,
              name: s.name,
              designation: s.designation,
              employeeCode: cards.get(s.id)?.employeeCode ?? '',
            },
            mark: (m?.mark as StaffMark | undefined) ?? null,
            note: m?.note ?? null,
            leave: leave.get(`${s.id}:${date}`) ?? null,
          };
        }),
        markedBy: last?.markedBy ? (names.get(last.markedBy) ?? null) : null,
        markedAt: last?.updatedAt.toISOString() ?? null,
        canMark: who.permissions.has(P.mark),
      };
    },

    /** Saves marks for a school day (not in the future; full-day leave can't be marked). */
    async save(who: Principal, b: StaffRegisterSave, meta: AuditRequestMeta) {
      if (b.date > todayIst()) throw invalid('date', 'Can’t mark a day in the future');
      const open = await schoolDay(db, b.date);
      if (!open.open)
        throw new AppError('CONFLICT', 409, 'The school is closed that day.', { reason: 'closed' });
      const active = new Set((await listActiveStaff(db)).map((s) => s.id));
      const leave = await leaveOn(b.date, b.date);
      if (new Set(b.marks.map((m) => m.staffId)).size !== b.marks.length)
        throw invalid('marks', 'Each person once');
      b.marks.forEach((m, i) => {
        if (!active.has(m.staffId)) throw invalid(`marks.${i}.staffId`, 'Not active staff');
        const l = leave.get(`${m.staffId}:${b.date}`);
        if (l && !l.halfDay) throw invalid(`marks.${i}.mark`, 'On leave all day');
      });
      const before = new Map(
        (await repo.between(db, toDate(b.date), toDate(b.date))).map((m) => [m.staffId, m.mark]),
      );
      await db.$transaction(async (tx) => {
        for (const m of b.marks)
          await repo.upsert(tx, m.staffId, toDate(b.date), {
            mark: m.mark,
            note: m.note?.trim() || null,
            markedBy: meta.actorId,
          });
        const changed = b.marks.filter(
          (m) => before.has(m.staffId) && before.get(m.staffId) !== m.mark,
        );
        const count = (k: StaffMark) => b.marks.filter((m) => m.mark === k).length;
        await ctx.audit.record(tx, meta, {
          action: before.size ? 'staff-attendance.day.update' : 'staff-attendance.day.mark',
          entity: 'sta_day',
          entityId: null,
          before: changed.length
            ? Object.fromEntries(changed.map((m) => [m.staffId, before.get(m.staffId)]))
            : null,
          after: {
            date: b.date,
            present: count('present'),
            late: count('late'),
            halfDay: count('half_day'),
            absent: count('absent'),
            changed: Object.fromEntries(changed.map((m) => [m.staffId, m.mark])),
          },
        });
      });
      ctx.sse.broadcast('staff-attendance.changed', {});
      return this.day(who, b.date);
    },

    /** A month per person: marks, leave and school days not marked. */
    async month(month = todayIst().slice(0, 7)): Promise<StaffMonth> {
      const [y, mo] = month.split('-').map(Number);
      const from = `${month}-01`;
      const end = ymd(new Date(Date.UTC(y!, mo!, 0)));
      const to = end < todayIst() ? end : todayIst() < from ? from : todayIst();
      const days = from > todayIst() ? [] : await schoolDays(db, from, to);
      const open = new Set(days);
      const [staff, marks, leave] = await Promise.all([
        listActiveStaff(db),
        repo.between(db, toDate(from), toDate(to)),
        leaveOn(from, to),
      ]);
      const rows = staff.map((s) => {
        const mine = marks.filter((m) => m.staffId === s.id && open.has(ymd(m.date)));
        const n = (k: StaffMark) => mine.filter((m) => m.mark === k).length;
        let onLeave = 0;
        for (const d of days) {
          const l = leave.get(`${s.id}:${d}`);
          if (l) {
            onLeave += l.halfDay ? 0.5 : 1;
          }
        }
        const markedDays = new Set(mine.map((m) => ymd(m.date)));
        const allDayLeave = (d: string) => {
          const l = leave.get(`${s.id}:${d}`);
          return !!l && !l.halfDay;
        };
        const notMarked = days.filter((d) => !markedDays.has(d) && !allDayLeave(d)).length;
        return {
          staff: { id: s.id, name: s.name, designation: s.designation },
          present: n('present'),
          late: n('late'),
          halfDay: n('half_day'),
          absent: n('absent'),
          leave: onLeave,
          notMarked,
        };
      });
      return { month, schoolDays: days.length, rows };
    },

    async monthCsv(month: string) {
      const m = await this.month(month);
      const head = [
        'Staff',
        'Designation',
        'Present',
        'Late',
        'Half day',
        'Absent',
        'Leave',
        'Not marked',
      ];
      const cell = (x: string) => (/[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x);
      const lines = m.rows.map((r) =>
        [
          r.staff.name,
          r.staff.designation,
          r.present,
          r.late,
          r.halfDay,
          r.absent,
          r.leave,
          r.notMarked,
        ]
          .map((x) => cell(String(x)))
          .join(','),
      );
      return {
        csv: [head.join(','), ...lines].join('\r\n') + '\r\n',
        fileName: `staff-attendance-${month}.csv`,
      };
    },
  };
}
