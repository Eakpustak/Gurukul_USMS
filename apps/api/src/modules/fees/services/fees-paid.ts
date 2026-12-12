import type { PlatformContext, Tx } from '../../../platform/context.js';
import type { Db } from '../../../platform/db/index.js';
import { reportsRepo } from '../repo/reports.repo.js';
import { byHead } from './by-head.js';

const istStart = (day: string) => new Date(`${day}T00:00:00+05:30`);

/** What a student paid in a period, for a fee certificate (certificates.md §13 (21)). */
export interface FeesPaid {
  receipts: Array<{ receiptNo: string; paidOn: string; amountPaise: number; feePaise: number }>;
  /** By fee head, split as in the collection report (fees.md §13, slice 9). */
  heads: Array<{ headId: string; name: string; paise: number }>;
  finesPaise: number;
  chargesPaise: number;
  advancePaise: number;
  /** Online convenience fees paid on top (not part of the fees). */
  convenienceFeePaise: number;
  /** Receipts' amounts (heads + fines + charges + advance). */
  totalPaise: number;
}

/**
 * Receipts still paid (not cancelled, cheques cleared) received between two IST days inclusive,
 * across every academic year, by fee head; late fines, one-off charges and money not used yet
 * apart.
 */
export async function feesPaid(
  _ctx: PlatformContext,
  db: Db | Tx,
  studentId: string,
  from: string,
  to: string,
): Promise<FeesPaid> {
  const end = new Date(istStart(to).getTime() + 86_400_000);
  const rows = await reportsRepo.paidByStudentBetween(db as Db, studentId, istStart(from), end);
  const heads = new Map<string, { headId: string; name: string; paise: number }>();
  let finesPaise = 0;
  let chargesPaise = 0;
  let advancePaise = 0;
  for (const p of rows)
    for (const h of byHead(p)) {
      if (h.key === 'fine') finesPaise += h.paise;
      else if (h.key === 'charge') chargesPaise += h.paise;
      else if (h.key === 'advance') advancePaise += h.paise;
      else {
        const headId = h.key.slice('head:'.length);
        const x = heads.get(headId) ?? { headId, name: h.label, paise: 0 };
        x.paise += h.paise;
        heads.set(headId, x);
      }
    }
  return {
    receipts: rows.map((p) => ({
      receiptNo: p.receiptNo ?? '—',
      paidOn: new Date(p.paidAt!.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10),
      amountPaise: p.amountPaise,
      feePaise: p.feePaise,
    })),
    heads: [...heads.values()].sort((a, b) => b.paise - a.paise || a.name.localeCompare(b.name)),
    finesPaise,
    chargesPaise,
    advancePaise,
    convenienceFeePaise: rows.reduce((t, p) => t + p.feePaise, 0),
    totalPaise: rows.reduce((t, p) => t + p.amountPaise, 0),
  };
}
