import { useEffect, useState } from 'react';
import { formatPaise, parseRupees, type FeeStudentDues } from '@usms/shared';
import {
  Button,
  Card,
  cn,
  Dialog,
  DialogContent,
  ErrorState,
  Field,
  Input,
  inputClass,
  Skeleton,
  Switch,
  toast,
} from '@usms/ui';
import type { StudentPanelProps } from '../../app/module-kit';
import { ApiError } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { useStudentDues, useWaiveFine } from './api';
import FineCell from './FineCell';

type Due = FeeStudentDues['dues'][number];

/** Student profile: the year's raised fee dues and the ledger balance (fees slice 4). */
export default function StudentFeesPanel({ studentId }: StudentPanelProps) {
  const [yearId, setYearId] = useState<string | undefined>();
  const q = useStudentDues(studentId, yearId);
  const [waiving, setWaiving] = useState<Due | null>(null);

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
            {d.owedTodayPaise !== d.balancePaise && d.owedTodayPaise > 0
              ? ` To pay today, with late fines: ${formatPaise(d.owedTodayPaise)}.`
              : ''}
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
                <th className="h-9 pr-4 text-right font-medium">Owed</th>
                <th className="h-9 text-right font-medium">Late fine</th>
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
                    {x.kind === 'charge' ? <span className="block">One-off charge</span> : null}
                    {x.reducedPaise ? (
                      <span className="block">Reduced by {formatPaise(x.reducedPaise)}</span>
                    ) : null}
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
                  <td className="whitespace-nowrap py-2 pr-4 text-right font-medium tabular">
                    {x.outstandingPaise ? (
                      formatPaise(x.outstandingPaise)
                    ) : (
                      <span className="font-normal text-success">Paid</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap py-2 text-right">
                    <FineCell fine={x.fine} />
                    {d.canWaiveFine &&
                    !x.fine.waivedAll &&
                    (x.fine.status === 'running' ||
                      (x.fine.status === 'charged' && x.fine.outstandingPaise > 0)) ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="mt-1"
                        onClick={() => setWaiving(x)}
                      >
                        Waive
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <WaiveDialog studentId={studentId} due={waiving} onClose={() => setWaiving(null)} />
    </Card>
  );
}

/** Principal: waive all or part of a late fine, with a reason (fees slice 7). */
function WaiveDialog({
  studentId,
  due,
  onClose,
}: {
  studentId: string;
  due: Due | null;
  onClose: () => void;
}) {
  const [all, setAll] = useState(true);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const waive = useWaiveFine();
  useEffect(() => {
    setAll(true);
    setAmount('');
    setReason('');
    setErrors({});
  }, [due]);
  const f = due?.fine;
  const now = f ? (f.status === 'charged' ? f.outstandingPaise : f.paise) : 0;

  const submit = () => {
    if (!due) return;
    const paise = all ? undefined : parseRupees(amount);
    const local: Record<string, string> = {};
    if (!all && !paise) local.amount = 'Enter rupees';
    if (reason.trim().length < 3) local.reason = 'Say why, in a few words';
    if (Object.keys(local).length) return setErrors(local);
    waive.mutate(
      { studentId, dueId: due.id, body: { all, amountPaise: paise ?? undefined, reason } },
      {
        onSuccess: () => {
          toast.success(`Late fine on ${due.installment.name} waived`);
          onClose();
        },
        onError: (err) => setErrors({ form: err.message }),
      },
    );
  };

  return (
    <Dialog open={due !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={due ? `Waive the late fine on ${due.installment.name}?` : 'Waive late fine?'}
        description={
          f?.status === 'running'
            ? `${formatPaise(now)} so far and still running. A waiver of the whole fine also covers what it grows to.`
            : `${formatPaise(now)} still owed on it.`
        }
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Back
            </Button>
            <Button variant="primary" loading={waive.isPending} onClick={submit}>
              Waive
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <label className="flex items-center justify-between gap-4 text-sm">
            <span>The whole fine</span>
            <Switch checked={all} onCheckedChange={setAll} aria-label="Waive the whole fine" />
          </label>
          {!all ? (
            <Field label="Amount to waive (₹)" error={errors.amount}>
              {(p) => (
                <Input
                  {...p}
                  inputMode="decimal"
                  className="text-right tabular"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              )}
            </Field>
          ) : null}
          <Field label="Reason" error={errors.reason}>
            {(p) => (
              <Input
                {...p}
                value={reason}
                maxLength={200}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Field>
          {errors.form ? (
            <p role="alert" className="text-sm text-danger">
              {errors.form}
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
