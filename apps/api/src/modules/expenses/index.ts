// Public API of expenses — the ONLY file other modules may import (MODULES.md §5).
import type { Db } from '../../platform/db/index.js';
import { expensesRepo } from './repo/expenses.repo.js';

/** Counted expenses dated `from`..`to` (YYYY-MM-DD, inclusive), for income vs expense (reports). */
export async function countedExpenses(db: Db, from: string, to: string) {
  const rows = await expensesRepo.counted(
    db,
    new Date(`${from}T00:00:00Z`),
    new Date(`${to}T00:00:00Z`),
  );
  return rows.map((r) => ({
    spentOn: r.spentOn.toISOString().slice(0, 10),
    category: r.category.name,
    amountPaise: r.amountPaise,
  }));
}
