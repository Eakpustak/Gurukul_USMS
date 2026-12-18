import { todayIst } from '@usms/shared';
import type { Db } from '../../../platform/db/index.js';
import { reportsRepo } from '../repo/reports.repo.js';

const istStart = (d: string) => new Date(`${d}T00:00:00+05:30`);

export interface FeeMoneyDay {
  day: string;
  receivedPaise: number;
  cancelledPaise: number;
  /** Fee credit refunds paid out that day. */
  refundedPaise: number;
}

/**
 * Fee money per IST day between two days (inclusive), cash basis (reports, income vs expense):
 * receipts on the day they were issued, cancellations on the day they were cancelled, credit
 * refunds on the day they were paid. Carries and opening balances are not receipts.
 */
export async function feeMoneyByDay(db: Db, from: string, to: string): Promise<FeeMoneyDay[]> {
  const start = istStart(from);
  const end = new Date(istStart(to).getTime() + 86_400_000);
  const [counted, cancelled, refunds] = await Promise.all([
    reportsRepo.countedBetween(db, start, end),
    reportsRepo.cancelledBetween(db, start, end),
    reportsRepo.creditRefundsPaidBetween(db, start, end),
  ]);
  const days = new Map<string, FeeMoneyDay>();
  const at = (d: Date) => {
    const k = todayIst(d);
    let x = days.get(k);
    if (!x) days.set(k, (x = { day: k, receivedPaise: 0, cancelledPaise: 0, refundedPaise: 0 }));
    return x;
  };
  for (const p of counted) at(p.paidAt!).receivedPaise += p.amountPaise;
  for (const p of cancelled) at(p.cancelledAt!).cancelledPaise += p.amountPaise;
  for (const r of refunds) at(r.paidAt!).refundedPaise += r.amountPaise;
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
}
