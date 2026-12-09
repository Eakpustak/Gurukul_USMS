import { Link } from '@tanstack/react-router';
import {
  BellRing,
  CalendarRange,
  Coffee,
  Pencil,
  Plus,
  Star,
  Trash2,
  UserRoundCheck,
  X,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  BellScheduleInputSchema,
  MAX_DAY_PLANS,
  MAX_PERIODS,
  SAMPLE_BELL_SCHEDULE,
  TIMETABLE_PERMISSIONS,
  WEEKDAY_SHORT,
  WEEKDAYS,
  fromMinutes,
  toMinutes,
  weekdaysLabel,
  type BellSchedule,
  type BellSchedules,
  type PeriodKind,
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
import { useCan } from '../../../lib/bootstrap';
import {
  useBellSchedules,
  useDeleteBellSchedule,
  usePickedVersion,
  useSaveBellSchedule,
  useVersions,
} from '../api';
import { VersionBar } from '../components/VersionBar';
import { fieldErrors } from '../errors';

const GRID: string = '/timetable/grid';
const SUBS: string = '/timetable/substitutes';

/**
 * Timetable (slice 1, timetable.md §13 (1)): the bell schedules of the version picked (slice 3).
 */
export default function TimetablePage() {
  const canCover = useCan(TIMETABLE_PERMISSIONS.coverManage);
  const versions = useVersions();
  const { versionId, ready, pick } = usePickedVersion(versions.data);
  const q = useBellSchedules(versionId, ready || versions.isError);
  const [editing, setEditing] = useState<{ schedule?: BellSchedule; sample?: true } | null>(null);
  const d = q.data;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Timetable</h1>
          <p className="text-muted">
            Bell schedules: when each period and break starts and ends, for which classes and days.
            Each section&apos;s weekly timetable is built on its class&apos;s bell.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCover && d?.data.length ? (
            <Button asChild variant="outline">
              <Link to={SUBS}>
                <UserRoundCheck /> Substitutes
              </Link>
            </Button>
          ) : null}
          {d?.data.length ? (
            <Button asChild variant="outline">
              <Link to={GRID}>
                <CalendarRange /> Weekly timetable
              </Link>
            </Button>
          ) : null}
          {d?.canManage && d.data.length ? (
            <Button variant="primary" onClick={() => setEditing({})}>
              <Plus /> Add bell schedule
            </Button>
          ) : null}
        </div>
      </header>

      {versions.data ? (
        <VersionBar versions={versions.data} versionId={versionId} onPick={pick} />
      ) : null}

      {q.isPending ? (
        <div className="grid gap-4 lg:grid-cols-2" aria-busy="true">
          <Skeleton className="h-64 w-full rounded-[10px]" />
          <Skeleton className="h-64 w-full rounded-[10px]" />
        </div>
      ) : q.isError ? (
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : !q.data.data.length ? (
        <EmptyState icon={<BellRing />} title="No bell schedule yet">
          <span className="flex flex-col items-center gap-3">
            Set when periods and breaks start and end. You can keep different bells for, say,
            primary and senior classes, and a shorter Saturday.
            {q.data.canManage ? (
              <span className="flex flex-wrap justify-center gap-2">
                <Button variant="primary" size="sm" onClick={() => setEditing({ sample: true })}>
                  <Plus /> Start from a sample
                </Button>
                <Button variant="outline" size="sm" onClick={() => setEditing({})}>
                  Start empty
                </Button>
              </span>
            ) : null}
          </span>
        </EmptyState>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {q.data.data.map((s) => (
            <ScheduleCard
              key={s.id}
              schedule={s}
              canManage={q.data.canManage}
              onEdit={() => setEditing({ schedule: s })}
            />
          ))}
        </div>
      )}
      {editing && d ? (
        <ScheduleEditor
          all={d}
          versionId={versionId}
          schedule={editing.schedule}
          sample={editing.sample}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

const span = (periods: BellSchedule['plans'][number]['periods']) =>
  periods.length ? `${periods[0]!.start}–${periods.at(-1)!.end}` : '';

function ScheduleCard({
  schedule,
  canManage,
  onEdit,
}: {
  schedule: BellSchedule;
  canManage: boolean;
  onEdit: () => void;
}) {
  const del = useDeleteBellSchedule();
  const [confirm, setConfirm] = useState(false);
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="flex items-center gap-2 font-semibold">
            {schedule.name} {schedule.isDefault ? <Badge tone="brand">Default</Badge> : null}
          </h2>
          <p className="text-sm text-muted">
            {schedule.classNames.length
              ? `Classes ${schedule.classNames.join(', ')}`
              : 'No classes named'}
            {schedule.isDefault ? ' · and every class no other bell names' : ''}
          </p>
          <p className="text-sm text-muted">Works {weekdaysLabel(schedule.days)}</p>
        </div>
        {canManage ? (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={onEdit}
              aria-label={`Change ${schedule.name}`}
            >
              <Pencil />
            </Button>
            {confirm ? (
              <Button
                variant="destructive"
                size="sm"
                loading={del.isPending}
                onClick={() =>
                  del.mutate(schedule.id, {
                    onSuccess: () => toast.success(`${schedule.name} removed`),
                    onError: (err) => {
                      setConfirm(false);
                      toast.error(err.message);
                    },
                  })
                }
              >
                Remove?
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirm(true)}
                aria-label={`Remove ${schedule.name}`}
              >
                <Trash2 />
              </Button>
            )}
          </div>
        ) : null}
      </div>
      <div className="flex flex-col gap-3">
        {schedule.plans.map((p) => (
          <section key={p.id} className="flex flex-col gap-1">
            <h3 className="flex items-baseline justify-between gap-2 text-sm font-medium">
              <span>{weekdaysLabel(p.weekdays)}</span>
              <span className="text-muted tabular-nums">{span(p.periods)}</span>
            </h3>
            <ol className="flex flex-col text-sm">
              {p.periods.map((x) => (
                <li
                  key={x.id}
                  className={cn(
                    'flex items-center justify-between gap-2 border-t border-border py-1',
                    x.kind === 'break' && 'text-muted',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    {x.kind === 'break' ? <Coffee className="size-3.5" aria-hidden /> : null}
                    {x.name}
                    {x.kind === 'break' ? <span className="sr-only">(break)</span> : null}
                  </span>
                  <span className="tabular-nums">
                    {x.start}–{x.end}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </Card>
  );
}

interface PeriodRow {
  id?: string;
  name: string;
  kind: PeriodKind;
  start: string;
  end: string;
}
interface PlanRow {
  id?: string;
  weekdays: number[];
  periods: PeriodRow[];
}

const fromSchedule = (s: BellSchedule): PlanRow[] =>
  s.plans.map((p) => ({
    id: p.id,
    weekdays: p.weekdays,
    periods: p.periods.map((x) => ({ ...x })),
  }));
const fromSample = (): PlanRow[] =>
  SAMPLE_BELL_SCHEDULE.plans.map((p) => ({
    weekdays: [...p.weekdays],
    periods: p.periods.map((x) => ({ ...x, kind: x.kind ?? 'period' })),
  }));

/** The next row: starts where the last ends, as long as the last period (40 min if none). */
function nextRow(periods: PeriodRow[], kind: PeriodKind): PeriodRow {
  const last = periods.at(-1);
  const lastPeriod = [...periods].reverse().find((x) => x.kind === 'period');
  const ok = (t?: string) => Boolean(t && /^\d\d:\d\d$/.test(t));
  const start = last && ok(last.end) ? toMinutes(last.end) : 8 * 60;
  const len =
    kind === 'break'
      ? 15
      : lastPeriod && ok(lastPeriod.start) && ok(lastPeriod.end)
        ? Math.max(5, toMinutes(lastPeriod.end) - toMinutes(lastPeriod.start))
        : 40;
  const n = periods.filter((x) => x.kind === kind).length + 1;
  return {
    name: kind === 'break' ? (n === 1 ? 'Break' : `Break ${n}`) : `Period ${n}`,
    kind,
    start: fromMinutes(Math.min(start, 1438)),
    end: fromMinutes(Math.min(start + len, 1439)),
  };
}

function ScheduleEditor({
  all,
  versionId,
  schedule,
  sample,
  onClose,
}: {
  all: BellSchedules;
  versionId: string | undefined;
  schedule?: BellSchedule;
  sample?: true;
  onClose: () => void;
}) {
  const save = useSaveBellSchedule(versionId);
  const first = !all.data.length;
  const [name, setName] = useState(schedule?.name ?? (sample ? SAMPLE_BELL_SCHEDULE.name : ''));
  const [classes, setClasses] = useState<string[]>(schedule?.classNames ?? []);
  const [isDefault, setIsDefault] = useState(schedule?.isDefault ?? first);
  const [plans, setPlans] = useState<PlanRow[]>(
    schedule
      ? fromSchedule(schedule)
      : sample
        ? fromSample()
        : [{ weekdays: [1, 2, 3, 4, 5], periods: [nextRow([], 'period')] }],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const taken = new Map<string, string>();
  for (const s of all.data)
    if (s.id !== schedule?.id) for (const n of s.classNames) taken.set(n.toLowerCase(), s.name);
  const options = [...new Set([...all.classNames, ...classes])];

  const setPlan = (i: number, f: (p: PlanRow) => PlanRow) =>
    setPlans((ps) => ps.map((p, j) => (j === i ? f(p) : p)));
  const setPeriod = (i: number, j: number, patch: Partial<PeriodRow>) =>
    setPlan(i, (p) => ({
      ...p,
      periods: p.periods.map((x, k) => (k === j ? { ...x, ...patch } : x)),
    }));
  const dayOwner = (day: number, self: number) =>
    plans.findIndex((p, k) => k !== self && p.weekdays.includes(day));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = { name, classNames: classes, isDefault, plans };
    const check = BellScheduleInputSchema.safeParse(body);
    if (!check.success) {
      setErrors(Object.fromEntries(check.error.issues.map((i) => [i.path.join('.'), i.message])));
      return;
    }
    setErrors({});
    save.mutate(
      { id: schedule?.id, body },
      {
        onSuccess: (s) => {
          toast.success(schedule ? `${s.name} saved` : `${s.name} added`);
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

  const cell = 'h-9 w-full min-w-0';
  const alertText = (msg?: string) =>
    msg ? (
      <p role="alert" className="text-sm text-danger">
        {msg}
      </p>
    ) : null;

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-3xl"
        title={schedule ? `Change ${schedule.name}` : 'Add a bell schedule'}
        description="Periods and breaks in time order. A day plan covers the weekdays that share the same bell."
      >
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <Field label="Name" hint='e.g. "Primary" or "Senior"' error={errors.name}>
            {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}
          </Field>

          {plans.map((plan, i) => (
            <fieldset
              key={plan.id ?? `new-${i}`}
              className="flex flex-col gap-2 rounded-[10px] border border-border p-3"
            >
              <legend className="px-1 text-sm font-medium">
                Day plan {i + 1}
                {plan.weekdays.length ? ` · ${weekdaysLabel(plan.weekdays)}` : ''}
              </legend>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className="flex flex-wrap gap-1.5"
                  role="group"
                  aria-label={`Day plan ${i + 1}: days`}
                >
                  {WEEKDAYS.map((day) => {
                    const on = plan.weekdays.includes(day);
                    const owner = dayOwner(day, i);
                    return (
                      <button
                        key={day}
                        type="button"
                        aria-pressed={on}
                        disabled={owner >= 0}
                        title={owner >= 0 ? `In day plan ${owner + 1}` : undefined}
                        onClick={() =>
                          setPlan(i, (p) => ({
                            ...p,
                            weekdays: on
                              ? p.weekdays.filter((x) => x !== day)
                              : [...p.weekdays, day].sort((a, b) => a - b),
                          }))
                        }
                        className={cn(
                          inputClass,
                          'h-8 w-auto px-2.5 text-sm',
                          on && 'border-brand bg-brand/10 text-brand-text',
                          owner >= 0 && 'opacity-50',
                        )}
                      >
                        {WEEKDAY_SHORT[day - 1]}
                      </button>
                    );
                  })}
                </div>
                {plans.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setPlans((ps) => ps.filter((_, k) => k !== i))}
                  >
                    <X /> Remove day plan
                  </Button>
                ) : null}
              </div>
              {alertText(errors[`plans.${i}.weekdays`])}
              {alertText(errors[`plans.${i}.periods`])}

              <div className="overflow-x-auto">
                <div className="flex min-w-[32rem] flex-col gap-2">
                  <div className="grid grid-cols-[1fr_6.5rem_6.5rem_6.5rem_2.25rem] gap-2 text-sm text-muted">
                    <span>Name</span>
                    <span>Kind</span>
                    <span>Starts</span>
                    <span>Ends</span>
                    <span />
                  </div>
                  {plan.periods.map((x, j) => {
                    const at = `plans.${i}.periods.${j}`;
                    const rowErr = ['name', 'start', 'end', 'id']
                      .map((k) => errors[`${at}.${k}`])
                      .filter(Boolean);
                    const label = `Day plan ${i + 1}, row ${j + 1}`;
                    return (
                      <div key={x.id ?? `new-${j}`} className="flex flex-col gap-1">
                        <div className="grid grid-cols-[1fr_6.5rem_6.5rem_6.5rem_2.25rem] gap-2">
                          <Input
                            aria-label={`${label}: name`}
                            aria-invalid={Boolean(errors[`${at}.name`]) || undefined}
                            className={cell}
                            value={x.name}
                            onChange={(e) => setPeriod(i, j, { name: e.target.value })}
                          />
                          <select
                            aria-label={`${label}: kind`}
                            className={cn(inputClass, cell)}
                            value={x.kind}
                            onChange={(e) =>
                              setPeriod(i, j, { kind: e.target.value as PeriodKind })
                            }
                          >
                            <option value="period">Period</option>
                            <option value="break">Break</option>
                          </select>
                          <Input
                            type="time"
                            aria-label={`${label}: starts`}
                            aria-invalid={Boolean(errors[`${at}.start`]) || undefined}
                            className={cell}
                            value={x.start}
                            onChange={(e) => setPeriod(i, j, { start: e.target.value })}
                          />
                          <Input
                            type="time"
                            aria-label={`${label}: ends`}
                            aria-invalid={Boolean(errors[`${at}.end`]) || undefined}
                            className={cell}
                            value={x.end}
                            onChange={(e) => setPeriod(i, j, { end: e.target.value })}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={plan.periods.length <= 1}
                            aria-label={`Remove ${label}`}
                            onClick={() =>
                              setPlan(i, (p) => ({
                                ...p,
                                periods: p.periods.filter((_, k) => k !== j),
                              }))
                            }
                          >
                            <X />
                          </Button>
                        </div>
                        {rowErr.length ? (
                          <span role="alert" className="text-[0.857rem] text-danger">
                            {rowErr.join(' · ')}
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {(['period', 'break'] as const).map((kind) => (
                  <Button
                    key={kind}
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={plan.periods.length >= MAX_PERIODS}
                    onClick={() =>
                      setPlan(i, (p) => ({
                        ...p,
                        periods: [...p.periods, nextRow(p.periods, kind)],
                      }))
                    }
                  >
                    {kind === 'break' ? <Coffee /> : <Plus />} Add {kind}
                  </Button>
                ))}
              </div>
            </fieldset>
          ))}
          {alertText(errors.plans)}
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={
                plans.length >= MAX_DAY_PLANS || plans.flatMap((p) => p.weekdays).length >= 7
              }
              onClick={() =>
                setPlans((ps) => [
                  ...ps,
                  // A new plan starts as a copy of the first plan's bell, without its days.
                  {
                    weekdays: [],
                    periods: (ps[0]?.periods ?? []).map(({ id: _id, ...x }) => ({ ...x })),
                  },
                ])
              }
            >
              <Plus /> Add day plan
            </Button>
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Classes that use it</legend>
            {alertText(errors.classNames)}
            {options.length ? (
              <div className="flex flex-wrap gap-2">
                {options.map((n) => {
                  const on = classes.includes(n);
                  const other = taken.get(n.toLowerCase());
                  return (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={on}
                      disabled={Boolean(other) && !on}
                      title={other && !on ? `Uses ${other}` : undefined}
                      onClick={() => setClasses((c) => (on ? c.filter((x) => x !== n) : [...c, n]))}
                      className={cn(
                        inputClass,
                        'h-8 w-auto px-3 text-sm',
                        on && 'border-brand bg-brand/10 text-brand-text',
                        other && !on && 'opacity-50',
                      )}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-muted">No classes this year yet.</p>
            )}
          </fieldset>

          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={isDefault}
              disabled={schedule?.isDefault || first}
              onCheckedChange={setIsDefault}
            />
            <span className="flex items-center gap-1">
              <Star className="size-4" aria-hidden /> School default: used by every class no other
              bell names
            </span>
          </label>
          {alertText(errors.isDefault)}

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              {schedule ? 'Save bell schedule' : 'Add bell schedule'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
