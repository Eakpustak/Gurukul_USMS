import { t } from '../../lib/i18n';
import { BookCopy } from 'lucide-react';
import { formatPaise } from '@usms/shared';
import { Badge, Card, ErrorState, Skeleton } from '@usms/ui';
import type { ChildCardProps } from '../../app/module-kit';
import { formatDate } from '../../lib/format';
import { useChildBooks } from './api';

/** Parent home card: the child's library books out, due dates and late fines (slice 5). */
export default function ChildBooksCard({ studentId, firstName }: ChildCardProps) {
  const q = useChildBooks(studentId);
  if (q.isError)
    return (
      <Card className="p-5">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  if (!q.data) return <Skeleton className="h-32" aria-busy />;
  const { out, recent } = q.data;
  if (!out.length && !recent.length) return null;
  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="flex items-center gap-2 text-sm font-medium text-muted">
        <BookCopy className="size-4" aria-hidden /> {t('Library books')}
      </h2>
      {out.length ? (
        <ul className="flex flex-col divide-y divide-border">
          {out.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block truncate">{b.title}</span>
                <span className="text-xs text-muted">
                  {t('Return by {date}', { date: formatDate(b.dueOn) })}
                  {b.finePaise
                    ? ` · ${t('late fine so far {amount}', { amount: formatPaise(b.finePaise) })}`
                    : ''}
                </span>
              </span>
              {b.daysLate ? (
                <Badge tone="danger">
                  {b.daysLate === 1 ? t('1 day late') : t('{n} days late', { n: b.daysLate })}
                </Badge>
              ) : (
                <Badge tone="outline">{t('Borrowed')}</Badge>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">
          {t('{name} has no library books out.', { name: firstName })}
        </p>
      )}
      {recent.length ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">{t('Returned recently')}</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {recent.map((b) => (
              <li key={b.id} className="flex justify-between gap-3">
                <span className="truncate">{b.title}</span>
                <span className="shrink-0 text-xs text-muted">
                  {b.outcome === 'lost'
                    ? t('Lost')
                    : b.outcome === 'damaged'
                      ? t('Damaged')
                      : t('Back')}{' '}
                  {formatDate(b.returnedOn!)}
                  {b.finePaise
                    ? ` · ${t('fine {amount}', { amount: formatPaise(b.finePaise) })}`
                    : ''}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Card>
  );
}
