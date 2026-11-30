import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowLeft, ChevronLeft, ChevronRight, Download, TableProperties } from 'lucide-react';
import {
  ATTENDANCE_STATUSES,
  ATTENDANCE_STATUS_LABEL,
  ATTENDANCE_STATUS_SHORT,
  type AttendanceRegister,
} from '@usms/shared';
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton, cn, inputClass } from '@usms/ui';
import { ApiError } from '../../lib/api';
import { useAttendanceDay, useAttendanceRegister } from './api';
import { STATUS_TONE } from './tone';

const PAGE: string = '/attendance';

const monthName = new Intl.DateTimeFormat('en-IN', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const weekday = new Intl.DateTimeFormat('en-IN', { weekday: 'narrow', timeZone: 'UTC' });
const longDay = new Intl.DateTimeFormat('en-IN', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

const shiftMonth = (m: string, n: number) =>
  new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1))
    .toISOString()
    .slice(0, 7);
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const pct = (p: number | null) => (p === null ? '—' : `${p}%`);

type Student = AttendanceRegister['students'][number];
const isLow = (s: Student, low: number) => s.percent !== null && s.percent < low;

/**
 * Monthly register of one section: % per student (Late = present, Half-day = ½, Leave
 * excused), low attendance flagged, the full day grid from tablet width, CSV download.
 */
export default function Register({ sectionId, month }: { sectionId?: string; month?: string }) {
  const navigate = useNavigate();
  const day = useAttendanceDay(undefined);
  const sections = day.data?.sections ?? [];
  const current = sectionId ?? sections[0]?.sectionId;
  const reg = useAttendanceRegister(current, month);
  const go = (patch: { section?: string; month?: string }) =>
    void navigate({
      to: PAGE,
      search: { tab: 'register', section: current, month: reg.data?.month, ...patch } as never,
      replace: true,
    });

  const r = reg.data;
  return (
    <div className="flex flex-col gap-5">
      <Link
        to={PAGE}
        className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm text-muted hover:text-text"
      >
        <ArrowLeft className="size-4" aria-hidden /> Attendance
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="text-[2rem] font-semibold">Monthly register</h1>
        <p className="text-sm text-muted">
          Late counts as present, half-day as half; leave doesn’t lower the %.
        </p>
      </header>

      {day.isError ? (
        <ErrorState detail={day.error.message} onRetry={() => void day.refetch()} />
      ) : day.data && !sections.length && !sectionId ? (
        <EmptyState icon={<TableProperties />} title="No sections to show">
          {day.data.closed?.kind === 'no-year'
            ? 'Set up the academic year in Settings first.'
            : "You aren't the teacher of any section yet. Ask the office to assign you."}
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Section"
              value={current ?? ''}
              onChange={(e) => go({ section: e.target.value, month: undefined })}
              className={cn(inputClass, 'h-10 w-auto min-w-36')}
            >
              {r && !sections.some((s) => s.sectionId === r.sectionId) ? (
                <option value={r.sectionId}>
                  {r.classLabel} · {r.sectionName}
                </option>
              ) : null}
              {sections.map((s) => (
                <option key={s.sectionId} value={s.sectionId}>
                  {s.classLabel} · {s.sectionName}
                </option>
              ))}
            </select>
            {r ? (
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Previous month"
                  disabled={r.month <= r.firstMonth}
                  onClick={() => go({ month: shiftMonth(r.month, -1) })}
                >
                  <ChevronLeft />
                </Button>
                <p className="min-w-36 text-center text-sm font-medium" aria-live="polite">
                  {monthName.format(utc(`${r.month}-01`))}
                </p>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Next month"
                  disabled={r.month >= r.lastMonth}
                  onClick={() => go({ month: shiftMonth(r.month, 1) })}
                >
                  <ChevronRight />
                </Button>
              </div>
            ) : null}
            {r?.students.length ? (
              <Button variant="outline" className="sm:ml-auto" onClick={() => downloadCsv(r)}>
                <Download /> CSV
              </Button>
            ) : null}
          </div>

          {reg.isError ? (
            <ErrorState
              detail={reg.error.message}
              requestId={reg.error instanceof ApiError ? reg.error.requestId : undefined}
              onRetry={() => void reg.refetch()}
            />
          ) : !r ? (
            <div className="flex flex-col gap-2" aria-busy="true">
              <Skeleton className="h-20 w-full rounded-[10px]" />
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="h-14 w-full rounded-[10px]" />
              ))}
            </div>
          ) : (
            <RegisterBody r={r} />
          )}
        </>
      )}
    </div>
  );
}

function RegisterBody({ r }: { r: AttendanceRegister }) {
  const low = r.students.filter((s) => isLow(s, r.lowPercent));
  if (!r.students.length) {
    return (
      <EmptyState icon={<TableProperties />} title="No students in this section">
        Students appear here once they are admitted into this section.
      </EmptyState>
    );
  }
  return (
    <>
      <Card className="grid grid-cols-3 gap-3 px-4 py-3">
        <Stat label="Attended" value={pct(r.totals.percent)} />
        <Stat
          label="Days marked"
          value={`${r.totals.markedDays} / ${r.totals.schoolDays}`}
          hint={
            r.totals.markedDays < r.totals.schoolDays
              ? `${r.totals.schoolDays - r.totals.markedDays} school day(s) not marked`
              : undefined
          }
        />
        <Stat label={`Below ${r.lowPercent}%`} value={String(low.length)} />
      </Card>

      {!r.totals.markedDays ? (
        <p
          role="status"
          className="rounded-[10px] border border-border bg-surface-2 px-4 py-3 text-sm"
        >
          Nothing marked this month yet.
        </p>
      ) : null}

      {/* Phones: one row per student. */}
      <ol className="flex flex-col gap-2 md:hidden" aria-label="Students">
        {r.students.map((s) => (
          <li key={s.studentId}>
            <Card className="flex items-center gap-3 px-3 py-2.5">
              <span className="w-7 shrink-0 text-right font-mono text-[0.929rem] text-muted tabular-nums">
                {s.rollNo ?? '—'}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-2">
                  <Link
                    to={`/students/${s.studentId}` as string}
                    className="truncate font-medium hover:underline"
                  >
                    {s.name}
                  </Link>
                  {!s.onRoll ? <Badge tone="neutral">Left</Badge> : null}
                </span>
                <span className="truncate text-[0.857rem] text-muted">{countsText(s)}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-0.5">
                <span className="font-semibold tabular-nums">{pct(s.percent)}</span>
                {isLow(s, r.lowPercent) ? <Badge tone="danger">Low</Badge> : null}
              </span>
            </Card>
          </li>
        ))}
      </ol>

      {/* Tablet and up: the day grid, name column fixed while it scrolls. */}
      <div className="hidden overflow-x-auto rounded-[10px] border border-border md:block">
        <table className="w-max min-w-full border-collapse text-[0.929rem]">
          <caption className="sr-only">
            Attendance of {r.classLabel} · {r.sectionName}, {monthName.format(utc(`${r.month}-01`))}
          </caption>
          <thead className="bg-surface-2">
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-10 bg-surface-2 px-3 py-2 text-left font-medium"
              >
                Student
              </th>
              {r.days.map((d) => (
                <th
                  key={d.date}
                  scope="col"
                  title={`${longDay.format(utc(d.date))}${d.marked ? '' : ' · not marked'}`}
                  className={cn(
                    'w-8 px-0.5 py-1 text-center font-normal',
                    !d.marked && 'text-muted/60',
                  )}
                >
                  <span className="block text-[0.786rem]">{weekday.format(utc(d.date))}</span>
                  <span className="block font-mono tabular-nums">{Number(d.date.slice(8))}</span>
                </th>
              ))}
              <th scope="col" className="px-3 py-2 text-right font-medium">
                %
              </th>
            </tr>
          </thead>
          <tbody>
            {r.students.map((s) => (
              <tr key={s.studentId} className="border-t border-border">
                <th
                  scope="row"
                  className="sticky left-0 z-10 max-w-56 bg-surface-1 px-3 py-1.5 text-left font-normal"
                >
                  <span className="flex items-center gap-2">
                    <span className="w-6 shrink-0 text-right font-mono text-muted tabular-nums">
                      {s.rollNo ?? '—'}
                    </span>
                    <Link
                      to={`/students/${s.studentId}` as string}
                      className="truncate hover:underline"
                    >
                      {s.name}
                    </Link>
                    {!s.onRoll ? <Badge tone="neutral">Left</Badge> : null}
                  </span>
                </th>
                {s.marks.map((m, i) => (
                  <td key={r.days[i]!.date} className="px-0.5 py-1 text-center">
                    {m ? (
                      <span
                        className={cn(
                          'inline-flex h-6 min-w-6 items-center justify-center rounded-[4px] border px-0.5 text-[0.786rem] font-semibold',
                          STATUS_TONE[m],
                        )}
                        title={`${ATTENDANCE_STATUS_LABEL[m]}, ${longDay.format(utc(r.days[i]!.date))}`}
                      >
                        {ATTENDANCE_STATUS_SHORT[m]}
                      </span>
                    ) : (
                      <span className="text-muted/50" aria-label="Not marked">
                        ·
                      </span>
                    )}
                  </td>
                ))}
                <td className="px-3 py-1.5 text-right whitespace-nowrap">
                  <span className="font-semibold tabular-nums">{pct(s.percent)}</span>
                  {isLow(s, r.lowPercent) ? (
                    <Badge tone="danger" className="ml-2">
                      Low
                    </Badge>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[0.857rem] text-muted">
        {ATTENDANCE_STATUSES.map(
          (s) => `${ATTENDANCE_STATUS_SHORT[s]} = ${ATTENDANCE_STATUS_LABEL[s]}`,
        ).join(' · ')}
      </p>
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

const countsText = (s: Student) =>
  ATTENDANCE_STATUSES.filter((k) => s.counts[k] > 0)
    .map((k) => `${s.counts[k]} ${ATTENDANCE_STATUS_LABEL[k].toLowerCase()}`)
    .join(' · ') || 'Not marked yet';

/** A cell for CSV: quoted, and never read as a formula by spreadsheet apps. */
const cell = (v: string | number | null) => {
  const s = v === null ? '' : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

function downloadCsv(r: AttendanceRegister) {
  const head = [
    'Roll no',
    'Admission no',
    'Name',
    ...r.days.map((d) => d.date),
    ...ATTENDANCE_STATUSES.map((s) => ATTENDANCE_STATUS_LABEL[s]),
    'Attendance %',
  ];
  const rows = r.students.map((s) => [
    s.rollNo,
    s.admissionNo,
    s.onRoll ? s.name : `${s.name} (left)`,
    ...s.marks.map((m) => (m ? ATTENDANCE_STATUS_SHORT[m] : '')),
    ...ATTENDANCE_STATUSES.map((k) => s.counts[k]),
    s.percent,
  ]);
  const csv = [head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
  // BOM so Excel opens it as UTF-8 (names in Hindi/Odia).
  const url = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' }));
  const name = `attendance-${r.classLabel}-${r.sectionName}-${r.month}.csv`.replace(
    /[^\w.-]+/g,
    '-',
  );
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
