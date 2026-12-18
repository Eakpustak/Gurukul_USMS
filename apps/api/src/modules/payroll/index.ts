// Public API of payroll — the ONLY file other modules may import (MODULES.md §5).
import type { Db } from '../../platform/db/index.js';
import { payrollRepo as repo } from './repo/payroll.repo.js';
import { lineViews } from './services/payroll.service.js';

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/**
 * A staff member's salaries, oldest first, with gross pay a month (service book increments,
 * service-book.md §13): each from its month, with the note the accountant wrote.
 */
export async function salaryChanges(db: Db, staffId: string) {
  const rows = await repo.history(db, staffId);
  return rows
    .map((r) => ({
      fromMonth: ymd(r.fromMonth).slice(0, 7),
      grossPaise: lineViews(r.lines).grossPaise,
      note: r.note,
    }))
    .sort((a, b) => a.fromMonth.localeCompare(b.fromMonth));
}

/**
 * Salary cost per month of approved (or paid) payroll runs between two months `YYYY-MM`
 * (income vs expense, cash basis): net pay to staff plus the school's own PF and ESI share.
 */
export async function payrollCosts(db: Db, fromMonth: string, toMonth: string) {
  const runs = await repo.approvedRunsBetween(
    db,
    new Date(`${fromMonth}-01T00:00:00Z`),
    new Date(`${toMonth}-01T00:00:00Z`),
  );
  return runs.map((r) => ({
    month: ymd(r.month).slice(0, 7),
    staff: r.lines.length,
    netPaise: r.lines.reduce((n, l) => n + l.netPaise, 0),
    employerPaise: r.lines.reduce((n, l) => n + l.pfEmployerPaise + l.esiEmployerPaise, 0),
  }));
}
