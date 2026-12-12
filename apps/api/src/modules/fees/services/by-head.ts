import { splitInProportion } from '@usms/shared';
import type { ReportPayment } from '../repo/reports.repo.js';

/**
 * What a receipt paid, by fee head (fees.md §13, slice 9): each installment allocation split
 * over its heads in proportion to their amounts; late fines and money not used yet (advance)
 * apart. Always sums to the receipt amount.
 */
export function byHead(p: ReportPayment) {
  const out: Array<{ key: string; label: string; paise: number }> = [];
  let used = 0;
  // Net per due first: money released from a reduced due (slice 13) comes off what it paid.
  const perDue = new Map<
    string,
    { paise: number; lines: NonNullable<(typeof p.allocations)[number]['due']>['lines'] }
  >();
  for (const a of p.allocations) {
    used += a.amountPaise;
    if (a.fineId || !a.due || !a.dueId) {
      out.push({ key: 'fine', label: 'Late fines', paise: a.amountPaise });
      continue;
    }
    const x = perDue.get(a.dueId) ?? { paise: 0, lines: a.due.lines };
    x.paise += a.amountPaise;
    perDue.set(a.dueId, x);
  }
  for (const { paise: amount, lines } of perDue.values()) {
    if (!amount) continue;
    // A one-off charge has no head lines.
    if (!lines.length) {
      out.push({ key: 'charge', label: 'One-off charges', paise: amount });
      continue;
    }
    splitInProportion(
      amount,
      lines.map((l) => l.totalPaise),
    ).forEach((paise, i) => {
      if (paise) out.push({ key: `head:${lines[i]!.headId}`, label: lines[i]!.headName, paise });
    });
  }
  if (p.amountPaise > used)
    out.push({ key: 'advance', label: 'Advance (not used yet)', paise: p.amountPaise - used });
  return out;
}
