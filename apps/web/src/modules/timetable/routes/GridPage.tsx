import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { ArrowLeft, BellRing, Coffee, Plus, Split, UserRound, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  CellPutSchema,
  MAX_CELL_LESSONS,
  WEEKDAY_SHORT,
  type Grid,
  type Lesson,
} from '@usms/shared';
import {
  Button,
  Card,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Skeleton,
  Switch,
  cn,
  inputClass,
  toast,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { PrintLetterhead } from '../../../lib/SchoolLogo';
import { useClassOptions, useGrid, usePickedVersion, useSaveCell, useVersions } from '../api';
import { ExportButtons } from '../components/ExportButtons';
import { VersionBar } from '../components/VersionBar';
import { fieldErrors } from '../errors';

const BELLS: string = '/timetable';
const HERE: string = '/timetable/grid';
const TEACHERS: string = '/timetable/teachers';
const LAST = 'usms.timetable.section';
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

type Plan = NonNullable<Grid['schedule']>['plans'][number];
type Period = Plan['periods'][number];

/**
 * The weekly grid (timetable slice 2, timetable.md §13 (2)–(3)): one section's week on its
 * class's bell; managers set each period's lessons.
 */
export default function GridPage() {
  const search = useSearch({ strict: false }) as { section?: string };
  const navigate = useNavigate();
  const classes = useClassOptions();
  const options = (classes.data?.data ?? []).flatMap((c) =>
    c.sections.map((s) => ({ id: s.id, label: `${c.label}-${s.name}` })),
  );
  const sectionId = search.section;

  // No section in the address: the last one used, else the first.
  useEffect(() => {
    if (sectionId || !options.length) return;
    const last = localStorage.getItem(LAST);
    const pick = options.find((o) => o.id === last) ?? options[0]!;
    void navigate({ to: HERE, search: { section: pick.id } as never, replace: true });
  }, [sectionId, options, navigate]);
  useEffect(() => {
    if (sectionId) localStorage.setItem(LAST, sectionId);
  }, [sectionId]);

  const versions = useVersions();
  const { versionId, ready, pick } = usePickedVersion(versions.data);
  const q = useGrid(sectionId, versionId, ready || versions.isError);
  const [cell, setCell] = useState<{ weekday: number; period: Period } | null>(null);
  const [day, setDay] = useState<number | null>(null);

  return (
    <div className="flex flex-col gap-5">
      <PrintLetterhead />
      <div className="flex flex-wrap justify-between gap-2 print:hidden">
        <Button asChild variant="ghost" size="sm">
          <Link to={BELLS}>
            <ArrowLeft /> Bell schedules
          </Link>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link to={TEACHERS}>
            <UserRound /> Teacher timetables
          </Link>
        </Button>
      </div>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold print:text-xl">
            <span className="print:hidden">Weekly timetable</span>
            <span className="hidden print:inline">{q.data?.section.label} · Weekly timetable</span>
          </h1>
          <p className="text-muted print:hidden">
            Each period&apos;s subject and teacher. A teacher can&apos;t be in two places at once;
            combine sections or split a period into groups when they really share it.
          </p>
        </div>
        {options.length ? (
          <div className="flex flex-wrap items-end gap-2 print:hidden">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted">Section</span>
              <select
                value={sectionId ?? ''}
                onChange={(e) =>
                  void navigate({ to: HERE, search: { section: e.target.value } as never })
                }
                className={cn(inputClass, 'h-9 min-w-40')}
              >
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            {q.data?.schedule ? (
              <ExportButtons
                fileName={`timetable-${q.data.section.label}`}
                rows={() => csvRows(q.data!)}
              />
            ) : null}
          </div>
        ) : null}
      </header>

      {versions.data ? (
        <div className="print:hidden">
          <VersionBar versions={versions.data} versionId={versionId} onPick={pick} />
        </div>
      ) : null}

      {classes.isPending || (sectionId && q.isPending) ? (
        <Skeleton className="h-96 w-full rounded-[10px]" aria-busy="true" />
      ) : classes.isError || q.isError ? (
        <ErrorState
          detail={(classes.error ?? q.error)!.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void (classes.isError ? classes.refetch() : q.refetch())}
        />
      ) : !options.length ? (
        <EmptyState icon={<BellRing />} title="No classes this year">
          Add classes and sections on the Classes page first.
        </EmptyState>
      ) : !q.data ? null : !q.data.schedule ? (
        <EmptyState icon={<BellRing />} title={`No bell for ${q.data.section.label}`}>
          <span className="flex flex-col items-center gap-3">
            Add a bell schedule for this class (or a school default) to build its week.
            <Button asChild variant="outline" size="sm">
              <Link to={BELLS}>Bell schedules</Link>
            </Button>
          </span>
        </EmptyState>
      ) : (
        <>
          {/* Phones: one day at a time. */}
          <div className="flex flex-col gap-3 sm:hidden print:hidden">
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Day">
              {q.data.schedule.days.map((d) => {
                const on = (day ?? q.data!.schedule!.days[0]) === d;
                return (
                  <button
                    key={d}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => setDay(d)}
                    className={cn(
                      inputClass,
                      'h-8 w-auto px-3 text-sm',
                      on && 'border-brand bg-brand/10 text-brand-text',
                    )}
                  >
                    {WEEKDAY_SHORT[d - 1]}
                  </button>
                );
              })}
            </div>
            <DayList
              grid={q.data}
              weekday={day ?? q.data.schedule.days[0]!}
              onEdit={(weekday, period) => setCell({ weekday, period })}
            />
          </div>
          {/* Wider screens: a table per day plan. */}
          <div className="hidden flex-col gap-4 sm:flex print:flex">
            {q.data.schedule.plans.map((plan) => (
              <PlanTable
                key={plan.id}
                grid={q.data!}
                plan={plan}
                onEdit={(weekday, period) => setCell({ weekday, period })}
              />
            ))}
          </div>
        </>
      )}
      {cell && q.data ? (
        <CellEditor
          grid={q.data}
          versionId={versionId}
          weekday={cell.weekday}
          period={cell.period}
          onClose={() => setCell(null)}
        />
      ) : null}
    </div>
  );
}

const lessonsAt = (g: Grid, weekday: number, periodId: string) =>
  g.lessons.filter((l) => l.weekday === weekday && l.periodId === periodId);

/** Day, period, time, subject, teacher, group: one line per lesson. */
const csvRows = (g: Grid) => [
  ['Day', 'Period', 'From', 'To', 'Subject', 'Teacher', 'Group', 'With'],
  ...g
    .schedule!.plans.flatMap((plan) => plan.weekdays.map((d) => ({ d, plan })))
    .sort((a, b) => a.d - b.d)
    .flatMap(({ d, plan }) =>
      plan.periods
        .filter((p) => p.kind !== 'break')
        .flatMap((p) => {
          const ls = lessonsAt(g, d, p.id);
          const at = [DAY_NAMES[d - 1]!, p.name, p.start, p.end];
          return ls.length
            ? ls.map((l) => [
                ...at,
                l.subject.name,
                l.teacher?.name ?? '',
                l.group ?? '',
                l.sections
                  .filter((x) => x.id !== g.section.id)
                  .map((x) => x.label)
                  .join(' + '),
              ])
            : [[...at, '', '', '', '']];
        }),
    ),
];

function LessonChips({ grid, lessons }: { grid: Grid; lessons: Lesson[] }) {
  if (!lessons.length) return <span className="text-muted">—</span>;
  return (
    <span className="flex flex-col gap-1">
      {lessons.map((l) => {
        const others = l.sections.filter((s) => s.id !== grid.section.id);
        return (
          <span key={l.id} className="flex flex-col leading-tight">
            <span className="font-medium">
              {l.subject.code}
              {l.group ? <span className="font-normal text-muted"> · {l.group}</span> : null}
            </span>
            <span className={cn('text-[0.857rem]', !l.teacher && 'text-muted')}>
              {l.teacher?.name ?? 'No teacher'}
            </span>
            {others.length ? (
              <span className="text-[0.857rem] text-muted">
                + {others.map((s) => s.label.replace(/^Class /, '')).join(', ')}
              </span>
            ) : null}
          </span>
        );
      })}
    </span>
  );
}

/** A day per row, its periods across (issue #39); one table per bell plan, as the times differ. */
function PlanTable({
  grid,
  plan,
  onEdit,
}: {
  grid: Grid;
  plan: Plan;
  onEdit: (weekday: number, period: Period) => void;
}) {
  const days = [...plan.weekdays].sort((a, b) => a - b);
  return (
    <Card className="overflow-x-auto p-0 print:break-inside-avoid print:overflow-visible print:shadow-none">
      <table className="w-full border-collapse text-sm print:text-[0.786rem]">
        <caption className="sr-only">
          {grid.section.label}: {days.map((d) => DAY_NAMES[d - 1]).join(', ')}
        </caption>
        <thead>
          <tr className="border-b border-border bg-surface-2 text-left text-muted">
            <th
              scope="col"
              className="sticky left-0 z-10 w-24 bg-surface-2 px-3 py-2 font-medium print:static print:w-auto print:px-1.5"
            >
              Day
            </th>
            {plan.periods.map((p) => (
              <th
                key={p.id}
                scope="col"
                className={cn(
                  'border-l border-border px-2 py-2 font-medium print:px-1.5',
                  p.kind === 'break'
                    ? 'w-14 px-1 text-center text-xs font-normal'
                    : 'min-w-24 print:min-w-0',
                )}
              >
                <span className={cn('block', p.kind !== 'break' && 'text-text')}>{p.name}</span>
                <span className="block text-[0.786rem] font-normal tabular-nums">
                  {p.start}–{p.end}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={d} className="border-b border-border align-top last:border-b-0">
              <th
                scope="row"
                className="sticky left-0 z-10 bg-surface-1 px-3 py-3 text-left font-medium print:static print:px-1.5 print:py-1.5"
              >
                {DAY_NAMES[d - 1]}
              </th>
              {plan.periods.map((p) => {
                if (p.kind === 'break')
                  return (
                    <td key={p.id} className="border-l border-border bg-surface-2/60 align-middle">
                      <Coffee className="mx-auto size-3.5 text-muted" aria-label="Break" />
                    </td>
                  );
                const ls = lessonsAt(grid, d, p.id);
                return (
                  <td key={p.id} className="border-l border-border p-1">
                    {grid.canManage ? (
                      <button
                        type="button"
                        onClick={() => onEdit(d, p)}
                        aria-label={`${DAY_NAMES[d - 1]} ${p.name}: ${
                          ls.map((l) => l.subject.code).join(', ') || 'empty'
                        }. Change`}
                        className="min-h-11 w-full rounded-[8px] px-1 py-1.5 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand print:min-h-0 print:px-1 print:py-0.5"
                      >
                        <LessonChips grid={grid} lessons={ls} />
                      </button>
                    ) : (
                      <div className="px-1 py-1.5 print:px-1 print:py-0.5">
                        <LessonChips grid={grid} lessons={ls} />
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function DayList({
  grid,
  weekday,
  onEdit,
}: {
  grid: Grid;
  weekday: number;
  onEdit: (weekday: number, period: Period) => void;
}) {
  const plan = grid.schedule!.plans.find((p) => p.weekdays.includes(weekday));
  if (!plan) return null;
  return (
    <Card className="p-0">
      <ol className="flex flex-col text-sm">
        {plan.periods.map((p) => (
          <li
            key={p.id}
            className={cn(
              'flex gap-3 border-b border-border px-3 py-2 last:border-b-0',
              p.kind === 'break' && 'text-muted',
            )}
          >
            <span className="w-24 shrink-0">
              {p.name}
              <span className="block tabular-nums text-[0.857rem] text-muted">
                {p.start}–{p.end}
              </span>
            </span>
            {p.kind === 'break' ? (
              <Coffee className="size-4 self-center" aria-label="Break" />
            ) : grid.canManage ? (
              <button
                type="button"
                className="flex-1 rounded-[8px] text-left hover:bg-surface-2"
                onClick={() => onEdit(weekday, p)}
              >
                <LessonChips grid={grid} lessons={lessonsAt(grid, weekday, p.id)} />
              </button>
            ) : (
              <span className="flex-1">
                <LessonChips grid={grid} lessons={lessonsAt(grid, weekday, p.id)} />
              </span>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}

interface Row {
  id?: string;
  subjectId: string;
  teacherId: string;
  group: string;
  sectionIds: string[];
  makeSubjectTeacher: boolean;
}

function CellEditor({
  grid,
  versionId,
  weekday,
  period,
  onClose,
}: {
  grid: Grid;
  versionId: string | undefined;
  weekday: number;
  period: Period;
  onClose: () => void;
}) {
  const save = useSaveCell(grid.section.id, versionId);
  const self = grid.section.id;
  const [rows, setRows] = useState<Row[]>(
    lessonsAt(grid, weekday, period.id).map((l) => ({
      id: l.id,
      subjectId: l.subject.id,
      teacherId: l.teacher?.id ?? '',
      group: l.group ?? '',
      sectionIds: l.sections.map((s) => s.id),
      makeSubjectTeacher: false,
    })),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const sameBell = grid.sections.filter((s) => s.id !== self && s.scheduleId === grid.schedule?.id);
  const subjectOf = (id: string) => grid.subjects.find((s) => s.id === id);
  const setRow = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const blank = (): Row => ({
    subjectId: '',
    teacherId: '',
    group: '',
    sectionIds: [self],
    makeSubjectTeacher: false,
  });

  const send = (list: Row[]) => {
    const body = {
      weekday,
      periodId: period.id,
      lessons: list.map((r) => ({
        ...(r.id ? { id: r.id } : {}),
        subjectId: r.subjectId,
        teacherId: r.teacherId || null,
        group: list.length > 1 ? r.group : null,
        sectionIds: r.sectionIds,
        makeSubjectTeacher: r.makeSubjectTeacher,
      })),
    };
    const check = CellPutSchema.safeParse(body);
    if (!check.success) {
      setErrors(Object.fromEntries(check.error.issues.map((i) => [i.path.join('.'), i.message])));
      return;
    }
    setErrors({});
    save.mutate(body, {
      onSuccess: () => {
        toast.success(list.length ? `${period.name} saved` : `${period.name} cleared`);
        onClose();
      },
      onError: (err) => {
        const fe = fieldErrors(err);
        setErrors(fe);
        if (!Object.keys(fe).length) toast.error(err.message);
      },
    });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(rows);
  };

  const cell = 'h-9 w-full min-w-0';
  const alertText = (msg?: string) =>
    msg ? (
      <p role="alert" className="text-[0.857rem] text-danger">
        {msg}
      </p>
    ) : null;

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-2xl"
        title={`${grid.section.label} · ${DAY_NAMES[weekday - 1]} ${period.name}`}
        description={`${period.start}–${period.end}`}
      >
        <form className="flex flex-col gap-4" onSubmit={submit}>
          {alertText(errors.periodId)}
          {!rows.length ? <p className="text-sm text-muted">Nothing in this period.</p> : null}
          {rows.map((r, i) => {
            const at = `lessons.${i}`;
            const subj = subjectOf(r.subjectId);
            const assigned = subj?.teacher ?? null;
            const label = rows.length > 1 ? `Group ${i + 1}` : 'Lesson';
            const teachers = [
              ...(assigned ? grid.teachers.filter((x) => x.id === assigned.id) : []),
              ...grid.teachers.filter((x) => x.id !== assigned?.id),
            ];
            return (
              <fieldset
                key={r.id ?? `new-${i}`}
                className="flex flex-col gap-2 rounded-[10px] border border-border p-3"
              >
                <legend className="px-1 text-sm font-medium">{label}</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-muted">Subject</span>
                    <select
                      className={cn(inputClass, cell)}
                      aria-invalid={Boolean(errors[`${at}.subjectId`]) || undefined}
                      value={r.subjectId}
                      onChange={(e) => {
                        const next = subjectOf(e.target.value);
                        setRow(i, {
                          subjectId: e.target.value,
                          // Suggest the subject teacher while no teacher is chosen.
                          teacherId: r.teacherId || next?.teacher?.id || '',
                          makeSubjectTeacher: false,
                        });
                      }}
                    >
                      <option value="">Pick a subject</option>
                      {grid.subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code} · {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-muted">Teacher</span>
                    <select
                      className={cn(inputClass, cell)}
                      aria-invalid={Boolean(errors[`${at}.teacherId`]) || undefined}
                      value={r.teacherId}
                      onChange={(e) =>
                        setRow(i, { teacherId: e.target.value, makeSubjectTeacher: false })
                      }
                    >
                      <option value="">No teacher yet</option>
                      {teachers.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                          {x.id === assigned?.id ? ' (subject teacher)' : ` · ${x.designation}`}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {alertText(errors[`${at}.subjectId`])}
                {alertText(errors[`${at}.teacherId`])}
                {subj && r.teacherId && assigned && assigned.id !== r.teacherId ? (
                  <p className="text-[0.857rem] text-muted">
                    {assigned.name} stays {subj.code}&apos;s subject teacher (marks entry stays with
                    them).
                  </p>
                ) : null}
                {subj && r.teacherId && !assigned ? (
                  <label className="flex items-center gap-2 text-sm">
                    <Switch
                      checked={r.makeSubjectTeacher}
                      onCheckedChange={(v) => setRow(i, { makeSubjectTeacher: v })}
                    />
                    Make them the {subj.code} subject teacher of {grid.section.label}
                  </label>
                ) : null}
                {rows.length > 1 ? (
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-muted">Group</span>
                    <input
                      className={cn(inputClass, cell, 'sm:max-w-56')}
                      placeholder="e.g. Sanskrit"
                      aria-invalid={Boolean(errors[`${at}.group`]) || undefined}
                      value={r.group}
                      onChange={(e) => setRow(i, { group: e.target.value })}
                    />
                  </label>
                ) : null}
                {alertText(errors[`${at}.group`])}
                {sameBell.length ? (
                  <div className="flex flex-col gap-1">
                    <span className="text-sm text-muted">Combine with</span>
                    <div className="flex flex-wrap gap-1.5">
                      {sameBell.map((s) => {
                        const on = r.sectionIds.includes(s.id);
                        return (
                          <button
                            key={s.id}
                            type="button"
                            aria-pressed={on}
                            onClick={() =>
                              setRow(i, {
                                sectionIds: on
                                  ? r.sectionIds.filter((x) => x !== s.id)
                                  : [...r.sectionIds, s.id],
                              })
                            }
                            className={cn(
                              inputClass,
                              'h-8 w-auto px-2.5 text-sm',
                              on && 'border-brand bg-brand/10 text-brand-text',
                            )}
                          >
                            {s.label.replace(/^Class /, '')}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
                {alertText(errors[`${at}.sectionIds`])}
                <div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                  >
                    <X /> Remove {label.toLowerCase()}
                  </Button>
                </div>
              </fieldset>
            );
          })}
          <div className="flex flex-wrap gap-2">
            {!rows.length ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setRows([blank()])}>
                <Plus /> Add a lesson
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={rows.length >= MAX_CELL_LESSONS}
                onClick={() => setRows((rs) => [...rs, blank()])}
              >
                <Split /> Split into groups
              </Button>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-3">
            {lessonsAt(grid, weekday, period.id).length ? (
              <Button
                type="button"
                variant="ghost"
                className="mr-auto"
                loading={save.isPending && !rows.length}
                onClick={() => send([])}
              >
                Clear period
              </Button>
            ) : null}
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
