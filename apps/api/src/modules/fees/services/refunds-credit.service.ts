import {
  FEES_PERMISSIONS,
  formatPaise,
  todayIst,
  type CreditRefund,
  type CreditRefundInputSchema,
  type CreditRefundList,
  type CreditRefundPaySchema,
  type CreditRefundQuerySchema,
  type CreditRefundStatus,
  type FeeAdjustmentDecisionSchema,
  type RefundMode,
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
import { cashbookRepo } from '../repo/cashbook.repo.js';
import { concessionRepo } from '../repo/concession.repo.js';
import { creditRefundsRepo, type CreditRefundRow } from '../repo/refunds-credit.repo.js';
import { paymentsRepo } from '../repo/payments.repo.js';
import { cashbookService } from './cashbook.service.js';
import { settle } from './settle.js';

type Input = z.output<typeof CreditRefundInputSchema>;
type Decision = z.output<typeof FeeAdjustmentDecisionSchema>;
type Pay = z.output<typeof CreditRefundPaySchema>;
type Query = z.output<typeof CreditRefundQuerySchema>;

const P = FEES_PERMISSIONS;
const PAGE = '/fees/refunds';
const LIST_LIMIT = 300;
const MODE_LABEL: Record<RefundMode, string> = { cash: 'cash', bank_transfer: 'bank transfer' };
const reviewKey = (id: string) => `fees.credit-refund:${id}`;
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const sum = (rows: Array<{ amountPaise: number }>) => rows.reduce((t, r) => t + r.amountPaise, 0);

const audit = (r: {
  studentId: string;
  academicYearId: string;
  amountPaise: number;
  mode: string;
  reason: string;
  status: string;
}) => ({
  studentId: r.studentId,
  yearId: r.academicYearId,
  amountPaise: r.amountPaise,
  mode: r.mode,
  reason: r.reason,
  status: r.status,
});

/**
 * Refunds of advance credit (fees slice 15; rules in fees.md §13). The accountant asks (at
 * most the credit, less refunds already asked for); the principal approves (not their own),
 * which sets the credit aside at once as a refund due, so new dues can't use it; the
 * accountant pays it out in cash (a cash out on their own day book, which must be open) or by
 * bank transfer (reference required). An approved refund not yet paid can be withdrawn by the
 * principal; the credit then comes back.
 */
export function creditRefundsService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('fees.changed', {});
  const cashbook = cashbookService(ctx);

  const approvers = async (tx: Tx, except: string | null) =>
    (await usersWithPermission(tx, P.adjustmentApprove)).filter((u) => u !== except);
  const studentLine = (s: StudentInYear | undefined) =>
    !s
      ? 'student'
      : s.placement
        ? `${s.name} (${s.placement.classLabel} ${s.placement.sectionName})`
        : s.name;

  async function creditOf(db: PlatformContext['db'] | Tx, studentId: string, yearId: string) {
    return (await paymentsRepo.paidWithAllocated(db, studentId, yearId)).reduce(
      (t, p) => t + p.amountPaise - sum(p.allocations),
      0,
    );
  }

  async function oneOrFail(id: string) {
    const r = await creditRefundsRepo.find(ctx.db, id);
    if (!r) throw errors.notFound('Refund');
    return r;
  }

  async function shape(rows: CreditRefundRow[]): Promise<CreditRefund[]> {
    if (!rows.length) return [];
    const byYear = new Map<string, string[]>();
    for (const r of rows)
      byYear.set(r.academicYearId, [...(byYear.get(r.academicYearId) ?? []), r.studentId]);
    const students = new Map<string, Awaited<ReturnType<typeof studentsInYear>>>();
    const labels = new Map<string, string>();
    for (const [yearId, ids] of byYear) {
      students.set(yearId, await studentsInYear(ctx.db, ids, yearId));
      labels.set(yearId, (await getAcademicYear(ctx.db, yearId))?.label ?? '');
    }
    const names = await concessionRepo.names(
      ctx.db,
      rows.flatMap((r) => [r.requestedBy, r.decidedBy, r.paidBy]),
    );
    const name = (id: string | null) => (id ? (names.get(id) ?? null) : null);
    return rows.map((r) => {
      const s = students.get(r.academicYearId)?.get(r.studentId);
      return {
        id: r.id,
        student: {
          id: r.studentId,
          name: s?.name ?? 'Unknown student',
          admissionNo: s?.admissionNo ?? '',
          classLabel: s?.placement ? `${s.placement.classLabel} ${s.placement.sectionName}` : null,
        },
        yearId: r.academicYearId,
        yearLabel: labels.get(r.academicYearId) ?? '',
        amountPaise: r.amountPaise,
        mode: r.mode as RefundMode,
        reason: r.reason,
        status: r.status as CreditRefundStatus,
        requestedBy: name(r.requestedBy),
        requestedById: r.requestedBy,
        decidedBy: name(r.decidedBy),
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decisionNote: r.decisionNote,
        paidBy: name(r.paidBy),
        paidAt: r.paidAt?.toISOString() ?? null,
        reference: r.reference,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  const shapeOne = async (id: string) => (await shape([await oneOrFail(id)]))[0]!;

  /** Undo the set-aside: the refund due asks for nothing; settle releases the credit. */
  async function release(tx: Tx, r: CreditRefundRow, actorId: string | null, why: string) {
    await creditRefundsRepo.voidDue(tx, r.dueId!);
    await paymentsRepo.addLedger(tx, {
      studentId: r.studentId,
      yearId: r.academicYearId,
      kind: 'refund',
      amountPaise: -r.amountPaise,
      description: why,
      refType: 'fee_credit_refund',
      refId: r.id,
      createdBy: actorId,
    });
    await settle(ctx, tx, r.studentId, r.academicYearId, actorId);
  }

  return {
    async list(who: Principal, q: Query): Promise<CreditRefundList> {
      const rows = await creditRefundsRepo.list(ctx.db, q, LIST_LIMIT);
      return {
        data: await shape(rows),
        pendingCount: await creditRefundsRepo.count(ctx.db, 'pending'),
        toPayCount: await creditRefundsRepo.count(ctx.db, 'approved'),
        canWrite: scopeFor(who, P.adjustmentWrite) !== null,
        canApprove: scopeFor(who, P.adjustmentApprove) !== null,
        canPay: scopeFor(who, P.paymentCollect) !== null,
      };
    },

    async create(body: Input, meta: AuditRequestMeta): Promise<CreditRefund> {
      const year = await getAcademicYear(ctx.db, body.yearId);
      if (!year) throw errors.notFound('Academic year');
      const s = (await studentsInYear(ctx.db, [body.studentId], year.id)).get(body.studentId);
      if (!s) throw errors.notFound('Student');
      const room =
        (await creditOf(ctx.db, body.studentId, year.id)) -
        (await creditRefundsRepo.pendingPaise(ctx.db, body.studentId, year.id));
      if (body.amountPaise > room)
        throw invalid(
          'amountPaise',
          room > 0
            ? `Up to ${formatPaise(room)} of credit can be refunded (counting refunds already asked for).`
            : `${s.name} has no credit to refund in ${year.label}.`,
        );
      const row = await ctx.db.$transaction(async (tx) => {
        const created = await creditRefundsRepo.create(tx, {
          studentId: body.studentId,
          yearId: year.id,
          amountPaise: body.amountPaise,
          mode: body.mode,
          reason: body.reason,
          requestedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'fees.credit_refund.create',
          entity: 'fee_credit_refund',
          entityId: created.id,
          after: audit(created),
        });
        await notify(tx, {
          userIds: await approvers(tx, meta.actorId),
          type: 'fees.credit_refund.pending',
          title: `Refund to approve: ${formatPaise(body.amountPaise)} credit to ${studentLine(s)} by ${MODE_LABEL[body.mode]}`,
          body: body.reason,
          link: PAGE,
          dedupeKey: reviewKey(created.id),
        });
        return created;
      });
      changed();
      return (await shape([row]))[0]!;
    },

    /** Approve (the credit is set aside now) or decline. Not your own. */
    async decide(
      who: Principal,
      id: string,
      body: Decision,
      meta: AuditRequestMeta,
    ): Promise<CreditRefund> {
      const before = await oneOrFail(id);
      if (before.status !== 'pending')
        throw errors.conflict('This refund has already been decided or withdrawn.');
      if (before.requestedBy && before.requestedBy === who.userId)
        throw errors.conflict('Someone else must approve a refund you asked for.');
      const s = (await studentsInYear(ctx.db, [before.studentId], before.academicYearId)).get(
        before.studentId,
      );
      const status = body.decision === 'approve' ? 'approved' : 'rejected';
      await ctx.db.$transaction(async (tx) => {
        await paymentsRepo.lockStudent(tx, before.studentId);
        let dueId: string | null = null;
        if (status === 'approved') {
          const credit = await creditOf(tx, before.studentId, before.academicYearId);
          if (before.amountPaise > credit)
            throw errors.conflict(
              `Only ${formatPaise(Math.max(0, credit))} of credit is left now. Decline this and ask again.`,
            );
          const due = await creditRefundsRepo.addDue(tx, {
            studentId: before.studentId,
            yearId: before.academicYearId,
            name: `Credit refund (${MODE_LABEL[before.mode as RefundMode]})`,
            dueOn: new Date(`${todayIst()}T00:00:00Z`),
            classLabel: s?.placement
              ? `${s.placement.classLabel} ${s.placement.sectionName}`
              : 'Not in a class',
            amountPaise: before.amountPaise,
            raisedBy: meta.actorId,
          });
          await paymentsRepo.addLedger(tx, {
            studentId: before.studentId,
            yearId: before.academicYearId,
            kind: 'refund',
            amountPaise: before.amountPaise,
            description: `Credit to refund by ${MODE_LABEL[before.mode as RefundMode]}: ${before.reason}`,
            refType: 'fee_credit_refund',
            refId: id,
            createdBy: meta.actorId,
          });
          // The credit is used up by the refund due right away.
          await settle(ctx, tx, before.studentId, before.academicYearId, meta.actorId);
          if (!(await creditRefundsRepo.dueCovered(tx, due.id)))
            throw errors.conflict('The credit changed meanwhile. Reload and try again.');
          dueId = due.id;
        }
        const moved = await creditRefundsRepo.transition(tx, id, ['pending'], {
          status,
          decidedBy: meta.actorId,
          decidedAt: new Date(),
          decisionNote: body.note ?? null,
          ...(dueId ? { dueId } : {}),
        });
        if (!moved) throw errors.conflict('This refund has already been decided or withdrawn.');
        await ctx.audit.record(tx, meta, {
          action: `fees.credit_refund.${body.decision}`,
          entity: 'fee_credit_refund',
          entityId: id,
          before: audit(before),
          after: { ...audit(before), status, note: body.note ?? null },
        });
        for (const u of await approvers(tx, null)) await markReadByKey(tx, u, reviewKey(id));
        if (before.requestedBy && before.requestedBy !== meta.actorId)
          await notify(tx, {
            userIds: [before.requestedBy],
            type: `fees.credit_refund.${status}`,
            title: `${status === 'approved' ? 'Approved, to pay' : 'Not approved'}: ${formatPaise(before.amountPaise)} refund to ${studentLine(s)}`,
            body: body.note ?? null,
            link: PAGE,
            dedupeKey: `fees.credit_refund.decided:${id}`,
          });
      });
      changed();
      return shapeOne(id);
    },

    /** Pay an approved refund: cash out of the payer's own day book, or a bank transfer. */
    async pay(id: string, body: Pay, meta: AuditRequestMeta): Promise<CreditRefund> {
      const before = await oneOrFail(id);
      if (before.status !== 'approved')
        throw errors.conflict('Only an approved refund can be paid.');
      if (before.mode === 'bank_transfer' && !body.reference)
        throw invalid('reference', 'Enter the UTR / bank reference');
      const s = (await studentsInYear(ctx.db, [before.studentId], before.academicYearId)).get(
        before.studentId,
      );
      await ctx.db.$transaction(async (tx) => {
        let cashOutId: string | null = null;
        if (before.mode === 'cash') {
          // Cash leaves the payer's drawer today: their day must be open.
          await cashbook.assertOpen(tx, meta.actorId, 'yours');
          const out = await cashbookRepo.addCashOut(tx, {
            collectorId: meta.actorId!,
            day: todayIst(),
            kind: 'refund',
            amountPaise: before.amountPaise,
            note: `Credit refund to ${s?.name ?? 'a student'}${body.reference ? ` (${body.reference})` : ''}`,
          });
          cashOutId = out.id;
        }
        const moved = await creditRefundsRepo.transition(tx, id, ['approved'], {
          status: 'paid',
          paidBy: meta.actorId,
          paidAt: new Date(),
          reference: body.reference ?? null,
          cashOutId,
        });
        if (!moved) throw errors.conflict('This refund changed meanwhile. Reload and retry.');
        await ctx.audit.record(tx, meta, {
          action: 'fees.credit_refund.pay',
          entity: 'fee_credit_refund',
          entityId: id,
          before: audit(before),
          after: { ...audit(before), status: 'paid', reference: body.reference ?? null },
        });
      });
      changed();
      return shapeOne(id);
    },

    /**
     * Withdraw: a pending request (whoever asked, or an approver), or an approved one not paid
     * yet (approvers only; the credit comes back).
     */
    async cancel(who: Principal, id: string, meta: AuditRequestMeta): Promise<CreditRefund> {
      const before = await oneOrFail(id);
      const canApprove = scopeFor(who, P.adjustmentApprove) !== null;
      if (before.status === 'pending') {
        if (before.requestedBy !== who.userId && !canApprove)
          throw errors.forbidden(P.adjustmentApprove);
      } else if (before.status === 'approved') {
        if (!canApprove) throw errors.forbidden(P.adjustmentApprove);
      } else throw errors.conflict('Only a refund not paid yet can be withdrawn.');
      await ctx.db.$transaction(async (tx) => {
        await paymentsRepo.lockStudent(tx, before.studentId);
        const moved = await creditRefundsRepo.transition(tx, id, [before.status], {
          status: 'cancelled',
        });
        if (!moved) throw errors.conflict('This refund changed meanwhile. Reload and retry.');
        if (before.status === 'approved')
          await release(tx, before, meta.actorId, `Credit refund withdrawn: ${before.reason}`);
        await ctx.audit.record(tx, meta, {
          action: 'fees.credit_refund.cancel',
          entity: 'fee_credit_refund',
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
