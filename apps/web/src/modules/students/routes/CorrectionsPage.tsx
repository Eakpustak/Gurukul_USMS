import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { ArrowLeft, ClipboardCheck } from 'lucide-react';
import { CORRECTION_STATUSES, STUDENTS_PERMISSIONS, type CorrectionStatus } from '@usms/shared';
import { Card, EmptyState, ErrorState, Skeleton, Segmented } from '@usms/ui';
import { useCan } from '../../../lib/bootstrap';
import { useCorrections } from '../api';
import { CorrectionItem } from '../corrections';

const LIST: string = '/students';
const PAGE: string = '/students/corrections';
type Tab = CorrectionStatus | 'all';
const TABS: Array<[Tab, string]> = [
  ['pending', 'Waiting'],
  ['approved', 'Approved'],
  ['rejected', 'Rejected'],
  ['withdrawn', 'Withdrawn'],
  ['all', 'All'],
];

export default function CorrectionsPage() {
  const reviewer = useCan(STUDENTS_PERMISSIONS.correctionReview);
  const search = useSearch({ strict: false }) as { status?: string };
  const navigate = useNavigate();
  const status: Tab =
    search.status && [...CORRECTION_STATUSES, 'all'].includes(search.status)
      ? (search.status as Tab)
      : 'pending';
  const q = useCorrections({ status });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex max-w-2xl flex-col gap-2">
        <Link
          to={LIST}
          className="flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text touch:min-h-11"
        >
          <ArrowLeft className="size-4" /> Students
        </Link>
        <h1 className="text-[2rem] font-semibold">Correction requests</h1>
        <p className="text-muted">
          {reviewer
            ? 'Check each change against the proof, then approve or reject it. Approving updates the record.'
            : 'Requests you have raised. The office checks them before anything changes.'}
        </p>
      </header>

      <Card className="overflow-hidden">
        <Segmented
          label="Status"
          className="border-b border-border p-2"
          options={TABS.map(([value, label]) => ({
            value,
            label,
            count: value === 'pending' ? q.data?.pendingCount || undefined : undefined,
          }))}
          value={status}
          onChange={(key) =>
            void navigate({
              to: PAGE,
              search: (key === 'pending' ? {} : { status: key }) as never,
              replace: true,
            })
          }
        />
        {q.isError ? (
          <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <div className="flex flex-col gap-3 p-5">
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
        ) : q.data.data.length ? (
          <div className="divide-y divide-border">
            {q.data.data.map((c) => (
              <CorrectionItem key={c.id} c={c} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<ClipboardCheck />}
            title={status === 'pending' ? 'Nothing waiting' : 'None here'}
          >
            {status === 'pending'
              ? reviewer
                ? 'New requests from teachers and parents show up here.'
                : 'To ask for a correction, open a student and choose "Request a correction".'
              : 'Requests with this status will show up here.'}
          </EmptyState>
        )}
      </Card>
    </div>
  );
}
