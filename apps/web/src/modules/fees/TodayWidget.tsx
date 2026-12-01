import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { PAYMENT_MODE_LABEL, formatPaise } from '@usms/shared';
import { Badge, Skeleton } from '@usms/ui';
import { formatDate } from '../../lib/format';
import { useFeeDashboard } from './api';

// Module routes are registered at runtime, so their paths aren't in the router's literal types.
const REPORTS: string = '/fees/reports';
const COLLECT: string = '/fees/collect';
const CONCESSIONS: string = '/fees/concessions';
const CASHBOOK: string = '/fees/cashbook';
const ADJUSTMENTS: string = '/fees/adjustments';
const REFUNDS: string = '/fees/refunds';
const ONLINE: string = '/fees/online';

interface Waiting {
  to: string;
  search?: Record<string, string>;
  text: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Dashboard tile for the principal and accountant: fees today (fees slice 12). */
export default function FeesTodayWidget() {
  const q = useFeeDashboard();
  if (q.isPending)
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        <Skeleton className="h-9 w-1/3" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  if (q.isError) return <p className="text-sm text-muted">Fees didn't load. Try again shortly.</p>;
  const d = q.data;
  if (!d.year) return <p className="text-sm text-muted">No current academic year is set.</p>;

  const a = d.attention;
  const waiting = (
    [
      a.chequesPending
        ? {
            to: COLLECT,
            search: { tab: 'pending' },
            text: `${plural(a.chequesPending, 'cheque')} to clear`,
          }
        : null,
      a.concessionsPending
        ? { to: CONCESSIONS, text: `${plural(a.concessionsPending, 'concession')} to approve` }
        : null,
      a.adjustmentsPending
        ? {
            to: ADJUSTMENTS,
            text: `${plural(a.adjustmentsPending, 'charge or reduction', 'charges or reductions')} to approve`,
          }
        : null,
      a.creditRefundsPending
        ? { to: REFUNDS, text: `${plural(a.creditRefundsPending, 'credit refund')} to approve` }
        : null,
      a.creditRefundsToPay
        ? {
            to: REFUNDS,
            search: { tab: 'approved' },
            text: `${plural(a.creditRefundsToPay, 'credit refund')} to pay`,
          }
        : null,
      a.cashDaysAwaiting
        ? { to: CASHBOOK, text: `${plural(a.cashDaysAwaiting, 'cash difference')} to approve` }
        : null,
      a.refundsFailed ? { to: COLLECT, text: `${plural(a.refundsFailed, 'refund')} failed` } : null,
      a.onlineToCheck
        ? { to: ONLINE, text: `${plural(a.onlineToCheck, 'online payment')} to check` }
        : null,
    ] as Array<Waiting | null>
  ).filter((x): x is Waiting => x !== null);

  return (
    <div className="flex h-full flex-col gap-4">
      <Link
        to={REPORTS}
        className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-[var(--radius-input)] hover:opacity-80"
      >
        <span className="text-3xl font-semibold tabular">{formatPaise(d.collected.netPaise)}</span>
        <span className="text-sm text-muted">
          collected today · {plural(d.collected.count, 'receipt')}
          {d.collected.cancelledCount ? `, ${d.collected.cancelledCount} cancelled` : ''}
        </span>
      </Link>
      {d.collected.byMode.length ? (
        <p className="-mt-2 text-[0.929rem] text-muted">
          {d.collected.byMode
            .map((m) => `${PAYMENT_MODE_LABEL[m.mode]} ${formatPaise(m.paise)}`)
            .join(' · ')}
        </p>
      ) : null}

      <ul className="flex flex-col gap-1.5">
        <li>
          <Link
            to={REPORTS}
            search={{ tab: 'defaulters' } as never}
            className="flex min-h-11 items-center gap-3 rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-sm transition-colors duration-[120ms] hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <span className="min-w-0 flex-1 truncate font-medium">Overdue</span>
            {d.overdue.students ? (
              <>
                <span className="text-[0.929rem] text-muted tabular">
                  {plural(d.overdue.students, 'student')}
                </span>
                <Badge tone="warning">{formatPaise(d.overdue.paise)}</Badge>
              </>
            ) : (
              <Badge tone="success">None</Badge>
            )}
            <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
          </Link>
        </li>
        {d.dueSoon ? (
          <li className="flex min-h-11 items-center gap-3 rounded-[10px] border border-border px-3 py-2 text-sm">
            <span className="min-w-0 flex-1 truncate">
              <span className="font-medium">{d.dueSoon.installment}</span>{' '}
              <span className="text-muted">due {formatDate(d.dueSoon.dueOn)}</span>
            </span>
            <span className="text-[0.929rem] text-muted tabular">
              {plural(d.dueSoon.students, 'student')} · {formatPaise(d.dueSoon.outstandingPaise)}
            </span>
          </li>
        ) : null}
      </ul>

      {waiting.length ? (
        <div className="mt-auto flex flex-wrap gap-x-3 gap-y-1 text-[0.929rem]">
          {waiting.map((w) => (
            <Link key={w.text} to={w.to} search={w.search as never} className="underline">
              {w.text}
            </Link>
          ))}
        </div>
      ) : (
        <p role="status" className="mt-auto text-sm text-success">
          Nothing waiting on you.
        </p>
      )}
    </div>
  );
}
