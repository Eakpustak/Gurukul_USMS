import { ErrorState, Skeleton } from '@usms/ui';
import { useNoticeInbox } from './api';
import { NoticeList } from './NoticeList';

/** Dashboard tile for staff: the newest notices sent to them. */
export default function NoticesWidget() {
  const q = useNoticeInbox();
  if (q.isError) return <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Skeleton className="h-28 w-full" />;
  return <NoticeList data={q.data} />;
}
