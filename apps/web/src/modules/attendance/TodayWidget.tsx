import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { ATTENDANCE_PERMISSIONS, type ClosedDay } from '@usms/shared';
import { Badge, Skeleton } from '@usms/ui';
import { useCan } from '../../lib/bootstrap';
import { useAttendanceDay, useCorrections, useLeaveReview } from './api';
import { todayTile } from './today';

// Module routes are registered at runtime, so their paths aren't in the router's literal types.
const PAGE: string = '/attendance';
const SHOW_PENDING = 4;

const closedText = (c: ClosedDay) =>
  c.kind === 'weekly'
    ? 'Weekly off — no attendance today.'
    : c.kind === 'holiday'
      ? `Holiday: ${c.title}.`
      : 'No academic year covers today.';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Dashboard tile: today's register for the caller's sections (all sections for the office). */
export default function TodayWidget() {
  const day = useAttendanceDay(undefined);
  const canMark = useCan(ATTENDANCE_PERMISSIONS.mark);
  const canReview = useCan(ATTENDANCE_PERMISSIONS.leaveReview);
  const canAmend = useCan(ATTENDANCE_PERMISSIONS.amend);
  const leave = useLeaveReview('pending', canReview);
  const corrections = useCorrections('pending', canAmend);

  if (day.isPending)
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        <Skeleton className="h-9 w-1/3" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  if (day.isError)
    return <p className="text-sm text-muted">Today's attendance didn't load. Try again shortly.</p>;

  const d = day.data;
  if (d.closed) return <p className="text-sm text-muted">{closedText(d.closed)}</p>;
  const t = todayTile(d);
  if (!t.total)
    return (
      <p className="text-sm text-muted">
        {d.sections.length
          ? 'No students in your sections yet.'
          : "You aren't the teacher of any section yet."}
      </p>
    );

  const leaveWaiting = canReview ? (leave.data?.data.length ?? 0) : 0;
  const correctionsWaiting = canAmend ? (corrections.data?.pendingCount ?? 0) : 0;
  const away = t.counts.absent;

  return (
    <div className="flex h-full flex-col gap-4">
      <Link
        to={PAGE}
        className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-[var(--radius-input)] hover:opacity-80"
      >
        <span className="text-3xl font-semibold tabular">
          {t.marked}
          <span className="text-muted"> / {t.total}</span>
        </span>
        <span className="text-sm text-muted">
          {plural(t.total, 'section')} marked
          {t.marked
            ? ` · ${t.counts.present + t.counts.late + t.counts.half_day} in, ${plural(away, 'absent', 'absent')}${t.counts.leave ? `, ${t.counts.leave} on leave` : ''}`
            : ''}
        </span>
      </Link>

      {t.pending.length ? (
        <ul className="flex flex-col gap-1.5" aria-label="Not marked yet">
          {t.pending.slice(0, SHOW_PENDING).map((p) => (
            <li key={p.sectionId}>
              <Link
                to={PAGE}
                search={{ date: d.date, section: p.sectionId } as never}
                className="flex min-h-11 items-center gap-3 rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-sm transition-colors duration-[120ms] hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                <span className="min-w-0 flex-1 truncate font-medium">{p.label}</span>
                <span className="text-[0.929rem] text-muted tabular">
                  {plural(p.students, 'student')}
                </span>
                <Badge tone="warning">{canMark ? 'Take now' : 'Not marked'}</Badge>
                <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
              </Link>
            </li>
          ))}
          {t.pending.length > SHOW_PENDING ? (
            <li>
              <Link to={PAGE} className="text-[0.929rem] text-muted underline">
                and {plural(t.pending.length - SHOW_PENDING, 'more section')}
              </Link>
            </li>
          ) : null}
        </ul>
      ) : (
        <p role="status" className="text-sm text-success">
          All done for today.
        </p>
      )}

      {leaveWaiting || correctionsWaiting ? (
        <div className="mt-auto flex flex-wrap gap-2 text-[0.929rem]">
          {leaveWaiting ? (
            <Link to={PAGE} search={{ tab: 'leave' } as never} className="underline">
              {plural(leaveWaiting, 'leave request')} waiting
            </Link>
          ) : null}
          {correctionsWaiting ? (
            <Link to={PAGE} search={{ tab: 'corrections' } as never} className="underline">
              {plural(correctionsWaiting, 'correction')} waiting
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
