import {
  FEES_PERMISSIONS,
  formatPaise,
  type AdjustmentKind,
  type AdjustmentStatus,
  type FeeAdjustment,
  type FeeAdjustmentDecisionSchema,
  type FeeAdjustmentInputSchema,
  type FeeAdjustmentList,
  type FeeAdjustmentQuerySchema,
} from '@usms/shared';
import type { z } from 'zod';
import type {
  AuditRequestMeta,
  PlatformContext,
  Principal,
  Tx,
} from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { getAcademicYear } from '../../core-settings/index.js';
import { markReadByKey, notify } from '../../core-notifications/index.js';
import { usersWithPermission } from '../../core-rbac/index.js';
import { studentsInYear, type StudentInYear } from '../../students/index.js';
import { adjustmentsRepo, type AdjustmentRow } from '../repo/adjustments.repo.js';
import { concessionRepo } from '../repo/concession.repo.js';
import { paymentsRepo } from '../repo/payments.repo.js';
import { settle } from './settle.js';

type Input = z.output<typeof FeeAdjustmentInputSchema>;
type Decision = z.output<typeof FeeAdjustmentDecisionSchema>;
type Query = z.output<typeof FeeAdjustmentQuerySchema>;

const P = FEES_PERMISSIONS;
const PAGE = '/fees/adjustments';
const LIST_LIMIT = 300;
const reviewKey = (id: string) => `fees.adjustment:${id}`;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

const audit = (a: {
  kind: string;
  studentId: string;
  academicYearId: string;
  dueId: string | null;
  name: string | null;
  amountPaise: number;
  reason: string;
  status: string;
}) => ({
  kind: a.kind,
  studentId: a.studentId,
  yearId: a.academicYearId,
  dueId: a.dueId,
  name: a.name,
  amountPaise: a.amountPaise,
  reason: a.reason,
  status: a.status,
});

/**
 * One-off charges and reductions of raised dues (fees slice 13; rules in fees.md §13). The
 * accountant asks with a reason; the principal approves (never their own) before anything
 * changes what is owed. A charge becomes a due of its own (own due date, never fined); a
 * reduction comes off the due, and if that leaves it paid for more than it now asks, the
 * excess becomes advance credit for the next dues.
 */
export function adjustmentsService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('fees.changed', {});

  const approvers = async (tx: Tx, except: string | null) =>
    (await usersWithPermission(tx, P.adjustmentApprove)).filter((u) => u !== except);
  const studentLine = (s: StudentInYear | undefined) =>
    !s
      ? 'student'
      : s.placement
        ? `${s.name} (${s.placement.classLabel} ${s.placement.sectionName})`
        : s.name;
  const what = (a: { kind: string; amountPaise: number; name: string | null }, dueName: string) =>
    a.kind === 'charge'
      ? `${a.name} charge of ${formatPaise(a.amountPaise)}`
      : `${formatPaise(a.amountPaise)} off ${dueName}`;

  async function oneOrFail(id: string) {
    const a = await adjustmentsRepo.find(ctx.db, id);
    if (!a) throw errors.notFound('Adjustment');
    return a;
  }

  async function shape(rows: AdjustmentRow[]): Promise<FeeAdjustment[]> {
    if (!rows.length) return [];
    const byYear = new Map<string, string[]>();
    for (const r of rows)
      byYear.set(r.academicYearId, [...(byYear.get(r.academicYearId) ?? []), r.studentId]);
    const students = new Map<string, Awaited<ReturnType<typeof studentsInYear>>>();
    for (const [yearId, ids] of byYear)
      students.set(yearId, await studentsInYear(ctx.db, ids, yearId));
    const names = await concessionRepo.names(
      ctx.db,
      rows.flatMap((r) => [r.requestedBy, r.decidedBy]),
    );
    return rows.map((r) => {
      const s = students.get(r.academicYearId)?.get(r.studentId);
      return {
        id: r.id,
        kind: r.kind as AdjustmentKind,
        student: {
          id: r.studentId,
          name: s?.name ?? 'Unknown student',
          admissionNo: s?.admissionNo ?? '',
          classLabel: s?.placement ? `${s.placement.classLabel} ${s.placement.sectionName}` : null,
        },
        yearId: r.academicYearId,
        name: r.kind === 'charge' ? r.name! : (r.due?.name ?? ''),
        dueOn: ymd(r.kind === 'charge' ? r.dueOn! : r.due!.dueOn),
        dueId: r.kind === 'charge' ? r.chargeDueId : r.dueId,
        amountPaise: r.amountPaise,
        reason: r.reason,
        status: r.status as AdjustmentStatus,
        requestedBy: r.requestedBy ? (names.get(r.requestedBy) ?? null) : null,
        requestedById: r.requestedBy,
        decidedBy: r.decidedBy ? (names.get(r.decidedBy) ?? null) : null,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decisionNote: r.decisionNote,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  const shapeOne = async (id: string) => (await shape([await oneOrFail(id)]))[0]!;

  return {
    async list(who: Principal, q: Query): Promise<FeeAdjustmentList> {
      const rows = await adjustmentsRepo.list(ctx.db, q, LIST_LIMIT);
      return {
        data: await shape(rows),
        pendingCount: await adjustmentsRepo.countPending(ctx.db),
        canWrite: scopeFor(who, P.adjustmentWrite) !== null,
        canApprove: scopeFor(who, P.adjustmentApprove) !== null,
      };
    },

    /** Ask for a charge or a reduction; the principal is told. Nothing changes until approved. */
    async create(body: Input, meta: AuditRequestMeta): Promise<FeeAdjustment> {
      let yearId: string;
      let dueName: string;
      if (body.kind === 'charge') {
        const year = await getAcademicYear(ctx.db, body.yearId);
        if (!year) throw errors.notFound('Academic year');
        if (body.dueOn < year.startDate || body.dueOn > year.endDate)
          throw invalid('dueOn', `Choose a date within ${year.label}.`);
        yearId = year.id;
        dueName = body.name;
      } else {
        const due = await adjustmentsRepo.due(ctx.db, body.dueId);
        if (!due || due.studentId !== body.studentId) throw errors.notFound('Due');
        const room =
          due.totalPaise -
          due.reducedPaise -
          (await adjustmentsRepo.pendingReducePaise(ctx.db, due.id));
        if (body.amountPaise > room)
          throw invalid(
            'amountPaise',
            room > 0
              ? `Up to ${formatPaise(room)} can be taken off ${due.name} (counting reductions waiting for approval).`
              : `Nothing more can be taken off ${due.name}.`,
          );
        yearId = due.academicYearId;
        dueName = due.name;
      }
      const s = (await studentsInYear(ctx.db, [body.studentId], yearId)).get(body.studentId);
      if (!s) throw errors.notFound('Student');
      if (body.kind === 'charge' && !s.placement)
        throw invalid('studentId', `${s.name} isn't in a class in that year.`);

      const row = await ctx.db.$transaction(async (tx) => {
        const created = await adjustmentsRepo.create(tx, {
          studentId: body.studentId,
          yearId,
          kind: body.kind,
          dueId: body.kind === 'reduce' ? body.dueId : null,
          name: body.kind === 'charge' ? body.name : null,
          dueOn: body.kind === 'charge' ? asDate(body.dueOn) : null,
          amountPaise: body.amountPaise,
          reason: body.reason,
          requestedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'fees.adjustment.create',
          entity: 'fee_adjustment',
          entityId: created.id,
          after: audit(created),
        });
        await notify(tx, {
          userIds: await approvers(tx, meta.actorId),
          type: 'fees.adjustment.pending',
          title: `To approve: ${what(created, dueName)} for ${studentLine(s)}`,
          body: body.reason,
          link: PAGE,
          dedupeKey: reviewKey(created.id),
        });
        return created;
      });
      changed();
      return (await shape([row]))[0]!;
    },

    /** Approve or decline. Whoever asked can't decide their own. */
    async decide(
      who: Principal,
      id: string,
      body: Decision,
      meta: AuditRequestMeta,
    ): Promise<FeeAdjustment> {
      const before = await oneOrFail(id);
      if (before.status !== 'pending')
        throw errors.conflict('This has already been decided or withdrawn.');
      if (before.requestedBy && before.requestedBy === who.userId)
        throw errors.conflict('Someone else must approve a charge or reduction you asked for.');
      const s = (await studentsInYear(ctx.db, [before.studentId], before.academicYearId)).get(
        before.studentId,
      );
      const status = body.decision === 'approve' ? 'approved' : 'rejected';
      const dueName = before.kind === 'charge' ? before.name! : (before.due?.name ?? '');

      await ctx.db.$transaction(async (tx) => {
        await paymentsRepo.lockStudent(tx, before.studentId);
        let chargeDueId: string | null = null;
        if (status === 'approved') {
          if (before.kind === 'charge') {
            if (!s?.placement)
              throw errors.conflict(`${s?.name ?? 'The student'} isn't in a class in that year.`);
            const due = await adjustmentsRepo.addCharge(tx, {
              studentId: before.studentId,
              yearId: before.academicYearId,
              name: before.name!,
              dueOn: before.dueOn!,
              classLabel: `${s.placement.classLabel} ${s.placement.sectionName}`,
              amountPaise: before.amountPaise,
              raisedBy: before.requestedBy,
              description: `${before.name} (charge, due ${ymd(before.dueOn!)}): ${before.reason}`,
              actorId: meta.actorId,
            });
            chargeDueId = due.id;
          } else {
            const ok = await adjustmentsRepo.reduce(tx, {
              dueId: before.dueId!,
              studentId: before.studentId,
              yearId: before.academicYearId,
              amountPaise: before.amountPaise,
              adjustmentId: id,
              description: `${formatPaise(before.amountPaise)} off ${dueName}: ${before.reason}`,
              actorId: meta.actorId,
            });
            if (!ok)
              throw errors.conflict(
                `${dueName} no longer has ${formatPaise(before.amountPaise)} left to take off. Decline this and ask again.`,
              );
          }
        }
        const moved = await adjustmentsRepo.transition(tx, id, ['pending'], {
          status,
          decidedBy: meta.actorId,
          decidedAt: new Date(),
          decisionNote: body.note ?? null,
          ...(chargeDueId ? { chargeDueId } : {}),
        });
        if (!moved) throw errors.conflict('This has already been decided or withdrawn.');
        // Credit pays the new charge; a reduction may release paid money as credit.
        if (status === 'approved')
          await settle(ctx, tx, before.studentId, before.academicYearId, meta.actorId);
        await ctx.audit.record(tx, meta, {
          action: `fees.adjustment.${body.decision}`,
          entity: 'fee_adjustment',
          entityId: id,
          before: audit(before),
          after: { ...audit(before), status, note: body.note ?? null, chargeDueId },
        });
        for (const u of await approvers(tx, null)) await markReadByKey(tx, u, reviewKey(id));
        if (before.requestedBy && before.requestedBy !== meta.actorId)
          await notify(tx, {
            userIds: [before.requestedBy],
            type: `fees.adjustment.${status}`,
            title: `${status === 'approved' ? 'Approved' : 'Not approved'}: ${what(before, dueName)} for ${studentLine(s)}`,
            body: body.note ?? null,
            link: PAGE,
            dedupeKey: `fees.adjustment.decided:${id}`,
          });
      });
      changed();
      return shapeOne(id);
    },

    /** Withdraw a request still waiting (whoever asked, or an approver). */
    async cancel(who: Principal, id: string, meta: AuditRequestMeta): Promise<FeeAdjustment> {
      const before = await oneOrFail(id);
      if (before.status !== 'pending')
        throw errors.conflict('Only a request waiting for approval can be withdrawn.');
      if (before.requestedBy !== who.userId && scopeFor(who, P.adjustmentApprove) === null)
        throw errors.forbidden(P.adjustmentApprove);
      await ctx.db.$transaction(async (tx) => {
        const moved = await adjustmentsRepo.transition(tx, id, ['pending'], {
          status: 'cancelled',
        });
        if (!moved) throw errors.conflict('This has already been decided or withdrawn.');
        await ctx.audit.record(tx, meta, {
          action: 'fees.adjustment.cancel',
          entity: 'fee_adjustment',
          entityId: id,
          before: audit(before),
          after: { ...audit(before), status: 'cancelled' },
        });
        for (const u of await approvers(tx, null)) await markReadByKey(tx, u, reviewKey(id));
      });
      changed();
      return shapeOne(id);
    },
  };
}
