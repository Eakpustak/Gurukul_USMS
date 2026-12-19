import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { ArrowLeft, CalendarRange, UserRound } from 'lucide-react';
import { type TeacherLesson, type TeacherWeek } from '@usms/shared';
import { Button, Card, EmptyState, ErrorState, Skeleton, cn, inputClass } from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { PrintLetterhead } from '../../../lib/SchoolLogo';
import { useMyCovers, usePickedVersion, useTeacherWeek, useVersions } from '../api';
import { ExportButtons } from '../components/ExportButtons';
import { VersionBar } from '../components/VersionBar';

// Module routes are registered at runtime, so their paths aren't in the router's literal types.
const GRID: string = '/timetable/grid';
const HERE: string = '/timetable/teachers';
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * Teacher timetables (slice 4): one teacher's week across every section and bell, in time order
 * per day. Opens on the caller's own week when they are on the staff list.
 */
export default function TeachersPage() {
  const search = useSearch({ strict: false }) as { teacher?: string };
  const navigate = useNavigate();
  const versions = useVersions();
  const { versionId, ready, pick } = usePickedVersion(versions.data);
  const q = useTeacherWeek(search.teacher, versionId, ready || versions.isError);
  const w = q.data;
  const mine = w?.teacher && w.teacher.id === w.meId;

  return (
    <div className="flex flex-col gap-5">
      <PrintLetterhead />
      <div className="print:hidden">
        <Button asChild variant="ghost" size="sm">
          <Link to={GRID}>
            <ArrowLeft /> Weekly timetable
          </Link>
        </Button>
      </div>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">
            {mine
              ? 'My timetable'
              : w?.teacher
                ? `${w.teacher.name}'s timetable`
                : 'Teacher timetable'}
          </h1>
          <p className="text-muted print:hidden">
            Every class a teacher has in the week, across sections and bells, in time order.
          </p>
        </div>
        {w?.teachers.length ? (
          <div className="flex flex-wrap items-end gap-2 print:hidden">
            {w.meId && !mine ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void navigate({ to: HERE, search: { teacher: w.meId } as never })}
              >
                <UserRound /> My timetable
              </Button>
            ) : null}
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted">Teacher</span>
              <select
                value={w.teacher?.id ?? ''}
                onChange={(e) =>
                  void navigate({ to: HERE, search: { teacher: e.target.value } as never })
                }
                className={cn(inputClass, 'h-9 min-w-48')}
              >
                {w.teacher && !w.teachers.some((x) => x.id === w.teacher!.id) ? (
                  <option value={w.teacher.id}>{w.teacher.name} (left)</option>
                ) : null}
                {w.teachers.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            {w.teacher && w.lessons.length ? (
              <ExportButtons
                fileName={`timetable-${w.teacher.name}`}
                rows={() => [
                  ['Day', 'Period', 'From', 'To', 'Subject', 'Classes', 'Group'],
                  ...w.lessons.map((l) => [
                    DAY_NAMES[l.weekday - 1]!,
                    l.periodName,
                    l.start,
                    l.end,
                    l.subject.name,
                    l.sections.map((x) => x.label).join(' + '),
                    l.group ?? '',
                  ]),
                ]}
              />
            ) : null}
          </div>
        ) : null}
      </header>
      {mine ? (
        <div className="print:hidden">
          <MyCovers />
        </div>
      ) : null}

      {versions.data ? (
        <div className="print:hidden">
          <VersionBar versions={versions.data} versionId={versionId} onPick={pick} />
        </div>
      ) : null}

      {q.isPending ? (
        <Skeleton className="h-80 w-full rounded-[10px]" aria-busy="true" />
      ) : q.isError ? (
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : !q.data.teacher ? (
        <EmptyState icon={<UserRound />} title="No staff yet">
          Add staff on the Staff page first.
        </EmptyState>
      ) : !q.data.lessons.length ? (
        <EmptyState icon={<CalendarRange />} title={`No classes for ${q.data.teacher.name}`}>
          <span className="flex flex-col items-center gap-3">
            {q.data.version
              ? `Nothing is set for them in ${q.data.version.name}. Lessons are set on each section's weekly timetable.`
              : 'There is no timetable for this year yet.'}
            <Button asChild variant="outline" size="sm">
              <Link to={GRID}>Weekly timetable</Link>
            </Button>
          </span>
        </EmptyState>
      ) : (
        <Week w={q.data} />
      )}
    </div>
  );
}

function Week({ w }: { w: TeacherWeek }) {
  const byDay = (d: number) => w.lessons.filter((l) => l.weekday === d);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        {w.periodsPerWeek} {w.periodsPerWeek === 1 ? 'period' : 'periods'} a week
        {w.version ? ` in ${w.version.name}` : ''}.
      </p>
      {/* A day per row, in time order (issue #39). */}
      <Card className="divide-y divide-border p-0 print:shadow-none">
        {w.days.map((d) => (
          <section
            key={d}
            className="flex flex-col gap-2 p-3 sm:flex-row sm:gap-4 print:flex-row print:break-inside-avoid"
          >
            <h2 className="flex w-28 shrink-0 items-baseline justify-between text-sm font-semibold sm:flex-col sm:justify-start">
              {DAY_NAMES[d - 1]}
              <span className="font-normal text-muted">
                {byDay(d).length
                  ? `${byDay(d).length} periods`.replace(/^1 periods$/, '1 period')
                  : 'Free'}
              </span>
            </h2>
            <ol className="grid flex-1 gap-1.5 sm:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] print:grid-cols-7">
              {byDay(d).map((l) => (
                <LessonRow key={l.id} l={l} />
              ))}
            </ol>
          </section>
        ))}
      </Card>
    </div>
  );
}

function LessonRow({ l }: { l: TeacherLesson }) {
  return (
    <li className="flex flex-col rounded-[8px] bg-surface-2 px-2 py-1.5 text-sm">
      <span className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="font-mono text-[0.786rem] tabular-nums text-muted">
          {l.start}–{l.end}
        </span>
        <span className="text-[0.786rem] text-muted">{l.periodName}</span>
      </span>
      <span>
        <span className="font-medium" title={l.subject.name}>
          {l.subject.code}
        </span>{' '}
        {l.sections.map((s) => s.label.replace(/^Class /, '')).join(' + ')}
      </span>
      {l.group ? <span className="text-[0.857rem] text-muted">{l.group} group</span> : null}
    </li>
  );
}

const coverDay = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** Periods the caller takes as a substitute in the next two weeks (slice 5). */
function MyCovers() {
  const q = useMyCovers();
  if (!q.data?.data.length) return null;
  return (
    <Card className="flex flex-col gap-2 p-4">
      <h2 className="font-medium">My substitutions</h2>
      <ul className="flex flex-col gap-1 text-sm">
        {q.data.data.map((c) => (
          <li key={c.id} className="flex flex-wrap gap-x-2">
            <span className="w-28 shrink-0 font-medium">
              {coverDay.format(new Date(`${c.date}T00:00:00Z`))}
            </span>
            <span className="font-mono tabular-nums text-muted">
              {c.start}–{c.end}
            </span>
            <span>
              {c.subjectName}
              {c.group ? ` (${c.group})` : ''} · {c.sections.join(', ')}
            </span>
            <span className="text-muted">for {c.forName}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
