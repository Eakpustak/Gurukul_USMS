import { todayIst, type CertificateDues } from '@usms/shared';
import type { PlatformContext, Tx } from '../../../platform/context.js';
import { finesRepo } from '../repo/fines.repo.js';
import { dueOutstanding, fineExempt, fineOutstanding, fineRule, wouldBeFine } from './settle.js';

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/**
 * What a leaving student owes (certificates.md §13 (13)): every due of the year that fell due on
 * or before the leaving date (installments, one-off charges, carried and opening balances) still
 * unpaid, with its charged fine, or the fine running on it today. Dues falling due later don't
 * count. Also the last installment paid in full with everything due before it.
 */
export async function transferDues(
  ctx: PlatformContext,
  db: PlatformContext['db'] | Tx,
  studentId: string,
  yearId: string,
  leftOn: string,
): Promise<CertificateDues> {
  const rule = await fineRule(ctx, db);
  const exempt = rule ? await fineExempt(db, rule, studentId, yearId) : true;
  const today = todayIst();
  const items: CertificateDues['items'] = [];
  let paidUpTo: CertificateDues['paidUpTo'] = null;
  let clear = true;
  for (const d of await finesRepo.duesOf(db, studentId, yearId)) {
    const dueOn = ymd(d.dueOn);
    const owed = Math.max(0, dueOutstanding(d));
    if (d.kind === 'installment') {
      if (owed > 0) clear = false;
      else if (clear) paidUpTo = { name: d.name, dueOn };
    }
    if (dueOn > leftOn) continue;
    const fine = d.fines[0]
      ? Math.max(0, fineOutstanding(d))
      : rule && !exempt && owed > 0
        ? (wouldBeFine(d, rule, today)?.net ?? 0)
        : 0;
    if (owed + fine > 0)
      items.push({ name: d.name, dueOn, outstandingPaise: owed, finePaise: fine });
  }
  return {
    owedPaise: items.reduce((t, i) => t + i.outstandingPaise + i.finePaise, 0),
    items,
    paidUpTo,
  };
}
