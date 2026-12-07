import { useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import {
  BILLING_PAYMENT_MODES,
  BILLING_PAYMENT_MODE_LABEL,
  INVOICE_STATUS_LABEL,
  formatPaise,
  parseRupees,
  type BillingPayment,
  type BillingPaymentMode,
  type Invoice,
  type InvoiceStatus,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  ErrorState,
  Field,
  Input,
  RequestIdChip,
  Skeleton,
  inputClass,
  toast,
} from '@usms/ui';
import { ApiError } from '../lib/api';
import { useInvoicePayments, usePaymentActions } from './api';

/**
 * Payments on one invoice (ADR-026 (9)–(12)): bank / UPI count at once, cheques once cleared;
 * received + TDS never more than owed; mistakes are voided with a reason, never deleted.
 */

const fieldError = (err: unknown, path: string) =>
  err instanceof ApiError
    ? (err.problem.errors as Array<{ path: string; message: string }> | undefined)?.find(
        (e) => e.path === path,
      )?.message
    : undefined;
const message = (err: unknown) =>
  err instanceof ApiError ? err.message : "Can't reach the server. Check your connection.";
const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const day = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });
const fmt = (iso: string) => day.format(new Date(`${iso}T00:00:00Z`));

export const STATUS_TONE: Record<InvoiceStatus, 'danger' | 'warning' | 'success'> = {
  unpaid: 'danger',
  part: 'warning',
  paid: 'success',
};

function Problem({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div
      role="alert"
      className="flex flex-col gap-2 rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
    >
      <p>{message(error)}</p>
      {error instanceof ApiError && error.requestId ? <RequestIdChip id={error.requestId} /> : null}
    </div>
  );
}

export function PaymentsPanel({ invoice }: { invoice: Invoice }) {
  const q = useInvoicePayments(invoice.id);
  const act = usePaymentActions(invoice.id);
  const [recording, setRecording] = useState(false);
  const [voiding, setVoiding] = useState<BillingPayment | null>(null);

  if (q.isPending) return <Skeleton className="h-40 print:hidden" />;
  if (q.isError) return <ErrorState detail={message(q.error)} onRetry={() => void q.refetch()} />;
  const b = q.data.balance;

  return (
    <Card className="mx-auto w-full max-w-3xl p-0 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h2 className="flex items-center gap-2 font-medium">
          Payments <Badge tone={STATUS_TONE[b.status]}>{INVOICE_STATUS_LABEL[b.status]}</Badge>
        </h2>
        {b.balancePaise > 0 ? (
          <Button variant="primary" size="sm" onClick={() => setRecording(true)}>
            <Plus aria-hidden /> Record payment
          </Button>
        ) : null}
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 border-b border-border px-4 py-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted">Invoice total</dt>
          <dd className="tabular-nums">{formatPaise(invoice.totalPaise)}</dd>
        </div>
        <div>
          <dt className="text-muted">Paid (incl. TDS)</dt>
          <dd className="tabular-nums">
            {formatPaise(b.paidPaise)}
            {b.tdsPaise ? (
              <span className="text-muted"> · TDS {formatPaise(b.tdsPaise)}</span>
            ) : null}
          </dd>
        </div>
        <div>
          <dt className="text-muted">Cheques to clear</dt>
          <dd className="tabular-nums">{formatPaise(b.pendingPaise)}</dd>
        </div>
        <div>
          <dt className="text-muted">Still owed</dt>
          <dd className="font-medium tabular-nums">{formatPaise(Math.max(b.balancePaise, 0))}</dd>
        </div>
      </dl>
      {q.data.data.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted">No payments recorded yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {q.data.data.map((p) => (
            <li
              key={p.id}
              className={`flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm ${p.status === 'void' ? 'text-muted' : ''}`}
            >
              <div className="flex flex-col gap-0.5">
                <p className={p.status === 'void' ? 'line-through' : 'font-medium'}>
                  {formatPaise(p.amountPaise)}
                  {p.tdsPaise ? ` + TDS ${formatPaise(p.tdsPaise)}` : ''} ·{' '}
                  {BILLING_PAYMENT_MODE_LABEL[p.mode]}
                </p>
                <p className="text-muted">
                  {fmt(p.receivedOn)} · <span className="font-mono">{p.reference}</span>
                  {p.bankName ? ` · ${p.bankName}` : ''}
                  {p.recordedBy ? ` · by ${p.recordedBy}` : ''}
                </p>
                {p.note ? <p className="text-muted">{p.note}</p> : null}
                {p.status === 'void' ? (
                  <p className="text-danger">Void: {p.voidReason}</p>
                ) : p.clearedOn && p.mode === 'cheque' ? (
                  <p className="text-muted">Cleared {fmt(p.clearedOn)}</p>
                ) : null}
              </div>
              {p.status === 'active' ? (
                <div className="flex items-center gap-1">
                  {p.mode === 'cheque' && !p.clearedOn ? (
                    <ClearCheque
                      payment={p}
                      loading={act.clear.isPending && act.clear.variables?.id === p.id}
                      onClear={(clearedOn) =>
                        act.clear.mutate(
                          { id: p.id, clearedOn },
                          {
                            onSuccess: () => toast.success('Cheque marked cleared'),
                            onError: (e) => toast.error(fieldError(e, 'clearedOn') ?? message(e)),
                          },
                        )
                      }
                    />
                  ) : null}
                  <Button variant="ghost" size="sm" onClick={() => setVoiding(p)}>
                    Void
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <RecordPayment
        open={recording}
        owed={b.balancePaise - b.pendingPaise}
        onClose={() => setRecording(false)}
        invoiceId={invoice.id}
      />
      <VoidPayment payment={voiding} invoiceId={invoice.id} onClose={() => setVoiding(null)} />
    </Card>
  );
}

function ClearCheque({
  payment,
  loading,
  onClear,
}: {
  payment: BillingPayment;
  loading: boolean;
  onClear: (clearedOn: string) => void;
}) {
  const [on, setOn] = useState(today());
  return (
    <div className="flex items-center gap-1">
      <Input
        type="date"
        aria-label={`Date cheque ${payment.reference} cleared`}
        className="h-8 w-40"
        min={payment.receivedOn}
        max={today()}
        value={on}
        onChange={(e) => setOn(e.target.value)}
      />
      <Button variant="outline" size="sm" loading={loading} onClick={() => onClear(on)}>
        Cleared
      </Button>
    </div>
  );
}

function RecordPayment({
  open,
  owed,
  invoiceId,
  onClose,
}: {
  open: boolean;
  owed: number;
  invoiceId: string;
  onClose: () => void;
}) {
  const { record } = usePaymentActions(invoiceId);
  const [mode, setMode] = useState<BillingPaymentMode>('bank');
  const [receivedOn, setReceivedOn] = useState(today());
  const [amount, setAmount] = useState('');
  const [tds, setTds] = useState('');
  const [reference, setReference] = useState('');
  const [bankName, setBankName] = useState('');
  const [instrumentDate, setInstrumentDate] = useState(today());
  const [note, setNote] = useState('');
  const [local, setLocal] = useState<Record<string, string>>({});
  const err = (k: string) => local[k] ?? fieldError(record.error, k);

  const reset = () => {
    setMode('bank');
    setReceivedOn(today());
    setAmount('');
    setTds('');
    setReference('');
    setBankName('');
    setNote('');
    setLocal({});
    record.reset();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const amountPaise = parseRupees(amount || '0');
    const tdsPaise = parseRupees(tds || '0');
    const errs: Record<string, string> = {};
    if (amountPaise === null) errs.amountPaise = 'Enter rupees, like 25000';
    if (tdsPaise === null) errs.tdsPaise = 'Enter rupees, or leave it empty';
    setLocal(errs);
    if (Object.keys(errs).length) return;
    record.mutate(
      {
        mode,
        receivedOn,
        amountPaise: amountPaise!,
        tdsPaise: tdsPaise!,
        reference,
        ...(mode === 'cheque' ? { bankName, instrumentDate } : {}),
        note,
      },
      {
        onSuccess: () => {
          toast.success(
            mode === 'cheque' ? 'Cheque recorded: mark it cleared when it is' : 'Payment recorded',
          );
          reset();
          onClose();
        },
      },
    );
  };
  const known = [
    'mode',
    'receivedOn',
    'amountPaise',
    'tdsPaise',
    'reference',
    'bankName',
    'instrumentDate',
  ];
  const other =
    record.error && !known.some((k) => fieldError(record.error, k)) ? record.error : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          reset();
          onClose();
        }
      }}
    >
      <DialogContent
        title="Record payment"
        description={`Up to ${formatPaise(Math.max(owed, 0))} with TDS (cheques not cleared yet already count).`}
        className="max-w-lg"
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="record-payment"
              loading={record.isPending}
            >
              Record
            </Button>
          </>
        }
      >
        <form id="record-payment" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Mode" error={err('mode')}>
              {(p) => (
                <select
                  {...p}
                  className={inputClass}
                  value={mode}
                  onChange={(e) => setMode(e.target.value as BillingPaymentMode)}
                >
                  {BILLING_PAYMENT_MODES.map((m) => (
                    <option key={m} value={m}>
                      {BILLING_PAYMENT_MODE_LABEL[m]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Received on" error={err('receivedOn')}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  max={today()}
                  value={receivedOn}
                  onChange={(e) => setReceivedOn(e.target.value)}
                />
              )}
            </Field>
            <Field label="Amount received (₹)" error={err('amountPaise')}>
              {(p) => (
                <Input
                  {...p}
                  autoFocus
                  inputMode="decimal"
                  className="tabular-nums"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              )}
            </Field>
            <Field
              label="TDS deducted (₹)"
              hint="If the school deducted any"
              error={err('tdsPaise')}
            >
              {(p) => (
                <Input
                  {...p}
                  inputMode="decimal"
                  className="tabular-nums"
                  value={tds}
                  onChange={(e) => setTds(e.target.value)}
                />
              )}
            </Field>
          </div>
          <Field
            label={mode === 'cheque' ? 'Cheque number' : 'UTR / transaction reference'}
            error={err('reference')}
          >
            {(p) => (
              <Input
                {...p}
                className="font-mono uppercase"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            )}
          </Field>
          {mode === 'cheque' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Bank" error={err('bankName')}>
                {(p) => (
                  <Input {...p} value={bankName} onChange={(e) => setBankName(e.target.value)} />
                )}
              </Field>
              <Field label="Cheque date" error={err('instrumentDate')}>
                {(p) => (
                  <Input
                    {...p}
                    type="date"
                    value={instrumentDate}
                    onChange={(e) => setInstrumentDate(e.target.value)}
                  />
                )}
              </Field>
            </div>
          ) : null}
          <Field label="Note" hint="Optional">
            {(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
          <Problem error={other} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

function VoidPayment({
  payment,
  invoiceId,
  onClose,
}: {
  payment: BillingPayment | null;
  invoiceId: string;
  onClose: () => void;
}) {
  const act = usePaymentActions(invoiceId);
  const [reason, setReason] = useState('');
  return (
    <Dialog
      open={!!payment}
      onOpenChange={(o) => {
        if (!o) {
          setReason('');
          act.void.reset();
          onClose();
        }
      }}
    >
      {payment ? (
        <DialogContent
          title={`Void ${formatPaise(payment.amountPaise)} (${payment.reference})?`}
          description="It stays on record as void and no longer counts. To fix it, record it again."
          footer={
            <>
              <Button variant="ghost" onClick={onClose}>
                Keep
              </Button>
              <Button
                variant="destructive"
                loading={act.void.isPending}
                onClick={() =>
                  act.void.mutate(
                    { id: payment.id, reason },
                    {
                      onSuccess: () => {
                        toast.success('Payment voided');
                        setReason('');
                        onClose();
                      },
                    },
                  )
                }
              >
                Void payment
              </Button>
            </>
          }
        >
          <Field
            label="Reason"
            hint="e.g. Cheque bounced, wrong amount"
            error={
              fieldError(act.void.error, 'reason') ??
              (act.void.error ? message(act.void.error) : undefined)
            }
          >
            {(p) => (
              <Input {...p} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
            )}
          </Field>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
