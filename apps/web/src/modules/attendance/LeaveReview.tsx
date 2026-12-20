import { t } from '../../lib/i18n';
import { Link } from '@tanstack/react-router';
import { ArrowLeft, CalendarOff } from 'lucide-react';
import { useState } from 'react';
import { LEAVE_STATUS_LABEL, type LeaveRequest, type LeaveStatus } from '@usms/shared';
import { Badge, Button, Card, EmptyState, ErrorState, Input, Skeleton, cn, toast } from '@usms/ui';
import { formatDate, timeAgo } from '../../lib/format';
import { useDecideLeave, useLeaveReview } from './api';

const TABS: LeaveStatus[] = ['pending', 'approved', 'rejected'];

export const leaveDates = (r: Pick<LeaveRequest, 'fromDate' | 'toDate' | 'schoolDays'>) =>
  `${formatDate(r.fromDate)}${r.toDate !== r.fromDate ? ` – ${formatDate(r.toDate)}` : ''} · ${r.schoolDays === 1 ? t('1 school day') : t('{n} school days', { n: r.schoolDays })}`;

export const LEAVE_TONE: Record<LeaveStatus, 'warning' | 'success' | 'danger' | 'neutral'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
  withdrawn: 'neutral',
};

/** Reviewer queue: waiting requests oldest first; approve or reject with an optional note. */
export default function LeaveReview() {
  const [status, setStatus] = useState<LeaveStatus>('pending');
  const q = useLeaveReview(status);

  return (
    <div className="flex flex-col gap-5">
      <Link
        to={'/attendance' as string}
        className="flex items-center gap-1 self-start text-sm text-muted hover:text-text"
      >
        <ArrowLeft className="size-4" aria-hidden /> Attendance
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="text-[2rem] font-semibold">Leave requests</h1>
        <p className="text-sm text-muted">
          From parents, for your sections. Approved days show as “on leave” on the register.
        </p>
      </header>

      <div role="tablist" aria-label="Status" className="flex gap-2">
        {TABS.map((s) => (
          <button
            key={s}
            role="tab"
            aria-selected={status === s}
            onClick={() => setStatus(s)}
            className={cn(
              'min-h-10 rounded-full border touch:min-h-11 px-4 text-sm transition-colors focus-visible:outline-none focus-visible:shadow-focus',
              status === s
                ? 'border-brand bg-brand/10 font-medium text-text'
                : 'border-border text-muted hover:text-text',
            )}
          >
            {LEAVE_STATUS_LABEL[s]}
          </button>
        ))}
      </div>

      {q.isError ? (
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <div className="flex flex-col gap-2" aria-busy>
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : !q.data.data.length ? (
        <EmptyState
          icon={<CalendarOff />}
          title={status === 'pending' ? 'Nothing waiting' : 'None yet'}
        >
          {status === 'pending'
            ? 'New requests from parents appear here, and you get a notification.'
            : 'Decided requests are listed here.'}
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {q.data.data.map((r) => (
            <li key={r.id}>
              <RequestCard r={r} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RequestCard({ r }: { r: LeaveRequest }) {
  const decide = useDecideLeave();
  const [note, setNote] = useState('');
  const act = (action: 'approve' | 'reject') =>
    decide.mutate(
      { id: r.id, action, note: note.trim() || undefined },
      {
        onSuccess: () =>
          toast.success(action === 'approve' ? 'Leave approved' : 'Leave not approved', {
            description: 'The parent has been told.',
          }),
        onError: (e) => toast.error(e.message),
      },
    );

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <span className="font-medium">
            {r.studentName}
            {r.classLabel ? (
              <span className="font-normal text-muted">
                {' '}
                · {r.classLabel}
                {r.sectionName ? ` ${r.sectionName}` : ''}
              </span>
            ) : null}
          </span>
          <span className="text-sm">{leaveDates(r)}</span>
        </div>
        <Badge tone={LEAVE_TONE[r.status]}>{LEAVE_STATUS_LABEL[r.status]}</Badge>
      </div>
      <p className="whitespace-pre-wrap break-words rounded-md bg-surface-2 px-3 py-2 text-sm">
        {r.reason}
      </p>
      <p className="text-xs text-muted">
        {r.requestedBy ? `${r.requestedBy} · ` : ''}asked {timeAgo(r.requestedAt)}
        {r.decidedAt
          ? ` · ${r.status === 'approved' ? 'approved' : 'not approved'}${r.decidedBy ? ` by ${r.decidedBy}` : ''} ${timeAgo(r.decidedAt)}`
          : ''}
      </p>
      {r.decisionNote ? <p className="text-sm text-muted">Note: {r.decisionNote}</p> : null}
      {r.canDecide ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            aria-label={`Note to the parent of ${r.studentName}`}
            placeholder="Note to the parent (optional)"
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="sm:flex-1"
          />
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => act('reject')} disabled={decide.isPending}>
              Don’t approve
            </Button>
            <Button variant="primary" onClick={() => act('approve')} loading={decide.isPending}>
              Approve
            </Button>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
