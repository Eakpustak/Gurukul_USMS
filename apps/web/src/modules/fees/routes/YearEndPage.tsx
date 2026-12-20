import { Link } from '@tanstack/react-router';
import { CalendarClock } from 'lucide-react';
import { useState } from 'react';
import { formatPaise, type CarryPreview } from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Skeleton,
  toast,
  Select,
  TableScroll,
} from '@usms/ui';
import { formatDate } from '../../../lib/format';
import { useCarryForward, useCarryPreview } from '../api';

const INSTALLMENTS: string = '/fees/installments';
const OPENING: string = '/fees/opening-balances';

/**
 * Fees → Year end (slice 14): carry each student's balance into the next academic year. Dues
 * become "Previous year dues" due on the new year's first day (never fined); credit pays the
 * first dues there; the old year closes at zero. Students not in the new year stay behind.
 */
export default function YearEndPage() {
  const [fromYearId, setFrom] = useState<string | undefined>();
  const [toYearId, setTo] = useState<string | undefined>();
  const q = useCarryPreview({ fromYearId, toYearId });
  const run = useCarryForward();
  const [confirming, setConfirming] = useState(false);
  const p = q.data;

  const go = () =>
    p &&
    run.mutate(
      { fromYearId: p.from.id, toYearId: p.to.id },
      {
        onSuccess: (r) => {
          setConfirming(false);
          toast.success(
            r.carried
              ? `Carried ${r.carried} student${r.carried === 1 ? '' : 's'} to ${p.to.label}`
              : 'Nothing left to carry',
            {
              description: `${formatPaise(r.owedPaise)} dues, ${formatPaise(r.creditPaise)} credit${r.skipped ? `; ${r.skipped} not in ${p.to.label} stay behind` : ''}`,
            },
          );
        },
        onError: (err) => toast.error('Not carried', { description: err.message }),
      },
    );

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Year end</h1>
          <p className="text-muted">
            Move each student's balance into the next academic year. What they owe (late fines up to
            today included) becomes “Previous year dues”, due on the new year's first day and never
            fined; advance credit pays their first dues there. The old year closes at zero.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to={OPENING}>Opening balances</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to={INSTALLMENTS}>Installments</Link>
          </Button>
        </div>
      </header>

      {q.isError ? (
        <Card className="p-5">
          <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
        </Card>
      ) : !p ? (
        <Skeleton className="h-64" />
      ) : (
        <>
          <Card className="flex flex-wrap items-end gap-4 p-4">
            <YearSelect label="From" value={p.from.id} years={p.years} onChange={setFrom} />
            <YearSelect label="To" value={p.to.id} years={p.years} onChange={setTo} />
            <div className="flex flex-1 flex-wrap items-center justify-end gap-3">
              <span className="text-sm text-muted">
                {p.totals.ready
                  ? `${p.totals.ready} to carry: ${formatPaise(p.totals.owedPaise)} dues, ${formatPaise(p.totals.creditPaise)} credit`
                  : 'Nothing to carry'}
              </span>
              <Button disabled={!p.totals.ready} onClick={() => setConfirming(true)}>
                Carry to {p.to.label}
              </Button>
            </div>
            {p.carried.count ? (
              <p className="w-full text-sm text-muted">
                Already carried from {p.from.label}: {p.carried.count} student
                {p.carried.count === 1 ? '' : 's'} ({formatPaise(p.carried.owedPaise)} dues,{' '}
                {formatPaise(p.carried.creditPaise)} credit).
              </p>
            ) : null}
          </Card>

          <Card className="p-0">
            {p.rows.length === 0 ? (
              <EmptyState icon={<CalendarClock aria-hidden />} title="Every balance is settled">
                Nobody owes or holds credit in {p.from.label}.
              </EmptyState>
            ) : (
              <Rows p={p} />
            )}
          </Card>

          <Dialog open={confirming} onOpenChange={(o) => (o ? undefined : setConfirming(false))}>
            <DialogContent
              title={`Carry ${p.totals.ready} balance${p.totals.ready === 1 ? '' : 's'} to ${p.to.label}?`}
              description={`${formatPaise(p.totals.owedPaise)} in dues becomes Previous year dues due on ${formatDate(p.to.startDate)}; ${formatPaise(p.totals.creditPaise)} of credit moves across. ${p.from.label} closes at zero for these students. This can't be undone (corrections go through charges & reductions).`}
              footer={
                <>
                  <Button variant="ghost" onClick={() => setConfirming(false)}>
                    Back
                  </Button>
                  <Button loading={run.isPending} onClick={go}>
                    Carry forward
                  </Button>
                </>
              }
            >
              {p.rows.some((r) => r.pendingPaise) ? (
                <p className="text-sm text-warning">
                  Some cheques or transfers in {p.from.label} are still waiting to clear. When they
                  clear, run this again to carry the money they add.
                </p>
              ) : null}
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}

function YearSelect({
  label,
  value,
  years,
  onChange,
}: {
  label: string;
  value: string;
  years: CarryPreview['years'];
  onChange: (id: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-muted">{label}</span>
      <Select value={value} onChange={(e) => onChange(e.target.value)} className="h-9 min-w-36">
        {years.map((y) => (
          <option key={y.id} value={y.id}>
            {y.label}
          </option>
        ))}
      </Select>
    </label>
  );
}

function Rows({ p }: { p: CarryPreview }) {
  return (
    <TableScroll>
      <table className="table-cards w-full text-left text-sm">
        <thead>
          <tr className="border-b border-border text-xs text-muted">
            <th className="h-10 px-4 font-medium">Student</th>
            <th className="h-10 px-4 text-right font-medium">Owes</th>
            <th className="h-10 px-4 text-right font-medium">Credit</th>
            <th className="h-10 px-4 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {p.rows.map((r) => (
            <tr key={r.studentId} className="border-b border-border/70 last:border-0">
              <td className="h-12 px-4">
                <span className="font-medium">{r.name}</span>
                <span className="block text-xs text-muted">
                  {r.admissionNo}
                  {r.classLabel ? ` · ${r.classLabel}` : ''}
                </span>
              </td>
              <td data-label="Owes" className="px-4 text-right tabular">
                {r.owedPaise ? formatPaise(r.owedPaise) : '—'}
              </td>
              <td data-label="Credit" className="px-4 text-right tabular">
                {r.creditPaise ? formatPaise(r.creditPaise) : '—'}
                {r.pendingPaise ? (
                  <span className="block text-xs text-muted">
                    {formatPaise(r.pendingPaise)} waiting to clear
                  </span>
                ) : null}
              </td>
              <td data-label="Status" className="px-4">
                {r.status === 'ready' ? (
                  <Badge tone="success">Ready</Badge>
                ) : (
                  <Badge tone="outline">Not in {p.to.label}: stays</Badge>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}
