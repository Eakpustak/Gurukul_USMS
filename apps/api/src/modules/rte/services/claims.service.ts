import {
  RTE_PERMISSIONS as P,
  todayIst,
  type RteClaim,
  type RteClaimCreateSchema,
  type RteClaimLinePatchSchema,
  type RteClaimPaymentCreateSchema,
  type RteClaimStatus,
  type RteClaimSubmitSchema,
  type RteClaimSummary,
  type RteClaims,
  type RteRatesPutSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import type { Prisma } from '../../../platform/db/index.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { listYearClasses } from '../../academics/index.js';
import {
  getAcademicYear,
  listAcademicYears,
  resolveAcademicYear,
} from '../../core-settings/index.js';
import { studentsInYear } from '../../students/index.js';
import { claimsRepo } from '../repo/claims.repo.js';
import { rteRepo } from '../repo/rte.repo.js';

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (s: string) => new Date(`${s}T00:00:00Z`);
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const rupees = (p: number) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const numberOf = (seq: number) => `C-${seq}`;

type ClaimRow = NonNullable<Awaited<ReturnType<typeof claimsRepo.find>>>;
type Locked = NonNullable<Awaited<ReturnType<typeof claimsRepo.lock>>>;

/**
 * RTE reimbursement claims to the state (rte.md §13 (12)–(18)): the state's rate per child for a
 * year, claims of the year's RTE children the office picks, sent, and paid in parts. Never a
 * fee receipt.
 */
export function claimsService(ctx: PlatformContext) {
  const db = ctx.db;
  const changed = () => ctx.sse.broadcast('rte.changed', {});

  async function yearOf(id: string) {
    const y = await getAcademicYear(db, id);
    if (!y) throw errors.notFound('Academic year');
    return y;
  }

  function summary(r: Omit<ClaimRow, 'lines' | 'payments'>): RteClaimSummary {
    return {
      id: r.id,
      yearId: r.yearId,
      number: numberOf(r.seq),
      name: r.name,
      status: r.status as RteClaimStatus,
      children: r._count.lines,
      totalPaise: r.totalPaise,
      receivedPaise: r.receivedPaise,
      outstandingPaise: r.status === 'submitted' ? r.totalPaise - r.receivedPaise : 0,
      submittedOn: r.submittedOn ? ymd(r.submittedOn) : null,
      submittedRef: r.submittedRef,
      createdAt: r.createdAt.toISOString(),
    };
  }

  async function rates(yearId: string) {
    const [classes, rows] = await Promise.all([
      listYearClasses(db, yearId),
      claimsRepo.rates(db, yearId),
    ]);
    const byClass = new Map(rows.filter((r) => r.classId).map((r) => [r.classId!, r.amountPaise]));
    return {
      defaultPaise: rows.find((r) => r.classId === null)?.amountPaise ?? null,
      classes: classes.map((c) => ({
        classId: c.id,
        label: c.label,
        amountPaise: byClass.get(c.id) ?? null,
      })),
    };
  }

  async function view(id: string, principal: Principal): Promise<RteClaim> {
    const r = await claimsRepo.find(db, id);
    if (!r) throw errors.notFound('Claim');
    const year = await yearOf(r.yearId);
    const ids = r.lines.map((l) => l.studentId);
    const [students, others, names] = await Promise.all([
      studentsInYear(db, ids, r.yearId),
      claimsRepo.liveClaimsOf(db, r.yearId, ids),
      rteRepo.names(db, [
        r.createdBy,
        r.submittedBy,
        r.closedBy,
        ...r.payments.map((p) => p.createdBy),
      ]),
    ]);
    const otherOf = new Map<string, string[]>();
    for (const o of others)
      if (o.claimId !== r.id)
        otherOf.set(o.studentId, [...(otherOf.get(o.studentId) ?? []), numberOf(o.claim.seq)]);
    const who = (x: string | null) => (x ? (names.get(x) ?? null) : null);
    return {
      ...summary(r),
      yearLabel: year.label,
      lines: r.lines
        .map((l) => ({
          id: l.id,
          studentId: l.studentId,
          name: students.get(l.studentId)?.name ?? 'Student',
          admissionNo: students.get(l.studentId)?.admissionNo ?? '—',
          classLabel: l.classLabel,
          amountPaise: l.amountPaise,
          included: l.included,
          excludeReason: l.excludeReason,
          otherClaims: otherOf.get(l.studentId) ?? [],
        }))
        .sort(
          (a, b) =>
            (a.classLabel ?? '~').localeCompare(b.classLabel ?? '~', 'en', { numeric: true }) ||
            a.name.localeCompare(b.name),
        ),
      payments: r.payments.map((p) => ({
        id: p.id,
        receivedOn: ymd(p.receivedOn),
        amountPaise: p.amountPaise,
        reference: p.reference,
        note: p.note,
        createdBy: who(p.createdBy),
        createdAt: p.createdAt.toISOString(),
        voidedAt: p.voidedAt?.toISOString() ?? null,
        voidReason: p.voidReason,
      })),
      closeReason: r.closeReason,
      cancelReason: r.cancelReason,
      createdBy: who(r.createdBy),
      submittedBy: who(r.submittedBy),
      closedBy: who(r.closedBy),
      canManage: principal.permissions.has(P.claimManage),
      canClose: principal.permissions.has(P.claimClose),
    };
  }

  /** Runs a change on a locked claim that must be in one of `states`. */
  async function onClaim<T>(
    id: string,
    states: RteClaimStatus[],
    what: string,
    fn: (tx: Prisma.TransactionClient, c: Locked) => Promise<T>,
  ) {
    const out = await db.$transaction(async (tx) => {
      const c = await claimsRepo.lock(tx, id);
      if (!c) throw errors.notFound('Claim');
      if (!states.includes(c.status as RteClaimStatus))
        throw errors.conflict(`Only a claim that is ${what} can do this.`);
      return fn(tx, c);
    });
    changed();
    return out;
  }

  return {
    async list(principal: Principal, yearId?: string): Promise<RteClaims> {
      const year = yearId ? await yearOf(yearId) : await resolveAcademicYear(db);
      const rows = year ? await claimsRepo.list(db, year.id) : [];
      const data = rows.map(summary);
      const live = data.filter((c) => ['submitted', 'received', 'closed'].includes(c.status));
      return {
        year: year ? { id: year.id, label: year.label } : null,
        years: await listAcademicYears(db),
        rates: year ? await rates(year.id) : { defaultPaise: null, classes: [] },
        data,
        totals: {
          claimedPaise: live.reduce((n, c) => n + c.totalPaise, 0),
          receivedPaise: live.reduce((n, c) => n + c.receivedPaise, 0),
          outstandingPaise: live.reduce((n, c) => n + c.outstandingPaise, 0),
        },
        canManage: principal.permissions.has(P.claimManage),
        canClose: principal.permissions.has(P.claimClose),
        canRates: principal.permissions.has(P.settings),
      };
    },

    get: view,

    /** The state's rate per child for a year: one for the year, and any class's own (12). */
    async putRates(body: z.output<typeof RteRatesPutSchema>, meta: AuditRequestMeta) {
      await yearOf(body.yearId);
      const known = new Set((await listYearClasses(db, body.yearId)).map((c) => c.id));
      body.classes.forEach((c, i) => {
        if (!known.has(c.classId))
          throw invalid(`classes.${i}.classId`, 'Not a class of that year');
      });
      const rows = [
        ...(body.defaultPaise != null ? [{ classId: null, amountPaise: body.defaultPaise }] : []),
        ...[...new Map(body.classes.map((c) => [c.classId, c])).values()]
          .filter((c) => c.amountPaise != null)
          .map((c) => ({ classId: c.classId, amountPaise: c.amountPaise! })),
      ];
      await db.$transaction(async (tx) => {
        const before = await claimsRepo.rates(tx, body.yearId);
        await claimsRepo.putRates(tx, body.yearId, rows, meta.actorId);
        await ctx.audit.record(tx, meta, {
          action: 'rte.rates.update',
          entity: 'rte_rates',
          entityId: body.yearId,
          before: {
            rates: before.map((r) => ({ classId: r.classId, amountPaise: r.amountPaise })),
          },
          after: { rates: rows },
        });
      });
      changed();
      return rates(body.yearId);
    },

    /**
     * A draft claim of every child on the RTE register at any time in the year and in the school
     * that year, each at their class's rate or the year's (13). The office then picks.
     */
    async create(
      principal: Principal,
      body: z.output<typeof RteClaimCreateSchema>,
      meta: AuditRequestMeta,
    ) {
      const year = await yearOf(body.yearId);
      const r = await rates(year.id);
      if (r.defaultPaise == null && !r.classes.some((c) => c.amountPaise != null))
        throw errors.conflict(`Set the state’s rate per child for ${year.label} first.`);
      const onRegister = [
        ...new Set(
          (await claimsRepo.onRegisterIn(db, asDate(year.startDate), asDate(year.endDate))).map(
            (x) => x.studentId,
          ),
        ),
      ];
      const students = await studentsInYear(db, onRegister, year.id);
      const rateOf = new Map(r.classes.map((c) => [c.classId, c.amountPaise]));
      const lines = [...students.values()]
        .filter((s) => s.placement)
        .map((s) => {
          const amount = rateOf.get(s.placement!.classId) ?? r.defaultPaise;
          return {
            studentId: s.studentId,
            classLabel: `${s.placement!.classLabel} ${s.placement!.sectionName}`,
            amountPaise: amount ?? 0,
            included: amount != null,
            excludeReason: amount != null ? null : 'No rate for their class',
          };
        });
      if (!lines.length)
        throw errors.conflict(`No RTE students were in the school in ${year.label}.`);
      const id = await db.$transaction(async (tx) => {
        const seq = await claimsRepo.nextSeq(tx, year.id);
        const total = lines.filter((l) => l.included).reduce((n, l) => n + l.amountPaise, 0);
        const c = await claimsRepo.createClaim(tx, {
          yearId: year.id,
          seq,
          name: body.name,
          totalPaise: total,
          createdBy: meta.actorId,
          updatedBy: meta.actorId,
          lines: { create: lines.map((l) => ({ ...l, updatedBy: meta.actorId })) },
        });
        await ctx.audit.record(tx, meta, {
          action: 'rte.claim.create',
          entity: 'rte_claim',
          entityId: c.id,
          after: {
            yearId: year.id,
            number: numberOf(seq),
            children: lines.length,
            totalPaise: total,
          },
        });
        return c.id;
      });
      changed();
      return view(id, principal);
    },

    /** Leave a child out (with a reason), put them back, or change their amount: drafts only. */
    async patchLine(
      principal: Principal,
      id: string,
      lineId: string,
      body: z.output<typeof RteClaimLinePatchSchema>,
      meta: AuditRequestMeta,
    ) {
      await onClaim(id, ['draft'], 'still a draft', async (tx, c) => {
        const line = await claimsRepo.line(tx, c.id, lineId);
        if (!line) throw errors.notFound('Child on this claim');
        const included = body.included ?? line.included;
        const amountPaise = body.amountPaise ?? line.amountPaise;
        if (included && amountPaise < 1)
          throw invalid('amountPaise', 'Enter the amount claimed for this child');
        if (!included && !(body.excludeReason ?? line.excludeReason))
          throw invalid('excludeReason', 'Say why the child is left out');
        await claimsRepo.updateLine(tx, lineId, {
          included,
          amountPaise,
          excludeReason: included ? null : (body.excludeReason ?? line.excludeReason),
          updatedBy: meta.actorId,
        });
        const total = await claimsRepo.total(tx, c.id);
        await claimsRepo.updateClaim(tx, c.id, { totalPaise: total, updatedBy: meta.actorId });
        await ctx.audit.record(tx, meta, {
          action: 'rte.claim.line',
          entity: 'rte_claim',
          entityId: c.id,
          before: {
            studentId: line.studentId,
            included: line.included,
            amountPaise: line.amountPaise,
          },
          after: {
            studentId: line.studentId,
            included,
            amountPaise,
            reason: included ? null : (body.excludeReason ?? line.excludeReason),
          },
        });
      });
      return view(id, principal);
    },

    /** Sent to the state: the children and amounts are fixed from here (14). */
    async submit(
      principal: Principal,
      id: string,
      body: z.output<typeof RteClaimSubmitSchema>,
      meta: AuditRequestMeta,
    ) {
      if (body.submittedOn > todayIst()) throw invalid('submittedOn', 'Can’t be in the future');
      await onClaim(id, ['draft'], 'still a draft', async (tx, c) => {
        if (c.totalPaise < 1) throw errors.conflict('Pick at least one child to claim for.');
        await claimsRepo.updateClaim(tx, c.id, {
          status: 'submitted',
          submittedOn: asDate(body.submittedOn),
          submittedRef: body.reference ?? null,
          submittedBy: meta.actorId,
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'rte.claim.submit',
          entity: 'rte_claim',
          entityId: c.id,
          before: { status: 'draft' },
          after: {
            status: 'submitted',
            submittedOn: body.submittedOn,
            reference: body.reference ?? null,
            totalPaise: c.totalPaise,
          },
        });
      });
      return view(id, principal);
    },

    /** Money from the state: in parts, never more than is still to come (15). */
    async addPayment(
      principal: Principal,
      id: string,
      body: z.output<typeof RteClaimPaymentCreateSchema>,
      meta: AuditRequestMeta,
    ) {
      if (body.receivedOn > todayIst()) throw invalid('receivedOn', 'Can’t be in the future');
      await onClaim(id, ['submitted'], 'sent and not yet paid in full', async (tx, c) => {
        if (body.receivedOn < ymd(c.submittedOn!))
          throw invalid('receivedOn', 'Can’t be before the claim was sent');
        const left = c.totalPaise - c.receivedPaise;
        if (body.amountPaise > left)
          throw invalid('amountPaise', `Only ${rupees(left)} is still to come on this claim`);
        const p = await claimsRepo.addPayment(tx, {
          claimId: c.id,
          receivedOn: asDate(body.receivedOn),
          amountPaise: body.amountPaise,
          reference: body.reference ?? null,
          note: body.note ?? null,
          createdBy: meta.actorId,
        });
        const received = c.receivedPaise + body.amountPaise;
        await claimsRepo.updateClaim(tx, c.id, {
          receivedPaise: received,
          status: received === c.totalPaise ? 'received' : 'submitted',
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'rte.claim.payment',
          entity: 'rte_claim',
          entityId: c.id,
          after: {
            paymentId: p.id,
            receivedOn: body.receivedOn,
            amountPaise: body.amountPaise,
            reference: body.reference ?? null,
            receivedPaise: received,
          },
        });
      });
      return view(id, principal);
    },

    /** A payment typed in by mistake: voided with a reason, the claim back to sent (15). */
    async voidPayment(
      principal: Principal,
      id: string,
      paymentId: string,
      reason: string,
      meta: AuditRequestMeta,
    ) {
      await onClaim(id, ['submitted', 'received'], 'sent and not closed', async (tx, c) => {
        const p = await claimsRepo.payment(tx, c.id, paymentId);
        if (!p) throw errors.notFound('Payment');
        if (p.voidedAt) throw errors.conflict('This payment is already voided.');
        await claimsRepo.voidPayment(tx, p.id, meta.actorId, reason);
        await claimsRepo.updateClaim(tx, c.id, {
          receivedPaise: c.receivedPaise - p.amountPaise,
          status: 'submitted',
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'rte.claim.payment_void',
          entity: 'rte_claim',
          entityId: c.id,
          before: { paymentId: p.id, amountPaise: p.amountPaise, receivedPaise: c.receivedPaise },
          after: { reason, receivedPaise: c.receivedPaise - p.amountPaise },
        });
      });
      return view(id, principal);
    },

    /** The state won't pay the rest: the principal closes it short with a reason (16). */
    async close(principal: Principal, id: string, reason: string, meta: AuditRequestMeta) {
      await onClaim(id, ['submitted'], 'sent and not yet paid in full', async (tx, c) => {
        await claimsRepo.updateClaim(tx, c.id, {
          status: 'closed',
          closeReason: reason,
          closedBy: meta.actorId,
          closedAt: new Date(),
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'rte.claim.close',
          entity: 'rte_claim',
          entityId: c.id,
          before: { status: 'submitted' },
          after: {
            status: 'closed',
            reason,
            shortPaise: c.totalPaise - c.receivedPaise,
          },
        });
      });
      return view(id, principal);
    },

    /** A draft, or a sent claim with nothing received, can be cancelled with a reason (17). */
    async cancel(principal: Principal, id: string, reason: string, meta: AuditRequestMeta) {
      await onClaim(id, ['draft', 'submitted'], 'a draft or sent', async (tx, c) => {
        if (c.receivedPaise > 0)
          throw errors.conflict('Money has come in on this claim: close it short instead.');
        await claimsRepo.updateClaim(tx, c.id, {
          status: 'cancelled',
          cancelReason: reason,
          cancelledBy: meta.actorId,
          cancelledAt: new Date(),
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'rte.claim.cancel',
          entity: 'rte_claim',
          entityId: c.id,
          before: { status: c.status },
          after: { status: 'cancelled', reason },
        });
      });
      return view(id, principal);
    },
  };
}
