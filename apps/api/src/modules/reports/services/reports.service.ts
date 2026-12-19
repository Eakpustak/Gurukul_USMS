import {
  REPORT_MAX_MONTHS,
  type IncomeExpense,
  type IncomeExpenseMonth,
  type SavedReport,
  type SavedReportInput,
} from '@usms/shared';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { countedExpenses } from '../../expenses/index.js';
import { feeMoneyByDay } from '../../fees/index.js';
import { payrollCosts } from '../../payroll/index.js';
import { reportsRepo as repo } from '../repo/reports.repo.js';

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

/** Months `from`..`to` (YYYY-MM, inclusive). */
function monthsBetween(from: string, to: string) {
  const out: string[] = [];
  const d = new Date(`${from}-01T00:00:00Z`);
  for (let m = from; m <= to;) {
    out.push(m);
    d.setUTCMonth(d.getUTCMonth() + 1);
    m = d.toISOString().slice(0, 7);
  }
  return out;
}
const lastDay = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y!, mo!, 0)).toISOString().slice(0, 10);
};
const empty = (): Omit<IncomeExpenseMonth, 'month'> => ({
  income: { feesPaise: 0, cancelledPaise: 0, netPaise: 0 },
  expense: {
    byCategory: [],
    expensesPaise: 0,
    salariesPaise: 0,
    employerPaise: 0,
    feeRefundsPaise: 0,
    totalPaise: 0,
  },
  netPaise: 0,
});

/**
 * Income vs expense on a cash basis by month (reports.md §13): fee money received on its receipt
 * day less cancellations on theirs; counted expenses on their date, approved payroll (net pay +
 * the school's PF / ESI) in its month, and fee credit refunds on the day they were paid.
 */
export function reportsService(ctx: PlatformContext) {
  const db = ctx.db;
  const on = (k: string) => ctx.registry.isEnabled(k);

  return {
    async incomeExpense(from: string, to: string): Promise<IncomeExpense> {
      const months = monthsBetween(from, to);
      if (months.length > REPORT_MAX_MONTHS)
        throw invalid('to', `Up to ${REPORT_MAX_MONTHS} months at a time`);
      const sources = { fees: on('fees'), expenses: on('expenses'), payroll: on('payroll') };
      const start = `${from}-01`;
      const end = lastDay(to);
      const [fees, spent, pay] = await Promise.all([
        sources.fees ? feeMoneyByDay(db, start, end) : [],
        sources.expenses ? countedExpenses(db, start, end) : [],
        sources.payroll ? payrollCosts(db, from, to) : [],
      ]);
      const rows = new Map(months.map((m) => [m, { month: m, ...empty() }]));
      const cats = new Map<string, Map<string, number>>();
      for (const d of fees) {
        const r = rows.get(d.day.slice(0, 7));
        if (!r) continue;
        r.income.feesPaise += d.receivedPaise;
        r.income.cancelledPaise += d.cancelledPaise;
        r.expense.feeRefundsPaise += d.refundedPaise;
      }
      for (const e of spent) {
        const m = e.spentOn.slice(0, 7);
        const r = rows.get(m);
        if (!r) continue;
        r.expense.expensesPaise += e.amountPaise;
        const c = cats.get(m) ?? new Map<string, number>();
        c.set(e.category, (c.get(e.category) ?? 0) + e.amountPaise);
        cats.set(m, c);
      }
      for (const p of pay) {
        const r = rows.get(p.month);
        if (!r) continue;
        r.expense.salariesPaise += p.netPaise;
        r.expense.employerPaise += p.employerPaise;
      }
      const byName = (m: Map<string, number>) =>
        [...m.entries()]
          .map(([name, paise]) => ({ name, paise }))
          .sort((a, b) => b.paise - a.paise || a.name.localeCompare(b.name));
      const totals = empty();
      const allCats = new Map<string, number>();
      for (const r of rows.values()) {
        r.income.netPaise = r.income.feesPaise - r.income.cancelledPaise;
        r.expense.byCategory = byName(cats.get(r.month) ?? new Map());
        r.expense.totalPaise =
          r.expense.expensesPaise +
          r.expense.salariesPaise +
          r.expense.employerPaise +
          r.expense.feeRefundsPaise;
        r.netPaise = r.income.netPaise - r.expense.totalPaise;
        for (const k of ['feesPaise', 'cancelledPaise', 'netPaise'] as const)
          totals.income[k] += r.income[k];
        for (const k of [
          'expensesPaise',
          'salariesPaise',
          'employerPaise',
          'feeRefundsPaise',
          'totalPaise',
        ] as const)
          totals.expense[k] += r.expense[k];
        totals.netPaise += r.netPaise;
        for (const c of r.expense.byCategory)
          allCats.set(c.name, (allCats.get(c.name) ?? 0) + c.paise);
      }
      totals.expense.byCategory = byName(allCats);
      return { from, to, sources, months: [...rows.values()], totals };
    },

    async incomeExpenseCsv(from: string, to: string) {
      const r = await this.incomeExpense(from, to);
      const rupees = (p: number) => (p / 100).toFixed(2);
      const head = [
        'Month',
        'Fees received',
        'Fees cancelled',
        'Income',
        'Expenses',
        'Salaries (net)',
        'School PF / ESI',
        'Fee refunds',
        'Total expense',
        'Surplus',
      ];
      const line = (label: string, m: Omit<IncomeExpenseMonth, 'month'>) =>
        [
          label,
          rupees(m.income.feesPaise),
          rupees(m.income.cancelledPaise),
          rupees(m.income.netPaise),
          rupees(m.expense.expensesPaise),
          rupees(m.expense.salariesPaise),
          rupees(m.expense.employerPaise),
          rupees(m.expense.feeRefundsPaise),
          rupees(m.expense.totalPaise),
          rupees(m.netPaise),
        ].join(',');
      return {
        csv:
          [head.join(','), ...r.months.map((m) => line(m.month, m)), line('Total', r.totals)].join(
            '\r\n',
          ) + '\r\n',
        fileName: `income-expense-${from}-to-${to}.csv`,
      };
    },

    async saved(who: Principal): Promise<{ data: SavedReport[] }> {
      const rows = await repo.saved(db, who.userId);
      return {
        data: rows.map((r) => ({
          id: r.id,
          name: r.name,
          kind: r.kind as SavedReport['kind'],
          filters: r.filters as SavedReport['filters'],
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },

    async save(who: Principal, b: SavedReportInput, meta: AuditRequestMeta) {
      const name = b.name.trim();
      if (await repo.byName(db, who.userId, name))
        throw invalid('name', 'You have one by that name');
      const row = await db.$transaction(async (tx) => {
        const r = await repo.create(tx, {
          userId: who.userId,
          name,
          kind: b.kind,
          filters: { from: b.filters.from, to: b.filters.to },
        });
        await ctx.audit.record(tx, meta, {
          action: 'reports.saved.create',
          entity: 'rep_saved',
          entityId: r.id,
          after: { name, kind: b.kind, filters: b.filters },
        });
        return r;
      });
      return { id: row.id };
    },

    async remove(who: Principal, id: string, meta: AuditRequestMeta) {
      const r = await repo.find(db, id);
      // Someone else's saved report is as good as not there.
      if (!r || r.userId !== who.userId) throw errors.notFound('Saved report');
      await db.$transaction(async (tx) => {
        await repo.remove(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'reports.saved.delete',
          entity: 'rep_saved',
          entityId: id,
          before: { name: r.name, kind: r.kind },
        });
      });
      return { ok: true as const };
    },
  };
}
