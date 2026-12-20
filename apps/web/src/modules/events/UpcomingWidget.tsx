import { ErrorState, Skeleton } from '@usms/ui';
import { useEvents } from './api';
import { UpcomingList } from './UpcomingList';

/** Dashboard tile for staff: the next 30 days of events and holidays. */
export default function UpcomingWidget() {
  const q = useEvents();
  if (q.isError) return <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Skeleton className="h-28 w-full" />;
  return <UpcomingList data={q.data} />;
}
