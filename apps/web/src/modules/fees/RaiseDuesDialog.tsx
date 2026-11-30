import { useMemo, useState } from 'react';
import {
  DUE_SKIP_LABEL,
  DUE_SKIP_REASONS,
  formatPaise,
  type DueSkipReason,
  type FeeInstallment,
} from '@usms/shared';
import { Button, Dialog, DialogContent, ErrorState, Skeleton, toast } from '@usms/ui';
import { ApiError } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { useRaiseDues, useRaisePreview } from './api';

const SHOWN = 6;

/** Preview and raise one installment's dues (fees slice 4). */
export default function RaiseDuesDialog({
  installment,
  onClose,
}: {
  installment: FeeInstallment | null;
  onClose: () => void;
}) {
  const q = useRaisePreview(installment?.id);
  const raise = useRaiseDues();
  const [allShown, setAllShown] = useState(false);
  const p = q.data;

  const skippedBy = useMemo(() => {
    const m = new Map<DueSkipReason, string[]>();
    for (const s of p?.skipped ?? []) m.set(s.reason, [...(m.get(s.reason) ?? []), s.name]);
    return m;
  }, [p]);

  const go = () =>
    installment &&
    raise.mutate(installment.id, {
      onSuccess: (r) => {
        toast.success(
          r.raised
            ? `${installment.name}: dues raised for ${r.raised} student${r.raised === 1 ? '' : 's'}`
            : `${installment.name}: nobody new to raise`,
          r.raised ? { description: `${formatPaise(r.totalPaise)} in all` } : undefined,
        );
        onClose();
      },
      onError: (err) => toast.error("Dues weren't raised", { description: err.message }),
    });

  const rows = p ? (allShown ? p.toRaise : p.toRaise.slice(0, SHOWN)) : [];

  return (
    <Dialog
      open={installment !== null}
      onOpenChange={(o) => {
        if (!o) {
          setAllShown(false);
          onClose();
        }
      }}
    >
      <DialogContent
        variant="sheet"
        title={installment ? `Raise dues · ${installment.name}` : 'Raise dues'}
      >
        {q.isLoading ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-16" />
            <Skeleton className="h-40" />
          </div>
        ) : q.error ? (
          <ErrorState
            detail={q.error.message}
            requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
            onRetry={() => void q.refetch()}
          />
        ) : p ? (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted">
              Due {formatDate(p.installment.dueOn)}. Each student's dues are fixed when raised:
              later changes to fees or concessions don't rewrite them.
              {p.raisedCount
                ? ` Already raised for ${p.raisedCount} (${formatPaise(p.raisedPaise)}).`
                : ''}
            </p>

            {p.blockedBy.length ? (
              <p
                role="alert"
                className="rounded-[var(--radius-input)] border border-warning/30 bg-warning/10 p-3 text-sm"
              >
                Place every charge in the installment plan first:{' '}
                <strong>{p.blockedBy.map((h) => h.name).join(', ')}</strong>{' '}
                {p.blockedBy.length === 1 ? "doesn't" : "don't"} add up yet.
              </p>
            ) : null}

            <div className="flex items-baseline justify-between border-b border-border pb-3">
              <span className="text-sm text-muted">
                {p.toRaise.length} student{p.toRaise.length === 1 ? '' : 's'} to charge now
              </span>
              <span className="text-lg font-semibold tabular">{formatPaise(p.totalPaise)}</span>
            </div>

            {p.toRaise.length ? (
              <ul
                className="flex flex-col divide-y divide-border/70"
                aria-label="Students to charge"
              >
                {rows.map((d) => (
                  <li key={d.studentId} className="flex items-start justify-between gap-3 py-2">
                    <span className="flex min-w-0 flex-col">
                      <span className="text-sm font-medium">{d.name}</span>
                      <span className="text-xs text-muted">
                        {d.classLabel} ·{' '}
                        {d.lines
                          .map(
                            (l) =>
                              `${l.name}${l.periods > 1 ? ` ×${l.periods}` : ''}${l.offPaise ? ' (concession)' : ''}`,
                          )
                          .join(', ')}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm tabular">{formatPaise(d.totalPaise)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Nobody to charge now.</p>
            )}
            {p.toRaise.length > SHOWN ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="self-start"
                onClick={() => setAllShown((v) => !v)}
              >
                {allShown ? 'Show fewer' : `Show all ${p.toRaise.length}`}
              </Button>
            ) : null}

            {p.skipped.length ? (
              <div className="flex flex-col gap-1.5 rounded-[var(--radius-input)] border border-border p-3">
                <span className="text-sm font-medium">Not charged now</span>
                {DUE_SKIP_REASONS.filter((r) => skippedBy.has(r)).map((r) => {
                  const names = skippedBy.get(r)!;
                  return (
                    <p key={r} className="text-sm text-muted">
                      {DUE_SKIP_LABEL[r]} ({names.length}): {names.slice(0, 5).join(', ')}
                      {names.length > 5 ? ` and ${names.length - 5} more` : ''}
                    </p>
                  );
                })}
              </div>
            ) : null}

            <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                loading={raise.isPending}
                disabled={p.blockedBy.length > 0 || p.toRaise.length === 0}
                onClick={go}
              >
                Raise dues for {p.toRaise.length}
              </Button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
