import { useSearch } from '@tanstack/react-router';
import { ATTENDANCE_PERMISSIONS as P } from '@usms/shared';
import { useCan } from '../../lib/bootstrap';
import { PageTabs } from '../../lib/PageTabs';
import { useCorrections, useLeaveReview } from './api';

const PAGE = '/attendance';

/** Day | Monthly register | Month summary | Corrections | Leave requests, as the user may see them. */
export function AttendanceTabs() {
  const { tab } = useSearch({ strict: false }) as { tab?: string };
  const amend = useCan(P.amend);
  const ask = useCan(P.correctionRequest);
  const review = useCan(P.leaveReview);
  const corrections = useCorrections('pending', amend || ask);
  const leave = useLeaveReview('pending', review);
  const page = (key: string, label: string, show = true, count?: number) => ({
    to: PAGE,
    search: { tab: key },
    open: tab === key,
    label,
    show,
    count,
  });
  return (
    <PageTabs
      label="Attendance"
      tabs={[
        { to: PAGE, label: 'Day', open: !tab },
        page('register', 'Monthly register'),
        page('summary', 'Month summary'),
        page('corrections', 'Corrections', amend || ask, corrections.data?.pendingCount),
        page('leave', 'Leave requests', review, leave.data?.data.length),
      ]}
    />
  );
}
