import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Printer, ReceiptIndianRupee } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  CLEARANCE_MODES,
  FEES_PERMISSIONS,
  PAYMENT_MODE_LABEL,
  COUNTER_MODES,
  GATEWAY_LABEL,
  PAYMENT_STATUS_LABEL,
  formatPaise,
  paiseToInput,
  parseRupees,
  todayIst,
  type FeePayment,
  type CounterMode,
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
  DateInput,
  FormActions,
  Segmented,
  TableScroll,
  PageHeader,
  useShowMore,
  Textarea,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useCan } from '../../../lib/bootstrap';
import { formatDate } from '../../../lib/format';
import {
  useBouncePayment,
  useCancelReceipt,
  useClearPayment,
  useCollect,
  usePayments,
  useRetryRefund,
  useStudentDues,
} from '../api';
import { CounterTabs } from '../FeesTabs';
import FineCell from '../FineCell';
import StudentPicker, { type PickedStudent } from '../StudentPicker';
import { openPage } from '../../../lib/documents';

// Module routes are registered at runtime, so they aren't in the router's typed path union.
const PAGE: string = '/fees/collect';
const RECEIPT: string = '/fees/receipts/$id';

/** Who paid: the student, or the parent for an admission form fee. */
const payer = (p: FeePayment) => p.student?.name ?? p.form?.receivedFrom ?? 'Admission form';

const STATUS_TONE = {
  pending: 'warning',
  paid: 'success',
  bounced: 'danger',
  cancelled: 'outline',
} as const;

type Tab = 'today' | 'pending' | 'cancelled';
const TABS: Array<[Tab, string]> = [
  ['today', 'Today'],
  ['pending', 'Waiting to clear'],
  ['cancelled', 'Cancelled receipts'],
];

const fieldErrors = (err: unknown): Record<string, string> => {
  if (!(err instanceof ApiError)) return {};
  const list = (err.problem.errors ?? []) as Array<{ path?: string; message: string }>;
  return Object.fromEntries(
    list.map((e) => [String(e.path ?? '').replace(/^\/?(body\.)?/, ''), e.message]),
  );
};

export default function CollectPage() {
  const search = useSearch({ strict: false }) as { tab?: string };
  const navigate = useNavigate();
  const tab: Tab = search.tab === 'pending' || search.tab === 'cancelled' ? search.tab : 'today';
  const canCollect = useCan(FEES_PERMISSIONS.paymentCollect);
  const [student, setStudent] = useState<PickedStudent | null>(null);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Fee counter">
        Take a payment against a student's raised dues; it pays the oldest first and anything extra
        stays as credit. Cheques and bank transfers get their receipt once cleared.
      </PageHeader>
      <CounterTabs />

      {canCollect ? (
        <Card className="flex flex-col gap-4 p-4 sm:p-5">
          {student ? (
            <CollectForm student={student} onDone={() => setStudent(null)} />
          ) : (
            <StudentPicker label="Find the student" autoFocus onPick={setStudent} />
          )}
        </Card>
      ) : null}

      <section className="flex flex-col gap-3" aria-labelledby="payments-h">
        <h2 id="payments-h" className="sr-only">
          Payments
        </h2>
        <Segmented
          label="Payments"
          options={TABS.map(([value, label]) => ({ value, label }))}
          value={tab}
          onChange={(key) =>
            void navigate({
              to: PAGE,
              search: (key === 'today' ? {} : { tab: key }) as never,
              replace: true,
            })
          }
        />
        <PaymentList key={tab} tab={tab} />
      </section>
    </div>
  );
}

/* ---------------------------------------------------------------- collect */

function CollectForm({ student, onDone }: { student: PickedStudent; onDone: () => void }) {
  const q = useStudentDues(student.id);
  const collect = useCollect();
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<CounterMode>('cash');
  const [reference, setReference] = useState('');
  const [bankName, setBankName] = useState('');
  const [instrumentDate, setInstrumentDate] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  // One key per attempt: a double click or a retried request can't take the money twice.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const d = q.data;
  // Dues + charged fines still owed + fines running today (charged when the installment is paid off).
  const owed = d?.owedTodayPaise ?? 0;

  // Fill in what is owed once per student; later refreshes leave the typed amount alone.
  const [filledFor, setFilledFor] = useState<string | null>(null);
  useEffect(() => {
    if (!d || filledFor === d.student.id) return;
    setAmount(owed > 0 ? paiseToInput(owed) : '');
    setFilledFor(d.student.id);
  }, [d, owed, filledFor]);

  if (q.isLoading) return <Skeleton className="h-48" />;
  if (q.error)
    return (
      <ErrorState
        detail={q.error.message}
        requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  if (!d) return null;

  const paise = parseRupees(amount);
  const extra = paise !== null && paise > owed ? paise - owed : 0;
  const waits = CLEARANCE_MODES.includes(mode);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!paise) local.amountPaise = 'Enter rupees, like 1500 or 1500.50';
    if (mode === 'cheque' && !reference.trim()) local.reference = 'Enter the cheque number';
    if (mode === 'cheque' && !bankName.trim()) local.bankName = 'Enter the bank';
    if (mode === 'bank_transfer' && !reference.trim())
      local.reference = 'Enter the UTR / reference';
    if (Object.keys(local).length) return setErrors(local);
    setErrors({});
    collect.mutate(
      {
        studentId: student.id,
        yearId: d.year.id,
        amountPaise: paise!,
        mode,
        reference: reference || null,
        bankName: mode === 'cheque' ? bankName || null : null,
        instrumentDate: mode === 'cheque' && instrumentDate ? instrumentDate : null,
        note: note || null,
        idempotencyKey: key,
      },
      {
        onSuccess: (p) => {
          setKey(crypto.randomUUID());
          if (p.receiptNo)
            toast.success(`Receipt ${p.receiptNo} · ${formatPaise(p.amountPaise)}`, {
              description: `${payer(p)}, ${PAYMENT_MODE_LABEL[p.mode]}`,
              action: {
                label: 'Print',
                onClick: () => openPage(RECEIPT.replace('$id', p.id)),
              },
            });
          else
            toast.success(`${PAYMENT_MODE_LABEL[p.mode]} recorded, waiting to clear`, {
              description: `${payer(p)}, ${formatPaise(p.amountPaise)}. The receipt is issued once it clears.`,
            });
          onDone();
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          setErrors(fe);
          setFormError(Object.keys(fe).length ? null : err.message);
        },
      },
    );
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{d.student.name}</h2>
          <p className="text-sm text-muted">
            {d.student.admissionNo} · {d.year.label}
          </p>
        </div>
        <div className="flex items-start gap-5 text-right">
          {d.pendingPaise ? (
            <span>
              <span className="block text-xs text-muted">Waiting to clear</span>
              <span className="tabular">{formatPaise(d.pendingPaise)}</span>
            </span>
          ) : null}
          {d.creditPaise ? (
            <span>
              <span className="block text-xs text-muted">Credit</span>
              <span className="tabular text-success">{formatPaise(d.creditPaise)}</span>
            </span>
          ) : null}
          <span>
            <span className="block text-xs text-muted">Owed now</span>
            <span className="text-xl font-semibold tabular">{formatPaise(owed)}</span>
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={onDone}>
            Change student
          </Button>
        </div>
      </div>

      {d.dues.length ? (
        <TableScroll>
          <table className="table-cards w-full text-left text-sm">
            <caption className="sr-only">Raised dues for {d.year.label}</caption>
            <thead>
              <tr className="border-b border-border text-xs text-muted">
                <th className="h-9 pr-4 font-medium">Installment</th>
                <th className="h-9 pr-4 text-right font-medium">Due</th>
                <th className="h-9 pr-4 text-right font-medium">Paid</th>
                <th className="h-9 pr-4 text-right font-medium">Owed</th>
                <th className="h-9 text-right font-medium">Late fine</th>
              </tr>
            </thead>
            <tbody>
              {d.dues.map((x) => (
                <tr key={x.id} className="border-b border-border/70 last:border-0">
                  <td className="h-10 pr-4">
                    {x.installment.name}
                    <span className="ml-2 text-xs text-muted">
                      {formatDate(x.installment.dueOn)}
                    </span>
                  </td>
                  <td data-label="Due" className="pr-4 text-right tabular">
                    {formatPaise(x.totalPaise - x.reducedPaise)}
                    {x.reducedPaise ? (
                      <span className="block text-xs text-muted">
                        {formatPaise(x.reducedPaise)} off
                      </span>
                    ) : null}
                  </td>
                  <td data-label="Paid" className="pr-4 text-right tabular text-muted">
                    {x.paidPaise ? formatPaise(x.paidPaise) : '—'}
                  </td>
                  <td
                    data-label="Owed"
                    className={cn(
                      'pr-4 text-right font-medium tabular',
                      !x.outstandingPaise && 'font-normal text-muted',
                    )}
                  >
                    {x.outstandingPaise ? formatPaise(x.outstandingPaise) : 'Paid'}
                  </td>
                  <td data-label="Late fine" className="text-right">
                    <FineCell fine={x.fine} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : (
        <p className="text-sm text-muted">
          No dues raised for {d.year.label} yet. A payment now is kept as credit.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Amount"
          error={errors.amountPaise}
          hint={extra ? `${formatPaise(extra)} more than owed: kept as credit.` : undefined}
        >
          {(p) => (
            <div className="relative">
              <span
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                aria-hidden
              >
                ₹
              </span>
              <Input
                {...p}
                inputMode="decimal"
                autoComplete="off"
                className="pl-7 text-right text-lg tabular"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
          )}
        </Field>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Paid by</legend>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Payment mode">
            {COUNTER_MODES.map((m) => (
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
                {PAYMENT_MODE_LABEL[m]}
              </button>
            ))}
          </div>
        </fieldset>
      </div>

      {mode !== 'cash' ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field
            label={
              mode === 'cheque'
                ? 'Cheque number'
                : mode === 'bank_transfer'
                  ? 'UTR / reference'
                  : 'Transaction id (optional)'
            }
            error={errors.reference}
          >
            {(p) => (
              <Input
                {...p}
                value={reference}
                maxLength={60}
                onChange={(e) => setReference(e.target.value)}
              />
            )}
          </Field>
          {mode === 'cheque' ? (
            <>
              <Field label="Bank" error={errors.bankName}>
                {(p) => (
                  <Input
                    {...p}
                    value={bankName}
                    maxLength={60}
                    onChange={(e) => setBankName(e.target.value)}
                  />
                )}
              </Field>
              <Field label="Cheque date (optional)" error={errors.instrumentDate}>
                {(p) => (
                  <DateInput
                    {...p}
                    value={instrumentDate}
                    onChange={(iso) => setInstrumentDate(iso)}
                  />
                )}
              </Field>
            </>
          ) : null}
        </div>
      ) : null}

      <Field label="Note (optional)">
        {(p) => (
          <Input {...p} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        )}
      </Field>

      {formError ? (
        <p
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
        >
          {formError}
        </p>
      ) : null}
      <FormActions>
        {waits ? (
          <p className="text-sm text-muted sm:mr-auto">
            Counts once you mark it cleared; the receipt is issued then.
          </p>
        ) : null}
        <Button type="submit" variant="primary" loading={collect.isPending}>
          <ReceiptIndianRupee /> {paise ? `Take ${formatPaise(paise)}` : 'Take payment'}
        </Button>
      </FormActions>
    </form>
  );
}

/* ---------------------------------------------------------------- list */

function PaymentList({ tab }: { tab: Tab }) {
  const today = todayIst();
  const q = usePayments(
    tab === 'today'
      ? { on: today }
      : tab === 'pending'
        ? { status: 'pending' }
        : { status: 'cancelled' },
  );
  const { rows, more } = useShowMore(q.data?.data ?? []);
  const clear = useClearPayment();
  const [bouncing, setBouncing] = useState<FeePayment | null>(null);
  const [cancelling, setCancelling] = useState<FeePayment | null>(null);

  if (q.isLoading) return <Skeleton className="h-40" />;
  if (q.error)
    return (
      <ErrorState
        detail={q.error.message}
        requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  const l = q.data;
  if (!l) return null;

  const actions = (p: FeePayment) => (
    <>
      {p.receiptNo ? (
        <Button asChild size="sm" variant="ghost">
          <Link to={RECEIPT} params={{ id: p.id } as never} target="_blank">
            <Printer /> Receipt
          </Link>
        </Button>
      ) : null}
      {p.status === 'pending' && l.canCollect ? (
        <>
          <Button
            size="sm"
            variant="outline"
            loading={clear.isPending && clear.variables === p.id}
            onClick={() =>
              clear.mutate(p.id, {
                onSuccess: (r) =>
                  toast.success(`Cleared: receipt ${r.receiptNo}`, {
                    description: `${payer(r)}, ${formatPaise(r.amountPaise)}`,
                  }),
                onError: (err) => toast.error('Not cleared', { description: err.message }),
              })
            }
          >
            Cleared
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setBouncing(p)}>
            Bounced
          </Button>
        </>
      ) : null}
      {p.status === 'paid' && l.canCancel ? (
        <Button size="sm" variant="ghost" onClick={() => setCancelling(p)}>
          Cancel receipt
        </Button>
      ) : null}
    </>
  );

  return (
    <>
      {tab === 'today' ? (
        <p className="text-sm text-muted">
          Collected today ({formatDate(today)}):{' '}
          <span className="font-medium text-text tabular">{formatPaise(l.paidPaise)}</span>
          {l.pendingCount ? ` · ${l.pendingCount} waiting to clear` : ''}
        </p>
      ) : null}
      {l.data.length === 0 ? (
        <Card>
          <EmptyState icon={<ReceiptIndianRupee />} title="Nothing here">
            {tab === 'today'
              ? 'No payments taken today yet.'
              : tab === 'pending'
                ? 'No cheques or transfers are waiting to clear.'
                : 'No receipts have been cancelled.'}
          </EmptyState>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          {/* Phones: a short card per payment, payer and amount on one line (UX-020). */}
          <ul aria-label="Payments" className="flex flex-col sm:hidden">
            {rows.map((p) => (
              <li
                key={p.id}
                className="flex flex-col gap-1 border-b border-border/70 px-4 py-3 last:border-0"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate font-medium">{payer(p)}</span>
                  <span className="shrink-0 font-medium tabular">{formatPaise(p.amountPaise)}</span>
                </div>
                <p className="text-xs text-muted">
                  {[
                    p.receiptNo,
                    tab !== 'today' ? formatDate(p.receivedOn) : null,
                    p.gateway
                      ? `${PAYMENT_MODE_LABEL[p.mode]} · ${GATEWAY_LABEL[p.gateway]}`
                      : PAYMENT_MODE_LABEL[p.mode],
                    p.reference,
                    p.student
                      ? `${p.student.admissionNo}${p.student.classLabel ? ` · ${p.student.classLabel}` : ''}`
                      : p.form?.forText,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {p.status !== 'paid' || p.refund ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge tone={STATUS_TONE[p.status]}>{PAYMENT_STATUS_LABEL[p.status]}</Badge>
                    {p.cancelReason ? <span className="text-muted">“{p.cancelReason}”</span> : null}
                    {p.refund ? <RefundLine payment={p} canRetry={l.canCancel} /> : null}
                  </div>
                ) : null}
                <div className="-ml-2 flex flex-wrap gap-1">{actions(p)}</div>
              </li>
            ))}
          </ul>
          <TableScroll className="max-sm:hidden">
            <table className="table-cards w-full text-left text-sm">
              <caption className="sr-only">Payments</caption>
              <thead>
                <tr className="border-b border-border text-xs text-muted">
                  <th className="h-10 px-4 font-medium">Receipt</th>
                  <th className="h-10 px-4 font-medium">Student</th>
                  <th className="h-10 px-4 font-medium">Paid by</th>
                  <th className="h-10 px-4 text-right font-medium">Amount</th>
                  <th className="h-10 px-4 font-medium">Status</th>
                  <th className="h-10 px-4">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id} className="border-b border-border/70 last:border-0">
                    <td className="h-12 whitespace-nowrap px-4 font-mono text-xs">
                      {p.receiptNo ?? <span className="font-sans text-muted">—</span>}
                      {tab !== 'today' ? (
                        <span className="block font-sans text-muted">
                          {formatDate(p.receivedOn)}
                        </span>
                      ) : null}
                    </td>
                    <td data-label="Student" className="px-4">
                      <span className="font-medium">{payer(p)}</span>
                      <span className="block text-xs text-muted">
                        {p.student
                          ? `${p.student.admissionNo}${p.student.classLabel ? ` · ${p.student.classLabel}` : ''}`
                          : p.form?.forText}
                      </span>
                    </td>
                    <td data-label="Paid by" className="px-4">
                      {PAYMENT_MODE_LABEL[p.mode]}
                      {p.gateway ? (
                        <span className="block text-xs text-muted">
                          {GATEWAY_LABEL[p.gateway]}
                          {p.gatewayMethod ? ` · ${p.gatewayMethod.toUpperCase()}` : ''}
                        </span>
                      ) : null}
                      {p.reference ? (
                        <span className="block text-xs text-muted">
                          {p.bankName ? `${p.bankName} · ` : ''}
                          {p.reference}
                        </span>
                      ) : null}
                    </td>
                    <td
                      data-label="Amount"
                      className="whitespace-nowrap px-4 text-right font-medium tabular"
                    >
                      {formatPaise(p.amountPaise)}
                    </td>
                    <td data-label="Status" className="px-4">
                      <Badge tone={STATUS_TONE[p.status]}>{PAYMENT_STATUS_LABEL[p.status]}</Badge>
                      {p.cancelReason ? (
                        <span className="block text-xs text-muted">“{p.cancelReason}”</span>
                      ) : null}
                      {p.refund ? <RefundLine payment={p} canRetry={l.canCancel} /> : null}
                    </td>
                    <td className="whitespace-nowrap px-2 text-right">{actions(p)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          {more}
        </Card>
      )}
      <BounceDialog payment={bouncing} onClose={() => setBouncing(null)} />
      <CancelDialog payment={cancelling} onClose={() => setCancelling(null)} />
    </>
  );
}

function BounceDialog({
  payment: p,
  onClose,
}: {
  payment: FeePayment | null;
  onClose: () => void;
}) {
  const [note, setNote] = useState('');
  const bounce = useBouncePayment();
  useEffect(() => setNote(''), [p]);
  return (
    <Dialog open={p !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={p ? `${PAYMENT_MODE_LABEL[p.mode]} from ${payer(p)} bounced?` : 'Bounced?'}
        description="It never counted, so the dues stay as they are. No receipt is issued."
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Back
            </Button>
            <Button
              variant="destructive"
              loading={bounce.isPending}
              onClick={() =>
                p &&
                bounce.mutate(
                  { id: p.id, body: { note: note.trim() || null } },
                  {
                    onSuccess: () => {
                      toast.success('Marked bounced');
                      onClose();
                    },
                    onError: (err) => toast.error('Not saved', { description: err.message }),
                  },
                )
              }
            >
              Mark bounced
            </Button>
          </>
        }
      >
        <Field label="Note (optional)">
          {(f) => (
            <Input {...f} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
          )}
        </Field>
      </DialogContent>
    </Dialog>
  );
}

const REFUND_TEXT: Record<NonNullable<FeePayment['refund']>['status'], string> = {
  requested: 'Refund being sent',
  pending: 'Refund on its way',
  processed: 'Refunded',
  failed: 'Refund failed',
};

/** A cancelled online receipt's refund, with a retry when the gateway refused it. */
function RefundLine({ payment: p, canRetry }: { payment: FeePayment; canRetry: boolean }) {
  const retry = useRetryRefund();
  const r = p.refund!;
  return (
    <span className="mt-1 flex flex-col items-start gap-1 text-xs">
      <span className={r.status === 'failed' ? 'text-danger' : 'text-muted'}>
        {REFUND_TEXT[r.status]} · {formatPaise(r.amountPaise)}
        {r.failureReason ? `: ${r.failureReason}` : ''}
      </span>
      {r.status === 'failed' && canRetry ? (
        <Button
          size="sm"
          variant="outline"
          loading={retry.isPending}
          onClick={() =>
            retry.mutate(p.id, {
              onSuccess: (x) =>
                x.refund?.status === 'failed'
                  ? toast.error('Refund failed again', {
                      description: x.refund.failureReason ?? '',
                    })
                  : toast.success('Refund sent'),
              onError: (err) => toast.error('Not sent', { description: err.message }),
            })
          }
        >
          Send refund again
        </Button>
      ) : null}
    </span>
  );
}

function CancelDialog({
  payment: p,
  onClose,
}: {
  payment: FeePayment | null;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const cancel = useCancelReceipt();
  useEffect(() => {
    setReason('');
    setError(null);
  }, [p]);
  return (
    <Dialog open={p !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={p ? `Cancel receipt ${p.receiptNo}?` : 'Cancel receipt?'}
        description={
          p
            ? `${formatPaise(p.amountPaise)} from ${payer(p)}. The receipt keeps its number and shows as cancelled${p.form ? ' and the form fee is unpaid again' : '; the dues it paid are owed again'}.${
                p.mode === 'online'
                  ? ` ${formatPaise(p.amountPaise + p.feePaise)} goes back to the parent through ${p.gateway ? GATEWAY_LABEL[p.gateway] : 'the gateway'}.`
                  : ''
              } Recorded in the audit log.`
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              loading={cancel.isPending}
              onClick={() => {
                if (!p) return;
                if (reason.trim().length < 3) return setError('Say why, in a few words');
                cancel.mutate(
                  { id: p.id, body: { reason } },
                  {
                    onSuccess: () => {
                      toast.success(`Receipt ${p.receiptNo} cancelled`);
                      onClose();
                    },
                    onError: (err) => setError(err.message),
                  },
                );
              }}
            >
              Cancel receipt
            </Button>
          </>
        }
      >
        <Field label="Reason" error={error ?? undefined}>
          {(f) => (
            <Textarea
              {...f}
              rows={2}
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="min-h-16"
            />
          )}
        </Field>
      </DialogContent>
    </Dialog>
  );
}
