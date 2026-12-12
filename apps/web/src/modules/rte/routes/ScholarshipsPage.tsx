import { GraduationCap, Plus, Settings2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  SCHOLARSHIP_GIVERS,
  SCHOLARSHIP_GIVER_LABEL,
  SCHOLARSHIP_MOVES,
  SCHOLARSHIP_PAYS_TO,
  SCHOLARSHIP_PAYS_TO_LABEL,
  SCHOLARSHIP_STATUSES,
  SCHOLARSHIP_STATUS_LABEL,
  formatPaise,
  paiseToInput,
  parseRupees,
  todayIst,
  type RteScheme,
  type RteScholarship,
  type ScholarshipGiver,
  type ScholarshipPaysTo,
  type ScholarshipStatus,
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
  inputClass,
  toast,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { formatDate } from '../../../lib/format';
import { useScholarshipActions, useScholarships } from '../api';
import { RteTabs } from './RteTabs';

type RteScholarships = NonNullable<ReturnType<typeof useScholarships>['data']>;
import { StudentPicker, type PickedStudent } from './StudentPicker';

const TONE: Record<ScholarshipStatus, 'neutral' | 'warning' | 'success' | 'danger' | 'info'> = {
  applied: 'neutral',
  verified: 'info',
  sanctioned: 'warning',
  received: 'success',
  rejected: 'danger',
  withdrawn: 'neutral',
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

/** Students' scholarships per year, from applied to received (rte.md slice 4). */
export default function ScholarshipsPage() {
  const [yearId, setYearId] = useState<string | undefined>();
  const [schemeId, setSchemeId] = useState('');
  const [status, setStatus] = useState<ScholarshipStatus | ''>('');
  const [text, setText] = useState('');
  const list = useScholarships({ yearId, schemeId, status, q: text.trim() });
  const [adding, setAdding] = useState(false);
  const [schemes, setSchemes] = useState(false);
  const [open, setOpen] = useState<RteScholarship | null>(null);
  const d = list.data;
  const live = d?.data.find((s) => s.id === open?.id) ?? open;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[2rem] font-semibold leading-tight">Scholarships</h1>
          <p className="text-sm text-muted">
            Scholarships your students applied for, from the application to the money. They don’t
            change any fees.
          </p>
        </div>
        {d?.canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setSchemes(true)}>
              <Settings2 aria-hidden /> Schemes
            </Button>
            {d.year ? (
              <Button
                variant="primary"
                disabled={!d.schemes.some((s) => s.active)}
                onClick={() => setAdding(true)}
              >
                <Plus aria-hidden /> Add scholarship
              </Button>
            ) : null}
          </div>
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
        <EmptyState icon={<GraduationCap />} title="No academic year yet">
          Set up the current academic year to track scholarships.
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Year">
              {(p) => (
                <select
                  {...p}
                  className={cn(inputClass, 'w-36')}
                  value={d.year!.id}
                  onChange={(e) => setYearId(e.target.value)}
                >
                  {d.years.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Scheme">
              {(p) => (
                <select
                  {...p}
                  className={cn(inputClass, 'w-56')}
                  value={schemeId}
                  onChange={(e) => setSchemeId(e.target.value)}
                >
                  <option value="">All schemes</option>
                  {d.schemes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Search">
              {(p) => (
                <Input
                  {...p}
                  className="w-64"
                  placeholder="Name, admission or application no."
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              )}
            </Field>
            <p className="ml-auto text-sm text-muted">
              Sanctioned {formatPaise(d.totals.sanctionedPaise)} · received{' '}
              {formatPaise(d.totals.receivedPaise)}
            </p>
          </div>

          <div role="tablist" aria-label="Step" className="flex flex-wrap gap-1.5">
            {(['', ...SCHOLARSHIP_STATUSES] as const).map((k) => (
              <button
                key={k || 'all'}
                type="button"
                role="tab"
                aria-selected={status === k}
                onClick={() => setStatus(k)}
                className={cn(
                  'rounded-full border px-3 py-1 text-sm transition-colors',
                  status === k
                    ? 'border-brand bg-brand/10 text-text'
                    : 'border-border text-muted hover:text-text',
                )}
              >
                {k ? SCHOLARSHIP_STATUS_LABEL[k] : 'All'}
                <span className="ml-1.5 tabular-nums">
                  {k
                    ? d.counts[k]
                    : Object.values(d.counts).reduce((n: number, v) => n + (v as number), 0)}
                </span>
              </button>
            ))}
          </div>

          <Card className="overflow-hidden p-0">
            {d.data.length === 0 ? (
              <EmptyState icon={<GraduationCap />} title="No scholarships here">
                {d.schemes.length
                  ? 'Add a scholarship when a student applies under one of your schemes.'
                  : 'Add the schemes your students apply for first, under Schemes.'}
              </EmptyState>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                  <thead className="border-b border-border text-left text-xs text-muted">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Student</th>
                      <th className="px-3 py-2.5 font-medium">Scheme</th>
                      <th className="px-3 py-2.5 font-medium">Step</th>
                      <th className="px-3 py-2.5 font-medium">Application no.</th>
                      <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {d.data.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-2.5">
                          <button
                            type="button"
                            className="text-left font-medium text-brand-text underline-offset-2 hover:underline"
                            onClick={() => setOpen(s)}
                          >
                            {s.name}
                          </button>
                          <span className="block text-xs text-muted">
                            {s.admissionNo}
                            {s.classLabel ? ` · ${s.classLabel}` : ''}
                            {s.rte ? ' · RTE' : ''}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">{s.schemeName}</td>
                        <td className="px-3 py-2.5">
                          <Badge tone={TONE[s.status]}>{SCHOLARSHIP_STATUS_LABEL[s.status]}</Badge>
                        </td>
                        <td className="px-3 py-2.5 text-muted">{s.applicationNo ?? '—'}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {s.receivedPaise !== null ? (
                            <>
                              {formatPaise(s.receivedPaise)}
                              <span className="block text-xs text-muted">
                                to {s.paidTo === 'school' ? 'the school' : 'parent'}
                              </span>
                            </>
                          ) : s.sanctionedPaise !== null ? (
                            formatPaise(s.sanctionedPaise)
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {d.canManage ? (
            <>
              <AddDialog open={adding} onClose={() => setAdding(false)} list={d} />
              <SchemesDialog open={schemes} onClose={() => setSchemes(false)} list={d} />
            </>
          ) : null}
          <ScholarshipSheet item={live} list={d} onClose={() => setOpen(null)} />
        </>
      )}
    </div>
  );
}

function AddDialog({
  open,
  onClose,
  list,
}: {
  open: boolean;
  onClose: () => void;
  list: RteScholarships;
}) {
  const acts = useScholarshipActions();
  const active = list.schemes.filter((s) => s.active);
  const [student, setStudent] = useState<PickedStudent | null>(null);
  const [schemeId, setSchemeId] = useState('');
  const [appliedOn, setAppliedOn] = useState(todayIst());
  const [no, setNo] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    setStudent(null);
    setSchemeId(active[0]?.id ?? '');
    setAppliedOn(todayIst());
    setNo('');
    setErrors({});
    // Reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!student) return setErrors({ studentId: 'Choose the student' });
    acts.create.mutate(
      {
        schemeId,
        studentId: student.id,
        yearId: list.year!.id,
        appliedOn,
        ...(no.trim() ? { applicationNo: no } : {}),
      },
      {
        onSuccess: (s) => {
          toast.success(`${s.name}: ${s.schemeName} added`);
          onClose();
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          setErrors(Object.keys(fe).length ? fe : { form: err.message });
        },
      },
    );
  };
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={`Add a scholarship for ${list.year!.label}`}
        description="A student who applied under one of your schemes. Renewals next year are added again for that year."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <StudentPicker value={student} onChange={setStudent} error={errors.studentId} />
          <Field label="Scheme" error={errors.schemeId}>
            {(p) => (
              <select
                {...p}
                className={inputClass}
                value={schemeId}
                onChange={(e) => setSchemeId(e.target.value)}
              >
                {active.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Applied on" error={errors.appliedOn}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  max={todayIst()}
                  value={appliedOn}
                  onChange={(e) => setAppliedOn(e.target.value)}
                />
              )}
            </Field>
            <Field label="Application no." hint="Optional" error={errors.applicationNo}>
              {(p) => (
                <Input {...p} maxLength={60} value={no} onChange={(e) => setNo(e.target.value)} />
              )}
            </Field>
          </div>
          {errors.form ? (
            <p role="alert" className="text-sm text-danger">
              {errors.form}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={acts.create.isPending}>
              Add
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface SchemeForm {
  name: string;
  giver: ScholarshipGiver;
  amount: string;
  applyBy: string;
  paysTo: ScholarshipPaysTo;
}
const schemeForm = (s?: RteScheme): SchemeForm => ({
  name: s?.name ?? '',
  giver: s?.giver ?? 'state',
  amount: s?.amountPaise != null ? paiseToInput(s.amountPaise) : '',
  applyBy: s?.applyBy ?? '',
  paysTo: s?.paysTo ?? 'parent',
});

function SchemesDialog({
  open,
  onClose,
  list,
}: {
  open: boolean;
  onClose: () => void;
  list: RteScholarships;
}) {
  const acts = useScholarshipActions();
  const [editing, setEditing] = useState<RteScheme | 'new' | null>(null);
  const [f, setF] = useState<SchemeForm>(schemeForm());
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) setEditing(null);
  }, [open]);
  const edit = (s: RteScheme | 'new') => {
    setEditing(s);
    setF(schemeForm(s === 'new' ? undefined : s));
    setErrors({});
  };
  const set =
    <K extends keyof SchemeForm>(k: K) =>
    (e: { target: { value: string } }) =>
      setF((x) => ({ ...x, [k]: e.target.value as SchemeForm[K] }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const amountPaise = f.amount.trim() ? parseRupees(f.amount.trim()) : null;
    if (f.amount.trim() && (amountPaise === null || amountPaise < 1))
      return setErrors({ amountPaise: 'Enter an amount in rupees' });
    const body = {
      name: f.name,
      giver: f.giver,
      amountPaise,
      applyBy: f.applyBy || null,
      paysTo: f.paysTo,
    };
    const done = {
      onSuccess: () => {
        toast.success('Scheme saved');
        setEditing(null);
      },
      onError: (err: Error) => {
        const fe = fieldErrors(err);
        setErrors(Object.keys(fe).length ? fe : { form: err.message });
      },
    };
    if (editing === 'new') acts.createScheme.mutate(body, done);
    else if (editing) acts.updateScheme.mutate({ id: editing.id, ...body }, done);
  };
  const toggle = (s: RteScheme) =>
    acts.updateScheme.mutate(
      { id: s.id, active: !s.active },
      { onError: (e) => toast.error(e.message) },
    );

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-lg"
        title="Scholarship schemes"
        description="The scholarships your students apply for. Switch off a scheme you no longer follow; its records stay."
      >
        {editing ? (
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <Field label="Name" error={errors.name}>
              {(p) => (
                <Input {...p} autoFocus maxLength={80} value={f.name} onChange={set('name')} />
              )}
            </Field>
            <Field label="Given by">
              {(p) => (
                <select {...p} className={inputClass} value={f.giver} onChange={set('giver')}>
                  {SCHOLARSHIP_GIVERS.map((g) => (
                    <option key={g} value={g}>
                      {SCHOLARSHIP_GIVER_LABEL[g]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Usual amount (₹)" hint="Optional" error={errors.amountPaise}>
                {(p) => (
                  <Input {...p} inputMode="decimal" value={f.amount} onChange={set('amount')} />
                )}
              </Field>
              <Field label="Last date to apply" hint="Optional" error={errors.applyBy}>
                {(p) => <Input {...p} type="date" value={f.applyBy} onChange={set('applyBy')} />}
              </Field>
            </div>
            <Field label="Money goes to">
              {(p) => (
                <select {...p} className={inputClass} value={f.paysTo} onChange={set('paysTo')}>
                  {SCHOLARSHIP_PAYS_TO.map((k) => (
                    <option key={k} value={k}>
                      {SCHOLARSHIP_PAYS_TO_LABEL[k]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            {errors.form ? (
              <p role="alert" className="text-sm text-danger">
                {errors.form}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                Back
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={acts.createScheme.isPending || acts.updateScheme.isPending}
              >
                Save scheme
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col gap-3 text-sm">
            {list.schemes.length ? (
              <ul className="divide-y divide-border rounded-[var(--radius-input)] border border-border">
                {list.schemes.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <div className={cn(!s.active && 'text-muted')}>
                      <p className="font-medium">
                        {s.name}
                        {!s.active ? ' (off)' : ''}
                      </p>
                      <p className="text-xs text-muted">
                        {SCHOLARSHIP_GIVER_LABEL[s.giver]}
                        {s.amountPaise != null ? ` · ${formatPaise(s.amountPaise)}` : ''}
                        {s.applyBy ? ` · apply by ${formatDate(s.applyBy)}` : ''} · to{' '}
                        {s.paysTo === 'school' ? 'the school' : 'parent'}
                      </p>
                    </div>
                    <div className="flex gap-1">
                      <Button variant="ghost" size="sm" onClick={() => edit(s)}>
                        Change
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => toggle(s)}>
                        {s.active ? 'Switch off' : 'Switch on'}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">No schemes yet.</p>
            )}
            <div>
              <Button variant="primary" size="sm" onClick={() => edit('new')}>
                <Plus aria-hidden /> Add scheme
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

type Step = 'verified' | 'sanctioned' | 'received' | 'rejected' | 'withdrawn';
const STEP_BUTTON: Record<Step, string> = {
  verified: 'Verified',
  sanctioned: 'Sanctioned',
  received: 'Money received',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};

function ScholarshipSheet({
  item,
  list,
  onClose,
}: {
  item: RteScholarship | null;
  list: RteScholarships;
  onClose: () => void;
}) {
  const acts = useScholarshipActions();
  const [step, setStep] = useState<Step | null>(null);
  const [on, setOn] = useState(todayIst());
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [ref, setRef] = useState('');
  const [paidTo, setPaidTo] = useState<ScholarshipPaysTo>('parent');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const scheme = list.schemes.find((s) => s.id === item?.schemeId);
  useEffect(() => {
    setStep(null);
  }, [item?.id]);
  const pick = (s: Step) => {
    setStep(s);
    setOn(todayIst());
    setReason('');
    setRef('');
    setErrors({});
    setPaidTo(scheme?.paysTo ?? 'parent');
    const base =
      s === 'received' ? item?.sanctionedPaise : s === 'sanctioned' ? scheme?.amountPaise : null;
    setAmount(base != null ? paiseToInput(base) : '');
  };
  if (!item) return null;
  const steps = (SCHOLARSHIP_MOVES[item.status] as readonly Step[]).filter((s) =>
    s === 'received' ? list.canReceive : list.canManage,
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!step) return;
    const done = {
      onSuccess: () => {
        toast.success(`${item.name}: ${SCHOLARSHIP_STATUS_LABEL[step]}`);
        setStep(null);
      },
      onError: (err: Error) => {
        const fe = fieldErrors(err);
        setErrors(Object.keys(fe).length ? fe : { form: err.message });
      },
    };
    const money = amount.trim() ? parseRupees(amount.trim()) : null;
    if ((step === 'sanctioned' || step === 'received') && (money === null || money < 1))
      return setErrors({ amountPaise: 'Enter the amount in rupees' });
    if (step === 'received')
      acts.receive.mutate(
        {
          id: item.id,
          receivedOn: on,
          amountPaise: money!,
          paidTo,
          ...(ref.trim() ? { reference: ref } : {}),
        },
        done,
      );
    else
      acts.move.mutate(
        {
          id: item.id,
          to: step,
          on,
          ...(step === 'sanctioned' ? { amountPaise: money! } : {}),
          ...(step === 'rejected' || step === 'withdrawn' ? { reason } : {}),
        },
        done,
      );
  };

  const rows: Array<[string, string]> = [
    ['Applied on', formatDate(item.appliedOn)],
    ...(item.applicationNo ? [['Application no.', item.applicationNo] as [string, string]] : []),
    ...(item.verifiedOn ? [['Verified on', formatDate(item.verifiedOn)] as [string, string]] : []),
    ...(item.sanctionedOn
      ? [
          [
            'Sanctioned',
            `${formatPaise(item.sanctionedPaise!)} on ${formatDate(item.sanctionedOn)}`,
          ] as [string, string],
        ]
      : []),
    ...(item.receivedOn
      ? [
          [
            'Received',
            `${formatPaise(item.receivedPaise!)} on ${formatDate(item.receivedOn)}, to ${
              item.paidTo === 'school' ? 'the school' : 'the parent'
            }${item.receivedRef ? ` · ${item.receivedRef}` : ''}`,
          ] as [string, string],
        ]
      : []),
    ...(item.reason ? [['Reason', item.reason] as [string, string]] : []),
  ];

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-lg"
        title={`${item.name} · ${item.schemeName}`}
        description={`${item.admissionNo}${item.classLabel ? ` · ${item.classLabel}` : ''}${item.rte ? ' · RTE' : ''}`}
      >
        <div className="flex flex-col gap-5 text-sm">
          <Badge tone={TONE[item.status]} className="self-start">
            {SCHOLARSHIP_STATUS_LABEL[item.status]}
          </Badge>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted">{k}</dt>
                <dd className="break-words">{v}</dd>
              </div>
            ))}
          </dl>
          {steps.length && !step ? (
            <div className="flex flex-wrap gap-2 border-t border-border pt-4">
              {steps.map((s) => (
                <Button
                  key={s}
                  size="sm"
                  variant={s === 'rejected' || s === 'withdrawn' ? 'outline' : 'primary'}
                  onClick={() => pick(s)}
                >
                  {STEP_BUTTON[s]}
                </Button>
              ))}
            </div>
          ) : null}
          {step ? (
            <form
              onSubmit={submit}
              noValidate
              className="flex flex-col gap-3 border-t border-border pt-4"
            >
              <h3 className="font-medium">{STEP_BUTTON[step]}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="On" error={errors.on ?? errors.receivedOn}>
                  {(p) => (
                    <Input
                      {...p}
                      type="date"
                      max={todayIst()}
                      value={on}
                      onChange={(e) => setOn(e.target.value)}
                    />
                  )}
                </Field>
                {step === 'sanctioned' || step === 'received' ? (
                  <Field label="Amount (₹)" error={errors.amountPaise}>
                    {(p) => (
                      <Input
                        {...p}
                        inputMode="decimal"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                      />
                    )}
                  </Field>
                ) : null}
              </div>
              {step === 'received' ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Paid to">
                    {(p) => (
                      <select
                        {...p}
                        className={inputClass}
                        value={paidTo}
                        onChange={(e) => setPaidTo(e.target.value as ScholarshipPaysTo)}
                      >
                        {SCHOLARSHIP_PAYS_TO.map((k) => (
                          <option key={k} value={k}>
                            {SCHOLARSHIP_PAYS_TO_LABEL[k]}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                  <Field label="UTR / reference" hint="Optional" error={errors.reference}>
                    {(p) => (
                      <Input
                        {...p}
                        maxLength={60}
                        value={ref}
                        onChange={(e) => setRef(e.target.value)}
                      />
                    )}
                  </Field>
                </div>
              ) : null}
              {step === 'rejected' || step === 'withdrawn' ? (
                <Field label="Why" error={errors.reason}>
                  {(p) => (
                    <Input
                      {...p}
                      maxLength={200}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  )}
                </Field>
              ) : null}
              {errors.form ? (
                <p role="alert" className="text-sm text-danger">
                  {errors.form}
                </p>
              ) : null}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setStep(null)}>
                  Back
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={acts.move.isPending || acts.receive.isPending}
                >
                  Save
                </Button>
              </div>
            </form>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
