import { Link } from '@tanstack/react-router';
import { CalendarClock, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  FEE_DUE_EARLY_DAYS,
  FEE_FREQUENCY_LABEL,
  FEE_PLAN_EVERY,
  FEES_PERMISSIONS,
  formatPaise,
  spreadPeriods,
  type FeeInstallment,
  type FeePlan,
  type FeePlanEvery,
  type FeePlanHead,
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
  Select,
  DateInput,
  FormActions,
  TableScroll,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useCan } from '../../../lib/bootstrap';
import { formatDate } from '../../../lib/format';
import LateFineCard from '../LateFineCard';
import RaiseDuesDialog from '../RaiseDuesDialog';
import {
  useCreateInstallment,
  useDeleteInstallment,
  useFeePlan,
  useQuickInstallments,
  useSaveHeadPlan,
  useUpdateInstallment,
} from '../api';

// Module routes are registered at runtime, so they aren't in the router's typed path union.
const STRUCTURE_PAGE: string = '/fees/structure';
const YEAR_END_PAGE: string = '/fees/year-end';
const CONCESSIONS_PAGE: string = '/fees/concessions';
const CLASSES_PAGE: string = '/classes';
const YEARS_PAGE: string = '/settings';

const EVERY_LABEL: Record<FeePlanEvery, string> = {
  month: 'Every month',
  quarter: 'Every quarter',
  half_year: 'Every half-year',
  year: 'Once for the year',
};

const fieldErrors = (err: unknown): Record<string, string> => {
  if (!(err instanceof ApiError)) return {};
  const list = (err.problem.errors ?? []) as Array<{ path?: string; message: string }>;
  return Object.fromEntries(
    list.map((e) => [String(e.path ?? '').replace(/^\/?(body\.)?/, ''), e.message]),
  );
};

const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const times = (n: number) => (n === 1 ? 'once' : `${n} times`);

function PlanStatus({ head }: { head: FeePlanHead }) {
  if (head.plannedPeriods === head.periodsPerYear) return <Badge tone="success">Planned</Badge>;
  if (head.plannedPeriods === 0) return <Badge tone="outline">Not planned</Badge>;
  return (
    <Badge tone="warning">
      {head.plannedPeriods} of {head.periodsPerYear}
    </Badge>
  );
}

export default function InstallmentsPage() {
  const [yearId, setYearId] = useState<string | undefined>();
  const q = useFeePlan(yearId);
  const canConcessions = useCan(FEES_PERMISSIONS.concessionRead);
  const [editing, setEditing] = useState<FeeInstallment | 'new' | null>(null);
  const [deleting, setDeleting] = useState<FeeInstallment | null>(null);
  const [raising, setRaising] = useState<FeeInstallment | null>(null);
  const canRaise = useCan(FEES_PERMISSIONS.duesRaise);
  const [planning, setPlanning] = useState<FeePlanHead | null>(null);
  const p = q.data;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Installments</h1>
          <p className="text-muted">
            When fees fall due in the year, and which charges each installment collects.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {p && p.years.length > 1 ? (
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted">Academic year</span>
              <Select
                value={p.year?.id ?? ''}
                onChange={(e) => setYearId(e.target.value)}
                className="h-9 min-w-36"
              >
                {p.years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.label}
                    {y.isCurrent ? ' (current)' : ''}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
          <Button asChild variant="outline" size="sm">
            <Link to={STRUCTURE_PAGE}>Fee structure</Link>
          </Button>
          {canConcessions ? (
            <Button asChild variant="outline" size="sm">
              <Link to={CONCESSIONS_PAGE}>Concessions</Link>
            </Button>
          ) : null}
          {canRaise ? (
            <Button asChild variant="outline" size="sm">
              <Link to={YEAR_END_PAGE}>Year end</Link>
            </Button>
          ) : null}
        </div>
      </header>

      {q.isLoading ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : q.error ? (
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : !p ? null : !p.year ? (
        <Card>
          <EmptyState
            icon={<CalendarClock />}
            title="No academic year yet"
            action={
              <Button asChild variant="outline">
                <Link to={YEARS_PAGE}>Open settings</Link>
              </Button>
            }
          >
            Installments belong to an academic year. Add one in Settings first.
          </EmptyState>
        </Card>
      ) : (
        <>
          <InstallmentsCard
            plan={p}
            onAdd={() => setEditing('new')}
            onEdit={setEditing}
            onDelete={setDeleting}
            onRaise={setRaising}
            canRaise={canRaise}
          />
          {p.installments.length ? (
            <>
              <HeadsCard plan={p} onPlan={setPlanning} />
              {canConcessions ? <LateFineCard /> : null}
              <ClassesCard plan={p} />
            </>
          ) : null}
          <InstallmentDialog installment={editing} plan={p} onClose={() => setEditing(null)} />
          <DeleteInstallmentDialog installment={deleting} onClose={() => setDeleting(null)} />
          <RaiseDuesDialog installment={raising} onClose={() => setRaising(null)} />
          <HeadPlanDialog head={planning} plan={p} onClose={() => setPlanning(null)} />
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- installments */

function InstallmentsCard({
  plan,
  onAdd,
  onEdit,
  onDelete,
  onRaise,
  canRaise,
}: {
  plan: FeePlan;
  onRaise: (i: FeeInstallment) => void;
  canRaise: boolean;
  onAdd: () => void;
  onEdit: (i: FeeInstallment) => void;
  onDelete: (i: FeeInstallment) => void;
}) {
  const year = plan.year!;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div>
          <h2 className="text-lg font-semibold">Installments · {year.label}</h2>
          <p className="text-sm text-muted">
            {formatDate(year.startDate)} – {formatDate(year.endDate)}. Each has a name and a due
            date.
          </p>
        </div>
        {plan.canManage && plan.installments.length ? (
          <Button variant="outline" onClick={onAdd}>
            <Plus /> Add installment
          </Button>
        ) : null}
      </div>
      {plan.installments.length === 0 ? (
        plan.canManage ? (
          <QuickSetup plan={plan} onAddOne={onAdd} />
        ) : (
          <EmptyState icon={<CalendarClock />} title={`No installments in ${year.label}`}>
            The accountant hasn't set up this year's installments yet.
          </EmptyState>
        )
      ) : (
        <TableScroll>
          <table className="table-cards w-full text-left text-sm">
            <caption className="sr-only">Installments for {year.label}</caption>
            <thead>
              <tr className="border-b border-border text-xs text-muted">
                <th className="h-10 px-4 font-medium">Installment</th>
                <th className="h-10 px-4 font-medium">Due on</th>
                <th className="h-10 px-4 text-right font-medium">Heads</th>
                <th className="h-10 px-4 text-right font-medium">Dues raised</th>
                {plan.canManage || canRaise ? (
                  <th className="h-10 w-24 px-4">
                    <span className="sr-only">Actions</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {plan.installments.map((i) => (
                <tr key={i.id} className="border-b border-border/70 last:border-0">
                  <td className="h-12 px-4 font-medium">{i.name}</td>
                  <td data-label="Due on" className="whitespace-nowrap px-4 tabular">
                    {formatDate(i.dueOn)}
                  </td>
                  <td data-label="Heads" className="px-4 text-right tabular">
                    {i.headCount}
                  </td>
                  <td
                    data-label="Dues raised"
                    className="whitespace-nowrap px-4 text-right tabular"
                  >
                    {i.raisedCount ? (
                      <>
                        {formatPaise(i.raisedPaise)}
                        <span className="block text-xs text-muted">
                          {i.raisedCount} student{i.raisedCount === 1 ? '' : 's'}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted">Not yet</span>
                    )}
                  </td>
                  {plan.canManage || canRaise ? (
                    <td className="whitespace-nowrap px-2 text-right">
                      {canRaise ? (
                        <Button size="sm" variant="outline" onClick={() => onRaise(i)}>
                          {i.raisedCount ? 'Raise for new students' : 'Raise dues'}
                        </Button>
                      ) : null}
                      {plan.canManage ? (
                        <>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Edit ${i.name}`}
                            onClick={() => onEdit(i)}
                          >
                            <Pencil />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Delete ${i.name}`}
                            className="hover:text-danger"
                            onClick={() => onDelete(i)}
                            disabled={i.raisedCount > 0}
                            title={i.raisedCount ? 'Dues have been raised for it' : undefined}
                          >
                            <Trash2 />
                          </Button>
                        </>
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
  );
}

function QuickSetup({ plan, onAddOne }: { plan: FeePlan; onAddOne: () => void }) {
  const [every, setEvery] = useState<FeePlanEvery>('month');
  const [dueDay, setDueDay] = useState('10');
  const [error, setError] = useState<string | null>(null);
  const quick = useQuickInstallments();
  const year = plan.year!;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const day = Number(dueDay);
    if (!Number.isInteger(day) || day < 1 || day > 28) return setError('A day from 1 to 28');
    setError(null);
    quick.mutate(
      { yearId: year.id, every, dueDay: day },
      {
        onSuccess: (r) =>
          toast.success(`${r.installments.length} installments added`, {
            description: 'Now say which charges fall in each.',
          }),
        onError: (err) => toast.error("Installments weren't added", { description: err.message }),
      },
    );
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 p-4 sm:p-6">
      <div className="flex flex-col gap-1">
        <h3 className="font-medium">Set up {year.label} in one go</h3>
        <p className="text-sm text-muted">
          Makes one installment per period from the month the year starts. You can rename, re-date
          or delete any of them afterwards.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
        <Field label="Collect">
          {(f) => (
            <Select {...f} value={every} onChange={(e) => setEvery(e.target.value as FeePlanEvery)}>
              {FEE_PLAN_EVERY.map((v) => (
                <option key={v} value={v}>
                  {EVERY_LABEL[v]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Due on day" error={error ?? undefined}>
          {(f) => (
            <Input
              {...f}
              inputMode="numeric"
              value={dueDay}
              onChange={(e) => setDueDay(e.target.value)}
              className="tabular"
            />
          )}
        </Field>
        <Button type="submit" variant="primary" loading={quick.isPending}>
          Make installments
        </Button>
      </div>
      <p className="text-sm text-muted">
        Or{' '}
        <button type="button" className="underline" onClick={onAddOne}>
          add installments one at a time
        </button>
        .
      </p>
    </form>
  );
}

/* ---------------------------------------------------------------- heads × installments */

function HeadsCard({ plan, onPlan }: { plan: FeePlan; onPlan: (h: FeePlanHead) => void }) {
  if (!plan.heads.length)
    return (
      <Card className="p-4 text-sm text-muted">
        Add fee heads on the{' '}
        <Link to={STRUCTURE_PAGE} className="underline">
          fee structure
        </Link>{' '}
        page, then place their charges here.
      </Card>
    );
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-border p-4">
        <h2 className="text-lg font-semibold">Charges in each installment</h2>
        <p className="text-sm text-muted">
          How many of a head's charges each installment collects. They must add up to the head's
          charges in a year (monthly 12, quarterly 4, half-yearly 2, yearly or on joining 1).
        </p>
      </div>
      <TableScroll>
        <table className="table-cards w-full text-left text-sm">
          <caption className="sr-only">Charges of each fee head per installment</caption>
          <thead>
            <tr className="border-b border-border text-xs text-muted">
              <th className="sticky left-0 h-10 bg-surface-1 px-4 font-medium">Head</th>
              {plan.installments.map((i) => (
                <th key={i.id} className="h-10 whitespace-nowrap px-3 text-right font-medium">
                  {i.name}
                </th>
              ))}
              <th className="h-10 px-4 font-medium">Plan</th>
              {plan.canManage ? (
                <th className="h-10 w-12 px-2">
                  <span className="sr-only">Actions</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {plan.heads.map((h) => {
              const at = new Map(h.plan.map((l) => [l.installmentId, l.periods]));
              return (
                <tr
                  key={h.id}
                  className={cn(
                    'border-b border-border/70 last:border-0',
                    !h.active && 'text-muted',
                  )}
                >
                  <td className="sticky left-0 h-12 whitespace-nowrap bg-surface-1 px-4">
                    <span className="font-medium">{h.name}</span>
                    <span className="block text-xs text-muted">
                      {FEE_FREQUENCY_LABEL[h.frequency]}
                    </span>
                  </td>
                  {plan.installments.map((i) => {
                    const n = at.get(i.id);
                    return (
                      <td
                        data-label={i.name}
                        key={i.id}
                        className={cn('px-3 text-right tabular', !n && 'text-muted')}
                      >
                        {n ? `×${n}` : '—'}
                      </td>
                    );
                  })}
                  <td data-label="Plan" className="whitespace-nowrap px-4">
                    <PlanStatus head={h} />
                  </td>
                  {plan.canManage ? (
                    <td className="px-2 text-right">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Place the charges of ${h.name}`}
                        onClick={() => onPlan(h)}
                      >
                        <Pencil />
                      </Button>
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
    </Card>
  );
}

/* ---------------------------------------------------------------- classes × installments */

function ClassesCard({ plan }: { plan: FeePlan }) {
  const year = plan.year!;
  const anyUnplanned = plan.classes.some((c) => c.unplannedPaise > 0);
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-border p-4">
        <h2 className="text-lg font-semibold">What each class pays</h2>
        <p className="text-sm text-muted">
          Per installment, from the class fees and the plan above.
          {anyUnplanned ? ' "Not placed" is the part of the year no installment collects yet.' : ''}
        </p>
      </div>
      {plan.classes.length === 0 ? (
        <EmptyState
          icon={<CalendarClock />}
          title={`No classes in ${year.label}`}
          action={
            <Button asChild variant="outline">
              <Link to={CLASSES_PAGE}>Open classes</Link>
            </Button>
          }
        >
          Fees are set per class, so the year's classes need to exist first.
        </EmptyState>
      ) : (
        <TableScroll>
          <table className="table-cards w-full text-left text-sm">
            <caption className="sr-only">Amount due per installment for each class</caption>
            <thead>
              <tr className="border-b border-border text-xs text-muted">
                <th className="sticky left-0 h-10 bg-surface-1 px-4 font-medium">Class</th>
                {plan.installments.map((i) => (
                  <th key={i.id} className="h-10 whitespace-nowrap px-3 text-right font-medium">
                    {i.name}
                    <span className="block font-normal">{formatDate(i.dueOn)}</span>
                  </th>
                ))}
                {anyUnplanned ? (
                  <th className="h-10 whitespace-nowrap px-3 text-right font-medium">Not placed</th>
                ) : null}
                <th className="h-10 whitespace-nowrap px-4 text-right font-medium">Per year</th>
              </tr>
            </thead>
            <tbody>
              {plan.classes.map((c) => (
                <tr key={c.classId} className="border-b border-border/70 last:border-0">
                  <td className="sticky left-0 h-12 whitespace-nowrap bg-surface-1 px-4 font-medium">
                    {c.label}
                  </td>
                  {c.dues.map((d) => (
                    <td
                      data-label={plan.installments.find((i) => i.id === d.installmentId)?.name}
                      key={d.installmentId}
                      className={cn(
                        'whitespace-nowrap px-3 text-right tabular',
                        !d.amountPaise && 'text-muted',
                      )}
                    >
                      {d.amountPaise ? formatPaise(d.amountPaise) : '—'}
                    </td>
                  ))}
                  {anyUnplanned ? (
                    <td
                      data-label="Not placed"
                      className={cn(
                        'whitespace-nowrap px-3 text-right tabular',
                        c.unplannedPaise ? 'text-warning' : 'text-muted',
                      )}
                    >
                      {c.unplannedPaise ? formatPaise(c.unplannedPaise) : '—'}
                    </td>
                  ) : null}
                  <td
                    data-label="Per year"
                    className="whitespace-nowrap px-4 text-right font-medium tabular"
                  >
                    {c.yearlyPaise ? (
                      formatPaise(c.yearlyPaise)
                    ) : (
                      <span className="font-normal text-muted">Not set</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </Card>
  );
}

/* ---------------------------------------------------------------- installment editor */

function InstallmentDialog({
  installment,
  plan,
  onClose,
}: {
  installment: FeeInstallment | 'new' | null;
  plan: FeePlan;
  onClose: () => void;
}) {
  const existing = installment && installment !== 'new' ? installment : null;
  const [name, setName] = useState('');
  const [dueOn, setDueOn] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const create = useCreateInstallment();
  const update = useUpdateInstallment();
  const year = plan.year!;
  const min = addDays(year.startDate, -FEE_DUE_EARLY_DAYS);

  useEffect(() => {
    if (!installment) return;
    setName(existing?.name ?? '');
    setDueOn(existing?.dueOn ?? '');
    setErrors({});
    setFormError(null);
  }, [installment, existing]);

  const fail = (err: Error) => {
    const fe = fieldErrors(err);
    setErrors(fe);
    setFormError(Object.keys(fe).length ? null : err.message);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!name.trim()) local.name = 'Give it a name';
    if (!dueOn) local.dueOn = 'Pick the due date';
    if (Object.keys(local).length) return setErrors(local);
    const done = (i: FeeInstallment) => {
      toast.success(`${i.name} saved`, { description: `Due ${formatDate(i.dueOn)}` });
      onClose();
    };
    if (existing)
      update.mutate({ id: existing.id, body: { name, dueOn } }, { onSuccess: done, onError: fail });
    else create.mutate({ yearId: year.id, name, dueOn }, { onSuccess: done, onError: fail });
  };

  return (
    <Dialog open={installment !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={existing ? `Edit ${existing.name}` : `Add an installment · ${year.label}`}
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Name" error={errors.name}>
            {(f) => (
              <Input
                {...f}
                autoFocus
                value={name}
                maxLength={40}
                placeholder="e.g. April or Q1"
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field
            label="Due on"
            hint={`In ${year.label}, or up to 3 months before it starts.`}
            error={errors.dueOn}
          >
            {(f) => (
              <DateInput
                {...f}
                min={min}
                max={year.endDate}
                value={dueOn}
                onChange={(iso) => setDueOn(iso)}
              />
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
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={create.isPending || update.isPending}>
              {existing ? 'Save installment' : 'Add installment'}
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteInstallmentDialog({
  installment,
  onClose,
}: {
  installment: FeeInstallment | null;
  onClose: () => void;
}) {
  const remove = useDeleteInstallment();
  const n = installment?.headCount ?? 0;
  return (
    <Dialog open={installment !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={installment ? `Delete ${installment.name}?` : 'Delete installment?'}
        description={
          n
            ? `${n} head${n === 1 ? ' has' : 's have'} charges in it. They'll need placing again. This is recorded in the audit log.`
            : 'No charges fall in it. This is recorded in the audit log.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              loading={remove.isPending}
              onClick={() =>
                installment &&
                remove.mutate(installment.id, {
                  onSuccess: () => {
                    toast.success(`${installment.name} deleted`);
                    onClose();
                  },
                  onError: (err) =>
                    toast.error(`${installment.name} wasn't deleted`, {
                      description: err.message,
                    }),
                })
              }
            >
              Delete installment
            </Button>
          </>
        }
      />
    </Dialog>
  );
}

/* ---------------------------------------------------------------- head plan editor */

function HeadPlanDialog({
  head,
  plan,
  onClose,
}: {
  head: FeePlanHead | null;
  plan: FeePlan;
  onClose: () => void;
}) {
  /** Charges per installment id, as typed. */
  const [values, setValues] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const save = useSaveHeadPlan();

  useEffect(() => {
    if (!head) return;
    setValues(Object.fromEntries(head.plan.map((l) => [l.installmentId, String(l.periods)])));
    setFormError(null);
  }, [head]);

  const parsed = useMemo(
    () =>
      plan.installments.map((i) => {
        const text = (values[i.id] ?? '').trim();
        const n = text === '' ? 0 : Number(text);
        return { installment: i, text, n, bad: !Number.isInteger(n) || n < 0 || n > 12 };
      }),
    [plan.installments, values],
  );
  const placed = parsed.reduce((s, p) => s + (p.bad ? 0 : p.n), 0);
  const want = head?.periodsPerYear ?? 0;

  const spread = () => {
    const parts = spreadPeriods(want, plan.installments.length);
    setValues(
      Object.fromEntries(plan.installments.map((i, n) => [i.id, parts[n] ? String(parts[n]) : ''])),
    );
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!head || !plan.year) return;
    if (parsed.some((p) => p.bad)) return setFormError('Use whole numbers from 0 to 12.');
    if (placed !== 0 && placed !== want)
      return setFormError(
        `${head.name} is charged ${times(want)} a year; these add up to ${placed}.`,
      );
    setFormError(null);
    save.mutate(
      {
        headId: head.id,
        body: {
          yearId: plan.year.id,
          installments: parsed
            .filter((p) => p.n > 0)
            .map((p) => ({ installmentId: p.installment.id, periods: p.n })),
        },
      },
      {
        onSuccess: () => {
          toast.success(placed ? `${head.name} placed` : `${head.name} taken off the plan`);
          onClose();
        },
        onError: (err) => setFormError(err.message),
      },
    );
  };

  return (
    <Dialog open={head !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent title={head ? `Place ${head.name}` : 'Place charges'}>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <p className="text-sm text-muted">
            {head
              ? `${FEE_FREQUENCY_LABEL[head.frequency]}: ${times(want)} a year. Say how many of those charges each installment collects; leave the rest empty.`
              : null}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={spread}>
              Spread evenly
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setValues({})}>
              Clear
            </Button>
          </div>
          <div className="flex flex-col gap-3">
            {parsed.map(({ installment: i, bad }) => (
              <Field
                key={i.id}
                label={i.name}
                hint={`Due ${formatDate(i.dueOn)}`}
                error={bad ? '0 to 12' : undefined}
              >
                {(f) => (
                  <Input
                    {...f}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="0"
                    className="text-right tabular"
                    value={values[i.id] ?? ''}
                    onChange={(e) => setValues((v) => ({ ...v, [i.id]: e.target.value }))}
                  />
                )}
              </Field>
            ))}
          </div>
          <div
            className="flex items-baseline justify-between border-t border-border pt-3"
            aria-live="polite"
          >
            <span className="text-sm text-muted">Charges placed</span>
            <span
              className={cn(
                'text-lg font-semibold tabular',
                placed !== want && placed !== 0 && 'text-warning',
              )}
            >
              {placed} of {want}
            </span>
          </div>
          {formError ? (
            <p
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
            >
              {formError}
            </p>
          ) : null}
          <FormActions>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              Save plan
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}
