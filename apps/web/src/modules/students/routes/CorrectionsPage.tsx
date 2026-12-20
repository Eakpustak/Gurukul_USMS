import { useNavigate, useSearch } from '@tanstack/react-router';
import { ClipboardCheck } from 'lucide-react';
import { CORRECTION_STATUSES, STUDENTS_PERMISSIONS, type CorrectionStatus } from '@usms/shared';
import { Card, EmptyState, ErrorState, Skeleton, Segmented, PageHeader } from '@usms/ui';
import { useCan } from '../../../lib/bootstrap';
import { useCorrections } from '../api';
import { StudentsTabs } from '../StudentsTabs';
import { CorrectionItem } from '../corrections';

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
      <PageHeader title="Corrections">
        {reviewer
          ? 'Check each change against the proof, then approve or reject it. Approving updates the record.'
          : 'Requests you have raised. The office checks them before anything changes.'}
      </PageHeader>
      <StudentsTabs />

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
