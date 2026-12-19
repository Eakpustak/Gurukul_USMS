import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Printer,
  UserRoundCheck,
  UserRoundPlus,
  X,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  COVER_REASONS,
  COVER_REASON_LABEL,
  todayIst,
  type CoverDay,
  type CoverPeriod,
  type CoverReason,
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
import { PrintLetterhead } from '../../../lib/SchoolLogo';
import { useAway, useCoverAction, useCoverDay, useCoverFree, useCoverReport } from '../api';

// Module routes are registered at runtime, so their paths aren't in the router's literal types.
const HERE: string = '/timetable/substitutes';
const BELLS: string = '/timetable';

const dayFmt = new Intl.DateTimeFormat('en-IN', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const monthFmt = new Intl.DateTimeFormat('en-IN', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const shiftDay = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const shiftMonth = (m: string, n: number) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
const closedText = (c: NonNullable<CoverDay['closed']>) =>
  c.kind === 'weekly'
    ? 'A weekly off: no periods to cover.'
    : c.kind === 'holiday'
      ? `A holiday (${c.title}): no periods to cover.`
      : c.kind === 'no-year'
        ? 'No academic year covers this day.'
        : 'No timetable is in use on this day.';

type Away = CoverDay['away'][number];

/**
 * Substitutes (timetable slice 5): the office or principal covers an away teacher's periods on a
 * day with a free teacher; a printable daily list and a monthly count per teacher.
 */
export default function SubstitutesPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { date?: string; tab?: 'day' | 'month' };
  const date = search.date && /^\d{4}-\d{2}-\d{2}$/.test(search.date) ? search.date : todayIst();
  const tab = search.tab === 'month' ? 'month' : 'day';
  const go = (s: { date?: string; tab?: 'day' | 'month' }) =>
    void navigate({ to: HERE, search: { date, tab, ...s } as never, replace: true });

  return (
    <div className="flex flex-col gap-5">
      <PrintLetterhead />
      <div className="print:hidden">
        <Button asChild variant="ghost" size="sm">
          <Link to={BELLS}>
            <ArrowLeft /> Timetable
          </Link>
        </Button>
      </div>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Substitutes</h1>
          <p className="text-muted print:hidden">
            Cover an away teacher’s periods with a teacher who is free then. Teachers on approved
            leave show here by themselves; add anyone away for training or other duty. Nobody away
            that day can be a substitute.
          </p>
        </div>
        <div role="tablist" aria-label="Show" className="flex gap-1.5 print:hidden">
          {(
            [
              ['day', 'Day'],
              ['month', 'Month report'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => go({ tab: key })}
              className={cn(
                'h-9 rounded-full border px-4 text-sm',
                tab === key ? 'border-brand bg-brand/10 font-medium' : 'border-border text-muted',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </header>
      {tab === 'day' ? (
        <DayBoard date={date} onDate={(d) => go({ date: d })} />
      ) : (
        <MonthReport month={date.slice(0, 7)} onMonth={(m) => go({ date: `${m}-01` })} />
      )}
    </div>
  );
}

function DayBoard({ date, onDate }: { date: string; onDate: (d: string) => void }) {
  const q = useCoverDay(date);
  const away = useAway(date);
  const setAway = (staffId: string, on: boolean) =>
    away.mutate(
      { staffId, away: on },
      {
        onSuccess: (freed) => {
          if (freed)
            toast.warning(`${freed} ${freed === 1 ? 'period' : 'periods'} to cover again`, {
              description: 'They were down as a substitute that day. They are told.',
            });
        },
        onError: (e) => toast.error('Couldn’t save', { description: e.message }),
      },
    );
  const [picking, setPicking] = useState<{ away: Away; period: CoverPeriod } | null>(null);
  const [adding, setAdding] = useState('');
  const d = q.data;
  const onBoard = new Set(d?.away.map((a) => a.staff.id));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <div className="flex items-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            aria-label="Previous day"
            onClick={() => onDate(shiftDay(date, -1))}
          >
            <ChevronLeft />
          </Button>
          <Field label="Day">
            {(p) => (
              <Input
                {...p}
                type="date"
                value={date}
                onChange={(e) => e.target.value && onDate(e.target.value)}
              />
            )}
          </Field>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Next day"
            onClick={() => onDate(shiftDay(date, 1))}
          >
            <ChevronRight />
          </Button>
        </div>
        {d && !d.closed ? (
          <>
            <div className="w-60">
              <Field label="Also away (training, duty…)">
                {(p) => (
                  <select
                    {...p}
                    className={inputClass}
                    value={adding}
                    onChange={(e) => {
                      const id = e.target.value;
                      if (id) setAway(id, true);
                      setAdding('');
                    }}
                  >
                    <option value="">Add a teacher…</option>
                    {d.teachers
                      .filter((t) => !onBoard.has(t.id))
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </select>
                )}
              </Field>
            </div>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer /> Print the list
            </Button>
          </>
        ) : null}
      </div>

      <h2 className="text-lg font-medium">{dayFmt.format(new Date(`${date}T00:00:00Z`))}</h2>
      {q.isError ? (
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : !d ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : d.closed ? (
        <p className="text-sm text-muted">{closedText(d.closed)}</p>
      ) : !d.away.length ? (
        <EmptyState icon={<UserRoundCheck />} title="Nobody away">
          No teacher is on approved leave this day. Add a teacher above if someone is away for
          training or other duty.
        </EmptyState>
      ) : (
        <>
          <p className="text-sm text-muted" aria-live="polite">
            {d.covered} covered · {d.open} still to cover
          </p>
          <ul className="flex flex-col gap-3">
            {d.away.map((a) => (
              <li key={a.staff.id}>
                <Card className="flex flex-col gap-3 p-4 print:break-inside-avoid">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{a.staff.name}</span>
                    {a.leave ? (
                      <Badge tone="info">
                        {a.leave.typeName}
                        {a.leave.halfDay
                          ? ` · ${a.leave.halfDay === 'first' ? 'first' : 'second'} half`
                          : ''}
                      </Badge>
                    ) : (
                      <Badge tone="neutral">Away</Badge>
                    )}
                    {a.marked ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="print:hidden"
                        aria-label={`Take ${a.staff.name} off the list`}
                        onClick={() => setAway(a.staff.id, false)}
                      >
                        <X />
                      </Button>
                    ) : null}
                  </div>
                  {!a.periods.length ? (
                    <p className="text-sm text-muted">No periods this day.</p>
                  ) : (
                    <ul className="flex flex-col divide-y divide-border">
                      {a.periods.map((p) => (
                        <PeriodRow
                          key={p.lessonId}
                          date={date}
                          period={p}
                          onPick={() => setPicking({ away: a, period: p })}
                        />
                      ))}
                    </ul>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
      <PickDialog date={date} picking={picking} onClose={() => setPicking(null)} />
    </div>
  );
}

function PeriodRow({
  date,
  period: p,
  onPick,
}: {
  date: string;
  period: CoverPeriod;
  onPick: () => void;
}) {
  const act = useCoverAction();
  return (
    <li className="flex flex-wrap items-center gap-3 py-2 text-sm">
      <span className="w-28 shrink-0 font-mono tabular-nums text-muted">
        {p.start}–{p.end}
      </span>
      <span className="min-w-40 flex-1">
        <span className="font-medium">{p.periodName}</span> · {p.subjectName}
        {p.group ? ` (${p.group})` : ''} · {p.sections.join(', ')}
      </span>
      {p.cover ? (
        <span className="flex flex-wrap items-center gap-2">
          <Badge tone="success">{p.cover.substitute.name}</Badge>
          {p.cover.note ? <span className="text-muted">{p.cover.note}</span> : null}
          <span className="flex gap-1 print:hidden">
            <Button variant="ghost" size="sm" onClick={onPick}>
              Change
            </Button>
            <Button
              variant="ghost"
              size="sm"
              loading={act.isPending}
              onClick={() =>
                act.mutate(
                  { kind: 'remove', id: p.cover!.id },
                  {
                    onSuccess: () =>
                      toast.success('Substitute removed', {
                        description: `${p.periodName} on ${date}. They are told.`,
                      }),
                    onError: (e) => toast.error('Couldn’t remove', { description: e.message }),
                  },
                )
              }
            >
              Remove
            </Button>
          </span>
        </span>
      ) : (
        <>
          <Badge tone="warning">To cover</Badge>
          <Button variant="outline" size="sm" className="print:hidden" onClick={onPick}>
            <UserRoundPlus /> Choose substitute
          </Button>
        </>
      )}
    </li>
  );
}

function PickDialog({
  date,
  picking,
  onClose,
}: {
  date: string;
  picking: { away: Away; period: CoverPeriod } | null;
  onClose: () => void;
}) {
  const p = picking?.period ?? null;
  const free = useCoverFree(date, p?.lessonId ?? null);
  const act = useCoverAction();
  const [chosen, setChosen] = useState('');
  const [reason, setReason] = useState<CoverReason>('leave');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!picking) return;
    setChosen(picking.period.cover?.substitute.id ?? '');
    setReason(picking.period.cover?.reason ?? (picking.away.leave ? 'leave' : 'training'));
    setNote(picking.period.cover?.note ?? '');
    setError(null);
  }, [picking]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!picking || !p) return;
    if (!chosen) return setError('Choose a teacher');
    act.mutate(
      {
        kind: 'put',
        body: {
          date,
          lessonId: p.lessonId,
          substituteId: chosen,
          reason,
          note: note.trim() || null,
        },
      },
      {
        onSuccess: () => {
          const name = free.data?.data.find((t) => t.id === chosen)?.name ?? 'The substitute';
          toast.success('Substitute set', { description: `${name} is told.` });
          onClose();
        },
        onError: (err) => setError(err.message),
      },
    );
  };

  return (
    <Dialog open={!!picking} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-lg"
        title="Choose a substitute"
        description={
          picking && p
            ? `${p.periodName} ${p.start}–${p.end} · ${p.subjectName} · ${p.sections.join(', ')}, for ${picking.away.staff.name}`
            : undefined
        }
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Free in this period</legend>
            {free.isError ? (
              <p role="alert" className="text-sm text-danger">
                {free.error.message}
              </p>
            ) : !free.data ? (
              <Skeleton className="h-24" aria-busy />
            ) : !free.data.data.length ? (
              <p className="text-sm text-muted">
                Nobody is free then. Every other teacher has a class, is covering, or is away.
              </p>
            ) : (
              <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
                {free.data.data.map((t) => (
                  <li key={t.id}>
                    <label
                      className={cn(
                        'flex cursor-pointer items-center gap-3 rounded-[10px] border px-3 py-2 text-sm',
                        chosen === t.id ? 'border-brand bg-brand/10' : 'border-border',
                      )}
                    >
                      <input
                        type="radio"
                        name="substitute"
                        value={t.id}
                        checked={chosen === t.id}
                        onChange={() => setChosen(t.id)}
                        className="size-4 accent-brand"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{t.name}</span>
                        <span className="text-muted"> · {t.designation}</span>
                      </span>
                      {t.knowsClass ? <Badge tone="info">Teaches this class</Badge> : null}
                      <span className="text-xs text-muted">{t.thisWeek} this week</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
          <Field label="Why the teacher is away">
            {(fp) => (
              <select
                {...fp}
                className={inputClass}
                value={reason}
                onChange={(e) => setReason(e.target.value as CoverReason)}
              >
                {COVER_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {COVER_REASON_LABEL[r]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Note for the substitute" hint="Optional, for example where the work is.">
            {(fp) => (
              <Input
                {...fp}
                maxLength={200}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={act.isPending}>
              Set substitute
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MonthReport({ month, onMonth }: { month: string; onMonth: (m: string) => void }) {
  const q = useCoverReport(month, true);
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          aria-label="Previous month"
          onClick={() => onMonth(shiftMonth(month, -1))}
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
          onClick={() => onMonth(shiftMonth(month, 1))}
        >
          <ChevronRight />
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="ml-auto print:hidden"
          onClick={() => window.print()}
        >
          <Printer /> Print
        </Button>
      </div>
      {q.isError ? (
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-40" aria-busy />
      ) : !q.data.data.length ? (
        <p className="text-sm text-muted">No substitutions this month.</p>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <caption className="sr-only">Substitutions per teacher</caption>
            <thead>
              <tr className="border-b border-border text-left text-muted">
                <th scope="col" className="px-4 py-2 font-medium">
                  Teacher
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Periods taken
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Own periods covered
                </th>
              </tr>
            </thead>
            <tbody>
              {q.data.data.map((r) => (
                <tr key={r.staff.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-2">{r.staff.name}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{r.taken}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{r.coveredFor}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="text-muted">
                <td className="px-4 py-2">Total</td>
                <td className="px-4 py-2 text-right tabular-nums">{q.data.total}</td>
                <td className="px-4 py-2 text-right tabular-nums">{q.data.total}</td>
              </tr>
            </tfoot>
          </table>
        </Card>
      )}
    </div>
  );
}
