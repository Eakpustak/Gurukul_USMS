import { t } from '../../lib/i18n';
import { Link } from '@tanstack/react-router';
import { Megaphone } from 'lucide-react';
import { Card, ErrorState, Skeleton } from '@usms/ui';
import { useNoticeInbox } from './api';
import { NOTICES_SHOWN, NoticeList } from './NoticeList';

/**
 * Parent home card: the newest notices for this parent (school-wide and their children's
 * classes). The same for every child, so it doesn't refetch on switching child.
 */
export default function ChildNoticesCard() {
  const q = useNoticeInbox();
  if (q.isError) {
    return (
      <Card className="p-5">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  }
  if (!q.data) return <Skeleton className="h-40" aria-busy />;

  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-medium text-muted">
          <Megaphone className="size-4" aria-hidden /> {t('Notices')}
          {q.data.unread ? (
            <span className="rounded-full bg-brand/15 px-2 text-xs font-semibold text-brand-text">
              {t('{n} new', { n: q.data.unread })}
            </span>
          ) : null}
        </h2>
        {q.data.data.length > NOTICES_SHOWN ? (
          <Link
            to={'/notices' as string}
            className="text-[0.929rem] text-brand-text hover:underline"
          >
            {t('See all')}
          </Link>
        ) : null}
      </div>
      <NoticeList data={q.data} />
    </Card>
  );
}
