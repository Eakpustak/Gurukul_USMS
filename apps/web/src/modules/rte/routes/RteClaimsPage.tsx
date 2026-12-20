import { Banknote, FileText, Plus, Settings2, Send } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  RTE_CLAIM_STATUS_LABEL,
  formatPaise,
  paiseToInput,
  parseRupees,
  todayIst,
  type RteClaim,
  type RteClaimStatus,
  type RteClaims,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  cn,
  toast,
  Select,
  FormActions,
  DateInput,
  TableScroll,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { formatDate } from '../../../lib/format';
import { useRteClaim, useRteClaimActions, useRteClaims } from '../api';
import { RteTabs } from './RteTabs';

const TONE: Record<RteClaimStatus, 'neutral' | 'warning' | 'success' | 'danger' | 'info'> = {
  draft: 'neutral',
  submitted: 'info',
  received: 'success',
  closed: 'warning',
  cancelled: 'neutral',
};

const fieldErrors = (err: unknown) =>
  Object.fromEntries(
    (
      (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
        path?: string;
        message: string;
      }>
    ).map((e) => [String(e.path ?? '').replace(/^\/?body[./]?/, ''), e.message]),
  ) as Record<string, string>;

/** RTE reimbursement claims to the state, per year (rte.md slice 3). */
export default function RteClaimsPage() {
  const [yearId, setYearId] = useState<string | undefined>();
  const list = useRteClaims(yearId);
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [rating, setRating] = useState(false);
  const d = list.data;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[2rem] font-semibold leading-tight">RTE reimbursement</h1>
          <p className="text-sm text-muted">
            What the state owes the school for its RTE children each year: claims sent and money
            received. Not fee receipts.
          </p>
        </div>
        {d?.canManage && d.year ? (
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus aria-hidden /> New claim
          </Button>
        ) : null}
      </header>
      <RteTabs />

      {list.isError ? (
        <ErrorState
          detail={list.error.message}
          requestId={list.error instanceof ApiError ? list.error.requestId : undefined}
          onRetry={() => void list.refetch()}
        />
      ) : !d ? (
        <Skeleton className="h-60" />
      ) : !d.year ? (
        <EmptyState icon={<FileText />} title="No academic year yet">
          Set up the current academic year to claim for it.
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <dl className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
              {(
                [
                  ['Claimed', d.totals.claimedPaise],
                  ['Received', d.totals.receivedPaise],
                  ['Still to come', d.totals.outstandingPaise],
                ] as const
              ).map(([k, v]) => (
                <Card key={k} className="p-4">
                  <dt className="text-xs text-muted">{k}</dt>
                  <dd className="mt-1 text-xl font-semibold tabular-nums">{formatPaise(v)}</dd>
                </Card>
              ))}
            </dl>
            <Field label="Year">
              {(p) => (
                <Select
                  {...p}
                  className="w-40"
                  value={d.year!.id}
                  onChange={(e) => setYearId(e.target.value)}
                >
                  {d.years.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>

          <RatesCard list={d} onEdit={() => setRating(true)} />

          <Card className="overflow-hidden p-0">
            {d.data.length === 0 ? (
              <EmptyState icon={<FileText />} title={`No claims for ${d.year.label} yet`}>
                {d.rates.defaultPaise === null && !d.rates.classes.some((c) => c.amountPaise)
                  ? 'Set the state’s rate per child first, then start a claim.'
                  : 'Start a claim: it lists the year’s RTE children at the state’s rate.'}
              </EmptyState>
            ) : (
              <TableScroll>
                <table className="table-cards w-full min-w-[720px] text-sm">
                  <thead className="border-b border-border text-left text-xs text-muted">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Claim</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                      <th className="px-3 py-2.5 text-right font-medium">Children</th>
                      <th className="px-3 py-2.5 text-right font-medium">Claimed</th>
                      <th className="px-3 py-2.5 text-right font-medium">Received</th>
                      <th className="px-4 py-2.5 font-medium">Sent</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {d.data.map((c) => (
                      <tr key={c.id}>
                        <td className="px-4 py-2.5">
                          <button
                            type="button"
                            className="text-left font-medium text-brand-text underline-offset-2 hover:underline"
                            onClick={() => setOpen(c.id)}
                          >
                            {c.number} · {c.name}
                          </button>
                        </td>
                        <td data-label="Status" className="px-3 py-2.5">
                          <Badge tone={TONE[c.status]}>{RTE_CLAIM_STATUS_LABEL[c.status]}</Badge>
                        </td>
                        <td data-label="Children" className="px-3 py-2.5 text-right tabular-nums">
                          {c.children}
                        </td>
                        <td data-label="Claimed" className="px-3 py-2.5 text-right tabular-nums">
                          {formatPaise(c.totalPaise)}
                        </td>
                        <td data-label="Received" className="px-3 py-2.5 text-right tabular-nums">
                          {formatPaise(c.receivedPaise)}
                          {c.outstandingPaise ? (
                            <span className="block text-xs text-muted">
                              {formatPaise(c.outstandingPaise)} to come
                            </span>
                          ) : null}
                        </td>
                        <td data-label="Sent" className="px-4 py-2.5 text-muted">
                          {c.submittedOn ? formatDate(c.submittedOn) : '—'}
                          {c.submittedRef ? (
                            <span className="block text-xs">{c.submittedRef}</span>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </Card>

          {d.canRates ? (
            <RatesDialog open={rating} onClose={() => setRating(false)} list={d} />
          ) : null}
          {d.canManage ? (
            <NewClaimDialog
              open={creating}
              onClose={() => setCreating(false)}
              list={d}
              onCreated={setOpen}
            />
          ) : null}
        </>
      )}
      <ClaimSheet id={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function RatesCard({ list, onEdit }: { list: RteClaims; onEdit: () => void }) {
  const own = list.rates.classes.filter((c) => c.amountPaise !== null);
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="text-sm">
        <p className="font-medium">State’s rate per child, {list.year!.label}</p>
        <p className="text-muted">
          {list.rates.defaultPaise === null
            ? own.length
              ? 'Only the classes below have a rate.'
              : 'Not set yet.'
            : `${formatPaise(list.rates.defaultPaise)} a child`}
          {own.length
            ? ` · ${own.map((c) => `${c.label}: ${formatPaise(c.amountPaise!)}`).join(' · ')}`
            : ''}
        </p>
      </div>
      {list.canRates ? (
        <Button variant="outline" size="sm" onClick={onEdit}>
          <Settings2 aria-hidden /> Set rates
        </Button>
      ) : null}
    </Card>
  );
}

function RatesDialog({
  open,
  onClose,
  list,
}: {
  open: boolean;
  onClose: () => void;
  list: RteClaims;
}) {
  const acts = useRteClaimActions();
  const initial = () => ({
    def: list.rates.defaultPaise === null ? '' : paiseToInput(list.rates.defaultPaise),
    classes: Object.fromEntries(
      list.rates.classes.map((c) => [
        c.classId,
        c.amountPaise === null ? '' : paiseToInput(c.amountPaise),
      ]),
    ),
  });
  const [f, setF] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    setF(initial());
    setErrors({});
    // Reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const money = (raw: string) => (raw.trim() === '' ? null : parseRupees(raw.trim()));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const bad: Record<string, string> = {};
    const def = money(f.def);
    if (f.def.trim() && (def === null || def < 1)) bad.def = 'Enter an amount in rupees';
    const classes = list.rates.classes.map((c) => {
      const v = money(f.classes[c.classId] ?? '');
      if ((f.classes[c.classId] ?? '').trim() && (v === null || v < 1))
        bad[c.classId] = 'Enter an amount in rupees';
      return { classId: c.classId, amountPaise: v };
    });
    setErrors(bad);
    if (Object.keys(bad).length) return;
    acts.rates.mutate(
      { yearId: list.year!.id, defaultPaise: def, classes },
      {
        onSuccess: () => {
          toast.success('Rates saved');
          onClose();
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          if (fe.defaultPaise) setErrors({ def: fe.defaultPaise });
          else toast.error(err.message);
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-md"
        title={`State’s rate per child, ${list.year!.label}`}
        description="What the state pays back for each RTE child this year, as notified by your state. A class with its own rate uses that; the rest use the year’s rate. New claims use these; claims already made keep their amounts."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Year’s rate (₹ a child)" error={errors.def} hint="Blank: none">
            {(p) => (
              <Input
                {...p}
                inputMode="decimal"
                value={f.def}
                onChange={(e) => setF((x) => ({ ...x, def: e.target.value }))}
              />
            )}
          </Field>
          {list.rates.classes.length ? (
            <table className="table-cards w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th className="py-2 font-medium">Class</th>
                  <th className="py-2 font-medium">Own rate (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {list.rates.classes.map((c) => (
                  <tr key={c.classId}>
                    <td className="py-2 pr-3">{c.label}</td>
                    <td data-label="Own rate (₹)" className="py-2">
                      <Input
                        aria-label={`Own rate for ${c.label}, in rupees`}
                        aria-invalid={!!errors[c.classId]}
                        inputMode="decimal"
                        placeholder="Year’s rate"
                        className="w-32"
                        value={f.classes[c.classId] ?? ''}
                        onChange={(e) =>
                          setF((x) => ({
                            ...x,
                            classes: { ...x.classes, [c.classId]: e.target.value },
                          }))
                        }
                      />
                      {errors[c.classId] ? (
                        <p className="mt-1 text-xs text-danger">{errors[c.classId]}</p>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          <FormActions>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={acts.rates.isPending}>
              Save
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NewClaimDialog({
  open,
  onClose,
  list,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  list: RteClaims;
  onCreated: (id: string) => void;
}) {
  const acts = useRteClaimActions();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setName(list.data.length ? '' : `${list.year!.label} claim`);
    setError(null);
  }, [open, list.data.length, list.year]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    acts.create.mutate(
      { yearId: list.year!.id, name },
      {
        onSuccess: (c) => {
          toast.success(`${c.number} started`, { description: `${c.children} children` });
          onClose();
          onCreated(c.id);
        },
        onError: (err) => setError(fieldErrors(err).name ?? err.message),
      },
    );
  };
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-md"
        title={`New claim for ${list.year!.label}`}
        description="Lists every child on the RTE register at any time in the year at the state’s rate. Leave out the ones the state won’t accept, or change an amount (for an installment), before you send it."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Name" hint="e.g. First installment" error={error ?? undefined}>
            {(p) => (
              <Input
                {...p}
                autoFocus
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <FormActions>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={acts.create.isPending}>
              Start claim
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Ask =
  | { kind: 'exclude'; lineId: string; name: string }
  | { kind: 'void'; paymentId: string }
  | { kind: 'close' }
  | { kind: 'cancel' };

function ClaimSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useRteClaim(id);
  const acts = useRteClaimActions();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [sending, setSending] = useState(false);
  const c = q.data;
  const draft = c?.status === 'draft' && c.canManage;

  const line = (lineId: string, body: { included?: boolean; amountPaise?: number }) =>
    acts.line.mutate({ id: c!.id, lineId, ...body }, { onError: (e) => toast.error(e.message) });

  return (
    <Dialog open={!!id} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-2xl"
        title={c ? `${c.number} · ${c.name}` : 'Claim'}
        description={c ? `RTE reimbursement for ${c.yearLabel}` : undefined}
      >
        {q.isError ? (
          <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
        ) : !c ? (
          <Skeleton className="h-60" />
        ) : (
          <div className="flex flex-col gap-5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={TONE[c.status]}>{RTE_CLAIM_STATUS_LABEL[c.status]}</Badge>
              <span className="text-muted">
                {c.children} children · {formatPaise(c.totalPaise)} claimed
                {c.status !== 'draft' ? ` · ${formatPaise(c.receivedPaise)} received` : ''}
              </span>
            </div>
            {c.submittedOn ? (
              <p className="text-muted">
                Sent on {formatDate(c.submittedOn)}
                {c.submittedRef ? ` · ${c.submittedRef}` : ''}
                {c.submittedBy ? ` · by ${c.submittedBy}` : ''}
              </p>
            ) : null}
            {c.closeReason ? (
              <p className="rounded-[var(--radius-input)] bg-warning/10 p-3">
                Closed short by {c.closedBy ?? 'the principal'}:{' '}
                {formatPaise(c.totalPaise - c.receivedPaise)} not received. {c.closeReason}
              </p>
            ) : null}
            {c.cancelReason ? (
              <p className="rounded-[var(--radius-input)] bg-surface-2 p-3">
                Cancelled: {c.cancelReason}
              </p>
            ) : null}

            {draft ? (
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" size="sm" onClick={() => setSending(true)}>
                  <Send aria-hidden /> Mark as sent
                </Button>
                <Button variant="outline" size="sm" onClick={() => setAsk({ kind: 'cancel' })}>
                  Cancel claim
                </Button>
              </div>
            ) : null}

            {c.status === 'submitted' && c.canManage ? <PaymentForm claim={c} /> : null}
            {c.status === 'submitted' && (c.canClose || (c.canManage && c.receivedPaise === 0)) ? (
              <div className="flex flex-wrap gap-2">
                {c.canClose && c.receivedPaise > 0 ? (
                  <Button variant="outline" size="sm" onClick={() => setAsk({ kind: 'close' })}>
                    Close short
                  </Button>
                ) : null}
                {c.canManage && c.receivedPaise === 0 ? (
                  <Button variant="outline" size="sm" onClick={() => setAsk({ kind: 'cancel' })}>
                    Cancel claim
                  </Button>
                ) : null}
              </div>
            ) : null}

            {c.payments.length ? (
              <section className="flex flex-col gap-2">
                <h3 className="font-medium">Money received</h3>
                <ul className="divide-y divide-border rounded-[var(--radius-input)] border border-border">
                  {c.payments.map((p) => (
                    <li
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3"
                    >
                      <div className={cn(p.voidedAt && 'text-muted line-through')}>
                        <span className="font-medium tabular-nums">
                          {formatPaise(p.amountPaise)}
                        </span>{' '}
                        on {formatDate(p.receivedOn)}
                        {p.reference ? ` · ${p.reference}` : ''}
                        {p.note ? <span className="block text-xs text-muted">{p.note}</span> : null}
                      </div>
                      {p.voidedAt ? (
                        <span className="text-xs text-muted">Voided: {p.voidReason}</span>
                      ) : c.canManage && (c.status === 'submitted' || c.status === 'received') ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setAsk({ kind: 'void', paymentId: p.id })}
                        >
                          Void
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="flex flex-col gap-2">
              <h3 className="font-medium">Children</h3>
              <TableScroll className="rounded-[var(--radius-input)] border border-border">
                <table className="table-cards w-full min-w-[520px] text-sm">
                  <thead className="border-b border-border text-left text-xs text-muted">
                    <tr>
                      {draft ? (
                        <th className="w-10 px-3 py-2">
                          <span className="sr-only">Claim for</span>
                        </th>
                      ) : null}
                      <th className="px-3 py-2 font-medium">Child</th>
                      <th className="px-3 py-2 font-medium">Class</th>
                      <th className="px-3 py-2 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {c.lines.map((l) => (
                      <tr key={l.id} className={cn(!l.included && 'text-muted')}>
                        {draft ? (
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              aria-label={`Claim for ${l.name}`}
                              className="accent-[var(--color-brand)]"
                              checked={l.included}
                              onChange={(e) =>
                                e.target.checked
                                  ? line(l.id, { included: true })
                                  : setAsk({ kind: 'exclude', lineId: l.id, name: l.name })
                              }
                            />
                          </td>
                        ) : null}
                        <td data-label="Child" className="px-3 py-2">
                          {l.name} <span className="text-xs text-muted">{l.admissionNo}</span>
                          {!l.included && l.excludeReason ? (
                            <span className="block text-xs">Left out: {l.excludeReason}</span>
                          ) : null}
                          {l.included && l.otherClaims.length ? (
                            <span className="block text-xs text-warning">
                              Also on {l.otherClaims.join(', ')}
                            </span>
                          ) : null}
                        </td>
                        <td data-label="Class" className="px-3 py-2">
                          {l.classLabel ?? '—'}
                        </td>
                        <td data-label="Amount" className="px-3 py-2 text-right tabular-nums">
                          {draft && l.included ? (
                            <AmountInput
                              label={`Amount for ${l.name}, in rupees`}
                              paise={l.amountPaise}
                              onSave={(amountPaise) => line(l.id, { amountPaise })}
                            />
                          ) : l.included ? (
                            formatPaise(l.amountPaise)
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </section>
          </div>
        )}
        {c ? (
          <>
            <SendDialog claim={c} open={sending} onClose={() => setSending(false)} />
            <ReasonDialog claim={c} ask={ask} onClose={() => setAsk(null)} />
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Saves on blur or Enter when the amount changed. */
function AmountInput({
  label,
  paise,
  onSave,
}: {
  label: string;
  paise: number;
  onSave: (paise: number) => void;
}) {
  const [v, setV] = useState(paiseToInput(paise));
  useEffect(() => setV(paiseToInput(paise)), [paise]);
  const save = () => {
    const p = parseRupees(v.trim());
    if (p === null || p < 1) {
      toast.error('Enter an amount in rupees');
      setV(paiseToInput(paise));
    } else if (p !== paise) onSave(p);
  };
  return (
    <Input
      aria-label={label}
      inputMode="decimal"
      className="ml-auto w-28 text-right"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          save();
        }
      }}
    />
  );
}

function PaymentForm({ claim }: { claim: RteClaim }) {
  const acts = useRteClaimActions();
  const [f, setF] = useState({ on: todayIst(), amount: '', ref: '', note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const amountPaise = parseRupees(f.amount.trim());
    if (amountPaise === null || amountPaise < 1) {
      setErrors({ amountPaise: 'Enter the amount in rupees' });
      return;
    }
    acts.pay.mutate(
      {
        id: claim.id,
        receivedOn: f.on,
        amountPaise,
        ...(f.ref.trim() ? { reference: f.ref } : {}),
        ...(f.note.trim() ? { note: f.note } : {}),
      },
      {
        onSuccess: (c) => {
          toast.success(
            c.status === 'received'
              ? 'Claim received in full'
              : `${formatPaise(amountPaise)} recorded`,
          );
          setF({ on: todayIst(), amount: '', ref: '', note: '' });
          setErrors({});
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          setErrors(fe);
          if (!Object.keys(fe).length) toast.error(err.message);
        },
      },
    );
  };
  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex flex-col gap-3 rounded-[var(--radius-input)] border border-border p-3"
    >
      <h3 className="font-medium">
        Record money from the state{' '}
        <span className="font-normal text-muted">
          · {formatPaise(claim.outstandingPaise)} still to come
        </span>
      </h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Received on" error={errors.receivedOn}>
          {(p) => (
            <DateInput
              {...p}
              max={todayIst()}
              value={f.on}
              onChange={(iso) => setF((x) => ({ ...x, on: iso }))}
            />
          )}
        </Field>
        <Field label="Amount (₹)" error={errors.amountPaise}>
          {(p) => (
            <Input
              {...p}
              inputMode="decimal"
              placeholder={paiseToInput(claim.outstandingPaise)}
              value={f.amount}
              onChange={(e) => setF((x) => ({ ...x, amount: e.target.value }))}
            />
          )}
        </Field>
        <Field label="UTR / reference" hint="Optional" error={errors.reference}>
          {(p) => (
            <Input
              {...p}
              maxLength={60}
              value={f.ref}
              onChange={(e) => setF((x) => ({ ...x, ref: e.target.value }))}
            />
          )}
        </Field>
      </div>
      <Field label="Note" hint="Optional" error={errors.note}>
        {(p) => (
          <Input
            {...p}
            maxLength={300}
            value={f.note}
            onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))}
          />
        )}
      </Field>
      <div>
        <Button type="submit" variant="primary" size="sm" loading={acts.pay.isPending}>
          <Banknote aria-hidden /> Record payment
        </Button>
      </div>
    </form>
  );
}

function SendDialog({
  claim,
  open,
  onClose,
}: {
  claim: RteClaim;
  open: boolean;
  onClose: () => void;
}) {
  const acts = useRteClaimActions();
  const [on, setOn] = useState(todayIst());
  const [ref, setRef] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = (e: FormEvent) => {
    e.preventDefault();
    acts.submit.mutate(
      { id: claim.id, submittedOn: on, ...(ref.trim() ? { reference: ref } : {}) },
      {
        onSuccess: () => {
          toast.success(`${claim.number} marked as sent`);
          onClose();
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          setErrors(fe);
          if (!Object.keys(fe).length) toast.error(err.message);
        },
      },
    );
  };
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-md"
        title={`Mark ${claim.number} as sent`}
        description={`${claim.children} children, ${formatPaise(claim.totalPaise)}. Once sent, the children and amounts can’t change.`}
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Sent on" error={errors.submittedOn}>
            {(p) => <DateInput {...p} max={todayIst()} value={on} onChange={(iso) => setOn(iso)} />}
          </Field>
          <Field label="Portal reference" hint="Optional" error={errors.reference}>
            {(p) => (
              <Input {...p} maxLength={60} value={ref} onChange={(e) => setRef(e.target.value)} />
            )}
          </Field>
          <FormActions>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={acts.submit.isPending}>
              Mark as sent
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const ASK_TEXT: Record<Ask['kind'], { title: string; label: string; button: string }> = {
  exclude: { title: 'Leave out', label: 'Why they’re left out', button: 'Leave out' },
  void: { title: 'Void this payment', label: 'Why it’s voided', button: 'Void payment' },
  close: { title: 'Close short', label: 'Why the rest won’t come', button: 'Close short' },
  cancel: { title: 'Cancel this claim', label: 'Why it’s cancelled', button: 'Cancel claim' },
};

function ReasonDialog({
  claim,
  ask,
  onClose,
}: {
  claim: RteClaim;
  ask: Ask | null;
  onClose: () => void;
}) {
  const acts = useRteClaimActions();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setReason('');
    setError(null);
  }, [ask]);
  if (!ask) return null;
  const t = ASK_TEXT[ask.kind];
  const done = {
    onSuccess: () => onClose(),
    onError: (err: Error) => {
      const fe = fieldErrors(err);
      setError(fe.reason ?? fe.excludeReason ?? err.message);
    },
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) {
      setError('At least 3 characters');
      return;
    }
    if (ask.kind === 'exclude')
      acts.line.mutate(
        { id: claim.id, lineId: ask.lineId, included: false, excludeReason: reason },
        done,
      );
    else if (ask.kind === 'void')
      acts.voidPayment.mutate({ id: claim.id, paymentId: ask.paymentId, reason }, done);
    else if (ask.kind === 'close') acts.close.mutate({ id: claim.id, reason }, done);
    else acts.cancel.mutate({ id: claim.id, reason }, done);
  };
  const pending =
    acts.line.isPending ||
    acts.voidPayment.isPending ||
    acts.close.isPending ||
    acts.cancel.isPending;
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-md"
        title={ask.kind === 'exclude' ? `${t.title} ${ask.name}` : t.title}
        description={
          ask.kind === 'close'
            ? `${formatPaise(claim.totalPaise - claim.receivedPaise)} of ${claim.number} will be recorded as not received.`
            : undefined
        }
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label={t.label} error={error ?? undefined}>
            {(p) => (
              <Input
                {...p}
                autoFocus
                maxLength={200}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Field>
          <FormActions>
            <Button type="button" variant="outline" onClick={onClose}>
              Back
            </Button>
            <Button
              type="submit"
              variant={ask.kind === 'exclude' ? 'primary' : 'destructive'}
              loading={pending}
            >
              {t.button}
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}
