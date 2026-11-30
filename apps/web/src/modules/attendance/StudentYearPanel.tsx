import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import {
  ATTENDANCE_STATUS_LABEL,
  ATTENDANCE_STATUS_SHORT,
  type AttendanceCounts,
} from '@usms/shared';
import { Badge, Button, Card, cn, ErrorState, inputClass, Skeleton } from '@usms/ui';
import type { StudentPanelProps } from '../../app/module-kit';
import { ApiError } from '../../lib/api';
import { useStudentYear } from './api';
import { STATUS_TONE } from './tone';

const AWAY_SHOWN = 8;
const monthShort = new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' });
const dayName = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const utc = (iso: string) => new Date(`${iso.length === 7 ? `${iso}-01` : iso}T00:00:00Z`);
const pct = (p: number | null) => (p === null ? '—' : `${p}%`);
const awayText = (c: AttendanceCounts) =>
  [
    c.absent ? `${c.absent} absent` : null,
    c.late ? `${c.late} late` : null,
    c.half_day ? `${c.half_day} half-day` : null,
    c.leave ? `${c.leave} leave` : null,
  ]
    .filter(Boolean)
    .join(' · ') || 'Never away';

/** Student profile: the academic year's attendance by month, and the days away. */
export default function StudentYearPanel({ studentId }: StudentPanelProps) {
  const [yearId, setYearId] = useState<string | undefined>();
  const [allAway, setAllAway] = useState(false);
  const q = useStudentYear(studentId, yearId);

  if (q.isLoading) return <Skeleton className="h-48" />;
  if (q.error) {
    // Not in any class (or not in the viewer's classes): nothing to show here.
    if (q.error instanceof ApiError && q.error.status === 404) return null;
    return (
      <ErrorState
        detail={q.error.message}
        requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  }
  const r = q.data!;
  const low = r.totals.percent !== null && r.totals.percent < r.lowPercent;
  const away = allAway ? r.away : r.away.slice(0, AWAY_SHOWN);
  const lastMonth = r.months.at(-1)?.month;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-2">
        <h2 className="text-sm font-medium">Attendance</h2>
        {r.years.length > 1 ? (
          <label className="flex items-center gap-2 text-sm">
            <span className="sr-only">Academic year</span>
            <select
              value={r.year.id}
              onChange={(e) => setYearId(e.target.value)}
              className={cn(inputClass, 'h-8 w-auto py-0')}
            >
              {r.years.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="text-sm text-muted">{r.year.label}</span>
        )}
      </div>

      <div className="flex flex-col gap-5 p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col">
            <span className="flex items-center gap-2">
              <span className="text-[2rem] font-semibold leading-none tabular-nums">
                {pct(r.totals.percent)}
              </span>
              {low ? <Badge tone="danger">Below {r.lowPercent}%</Badge> : null}
            </span>
            <span className="mt-1 text-sm text-muted">
              {r.totals.markedDays} of {r.totals.schoolDays} school days marked ·{' '}
              {awayText(r.totals.counts)}
            </span>
          </div>
          {lastMonth ? (
            <Button asChild variant="ghost" size="sm">
              <Link
                to={'/attendance' as string}
                search={
                  { tab: 'register', section: r.placement.sectionId, month: lastMonth } as never
                }
              >
                {r.placement.classLabel}-{r.placement.sectionName} register
              </Link>
            </Button>
          ) : null}
        </div>

        {r.totals.markedDays === 0 ? (
          <p className="text-sm text-muted">No attendance marked for {r.year.label} yet.</p>
        ) : (
          <>
            <ol className="flex flex-col gap-1.5" aria-label="By month">
              {r.months.map((m) => {
                const mLow = m.percent !== null && m.percent < r.lowPercent;
                return (
                  <li key={m.month} className="grid grid-cols-[3rem_1fr_3.5rem] items-center gap-3">
                    <span className="text-sm text-muted">{monthShort.format(utc(m.month))}</span>
                    <span
                      className="h-2 overflow-hidden rounded-full bg-surface-3"
                      title={`${m.markedDays} of ${m.schoolDays} school days marked · ${awayText(m.counts)}`}
                      aria-hidden
                    >
                      <span
                        className={cn(
                          'block h-full rounded-full motion-safe:transition-[width]',
                          mLow ? 'bg-danger' : 'bg-success',
                        )}
                        style={{ width: `${m.percent ?? 0}%` }}
                      />
                    </span>
                    <span
                      className={cn(
                        'text-right text-sm tabular-nums',
                        m.percent === null && 'text-muted',
                        mLow && 'font-semibold text-danger',
                      )}
                    >
                      <span className="sr-only">
                        {monthShort.format(utc(m.month))}: {awayText(m.counts)},{' '}
                      </span>
                      {pct(m.percent)}
                    </span>
                  </li>
                );
              })}
            </ol>

            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">
                Days away <span className="font-normal text-muted">({r.away.length})</span>
              </h3>
              {r.away.length === 0 ? (
                <p className="text-sm text-muted">Present on every marked day.</p>
              ) : (
                <>
                  <ul className="flex flex-col divide-y divide-border">
                    {away.map((a) => (
                      <li
                        key={a.date}
                        className="flex items-center justify-between gap-3 py-1.5 text-sm"
                      >
                        <span className="tabular-nums">{dayName.format(utc(a.date))}</span>
                        <span className="flex items-center gap-2">
                          <span
                            aria-hidden
                            className={cn(
                              'inline-flex h-6 min-w-6 items-center justify-center rounded-[4px] border px-1 text-[0.786rem] font-semibold',
                              STATUS_TONE[a.status],
                            )}
                          >
                            {ATTENDANCE_STATUS_SHORT[a.status]}
                          </span>
                          {ATTENDANCE_STATUS_LABEL[a.status]}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {r.away.length > AWAY_SHOWN ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="self-start"
                      onClick={() => setAllAway((v) => !v)}
                    >
                      {allAway ? 'Show fewer' : `Show all ${r.away.length}`}
                    </Button>
                  ) : null}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
