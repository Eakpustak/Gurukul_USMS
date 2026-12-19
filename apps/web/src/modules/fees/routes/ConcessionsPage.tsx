import { Link } from '@tanstack/react-router';
import { BadgePercent, Check, Plus, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CONCESSION_KIND_LABEL,
  CONCESSION_KINDS,
  CONCESSION_STATUSES,
  concessionOffPaise,
  formatPaise,
  formatPercentBp,
  parsePercent,
  parseRupees,
  type ConcessionKind,
  type ConcessionMode,
  type ConcessionStatus,
  type FeeConcession,
  type FeeConcessionList,
  type FeeSettings,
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
  Switch,
  toast,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { formatIst } from '../../../lib/format';
import {
  useAddConcession,
  useCancelConcession,
  useConcessions,
  useDecideConcession,
  useSaveFeeSettings,
  useStudentFees,
  useStudentSearch,
} from '../api';

// Module routes are registered at runtime, so they aren't in the router's typed path union.
const STRUCTURE_PAGE: string = '/fees/structure';
const INSTALLMENTS_PAGE: string = '/fees/installments';
const ADJUSTMENTS_PAGE: string = '/fees/adjustments';

const STATUS_LABEL: Record<ConcessionStatus, string> = {
  pending: 'Waiting',
  approved: 'Approved',
  rejected: 'Not approved',
  cancelled: 'Cancelled',
};
const STATUS_TONE = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'outline',
} as const;

const valueText = (mode: ConcessionMode, value: number) =>
  mode === 'percent' ? `${formatPercentBp(value)} off` : `${formatPaise(value)} off each charge`;

const fieldErrors = (err: unknown): Record<string, string> => {
  if (!(err instanceof ApiError)) return {};
  const list = (err.problem.errors ?? []) as Array<{ path?: string; message: string }>;
  return Object.fromEntries(
    list.map((e) => [String(e.path ?? '').replace(/^\/?(body\.)?/, ''), e.message]),
  );
};

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export default function ConcessionsPage() {
  const [yearId, setYearId] = useState<string | undefined>();
  const [status, setStatus] = useState<ConcessionStatus>('pending');
  const q = useConcessions({ yearId, status });
  const [adding, setAdding] = useState(false);
  const [deciding, setDeciding] = useState<FeeConcession | null>(null);
  const [cancelling, setCancelling] = useState<FeeConcession | null>(null);
  const me = useAuth().user?.id;
  const l = q.data;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Concessions</h1>
          <p className="text-muted">
            Sibling, staff ward, RTE, merit and other concessions: a % or a ₹ amount off each charge
            of the heads chosen, for one academic year.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {l && l.years.length > 1 ? (
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted">Academic year</span>
              <select
                value={l.year?.id ?? ''}
                onChange={(e) => setYearId(e.target.value)}
                className={cn(inputClass, 'h-9 min-w-36')}
              >
                {l.years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.label}
                    {y.isCurrent ? ' (current)' : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <Button asChild variant="outline" size="sm">
            <Link to={STRUCTURE_PAGE}>Fee structure</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to={INSTALLMENTS_PAGE}>Installments</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to={ADJUSTMENTS_PAGE}>Charges &amp; reductions</Link>
          </Button>
          {l?.canWrite && l.year ? (
            <Button variant="primary" size="sm" onClick={() => setAdding(true)}>
              <Plus /> Add concession
            </Button>
          ) : null}
        </div>
      </header>

      {q.isLoading ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      ) : q.error ? (
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : !l ? null : !l.year ? (
        <Card>
          <EmptyState icon={<BadgePercent />} title="No academic year yet">
            Concessions are given for an academic year. Add one in Settings first.
          </EmptyState>
        </Card>
      ) : (
        <>
          <RulesCard list={l} />

          <div role="tablist" aria-label="Concession status" className="flex flex-wrap gap-1.5">
            {CONCESSION_STATUSES.map((s) => (
              <button
                key={s}
                role="tab"
                type="button"
                aria-selected={status === s}
                onClick={() => setStatus(s)}
                className={cn(
                  'inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-sm transition-colors',
                  status === s
                    ? 'border-accent bg-accent/10 font-medium'
                    : 'border-border text-muted hover:text-text',
                )}
              >
                {STATUS_LABEL[s]}
                <span className="tabular text-xs">{l.counts[s] ?? 0}</span>
              </button>
            ))}
          </div>

          {l.data.length === 0 ? (
            <Card>
              <EmptyState
                icon={<BadgePercent />}
                title={`Nothing ${STATUS_LABEL[status].toLowerCase()}`}
              >
                {status === 'pending'
                  ? l.settings.concessionApproval
                    ? 'New concessions wait here for approval.'
                    : 'Concessions apply as soon as they are added, so nothing waits here.'
                  : `No ${STATUS_LABEL[status].toLowerCase()} concessions in ${l.year.label}.`}
              </EmptyState>
            </Card>
          ) : (
            <ul className="flex flex-col gap-3" aria-label={`${STATUS_LABEL[status]} concessions`}>
              {l.data.map((c) => (
                <ConcessionRow
                  key={c.id}
                  c={c}
                  canDecide={l.canApprove && c.status === 'pending' && c.requestedById !== me}
                  ownPending={l.canApprove && c.status === 'pending' && c.requestedById === me}
                  canCancel={l.canWrite && (c.status === 'pending' || c.status === 'approved')}
                  onDecide={() => setDeciding(c)}
                  onCancel={() => setCancelling(c)}
                />
              ))}
            </ul>
          )}

          <AddDialog
            open={adding}
            list={l}
            onClose={() => setAdding(false)}
            onAdded={(s) => setStatus(s)}
          />
          <DecideDialog concession={deciding} onClose={() => setDeciding(null)} />
          <CancelDialog concession={cancelling} onClose={() => setCancelling(null)} />
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- rules */

function RulesCard({ list }: { list: FeeConcessionList }) {
  const save = useSaveFeeSettings();
  const s = list.settings;
  const put = (next: FeeSettings) =>
    save.mutate(next, {
      onSuccess: () => toast.success('Concession rules saved'),
      onError: (err) => toast.error("Rules weren't saved", { description: err.message }),
    });

  return (
    <Card className="grid gap-4 p-4 sm:grid-cols-2">
      <div className="flex items-start justify-between gap-4">
        <span className="flex flex-col">
          <span id="rule-approval" className="text-sm font-medium">
            Principal approves each concession
          </span>
          <span className="text-xs text-muted">
            {s.concessionApproval
              ? 'New concessions wait until someone else approves them.'
              : "The accountant's entry applies at once (still in the audit log)."}
          </span>
        </span>
        {list.canApprove ? (
          <Switch
            aria-labelledby="rule-approval"
            checked={s.concessionApproval}
            disabled={save.isPending}
            onCheckedChange={(v) => put({ ...s, concessionApproval: v })}
          />
        ) : (
          <Badge tone="outline">{s.concessionApproval ? 'On' : 'Off'}</Badge>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="rule-stacking" className="text-sm font-medium">
          Several concessions on one head
        </label>
        {list.canApprove ? (
          <select
            id="rule-stacking"
            value={s.concessionStacking}
            disabled={save.isPending}
            onChange={(e) =>
              put({ ...s, concessionStacking: e.target.value as FeeSettings['concessionStacking'] })
            }
            className={cn(inputClass, 'h-9')}
          >
            <option value="stack">Add them up (% first, then ₹; never below ₹0)</option>
            <option value="biggest">Only the biggest one applies</option>
          </select>
        ) : (
          <span id="rule-stacking" className="text-sm text-muted">
            {s.concessionStacking === 'stack'
              ? 'Added up: % first, then ₹, never below ₹0'
              : 'Only the biggest one applies'}
          </span>
        )}
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------- list row */

function ConcessionRow({
  c,
  canDecide,
  ownPending,
  canCancel,
  onDecide,
  onCancel,
}: {
  c: FeeConcession;
  canDecide: boolean;
  ownPending: boolean;
  canCancel: boolean;
  onDecide: () => void;
  onCancel: () => void;
}) {
  return (
    <li>
      <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{c.student.name}</span>
            <span className="text-sm text-muted">
              {c.student.admissionNo}
              {c.student.classLabel ? ` · ${c.student.classLabel}` : ''}
            </span>
            <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>
          </div>
          <p className="text-sm">
            <span className="font-medium">{CONCESSION_KIND_LABEL[c.kind]}</span>:{' '}
            {valueText(c.mode, c.value)} on {c.heads.map((h) => h.name).join(', ')}
            <span className="text-muted">
              {' '}
              · about <span className="tabular">{formatPaise(c.yearlyOffPaise)}</span> a year
            </span>
          </p>
          <p className="text-sm text-muted">“{c.reason}”</p>
          <p className="text-xs text-muted">
            Added{c.requestedBy ? ` by ${c.requestedBy}` : ''} · {formatIst(c.requestedAt)}
            {c.decidedAt && c.status !== 'pending'
              ? ` · ${c.status === 'rejected' ? 'Declined' : 'Approved'}${c.decidedBy ? ` by ${c.decidedBy}` : ''}${c.decisionNote ? `: “${c.decisionNote}”` : ''}`
              : ''}
            {c.cancelledAt
              ? ` · Cancelled${c.cancelledBy ? ` by ${c.cancelledBy}` : ''}${c.cancelNote ? `: “${c.cancelNote}”` : ''}`
              : ''}
          </p>
          {ownPending ? (
            <p className="text-xs text-muted">You added this, so someone else must approve it.</p>
          ) : null}
        </div>
        {canDecide || canCancel ? (
          <div className="flex shrink-0 flex-wrap gap-2">
            {canDecide ? (
              <Button size="sm" variant="primary" onClick={onDecide}>
                Review
              </Button>
            ) : null}
            {canCancel ? (
              <Button size="sm" variant="ghost" onClick={onCancel}>
                Cancel concession
              </Button>
            ) : null}
          </div>
        ) : null}
      </Card>
    </li>
  );
}

/* ---------------------------------------------------------------- add */

function AddDialog({
  open,
  list,
  onClose,
  onAdded,
}: {
  open: boolean;
  list: FeeConcessionList;
  onClose: () => void;
  onAdded: (status: ConcessionStatus) => void;
}) {
  const year = list.year!;
  const [search, setSearch] = useState('');
  const [student, setStudent] = useState<{ id: string; name: string } | null>(null);
  const [kind, setKind] = useState<ConcessionKind>('sibling');
  const [mode, setMode] = useState<ConcessionMode>('percent');
  const [value, setValue] = useState('');
  const [headIds, setHeadIds] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const q = useDebounced(search.trim());
  const results = useStudentSearch(student ? '' : q);
  const fees = useStudentFees(student?.id, year.id);
  const add = useAddConcession();

  useEffect(() => {
    if (!open) return;
    setSearch('');
    setStudent(null);
    setKind('sibling');
    setMode('percent');
    setValue('');
    setHeadIds([]);
    setReason('');
    setErrors({});
    setFormError(null);
  }, [open]);

  const parsed = mode === 'percent' ? parsePercent(value) : parseRupees(value);
  const preview = useMemo(() => {
    if (!fees.data || !parsed) return null;
    return fees.data.heads
      .filter((h) => headIds.includes(h.headId))
      .reduce(
        (sum, h) =>
          sum +
          concessionOffPaise(h.amountPaise, [{ mode, value: parsed }], 'stack') * h.periodsPerYear,
        0,
      );
  }, [fees.data, headIds, mode, parsed]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!student) local.studentId = 'Find and choose the student';
    if (!parsed)
      local.value =
        mode === 'percent' ? 'A % from 0.01 to 100, like 15 or 12.5' : 'Rupees, like 500 or 250.50';
    if (!headIds.length) local.headIds = 'Choose at least one fee head';
    if (reason.trim().length < 3) local.reason = 'Say why, in a few words';
    if (Object.keys(local).length) return setErrors(local);
    setErrors({});
    add.mutate(
      { studentId: student!.id, yearId: year.id, kind, mode, value: parsed!, headIds, reason },
      {
        onSuccess: (c) => {
          toast.success(
            c.status === 'pending'
              ? `Concession for ${c.student.name} sent for approval`
              : `Concession for ${c.student.name} applied`,
            {
              description: `${valueText(c.mode, c.value)} · about ${formatPaise(c.yearlyOffPaise)} a year`,
            },
          );
          onAdded(c.status);
          onClose();
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          const mapped = Object.fromEntries(
            Object.entries(fe).map(([k, v]) => [k.startsWith('headIds') ? 'headIds' : k, v]),
          );
          setErrors(mapped);
          setFormError(Object.keys(mapped).length ? null : err.message);
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent variant="sheet" title={`Add a concession · ${year.label}`}>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          {student ? (
            <div className="flex items-center justify-between gap-3 rounded-[var(--radius-input)] border border-border p-3">
              <span className="flex flex-col">
                <span className="text-sm font-medium">{student.name}</span>
                <span className="text-xs text-muted">
                  {fees.data?.class
                    ? `${fees.data.class.label} ${fees.data.class.sectionName} · ${formatPaise(fees.data.grossYearlyPaise)} a year`
                    : fees.isLoading
                      ? 'Loading fees…'
                      : `Not in a class in ${year.label}`}
                </span>
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setStudent(null);
                  setHeadIds([]);
                }}
              >
                Change
              </Button>
            </div>
          ) : (
            <Field label="Student" hint="Name or admission no." error={errors.studentId}>
              {(p) => (
                <div className="flex flex-col gap-2">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                      aria-hidden
                    />
                    <Input
                      {...p}
                      autoFocus
                      className="pl-9"
                      value={search}
                      autoComplete="off"
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  {q.length >= 2 ? (
                    <ul className="flex flex-col rounded-[var(--radius-input)] border border-border">
                      {results.isLoading ? (
                        <li className="p-3 text-sm text-muted">Searching…</li>
                      ) : results.data?.data.length ? (
                        results.data.data.map((s) => (
                          <li key={s.id}>
                            <button
                              type="button"
                              className="flex w-full flex-col items-start border-b border-border/70 px-3 py-2 text-left last:border-0 hover:bg-surface-2"
                              onClick={() => setStudent({ id: s.id, name: s.name })}
                            >
                              <span className="text-sm font-medium">{s.name}</span>
                              <span className="text-xs text-muted">
                                {s.admissionNo}
                                {s.placement
                                  ? ` · ${s.placement.classLabel} ${s.placement.sectionName}`
                                  : ''}
                              </span>
                            </button>
                          </li>
                        ))
                      ) : (
                        <li className="p-3 text-sm text-muted">No student matches “{q}”.</li>
                      )}
                    </ul>
                  ) : null}
                </div>
              )}
            </Field>
          )}

          <Field label="Kind" error={errors.kind}>
            {(p) => (
              <select
                {...p}
                value={kind}
                onChange={(e) => setKind(e.target.value as ConcessionKind)}
                className={inputClass}
              >
                {CONCESSION_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {CONCESSION_KIND_LABEL[k]}
                  </option>
                ))}
              </select>
            )}
          </Field>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Amount off</legend>
            <div className="flex gap-1.5" role="radiogroup" aria-label="Percent or rupees">
              {(['percent', 'flat'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  onClick={() => setMode(m)}
                  className={cn(
                    'h-8 rounded-full border px-3 text-sm',
                    mode === m
                      ? 'border-accent bg-accent/10 font-medium'
                      : 'border-border text-muted',
                  )}
                >
                  {m === 'percent' ? '% of each charge' : '₹ off each charge'}
                </button>
              ))}
            </div>
            <Field label={mode === 'percent' ? 'Percent' : 'Rupees'} error={errors.value}>
              {(p) => (
                <div className="relative">
                  <span
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                    aria-hidden
                  >
                    {mode === 'percent' ? '%' : '₹'}
                  </span>
                  <Input
                    {...p}
                    inputMode="decimal"
                    autoComplete="off"
                    className="pl-7 text-right tabular"
                    placeholder={mode === 'percent' ? '15' : '500'}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                  />
                </div>
              )}
            </Field>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">On these heads</legend>
            {!student ? (
              <p className="text-sm text-muted">Choose the student first.</p>
            ) : fees.data && fees.data.heads.length === 0 ? (
              <p className="text-sm text-muted">
                {fees.data.class
                  ? `${fees.data.class.label} has no fees set for ${year.label}.`
                  : `The student isn't in a class in ${year.label}.`}
              </p>
            ) : (
              fees.data?.heads.map((h) => (
                <label
                  key={h.headId}
                  className="flex items-center justify-between gap-3 rounded-[var(--radius-input)] border border-border px-3 py-2"
                >
                  <span className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--color-accent)]"
                      checked={headIds.includes(h.headId)}
                      onChange={(e) =>
                        setHeadIds((ids) =>
                          e.target.checked ? [...ids, h.headId] : ids.filter((x) => x !== h.headId),
                        )
                      }
                    />
                    {h.name}
                  </span>
                  <span className="text-xs text-muted tabular">
                    {formatPaise(h.amountPaise)} × {h.periodsPerYear}
                  </span>
                </label>
              ))
            )}
            {errors.headIds ? (
              <p className="text-sm text-danger" role="alert">
                {errors.headIds}
              </p>
            ) : null}
          </fieldset>

          <Field label="Reason" hint='e.g. "Elder sister in Class 8"' error={errors.reason}>
            {(p) => (
              <textarea
                {...p}
                rows={2}
                maxLength={200}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className={cn(inputClass, 'min-h-16 py-2')}
              />
            )}
          </Field>

          <div
            className="flex items-baseline justify-between border-t border-border pt-3"
            aria-live="polite"
          >
            <span className="text-sm text-muted">This concession alone</span>
            <span className="text-lg font-semibold tabular">
              {preview !== null ? `${formatPaise(preview)} a year` : '—'}
            </span>
          </div>
          <p className="text-xs text-muted">
            {list.settings.concessionApproval
              ? 'It waits for the principal before it applies.'
              : 'It applies as soon as you add it.'}{' '}
            {list.settings.concessionStacking === 'stack'
              ? 'With other concessions on the same head, they add up.'
              : 'With other concessions on the same head, only the biggest applies.'}
          </p>

          {formError ? (
            <p
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
            >
              {formError}
            </p>
          ) : null}
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={add.isPending}>
              {list.settings.concessionApproval ? 'Send for approval' : 'Add concession'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- decide / cancel */

function DecideDialog({
  concession: c,
  onClose,
}: {
  concession: FeeConcession | null;
  onClose: () => void;
}) {
  const [note, setNote] = useState('');
  const decide = useDecideConcession();
  useEffect(() => setNote(''), [c]);
  const go = (decision: 'approve' | 'reject') =>
    c &&
    decide.mutate(
      { id: c.id, body: { decision, note: note.trim() || null } },
      {
        onSuccess: () => {
          toast.success(
            decision === 'approve'
              ? `Concession for ${c.student.name} approved`
              : `Concession for ${c.student.name} declined`,
          );
          onClose();
        },
        onError: (err) => toast.error('Not saved', { description: err.message }),
      },
    );

  return (
    <Dialog open={c !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={c ? `Concession for ${c.student.name}` : 'Concession'}
        description={
          c
            ? `${CONCESSION_KIND_LABEL[c.kind]}: ${valueText(c.mode, c.value)} on ${c.heads.map((h) => h.name).join(', ')}, about ${formatPaise(c.yearlyOffPaise)} a year. “${c.reason}”`
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            <Button variant="outline" loading={decide.isPending} onClick={() => go('reject')}>
              <X /> Decline
            </Button>
            <Button variant="primary" loading={decide.isPending} onClick={() => go('approve')}>
              <Check /> Approve
            </Button>
          </>
        }
      >
        <Field label="Note (optional)" hint="The accountant sees it.">
          {(p) => (
            <textarea
              {...p}
              rows={2}
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className={cn(inputClass, 'min-h-16 py-2')}
            />
          )}
        </Field>
      </DialogContent>
    </Dialog>
  );
}

function CancelDialog({
  concession: c,
  onClose,
}: {
  concession: FeeConcession | null;
  onClose: () => void;
}) {
  const [note, setNote] = useState('');
  const cancel = useCancelConcession();
  useEffect(() => setNote(''), [c]);
  return (
    <Dialog open={c !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={c ? `Cancel the concession for ${c.student.name}?` : 'Cancel concession?'}
        description="It stops applying and stays on record as cancelled. To change one, cancel it and add a new one."
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              loading={cancel.isPending}
              onClick={() =>
                c &&
                cancel.mutate(
                  { id: c.id, body: { note: note.trim() || null } },
                  {
                    onSuccess: () => {
                      toast.success(`Concession for ${c.student.name} cancelled`);
                      onClose();
                    },
                    onError: (err) => toast.error('Not cancelled', { description: err.message }),
                  },
                )
              }
            >
              Cancel concession
            </Button>
          </>
        }
      >
        <Field label="Why (optional)">
          {(p) => (
            <textarea
              {...p}
              rows={2}
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className={cn(inputClass, 'min-h-16 py-2')}
            />
          )}
        </Field>
      </DialogContent>
    </Dialog>
  );
}
