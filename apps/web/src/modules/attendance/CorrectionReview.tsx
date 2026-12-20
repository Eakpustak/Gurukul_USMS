import { Link } from '@tanstack/react-router';
import { ArrowLeft, ArrowRight, FilePenLine, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import {
  ATTENDANCE_STATUS_LABEL,
  ATTENDANCE_STATUS_SHORT,
  type AttendanceCorrection,
  type AttendanceStatus,
  type CorrectionStatus,
} from '@usms/shared';
import { Badge, Button, Card, EmptyState, ErrorState, Input, Skeleton, cn, toast } from '@usms/ui';
import { formatDate, timeAgo } from '../../lib/format';
import { useCorrections, useSettleCorrection } from './api';
import { STATUS_TONE } from './tone';

const TABS: Array<{ status: CorrectionStatus; label: string }> = [
  { status: 'pending', label: 'Waiting' },
  { status: 'approved', label: 'Approved' },
  { status: 'rejected', label: 'Not approved' },
  { status: 'withdrawn', label: 'Withdrawn' },
];
const LABEL = Object.fromEntries(TABS.map((t) => [t.status, t.label])) as Record<
  CorrectionStatus,
  string
>;
const TONE: Record<CorrectionStatus, 'warning' | 'success' | 'danger' | 'neutral'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
  withdrawn: 'neutral',
};

/**
 * Attendance corrections: the office approves (applied as an amendment) or declines with a
 * note; teachers follow their own requests and can withdraw while waiting.
 */
export default function CorrectionReview() {
  const [status, setStatus] = useState<CorrectionStatus>('pending');
  const q = useCorrections(status);

  return (
    <div className="flex flex-col gap-5">
      <Link
        to={'/attendance' as string}
        className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm text-muted hover:text-text"
      >
        <ArrowLeft className="size-4" aria-hidden /> Attendance
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="text-[2rem] font-semibold">Attendance corrections</h1>
        <p className="text-sm text-muted">
          Teachers ask to fix a past day; approving changes the register and is recorded in the
          audit log.
        </p>
      </header>

      <div role="tablist" aria-label="Status" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.status}
            role="tab"
            aria-selected={status === t.status}
            onClick={() => setStatus(t.status)}
            className={cn(
              'min-h-10 rounded-full border touch:min-h-11 px-4 text-sm transition-colors focus-visible:outline-none focus-visible:shadow-focus motion-reduce:transition-none',
              status === t.status
                ? 'border-brand bg-brand/10 font-medium text-text'
                : 'border-border text-muted hover:text-text',
            )}
          >
            {t.label}
            {t.status === 'pending' && q.data?.pendingCount ? (
              <Badge tone="warning" className="ml-2">
                {q.data.pendingCount}
              </Badge>
            ) : null}
          </button>
        ))}
      </div>

      {q.isError ? (
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      ) : !q.data.data.length ? (
        <EmptyState
          icon={<FilePenLine />}
          title={status === 'pending' ? 'Nothing waiting' : 'None yet'}
        >
          {status === 'pending'
            ? 'Requests from teachers to fix a past day appear here.'
            : 'Settled requests are listed here.'}
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {q.data.data.map((c) => (
            <li key={c.id}>
              <CorrectionCard c={c} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Chip({ s }: { s: AttendanceStatus }) {
  return (
    <span
      className={cn(
        'inline-flex h-7 min-w-8 items-center justify-center rounded-[6px] border px-1.5 text-[0.857rem] font-semibold',
        STATUS_TONE[s],
      )}
      title={ATTENDANCE_STATUS_LABEL[s]}
    >
      {ATTENDANCE_STATUS_SHORT[s]}
      <span className="sr-only"> ({ATTENDANCE_STATUS_LABEL[s]})</span>
    </span>
  );
}

function CorrectionCard({ c }: { c: AttendanceCorrection }) {
  const settle = useSettleCorrection();
  const [note, setNote] = useState('');
  const act = (action: 'approve' | 'reject' | 'withdraw') =>
    settle.mutate(
      { id: c.id, action, note: note.trim() || undefined },
      {
        onSuccess: () =>
          toast.success(
            action === 'approve'
              ? 'Correction approved — the register is updated'
              : action === 'reject'
                ? 'Correction not approved'
                : 'Request withdrawn',
          ),
        onError: (e) => toast.error(e.message),
      },
    );

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <Link
            to={'/attendance' as string}
            search={{ date: c.date, section: c.sectionId } as never}
            className="font-medium hover:underline"
          >
            {c.classLabel} · {c.sectionName}
          </Link>
          <span className="text-sm">{formatDate(c.date)}</span>
        </div>
        <Badge tone={TONE[c.status]}>{LABEL[c.status]}</Badge>
      </div>

      <ul className="flex flex-col gap-1.5" aria-label="Changes">
        {c.changes.map((x) => (
          <li key={x.studentId} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-6 shrink-0 text-right font-mono text-[0.857rem] text-muted tabular-nums">
              {x.rollNo ?? '—'}
            </span>
            <span className="min-w-0 flex-1 truncate">{x.name}</span>
            <Chip s={x.from} />
            <ArrowRight className="size-4 text-muted" aria-label="to" />
            <Chip s={x.to} />
          </li>
        ))}
      </ul>

      {c.stale ? (
        <p
          role="status"
          className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          The marks for this day changed after the request, so it can’t be approved as it is.
        </p>
      ) : null}

      <p className="whitespace-pre-wrap break-words rounded-md bg-surface-2 px-3 py-2 text-sm">
        {c.reason}
      </p>
      <p className="text-xs text-muted">
        {c.requestedBy ? `${c.requestedBy} · ` : ''}asked {timeAgo(c.requestedAt)}
        {c.decidedAt
          ? ` · ${LABEL[c.status].toLowerCase()}${c.decidedBy ? ` by ${c.decidedBy}` : ''} ${timeAgo(c.decidedAt)}`
          : ''}
      </p>
      {c.decisionNote ? <p className="text-sm text-muted">Note: {c.decisionNote}</p> : null}

      {c.canDecide ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            aria-label="Note to the teacher"
            placeholder="Note to the teacher (needed to decline)"
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="sm:flex-1"
          />
          <div className="flex gap-2">
            <Button
              variant="ghost"
              onClick={() => act('reject')}
              disabled={settle.isPending || !note.trim()}
            >
              Don’t approve
            </Button>
            <Button
              variant="primary"
              onClick={() => act('approve')}
              loading={settle.isPending}
              disabled={c.stale}
            >
              Approve
            </Button>
          </div>
        </div>
      ) : c.canWithdraw ? (
        <Button
          variant="outline"
          className="self-start"
          onClick={() => act('withdraw')}
          loading={settle.isPending}
        >
          Withdraw
        </Button>
      ) : null}
    </Card>
  );
}
