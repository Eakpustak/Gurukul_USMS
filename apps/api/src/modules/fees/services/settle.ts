import {
  FEES_FLAGS,
  allocateOldestFirst,
  lateFineFor,
  todayIst,
  type FeeSettings,
  type LateFineRule,
} from '@usms/shared';
import type { PlatformContext, Tx } from '../../../platform/context.js';
import { concessionRepo } from '../repo/concession.repo.js';
import { finesRepo, type DueForFines } from '../repo/fines.repo.js';
import { paymentsRepo } from '../repo/payments.repo.js';

const sum = (rows: Array<{ amountPaise: number }>) => rows.reduce((t, r) => t + r.amountPaise, 0);
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The late fine rule in force: the school's rule, with flag `fees.late_fine` on. */
export async function fineRule(ctx: PlatformContext, db: PlatformContext['db'] | Tx) {
  if (!ctx.registry.flag(FEES_FLAGS.lateFine)) return null;
  const s = await concessionRepo.settings(db);
  return (s?.lateFine as FeeSettings['lateFine'] | undefined) ?? null;
}

/** Students with an approved concession of an exempt kind that year are never fined. */
export async function fineExempt(
  db: PlatformContext['db'] | Tx,
  rule: LateFineRule,
  studentId: string,
  yearId: string,
) {
  if (!rule.exemptKinds.length) return false;
  const kinds = await finesRepo.approvedKinds(db, studentId, yearId);
  return rule.exemptKinds.some((k) => kinds.has(k));
}

/** What a due asks for now: as raised, less approved reductions (slice 13). */
export const dueTotal = (d: { totalPaise: number; reducedPaise: number }) =>
  d.totalPaise - d.reducedPaise;

/** Outstanding on a due itself (dues lines only). Negative = paid more than it now asks. */
export const dueOutstanding = (d: DueForFines) => dueTotal(d) - sum(d.allocations);

/** Outstanding on its charged (active) fine, after waivers on it and payments. */
export const fineOutstanding = (d: DueForFines) => {
  const f = d.fines[0];
  if (!f) return 0;
  return (
    f.amountPaise - f.waivers.reduce((t, w) => t + (w.amountPaise ?? 0), 0) - sum(f.allocations)
  );
};

/**
 * What the fine for an installment would be if paid off on `on`: gross by the rule from the
 * later of the due date and the day it was raised, less every waiver not on the active fine
 * (a waiver of "all" makes it 0). Null when no fine can apply.
 */
export function wouldBeFine(d: DueForFines, rule: LateFineRule, on: string) {
  // Only installments are fined: never one-off charges (slice 13) or carried balances (slice 14).
  if (d.kind !== 'installment' || dueTotal(d) <= 0) return null;
  const dueOn = ymd(d.dueOn);
  const raised = todayIst(d.raisedAt);
  const from = raised > dueOn ? raised : dueOn;
  const { daysLate, paise: gross } = lateFineFor(rule, from, on);
  if (!gross) return null;
  const activeId = d.fines[0]?.id;
  const pre = d.waivers.filter((w) => w.fineId === null || w.fineId !== activeId);
  const all = pre.some((w) => w.waivesAll);
  const waived = all
    ? gross
    : Math.min(
        gross,
        pre.reduce((t, w) => t + (w.amountPaise ?? 0), 0),
      );
  return { daysLate, gross, waived, net: gross - waived, all };
}

/**
 * Keeps a student's year consistent after money moves (fees.md §13). With the student locked:
 * 1. a charged fine whose installment is owed again (a receipt was cancelled) is voided;
 * 2. unused paid money (oldest payment first) goes to what is owed, oldest installment first,
 *    each installment's fine right after it;
 * 3. an installment paid off in this run gets its late fine charged as of today, and that fine
 *    is paid from what is left. Only ever adds allocations; fines are never deleted.
 */
export async function settle(
  ctx: PlatformContext,
  tx: Tx,
  studentId: string,
  yearId: string,
  actorId: string | null = null,
) {
  const rule = await fineRule(ctx, tx);
  const exempt = rule ? await fineExempt(tx, rule, studentId, yearId) : true;
  const today = todayIst();
  const owedAtStart = new Set<string>();

  // 0. A due reduced below what was paid on it gives the excess back as advance credit:
  //    negative allocations, taken from the newest payments on it first (slice 13).
  for (const d of await finesRepo.duesOf(tx, studentId, yearId)) {
    let over = -dueOutstanding(d);
    if (over <= 0) continue;
    const release: Array<{ paymentId: string; dueId: string; amountPaise: number }> = [];
    for (const p of await paymentsRepo.paidOnDue(tx, d.id)) {
      const take = Math.min(over, p.amountPaise);
      if (take <= 0) continue;
      release.push({ paymentId: p.paymentId, dueId: d.id, amountPaise: -take });
      over -= take;
      if (!over) break;
    }
    await paymentsRepo.addAllocations(tx, release);
  }

  // 1. A charged fine whose installment is owed again (a receipt was cancelled) is withdrawn;
  //    it is worked out again at the next payoff.
  for (const d of await finesRepo.duesOf(tx, studentId, yearId)) {
    const f = d.fines[0];
    if (!f || dueOutstanding(d) <= 0) continue;
    const net = f.amountPaise - f.waivers.reduce((t, w) => t + (w.amountPaise ?? 0), 0);
    await finesRepo.voidFine(tx, f.id);
    if (net > 0)
      await paymentsRepo.addLedger(tx, {
        studentId,
        yearId,
        kind: 'fine_void',
        amountPaise: -net,
        description: `Late fine withdrawn · ${d.name} (owed again)`,
        refType: 'fee_fine',
        refId: f.id,
        createdBy: actorId,
      });
  }

  for (let round = 0; round < 64; round++) {
    const dues = await finesRepo.duesOf(tx, studentId, yearId);
    if (round === 0) for (const d of dues) if (dueOutstanding(d) > 0) owedAtStart.add(d.id);

    // 2. Pay oldest first, but stop right after the first owed installment that gets a fine
    //    when paid off: its fine is charged below and paid next round, before later ones.
    const fined = (d: (typeof dues)[number]) =>
      Boolean(rule) &&
      !exempt &&
      !d.fines.length &&
      owedAtStart.has(d.id) &&
      dueOutstanding(d) > 0 &&
      (wouldBeFine(d, rule!, today)?.net ?? 0) > 0;
    const cut = dues.findIndex(fined);
    const items = (cut === -1 ? dues : dues.slice(0, cut + 1)).flatMap((d) => [
      { dueId: `d:${d.id}`, outstandingPaise: dueOutstanding(d) },
      ...(d.fines[0]
        ? [{ dueId: `f:${d.fines[0].id}`, outstandingPaise: fineOutstanding(d) }]
        : []),
    ]);
    const payments = await paymentsRepo.paidWithAllocated(tx, studentId, yearId);
    const rows: Array<{
      paymentId: string;
      dueId: string | null;
      fineId: string | null;
      amountPaise: number;
    }> = [];
    for (const p of payments) {
      const free = p.amountPaise - sum(p.allocations);
      if (free <= 0 || !items.some((i) => i.outstandingPaise > 0)) continue;
      for (const a of allocateOldestFirst(free, items).allocations) {
        const [kind, id] = [a.dueId.slice(0, 1), a.dueId.slice(2)];
        rows.push({
          paymentId: p.id,
          dueId: kind === 'd' ? id : null,
          fineId: kind === 'f' ? id : null,
          amountPaise: a.amountPaise,
        });
        items.find((i) => i.dueId === a.dueId)!.outstandingPaise -= a.amountPaise;
      }
    }
    await paymentsRepo.addAllocations(tx, rows);

    // 3. Installments paid off in this run get their fine charged (as of today).
    if (!rule || exempt) return;
    const paidOff = (await finesRepo.duesOf(tx, studentId, yearId)).filter(
      (d) => owedAtStart.has(d.id) && dueOutstanding(d) === 0 && !d.fines.length,
    );
    let posted = false;
    for (const d of paidOff) {
      owedAtStart.delete(d.id);
      const f = wouldBeFine(d, rule, today);
      if (!f || f.net <= 0) continue;
      const fine = await finesRepo.createFine(tx, {
        studentId,
        dueId: d.id,
        grossPaise: f.gross,
        waivedPaise: f.waived,
        amountPaise: f.net,
        daysLate: f.daysLate,
        rule,
      });
      await paymentsRepo.addLedger(tx, {
        studentId,
        yearId,
        kind: 'fine',
        amountPaise: f.net,
        description: `Late fine · ${d.name} (${f.daysLate} day${f.daysLate === 1 ? '' : 's'} late)`,
        refType: 'fee_fine',
        refId: fine.id,
        createdBy: actorId,
      });
      posted = true;
    }
    // Nothing charged: either all money is placed, or it ran out before the next fine.
    if (!posted) return;
  }
}
