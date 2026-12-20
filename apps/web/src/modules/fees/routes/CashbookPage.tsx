import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { BookCheck, Lock } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  CASH_DAY_STATUS_LABEL,
  CASH_OUT_KINDS,
  CASH_OUT_LABEL,
  PAYMENT_MODE_LABEL,
  formatPaise,
  paiseToInput,
  parseRupees,
  type CashDay,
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
  TableScroll,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { formatDate, formatIst } from '../../../lib/format';
import { useApproveClose, useCashbook, useCashOut, useCloseDay, useReopenDay } from '../api';

// Module routes are registered at runtime, so they aren't in the router's typed path union.
const PAGE: string = '/fees/cashbook';
const COUNTER: string = '/fees/collect';

const STATUS_TONE = { open: 'outline', closed: 'success', awaiting_approval: 'warning' } as const;

const signed = (p: number) => (p === 0 ? '₹0' : `${p > 0 ? '+' : '−'}${formatPaise(Math.abs(p))}`);

export default function CashbookPage() {
  const search = useSearch({ strict: false }) as { day?: string };
  const navigate = useNavigate();
  const q = useCashbook(search.day);
  const [reopening, setReopening] = useState<CashDay | null>(null);
  const [approving, setApproving] = useState<CashDay | null>(null);
  const c = q.data;
  const go = (day: string) =>
    void navigate({ to: PAGE, search: (day === c?.today ? {} : { day }) as never, replace: true });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Cashbook</h1>
          <p className="text-muted">
            Each collector closes their own day: the cash they should have against what they count.
            Cash left in the drawer carries to the next day.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted">Day</span>
            <DateInput
              value={c?.day ?? ''}
              max={c?.today}
              onChange={(iso) => iso && go(iso)}
              className="h-9"
            />
          </label>
          <Button asChild variant="outline" size="sm">
            <Link to={COUNTER}>Fee counter</Link>
          </Button>
        </div>
      </header>

      {q.isLoading ? (
        <Skeleton className="h-64" />
      ) : q.error ? (
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : c ? (
        <>
          {c.unclosedDays.length ? (
            <p
              role="alert"
              className="rounded-[var(--radius-input)] border border-warning/30 bg-warning/10 p-3 text-sm"
            >
              Close these days first, in order:{' '}
              {c.unclosedDays.map((d, i) => (
                <span key={d}>
                  {i ? ', ' : ''}
                  <button type="button" className="font-medium underline" onClick={() => go(d)}>
                    {formatDate(d)}
                  </button>
                </span>
              ))}
              .
            </p>
          ) : null}

          {c.mine ? (
            <MyBook book={c.mine} isToday={c.day === c.today} blocked={c.unclosedDays.length > 0} />
          ) : null}

          {c.canReadAll ? (
            <Card className="overflow-hidden">
              <div className="border-b border-border p-4">
                <h2 className="text-lg font-semibold">All counters · {formatDate(c.day)}</h2>
                <p className="text-sm text-muted">
                  Everyone who took or handed over money that day.
                </p>
              </div>
              {c.all.length === 0 ? (
                <EmptyState icon={<BookCheck />} title="No money moved">
                  Nobody took payments on {formatDate(c.day)}.
                </EmptyState>
              ) : (
                <TableScroll>
                  <table className="table-cards w-full text-left text-sm">
                    <caption className="sr-only">Counters on {c.day}</caption>
                    <thead>
                      <tr className="border-b border-border text-xs text-muted">
                        <th className="h-10 px-4 font-medium">Collector</th>
                        <th className="h-10 px-4 text-right font-medium">All modes</th>
                        <th className="h-10 px-4 text-right font-medium">Cash expected</th>
                        <th className="h-10 px-4 text-right font-medium">Counted</th>
                        <th className="h-10 px-4 text-right font-medium">Difference</th>
                        <th className="h-10 px-4 font-medium">Status</th>
                        {c.canApprove ? (
                          <th className="h-10 px-4">
                            <span className="sr-only">Actions</span>
                          </th>
                        ) : null}
                      </tr>
                    </thead>
                    <tbody>
                      {c.all.map((b) => (
                        <tr
                          key={b.collector.id}
                          className="border-b border-border/70 last:border-0"
                        >
                          <td className="h-12 px-4 font-medium">{b.collector.name}</td>
                          <td data-label="All modes" className="px-4 text-right tabular">
                            {formatPaise(b.totalPaise)}
                          </td>
                          <td data-label="Cash expected" className="px-4 text-right tabular">
                            {formatPaise(b.expectedPaise)}
                          </td>
                          <td data-label="Counted" className="px-4 text-right tabular">
                            {b.countedPaise === null ? '—' : formatPaise(b.countedPaise)}
                          </td>
                          <td
                            data-label="Difference"
                            className={cn(
                              'px-4 text-right tabular',
                              b.differencePaise ? 'font-medium text-warning' : 'text-muted',
                            )}
                          >
                            {b.differencePaise === null ? '—' : signed(b.differencePaise)}
                          </td>
                          <td data-label="Status" className="px-4">
                            <Badge tone={STATUS_TONE[b.status]}>
                              {CASH_DAY_STATUS_LABEL[b.status]}
                            </Badge>
                            {b.close?.reason ? (
                              <span className="block text-xs text-muted">“{b.close.reason}”</span>
                            ) : null}
                          </td>
                          {c.canApprove ? (
                            <td className="whitespace-nowrap px-2 text-right">
                              {b.status === 'awaiting_approval' ? (
                                <Button size="sm" variant="primary" onClick={() => setApproving(b)}>
                                  Review
                                </Button>
                              ) : null}
                              {b.close ? (
                                <Button size="sm" variant="ghost" onClick={() => setReopening(b)}>
                                  Reopen
                                </Button>
                              ) : null}
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              )}
            </Card>
          ) : null}
          <ApproveDialog book={approving} onClose={() => setApproving(null)} />
          <ReopenDialog book={reopening} onClose={() => setReopening(null)} />
        </>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- my book */

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className={cn('text-sm', strong ? 'font-medium' : 'text-muted')}>{label}</dt>
      <dd className={cn('tabular', strong && 'text-lg font-semibold')}>{value}</dd>
    </div>
  );
}

function MyBook({
  book: b,
  isToday,
  blocked,
}: {
  book: CashDay;
  isToday: boolean;
  blocked: boolean;
}) {
  const [outOpen, setOutOpen] = useState(false);
  const open = b.status === 'open';

  return (
    <Card className="flex flex-col gap-5 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Your counter · {formatDate(b.day)}</h2>
          <p className="text-sm text-muted">
            {open
              ? 'Count the cash in your drawer when you finish for the day.'
              : `Closed ${b.close ? formatIst(b.close.closedAt) : ''}. Ask the principal to reopen it to take more payments.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={STATUS_TONE[b.status]}>
            {!open ? <Lock className="size-3" /> : null} {CASH_DAY_STATUS_LABEL[b.status]}
          </Badge>
          {open && isToday ? (
            <Button size="sm" variant="outline" onClick={() => setOutOpen(true)}>
              Hand over / bank cash
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <dl className="divide-y divide-border/70">
          <Row label="Cash at the start (carried forward)" value={formatPaise(b.openingPaise)} />
          <Row label="+ Cash receipts" value={formatPaise(b.cashInPaise)} />
          {b.cashCancelledPaise ? (
            <Row label="− Cash receipts cancelled" value={formatPaise(b.cashCancelledPaise)} />
          ) : null}
          <Row label="− Handed over / banked" value={formatPaise(b.cashOutPaise)} />
          <Row
            label="Cash that should be in the drawer"
            value={formatPaise(b.expectedPaise)}
            strong
          />
          {b.countedPaise !== null ? (
            <>
              <Row label="Counted" value={formatPaise(b.countedPaise)} />
              <Row label="Difference" value={signed(b.differencePaise ?? 0)} />
            </>
          ) : null}
        </dl>
        <div className="flex flex-col gap-3">
          <div>
            <h3 className="text-sm font-medium">Receipts by mode</h3>
            {b.byMode.length ? (
              <ul className="mt-1 divide-y divide-border/70 text-sm">
                {b.byMode.map((m) => (
                  <li key={m.mode} className="flex justify-between py-1.5">
                    <span>
                      {PAYMENT_MODE_LABEL[m.mode]} <span className="text-muted">({m.count})</span>
                    </span>
                    <span className="tabular">{formatPaise(m.paise)}</span>
                  </li>
                ))}
                <li className="flex justify-between py-1.5 font-medium">
                  <span>All modes</span>
                  <span className="tabular">{formatPaise(b.totalPaise)}</span>
                </li>
              </ul>
            ) : (
              <p className="text-sm text-muted">No receipts this day.</p>
            )}
          </div>
          {b.cashOuts.length ? (
            <div>
              <h3 className="text-sm font-medium">Cash out</h3>
              <ul className="mt-1 divide-y divide-border/70 text-sm">
                {b.cashOuts.map((o) => (
                  <li key={o.id} className="flex justify-between gap-3 py-1.5">
                    <span>
                      {CASH_OUT_LABEL[o.kind]} <span className="text-muted">· {o.note}</span>
                    </span>
                    <span className="tabular">{formatPaise(o.amountPaise)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>

      {open ? <CloseForm book={b} blocked={blocked} /> : null}
      {b.close?.approvedBy ? (
        <p className="text-sm text-muted">
          Difference accepted by {b.close.approvedBy}
          {b.close.approvalNote ? `: “${b.close.approvalNote}”` : ''}.
        </p>
      ) : null}
      <CashOutDialog open={outOpen} max={b.expectedPaise} onClose={() => setOutOpen(false)} />
    </Card>
  );
}

function CloseForm({ book: b, blocked }: { book: CashDay; blocked: boolean }) {
  const [counted, setCounted] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const close = useCloseDay();
  const paise = parseRupees(counted);
  const diff = paise === null ? null : paise - b.expectedPaise;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (paise === null) return setErrors({ counted: 'Enter the cash you counted, in rupees' });
    if (diff && reason.trim().length < 3)
      return setErrors({ reason: 'Say why the cash is short or over' });
    setErrors({});
    close.mutate(
      { day: b.day, countedPaise: paise, reason: diff ? reason : null },
      {
        onSuccess: (r) =>
          toast.success(
            r.mine?.status === 'awaiting_approval'
              ? 'Day closed; the difference goes to the principal'
              : `Day closed · ${formatPaise(paise)} in the drawer`,
          ),
        onError: (err) => setErrors({ form: err.message }),
      },
    );
  };

  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex flex-col gap-4 border-t border-border pt-4 sm:flex-row sm:items-end"
    >
      <Field
        label="Cash counted in the drawer"
        error={errors.counted}
        hint={
          diff === null
            ? `Should be ${formatPaise(b.expectedPaise)}`
            : diff === 0
              ? 'Matches.'
              : `${formatPaise(Math.abs(diff))} ${diff < 0 ? 'short' : 'over'}`
        }
      >
        {(p) => (
          <div className="relative sm:w-48">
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
              className="pl-7 text-right tabular"
              placeholder={paiseToInput(Math.max(b.expectedPaise, 0))}
              value={counted}
              onChange={(e) => setCounted(e.target.value)}
            />
          </div>
        )}
      </Field>
      {diff ? (
        <div className="flex-1">
          <Field label="Why it doesn't match" error={errors.reason}>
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
      ) : (
        <span className="flex-1" />
      )}
      <Button type="submit" variant="primary" loading={close.isPending} disabled={blocked}>
        <Lock /> Close the day
      </Button>
      {errors.form ? (
        <p role="alert" className="text-sm text-danger">
          {errors.form}
        </p>
      ) : null}
    </form>
  );
}

function CashOutDialog({
  open,
  max,
  onClose,
}: {
  open: boolean;
  max: number;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<(typeof CASH_OUT_KINDS)[number]>('handover');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const out = useCashOut();
  useEffect(() => {
    if (!open) return;
    setKind('handover');
    setAmount('');
    setNote('');
    setErrors({});
  }, [open]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const paise = parseRupees(amount);
    const local: Record<string, string> = {};
    if (!paise) local.amount = 'Enter rupees';
    else if (paise > max) local.amount = `Only ${formatPaise(Math.max(max, 0))} is in your drawer`;
    if (note.trim().length < 2)
      local.note = kind === 'handover' ? 'To whom?' : 'The deposit slip number';
    if (Object.keys(local).length) return setErrors(local);
    out.mutate(
      { kind, amountPaise: paise!, note },
      {
        onSuccess: () => {
          toast.success(`${CASH_OUT_LABEL[kind]} ${formatPaise(paise!)}`);
          onClose();
        },
        onError: (err) => setErrors({ form: err.message }),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent title="Cash out of your drawer">
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="flex gap-1.5" role="radiogroup" aria-label="Where the cash went">
            {CASH_OUT_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => setKind(k)}
                className={cn(
                  'h-9 rounded-full border touch:min-h-11 px-3 text-sm',
                  kind === k
                    ? 'border-accent bg-accent/10 font-medium'
                    : 'border-border text-muted',
                )}
              >
                {CASH_OUT_LABEL[k]}
              </button>
            ))}
          </div>
          <Field
            label="Amount"
            error={errors.amount}
            hint={`In the drawer now: ${formatPaise(Math.max(max, 0))}`}
          >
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
          <Field
            label={kind === 'handover' ? 'Handed to' : 'Deposit slip / bank'}
            error={errors.note}
          >
            {(p) => (
              <Input
                {...p}
                value={note}
                maxLength={200}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
          <p className="text-xs text-muted">Can't be undone; it's part of your day book.</p>
          {errors.form ? (
            <p role="alert" className="text-sm text-danger">
              {errors.form}
            </p>
          ) : null}
          <FormActions>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={out.isPending}>
              Record
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- principal */

function ApproveDialog({ book: b, onClose }: { book: CashDay | null; onClose: () => void }) {
  const [note, setNote] = useState('');
  const approve = useApproveClose();
  useEffect(() => setNote(''), [b]);
  return (
    <Dialog open={b !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={
          b ? `${b.collector.name}: ${signed(b.differencePaise ?? 0)} in cash` : 'Cash difference'
        }
        description={
          b
            ? `Expected ${formatPaise(b.expectedPaise)}, counted ${formatPaise(b.countedPaise ?? 0)}. “${b.close?.reason ?? ''}”. Accept it, or reopen the day so they can recount.`
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            <Button
              variant="primary"
              loading={approve.isPending}
              onClick={() =>
                b?.close &&
                approve.mutate(
                  { id: b.close.id, body: { note: note.trim() || null } },
                  {
                    onSuccess: () => {
                      toast.success('Difference accepted');
                      onClose();
                    },
                    onError: (err) => toast.error('Not saved', { description: err.message }),
                  },
                )
              }
            >
              Accept difference
            </Button>
          </>
        }
      >
        <Field label="Note (optional)">
          {(p) => (
            <Input {...p} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
          )}
        </Field>
      </DialogContent>
    </Dialog>
  );
}

function ReopenDialog({ book: b, onClose }: { book: CashDay | null; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const reopen = useReopenDay();
  useEffect(() => {
    setReason('');
    setError(null);
  }, [b]);
  return (
    <Dialog open={b !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={b ? `Reopen ${b.collector.name}'s ${formatDate(b.day)}?` : 'Reopen day?'}
        description="They can take payments and move cash in it again, then close it once more. The old close stays on record."
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Back
            </Button>
            <Button
              variant="destructive"
              loading={reopen.isPending}
              onClick={() => {
                if (!b?.close) return;
                if (reason.trim().length < 3) return setError('Say why, in a few words');
                reopen.mutate(
                  { id: b.close.id, body: { reason } },
                  {
                    onSuccess: () => {
                      toast.success('Day reopened');
                      onClose();
                    },
                    onError: (err) => setError(err.message),
                  },
                );
              }}
            >
              Reopen
            </Button>
          </>
        }
      >
        <Field label="Reason" error={error ?? undefined}>
          {(p) => (
            <Input
              {...p}
              value={reason}
              maxLength={200}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </DialogContent>
    </Dialog>
  );
}
