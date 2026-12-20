import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import {
  ArrowLeft,
  CalendarCheck,
  ChartColumn,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  FilePenLine,
  TableProperties,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ATTENDANCE_PERMISSIONS,
  ATTENDANCE_STATUSES,
  ATTENDANCE_STATUS_LABEL,
  ATTENDANCE_STATUS_SHORT,
  type AttendanceCounts,
  type AttendanceDay,
  type AttendanceSheet,
  type AttendanceStatus,
  type ClosedDay,
} from '@usms/shared';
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
  DateInput,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useCan } from '../../../lib/bootstrap';
import { formatDate, formatIst } from '../../../lib/format';
import {
  useAskCorrection,
  useAttendanceDay,
  useAttendanceSheet,
  useCorrections,
  useLeaveReview,
  useSaveAttendance,
} from '../api';
import { STATUS_TONE } from '../tone';

const PAGE: string = '/attendance';
const timeIst = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' });

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const closedText = (c: ClosedDay) =>
  c.kind === 'future'
    ? "That's a future date."
    : c.kind === 'weekly'
      ? 'Weekly off — the school is closed.'
      : c.kind === 'holiday'
        ? `Holiday: ${c.title}.`
        : 'This date is outside the academic year.';

const countsLine = (c: AttendanceCounts) =>
  ATTENDANCE_STATUSES.filter((s) => c[s] > 0)
    .map((s) => `${c[s]} ${ATTENDANCE_STATUS_LABEL[s].toLowerCase()}`)
    .join(' · ');

const LeaveReview = lazy(() => import('../LeaveReview'));
const Register = lazy(() => import('../Register'));
const CorrectionReview = lazy(() => import('../CorrectionReview'));
const Summary = lazy(() => import('../Summary'));

export default function AttendancePage() {
  const search = useSearch({ strict: false }) as {
    date?: string;
    section?: string;
    tab?: string;
    month?: string;
  };
  if (search.tab === 'summary') {
    return (
      <Suspense fallback={<Skeleton className="h-40" />}>
        <Summary month={search.month} />
      </Suspense>
    );
  }
  if (search.tab === 'corrections') {
    return (
      <Suspense fallback={<Skeleton className="h-40" />}>
        <CorrectionReview />
      </Suspense>
    );
  }
  if (search.tab === 'register') {
    return (
      <Suspense fallback={<Skeleton className="h-40" />}>
        <Register sectionId={search.section} month={search.month} />
      </Suspense>
    );
  }
  if (search.tab === 'leave') {
    return (
      <Suspense fallback={<Skeleton className="h-40" />}>
        <LeaveReview />
      </Suspense>
    );
  }
  return search.section && search.date ? (
    <SectionSheet sectionId={search.section} date={search.date} />
  ) : (
    <DayView date={search.date} />
  );
}

/* ------------------------------------------------------------------ day */

function DayView({ date }: { date?: string }) {
  const navigate = useNavigate();
  const day = useAttendanceDay(date);
  const canReview = useCan(ATTENDANCE_PERMISSIONS.leaveReview);
  const waiting = useLeaveReview('pending', canReview);
  const canAmend = useCan(ATTENDANCE_PERMISSIONS.amend);
  const canAsk = useCan(ATTENDANCE_PERMISSIONS.correctionRequest);
  const canCorrect = canAmend || canAsk;
  const corrections = useCorrections('pending', canCorrect);
  const go = (d: string) =>
    void navigate({ to: PAGE, search: { date: d } as never, replace: true });

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Attendance</h1>
          <p className="text-sm text-muted">
            {day.data ? summary(day.data) : 'Pick a section to take attendance.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to={PAGE} search={{ tab: 'summary' } as never}>
              <ChartColumn /> Month summary
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to={PAGE} search={{ tab: 'register' } as never}>
              <TableProperties /> Monthly register
            </Link>
          </Button>
          {canCorrect ? (
            <Button asChild variant="outline" size="sm">
              <Link to={PAGE} search={{ tab: 'corrections' } as never}>
                Corrections
                {corrections.data?.pendingCount ? (
                  <Badge tone="warning">{corrections.data.pendingCount}</Badge>
                ) : null}
              </Link>
            </Button>
          ) : null}
          {canReview ? (
            <Button asChild variant="outline" size="sm">
              <Link to={PAGE} search={{ tab: 'leave' } as never}>
                Leave requests
                {waiting.data?.data.length ? (
                  <Badge tone="warning">{waiting.data.data.length}</Badge>
                ) : null}
              </Link>
            </Button>
          ) : null}
        </div>
      </header>

      {day.data ? <DatePicker day={day.data} onChange={go} /> : null}

      {day.isPending ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-16 w-full rounded-[10px]" />
          ))}
        </div>
      ) : day.isError ? (
        <ErrorState
          detail={day.error.message}
          requestId={day.error instanceof ApiError ? day.error.requestId : undefined}
          onRetry={() => void day.refetch()}
        />
      ) : !day.data.sections.length ? (
        <EmptyState icon={<CalendarCheck />} title="No sections to show">
          {day.data.closed?.kind === 'no-year'
            ? 'Set up the academic year that covers this date in Settings first.'
            : "You aren't the teacher of any section yet. Ask the office to assign you."}
        </EmptyState>
      ) : (
        <>
          {day.data.closed ? (
            <p
              role="status"
              className="rounded-[10px] border border-border bg-surface-2 px-4 py-3 text-sm"
            >
              {closedText(day.data.closed)} Attendance can't be taken.
            </p>
          ) : null}
          <ul className="flex flex-col gap-2">
            {day.data.sections.map((s) => (
              <li key={s.sectionId}>
                <Link
                  to={PAGE}
                  search={{ date: day.data.date, section: s.sectionId } as never}
                  className="flex min-h-14 items-center gap-3 rounded-[10px] border border-border bg-surface-1 px-4 py-3 shadow-card transition-colors duration-[120ms] hover:border-border-strong hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">
                      {s.classLabel} · {s.sectionName}
                    </span>
                    <span className="truncate text-[0.929rem] text-muted">
                      {s.students} student{s.students === 1 ? '' : 's'}
                      {s.marked ? ` · ${countsLine(s.marked.counts)}` : ''}
                    </span>
                  </div>
                  {s.marked ? (
                    <Badge tone="success">
                      Marked {timeIst.format(new Date(s.marked.submittedAt))}
                    </Badge>
                  ) : !s.students ? (
                    <Badge tone="neutral">No students</Badge>
                  ) : day.data.open ? (
                    <Badge tone="warning">Not marked</Badge>
                  ) : (
                    <Badge tone="neutral">Closed</Badge>
                  )}
                  <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function summary(d: AttendanceDay) {
  const when = d.date === d.today ? 'Today' : formatDate(d.date);
  if (!d.sections.length) return when;
  // Sections without students can't be marked, so they don't count.
  const withStudents = d.sections.filter((s) => s.students > 0);
  if (!withStudents.length) return `${when} · no students in your sections yet`;
  const done = withStudents.filter((s) => s.marked).length;
  return `${when} · ${done} of ${withStudents.length} section${withStudents.length === 1 ? '' : 's'} marked`;
}

function DatePicker({ day, onChange }: { day: AttendanceDay; onChange: (d: string) => void }) {
  return (
    <div className="flex items-center gap-2">
      <Button
        variant="outline"
        size="icon"
        aria-label="Previous day"
        onClick={() => onChange(addDays(day.date, -1))}
      >
        <ChevronLeft />
      </Button>
      <DateInput
        aria-label="Date"
        value={day.date}
        max={day.today}
        onChange={(iso) => iso && onChange(iso)}
        className="h-10 w-auto"
      />
      <Button
        variant="outline"
        size="icon"
        aria-label="Next day"
        disabled={day.date >= day.today}
        onClick={() => onChange(addDays(day.date, 1))}
      >
        <ChevronRight />
      </Button>
      {day.date !== day.today ? (
        <Button variant="ghost" onClick={() => onChange(day.today)}>
          Today
        </Button>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- sheet */

type Marks = Record<string, { status: AttendanceStatus | null; note: string }>;

const marksOf = (s: AttendanceSheet): Marks =>
  Object.fromEntries(s.rows.map((r) => [r.studentId, { status: r.status, note: r.note ?? '' }]));

function SectionSheet({ sectionId, date }: { sectionId: string; date: string }) {
  const sheet = useAttendanceSheet(sectionId, date);
  const back = (
    <Link
      to={PAGE}
      search={{ date } as never}
      className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm text-muted hover:text-text touch:min-h-11"
    >
      <ArrowLeft className="size-4" aria-hidden /> All sections
    </Link>
  );

  if (sheet.isPending) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        {back}
        <Skeleton className="h-9 w-48" />
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-24 w-full rounded-[10px]" />
        ))}
      </div>
    );
  }
  if (sheet.isError) {
    return (
      <div className="flex flex-col gap-3">
        {back}
        <ErrorState
          detail={sheet.error.message}
          requestId={sheet.error instanceof ApiError ? sheet.error.requestId : undefined}
          onRetry={() => void sheet.refetch()}
        />
      </div>
    );
  }
  // Remount the editor when fresh data arrives for another section/day.
  return <SheetEditor key={`${sectionId}:${date}`} sheet={sheet.data} back={back} />;
}

function SheetEditor({ sheet, back }: { sheet: AttendanceSheet; back: ReactNode }) {
  const save = useSaveAttendance(sheet.sectionId, sheet.date);
  const askCorrection = useAskCorrection();
  // A teacher who can't change this past day asks the office instead (correction request).
  const [correcting, setCorrecting] = useState(false);
  const [marks, setMarks] = useState<Marks>(() => marksOf(sheet));
  const [reason, setReason] = useState('');
  const [dirty, setDirty] = useState(false);

  // Someone else saved this sheet (SSE) and we have no local edits → show theirs.
  useEffect(() => {
    if (!dirty) setMarks(marksOf(sheet));
  }, [sheet, dirty]);

  const counts = useMemo(() => {
    const c = Object.fromEntries(ATTENDANCE_STATUSES.map((s) => [s, 0])) as AttendanceCounts;
    for (const m of Object.values(marks)) if (m.status) c[m.status] += 1;
    return c;
  }, [marks]);
  const unmarked = sheet.rows.filter((r) => !marks[r.studentId]?.status).length;
  const leaveIds = useMemo(
    () => new Set(sheet.rows.filter((r) => r.onLeave).map((r) => r.studentId)),
    [sheet.rows],
  );
  const readOnly = !sheet.canEdit && !correcting;
  const original = useMemo(() => marksOf(sheet), [sheet]);
  const corrections = sheet.rows
    .filter((r) => marks[r.studentId]?.status !== original[r.studentId]?.status)
    .map((r) => ({ studentId: r.studentId, to: marks[r.studentId]!.status! }));
  const stopCorrecting = () => {
    setCorrecting(false);
    setDirty(false);
    setReason('');
    setMarks(marksOf(sheet));
  };

  const set = (id: string, patch: Partial<Marks[string]>) => {
    setDirty(true);
    setMarks((m) => ({ ...m, [id]: { ...m[id]!, ...patch } }));
  };
  const allPresent = () => {
    setDirty(true);
    setMarks((m) =>
      Object.fromEntries(
        // Unmarked students on approved leave get Leave; everyone else Present.
        Object.entries(m).map(([id, v]) => [
          id,
          v.status ? v : { ...v, status: leaveIds.has(id) ? 'leave' : 'present' },
        ]),
      ),
    );
  };
  const sendCorrection = () =>
    askCorrection.mutate(
      {
        sectionId: sheet.sectionId,
        date: sheet.date,
        changes: corrections,
        reason: reason.trim(),
      },
      {
        onSuccess: () => {
          stopCorrecting();
          toast.success('Correction sent to the office', {
            description: 'You’ll be told when it’s decided.',
          });
        },
        onError: (e) => toast.error(e.message),
      },
    );
  const submit = () =>
    save.mutate(
      {
        records: sheet.rows.map((r) => ({
          studentId: r.studentId,
          status: marks[r.studentId]!.status!,
          note: marks[r.studentId]!.note.trim() || null,
        })),
        ...(sheet.needsReason ? { reason: reason.trim() } : {}),
      },
      {
        onSuccess: () => {
          setDirty(false);
          setReason('');
          toast.success(`Saved ${sheet.classLabel} · ${sheet.sectionName}`);
        },
        onError: (e) => toast.error(e.message),
      },
    );

  const canSave = correcting
    ? corrections.length > 0 && reason.trim().length >= 3
    : !readOnly && unmarked === 0 && dirty && (!sheet.needsReason || reason.trim().length >= 3);
  const needsReason = sheet.needsReason || correcting;

  return (
    <div className="flex flex-col gap-4">
      {back}
      <header className="flex flex-col gap-1">
        <h1 className="text-[1.714rem] font-semibold">
          {sheet.classLabel} · {sheet.sectionName}
        </h1>
        <p className="text-sm text-muted">
          {formatDate(sheet.date)}
          {sheet.marked ? ` · saved ${formatIst(sheet.marked.updatedAt)}` : ' · not marked yet'}
        </p>
      </header>

      {sheet.closed ? (
        <Notice>{closedText(sheet.closed)} Attendance can't be taken.</Notice>
      ) : correcting ? (
        <Notice>
          Change the marks that are wrong, say why, and send. The office decides; nothing changes
          until then.{' '}
          <button type="button" className="underline" onClick={stopCorrecting}>
            Cancel
          </button>
        </Notice>
      ) : readOnly ? (
        <Notice>
          {sheet.marked
            ? 'You can view this day but not change it.'
            : 'You can’t take attendance for this day.'}{' '}
          Past days are changed by the office, with a reason.
          {sheet.canRequestCorrection ? (
            <>
              {' '}
              <Button
                variant="outline"
                size="sm"
                className="mt-2 flex"
                onClick={() => setCorrecting(true)}
              >
                <FilePenLine /> Request a correction
              </Button>
            </>
          ) : null}
        </Notice>
      ) : sheet.needsReason ? (
        <Notice>
          This is a past day. Changes need a reason and are recorded in the audit log.
        </Notice>
      ) : null}

      {sheet.pendingCorrections ? (
        <Notice>
          {sheet.pendingCorrections === 1
            ? 'A correction request for this day is waiting.'
            : `${sheet.pendingCorrections} correction requests for this day are waiting.`}{' '}
          <Link to={PAGE} search={{ tab: 'corrections' } as never} className="underline">
            See requests
          </Link>
        </Notice>
      ) : null}

      {!sheet.rows.length ? (
        <EmptyState icon={<CalendarCheck />} title="No students in this section">
          Students appear here once they are admitted into this section.
        </EmptyState>
      ) : (
        <>
          {!readOnly && !correcting ? (
            <Button
              variant="outline"
              size="lg"
              className="self-start"
              onClick={allPresent}
              disabled={unmarked === 0}
            >
              <CheckCheck />
              {unmarked === 0 || unmarked === sheet.rows.length
                ? 'All present'
                : `Rest present (${unmarked})`}
            </Button>
          ) : null}

          <ol className="flex flex-col gap-2" aria-label="Students">
            {sheet.rows.map((r) => {
              const m = marks[r.studentId]!;
              return (
                <li key={r.studentId}>
                  <Card className="flex flex-col gap-2 px-3 py-2.5">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() =>
                          set(r.studentId, {
                            status: m.status === 'present' ? 'absent' : 'present',
                          })
                        }
                        className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-[6px] text-left focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-default"
                        aria-label={`${r.name}: ${m.status ? ATTENDANCE_STATUS_LABEL[m.status] : 'not marked'}. Tap to toggle present or absent.`}
                      >
                        <span className="w-7 shrink-0 text-right font-mono text-[0.929rem] text-muted tabular-nums">
                          {r.rollNo ?? '—'}
                        </span>
                        <span className="flex min-w-0 flex-col">
                          <span className="flex items-center gap-2">
                            <span className="truncate font-medium">{r.name}</span>
                            {r.onLeave ? <Badge tone="neutral">On leave</Badge> : null}
                          </span>
                          <span className="font-mono text-[0.857rem] text-muted">
                            {r.admissionNo}
                          </span>
                          {r.leftEarly ? (
                            <span className="text-[0.857rem] text-warning">
                              Left early {r.leftEarly.at} with {r.leftEarly.with}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </div>
                    <div
                      role="radiogroup"
                      aria-label={`Status for ${r.name}`}
                      className="flex gap-1.5 pl-10"
                    >
                      {ATTENDANCE_STATUSES.map((s) => (
                        <button
                          key={s}
                          type="button"
                          role="radio"
                          aria-checked={m.status === s}
                          aria-label={ATTENDANCE_STATUS_LABEL[s]}
                          title={ATTENDANCE_STATUS_LABEL[s]}
                          disabled={readOnly}
                          onClick={() => set(r.studentId, { status: s })}
                          className={cn(
                            'h-11 min-w-11 flex-1 rounded-[6px] border text-[0.929rem] font-semibold transition-colors duration-[120ms] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-default motion-reduce:transition-none sm:flex-none sm:px-3',
                            m.status === s
                              ? STATUS_TONE[s]
                              : 'border-border bg-surface-1 text-muted hover:bg-surface-2',
                          )}
                        >
                          {ATTENDANCE_STATUS_SHORT[s]}
                        </button>
                      ))}
                    </div>
                    {m.status && m.status !== 'present' && !readOnly && !correcting ? (
                      <Input
                        aria-label={`Note for ${r.name}`}
                        placeholder="Note (optional)"
                        maxLength={200}
                        value={m.note}
                        onChange={(e) => set(r.studentId, { note: e.target.value })}
                        className="ml-10 h-10 w-auto"
                      />
                    ) : m.note && readOnly ? (
                      <p className="pl-10 text-[0.929rem] text-muted">{m.note}</p>
                    ) : null}
                  </Card>
                </li>
              );
            })}
          </ol>
        </>
      )}

      {!readOnly && sheet.rows.length ? (
        // Sticky action bar: above the mobile tab bar (56 px + safe area), flush at lg.
        <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom)+0.5rem)] z-20 rounded-[12px] border border-border bg-glass p-3 shadow-card backdrop-blur-md lg:bottom-4">
          <div className="flex flex-col gap-2">
            {needsReason ? (
              <Input
                aria-label="Reason for changing a past day"
                placeholder={
                  correcting
                    ? 'Why are these marks wrong? (required)'
                    : 'Reason for the change (required)'
                }
                maxLength={300}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setDirty(true);
                }}
              />
            ) : null}
            <div className="flex items-center gap-3">
              <p className="min-w-0 flex-1 text-[0.929rem] text-muted" aria-live="polite">
                {correcting
                  ? `${corrections.length} change${corrections.length === 1 ? '' : 's'}`
                  : unmarked
                    ? `${unmarked} not marked`
                    : countsLine(counts) || 'Everyone marked'}
              </p>
              <Button
                variant="primary"
                size="lg"
                loading={correcting ? askCorrection.isPending : save.isPending}
                disabled={!canSave}
                onClick={correcting ? sendCorrection : submit}
              >
                {correcting ? 'Send request' : 'Save'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="rounded-[10px] border border-border bg-surface-2 px-4 py-3 text-sm">
      {children}
    </p>
  );
}
