import {
  ATTENDANCE_PERMISSIONS,
  emptyCounts,
  todayIst,
  type AttendanceCorrection,
  type AttendanceCorrectionCreate,
  type AttendanceCorrectionList,
  type AttendanceMarkedEvent,
  type AttendanceStatus,
  type CorrectionStatus,
} from '@usms/shared';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { getSectionPlacement } from '../../academics/index.js';
import { schoolDay } from '../../core-settings/index.js';
import { markReadByKey, notify } from '../../core-notifications/index.js';
import { usersWithPermission } from '../../core-rbac/index.js';
import { placements, sectionRoster } from '../../students/index.js';
import {
  attendanceRepo,
  correctionRepo,
  fromDbDate,
  leaveRepo,
  toDbDate,
  type CorrectionChange,
  type CorrectionRow,
} from '../repo/attendance.repo.js';
import { allowedSections, allows, type AllowedSections } from './scope.js';

const P = ATTENDANCE_PERMISSIONS;
const LIST_LIMIT = 200;

const short = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dayText = (iso: string) => short.format(new Date(`${iso}T00:00:00Z`));
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Reviewers' notification for a request: cleared for everyone once it's settled. */
const reviewKey = (id: string) => `attendance.correction:${id}`;
const STALE =
  'The marks for this day changed after the request was made. Ask again if still needed.';

/**
 * Correction requests (attendance P1): a teacher who can't change a past day asks; whoever may
 * amend past days (office, principal) approves, which applies the change as an audited
 * amendment, or declines with a note. No silent edits to history (FEATURES attendance P1).
 */
export function correctionService(ctx: PlatformContext) {
  const changed = (data: { date: string; sectionId: string }) =>
    ctx.sse.broadcast('attendance.changed', data);

  /** Sections the caller may decide for, per academic year (cached per call). */
  function reviewer(who: Principal) {
    const cache = new Map<string, Promise<AllowedSections>>();
    return async (sectionId: string, yearId: string) => {
      if (!cache.has(yearId)) cache.set(yearId, allowedSections(ctx, who, P.amend, yearId));
      return allows(await cache.get(yearId)!, sectionId);
    };
  }

  async function shape(who: Principal, rows: CorrectionRow[]): Promise<AttendanceCorrection[]> {
    const mayDecide = reviewer(who);
    const sectionIds = [...new Set(rows.map((r) => r.sectionId))];
    const [sections, rosters, marks, names] = await Promise.all([
      Promise.all(sectionIds.map((id) => getSectionPlacement(ctx.db, id))),
      Promise.all(sectionIds.map((id) => sectionRoster(ctx.db, id))),
      correctionRepo.marks(
        ctx.db,
        rows.map((r) => r.sessionId),
      ),
      leaveRepo.names(
        ctx.db,
        rows.flatMap((r) => [r.requestedBy, r.decidedBy]),
      ),
    ]);
    const placeOf = new Map(sectionIds.map((id, i) => [id, sections[i]]));
    const people = new Map(rosters.flat().map((s) => [s.studentId, s]));
    // Students who left since: name only.
    const missing = rows
      .flatMap((r) => (r.changes as CorrectionChange[]).map((c) => c.studentId))
      .filter((id) => !people.has(id));
    const left = await placements(ctx.db, missing);

    return Promise.all(
      rows.map(async (r) => {
        const place = placeOf.get(r.sectionId);
        const changes = (r.changes as CorrectionChange[]).map((c) => ({
          ...c,
          name: people.get(c.studentId)?.name ?? left.get(c.studentId)?.name ?? 'Former student',
          rollNo: people.get(c.studentId)?.rollNo ?? null,
          now: marks.get(`${r.sessionId}:${c.studentId}`) ?? null,
        }));
        const pending = r.status === 'pending';
        const stale = pending && changes.some((c) => c.now !== c.from);
        const decider = pending && place ? await mayDecide(r.sectionId, place.yearId) : false;
        return {
          id: r.id,
          sectionId: r.sectionId,
          classLabel: place?.classLabel ?? '',
          sectionName: place?.sectionName ?? '',
          date: fromDbDate(r.date),
          changes,
          reason: r.reason,
          status: r.status,
          requestedBy: r.requestedBy ? (names.get(r.requestedBy) ?? null) : null,
          requestedAt: r.createdAt.toISOString(),
          decidedBy: r.decidedBy ? (names.get(r.decidedBy) ?? null) : null,
          decidedAt: r.decidedAt?.toISOString() ?? null,
          decisionNote: r.decisionNote,
          stale,
          canDecide: decider,
          canWithdraw: pending && r.requestedBy === who.userId,
        };
      }),
    );
  }

  const one = async (who: Principal, id: string) =>
    (await shape(who, [(await correctionRepo.find(ctx.db, id))!]))[0]!;

  /** A request the caller may decide; others look like they don't exist. */
  async function loadForReview(who: Principal, id: string) {
    const r = await correctionRepo.find(ctx.db, id);
    const place = r ? await getSectionPlacement(ctx.db, r.sectionId) : null;
    if (!r || !place || !(await reviewer(who)(r.sectionId, place.yearId))) {
      throw errors.notFound('Correction request');
    }
    return { r, place };
  }

  /** Reviewers to tell or clear: everyone who may amend past days, except the actor. */
  const reviewers = async (tx: Parameters<typeof usersWithPermission>[0], actorId: string | null) =>
    (await usersWithPermission(tx, P.amend)).filter((u) => u !== actorId);

  async function settle(
    tx: Parameters<typeof usersWithPermission>[0],
    r: CorrectionRow,
    outcome: 'approved' | 'rejected' | null,
    actorId: string | null,
    place: { classLabel: string; sectionName: string },
  ) {
    for (const u of await reviewers(tx, null)) await markReadByKey(tx, u, reviewKey(r.id));
    if (outcome && r.requestedBy && r.requestedBy !== actorId) {
      await notify(tx, {
        userIds: [r.requestedBy],
        type: `attendance.correction.${outcome}`,
        title:
          outcome === 'approved'
            ? `Attendance correction approved: ${place.classLabel} ${place.sectionName}, ${dayText(fromDbDate(r.date))}`
            : `Attendance correction not approved: ${place.classLabel} ${place.sectionName}, ${dayText(fromDbDate(r.date))}`,
        body: r.decisionNote ?? null,
        link: '/attendance?tab=corrections',
        dedupeKey: `attendance.correction.decided:${r.id}`,
      });
    }
  }

  async function visible(who: Principal, status: CorrectionStatus) {
    const mayDecide = reviewer(who);
    const years = new Map<string, string | null>();
    const out: CorrectionRow[] = [];
    for (const r of await correctionRepo.byStatus(ctx.db, status, LIST_LIMIT)) {
      if (r.requestedBy === who.userId) {
        out.push(r);
        continue;
      }
      if (!years.has(r.sectionId)) {
        years.set(r.sectionId, (await getSectionPlacement(ctx.db, r.sectionId))?.yearId ?? null);
      }
      const y = years.get(r.sectionId);
      if (y && (await mayDecide(r.sectionId, y))) out.push(r);
    }
    return out;
  }

  return {
    /** Reviewers: requests in their sections. Everyone: their own requests too. */
    async list(who: Principal, status: CorrectionStatus): Promise<AttendanceCorrectionList> {
      const data = await shape(who, await visible(who, status));
      const waiting = status === 'pending' ? data : await shape(who, await visible(who, 'pending'));
      return { data, pendingCount: waiting.filter((d) => d.canDecide).length };
    },

    async create(
      who: Principal,
      body: AttendanceCorrectionCreate,
      meta: AuditRequestMeta,
    ): Promise<AttendanceCorrection> {
      const { sectionId, date } = body;
      const place = await getSectionPlacement(ctx.db, sectionId);
      if (!place) throw errors.notFound('Section');
      const ask = await allowedSections(ctx, who, P.correctionRequest, place.yearId);
      if (!allows(ask, sectionId)) throw errors.forbidden(P.correctionRequest);
      if (date >= todayIst()) {
        throw errors.conflict(
          "Today's attendance can be changed directly; corrections are for past days.",
        );
      }
      if (!(await schoolDay(ctx.db, date)).open) {
        throw errors.conflict('The school is closed that day.');
      }
      const session = await attendanceRepo.findSession(ctx.db, sectionId, date);
      if (!session) throw errors.conflict("That day wasn't marked; ask the office to take it.");

      const current = new Map(session.records.map((r) => [r.studentId, r.status]));
      const seen = new Set<string>();
      const problems: Array<{ path: string; message: string }> = [];
      body.changes.forEach((c, i) => {
        const path = `changes.${i}`;
        if (!current.has(c.studentId)) problems.push({ path, message: 'Not marked that day.' });
        else if (seen.has(c.studentId)) problems.push({ path, message: 'Listed twice.' });
        else if (current.get(c.studentId) === c.to)
          problems.push({ path, message: 'Already marked that way.' });
        seen.add(c.studentId);
      });
      if (problems.length) {
        throw new AppError('VALIDATION_ERROR', 400, 'Some changes are not valid.', {
          errors: problems,
        });
      }
      const pending = await correctionRepo.pendingOf(ctx.db, session.id);
      const busy = new Set(
        pending.flatMap((p) => (p.changes as CorrectionChange[]).map((c) => c.studentId)),
      );
      if (body.changes.some((c) => busy.has(c.studentId))) {
        throw errors.conflict('A correction for some of these students is already waiting.');
      }

      const changes: CorrectionChange[] = body.changes.map((c) => ({
        studentId: c.studentId,
        from: current.get(c.studentId)!,
        to: c.to,
      }));
      const row = await ctx.db.$transaction(async (tx) => {
        const created = await correctionRepo.create(tx, {
          sessionId: session.id,
          sectionId,
          date: toDbDate(date),
          changes,
          reason: body.reason.trim(),
          requestedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'attendance.correction.request',
          entity: 'attendance_correction',
          entityId: created.id,
          // Student ids and statuses only (no names), like every attendance audit.
          after: { status: 'pending', sectionId, date, changes },
        });
        await notify(tx, {
          userIds: await reviewers(tx, meta.actorId),
          type: 'attendance.correction.requested',
          title: `Attendance correction: ${place.classLabel} ${place.sectionName}, ${dayText(date)}`,
          body: `${who.name} asked to change ${plural(changes.length, 'mark')}.`,
          link: '/attendance?tab=corrections',
          dedupeKey: reviewKey(created.id),
        });
        return created;
      });
      changed({ date, sectionId });
      return one(who, row.id);
    },

    /** Applies the change as an amendment (audited, reason = the request's) if nothing moved since. */
    async approve(who: Principal, id: string, note: string | undefined, meta: AuditRequestMeta) {
      const { r, place } = await loadForReview(who, id);
      if (r.status !== 'pending') throw errors.conflict('This request has already been settled.');
      const date = fromDbDate(r.date);
      if (!(await schoolDay(ctx.db, date)).open) {
        throw errors.conflict('The school is closed that day now; the marks can’t be changed.');
      }
      const changes = r.changes as CorrectionChange[];
      const decisionNote = note?.trim() || null;
      await ctx.db.$transaction(async (tx) => {
        const now = await correctionRepo.marks(tx, [r.sessionId]);
        if (changes.some((c) => now.get(`${r.sessionId}:${c.studentId}`) !== c.from)) {
          throw errors.conflict(STALE);
        }
        const moved = await correctionRepo.transition(tx, id, 'pending', {
          status: 'approved',
          decidedBy: meta.actorId,
          decidedAt: new Date(),
          decisionNote,
        });
        if (!moved) throw errors.conflict('This request has already been settled.');
        await attendanceRepo.setStatuses(tx, r.sessionId, changes, meta.actorId);

        const counts = (m: Map<string, AttendanceStatus>) => {
          const c = emptyCounts();
          for (const [k, s] of m) if (k.startsWith(`${r.sessionId}:`)) c[s] += 1;
          return c;
        };
        const after = new Map(now);
        for (const c of changes) after.set(`${r.sessionId}:${c.studentId}`, c.to);
        // Same shape as an office amendment, so the audit trail reads the same either way.
        await ctx.audit.record(tx, meta, {
          action: 'attendance.amend',
          entity: 'attendance_session',
          entityId: r.sessionId,
          before: { counts: counts(now) },
          after: {
            sectionId: r.sectionId,
            date,
            counts: counts(after),
            changes: changes.map((c) => ({ studentId: c.studentId, from: c.from, to: c.to })),
            notesChanged: 0,
            reason: r.reason,
            correctionId: id,
          },
        });
        await ctx.audit.record(tx, meta, {
          action: 'attendance.correction.approve',
          entity: 'attendance_correction',
          entityId: id,
          before: { status: 'pending' },
          after: { status: 'approved', withNote: Boolean(decisionNote) },
        });
        await ctx.events.publish(tx, 'attendance.marked', {
          sessionId: r.sessionId,
          sectionId: r.sectionId,
          date,
          absentStudentIds: [...after]
            .filter(([k, s]) => k.startsWith(`${r.sessionId}:`) && s === 'absent')
            .map(([k]) => k.slice(r.sessionId.length + 1)),
          clearedStudents: changes
            .filter((c) => c.from === 'absent' && c.to !== 'absent')
            .map((c) => ({ studentId: c.studentId, status: c.to })),
          amended: true,
        } satisfies AttendanceMarkedEvent);
        await settle(tx, { ...r, decisionNote }, 'approved', meta.actorId, place);
      });
      changed({ date, sectionId: r.sectionId });
      return one(who, id);
    },

    /** Declines with a note the teacher sees. */
    async reject(who: Principal, id: string, note: string | undefined, meta: AuditRequestMeta) {
      const { r, place } = await loadForReview(who, id);
      if (r.status !== 'pending') throw errors.conflict('This request has already been settled.');
      const decisionNote = note?.trim();
      if (!decisionNote) {
        throw new AppError('VALIDATION_ERROR', 400, 'Say why it isn’t approved.', {
          errors: [{ path: 'note', message: 'Say why it isn’t approved.' }],
        });
      }
      await ctx.db.$transaction(async (tx) => {
        const moved = await correctionRepo.transition(tx, id, 'pending', {
          status: 'rejected',
          decidedBy: meta.actorId,
          decidedAt: new Date(),
          decisionNote,
        });
        if (!moved) throw errors.conflict('This request has already been settled.');
        await ctx.audit.record(tx, meta, {
          action: 'attendance.correction.reject',
          entity: 'attendance_correction',
          entityId: id,
          before: { status: 'pending' },
          after: { status: 'rejected', withNote: true },
        });
        await settle(tx, { ...r, decisionNote }, 'rejected', meta.actorId, place);
      });
      changed({ date: fromDbDate(r.date), sectionId: r.sectionId });
      return one(who, id);
    },

    /** The teacher who asked takes it back while it's waiting. */
    async withdraw(who: Principal, id: string, meta: AuditRequestMeta) {
      const r = await correctionRepo.find(ctx.db, id);
      if (!r || r.requestedBy !== who.userId) throw errors.notFound('Correction request');
      if (r.status !== 'pending') {
        throw errors.conflict('Only a request that is still waiting can be withdrawn.');
      }
      const place = (await getSectionPlacement(ctx.db, r.sectionId))!;
      await ctx.db.$transaction(async (tx) => {
        const moved = await correctionRepo.transition(tx, id, 'pending', { status: 'withdrawn' });
        if (!moved) throw errors.conflict('Only a request that is still waiting can be withdrawn.');
        await ctx.audit.record(tx, meta, {
          action: 'attendance.correction.withdraw',
          entity: 'attendance_correction',
          entityId: id,
          before: { status: 'pending' },
          after: { status: 'withdrawn' },
        });
        await settle(tx, r, null, meta.actorId, place);
      });
      changed({ date: fromDbDate(r.date), sectionId: r.sectionId });
      return one(who, id);
    },
  };
}
