import { CalendarCheck, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import {
  ATTENDANCE_STATUSES,
  ATTENDANCE_STATUS_LABEL,
  ATTENDANCE_STATUS_SHORT,
  type AttendanceStatus,
  type ClosedDay,
} from '@usms/shared';
import { Button, Card, cn, ErrorState, Skeleton } from '@usms/ui';
import type { ChildCardProps } from '../../app/module-kit';
import { useChildAttendance } from './api';

/** Same tones as the register. Letter + label carry the meaning, never colour alone. */
const TONE: Record<AttendanceStatus, string> = {
  present: 'border-success/40 bg-success/15 text-success',
  absent: 'border-danger/40 bg-danger/15 text-danger',
  late: 'border-warning/40 bg-warning/15 text-warning',
  half_day: 'border-info/40 bg-info/15 text-info',
  leave: 'border-border-strong bg-surface-3 text-text',
};

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const monthName = new Intl.DateTimeFormat('en-IN', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const dayName = new Intl.DateTimeFormat('en-IN', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

const shiftMonth = (m: string, n: number) => {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

const closedText = (c: ClosedDay | null) =>
  !c
    ? 'No school today.'
    : c.kind === 'holiday'
      ? `No school today — ${c.title}.`
      : c.kind === 'weekly'
        ? 'No school today (weekly off).'
        : 'No school today.';

/** Parent home card: today's mark, then the month as a small calendar. Mobile first (360 px). */
export default function ChildAttendanceCard({ studentId, firstName }: ChildCardProps) {
  const [month, setMonth] = useState<string | undefined>(undefined);
  const q = useChildAttendance(studentId, month);

  if (q.isError) {
    return (
      <Card className="p-5">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  }
  if (!q.data) return <Skeleton className="h-72" aria-busy />;

  const a = q.data;
  const current = a.today.slice(0, 7);
  const marks = new Map(a.days.map((d) => [d.date, d.status]));
  const schoolDays = new Set(a.days.map((d) => d.date));
  const first = new Date(`${a.month}-01T00:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const length = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const marked = ATTENDANCE_STATUSES.filter((s) => a.counts[s] > 0);
  const t = a.todayStatus;

  return (
    <Card className="flex flex-col gap-4 p-5">
      <h2 className="flex items-center gap-2 text-sm font-medium text-muted">
        <CalendarCheck className="size-4" aria-hidden /> Attendance
      </h2>

      <div aria-live="polite">
        {!t.open ? (
          <p className="text-base">{closedText(t.closed)}</p>
        ) : t.status ? (
          <p className="flex items-center gap-2 text-base">
            <span
              className={cn(
                'inline-flex min-w-9 justify-center rounded-md border px-2 py-0.5 text-sm font-semibold',
                TONE[t.status],
              )}
              aria-hidden
            >
              {ATTENDANCE_STATUS_SHORT[t.status]}
            </span>
            <span>
              {firstName} is <strong>{ATTENDANCE_STATUS_LABEL[t.status].toLowerCase()}</strong>{' '}
              today.
            </span>
          </p>
        ) : (
          <p className="text-base text-muted">Today’s attendance isn’t taken yet.</p>
        )}
      </div>

      <div className="flex items-center justify-between">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Previous month"
          onClick={() => setMonth(shiftMonth(a.month, -1))}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </Button>
        <p className="text-sm font-medium">{monthName.format(first)}</p>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Next month"
          disabled={a.month >= current}
          onClick={() => setMonth(shiftMonth(a.month, 1))}
        >
          <ChevronRight className="size-4" aria-hidden />
        </Button>
      </div>

      <div className={cn('grid grid-cols-7 gap-1 text-center', q.isFetching && 'opacity-70')}>
        {WEEKDAYS.map((w, i) => (
          <span key={i} className="text-[11px] text-muted" aria-hidden>
            {w}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead-${i}`} />
        ))}
        {Array.from({ length }, (_, i) => {
          const date = `${a.month}-${String(i + 1).padStart(2, '0')}`;
          const status = marks.get(date) ?? null;
          const school = schoolDays.has(date);
          const label = `${dayName.format(new Date(`${date}T00:00:00Z`))}: ${
            status
              ? ATTENDANCE_STATUS_LABEL[status]
              : date > a.today
                ? 'upcoming'
                : school
                  ? 'not marked'
                  : 'no school'
          }`;
          return (
            <span
              key={date}
              role="img"
              aria-label={label}
              title={label}
              className={cn(
                'flex aspect-square flex-col items-center justify-center rounded-md border text-xs tabular',
                status
                  ? TONE[status]
                  : school
                    ? 'border-border text-text'
                    : 'border-transparent text-muted/60',
                date === a.today && 'ring-2 ring-brand/60',
              )}
            >
              <span>{i + 1}</span>
              {status ? (
                <span className="text-[10px] font-semibold leading-none">
                  {ATTENDANCE_STATUS_SHORT[status]}
                </span>
              ) : null}
            </span>
          );
        })}
      </div>

      <p className="text-[13px] text-muted">
        {marked.length
          ? marked
              .map((s) => `${a.counts[s]} ${ATTENDANCE_STATUS_LABEL[s].toLowerCase()}`)
              .join(' · ')
          : 'Nothing marked this month yet.'}
      </p>
    </Card>
  );
}
