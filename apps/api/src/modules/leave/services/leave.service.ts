import {
  STAFF_LEAVE_PERMISSIONS,
  STAFF_LEAVE_STARTERS,
  fullName,
  todayIst,
  type StaffLeaveBalance,
  type StaffLeaveOptions,
  type StaffLeaveRequest,
  type StaffLeaveRequestInputSchema,
  type StaffLeaveStatus,
  type StaffLeaveDay,
  type StaffLeaveMonth,
  type StaffLeavePeriods,
  type StaffLeaveType,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { notify } from '../../core-notifications/index.js';
import { usersHolding } from '../../core-rbac/index.js';
import { academicYearOn, schoolDays } from '../../core-settings/index.js';
import { listActiveStaff, staffOfUser } from '../../staff/index.js';
import { teacherLessonsOn } from '../../timetable/index.js';
import { fromDbDate, leaveRepo, toDbDate, type LeaveRow } from '../repo/leave.repo.js';

const P = STAFF_LEAVE_PERMISSIONS;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

const days = (halves: number) => halves / 2;
const dayFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const day = (iso: string) => dayFmt.format(new Date(`${iso}T00:00:00Z`));
const span = (r: { fromDate: Date; toDate: Date; halfDay: string | null }) => {
  const f = fromDbDate(r.fromDate);
  const t = fromDbDate(r.toDate);
  return `${day(f)}${f === t ? '' : ` – ${day(t)}`}${r.halfDay ? ' (half day)' : ''}`;
};

/** What the audit log keeps: never the reason (it may be about someone's health). */
const auditShape = (r: LeaveRow) => ({
  staffId: r.staffId,
  typeId: r.typeId,
  fromDate: fromDbDate(r.fromDate),
  toDate: fromDbDate(r.toDate),
  halfDay: r.halfDay,
  halves: r.halves,
  unpaidHalves: r.unpaidHalves,
  status: r.status,
});

/**
 * Staff leave slice 1 (leave.md §13). Scope `all` (principal, office) sees and applies for
 * everyone; `own-record` (teachers, accountant) only their own staff record. Only
 * `leave:request:approve` (principal) decides, and never their own leave.
 */
export function leaveService(ctx: PlatformContext) {
  const db = ctx.db;

  const everyone = (who: Principal, permission: string) => scopeFor(who, permission) === 'all';

  /** The staff ids the user may see for a permission: null = everyone. */
  async function reach(who: Principal, permission: string) {
    if (everyone(who, permission))
      return { all: true as const, me: await staffOfUser(db, who.userId) };
    const me = scopeFor(who, permission) ? await staffOfUser(db, who.userId) : null;
    return { all: false as const, me };
  }

  const mayDecide = (who: Principal, r: LeaveRow) =>
    everyone(who, P.approve) && r.staff.userId !== who.userId;

  function view(who: Principal, r: LeaveRow, readAll: boolean): StaffLeaveRequest {
    const mine = r.staff.userId === who.userId;
    const pending = r.status === 'pending';
    return {
      id: r.id,
      staffId: r.staffId,
      staffName: fullName(r.staff),
      designation: r.staff.designation,
      typeId: r.typeId,
      typeName: r.type.name,
      fromDate: fromDbDate(r.fromDate),
      toDate: fromDbDate(r.toDate),
      halfDay: (r.halfDay as 'first' | 'second' | null) ?? null,
      days: days(r.halves),
      unpaidDays: days(r.unpaidHalves),
      reason: mine || readAll ? r.reason : null,
      status: r.status as StaffLeaveStatus,
      decisionNote: r.decisionNote,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      canDecide: pending && mayDecide(who, r),
      canCancel:
        (pending && (mine || r.appliedBy === who.userId || everyone(who, P.apply))) ||
        (r.status === 'approved' && mayDecide(who, r)),
    };
  }

  /** Loads a request the user may see, or 404. */
  async function load(who: Principal, id: string) {
    const r = await leaveRepo.find(db, id);
    if (!r) throw errors.notFound('Leave');
    const see = await reach(who, P.read);
    const sees =
      see.all ||
      everyone(who, P.approve) ||
      r.staff.userId === who.userId ||
      r.appliedBy === who.userId;
    if (!sees) throw errors.notFound('Leave');
    return r;
  }

  const typeView = (t: {
    id: string;
    name: string;
    daysPerYear: number;
    active: boolean;
  }): StaffLeaveType => ({
    id: t.id,
    name: t.name,
    daysPerYear: t.daysPerYear,
    active: t.active,
  });

  /** Unique-name clash on lv_types → a friendly 409. */
  const nameTaken = (e: unknown) =>
    String((e as { message?: string })?.message ?? '').includes('lv_types_school_name_key');

  /** Approvers to tell about a new request: principals, or anyone who may approve. */
  async function approvers(exceptUserId: string | null) {
    const principals = await usersHolding(db, P.approve, ['principal']);
    const list = principals.length ? principals : await usersHolding(db, P.approve);
    return list.map((u) => u.id).filter((id) => id !== exceptUserId);
  }

  /** A teacher's periods on some school days (empty while the Timetable module is off). */
  async function lessonsOn(staffId: string, dates: string[]) {
    if (!ctx.registry.isEnabled('timetable') || !dates.length) return new Map<string, never[]>();
    return teacherLessonsOn(db, staffId, dates);
  }

  /** The principal and the office see everyone's day and month (slice 2). */
  function needsAll(who: Principal) {
    if (!everyone(who, P.read) && !everyone(who, P.approve))
      throw errors.forbidden(`${P.read} (everyone)`);
  }

  const asOpen = (status: string) => status as 'pending' | 'approved';

  return {
    async options(who: Principal): Promise<StaffLeaveOptions> {
      const [me, types] = await Promise.all([staffOfUser(db, who.userId), leaveRepo.types(db)]);
      const all = everyone(who, P.read) || everyone(who, P.apply);
      return {
        today: todayIst(),
        me: me ? { id: me.id, name: me.name } : null,
        canApplyForOthers: everyone(who, P.apply),
        canApprove: everyone(who, P.approve),
        canManageTypes: !!scopeFor(who, P.typeManage),
        staff: all ? await listActiveStaff(db) : me ? [me] : [],
        types: types.map(typeView),
      };
    },

    /* ---------- slice 2: periods to cover, day and month ---------- */

    /** The periods each school day of a leave leaves uncovered. */
    async periods(who: Principal, id: string): Promise<StaffLeavePeriods> {
      const r = await load(who, id);
      const dates = await schoolDays(db, fromDbDate(r.fromDate), fromDbDate(r.toDate));
      const lessons = await lessonsOn(r.staffId, dates);
      const out = dates.map((date) => ({
        date,
        halfDay: (r.halfDay as 'first' | 'second' | null) ?? null,
        periods: lessons.get(date) ?? [],
      }));
      return {
        timetable: ctx.registry.isEnabled('timetable'),
        days: out,
        total: out.reduce((n, d) => n + d.periods.length, 0),
      };
    },

    /** Who is on leave (approved or waiting) on a day, with the periods they'd have taught. */
    async day(who: Principal, date: string): Promise<StaffLeaveDay> {
      needsAll(who);
      const [rows, open] = await Promise.all([
        leaveRepo.between(db, date, date),
        schoolDays(db, date, date),
      ]);
      const data = [];
      for (const r of rows) {
        const lessons = open.length ? await lessonsOn(r.staffId, [date]) : new Map();
        data.push({
          requestId: r.id,
          staffId: r.staffId,
          staffName: fullName(r.staff),
          typeName: r.type.name,
          status: asOpen(r.status),
          halfDay: (r.halfDay as 'first' | 'second' | null) ?? null,
          periods: lessons.get(date) ?? [],
        });
      }
      return {
        date,
        schoolDay: open.length > 0,
        timetable: ctx.registry.isEnabled('timetable'),
        data,
      };
    },

    /** Leave on each school day of a month. */
    async month(who: Principal, month: string): Promise<StaffLeaveMonth> {
      needsAll(who);
      const from = `${month}-01`;
      const end = new Date(`${from}T00:00:00Z`);
      end.setUTCMonth(end.getUTCMonth() + 1, 0);
      const to = end.toISOString().slice(0, 10);
      const [rows, open] = await Promise.all([
        leaveRepo.between(db, from, to),
        schoolDays(db, from, to),
      ]);
      return {
        month,
        days: open
          .map((date) => ({
            date,
            people: rows
              .filter((r) => fromDbDate(r.fromDate) <= date && fromDbDate(r.toDate) >= date)
              .map((r) => ({
                requestId: r.id,
                staffName: fullName(r.staff),
                typeName: r.type.name,
                status: asOpen(r.status),
                halfDay: (r.halfDay as 'first' | 'second' | null) ?? null,
              })),
          }))
          .filter((d) => d.people.length),
      };
    },

    /* ---------- types ---------- */

    async types() {
      return { data: (await leaveRepo.types(db)).map(typeView) };
    },

    async createType(body: { name: string; daysPerYear: number }, meta: AuditRequestMeta) {
      try {
        return typeView(
          await db.$transaction(async (tx) => {
            const t = await leaveRepo.createType(tx, {
              ...body,
              createdBy: meta.actorId,
              updatedBy: meta.actorId,
            });
            await ctx.audit.record(tx, meta, {
              action: 'leave.type.create',
              entity: 'leave_type',
              entityId: t.id,
              after: body,
            });
            return t;
          }),
        );
      } catch (e) {
        if (nameTaken(e)) throw invalid('name', 'There is already a leave type with this name');
        throw e;
      }
    },

    async updateType(
      id: string,
      body: { name?: string; daysPerYear?: number; active?: boolean },
      meta: AuditRequestMeta,
    ) {
      const before = await leaveRepo.type(db, id);
      if (!before) throw errors.notFound('Leave type');
      try {
        return typeView(
          await db.$transaction(async (tx) => {
            const t = await leaveRepo.updateType(tx, id, { ...body, updatedBy: meta.actorId });
            await ctx.audit.record(tx, meta, {
              action: 'leave.type.update',
              entity: 'leave_type',
              entityId: id,
              before: { name: before.name, daysPerYear: before.daysPerYear, active: before.active },
              after: body,
            });
            return t;
          }),
        );
      } catch (e) {
        if (nameTaken(e)) throw invalid('name', 'There is already a leave type with this name');
        throw e;
      }
    },

    /** Adds the starter types the school doesn't have yet (by name). */
    async starters(meta: AuditRequestMeta) {
      const have = new Set((await leaveRepo.types(db)).map((t) => t.name.toLowerCase()));
      const add = STAFF_LEAVE_STARTERS.filter((s) => !have.has(s.name.toLowerCase()));
      await db.$transaction(async (tx) => {
        for (const s of add) {
          const t = await leaveRepo.createType(tx, {
            name: s.name,
            daysPerYear: s.daysPerYear,
            createdBy: meta.actorId,
            updatedBy: meta.actorId,
          });
          await ctx.audit.record(tx, meta, {
            action: 'leave.type.create',
            entity: 'leave_type',
            entityId: t.id,
            after: { name: s.name, daysPerYear: s.daysPerYear, starter: true },
          });
        }
      });
      return { data: (await leaveRepo.types(db)).map(typeView) };
    },

    /* ---------- requests ---------- */

    async list(who: Principal, q: { staffId?: string; status?: StaffLeaveStatus }) {
      const see = await reach(who, P.read);
      const approver = everyone(who, P.approve);
      let staffIds: string[] | null;
      if (see.all || approver) staffIds = q.staffId ? [q.staffId] : null;
      else {
        if (!see.me || (q.staffId && q.staffId !== see.me.id)) return { data: [] };
        staffIds = [see.me.id];
      }
      const rows = await leaveRepo.list(db, { staffIds, status: q.status });
      return { data: rows.map((r) => view(who, r, see.all || approver)) };
    },

    async balance(who: Principal, staffId?: string): Promise<StaffLeaveBalance> {
      const see = await reach(who, P.read);
      const target = staffId ?? see.me?.id;
      if (!target) throw invalid('staffId', 'Choose a staff member');
      if (!see.all && !everyone(who, P.approve) && target !== see.me?.id)
        throw errors.forbidden(`${P.read} (own record)`);
      const staff = (await listActiveStaff(db)).find((s) => s.id === target);
      if (!staff) throw errors.notFound('Staff');
      const year = await academicYearOn(db, todayIst());
      if (!year)
        throw errors.conflict('There is no academic year for today. Set one up in Settings.');
      const [types, rows] = await Promise.all([
        leaveRepo.types(db),
        leaveRepo.activeInYear(db, target, year.id),
      ]);
      return {
        staffId: target,
        staffName: staff.name,
        yearLabel: year.label,
        data: types
          .filter((t) => t.active || rows.some((r) => r.typeId === t.id))
          .map((t) => {
            const mine = rows.filter((r) => r.typeId === t.id);
            const approved = mine.filter((r) => r.status === 'approved');
            const takenH = approved.reduce((n, r) => n + r.halves - r.unpaidHalves, 0);
            const unpaidH = approved.reduce((n, r) => n + r.unpaidHalves, 0);
            const waitingH = mine
              .filter((r) => r.status === 'pending')
              .reduce((n, r) => n + r.halves, 0);
            return {
              typeId: t.id,
              typeName: t.name,
              allowed: t.daysPerYear,
              taken: days(takenH),
              unpaid: days(unpaidH),
              waiting: days(waitingH),
              left: Math.max(0, t.daysPerYear - days(takenH)),
            };
          }),
      };
    },

    async apply(
      who: Principal,
      body: z.output<typeof StaffLeaveRequestInputSchema>,
      meta: AuditRequestMeta,
    ): Promise<StaffLeaveRequest> {
      const me = await staffOfUser(db, who.userId);
      const staffId = body.staffId ?? me?.id;
      if (!staffId) throw invalid('staffId', 'Choose whose leave it is');
      if (staffId !== me?.id && !everyone(who, P.apply))
        throw errors.forbidden(`${P.apply} (own record)`);
      if (!(await listActiveStaff(db)).some((s) => s.id === staffId))
        throw invalid('staffId', 'Choose a current staff member');
      const type = await leaveRepo.type(db, body.typeId);
      if (!type || !type.active) throw invalid('typeId', 'Choose a leave type');

      const year = await academicYearOn(db, body.fromDate);
      if (!year) throw invalid('fromDate', 'There is no academic year on that day');
      if (body.toDate > year.endDate)
        throw invalid(
          'toDate',
          `Leave can’t run past the end of ${year.label}. Ask for the rest separately.`,
        );
      const open = await schoolDays(db, body.fromDate, body.toDate);
      if (!open.length)
        throw invalid('toDate', 'No school days in that range (weekly offs and holidays only)');
      const halfDay = body.halfDay ?? null;
      const halves = halfDay ? 1 : open.length * 2;

      const row = await db.$transaction(async (tx) => {
        await leaveRepo.lockStaff(tx, staffId);
        const clash = (await leaveRepo.overlapping(tx, staffId, body.fromDate, body.toDate)).find(
          (o) =>
            !(
              halfDay &&
              o.halfDay &&
              o.halfDay !== halfDay &&
              fromDbDate(o.fromDate) === body.fromDate
            ),
        );
        if (clash)
          throw errors.conflict(
            `There is already leave for ${span(clash)} (${clash.status === 'approved' ? 'approved' : 'waiting'}).`,
          );
        const created = await leaveRepo.create(tx, {
          academicYearId: year.id,
          staffId,
          typeId: type.id,
          fromDate: toDbDate(body.fromDate),
          toDate: toDbDate(body.toDate),
          halfDay,
          halves,
          reason: body.reason ?? null,
          appliedBy: meta.actorId,
        });
        const told = await notify(tx, {
          userIds: await approvers(created.staff.userId),
          type: 'leave.request.created',
          title: `Leave asked: ${fullName(created.staff)}`,
          body: `${type.name}, ${span(created)} · ${days(halves)} day${halves === 2 ? '' : 's'}`,
          link: '/leave?tab=requests',
          data: { leaveId: created.id },
          dedupeKey: `leave.created:${created.id}`,
        });
        await ctx.audit.record(tx, meta, {
          action: 'leave.request.create',
          entity: 'leave_request',
          entityId: created.id,
          after: { ...auditShape(created), notified: told },
        });
        return created;
      });
      return view(who, row, everyone(who, P.read));
    },

    /** Approves: days beyond the type's balance this year are marked without pay. */
    async approve(who: Principal, id: string, note: string | null, meta: AuditRequestMeta) {
      const r = await load(who, id);
      if (!everyone(who, P.approve)) throw errors.forbidden(P.approve);
      if (r.staff.userId === who.userId)
        throw errors.forbidden('Someone else approves your own leave');
      const row = await db.$transaction(async (tx) => {
        await leaveRepo.lockStaff(tx, r.staffId);
        const now = (await leaveRepo.find(tx, id))!;
        if (now.status !== 'pending') throw errors.conflict('This leave has already been decided.');
        const type = (await leaveRepo.type(tx, now.typeId))!;
        const usedH = (await leaveRepo.activeInYear(tx, now.staffId, now.academicYearId))
          .filter((x) => x.status === 'approved' && x.typeId === now.typeId)
          .reduce((n, x) => n + x.halves - x.unpaidHalves, 0);
        const leftH = Math.max(0, type.daysPerYear * 2 - usedH);
        const unpaidHalves = Math.max(0, now.halves - leftH);
        const after = await leaveRepo.update(tx, id, {
          status: 'approved',
          unpaidHalves,
          decidedBy: meta.actorId,
          decidedAt: new Date(),
          decisionNote: note,
        });
        await tell(tx, after, 'leave.request.approved', `Leave approved: ${span(after)}`, note);
        await ctx.audit.record(tx, meta, {
          action: 'leave.request.approve',
          entity: 'leave_request',
          entityId: id,
          after: auditShape(after),
        });
        return after;
      });
      return view(who, row, true);
    },

    async decline(who: Principal, id: string, note: string, meta: AuditRequestMeta) {
      const r = await load(who, id);
      if (!everyone(who, P.approve)) throw errors.forbidden(P.approve);
      if (r.staff.userId === who.userId)
        throw errors.forbidden('Someone else decides your own leave');
      const row = await db.$transaction(async (tx) => {
        await leaveRepo.lockStaff(tx, r.staffId);
        const now = (await leaveRepo.find(tx, id))!;
        if (now.status !== 'pending') throw errors.conflict('This leave has already been decided.');
        const after = await leaveRepo.update(tx, id, {
          status: 'declined',
          decidedBy: meta.actorId,
          decidedAt: new Date(),
          decisionNote: note,
        });
        await tell(tx, after, 'leave.request.declined', `Leave declined: ${span(after)}`, note);
        await ctx.audit.record(tx, meta, {
          action: 'leave.request.decline',
          entity: 'leave_request',
          entityId: id,
          after: auditShape(after),
        });
        return after;
      });
      return view(who, row, true);
    },

    /**
     * Cancels: waiting leave by the person, whoever asked for it or the office; approved leave by
     * the principal only (its days go back to the balance).
     */
    async cancel(who: Principal, id: string, note: string | null, meta: AuditRequestMeta) {
      const r = await load(who, id);
      const v = view(who, r, true);
      if (!v.canCancel) {
        if (r.status === 'pending' || r.status === 'approved')
          throw errors.forbidden(
            r.status === 'approved' ? `${P.approve} (approved leave)` : P.apply,
          );
        throw errors.conflict('This leave is already closed.');
      }
      const row = await db.$transaction(async (tx) => {
        await leaveRepo.lockStaff(tx, r.staffId);
        const now = (await leaveRepo.find(tx, id))!;
        if (now.status !== r.status)
          throw errors.conflict('This leave changed. Reload and try again.');
        const after = await leaveRepo.update(tx, id, {
          status: 'cancelled',
          cancelledBy: meta.actorId,
          cancelledAt: new Date(),
          ...(note ? { decisionNote: note } : {}),
        });
        if (after.staff.userId !== who.userId)
          await tell(tx, after, 'leave.request.cancelled', `Leave cancelled: ${span(after)}`, note);
        await ctx.audit.record(tx, meta, {
          action: 'leave.request.cancel',
          entity: 'leave_request',
          entityId: id,
          before: { status: r.status },
          after: auditShape(after),
        });
        return after;
      });
      return view(who, row, everyone(who, P.read) || everyone(who, P.approve));
    },
  };

  /** Tells the staff member (if they have a login) about a decision on their leave. */
  async function tell(
    tx: Parameters<typeof notify>[0],
    r: LeaveRow,
    type: string,
    title: string,
    note: string | null,
  ) {
    if (!r.staff.userId) return 0;
    return notify(tx, {
      userIds: [r.staff.userId],
      type,
      title,
      body: [
        r.type.name,
        r.unpaidHalves ? `${days(r.unpaidHalves)} day(s) without pay` : null,
        note,
      ]
        .filter(Boolean)
        .join(' · '),
      link: '/leave',
      data: { leaveId: r.id },
      dedupeKey: `${type}:${r.id}`,
    });
  }
}
