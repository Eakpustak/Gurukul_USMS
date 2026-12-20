import { Bookmark, ChartColumn, FileDown, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { formatPaise, todayIst, type IncomeExpense, type IncomeExpenseMonth } from '@usms/shared';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
  cn,
  toast,
  PageHeader,
  Select,
  TableScroll,
} from '@usms/ui';
import { downloadFile } from '../../../lib/documents';
import { useIncomeExpense, useSavedActions, useSavedReports } from '../api';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
/** The financial year (April–March) a month falls in, by its starting year. */
const fyOf = (m: string) => Number(m.slice(0, 4)) - (Number(m.slice(5, 7)) < 4 ? 1 : 0);
const fyRange = (y: number) => ({ from: `${y}-04`, to: `${y + 1}-03` });
const fyLabel = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;

type View = { kind: 'month'; month: string } | { kind: 'year'; fy: number };
const rangeOf = (v: View) => (v.kind === 'month' ? { from: v.month, to: v.month } : fyRange(v.fy));
const viewOf = (from: string, to: string): View =>
  from === to ? { kind: 'month', month: from } : { kind: 'year', fy: fyOf(from) };

/** Income vs expense on a cash basis, by month or financial year, with saved reports. */
export default function IncomeExpensePage() {
  const now = todayIst().slice(0, 7);
  const [view, setView] = useState<View>({ kind: 'year', fy: fyOf(now) });
  const { from, to } = rangeOf(view);
  const r = useIncomeExpense(from, to);
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Income vs expense"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="View"
              className="w-36"
              value={view.kind}
              onChange={(e) =>
                setView(
                  e.target.value === 'month'
                    ? { kind: 'month', month: now }
                    : { kind: 'year', fy: fyOf(now) },
                )
              }
            >
              <option value="year">Year</option>
              <option value="month">Month</option>
            </Select>
            {view.kind === 'month' ? (
              <Input
                type="month"
                aria-label="Month"
                className="w-44 touch:w-52"
                value={view.month}
                onChange={(e) =>
                  e.target.value && setView({ kind: 'month', month: e.target.value })
                }
              />
            ) : (
              <Select
                aria-label="Financial year"
                className="w-36"
                value={view.fy}
                onChange={(e) => setView({ kind: 'year', fy: Number(e.target.value) })}
              >
                {[0, 1, 2, 3, 4].map((n) => {
                  const y = fyOf(now) - n;
                  return (
                    <option key={y} value={y}>
                      FY {fyLabel(y)}
                    </option>
                  );
                })}
              </Select>
            )}
            <Button
              variant="outline"
              onClick={() =>
                void downloadFile(
                  `/reports/income-expense.csv?from=${from}&to=${to}`,
                  `income-expense-${from}-to-${to}.csv`,
                ).catch((e: Error) => toast.error(e.message))
              }
            >
              <FileDown aria-hidden /> CSV
            </Button>
          </div>
        }
      >
        Cash basis: fee money on the day it was received (cancellations on their day), expenses on
        their date, salaries of approved payroll in their month.
      </PageHeader>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="flex min-w-0 flex-col gap-4">
          {r.isError ? (
            <ErrorState detail={r.error.message} onRetry={() => void r.refetch()} />
          ) : !r.data ? (
            <Skeleton className="h-72" aria-busy />
          ) : !r.data.sources.fees && !r.data.sources.expenses && !r.data.sources.payroll ? (
            <EmptyState icon={<ChartColumn aria-hidden />} title="Nothing to report">
              Turn on Fees, Expenses or Payroll in Modules.
            </EmptyState>
          ) : (
            <Report data={r.data} single={view.kind === 'month'} />
          )}
        </div>
        <Saved
          from={from}
          to={to}
          suggested={view.kind === 'month' ? monthName(from) : `FY ${fyLabel(fyOf(from))}`}
          onOpen={(f, t) => setView(viewOf(f, t))}
        />
      </div>
    </div>
  );
}

function Summary({ m }: { m: Omit<IncomeExpenseMonth, 'month'> }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {(
        [
          ['Income', m.income.netPaise, ''],
          ['Expense', m.expense.totalPaise, ''],
          [
            m.netPaise >= 0 ? 'Surplus' : 'Shortfall',
            m.netPaise,
            m.netPaise >= 0 ? 'text-success' : 'text-danger',
          ],
        ] as const
      ).map(([label, p, tone]) => (
        <Card key={label} className="p-4">
          <div className="text-sm text-muted">{label}</div>
          <div className={cn('text-2xl font-semibold tabular-nums', tone)}>
            {formatPaise(Math.abs(p))}
          </div>
        </Card>
      ))}
    </div>
  );
}

function Report({ data, single }: { data: IncomeExpense; single: boolean }) {
  const t = data.totals;
  const missing = (['fees', 'expenses', 'payroll'] as const).filter((k) => !data.sources[k]);
  return (
    <>
      <Summary m={t} />
      {missing.length ? (
        <p className="text-sm text-muted">
          Not included (module off):{' '}
          {missing.map((k) => k[0]!.toUpperCase() + k.slice(1)).join(', ')}.
        </p>
      ) : null}
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Income</h2>
          <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
            <dt className="text-muted">Fees received</dt>
            <dd className="text-right tabular-nums">{formatPaise(t.income.feesPaise)}</dd>
            <dt className="text-muted">Less receipts cancelled</dt>
            <dd className="text-right tabular-nums">− {formatPaise(t.income.cancelledPaise)}</dd>
            <dt className="font-medium">Income</dt>
            <dd className="text-right font-medium tabular-nums">
              {formatPaise(t.income.netPaise)}
            </dd>
          </dl>
        </Card>
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Expense</h2>
          <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
            {t.expense.byCategory.map((c) => (
              <div key={c.name} className="contents">
                <dt className="text-muted">{c.name}</dt>
                <dd className="text-right tabular-nums">{formatPaise(c.paise)}</dd>
              </div>
            ))}
            <dt className="text-muted">Salaries (net pay)</dt>
            <dd className="text-right tabular-nums">{formatPaise(t.expense.salariesPaise)}</dd>
            <dt className="text-muted">School’s PF / ESI</dt>
            <dd className="text-right tabular-nums">{formatPaise(t.expense.employerPaise)}</dd>
            {t.expense.feeRefundsPaise ? (
              <>
                <dt className="text-muted">Fee credit refunds</dt>
                <dd className="text-right tabular-nums">
                  {formatPaise(t.expense.feeRefundsPaise)}
                </dd>
              </>
            ) : null}
            <dt className="font-medium">Expense</dt>
            <dd className="text-right font-medium tabular-nums">
              {formatPaise(t.expense.totalPaise)}
            </dd>
          </dl>
        </Card>
      </div>
      {!single ? (
        <Card className="overflow-hidden p-0">
          <TableScroll>
            <table className="w-full text-sm">
              <thead className="text-left text-muted">
                <tr className="border-b border-border">
                  <th className="px-4 py-2 font-medium">Month</th>
                  <th className="px-4 py-2 text-right font-medium">Income</th>
                  <th className="px-4 py-2 text-right font-medium">Expenses</th>
                  <th className="px-4 py-2 text-right font-medium">Salaries + PF / ESI</th>
                  <th className="px-4 py-2 text-right font-medium">Surplus</th>
                </tr>
              </thead>
              <tbody>
                {data.months.map((m) => (
                  <tr key={m.month} className="border-b border-border/70 last:border-0">
                    <td className="px-4 py-2">{monthName(m.month)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {formatPaise(m.income.netPaise)}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {formatPaise(m.expense.expensesPaise + m.expense.feeRefundsPaise)}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {formatPaise(m.expense.salariesPaise + m.expense.employerPaise)}
                    </td>
                    <td
                      className={cn(
                        'px-4 py-2 text-right font-medium tabular-nums',
                        m.netPaise < 0 && 'text-danger',
                      )}
                    >
                      {m.netPaise < 0 ? '− ' : ''}
                      {formatPaise(Math.abs(m.netPaise))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </Card>
      ) : null}
    </>
  );
}

function Saved({
  from,
  to,
  suggested,
  onOpen,
}: {
  from: string;
  to: string;
  suggested: string;
  onOpen: (from: string, to: string) => void;
}) {
  const saved = useSavedReports();
  const { save, remove } = useSavedActions();
  const [name, setName] = useState('');
  return (
    <Card className="flex h-fit flex-col gap-3 p-4">
      <h2 className="font-semibold">Saved reports</h2>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(
            { name: (name || suggested).trim(), kind: 'income-expense', filters: { from, to } },
            {
              onSuccess: () => {
                setName('');
                toast.success('Saved');
              },
              onError: (x) => toast.error(x.message),
            },
          );
        }}
      >
        <Input
          aria-label="Name"
          placeholder={suggested}
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button
          type="submit"
          variant="outline"
          aria-label="Save this report"
          loading={save.isPending}
        >
          <Bookmark aria-hidden />
        </Button>
      </form>
      {!saved.data?.data.length ? (
        <p className="text-sm text-muted">Save a view to open it again later.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {saved.data.data.map((s) => (
            <li key={s.id} className="flex items-center gap-1">
              <button
                type="button"
                className="flex-1 truncate rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-2"
                onClick={() => onOpen(s.filters.from, s.filters.to)}
              >
                {s.name}
              </button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Remove ${s.name}`}
                onClick={() => remove.mutate(s.id)}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
