import { CalendarCheck, CheckCheck, FileDown } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { todayIst, type StaffMark, type StaffRegister } from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
  cn,
  toast,
  PageHeader,
  DateInput,
  TableScroll,
} from '@usms/ui';
import { downloadFile } from '../../../lib/documents';
import { useSaveStaffDay, useStaffDay, useStaffMonth } from '../api';

const MARKS: { key: StaffMark; label: string; short: string }[] = [
  { key: 'present', label: 'Present', short: 'P' },
  { key: 'late', label: 'Late', short: 'L' },
  { key: 'half_day', label: 'Half day', short: '½' },
  { key: 'absent', label: 'Absent', short: 'A' },
];

/** The daily staff register and a month per person (staff-attendance slice 1). */
export default function StaffAttendancePage() {
  const [view, setView] = useState<'day' | 'month'>('day');
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Staff attendance">
        The office marks staff each school day; approved leave fills in by itself. A record only —
        pay changes only through leave without pay.
      </PageHeader>
      <nav aria-label="Staff attendance" className="flex gap-1 border-b border-border">
        {(
          [
            ['day', 'Day'],
            ['month', 'Month'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setView(k)}
            className={cn(
              '-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted hover:text-text',
              view === k && 'border-brand font-medium text-text',
            )}
          >
            {label}
          </button>
        ))}
      </nav>
      {view === 'day' ? <DayView /> : <MonthView />}
    </div>
  );
}

function DayView() {
  const [date, setDate] = useState(todayIst());
  const day = useStaffDay(date);
  return (
    <>
      <DateInput
        aria-label="Date"
        className="w-44"
        max={todayIst()}
        value={date}
        onChange={(iso) => iso && setDate(iso)}
      />
      {day.isError ? (
        <ErrorState detail={day.error.message} onRetry={() => void day.refetch()} />
      ) : !day.data ? (
        <Skeleton className="h-64" aria-busy />
      ) : day.data.closed ? (
        <EmptyState icon={<CalendarCheck aria-hidden />} title="School closed">
          {day.data.closed.kind === 'holiday'
            ? `Holiday: ${day.data.closed.title}.`
            : day.data.closed.kind === 'weekly'
              ? 'Weekly off.'
              : 'Outside the academic year.'}
        </EmptyState>
      ) : !day.data.rows.length ? (
        <EmptyState icon={<CalendarCheck aria-hidden />} title="No active staff">
          Add staff under Staff first.
        </EmptyState>
      ) : (
        <Register key={date} day={day.data} />
      )}
    </>
  );
}

function Register({ day }: { day: StaffRegister }) {
  const save = useSaveStaffDay();
  const initial = useMemo(
    () =>
      Object.fromEntries(
        day.rows.map((r) => [r.staff.id, { mark: r.mark, note: r.note ?? '' }]),
      ) as Record<string, { mark: StaffMark | null; note: string }>,
    [day],
  );
  const [marks, setMarks] = useState(initial);
  useEffect(() => setMarks(initial), [initial]);
  const allDayLeave = (id: string) => {
    const l = day.rows.find((r) => r.staff.id === id)?.leave;
    return !!l && !l.halfDay;
  };
  const markable = day.rows.filter((r) => !allDayLeave(r.staff.id));
  const dirty = markable.some(
    (r) =>
      marks[r.staff.id]?.mark !== initial[r.staff.id]?.mark ||
      marks[r.staff.id]?.note !== initial[r.staff.id]?.note,
  );
  const left = markable.filter((r) => !marks[r.staff.id]?.mark).length;
  const set = (id: string, patch: Partial<{ mark: StaffMark; note: string }>) =>
    setMarks((m) => ({ ...m, [id]: { ...m[id]!, ...patch } }));
  const submit = () => {
    const out = markable
      .filter((r) => marks[r.staff.id]?.mark)
      .map((r) => ({
        staffId: r.staff.id,
        mark: marks[r.staff.id]!.mark!,
        note: marks[r.staff.id]!.note.trim() || null,
      }));
    if (!out.length) return toast.error('Mark at least one person');
    save.mutate(
      { date: day.date, marks: out },
      {
        onSuccess: () => toast.success('Register saved'),
        onError: (e) => toast.error(e.message),
      },
    );
  };
  return (
    <Card className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <p className="text-sm text-muted">
          {day.markedBy
            ? `Last saved by ${day.markedBy}${day.markedAt ? ` at ${new Date(day.markedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : ''}.`
            : 'Not marked yet.'}
          {left ? ` ${left} still to mark.` : ''}
        </p>
        {day.canMark ? (
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() =>
                setMarks((m) => {
                  const next = { ...m };
                  for (const r of markable)
                    if (!next[r.staff.id]?.mark)
                      next[r.staff.id] = { ...next[r.staff.id]!, mark: 'present' };
                  return next;
                })
              }
            >
              <CheckCheck aria-hidden /> Rest present
            </Button>
            <Button variant="primary" disabled={!dirty} loading={save.isPending} onClick={submit}>
              Save
            </Button>
          </div>
        ) : null}
      </div>
      <TableScroll>
        <table className="w-full text-sm">
          <thead className="text-left text-muted">
            <tr className="border-b border-border">
              <th className="px-4 py-2 font-medium">Staff</th>
              <th className="px-4 py-2 font-medium">Mark</th>
              <th className="px-4 py-2 font-medium">Note</th>
            </tr>
          </thead>
          <tbody>
            {day.rows.map((r) => {
              const m = marks[r.staff.id];
              const onLeave = allDayLeave(r.staff.id);
              return (
                <tr key={r.staff.id} className="border-b border-border/70 last:border-0">
                  <td className="px-4 py-2">
                    <div className="font-medium">{r.staff.name}</div>
                    <div className="text-xs text-muted">
                      {[r.staff.designation, r.staff.employeeCode].filter(Boolean).join(' · ')}
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    {onLeave ? (
                      <Badge tone="info">On leave · {r.leave!.type}</Badge>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1">
                        <div
                          role="radiogroup"
                          aria-label={`${r.staff.name}`}
                          className="flex gap-1"
                        >
                          {MARKS.map((k) => (
                            <button
                              key={k.key}
                              type="button"
                              role="radio"
                              aria-checked={m?.mark === k.key}
                              title={k.label}
                              disabled={!day.canMark}
                              onClick={() => set(r.staff.id, { mark: k.key })}
                              className={cn(
                                'size-9 rounded-md border border-border text-sm font-medium transition-colors disabled:opacity-60',
                                m?.mark === k.key
                                  ? k.key === 'absent'
                                    ? 'border-danger bg-danger text-white'
                                    : k.key === 'present'
                                      ? 'border-success bg-success text-white'
                                      : 'border-warning bg-warning text-white'
                                  : 'hover:bg-surface-2',
                              )}
                            >
                              {k.short}
                            </button>
                          ))}
                        </div>
                        {r.leave ? (
                          <Badge tone="info">
                            {r.leave.halfDay === 'first' ? 'Morning' : 'Afternoon'} leave
                          </Badge>
                        ) : null}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2">
                    {!onLeave ? (
                      <Input
                        aria-label={`Note for ${r.staff.name}`}
                        maxLength={120}
                        disabled={!day.canMark}
                        value={m?.note ?? ''}
                        onChange={(e) => set(r.staff.id, { note: e.target.value })}
                      />
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
    </Card>
  );
}

function MonthView() {
  const [month, setMonth] = useState(todayIst().slice(0, 7));
  const m = useStaffMonth(month, true);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="month"
          aria-label="Month"
          className="w-44 touch:w-52"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
        />
        <Button
          variant="outline"
          onClick={() =>
            void downloadFile(
              `/staff-attendance/month.csv?month=${month}`,
              `staff-attendance-${month}.csv`,
            ).catch((e: Error) => toast.error(e.message))
          }
        >
          <FileDown aria-hidden /> CSV
        </Button>
        {m.data ? (
          <span className="text-sm text-muted">{m.data.schoolDays} school days so far</span>
        ) : null}
      </div>
      {m.isError ? (
        <ErrorState detail={m.error.message} onRetry={() => void m.refetch()} />
      ) : !m.data ? (
        <Skeleton className="h-64" aria-busy />
      ) : (
        <Card className="overflow-hidden p-0">
          <TableScroll>
            <table className="w-full text-sm">
              <thead className="text-left text-muted">
                <tr className="border-b border-border">
                  <th className="px-4 py-2 font-medium">Staff</th>
                  {['Present', 'Late', 'Half day', 'Absent', 'Leave', 'Not marked'].map((h) => (
                    <th key={h} className="px-4 py-2 text-right font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {m.data.rows.map((r) => (
                  <tr key={r.staff.id} className="border-b border-border/70 last:border-0">
                    <td className="px-4 py-2">
                      <div className="font-medium">{r.staff.name}</div>
                      <div className="text-xs text-muted">{r.staff.designation}</div>
                    </td>
                    {[r.present, r.late, r.halfDay, r.absent, r.leave, r.notMarked].map((n, i) => (
                      <td
                        key={i}
                        className={cn(
                          'px-4 py-2 text-right tabular-nums',
                          i === 3 && n > 0 && 'text-danger',
                          i === 5 && n > 0 && 'text-warning',
                        )}
                      >
                        {n}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </Card>
      )}
    </>
  );
}
