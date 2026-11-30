import { useState } from 'react';
import { formatPaise } from '@usms/shared';
import { Card, cn, ErrorState, inputClass, Skeleton } from '@usms/ui';
import type { StudentPanelProps } from '../../app/module-kit';
import { ApiError } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { useStudentDues } from './api';

/** Student profile: the year's raised fee dues and the ledger balance (fees slice 4). */
export default function StudentFeesPanel({ studentId }: StudentPanelProps) {
  const [yearId, setYearId] = useState<string | undefined>();
  const q = useStudentDues(studentId, yearId);

  if (q.isLoading) return <Skeleton className="h-40" />;
  if (q.error)
    return (
      <ErrorState
        detail={q.error.message}
        requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  const d = q.data;
  if (!d) return null;

  return (
    <Card className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Fees · {d.year.label}</h2>
          <p className="text-sm text-muted">
            Dues raised so far and what is still owed.
            {d.creditPaise ? ` Credit: ${formatPaise(d.creditPaise)}.` : ''}
            {d.pendingPaise ? ` Waiting to clear: ${formatPaise(d.pendingPaise)}.` : ''}
          </p>
        </div>
        <div className="flex items-end gap-3">
          {d.years.length > 1 ? (
            <select
              aria-label="Academic year"
              value={d.year.id}
              onChange={(e) => setYearId(e.target.value)}
              className={cn(inputClass, 'h-9 min-w-32')}
            >
              {d.years.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.label}
                </option>
              ))}
            </select>
          ) : null}
          <div className="text-right">
            <span className="block text-xs text-muted">Balance</span>
            <span className="text-xl font-semibold tabular">{formatPaise(d.balancePaise)}</span>
          </div>
        </div>
      </div>

      {d.dues.length === 0 ? (
        <p className="text-sm text-muted">No dues raised for {d.year.label} yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Dues raised in {d.year.label}</caption>
            <thead>
              <tr className="border-b border-border text-xs text-muted">
                <th className="h-9 pr-4 font-medium">Installment</th>
                <th className="h-9 pr-4 font-medium">Charges</th>
                <th className="h-9 pr-4 text-right font-medium">Due</th>
                <th className="h-9 text-right font-medium">Owed</th>
              </tr>
            </thead>
            <tbody>
              {d.dues.map((x) => (
                <tr key={x.id} className="border-b border-border/70 align-top last:border-0">
                  <td className="whitespace-nowrap py-2 pr-4">
                    <span className="font-medium">{x.installment.name}</span>
                    <span className="block text-xs text-muted">
                      due {formatDate(x.installment.dueOn)}
                    </span>
                  </td>
                  <td className="py-2 pr-4 text-muted">
                    {x.lines.map((l) => (
                      <span key={l.headId} className="block">
                        {l.name}: {formatPaise(l.amountPaise)}
                        {l.offPaise ? ` − ${formatPaise(l.offPaise)}` : ''}
                        {l.periods > 1 ? ` × ${l.periods}` : ''}
                      </span>
                    ))}
                  </td>
                  <td className="whitespace-nowrap py-2 pr-4 text-right tabular">
                    {formatPaise(x.totalPaise)}
                  </td>
                  <td className="whitespace-nowrap py-2 text-right font-medium tabular">
                    {x.outstandingPaise ? (
                      formatPaise(x.outstandingPaise)
                    ) : (
                      <span className="font-normal text-success">Paid</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
