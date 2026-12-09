import { useNavigate, useSearch } from '@tanstack/react-router';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Plane, Plus, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  STAFF_LEAVE_STATUS_LABEL,
  StaffLeaveRequestInputSchema,
  type StaffLeaveOptions,
  type StaffLeavePeriods,
  type StaffLeaveRequest,
  type StaffLeaveStatus,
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
  Switch,
  cn,
  inputClass,
  toast,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import {
  useLeaveAction,
  useLeaveBalance,
  useLeaveDay,
  useLeaveList,
  useLeaveMonth,
  useLeaveOptions,
  useLeavePeriods,
} from '../api';

// Module routes are registered at runtime, so their paths aren't in the router's literal types.
const PAGE: string = '/leave';

type Tab = 'mine' | 'requests' | 'away' | 'types';

const dayFmt = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const fmt = (iso: string) => dayFmt.format(new Date(`${iso}T00:00:00Z`));
const daysText = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
export const when = (r: Pick<StaffLeaveRequest, 'fromDate' | 'toDate' | 'halfDay'>) =>
  `${fmt(r.fromDate)}${r.fromDate === r.toDate ? '' : ` – ${fmt(r.toDate)}`}${
    r.halfDay ? ` (${r.halfDay === 'first' ? 'first' : 'second'} half)` : ''
  }`;

const TONE: Record<StaffLeaveStatus, 'warning' | 'success' | 'danger' | 'neutral'> = {
  pending: 'warning',
  approved: 'success',
  declined: 'danger',
  cancelled: 'neutral',
};

export default function LeavePage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { tab?: Tab };
  const opts = useLeaveOptions();
  const o = opts.data;
  const tabs: Array<[Tab, string]> = o
    ? [
        ...(o.me ? [['mine', 'My leave'] as [Tab, string]] : []),
        ...(o.canApprove || o.canApplyForOthers
          ? [['requests', 'All staff'] as [Tab, string], ['away', 'Who’s away'] as [Tab, string]]
          : []),
        ...(o.canManageTypes ? [['types', 'Leave types'] as [Tab, string]] : []),
      ]
    : [];
  const tab = tabs.find(([k]) => k === search.tab)?.[0] ?? tabs[0]?.[0];
  const [asking, setAsking] = useState(false);

  if (opts.isError)
    return (
      <ErrorState
        detail={opts.error.message}
        requestId={opts.error instanceof ApiError ? opts.error.requestId : undefined}
        onRetry={() => void opts.refetch()}
      />
    );

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Staff leave</h1>
          <p className="text-sm text-muted">
            Ask for leave here; the principal approves. Weekly offs and holidays aren’t counted.
          </p>
        </div>
        {o && (o.me || o.canApplyForOthers) && o.types.some((t) => t.active) ? (
          <Button variant="primary" onClick={() => setAsking(true)}>
            <Plus /> Ask for leave
          </Button>
        ) : null}
      </header>

      {!o ? (
        <Skeleton className="h-10 w-72" aria-busy />
      ) : tabs.length > 1 ? (
        <div role="tablist" aria-label="Show" className="flex flex-wrap gap-1.5">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() =>
                void navigate({ to: PAGE, search: { tab: key } as never, replace: true })
              }
              className={cn(
                'h-9 rounded-full border px-4 text-sm',
                tab === key ? 'border-brand bg-brand/10 font-medium' : 'border-border text-muted',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}

      {!o ? null : !tabs.length ? (
        <EmptyState icon={<Plane />} title="No staff record">
          Leave is for staff on the staff register. Ask the office to link your login to your staff
          record.
        </EmptyState>
      ) : !o.types.length && tab !== 'types' ? (
        <EmptyState icon={<Plane />} title="No leave types yet">
          {o.canManageTypes
            ? 'Set up the school’s leave types first, under Leave types.'
            : 'The office sets up the school’s leave types first.'}
        </EmptyState>
      ) : tab === 'mine' ? (
        <Mine staffId={o.me!.id} />
      ) : tab === 'requests' ? (
        <AllStaff options={o} />
      ) : tab === 'away' ? (
        <Away today={o.today} />
      ) : (
        <Types options={o} />
      )}

      {o ? <AskDialog open={asking} options={o} onClose={() => setAsking(false)} /> : null}
    </div>
  );
}

function Balances({ staffId }: { staffId: string }) {
  const q = useLeaveBalance(staffId);
  if (q.isError) return <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Skeleton className="h-24" aria-busy />;
  return (
    <section aria-label="Balance" className="flex flex-col gap-2">
      <h2 className="text-sm font-medium text-muted">
        {q.data.staffName}’s balance, {q.data.yearLabel}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {q.data.data.map((b) => (
          <Card key={b.typeId} className="flex flex-col gap-1 p-4">
            <span className="text-sm text-muted">{b.typeName}</span>
            <span className="text-2xl font-semibold tabular-nums">
              {b.left}
              <span className="text-sm font-normal text-muted"> of {b.allowed} left</span>
            </span>
            <span className="text-xs text-muted">
              {[
                b.taken ? `${daysText(b.taken)} taken` : null,
                b.waiting ? `${daysText(b.waiting)} waiting` : null,
                b.unpaid ? `${daysText(b.unpaid)} without pay` : null,
              ]
                .filter(Boolean)
                .join(' · ') || 'None taken yet'}
            </span>
          </Card>
        ))}
      </div>
    </section>
  );
}

function Mine({ staffId }: { staffId: string }) {
  const list = useLeaveList({ staffId });
  return (
    <div className="flex flex-col gap-5">
      <Balances staffId={staffId} />
      <section aria-label="Your leave" className="flex flex-col gap-2">
        <h2 className="text-sm font-medium text-muted">Your leave</h2>
        <RequestList q={list} empty="You haven’t asked for leave yet." showName={false} />
      </section>
    </div>
  );
}

function AllStaff({ options }: { options: StaffLeaveOptions }) {
  const [status, setStatus] = useState<StaffLeaveStatus | ''>(options.canApprove ? 'pending' : '');
  const [staffId, setStaffId] = useState('');
  const list = useLeaveList({ status: status || undefined, staffId: staffId || undefined });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-44">
          <Field label="Status">
            {(p) => (
              <select
                {...p}
                className={inputClass}
                value={status}
                onChange={(e) => setStatus(e.target.value as StaffLeaveStatus | '')}
              >
                <option value="">All</option>
                {(Object.keys(STAFF_LEAVE_STATUS_LABEL) as StaffLeaveStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {STAFF_LEAVE_STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <div className="w-60">
          <Field label="Staff">
            {(p) => (
              <select
                {...p}
                className={inputClass}
                value={staffId}
                onChange={(e) => setStaffId(e.target.value)}
              >
                <option value="">Everyone</option>
                {options.staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
      </div>
      {staffId ? <Balances staffId={staffId} /> : null}
      <RequestList
        q={list}
        empty={status === 'pending' ? 'No leave waiting for a decision.' : 'No leave here.'}
        showName
      />
    </div>
  );
}

function RequestList({
  q,
  empty,
  showName,
}: {
  q: ReturnType<typeof useLeaveList>;
  empty: string;
  showName: boolean;
}) {
  if (q.isError)
    return (
      <ErrorState
        detail={q.error.message}
        requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  if (!q.data)
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-16 w-full rounded-[10px]" />
        ))}
      </div>
    );
  if (!q.data.data.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {q.data.data.map((r) => (
        <li key={r.id}>
          <RequestCard r={r} showName={showName} />
        </li>
      ))}
    </ul>
  );
}

function RequestCard({ r, showName }: { r: StaffLeaveRequest; showName: boolean }) {
  const act = useLeaveAction();
  const [mode, setMode] = useState<'decline' | 'cancel' | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const run = (a: Parameters<typeof act.mutate>[0], done: string) =>
    act.mutate(a, {
      onSuccess: () => {
        toast.success(done, { description: `${showName ? `${r.staffName}, ` : ''}${when(r)}` });
        setMode(null);
        setNote('');
        setError(null);
      },
      onError: (e) => setError(e.message),
    });

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {showName ? <span className="font-medium">{r.staffName}</span> : null}
            <span className={showName ? 'text-sm text-muted' : 'font-medium'}>{r.typeName}</span>
            <Badge tone={TONE[r.status]}>{STAFF_LEAVE_STATUS_LABEL[r.status]}</Badge>
            {r.unpaidDays ? (
              <Badge tone="warning">{daysText(r.unpaidDays)} without pay</Badge>
            ) : null}
          </div>
          <p className="mt-1 text-sm">
            {when(r)} · {daysText(r.days)}
          </p>
          {r.reason ? <p className="mt-1 text-sm text-muted">{r.reason}</p> : null}
          {r.decisionNote ? (
            <p className="mt-1 text-sm text-muted">
              <span className="text-xs">Note:</span> {r.decisionNote}
            </p>
          ) : null}
          {r.status === 'pending' || r.status === 'approved' ? <Cover id={r.id} /> : null}
        </div>
        {!mode ? (
          <div className="flex shrink-0 flex-wrap gap-2">
            {r.canDecide ? (
              <>
                <Button
                  variant="primary"
                  size="sm"
                  loading={act.isPending}
                  onClick={() => run({ kind: 'approve', id: r.id }, 'Leave approved')}
                >
                  <Check /> Approve
                </Button>
                <Button variant="outline" size="sm" onClick={() => setMode('decline')}>
                  <X /> Decline
                </Button>
              </>
            ) : null}
            {r.canCancel ? (
              <Button variant="ghost" size="sm" onClick={() => setMode('cancel')}>
                Cancel leave
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {mode ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (mode === 'decline') {
              if (note.trim().length < 3) return setError('Say why, in a few words');
              run({ kind: 'decline', id: r.id, note: note.trim() }, 'Leave declined');
            } else run({ kind: 'cancel', id: r.id, note: note.trim() || null }, 'Leave cancelled');
          }}
        >
          <Field
            label={mode === 'decline' ? 'Why it’s declined' : 'Note (optional)'}
            error={error ?? undefined}
          >
            {(p) => (
              <Input
                {...p}
                autoFocus
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
          <div className="flex gap-2">
            <Button
              type="submit"
              size="sm"
              variant={mode === 'decline' ? 'destructive' : 'outline'}
              loading={act.isPending}
            >
              {mode === 'decline' ? 'Decline' : 'Cancel this leave'}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setMode(null)}>
              Keep
            </Button>
          </div>
        </form>
      ) : error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </Card>
  );
}

function Types({ options }: { options: StaffLeaveOptions }) {
  const act = useLeaveAction();
  const [name, setName] = useState('');
  const [days, setDays] = useState('');
  const [error, setError] = useState<string | null>(null);

  const add = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(days);
    if (name.trim().length < 2) return setError('Give it a name');
    if (!Number.isInteger(n) || n < 0 || n > 365) return setError('Days: a whole number, 0–365');
    act.mutate(
      { kind: 'type', body: { name: name.trim(), daysPerYear: n } },
      {
        onSuccess: () => {
          setName('');
          setDays('');
          setError(null);
        },
        onError: (err) => setError(err.message),
      },
    );
  };

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <p className="text-sm text-muted">
        Days per academic year for each kind of leave. Leave beyond the days left can still be
        approved; those days are marked without pay. Unused days don’t carry over.
      </p>
      {!options.types.length ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <span className="text-sm">Start with Casual (12), Sick (10) and Earned (15) leave?</span>
          <Button
            variant="primary"
            size="sm"
            loading={act.isPending}
            onClick={() => act.mutate({ kind: 'starters' })}
          >
            Add these
          </Button>
        </Card>
      ) : (
        <ul className="flex flex-col gap-2">
          {options.types.map((t) => (
            <li key={t.id}>
              <TypeRow t={t} />
            </li>
          ))}
        </ul>
      )}
      <Card className="p-4">
        <form onSubmit={add} className="flex flex-wrap items-end gap-3" noValidate>
          <div className="min-w-48 flex-1">
            <Field label="New leave type">
              {(p) => (
                <Input
                  {...p}
                  maxLength={40}
                  placeholder="Maternity leave"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
            </Field>
          </div>
          <div className="w-28">
            <Field label="Days a year">
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={0}
                  max={365}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
              )}
            </Field>
          </div>
          <Button type="submit" variant="outline" loading={act.isPending}>
            <Plus /> Add
          </Button>
        </form>
        {error ? (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        ) : null}
      </Card>
    </div>
  );
}

function TypeRow({ t }: { t: StaffLeaveOptions['types'][number] }) {
  const act = useLeaveAction();
  const [days, setDays] = useState(String(t.daysPerYear));
  useEffect(() => setDays(String(t.daysPerYear)), [t.daysPerYear]);
  const save = () => {
    const n = Number(days);
    if (!Number.isInteger(n) || n < 0 || n > 365 || n === t.daysPerYear)
      return setDays(String(t.daysPerYear));
    act.mutate(
      { kind: 'type', id: t.id, body: { daysPerYear: n } },
      { onError: (e) => toast.error('Couldn’t save', { description: e.message }) },
    );
  };
  return (
    <Card className={cn('flex flex-wrap items-center gap-3 p-3', !t.active && 'opacity-70')}>
      <span className="min-w-0 flex-1 font-medium">{t.name}</span>
      <label className="flex items-center gap-2 text-sm text-muted">
        <Input
          type="number"
          min={0}
          max={365}
          className="w-20"
          aria-label={`${t.name}: days a year`}
          value={days}
          onChange={(e) => setDays(e.target.value)}
          onBlur={save}
        />
        days a year
      </label>
      <label className="flex items-center gap-2 text-sm">
        <Switch
          checked={t.active}
          aria-label={`Offer ${t.name}`}
          onCheckedChange={(active) => act.mutate({ kind: 'type', id: t.id, body: { active } })}
        />
        {t.active ? 'Offered' : 'Not offered'}
      </label>
    </Card>
  );
}

interface Form {
  staffId: string;
  typeId: string;
  fromDate: string;
  toDate: string;
  half: '' | 'first' | 'second';
  reason: string;
}

function AskDialog({
  open,
  options,
  onClose,
}: {
  open: boolean;
  options: StaffLeaveOptions;
  onClose: () => void;
}) {
  const act = useLeaveAction();
  const types = options.types.filter((t) => t.active);
  const initial = (): Form => ({
    staffId: options.me?.id ?? '',
    typeId: types.length === 1 ? types[0]!.id : '',
    fromDate: options.today,
    toDate: options.today,
    half: '',
    reason: '',
  });
  const [f, setF] = useState<Form>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setF(initial());
    setErrors({});
    setFormError(null);
    // Reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const oneDay = f.fromDate === f.toDate;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = {
      ...(f.staffId && f.staffId !== options.me?.id ? { staffId: f.staffId } : {}),
      typeId: f.typeId,
      fromDate: f.fromDate,
      toDate: f.toDate,
      halfDay: oneDay && f.half ? f.half : null,
      reason: f.reason.trim() || null,
    };
    const check = StaffLeaveRequestInputSchema.safeParse(body);
    if (!check.success || !f.staffId) {
      setErrors(
        Object.fromEntries([
          ...(check.success
            ? []
            : check.error.issues.map((i) => [
                String(i.path[0]),
                i.path[0] === 'typeId' ? 'Choose a leave type' : i.message,
              ])),
          ...(!f.staffId ? [['staffId', 'Choose whose leave it is']] : []),
        ]),
      );
      return;
    }
    act.mutate(
      { kind: 'apply', body },
      {
        onSuccess: (saved) => {
          const r = saved as StaffLeaveRequest;
          toast.success('Leave asked for', {
            description: `${when(r)} · ${daysText(r.days)}. The principal is told.`,
          });
          onClose();
        },
        onError: (err) => {
          const list = (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
            path?: string;
            message: string;
          }>;
          const fe = Object.fromEntries(
            list.map((x) => [String(x.path ?? '').replace(/^\/?body[./]?/, ''), x.message]),
          );
          setErrors(fe);
          setFormError(Object.keys(fe).length ? null : err.message);
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-lg"
        title="Ask for leave"
        description="The principal is told and decides. Weekly offs and holidays aren’t counted."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          {options.canApplyForOthers ? (
            <Field label="Whose leave" error={errors.staffId}>
              {(p) => (
                <select
                  {...p}
                  className={inputClass}
                  value={f.staffId}
                  onChange={(e) => set('staffId', e.target.value)}
                >
                  <option value="">Choose…</option>
                  {options.staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.id === options.me?.id ? ' (you)' : ''}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : null}
          <Field label="Leave type" error={errors.typeId}>
            {(p) => (
              <select
                {...p}
                className={inputClass}
                value={f.typeId}
                onChange={(e) => set('typeId', e.target.value)}
              >
                <option value="">Choose…</option>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="From" error={errors.fromDate}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={f.fromDate}
                  onChange={(e) => {
                    const v = e.target.value;
                    setF((x) => ({ ...x, fromDate: v, toDate: x.toDate < v ? v : x.toDate }));
                  }}
                />
              )}
            </Field>
            <Field label="To" error={errors.toDate}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  min={f.fromDate}
                  value={f.toDate}
                  onChange={(e) => set('toDate', e.target.value)}
                />
              )}
            </Field>
          </div>
          {oneDay ? (
            <Field label="How long" error={errors.halfDay}>
              {(p) => (
                <select
                  {...p}
                  className={inputClass}
                  value={f.half}
                  onChange={(e) => set('half', e.target.value as Form['half'])}
                >
                  <option value="">Full day</option>
                  <option value="first">First half</option>
                  <option value="second">Second half</option>
                </select>
              )}
            </Field>
          ) : null}
          <Field
            label="Reason"
            hint="Optional. Only you, the principal and the office see it."
            error={errors.reason}
          >
            {(p) => (
              <textarea
                {...p}
                rows={3}
                maxLength={500}
                className={inputClass}
                value={f.reason}
                onChange={(e) => set('reason', e.target.value)}
              />
            )}
          </Field>
          {formError ? (
            <p role="alert" className="text-sm text-danger">
              {formError}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={act.isPending}>
              Ask for leave
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Period = StaffLeavePeriods['days'][number]['periods'][number];
const periodText = (p: Period) =>
  `${p.start}–${p.end} ${p.periodName} · ${p.subjectName}${p.group ? ` (${p.group})` : ''} · ${p.sections.join(', ')}`;
const halfText = (h: 'first' | 'second' | null) =>
  h
    ? ` · ${h === 'first' ? 'first' : 'second'} half: periods in the other half are still taught`
    : '';

/** Timetable periods a leave leaves uncovered, opened on demand. */
function Cover({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const q = useLeavePeriods(id, open);
  return (
    <div className="mt-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((x) => !x)}
        className="inline-flex items-center gap-1 text-sm text-brand hover:underline"
      >
        <ChevronDown
          className={cn(
            'size-4 transition-transform motion-reduce:transition-none',
            open && 'rotate-180',
          )}
        />
        Periods to cover
      </button>
      {!open ? null : q.isError ? (
        <p role="alert" className="mt-1 text-sm text-danger">
          {q.error.message}
        </p>
      ) : !q.data ? (
        <Skeleton className="mt-2 h-12" aria-busy />
      ) : !q.data.timetable ? (
        <p className="mt-1 text-sm text-muted">Turn on Timetable to see the periods to cover.</p>
      ) : !q.data.total ? (
        <p className="mt-1 text-sm text-muted">No timetable periods on these days.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2 text-sm">
          {q.data.days
            .filter((d) => d.periods.length)
            .map((d) => (
              <li key={d.date}>
                <span className="font-medium">{fmt(d.date)}</span>
                <span className="text-xs text-muted">{halfText(d.halfDay)}</span>
                <ul className="mt-0.5 flex flex-col text-muted">
                  {d.periods.map((p, i) => (
                    <li key={i} className="tabular-nums">
                      {periodText(p)}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

const monthFmt = new Intl.DateTimeFormat('en-IN', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const shiftMonth = (m: string, n: number) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

/** Who's away: school days of a month with someone on leave; a day opens its periods to cover. */
function Away({ today }: { today: string }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [date, setDate] = useState<string | null>(today);
  const m = useLeaveMonth(month);
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,22rem)_1fr]">
      <section aria-label="Month" className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            aria-label="Previous month"
            onClick={() => setMonth((x) => shiftMonth(x, -1))}
          >
            <ChevronLeft />
          </Button>
          <h2 className="min-w-40 text-center font-medium">
            {monthFmt.format(new Date(`${month}-01T00:00:00Z`))}
          </h2>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Next month"
            onClick={() => setMonth((x) => shiftMonth(x, 1))}
          >
            <ChevronRight />
          </Button>
        </div>
        {m.isError ? (
          <ErrorState detail={m.error.message} onRetry={() => void m.refetch()} />
        ) : !m.data ? (
          <Skeleton className="h-40" aria-busy />
        ) : !m.data.days.length ? (
          <p className="text-sm text-muted">Nobody is on leave this month.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {m.data.days.map((d) => (
              <li key={d.date}>
                <button
                  type="button"
                  aria-pressed={date === d.date}
                  onClick={() => setDate(d.date)}
                  className={cn(
                    'flex w-full flex-col items-start gap-0.5 rounded-[10px] border px-3 py-2 text-left text-sm',
                    date === d.date
                      ? 'border-brand bg-brand/10'
                      : 'border-border hover:bg-surface-2',
                  )}
                >
                  <span className="font-medium">
                    {fmt(d.date)}
                    {d.date === today ? <span className="text-xs text-muted"> · today</span> : null}
                  </span>
                  <span className="text-muted">
                    {d.people
                      .map(
                        (p) =>
                          `${p.staffName}${p.halfDay ? ' (½)' : ''}${p.status === 'pending' ? ' ?' : ''}`,
                      )
                      .join(', ')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted">½ half day · ? waiting for the principal</p>
      </section>
      {date ? <AwayDay date={date} /> : null}
    </div>
  );
}

function AwayDay({ date }: { date: string }) {
  const q = useLeaveDay(date);
  if (q.isError) return <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Skeleton className="h-40" aria-busy />;
  const d = q.data;
  return (
    <section aria-label={`Away on ${fmt(date)}`} className="flex flex-col gap-3">
      <h2 className="font-medium">Away on {fmt(date)}</h2>
      {!d.schoolDay ? (
        <p className="text-sm text-muted">Not a school day.</p>
      ) : !d.data.length ? (
        <p className="text-sm text-muted">Nobody is on leave.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {d.data.map((x) => (
            <li key={x.requestId}>
              <Card className="flex flex-col gap-1 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{x.staffName}</span>
                  <span className="text-sm text-muted">{x.typeName}</span>
                  <Badge tone={TONE[x.status]}>{STAFF_LEAVE_STATUS_LABEL[x.status]}</Badge>
                  {x.halfDay ? (
                    <Badge tone="neutral">
                      {x.halfDay === 'first' ? 'First half' : 'Second half'}
                    </Badge>
                  ) : null}
                </div>
                {!d.timetable ? null : x.periods.length ? (
                  <ul className="text-sm text-muted">
                    {x.periods.map((p, i) => (
                      <li key={i} className="tabular-nums">
                        {periodText(p)}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted">No periods to cover.</p>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
      {d.data.length && !d.timetable ? (
        <p className="text-xs text-muted">Turn on Timetable to see the periods to cover.</p>
      ) : null}
    </section>
  );
}
