import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { BookCheck } from 'lucide-react';
import { LIBRARY_BOOKS_PERMISSIONS as P, formatPaise, type LibraryLoan } from '@usms/shared';
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton, cn } from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useCan } from '../../../lib/bootstrap';
import { formatDate } from '../../../lib/format';
import { useLoans } from '../api';
import { LoanRow, lateText } from './DeskPage';
import { LibraryTabs } from './LibraryTabs';

type View = 'out' | 'overdue' | 'returned';

/** Fine or charge of a closed loan: charged on the fee ledger, or waived. */
const moneyNote = (l: LibraryLoan) => {
  const parts: string[] = [];
  if (l.finePaise)
    parts.push(
      `fine ${formatPaise(l.finePaise)}${l.fineWaivedReason ? ' waived' : l.fineCharged ? ' charged' : ''}`,
    );
  if (l.chargePaise)
    parts.push(
      `${formatPaise(l.chargePaise)}${l.chargeWaivedReason ? ' waived' : l.chargeCharged ? ' charged' : ''}`,
    );
  return parts.length ? ` · ${parts.join(' · ')}` : '';
};

/** Books out (due first), overdue, and returned lately (slice 2). */
export default function LoansPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { view?: View; page?: number };
  const view: View = search.view ?? 'out';
  const page = Number(search.page ?? 1) || 1;
  const go = (v: View, p = 1) =>
    void navigate({
      to: '/library-books/loans' as never,
      search: { view: v, ...(p > 1 ? { page: p } : {}) } as never,
      replace: true,
    });
  const q = useLoans(view, page);
  const manage = useCan(P.loanManage);
  const d = q.data;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;
  const views: Array<[View, string]> = [
    ['out', d ? `All out (${d.counts.out})` : 'All out'],
    ['overdue', d ? `Overdue (${d.counts.overdue})` : 'Overdue'],
    ['returned', 'Returned'],
  ];

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-[2rem] font-semibold leading-tight">Library books</h1>
        <p className="text-sm text-muted">Who has which book, and when it is due back.</p>
      </header>
      <LibraryTabs />
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {views.map(([v, label]) => (
          <Button
            key={v}
            size="sm"
            variant={v === view ? 'primary' : 'outline'}
            aria-pressed={v === view}
            onClick={() => go(v)}
          >
            {label}
          </Button>
        ))}
      </div>
      {q.isError ? (
        <Card>
          <ErrorState
            detail={q.error.message}
            requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
            onRetry={() => void q.refetch()}
          />
        </Card>
      ) : !d ? (
        <Skeleton className="h-64" />
      ) : d.data.length ? (
        <Card className="px-5 py-2">
          {view !== 'returned' && manage ? (
            <ul className="divide-y divide-border">
              {d.data.map((l) => (
                <LoanRow key={l.id} l={l} showBorrower />
              ))}
            </ul>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {d.data.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <Link
                      to={`/library-books/${l.book.id}` as string}
                      className="font-medium hover:underline"
                    >
                      {l.book.title}
                    </Link>{' '}
                    <span className="tabular-nums text-muted">· {l.copy.accessionNo}</span>
                    <span className="block text-xs text-muted">
                      {l.borrower.name}
                      {l.borrower.detail ? ` (${l.borrower.detail})` : ''} ·{' '}
                      {l.returnedOn
                        ? `${l.outcome === 'lost' ? 'lost' : l.outcome === 'damaged' ? 'came back damaged' : 'returned'} ${formatDate(l.returnedOn)}${moneyNote(l)}`
                        : `due ${formatDate(l.dueOn)}`}
                    </span>
                  </span>
                  {lateText(l) ? (
                    <Badge tone={l.returnedOn ? 'outline' : 'danger'}>{lateText(l)}</Badge>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {pages > 1 ? (
            <div className="flex items-center justify-between gap-2 border-t border-border py-2 text-sm">
              <span className="text-muted">
                Page {page} of {pages}
              </span>
              <span className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => go(view, page - 1)}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= pages}
                  onClick={() => go(view, page + 1)}
                >
                  Next
                </Button>
              </span>
            </div>
          ) : null}
        </Card>
      ) : (
        <Card>
          <EmptyState
            icon={<BookCheck />}
            title={
              view === 'overdue'
                ? 'Nothing overdue'
                : view === 'out'
                  ? 'No books out'
                  : 'Nothing returned yet'
            }
          >
            <span className={cn(view === 'overdue' && 'text-success')}>
              {view === 'overdue'
                ? 'Every book out is still within its loan period.'
                : 'Books issued at the desk show here.'}
            </span>
          </EmptyState>
        </Card>
      )}
    </div>
  );
}
