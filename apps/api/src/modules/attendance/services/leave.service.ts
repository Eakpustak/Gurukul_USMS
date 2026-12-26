import {
  ATTENDANCE_PERMISSIONS,
  LEAVE_AHEAD_DAYS,
  LEAVE_BACKDATE_DAYS,
  LEAVE_MAX_DAYS,
  todayIst,
  type LeaveList,
  type LeaveRequest,
  type LeaveStatus,
  familyLink,
} from '@usms/shared';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { schoolDays } from '../../core-settings/index.js';
import { markReadByKey, notify, words } from '../../core-notifications/index.js';
import { isGuardianOf, placements, type StudentPlacement } from '../../students/index.js';
import { fromDbDate, leaveRepo, toDbDate, type LeaveRow } from '../repo/attendance.repo.js';

const P = ATTENDANCE_PERMISSIONS;
const LIST_LIMIT = 200;

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

const short = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const range = (from: string, to: string) => {
  const f = short.format(new Date(`${from}T00:00:00Z`));
  return from === to ? f : `${f} – ${short.format(new Date(`${to}T00:00:00Z`))}`;
};

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

const placeText = (p: StudentPlacement | undefined) =>
  p?.classLabel ? ` (${[p.classLabel, p.sectionName].filter(Boolean).join(' ')})` : '';

/** Reviewers' notification for a request: cleared for everyone once it's decided. */
const reviewKey = (id: string) => `attendance.leave:${id}`;

/**
 * Leave requests (attendance P1): a parent asks for a child's leave; a class teacher (own
 * sections) or the office decides. Approved days show as "on leave" on the register. The reason
 * and the reviewer's note are personal (health, family): never in audit, logs or notifications.
 */
export function leaveService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('attendance.changed', {});

  /** May this reviewer decide for a student placed here? */
  async function mayReview(who: Principal, p: StudentPlacement | undefined) {
    const scope = scopeFor(who, P.leaveReview);
    if (scope === 'all') return true;
    if (scope !== 'own-class' || !p?.sectionId || !p.yearId) return false;
    return (await ctx.scopes.ownSections(who.userId, p.yearId)).includes(p.sectionId);
  }

  async function shape(
    who: Principal,
    rows: LeaveRow[],
    mode: 'parent' | 'review',
  ): Promise<LeaveRequest[]> {
    const [where, names] = await Promise.all([
      placements(
        ctx.db,
        rows.map((r) => r.studentId),
      ),
      leaveRepo.names(
        ctx.db,
        rows.flatMap((r) => [r.requestedBy, r.decidedBy]),
      ),
    ]);
    const days = new Map<string, number>();
    return Promise.all(
      rows.map(async (r) => {
        const from = fromDbDate(r.fromDate);
        const to = fromDbDate(r.toDate);
        const k = `${from}:${to}`;
        if (!days.has(k)) days.set(k, (await schoolDays(ctx.db, from, to)).length);
        const p = where.get(r.studentId);
        return {
          id: r.id,
          studentId: r.studentId,
          studentName: p?.name ?? 'Student',
          classLabel: p?.classLabel ?? null,
          sectionName: p?.sectionName ?? null,
          fromDate: from,
          toDate: to,
          schoolDays: days.get(k)!,
          reason: r.reason,
          status: r.status,
          requestedBy: r.requestedBy ? (names.get(r.requestedBy) ?? null) : null,
          requestedAt: r.createdAt.toISOString(),
          decidedBy: r.decidedBy ? (names.get(r.decidedBy) ?? null) : null,
          decidedAt: r.decidedAt?.toISOString() ?? null,
          decisionNote: r.decisionNote,
          canDecide: mode === 'review' && r.status === 'pending',
          canWithdraw: mode === 'parent' && r.status === 'pending',
        };
      }),
    );
  }

  async function loadForReview(who: Principal, id: string) {
    const r = await leaveRepo.find(ctx.db, id);
    if (!r) throw errors.notFound('Leave request');
    const p = (await placements(ctx.db, [r.studentId])).get(r.studentId);
    // Outside the reviewer's sections looks the same as not existing.
    if (!(await mayReview(who, p))) throw errors.notFound('Leave request');
    return { r, p };
  }

  async function decide(
    who: Principal,
    id: string,
    to: Extract<LeaveStatus, 'approved' | 'rejected'>,
    note: string | undefined,
    meta: AuditRequestMeta,
  ): Promise<LeaveRequest> {
    const { r, p } = await loadForReview(who, id);
    if (r.status !== 'pending') throw errors.conflict('This request has already been decided.');
    const decisionNote = note?.trim() || null;
    const teachers = p?.sectionId ? await ctx.scopes.classTeachersOf(p.sectionId) : [];
    await ctx.db.$transaction(async (tx) => {
      const moved = await leaveRepo.transition(tx, id, 'pending', {
        status: to,
        decidedBy: meta.actorId,
        decidedAt: new Date(),
        decisionNote,
      });
      if (!moved) throw errors.conflict('This request has already been decided.');
      await ctx.audit.record(tx, meta, {
        action: to === 'approved' ? 'attendance.leave.approve' : 'attendance.leave.reject',
        entity: 'leave_request',
        entityId: id,
        before: { status: 'pending' },
        // No reason or note text (personal); only whether a note was left.
        after: { status: to, studentId: r.studentId, withNote: Boolean(decisionNote) },
      });
      // Decided: the other reviewers' "new request" notification is done with.
      for (const u of teachers) await markReadByKey(tx, u, reviewKey(id));
      if (r.requestedBy) {
        const first = p?.firstName ?? 'your child';
        await notify(tx, {
          userIds: [r.requestedBy],
          type: `attendance.leave.${to}`,
          title:
            to === 'approved'
              ? words('Leave for {name} approved', { name: first })
              : words('Leave for {name} was not approved', { name: first }),
          body: range(fromDbDate(r.fromDate), fromDbDate(r.toDate)),
          link: familyLink('attendance.leave', r.studentId),
          dedupeKey: `attendance.leave.decided:${id}`,
        });
      }
    });
    changed();
    const [after] = await shape(who, [(await leaveRepo.find(ctx.db, id))!], 'review');
    return after!;
  }

  return {
    /** A parent's requests for one of their children, newest first. */
    async mine(who: Principal, studentId: string): Promise<LeaveList> {
      if (!(await isGuardianOf(ctx.db, who.userId, studentId))) throw errors.notFound('Student');
      return { data: await shape(who, await leaveRepo.ofStudent(ctx.db, studentId, 50), 'parent') };
    },

    /** Requests in the reviewer's sections (all, for the office), by status. */
    async review(who: Principal, status: LeaveStatus): Promise<LeaveList> {
      const rows = await leaveRepo.byStatus(ctx.db, status, LIST_LIMIT);
      const where = await placements(
        ctx.db,
        rows.map((r) => r.studentId),
      );
      const visible: LeaveRow[] = [];
      for (const r of rows) if (await mayReview(who, where.get(r.studentId))) visible.push(r);
      return { data: await shape(who, visible, 'review') };
    },

    async create(
      who: Principal,
      body: { studentId: string; fromDate: string; toDate: string; reason: string },
      meta: AuditRequestMeta,
    ): Promise<LeaveRequest> {
      const { studentId, fromDate, toDate } = body;
      if (!(await isGuardianOf(ctx.db, who.userId, studentId))) throw errors.notFound('Student');
      const today = todayIst();
      if (fromDate < addDays(today, -LEAVE_BACKDATE_DAYS)) {
        throw invalid(
          'fromDate',
          `Leave can start at most ${LEAVE_BACKDATE_DAYS} days back. For older days, talk to the class teacher.`,
        );
      }
      if (toDate > addDays(today, LEAVE_AHEAD_DAYS)) {
        throw invalid('toDate', `Ask at most ${LEAVE_AHEAD_DAYS} days ahead.`);
      }
      if (daysBetween(fromDate, toDate) >= LEAVE_MAX_DAYS) {
        throw invalid('toDate', `One request can cover at most ${LEAVE_MAX_DAYS} days.`);
      }
      if (!(await schoolDays(ctx.db, fromDate, toDate)).length) {
        throw errors.conflict('The school is closed on all of those days.');
      }
      if (await leaveRepo.overlapping(ctx.db, studentId, fromDate, toDate)) {
        throw errors.conflict('There is already a leave request for some of those days.');
      }
      const p = (await placements(ctx.db, [studentId])).get(studentId);

      const created = await ctx.db.$transaction(async (tx) => {
        const row = await leaveRepo.create(tx, {
          studentId,
          fromDate: toDbDate(fromDate),
          toDate: toDbDate(toDate),
          reason: body.reason.trim(),
          requestedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'attendance.leave.request',
          entity: 'leave_request',
          entityId: row.id,
          // Dates and the student only: the reason stays out of the audit log.
          after: { status: 'pending', studentId, fromDate, toDate },
        });
        const teachers = p?.sectionId ? await ctx.scopes.classTeachersOf(p.sectionId) : [];
        await notify(tx, {
          userIds: teachers,
          type: 'attendance.leave.requested',
          title: `Leave request for ${p?.firstName ?? 'a student'}${placeText(p)}`,
          body: range(fromDate, toDate),
          link: '/attendance?tab=leave',
          dedupeKey: reviewKey(row.id),
        });
        return row;
      });
      changed();
      const [out] = await shape(who, [created], 'parent');
      return out!;
    },

    approve: (who: Principal, id: string, note: string | undefined, meta: AuditRequestMeta) =>
      decide(who, id, 'approved', note, meta),
    reject: (who: Principal, id: string, note: string | undefined, meta: AuditRequestMeta) =>
      decide(who, id, 'rejected', note, meta),

    /** The parent takes back a request that hasn't been decided yet. */
    async withdraw(who: Principal, id: string, meta: AuditRequestMeta): Promise<LeaveRequest> {
      const r = await leaveRepo.find(ctx.db, id);
      if (!r || !(await isGuardianOf(ctx.db, who.userId, r.studentId))) {
        throw errors.notFound('Leave request');
      }
      if (r.status !== 'pending') {
        throw errors.conflict('Only a request that is still waiting can be withdrawn.');
      }
      const teachers = await (async () => {
        const p = (await placements(ctx.db, [r.studentId])).get(r.studentId);
        return p?.sectionId ? ctx.scopes.classTeachersOf(p.sectionId) : [];
      })();
      await ctx.db.$transaction(async (tx) => {
        const moved = await leaveRepo.transition(tx, id, 'pending', { status: 'withdrawn' });
        if (!moved) throw errors.conflict('Only a request that is still waiting can be withdrawn.');
        await ctx.audit.record(tx, meta, {
          action: 'attendance.leave.withdraw',
          entity: 'leave_request',
          entityId: id,
          before: { status: 'pending' },
          after: { status: 'withdrawn', studentId: r.studentId },
        });
        // Nothing left to decide: clear the reviewers' notification.
        for (const u of teachers) await markReadByKey(tx, u, reviewKey(id));
      });
      changed();
      const [out] = await shape(who, [(await leaveRepo.find(ctx.db, id))!], 'parent');
      return out!;
    },
  };
}
