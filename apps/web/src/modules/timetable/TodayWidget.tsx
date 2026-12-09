import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import type { TeacherLesson, TodayClasses } from '@usms/shared';
import { Badge, Skeleton, cn } from '@usms/ui';
import { useTodayClasses } from './api';

// Module routes are registered at runtime, so their paths aren't in the router's literal types.
const WEEK: string = '/timetable/teachers';

const closedText = (c: NonNullable<TodayClasses['closed']>) =>
  c.kind === 'weekly'
    ? 'Weekly off today.'
    : c.kind === 'holiday'
      ? `Holiday today: ${c.title}.`
      : c.kind === 'no-year'
        ? 'No academic year covers today.'
        : 'No timetable is in use today yet.';

/** "HH:MM" now in India, ticking each minute. */
function useClock() {
  const now = () =>
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    }).format(new Date());
  const [time, setTime] = useState(now);
  useEffect(() => {
    const id = setInterval(() => setTime(now()), 30_000);
    return () => clearInterval(id);
  }, []);
  return time;
}

const who = (l: TeacherLesson) =>
  `${l.sections.map((s) => s.label.replace(/^Class /, '')).join(' + ')}${l.group ? ` · ${l.group}` : ''}`;

/** Dashboard tile for teaching staff: today's classes, now and next (timetable slice 4). */
export default function TodayClassesWidget() {
  const q = useTodayClasses();
  const time = useClock();
  if (q.isPending)
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  if (q.isError)
    return (
      <p className="text-sm text-muted">
        Today&apos;s classes didn&apos;t load. Try again shortly.
      </p>
    );
  const d = q.data;
  if (!d.isStaff)
    return (
      <p className="text-sm text-muted">
        Your classes show here once your login is linked to your staff record.
      </p>
    );
  if (d.closed) return <p className="text-sm text-muted">{closedText(d.closed)}</p>;
  if (!d.lessons.length && !d.covering.length)
    return (
      <p className="text-sm text-muted">
        No classes for you today.{' '}
        <Link to={WEEK} className="text-brand-text underline-offset-2 hover:underline">
          Your week
        </Link>
      </p>
    );

  // Own lessons and periods taken as a substitute, in time order (slice 5).
  const covered = new Set(d.coveredLessonIds);
  const rows = [
    ...d.lessons.map((l) => ({
      id: l.id,
      start: l.start,
      end: l.end,
      code: l.subject.code,
      text: who(l),
      covered: covered.has(l.id),
      forName: null as string | null,
    })),
    ...d.covering.map((c) => ({
      id: c.id,
      start: c.start,
      end: c.end,
      code: c.subjectName,
      text: `${c.sections.map((s) => s.replace(/^Class /, '')).join(' + ')}${c.group ? ` · ${c.group}` : ''}`,
      covered: false,
      forName: c.forName,
    })),
  ].sort((a, b) => a.start.localeCompare(b.start));
  const nowAt = rows.findIndex((l) => l.start <= time && time < l.end && !l.covered);
  const nextAt = rows.findIndex((l) => l.start > time && !l.covered);
  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col gap-1">
        {rows.map((l, i) => {
          const done = l.end <= time || l.covered;
          return (
            <li
              key={l.id}
              className={cn(
                'flex min-h-9 items-center gap-3 rounded-[8px] px-2 py-1 text-sm',
                i === nowAt && 'bg-brand/10',
                done && 'text-muted',
              )}
            >
              <span className="w-24 shrink-0 font-mono text-[0.857rem] tabular-nums text-muted">
                {l.start}–{l.end}
              </span>
              <span className="min-w-0 flex-1 truncate">
                <span className="font-medium">{l.code}</span> {l.text}
                {l.forName ? <span className="text-muted"> · for {l.forName}</span> : null}
              </span>
              {l.covered ? (
                <Badge tone="neutral">Covered</Badge>
              ) : l.forName ? (
                <Badge tone="warning">Substitute</Badge>
              ) : null}
              {i === nowAt ? (
                <Badge tone="brand">Now</Badge>
              ) : i === nextAt && nowAt < 0 ? (
                <Badge tone="info">Next</Badge>
              ) : null}
            </li>
          );
        })}
      </ol>
      <Link
        to={WEEK}
        className="self-end text-sm text-brand-text underline-offset-2 hover:underline"
      >
        My week
      </Link>
    </div>
  );
}
