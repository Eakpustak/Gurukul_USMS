import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { ArrowLeft, CalendarDays, Flag, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  closedReason,
  CORE_PERMISSIONS,
  eachDate,
  HOLIDAY_TYPE_LABEL,
  HOLIDAY_TYPES,
  NATIONAL_HOLIDAYS,
  WEEKDAY_LABEL,
  type Calendar,
  type Holiday,
  type HolidayCreate,
  type HolidayType,
  type WorkingWeek,
} from '@usms/shared';
import {
  cn,
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Input,
  inputClass,
  Skeleton,
  toast,
} from '@usms/ui';
import { api, unwrap } from '../../lib/api';
import { useBootstrap, useCan } from '../../lib/bootstrap';
import { formatDate } from '../../lib/format';
import { useAcademicYears } from '../../lib/queries';

/* ------------------------------------------------------------- helpers */

const utc = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const dayMonth = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
});
const weekday = new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'short' });
const monthYear = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'UTC',
  month: 'long',
  year: 'numeric',
});
const monthShort = new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', month: 'short' });

/** "2 Oct, Fri" or "17 – 25 Oct". */
function rangeLabel(start: string, end: string) {
  if (start === end) return `${dayMonth.format(utc(start))}, ${weekday.format(utc(start))}`;
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  return sameMonth
    ? `${Number(start.slice(8))} – ${dayMonth.format(utc(end))}`
    : `${dayMonth.format(utc(start))} – ${dayMonth.format(utc(end))}`;
}

const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th'];
/** Monday first, the way school timetables are written. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

function weekSummary(w: WorkingWeek) {
  const off = WEEK_ORDER.filter((d) => w.weeklyOff.includes(d)).map((d) => WEEKDAY_LABEL[d]);
  const sats = w.offSaturdays.length
    ? `${w.offSaturdays.map((n) => ORDINAL[n - 1]).join(' and ')} Saturday`
    : null;
  const parts = [...off.map((d) => `every ${d}`), ...(sats ? [sats] : [])];
  return parts.length ? `Closed ${parts.join(', ')}.` : 'Open every day of the week.';
}

const calendarKey = (id: string | undefined) => ['settings', 'calendar', id] as const;

function useCalendarWrite<A>(yearId: string, fn: (a: A) => Promise<Calendar>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (c) => {
      qc.setQueryData(calendarKey(yearId), c);
      void qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

/* ---------------------------------------------------------------- page */

export function CalendarPage() {
  const boot = useBootstrap();
  const canYears = useCan(CORE_PERMISSIONS.yearRead);
  const canSettings = useCan(CORE_PERMISSIONS.profileRead);
  const canManage = useCan(CORE_PERMISSIONS.calendarManage);
  const years = useAcademicYears(canYears);
  const search = useSearch({ strict: false }) as { year?: string };
  const navigate = useNavigate();
  const yearId = search.year ?? boot.data?.settings.academicYear?.id;

  const cal = useQuery({
    queryKey: calendarKey(yearId),
    enabled: Boolean(yearId),
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/academic-years/{id}/calendar', { params: { path: { id: yearId! } } }),
      ),
  });

  const yearList = years.data?.data ?? [];
  const SETTINGS: string = '/settings';
  const CAL: string = '/calendar';

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-2xl flex-col gap-2">
          {canSettings ? (
            <Link
              to={SETTINGS}
              className="flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text"
            >
              <ArrowLeft className="size-4" /> Settings
            </Link>
          ) : null}
          <h1 className="text-[2rem] font-semibold">School calendar</h1>
          <p className="text-muted">
            Terms, the working week and holidays. Attendance skips the days the school is closed.
          </p>
        </div>
        {yearList.length > 1 ? (
          <div className="w-44 shrink-0">
            <select
              aria-label="Academic year"
              value={yearId ?? ''}
              onChange={(e) =>
                void navigate({ to: CAL, search: { year: e.target.value } as never, replace: true })
              }
              className={cn(inputClass, 'h-9')}
            >
              {yearList.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.label}
                  {y.isCurrent ? ' (current)' : ''}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </header>

      {!yearId && boot.data ? (
        <Card>
          <EmptyState icon={<CalendarDays />} title="No academic year yet">
            {canSettings
              ? 'Add the current academic year in Settings first. The calendar belongs to a year.'
              : 'Your school has not set up the academic year yet.'}
          </EmptyState>
        </Card>
      ) : cal.isError ? (
        <Card>
          <ErrorState detail={cal.error.message} onRetry={() => void cal.refetch()} />
        </Card>
      ) : !cal.data ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      ) : (
        <CalendarBody c={cal.data} canManage={canManage} />
      )}
    </div>
  );
}

function CalendarBody({ c, canManage }: { c: Calendar; canManage: boolean }) {
  const today = new Date().toISOString().slice(0, 10);
  const term =
    c.terms.find((t) => t.startDate <= today && today <= t.endDate) ??
    c.terms.find((t) => t.startDate > today);
  return (
    <>
      <Card className="grid grid-cols-1 divide-y divide-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <Stat label={`School days in ${c.year.label}`} value={String(c.summary.schoolDays)} />
        <Stat
          label="Closed for holidays"
          value={`${c.summary.holidayDays} ${c.summary.holidayDays === 1 ? 'day' : 'days'}`}
        />
        <Stat
          label={term && term.startDate <= today ? 'Current term' : 'Next term'}
          value={term ? term.name : '—'}
          sub={term ? `${rangeLabel(term.startDate, term.endDate)}` : 'No terms set'}
        />
      </Card>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <WeekCard c={c} canManage={canManage} />
          <TermsCard c={c} canManage={canManage} />
        </div>
        <HolidaysCard c={c} canManage={canManage} />
      </div>
      <YearGlance c={c} today={today} />
    </>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="flex flex-col gap-0.5 px-5 py-4">
      <span className="text-xs text-muted">{label}</span>
      <span className="text-[1.571rem] font-semibold tabular">{value}</span>
      {sub ? <span className="text-xs text-muted">{sub}</span> : null}
    </div>
  );
}

/* ---------------------------------------------------------------- week */

function WeekCard({ c, canManage }: { c: Calendar; canManage: boolean }) {
  const [w, setW] = useState<WorkingWeek>(c.week);
  useEffect(() => setW(c.week), [c.week]);
  const save = useCalendarWrite(c.year.id, (body: WorkingWeek) =>
    unwrap(
      api.PUT('/api/v1/academic-years/{id}/week', { params: { path: { id: c.year.id } }, body }),
    ),
  );
  const dirty = JSON.stringify(w) !== JSON.stringify(c.week);
  const satOff = w.weeklyOff.includes(6);
  const toggle = (list: number[], v: number) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v].sort();

  return (
    <Card>
      <div className="border-b border-border px-5 py-3">
        <h2 className="text-sm font-medium">Working week</h2>
      </div>
      <div className="flex flex-col gap-4 p-5">
        {canManage ? (
          <>
            <div className="flex flex-col gap-2">
              <span className="text-[0.929rem] text-muted">Tap a day to close it every week.</span>
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                {WEEK_ORDER.map((d) => {
                  const off = w.weeklyOff.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={!off}
                      onClick={() =>
                        setW({
                          weeklyOff: toggle(w.weeklyOff, d),
                          offSaturdays: d === 6 ? [] : w.offSaturdays,
                        })
                      }
                      className={`flex min-h-11 flex-col items-center justify-center rounded-[var(--radius-input)] border text-xs transition-colors focus-visible:outline-none focus-visible:shadow-focus ${
                        off
                          ? 'border-dashed border-border text-muted'
                          : 'border-border-strong bg-surface-2 text-text'
                      }`}
                    >
                      <span className="font-medium">
                        {WEEKDAY_LABEL[d].slice(0, 3)}
                        <span className="sr-only">{WEEKDAY_LABEL[d].slice(3)}</span>
                      </span>
                      <span className="text-[0.786rem]">{off ? 'Closed' : 'Open'}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            {!satOff ? (
              <div className="flex flex-col gap-2">
                <span className="text-[0.929rem] text-muted">Saturdays closed in each month</span>
                <div className="flex flex-wrap gap-1.5">
                  {[1, 2, 3, 4, 5].map((n) => {
                    const on = w.offSaturdays.includes(n);
                    return (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setW({ ...w, offSaturdays: toggle(w.offSaturdays, n) })}
                        className={`min-h-9 rounded-full border px-3 text-sm transition-colors focus-visible:outline-none focus-visible:shadow-focus ${
                          on
                            ? 'border-brand/40 bg-brand/10 text-brand-text'
                            : 'border-border text-muted hover:text-text'
                        }`}
                      >
                        {ORDINAL[n - 1]}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            <p className="text-sm">{weekSummary(w)}</p>
            {dirty ? (
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setW(c.week)}>
                  Undo
                </Button>
                <Button
                  variant="primary"
                  loading={save.isPending}
                  onClick={() =>
                    save.mutate(w, {
                      onSuccess: () => toast.success('Working week saved'),
                      onError: (e) => toast.error("That didn't save", { description: e.message }),
                    })
                  }
                >
                  Save week
                </Button>
              </div>
            ) : null}
          </>
        ) : (
          <p className="text-sm">{weekSummary(c.week)}</p>
        )}
      </div>
    </Card>
  );
}

/* --------------------------------------------------------------- terms */

type TermRow = { name: string; startDate: string; endDate: string };

function TermsCard({ c, canManage }: { c: Calendar; canManage: boolean }) {
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState<TermRow[]>([]);
  const save = useCalendarWrite(c.year.id, (terms: TermRow[]) =>
    unwrap(
      api.PUT('/api/v1/academic-years/{id}/terms', {
        params: { path: { id: c.year.id } },
        body: { terms },
      }),
    ),
  );
  const start = () => {
    setRows(
      c.terms.length
        ? c.terms.map(({ name, startDate, endDate }) => ({ name, startDate, endDate }))
        : [{ name: 'Term 1', startDate: c.year.startDate, endDate: '' }],
    );
    setEditing(true);
  };
  const set = (i: number, patch: Partial<TermRow>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const addRow = () => {
    const last = rows[rows.length - 1];
    const next = last?.endDate
      ? new Date(utc(last.endDate).getTime() + 86_400_000).toISOString().slice(0, 10)
      : '';
    setRows([
      ...rows,
      { name: `Term ${rows.length + 1}`, startDate: next, endDate: c.year.endDate },
    ]);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(rows, {
      onSuccess: () => {
        setEditing(false);
        toast.success('Terms saved');
      },
      onError: (err) => toast.error("That didn't save", { description: err.message }),
    });
  };

  return (
    <Card>
      <div className="flex items-center justify-between border-b border-border px-5 py-2">
        <h2 className="text-sm font-medium">Terms</h2>
        {canManage && !editing ? (
          <Button size="sm" variant="ghost" onClick={start}>
            <Pencil /> {c.terms.length ? 'Change' : 'Set terms'}
          </Button>
        ) : null}
      </div>
      {!editing ? (
        c.terms.length ? (
          <ul className="divide-y divide-border">
            {c.terms.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                <span className="font-medium">{t.name}</span>
                <span className="text-muted tabular">
                  {formatDate(t.startDate)} – {formatDate(t.endDate)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-4 text-sm text-muted">
            No terms yet. Exams and term fees will use them.
          </p>
        )
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3 p-5">
          {rows.map((r, i) => (
            <div
              key={i}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
            >
              <Field label="Name">
                {(p) => (
                  <Input
                    {...p}
                    value={r.name}
                    onChange={(e) => set(i, { name: e.target.value })}
                    required
                  />
                )}
              </Field>
              <div className="hidden sm:block">
                <Field label="From">
                  {(p) => (
                    <Input
                      {...p}
                      type="date"
                      min={c.year.startDate}
                      max={c.year.endDate}
                      value={r.startDate}
                      onChange={(e) => set(i, { startDate: e.target.value })}
                      required
                    />
                  )}
                </Field>
              </div>
              <div className="hidden sm:block">
                <Field label="To">
                  {(p) => (
                    <Input
                      {...p}
                      type="date"
                      min={r.startDate || c.year.startDate}
                      max={c.year.endDate}
                      value={r.endDate}
                      onChange={(e) => set(i, { endDate: e.target.value })}
                      required
                    />
                  )}
                </Field>
              </div>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`Remove ${r.name || 'term'}`}
                onClick={() => setRows(rows.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </Button>
              {/* Phones: dates on their own row. */}
              <div className="col-span-2 grid grid-cols-2 gap-2 sm:hidden">
                <Input
                  type="date"
                  aria-label={`${r.name} from`}
                  value={r.startDate}
                  onChange={(e) => set(i, { startDate: e.target.value })}
                  required
                />
                <Input
                  type="date"
                  aria-label={`${r.name} to`}
                  value={r.endDate}
                  onChange={(e) => set(i, { endDate: e.target.value })}
                  required
                />
              </div>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={addRow}
              disabled={rows.length >= 6}
            >
              <Plus /> Add term
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={save.isPending}>
                Save terms
              </Button>
            </div>
          </div>
        </form>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------ holidays */

type HolidayForm = { title: string; startDate: string; endDate: string; type: HolidayType };

function HolidaysCard({ c, canManage }: { c: Calendar; canManage: boolean }) {
  const [dialog, setDialog] = useState<{ holiday?: Holiday } | null>(null);
  const [removing, setRemoving] = useState<Holiday | null>(null);
  const national = useCalendarWrite(c.year.id, () =>
    unwrap(
      api.POST('/api/v1/academic-years/{id}/holidays/national', {
        params: { path: { id: c.year.id } },
      }),
    ),
  );
  const remove = useCalendarWrite(c.year.id, (id: string) =>
    unwrap(api.DELETE('/api/v1/holidays/{id}', { params: { path: { id } } })),
  );

  const missingNational = NATIONAL_HOLIDAYS.some((n) => {
    for (
      let y = Number(c.year.startDate.slice(0, 4));
      y <= Number(c.year.endDate.slice(0, 4));
      y++
    ) {
      const d = `${y}-${String(n.month).padStart(2, '0')}-${String(n.day).padStart(2, '0')}`;
      if (
        d >= c.year.startDate &&
        d <= c.year.endDate &&
        !c.holidays.some((h) => h.startDate === d)
      )
        return true;
    }
    return false;
  });

  const byMonth = useMemo(() => {
    const m = new Map<string, Holiday[]>();
    for (const h of c.holidays) {
      const k = h.startDate.slice(0, 7);
      m.set(k, [...(m.get(k) ?? []), h]);
    }
    return [...m];
  }, [c.holidays]);

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-2">
        <h2 className="text-sm font-medium">Holidays</h2>
        {canManage ? (
          <div className="flex gap-1">
            {missingNational ? (
              <Button
                size="sm"
                variant="ghost"
                loading={national.isPending}
                onClick={() =>
                  national.mutate(undefined, {
                    onSuccess: () => toast.success('National holidays added'),
                    onError: (e) => toast.error("That didn't save", { description: e.message }),
                  })
                }
              >
                <Flag /> Add national holidays
              </Button>
            ) : null}
            <Button size="sm" variant="outline" onClick={() => setDialog({})}>
              <Plus /> Add holiday
            </Button>
          </div>
        ) : null}
      </div>
      {byMonth.length ? (
        <div className="flex flex-col">
          {byMonth.map(([month, list]) => (
            <section key={month} aria-label={monthYear.format(utc(`${month}-01`))}>
              <h3 className="border-b border-border bg-surface-2/50 px-5 py-1.5 text-xs font-medium text-muted">
                {monthYear.format(utc(`${month}-01`))}
              </h3>
              <ul className="divide-y divide-border">
                {list.map((h) => (
                  <li key={h.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                    <span className="w-28 shrink-0 tabular text-muted">
                      {rangeLabel(h.startDate, h.endDate)}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">{h.title}</span>
                    <Badge tone={h.type === 'national' ? 'brand' : 'outline'}>
                      {HOLIDAY_TYPE_LABEL[h.type]}
                    </Badge>
                    <span className="hidden w-24 text-right text-xs text-muted sm:inline">
                      {h.schoolDaysOff
                        ? `${h.schoolDaysOff} school ${h.schoolDaysOff === 1 ? 'day' : 'days'}`
                        : 'Already closed'}
                    </span>
                    {canManage ? (
                      <span className="flex">
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Edit ${h.title}`}
                          onClick={() => setDialog({ holiday: h })}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Remove ${h.title}`}
                          onClick={() => setRemoving(h)}
                        >
                          <Trash2 />
                        </Button>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <p className="px-5 py-6 text-sm text-muted">
          {canManage
            ? 'No holidays yet. Add festivals and vacations as your school announces them.'
            : 'No holidays announced yet.'}
        </p>
      )}

      {dialog ? (
        <HolidayDialog c={c} holiday={dialog.holiday} onClose={() => setDialog(null)} />
      ) : null}

      <Dialog open={Boolean(removing)} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent
          title={`Remove ${removing?.title ?? 'holiday'}?`}
          description="Those days become school days again. Attendance will expect them."
          footer={
            <>
              <Button variant="ghost" onClick={() => setRemoving(null)}>
                Keep it
              </Button>
              <Button
                variant="destructive"
                loading={remove.isPending}
                onClick={() =>
                  removing &&
                  remove.mutate(removing.id, {
                    onSuccess: () => {
                      setRemoving(null);
                      toast.success('Holiday removed');
                    },
                    onError: (e) => toast.error("That didn't save", { description: e.message }),
                  })
                }
              >
                Remove
              </Button>
            </>
          }
        />
      </Dialog>
    </Card>
  );
}

function HolidayDialog({
  c,
  holiday,
  onClose,
}: {
  c: Calendar;
  holiday?: Holiday;
  onClose: () => void;
}) {
  const [f, setF] = useState<HolidayForm>(
    holiday
      ? {
          title: holiday.title,
          startDate: holiday.startDate,
          endDate: holiday.endDate,
          type: holiday.type,
        }
      : { title: '', startDate: '', endDate: '', type: 'festival' },
  );
  const [error, setError] = useState<string | null>(null);
  const save = useCalendarWrite(c.year.id, (body: HolidayCreate) =>
    holiday
      ? unwrap(api.PATCH('/api/v1/holidays/{id}', { params: { path: { id: holiday.id } }, body }))
      : unwrap(
          api.POST('/api/v1/academic-years/{id}/holidays', {
            params: { path: { id: c.year.id } },
            body,
          }),
        ),
  );
  const days =
    f.startDate && (!f.endDate || f.endDate >= f.startDate)
      ? eachDate(f.startDate, f.endDate || f.startDate).filter((d) => !closedReason(d, c.week, []))
          .length
      : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    save.mutate(
      { title: f.title, startDate: f.startDate, endDate: f.endDate || undefined, type: f.type },
      {
        onSuccess: () => {
          toast.success(holiday ? 'Holiday saved' : 'Holiday added');
          onClose();
        },
        onError: (err) => setError(err.message),
      },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={holiday ? 'Change holiday' : 'Add a holiday'}
        description={`Within ${c.year.label}. Leave "To" empty for a single day.`}
      >
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Name">
            {(p) => (
              <Input
                {...p}
                autoFocus
                placeholder="e.g. Diwali, Summer vacation"
                value={f.title}
                onChange={(e) => setF({ ...f, title: e.target.value })}
                required
                maxLength={80}
              />
            )}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="From">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  min={c.year.startDate}
                  max={c.year.endDate}
                  value={f.startDate}
                  onChange={(e) => setF({ ...f, startDate: e.target.value })}
                  required
                />
              )}
            </Field>
            <Field label="To" hint="Optional">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  min={f.startDate || c.year.startDate}
                  max={c.year.endDate}
                  value={f.endDate}
                  onChange={(e) => setF({ ...f, endDate: e.target.value })}
                />
              )}
            </Field>
          </div>
          <Field label="Type">
            {(p) => (
              <select
                {...p}
                value={f.type}
                onChange={(e) => setF({ ...f, type: e.target.value as HolidayType })}
                className={cn(inputClass, 'h-9')}
              >
                {HOLIDAY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {HOLIDAY_TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <p className="text-sm text-muted" aria-live="polite">
            {days === null
              ? ' '
              : days === 0
                ? 'The school is already closed on these days.'
                : `Closes the school for ${days} ${days === 1 ? 'day' : 'days'}.`}
          </p>
          {error ? (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              {holiday ? 'Save holiday' : 'Add holiday'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------- year at a glance */

function YearGlance({ c, today }: { c: Calendar; today: string }) {
  const months = useMemo(() => {
    const out: Array<{ key: string; cells: Array<string | null> }> = [];
    const days = eachDate(c.year.startDate, c.year.endDate);
    for (const d of days) {
      const key = d.slice(0, 7);
      let m = out[out.length - 1];
      if (!m || m.key !== key) {
        m = { key, cells: [] };
        // Monday-first grid: pad to the weekday of the 1st (or the year's first day).
        const lead = (utc(d).getUTCDay() + 6) % 7;
        for (let i = 0; i < lead; i++) m.cells.push(null);
        out.push(m);
      }
      m.cells.push(d);
    }
    return out;
  }, [c.year.startDate, c.year.endDate]);

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
        <h2 className="text-sm font-medium">Year at a glance</h2>
        <div className="flex items-center gap-4 text-xs text-muted" aria-hidden>
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm border border-border" /> Open
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm bg-surface-3" /> Weekly off
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm bg-brand/70" /> Holiday
          </span>
        </div>
      </div>
      {/* Visual overview only: the holiday list above carries the same facts for screen readers. */}
      <div
        aria-hidden
        className="grid grid-cols-2 gap-x-6 gap-y-5 p-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6"
      >
        {months.map((m) => (
          <div key={m.key} className="flex flex-col gap-1.5">
            <span className="text-xs font-medium">
              {monthShort.format(utc(`${m.key}-01`))} {m.key.slice(0, 4)}
            </span>
            <div className="grid grid-cols-7 gap-0.5">
              {m.cells.map((d, i) => {
                if (!d) return <span key={`pad-${i}`} />;
                const why = closedReason(d, c.week, c.holidays);
                const label = `${formatDate(d)}: ${
                  why?.kind === 'holiday' ? why.title : why ? 'weekly off' : 'school day'
                }`;
                return (
                  <span
                    key={d}
                    title={label}
                    className={`flex aspect-square items-center justify-center rounded-[3px] text-[0.714rem] tabular ${
                      why?.kind === 'holiday'
                        ? 'bg-brand/70 font-medium text-white'
                        : why
                          ? 'bg-surface-3 text-muted'
                          : 'text-text'
                    } ${d === today ? 'ring-1 ring-text' : ''}`}
                  >
                    {Number(d.slice(8))}
                  </span>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
