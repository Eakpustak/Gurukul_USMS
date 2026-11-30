import { allocateOldestFirst } from '@usms/shared';
import type { Tx } from '../../../platform/context.js';
import { paymentsRepo } from '../repo/payments.repo.js';

const sum = (rows: Array<{ amountPaise: number }>) => rows.reduce((t, r) => t + r.amountPaise, 0);

/**
 * Applies a student's unused paid money (advance credit) to their outstanding dues in a year,
 * oldest due first, oldest payment first (fees.md §13). Run after a payment counts, after dues
 * are raised, and after a receipt is cancelled. Only ever adds allocations. Call with the
 * student locked (`paymentsRepo.lockStudent`).
 */
export async function settle(tx: Tx, studentId: string, yearId: string) {
  const dues = (await paymentsRepo.duesWithPaid(tx, studentId, yearId)).map((d) => ({
    dueId: d.id,
    outstandingPaise: d.totalPaise - sum(d.allocations),
  }));
  if (!dues.some((d) => d.outstandingPaise > 0)) return;
  const payments = await paymentsRepo.paidWithAllocated(tx, studentId, yearId);
  const rows: Array<{ paymentId: string; dueId: string; amountPaise: number }> = [];
  for (const p of payments) {
    const free = p.amountPaise - sum(p.allocations);
    if (free <= 0) continue;
    const { allocations } = allocateOldestFirst(free, dues);
    for (const a of allocations) {
      rows.push({ paymentId: p.id, dueId: a.dueId, amountPaise: a.amountPaise });
      dues.find((d) => d.dueId === a.dueId)!.outstandingPaise -= a.amountPaise;
    }
  }
  await paymentsRepo.addAllocations(tx, rows);
}
