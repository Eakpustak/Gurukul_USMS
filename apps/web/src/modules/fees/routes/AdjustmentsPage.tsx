import { Link } from '@tanstack/react-router';
import { Scale } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  ADJUSTMENT_STATUS_LABEL,
  formatPaise,
  parseRupees,
  todayIst,
  type AdjustmentStatus,
  type FeeAdjustment,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  cn,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Input,
  inputClass,
  Skeleton,
  toast,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { formatDate, formatIst } from '../../../lib/format';
import {
  useAdjustments,
  useAskAdjustment,
  useCancelAdjustment,
  useDecideAdjustment,
  useStudentDues,
} from '../api';
import StudentPicker, { type PickedStudent } from '../StudentPicker';

const CONCESSIONS: string = '/fees/concessions';
const COLLECT: string = '/fees/collect';
const REFUNDS: string = '/fees/refunds';

const TONE: Record<AdjustmentStatus, 'warning' | 'success' | 'danger' | 'outline'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'outline',
};

type Tab = 'pending' | 'all';

/**
 * Fees → Charges & reductions (slice 13): one-off charges with their own due date and
 * reductions of raised dues. The accountant asks; the principal approves (not their own).
 */
export default function AdjustmentsPage() {
  const [tab, setTab] = useState<Tab>('pending');
  const q = useAdjustments(tab === 'pending' ? { status: 'pending' } : {});
  const [asking, setAsking] = useState<'charge' | 'reduce' | null>(null);
  const l = q.data;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Charges &amp; reductions</h1>
          <p className="text-muted">
            A one-off charge (lost ID card, trip) has its own due date and is never fined. A
            reduction takes money off a raised due; if it was already paid, the extra becomes
            advance credit for the next dues. The principal approves each one.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to={CONCESSIONS}>Concessions</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to={COLLECT}>Fee counter</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to={REFUNDS}>Credit refunds</Link>
          </Button>
          {l?.canWrite ? (
            <>
              <Button size="sm" variant="outline" onClick={() => setAsking('reduce')}>
                Reduce a due
              </Button>
              <Button size="sm" onClick={() => setAsking('charge')}>
                Add a charge
              </Button>
            </>
          ) : null}
        </div>
      </header>

      <div role="tablist" aria-label="Show" className="flex flex-wrap gap-1.5">
        {(
          [
            ['pending', `Waiting${l?.pendingCount ? ` (${l.pendingCount})` : ''}`],
            ['all', 'All'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn(
              'h-9 rounded-full border px-4 text-sm',
              tab === key ? 'border-accent bg-accent/10 font-medium' : 'border-border text-muted',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <Card className="p-0">
        {q.isError ? (
          <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
        ) : !l ? (
          <Skeleton className="m-4 h-32" />
        ) : l.data.length === 0 ? (
          <EmptyState
            icon={<Scale aria-hidden />}
            title={tab === 'pending' ? 'Nothing waiting' : 'None yet'}
          >
            {l.canWrite ? 'Add a charge or reduce a due to get started.' : null}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted">
                  <th className="h-10 px-4 font-medium">Student</th>
                  <th className="h-10 px-4 font-medium">What</th>
                  <th className="h-10 px-4 text-right font-medium">Amount</th>
                  <th className="h-10 px-4 font-medium">Status</th>
                  <th className="h-10 px-4">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {l.data.map((a) => (
                  <Row key={a.id} a={a} canApprove={l.canApprove} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <AskDialog kind={asking} onClose={() => setAsking(null)} />
    </div>
  );
}

function Row({ a, canApprove }: { a: FeeAdjustment; canApprove: boolean }) {
  const { user } = useAuth();
  const decide = useDecideAdjustment();
  const cancel = useCancelAdjustment();
  const mine = a.requestedById === user?.id;
  const act = (decision: 'approve' | 'reject') =>
    decide.mutate(
      { id: a.id, body: { decision } },
      {
        onSuccess: () => toast.success(decision === 'approve' ? 'Approved' : 'Declined'),
        onError: (err) => toast.error('Not saved', { description: err.message }),
      },
    );
  return (
    <tr className="border-b border-border/70 align-top last:border-0">
      <td className="px-4 py-3">
        <span className="font-medium">{a.student.name}</span>
        <span className="block text-xs text-muted">
          {a.student.admissionNo}
          {a.student.classLabel ? ` · ${a.student.classLabel}` : ''}
        </span>
      </td>
      <td className="px-4 py-3">
        {a.kind === 'charge' ? (
          <>
            <span className="font-medium">{a.name}</span>{' '}
            <span className="text-muted">charge, due {formatDate(a.dueOn)}</span>
          </>
        ) : (
          <>
            <span className="text-muted">Take off</span>{' '}
            <span className="font-medium">{a.name}</span>
          </>
        )}
        <span className="block text-xs text-muted">
          “{a.reason}” · {a.requestedBy ?? 'Someone'}, {formatIst(a.createdAt)}
        </span>
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular">
        {a.kind === 'reduce' ? '−' : ''}
        {formatPaise(a.amountPaise)}
      </td>
      <td className="px-4 py-3">
        <Badge tone={TONE[a.status]}>{ADJUSTMENT_STATUS_LABEL[a.status]}</Badge>
        {a.decidedBy ? (
          <span className="block text-xs text-muted">
            {a.decidedBy}
            {a.decisionNote ? `: “${a.decisionNote}”` : ''}
          </span>
        ) : null}
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-right">
        {a.status === 'pending' && canApprove && !mine ? (
          <span className="inline-flex gap-1">
            <Button size="sm" loading={decide.isPending} onClick={() => act('approve')}>
              Approve
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={decide.isPending}
              onClick={() => act('reject')}
            >
              Decline
            </Button>
          </span>
        ) : null}
        {a.status === 'pending' && (mine || canApprove) ? (
          <Button
            size="sm"
            variant="ghost"
            loading={cancel.isPending}
            onClick={() =>
              cancel.mutate(a.id, {
                onSuccess: () => toast.success('Withdrawn'),
                onError: (err) => toast.error('Not withdrawn', { description: err.message }),
              })
            }
          >
            Withdraw
          </Button>
        ) : null}
      </td>
    </tr>
  );
}

function AskDialog({ kind, onClose }: { kind: 'charge' | 'reduce' | null; onClose: () => void }) {
  const [student, setStudent] = useState<PickedStudent | null>(null);
  const [name, setName] = useState('');
  const [dueOn, setDueOn] = useState(todayIst());
  const [dueId, setDueId] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const ask = useAskAdjustment();
  const dues = useStudentDues(student?.id ?? '', undefined);
  const owed = (dues.data?.dues ?? []).filter((d) => d.totalPaise - d.reducedPaise > 0);

  useEffect(() => {
    if (!kind) return;
    setStudent(null);
    setName('');
    setDueOn(todayIst());
    setDueId('');
    setAmount('');
    setReason('');
    setErrors({});
  }, [kind]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    const amountPaise = parseRupees(amount);
    if (!student) local.studentId = 'Choose a student';
    if (!amountPaise) local.amountPaise = 'Enter rupees, like 200';
    if (reason.trim().length < 3) local.reason = 'Say why, in a few words';
    if (kind === 'charge' && name.trim().length < 2) local.name = 'Name the charge';
    if (kind === 'reduce' && !dueId) local.dueId = 'Choose the due';
    if (Object.keys(local).length) return setErrors(local);
    const body =
      kind === 'charge'
        ? {
            kind: 'charge' as const,
            studentId: student!.id,
            yearId: dues.data?.year.id ?? '',
            name,
            dueOn,
            amountPaise: amountPaise!,
            reason,
          }
        : {
            kind: 'reduce' as const,
            studentId: student!.id,
            dueId,
            amountPaise: amountPaise!,
            reason,
          };
    ask.mutate(body, {
      onSuccess: () => {
        toast.success('Sent to the principal for approval');
        onClose();
      },
      onError: (err) => {
        const list = (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
          path?: string;
          message: string;
        }>;
        const fe = Object.fromEntries(
          list.map((x) => [String(x.path ?? '').replace(/^\/?(body\.)?/, ''), x.message]),
        );
        setErrors(Object.keys(fe).length ? fe : { form: err.message });
      },
    });
  };

  return (
    <Dialog open={kind !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={kind === 'charge' ? 'Add a one-off charge' : 'Reduce a raised due'}
        description={
          kind === 'charge'
            ? 'It becomes a due of its own once the principal approves. Never fined.'
            : 'Takes money off what the due asks for once the principal approves. Paid money above the new amount becomes advance credit.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="adjustment-form" loading={ask.isPending}>
              Ask for approval
            </Button>
          </>
        }
      >
        <form id="adjustment-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          {student ? (
            <p className="flex items-center justify-between gap-2 text-sm">
              <span>
                <span className="font-medium">{student.name}</span>{' '}
                <span className="text-muted">{student.admissionNo}</span>
              </span>
              <Button type="button" size="sm" variant="ghost" onClick={() => setStudent(null)}>
                Change
              </Button>
            </p>
          ) : (
            <StudentPicker autoFocus onPick={setStudent} error={errors.studentId} />
          )}

          {kind === 'charge' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Charge for" error={errors.name}>
                {(p) => (
                  <Input
                    {...p}
                    placeholder="Lost ID card"
                    value={name}
                    maxLength={60}
                    onChange={(e) => setName(e.target.value)}
                  />
                )}
              </Field>
              <Field label="Due on" error={errors.dueOn}>
                {(p) => (
                  <Input
                    {...p}
                    type="date"
                    value={dueOn}
                    onChange={(e) => setDueOn(e.target.value)}
                  />
                )}
              </Field>
            </div>
          ) : student ? (
            <Field label="Due" error={errors.dueId}>
              {(p) => (
                <select
                  {...p}
                  value={dueId}
                  onChange={(e) => setDueId(e.target.value)}
                  className={inputClass}
                  disabled={dues.isPending}
                >
                  <option value="">{dues.isPending ? 'Loading…' : 'Choose…'}</option>
                  {owed.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.installment.name} · asks {formatPaise(d.totalPaise - d.reducedPaise)}
                      {d.paidPaise ? `, ${formatPaise(d.paidPaise)} paid` : ''}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Amount (₹)" error={errors.amountPaise}>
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
          </div>
          {errors.form ? (
            <p role="alert" className="text-sm text-danger">
              {errors.form}
            </p>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}
