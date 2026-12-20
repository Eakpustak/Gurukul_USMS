import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowLeft, ChevronLeft, ChevronRight, ChartColumn } from 'lucide-react';
import { ATTENDANCE_STATUSES, ATTENDANCE_STATUS_LABEL, type AttendanceSummary } from '@usms/shared';
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton, cn } from '@usms/ui';
import { ApiError } from '../../lib/api';
import { useAttendanceSummary } from './api';

const PAGE: string = '/attendance';
const monthName = new Intl.DateTimeFormat('en-IN', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const shiftMonth = (m: string, n: number) =>
  new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1))
    .toISOString()
    .slice(0, 7);
const pct = (p: number | null) => (p === null ? '—' : `${p}%`);
const countsText = (c: AttendanceSummary['totals']['counts']) =>
  ATTENDANCE_STATUSES.filter((k) => c[k] > 0)
    .map((k) => `${c[k]} ${ATTENDANCE_STATUS_LABEL[k].toLowerCase()}`)
    .join(' · ');

/**
 * School month summary (principal / office; teachers see their own sections): % per section,
 * days marked of school days, and the students below the low mark. Each row opens the register.
 */
export default function Summary({ month }: { month?: string }) {
  const navigate = useNavigate();
  const q = useAttendanceSummary(month);
  const go = (m: string) =>
    void navigate({ to: PAGE, search: { tab: 'summary', month: m } as never, replace: true });
  const s = q.data;

  return (
    <div className="flex flex-col gap-5">
      <Link
        to={PAGE}
        className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm text-muted hover:text-text touch:min-h-11"
      >
        <ArrowLeft className="size-4" aria-hidden /> Attendance
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="text-[2rem] font-semibold">Month summary</h1>
        <p className="text-sm text-muted">
          {s ? `${s.yearLabel} · ` : ''}Late counts as present, half-day as half; leave doesn’t
          lower the %.
        </p>
      </header>

      {s ? (
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            aria-label="Previous month"
            disabled={s.month <= s.firstMonth}
            onClick={() => go(shiftMonth(s.month, -1))}
          >
            <ChevronLeft />
          </Button>
          <p className="min-w-36 text-center text-sm font-medium" aria-live="polite">
            {monthName.format(new Date(`${s.month}-01T00:00:00Z`))}
          </p>
          <Button
            variant="outline"
            size="icon"
            aria-label="Next month"
            disabled={s.month >= s.lastMonth}
            onClick={() => go(shiftMonth(s.month, 1))}
          >
            <ChevronRight />
          </Button>
        </div>
      ) : null}

      {q.isError ? (
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : !s ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          <Skeleton className="h-20 w-full rounded-[10px]" />
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-[10px]" />
          ))}
        </div>
      ) : !s.sections.length ? (
        <EmptyState icon={<ChartColumn />} title="No sections to show">
          You aren't the teacher of any section this year. Ask the office to assign you.
        </EmptyState>
      ) : (
        <SummaryBody s={s} />
      )}
    </div>
  );
}

function SummaryBody({ s }: { s: AttendanceSummary }) {
  const withStudents = s.sections.filter((x) => x.students > 0);
  const complete = withStudents.filter((x) => x.markedDays >= s.schoolDays).length;
  const registerLink = (sectionId: string) =>
    ({ tab: 'register', section: sectionId, month: s.month }) as never;

  return (
    <>
      <Card className="grid grid-cols-3 gap-3 px-4 py-3">
        <Stat label="Attended" value={pct(s.totals.percent)} />
        <Stat label={`Below ${s.lowPercent}%`} value={String(s.totals.low)} />
        <Stat
          label="Fully marked"
          value={`${complete} / ${withStudents.length}`}
          hint={`Sections marked on all ${s.schoolDays} school days so far`}
        />
      </Card>

      <section className="flex flex-col gap-2" aria-labelledby="sections-h">
        <h2 id="sections-h" className="text-[1.071rem] font-semibold">
          Sections
        </h2>
        <ul className="flex flex-col gap-2">
          {s.sections.map((x) => (
            <li key={x.sectionId}>
              <Link
                to={PAGE}
                search={registerLink(x.sectionId)}
                className="flex min-h-14 items-center gap-3 rounded-[10px] border border-border bg-surface-1 px-4 py-3 shadow-card transition-colors duration-[120ms] hover:border-border-strong hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-reduce:transition-none"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="font-medium">
                    {x.classLabel} · {x.sectionName}
                  </span>
                  <span className="truncate text-[0.929rem] text-muted">
                    {x.students} student{x.students === 1 ? '' : 's'} · {x.markedDays} of{' '}
                    {s.schoolDays} days marked
                  </span>
                  {x.percent !== null ? (
                    <span
                      className="h-1.5 w-full max-w-60 overflow-hidden rounded-full bg-surface-3"
                      aria-hidden
                    >
                      <span
                        className={cn(
                          'block h-full rounded-full',
                          x.percent < s.lowPercent ? 'bg-danger' : 'bg-success',
                        )}
                        style={{ width: `${x.percent}%` }}
                      />
                    </span>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-0.5">
                  <span className="font-semibold tabular-nums">{pct(x.percent)}</span>
                  {x.low ? <Badge tone="danger">{x.low} low</Badge> : null}
                  {x.students > 0 && x.markedDays < s.schoolDays ? (
                    <Badge tone="warning">{s.schoolDays - x.markedDays} unmarked</Badge>
                  ) : null}
                </div>
                <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="low-h">
        <h2 id="low-h" className="text-[1.071rem] font-semibold">
          Below {s.lowPercent}% this month
        </h2>
        {!s.low.length ? (
          <p className="rounded-[10px] border border-border bg-surface-2 px-4 py-3 text-sm">
            {s.totals.percent === null
              ? 'Nothing marked this month yet.'
              : `No one is below ${s.lowPercent}% this month.`}
          </p>
        ) : (
          <ol className="flex flex-col gap-2">
            {s.low.map((l) => (
              <li key={l.studentId}>
                <Card className="flex items-center gap-3 px-3 py-2.5">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{l.name}</span>
                    <span className="truncate text-[0.857rem] text-muted">
                      {l.classLabel ? `${l.classLabel} · ${l.sectionName} · ` : ''}
                      {countsText(l.counts)}
                    </span>
                  </span>
                  <span className="font-semibold text-danger tabular-nums">{l.percent}%</span>
                  {l.sectionId ? (
                    <Link
                      to={PAGE}
                      search={registerLink(l.sectionId)}
                      className="text-[0.929rem] text-muted underline hover:text-text"
                    >
                      Register
                    </Link>
                  ) : null}
                </Card>
              </li>
            ))}
          </ol>
        )}
        {s.totals.low > s.low.length ? (
          <p className="text-[0.857rem] text-muted">
            Showing the lowest {s.low.length} of {s.totals.low}.
          </p>
        ) : null}
      </section>
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex min-w-0 flex-col" title={hint}>
      <span className="text-[0.857rem] text-muted">{label}</span>
      <span className="text-[1.429rem] font-semibold tabular-nums">{value}</span>
    </div>
  );
}
