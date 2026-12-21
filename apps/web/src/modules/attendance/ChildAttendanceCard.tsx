import { dateFormat } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { CalendarCheck, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import {
  ATTENDANCE_STATUSES,
  ATTENDANCE_STATUS_LABEL,
  ATTENDANCE_STATUS_SHORT,
  type ClosedDay,
} from '@usms/shared';
import { Button, Card, cn, ErrorState, Skeleton } from '@usms/ui';
import type { ChildCardProps } from '../../app/module-kit';
import { useChildAttendance } from './api';
import { STATUS_TONE } from './tone';

const monthName = (d: Date) =>
  dateFormat({
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
const dayFormat = () =>
  dateFormat({
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
/** Monday first; 1 January 2024 was a Monday. */
const weekdays = () => {
  const f = dateFormat({ weekday: 'narrow', timeZone: 'UTC' });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2024, 0, 1 + i))));
};

const shiftMonth = (m: string, n: number) => {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

const closedText = (c: ClosedDay | null) =>
  !c
    ? t('No school today.')
    : c.kind === 'holiday'
      ? t('No school today — {reason}.', { reason: c.title })
      : c.kind === 'weekly'
        ? t('No school today (weekly off).')
        : t('No school today.');

/** Parent home card: today's mark, then the month as a small calendar. Mobile first (360 px). */
export default function ChildAttendanceCard({ studentId, firstName }: ChildCardProps) {
  const [month, setMonth] = useState<string | undefined>(undefined);
  // The month's calendar is a tap away: open, it made the parent home a screen longer (UX-020).
  const [open, setOpen] = useState(false);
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
  const now = a.todayStatus;
  const dayName = dayFormat();

  return (
    <Card className="flex flex-col gap-4 p-5">
      <h2 className="flex items-center gap-2 text-sm font-medium text-muted">
        <CalendarCheck className="size-4" aria-hidden /> {t('Attendance')}
      </h2>

      <div aria-live="polite">
        {!now.open ? (
          <p className="text-base">{closedText(now.closed)}</p>
        ) : now.status ? (
          <p className="flex items-center gap-2 text-base">
            <span
              className={cn(
                'inline-flex min-w-9 justify-center rounded-md border px-2 py-0.5 text-sm font-semibold',
                STATUS_TONE[now.status],
              )}
              aria-hidden
            >
              {ATTENDANCE_STATUS_SHORT[now.status]}
            </span>
            <span>
              {t('{name} is {status} today.', {
                name: firstName,
                status: t(ATTENDANCE_STATUS_LABEL[now.status]).toLowerCase(),
              })}
            </span>
          </p>
        ) : (
          <p className="text-base text-muted">{t('Today’s attendance isn’t taken yet.')}</p>
        )}
      </div>

      {open ? (
        <div id={`${studentId}-month`} className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('Previous month')}
              onClick={() => setMonth(shiftMonth(a.month, -1))}
            >
              <ChevronLeft className="size-4" aria-hidden />
            </Button>
            <p className="text-sm font-medium">{monthName(first)}</p>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('Next month')}
              disabled={a.month >= current}
              onClick={() => setMonth(shiftMonth(a.month, 1))}
            >
              <ChevronRight className="size-4" aria-hidden />
            </Button>
          </div>

          <div className={cn('grid grid-cols-7 gap-1 text-center', q.isFetching && 'opacity-70')}>
            {weekdays().map((w, i) => (
              <span key={i} className="text-[0.786rem] text-muted" aria-hidden>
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
                  ? t(ATTENDANCE_STATUS_LABEL[status])
                  : date > a.today
                    ? t('upcoming')
                    : school
                      ? t('not marked')
                      : t('no school')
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
                      ? STATUS_TONE[status]
                      : school
                        ? 'border-border text-text'
                        : 'border-transparent text-muted',
                    date === a.today && 'ring-2 ring-brand/60',
                  )}
                >
                  <span>{i + 1}</span>
                  {status ? (
                    <span className="text-[0.714rem] font-semibold leading-none">
                      {ATTENDANCE_STATUS_SHORT[status]}
                    </span>
                  ) : null}
                </span>
              );
            })}
          </div>
        </div>
      ) : null}

      <p className="text-[0.929rem] text-muted">
        {marked.length
          ? marked
              .map((s) => `${a.counts[s]} ${t(ATTENDANCE_STATUS_LABEL[s]).toLowerCase()}`)
              .join(' · ')
          : t('Nothing marked this month yet.')}
      </p>
      <Button
        variant="ghost"
        size="sm"
        className="-ml-2 self-start text-brand-text"
        aria-expanded={open}
        aria-controls={`${studentId}-month`}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? t('Hide the month') : t('Show the month')}
      </Button>
    </Card>
  );
}
