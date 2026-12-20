import { Link } from '@tanstack/react-router';
import { Undo2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  CREDIT_REFUND_STATUS_LABEL,
  formatPaise,
  parseRupees,
  type CreditRefund,
  type CreditRefundStatus,
  type RefundMode,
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
  Skeleton,
  toast,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { formatIst } from '../../../lib/format';
import {
  useAskCreditRefund,
  useCancelCreditRefund,
  useCreditRefunds,
  useDecideCreditRefund,
  usePayCreditRefund,
  useStudentDues,
} from '../api';
import StudentPicker, { type PickedStudent } from '../StudentPicker';

const CASHBOOK: string = '/fees/cashbook';
const MODE: Record<RefundMode, string> = { cash: 'Cash', bank_transfer: 'Bank transfer' };
const TONE: Record<CreditRefundStatus, 'warning' | 'success' | 'danger' | 'outline'> = {
  pending: 'warning',
  approved: 'warning',
  paid: 'success',
  rejected: 'danger',
  cancelled: 'outline',
};

type Tab = 'pending' | 'approved' | 'all';

/**
 * Fees → Refunds (slice 15): paying a student's advance credit back. The accountant asks, the
 * principal approves (the credit is set aside), then it's paid in cash (out of the payer's day
 * book) or by bank transfer.
 */
export default function RefundsPage() {
  const [tab, setTab] = useState<Tab>('pending');
  const q = useCreditRefunds(tab === 'all' ? {} : { status: tab });
  const [asking, setAsking] = useState(false);
  const [paying, setPaying] = useState<CreditRefund | null>(null);
  const l = q.data;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Credit refunds</h1>
          <p className="text-muted">
            Pay back money a family paid ahead (a child who left, or an overpayment). The principal
            approves each refund, which sets the credit aside; then it's paid in cash from your
            counter or by bank transfer.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to={CASHBOOK}>Cashbook</Link>
          </Button>
          {l?.canWrite ? (
            <Button size="sm" onClick={() => setAsking(true)}>
              Refund credit
            </Button>
          ) : null}
        </div>
      </header>

      <div role="tablist" aria-label="Show" className="flex flex-wrap gap-1.5">
        {(
          [
            ['pending', `Waiting for approval${l?.pendingCount ? ` (${l.pendingCount})` : ''}`],
            ['approved', `To pay${l?.toPayCount ? ` (${l.toPayCount})` : ''}`],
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
              'h-9 rounded-full border touch:min-h-11 px-4 text-sm',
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
          <EmptyState icon={<Undo2 aria-hidden />} title="No refunds here">
            {l.canWrite ? 'Refund credit from a student whose family paid ahead.' : null}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted">
                  <th className="h-10 px-4 font-medium">Student</th>
                  <th className="h-10 px-4 font-medium">How</th>
                  <th className="h-10 px-4 text-right font-medium">Amount</th>
                  <th className="h-10 px-4 font-medium">Status</th>
                  <th className="h-10 px-4">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {l.data.map((r) => (
                  <Row
                    key={r.id}
                    r={r}
                    canApprove={l.canApprove}
                    canPay={l.canPay}
                    onPay={() => setPaying(r)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <AskDialog open={asking} onClose={() => setAsking(false)} />
      <PayDialog refund={paying} onClose={() => setPaying(null)} />
    </div>
  );
}

function Row({
  r,
  canApprove,
  canPay,
  onPay,
}: {
  r: CreditRefund;
  canApprove: boolean;
  canPay: boolean;
  onPay: () => void;
}) {
  const me = useAuth().user?.id;
  const decide = useDecideCreditRefund();
  const cancel = useCancelCreditRefund();
  const mine = r.requestedById === me;
  const act = (decision: 'approve' | 'reject') =>
    decide.mutate(
      { id: r.id, body: { decision } },
      {
        onSuccess: () =>
          toast.success(decision === 'approve' ? 'Approved: credit set aside' : 'Declined'),
        onError: (err) => toast.error('Not saved', { description: err.message }),
      },
    );
  const canWithdraw =
    (r.status === 'pending' && (mine || canApprove)) || (r.status === 'approved' && canApprove);
  return (
    <tr className="border-b border-border/70 align-top last:border-0">
      <td className="px-4 py-3">
        <span className="font-medium">{r.student.name}</span>
        <span className="block text-xs text-muted">
          {r.student.admissionNo}
          {r.student.classLabel ? ` · ${r.student.classLabel}` : ''} · {r.yearLabel}
        </span>
      </td>
      <td className="px-4 py-3">
        {MODE[r.mode]}
        {r.reference ? <span className="block text-xs text-muted">{r.reference}</span> : null}
        <span className="block text-xs text-muted">
          “{r.reason}” · {r.requestedBy ?? 'Someone'}, {formatIst(r.createdAt)}
        </span>
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular">
        {formatPaise(r.amountPaise)}
      </td>
      <td className="px-4 py-3">
        <Badge tone={TONE[r.status]}>{CREDIT_REFUND_STATUS_LABEL[r.status]}</Badge>
        {r.paidBy ? (
          <span className="block text-xs text-muted">
            Paid by {r.paidBy}
            {r.paidAt ? `, ${formatIst(r.paidAt)}` : ''}
          </span>
        ) : r.decidedBy ? (
          <span className="block text-xs text-muted">
            {r.decidedBy}
            {r.decisionNote ? `: “${r.decisionNote}”` : ''}
          </span>
        ) : null}
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-right">
        <span className="inline-flex flex-wrap justify-end gap-1">
          {r.status === 'pending' && canApprove && !mine ? (
            <>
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
            </>
          ) : null}
          {r.status === 'approved' && canPay ? (
            <Button size="sm" onClick={onPay}>
              Pay {formatPaise(r.amountPaise)}
            </Button>
          ) : null}
          {canWithdraw ? (
            <Button
              size="sm"
              variant="ghost"
              loading={cancel.isPending}
              onClick={() =>
                cancel.mutate(r.id, {
                  onSuccess: () =>
                    toast.success(
                      r.status === 'approved' ? 'Withdrawn: the credit is back' : 'Withdrawn',
                    ),
                  onError: (err) => toast.error('Not withdrawn', { description: err.message }),
                })
              }
            >
              Withdraw
            </Button>
          ) : null}
        </span>
      </td>
    </tr>
  );
}

function AskDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [student, setStudent] = useState<PickedStudent | null>(null);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<RefundMode>('cash');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const ask = useAskCreditRefund();
  const dues = useStudentDues(student?.id ?? '', undefined);
  const credit = dues.data?.creditPaise ?? 0;

  useEffect(() => {
    if (!open) return;
    setStudent(null);
    setAmount('');
    setMode('cash');
    setReason('');
    setErrors({});
  }, [open]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    const amountPaise = parseRupees(amount);
    if (!student) local.studentId = 'Choose a student';
    if (!amountPaise) local.amountPaise = 'Enter rupees, like 500';
    if (reason.trim().length < 3) local.reason = 'Say why, in a few words';
    if (Object.keys(local).length || !dues.data) return setErrors(local);
    ask.mutate(
      {
        studentId: student!.id,
        yearId: dues.data.year.id,
        amountPaise: amountPaise!,
        mode,
        reason,
      },
      {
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
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title="Refund credit"
        description="The principal approves it before any money goes out."
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="refund-form" loading={ask.isPending}>
              Ask for approval
            </Button>
          </>
        }
      >
        <form id="refund-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          {student ? (
            <p className="flex items-center justify-between gap-2 text-sm">
              <span>
                <span className="font-medium">{student.name}</span>{' '}
                <span className="text-muted">
                  {dues.isPending
                    ? 'checking credit…'
                    : `${formatPaise(credit)} credit in ${dues.data?.year.label ?? ''}`}
                </span>
              </span>
              <Button type="button" size="sm" variant="ghost" onClick={() => setStudent(null)}>
                Change
              </Button>
            </p>
          ) : (
            <StudentPicker autoFocus onPick={setStudent} error={errors.studentId} />
          )}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Pay back by</legend>
            <div className="flex gap-1.5" role="radiogroup" aria-label="Pay back by">
              {(['cash', 'bank_transfer'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  onClick={() => setMode(m)}
                  className={cn(
                    'h-9 rounded-full border touch:min-h-11 px-3 text-sm',
                    mode === m
                      ? 'border-accent bg-accent/10 font-medium'
                      : 'border-border text-muted',
                  )}
                >
                  {MODE[m]}
                </button>
              ))}
            </div>
          </fieldset>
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
                  placeholder="Left the school"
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

function PayDialog({ refund: r, onClose }: { refund: CreditRefund | null; onClose: () => void }) {
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);
  const pay = usePayCreditRefund();
  useEffect(() => {
    setReference('');
    setError(null);
  }, [r]);
  const bank = r?.mode === 'bank_transfer';
  return (
    <Dialog open={r !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={
          r ? `Pay ${formatPaise(r.amountPaise)} to ${r.student.name}'s family?` : 'Pay refund'
        }
        description={
          bank
            ? 'Record the bank transfer once it has gone out.'
            : 'The cash comes out of your counter today and shows on your day book.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Back
            </Button>
            <Button
              loading={pay.isPending}
              onClick={() => {
                if (!r) return;
                if (bank && !reference.trim()) return setError('Enter the UTR / bank reference');
                pay.mutate(
                  { id: r.id, body: { reference: reference.trim() || null } },
                  {
                    onSuccess: () => {
                      toast.success('Refund paid');
                      onClose();
                    },
                    onError: (err) => setError(err.message),
                  },
                );
              }}
            >
              {bank ? 'Transfer done' : 'Cash paid'}
            </Button>
          </>
        }
      >
        <Field label={bank ? 'UTR / bank reference' : 'Note (optional)'} error={error ?? undefined}>
          {(f) => (
            <Input
              {...f}
              value={reference}
              maxLength={60}
              onChange={(e) => setReference(e.target.value)}
            />
          )}
        </Field>
      </DialogContent>
    </Dialog>
  );
}
