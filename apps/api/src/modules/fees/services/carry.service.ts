import { randomUUID } from 'node:crypto';
import {
  formatPaise,
  todayIst,
  type CarryPreview,
  type CarryResult,
  type LateFineRule,
} from '@usms/shared';
import type { AuditRequestMeta, PlatformContext, Tx } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { getAcademicYear, listAcademicYears } from '../../core-settings/index.js';
import { studentsInYear } from '../../students/index.js';
import { carryRepo } from '../repo/carry.repo.js';
import { finesRepo, type DueForFines } from '../repo/fines.repo.js';
import { paymentsRepo } from '../repo/payments.repo.js';
import {
  dueOutstanding,
  fineExempt,
  fineOutstanding,
  fineRule,
  settle,
  wouldBeFine,
} from './settle.js';

const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const sum = (rows: Array<{ amountPaise: number }>) => rows.reduce((t, r) => t + r.amountPaise, 0);

/** Owed on a student's dues of a year if paid today: dues + charged fines + fines running. */
function owedToday(dues: DueForFines[], rule: LateFineRule | null, exempt: boolean, today: string) {
  return dues.reduce((t, d) => {
    const owed = Math.max(0, dueOutstanding(d));
    const fine = d.fines.length
      ? fineOutstanding(d)
      : owed > 0 && rule && !exempt
        ? (wouldBeFine(d, rule, today)?.net ?? 0)
        : 0;
    return t + owed + fine;
  }, 0);
}

/**
 * Year-end carry forward (fees slice 14; rules in fees.md §13). For each student of the old
 * year who is in the new one, the balance moves across so the old year closes at zero:
 * - **owes**: a carry payment in the old year pays everything off (late fines running are
 *   charged as of today, as at any payoff), and the new year gets "Previous year dues", due on
 *   its first day, never fined;
 * - **holds credit**: a carry due in the old year uses it up, and the new year gets a carry
 *   payment, which pays the first dues there.
 * Students not in the new year stay in the old one. Running it again only moves what has
 * appeared since (e.g. a cheque that cleared later).
 */
export function carryService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('fees.changed', {});

  async function years(fromYearId: string, toYearId: string) {
    const [from, to] = await Promise.all([
      getAcademicYear(ctx.db, fromYearId),
      getAcademicYear(ctx.db, toYearId),
    ]);
    if (!from || !to) throw errors.notFound('Academic year');
    if (to.startDate <= from.startDate)
      throw new AppError('VALIDATION_ERROR', 400, `${to.label} must come after ${from.label}.`, {
        errors: [{ path: 'toYearId', message: 'Choose a later year' }],
      });
    return { from, to };
  }

  /** Every year with its start date, oldest first. */
  async function allYears() {
    const list = await listAcademicYears(ctx.db);
    const full = await Promise.all(list.map((y) => getAcademicYear(ctx.db, y.id)));
    return full
      .filter((y): y is NonNullable<typeof y> => y !== null)
      .map((y) => ({ id: y.id, label: y.label, startDate: y.startDate, isCurrent: y.isCurrent }))
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
  }

  async function preview(fromYearId?: string, toYearId?: string): Promise<CarryPreview> {
    const list = await allYears();
    const fromId = fromYearId ?? list.find((y) => y.isCurrent)?.id;
    const toId = toYearId ?? list[list.findIndex((y) => y.id === fromId) + 1]?.id;
    if (!fromId || !toId)
      throw errors.conflict('Add the next academic year first (Settings → Academic years).');
    const { from, to } = await years(fromId, toId);
    const today = todayIst();
    const ids = await carryRepo.studentsOfYear(ctx.db, from.id);
    const rule = await fineRule(ctx, ctx.db);
    const kinds = rule ? await finesRepo.approvedKindsOfYear(ctx.db, from.id) : new Map();
    const exempt = (studentId: string) =>
      !rule || rule.exemptKinds.some((k) => kinds.get(studentId)?.has(k));
    const duesBy = new Map<string, DueForFines[]>();
    for (const d of await finesRepo.duesOfYear(ctx.db, from.id))
      duesBy.set(d.studentId, [...(duesBy.get(d.studentId) ?? []), d as unknown as DueForFines]);
    const creditBy = new Map<string, number>();
    for (const p of await carryRepo.paidOfYear(ctx.db, from.id))
      creditBy.set(
        p.studentId!,
        (creditBy.get(p.studentId!) ?? 0) + p.amountPaise - sum(p.allocations),
      );
    const pending = await carryRepo.pendingOfYear(ctx.db, from.id);
    const [oldYear, newYear] = await Promise.all([
      studentsInYear(ctx.db, ids, from.id),
      studentsInYear(ctx.db, ids, to.id),
    ]);

    const rows: CarryPreview['rows'] = [];
    for (const id of ids) {
      const owedPaise = owedToday(duesBy.get(id) ?? [], rule, exempt(id), today);
      const creditPaise = Math.max(0, creditBy.get(id) ?? 0);
      if (!owedPaise && !creditPaise) continue;
      const s = oldYear.get(id);
      rows.push({
        studentId: id,
        name: s?.name ?? 'Unknown student',
        admissionNo: s?.admissionNo ?? '',
        classLabel: s?.placement ? `${s.placement.classLabel} ${s.placement.sectionName}` : null,
        owedPaise,
        creditPaise,
        pendingPaise: pending.get(id) ?? 0,
        status: newYear.get(id)?.placement ? 'ready' : 'not_in_new_year',
      });
    }
    rows.sort((a, b) => a.name.localeCompare(b.name));
    const ready = rows.filter((r) => r.status === 'ready');
    const history = await carryRepo.carriedFrom(ctx.db, from.id);
    return {
      years: list.map(({ id, label, startDate }) => ({ id, label, startDate })),
      from: { id: from.id, label: from.label },
      to: { id: to.id, label: to.label, startDate: to.startDate },
      rows,
      totals: {
        ready: ready.length,
        owedPaise: sum(ready.map((r) => ({ amountPaise: r.owedPaise }))),
        creditPaise: sum(ready.map((r) => ({ amountPaise: r.creditPaise }))),
        notInNewYear: rows.length - ready.length,
      },
      carried: {
        count: history.length,
        owedPaise: sum(history.filter((h) => h.kind === 'dues')),
        creditPaise: sum(history.filter((h) => h.kind === 'credit')),
      },
    };
  }

  /** The old year must end at exactly zero after a carry; anything else rolls the student back. */
  async function assertClosed(tx: Tx, studentId: string, yearId: string) {
    const dues = await finesRepo.duesOf(tx, studentId, yearId);
    const left = dues.reduce(
      (t, d) => t + Math.max(0, dueOutstanding(d)) + (d.fines.length ? fineOutstanding(d) : 0),
      0,
    );
    const credit = (await paymentsRepo.paidWithAllocated(tx, studentId, yearId)).reduce(
      (t, p) => t + p.amountPaise - sum(p.allocations),
      0,
    );
    if (left || credit)
      throw new Error(`carry forward left ${left} owed / ${credit} credit for ${studentId}`);
  }

  return {
    preview,

    async run(fromYearId: string, toYearId: string, meta: AuditRequestMeta): Promise<CarryResult> {
      const p = await preview(fromYearId, toYearId);
      const ready = p.rows.filter((r) => r.status === 'ready');
      const placed = await studentsInYear(
        ctx.db,
        ready.map((r) => r.studentId),
        p.to.id,
      );
      const today = todayIst();
      const out: CarryResult = { carried: 0, owedPaise: 0, creditPaise: 0, skipped: 0 };

      for (const r of ready) {
        const s = placed.get(r.studentId)!;
        const classLabel = `${s.placement!.classLabel} ${s.placement!.sectionName}`;
        const done = await ctx.db.$transaction(async (tx) => {
          await paymentsRepo.lockStudent(tx, r.studentId);
          // Worked out again under the lock: money may have moved since the preview.
          const rule = await fineRule(ctx, tx);
          const exempt = rule ? await fineExempt(tx, rule, r.studentId, p.from.id) : true;
          const owed = owedToday(
            await finesRepo.duesOf(tx, r.studentId, p.from.id),
            rule,
            exempt,
            today,
          );
          const credit = (await paymentsRepo.paidWithAllocated(tx, r.studentId, p.from.id)).reduce(
            (t, x) => t + x.amountPaise - sum(x.allocations),
            0,
          );
          const kind = owed > 0 ? ('dues' as const) : credit > 0 ? ('credit' as const) : null;
          if (!kind) return null;
          const amount = kind === 'dues' ? owed : credit;

          let paymentId: string;
          let dueId: string;
          if (kind === 'dues') {
            // Old year: paid off by the carry (fines running are charged now, as at any payoff).
            const pay = await carryRepo.addPayment(tx, {
              studentId: r.studentId,
              yearId: p.from.id,
              amountPaise: amount,
              key: randomUUID(),
            });
            await paymentsRepo.addLedger(tx, {
              studentId: r.studentId,
              yearId: p.from.id,
              kind: 'carry_out',
              amountPaise: -amount,
              description: `Dues carried to ${p.to.label}`,
              refId: pay.id,
              createdBy: meta.actorId,
            });
            await settle(ctx, tx, r.studentId, p.from.id, meta.actorId);
            // New year: one item, due on its first day, never fined.
            const due = await carryRepo.addDue(tx, {
              studentId: r.studentId,
              yearId: p.to.id,
              name: `Previous year dues (${p.from.label})`,
              dueOn: asDate(p.to.startDate),
              classLabel,
              amountPaise: amount,
              raisedBy: meta.actorId,
            });
            await paymentsRepo.addLedger(tx, {
              studentId: r.studentId,
              yearId: p.to.id,
              kind: 'carry_in',
              amountPaise: amount,
              description: `Previous year dues from ${p.from.label}`,
              refType: 'fee_due',
              refId: due.id,
              createdBy: meta.actorId,
            });
            [paymentId, dueId] = [pay.id, due.id];
          } else {
            // Old year: the credit is used up by a carry due.
            const due = await carryRepo.addDue(tx, {
              studentId: r.studentId,
              yearId: p.from.id,
              name: `Credit carried to ${p.to.label}`,
              dueOn: asDate(today),
              classLabel: r.classLabel ?? classLabel,
              amountPaise: amount,
              raisedBy: meta.actorId,
            });
            await paymentsRepo.addLedger(tx, {
              studentId: r.studentId,
              yearId: p.from.id,
              kind: 'carry_out',
              amountPaise: amount,
              description: `Credit carried to ${p.to.label}`,
              refType: 'fee_due',
              refId: due.id,
              createdBy: meta.actorId,
            });
            await settle(ctx, tx, r.studentId, p.from.id, meta.actorId);
            // New year: credit that pays the first dues there.
            const pay = await carryRepo.addPayment(tx, {
              studentId: r.studentId,
              yearId: p.to.id,
              amountPaise: amount,
              key: randomUUID(),
            });
            await paymentsRepo.addLedger(tx, {
              studentId: r.studentId,
              yearId: p.to.id,
              kind: 'carry_in',
              amountPaise: -amount,
              description: `Credit from ${p.from.label}`,
              refId: pay.id,
              createdBy: meta.actorId,
            });
            [paymentId, dueId] = [pay.id, due.id];
          }
          await assertClosed(tx, r.studentId, p.from.id);
          await settle(ctx, tx, r.studentId, p.to.id, meta.actorId);
          await carryRepo.record(tx, {
            studentId: r.studentId,
            fromYearId: p.from.id,
            toYearId: p.to.id,
            kind,
            amountPaise: amount,
            paymentId,
            dueId,
            createdBy: meta.actorId,
          });
          await ctx.audit.record(tx, meta, {
            action: 'fees.carry_forward',
            entity: 'student',
            entityId: r.studentId,
            after: {
              fromYearId: p.from.id,
              toYearId: p.to.id,
              kind,
              amountPaise: amount,
              text: `${kind === 'dues' ? 'Owed' : 'Credit'} ${formatPaise(amount)}`,
            },
          });
          return { kind, amount };
        });
        if (!done) continue;
        out.carried++;
        if (done.kind === 'dues') out.owedPaise += done.amount;
        else out.creditPaise += done.amount;
      }
      out.skipped = p.rows.length - ready.length;
      if (out.carried) changed();
      return out;
    },
  };
}
