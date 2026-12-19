import { t } from '../../lib/i18n';
import { Link } from '@tanstack/react-router';
import { Megaphone, Pin } from 'lucide-react';
import { Card, ErrorState, Skeleton } from '@usms/ui';
import { timeAgo } from '../../lib/format';
import { useNoticeInbox } from './api';

const SHOWN = 3;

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
  const list = q.data.data.slice(0, SHOWN);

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
        {q.data.data.length > SHOWN ? (
          <Link
            to={'/notices' as string}
            className="text-[0.929rem] text-brand-text hover:underline"
          >
            {t('See all')}
          </Link>
        ) : null}
      </div>
      {list.length ? (
        <ul className="-mx-2 flex flex-col">
          {list.map((n) => (
            <li key={n.id}>
              <Link
                to={`/notices/${n.id}` as string}
                className="flex min-h-12 flex-col gap-0.5 rounded-md px-2 py-2 hover:bg-surface-2 focus-visible:outline-none focus-visible:shadow-focus"
              >
                <span className="flex items-center gap-2">
                  {!n.readAt ? (
                    <span
                      className="size-2 shrink-0 rounded-full bg-brand"
                      aria-label={t('Unread')}
                    />
                  ) : null}
                  <span className={`truncate ${n.readAt ? '' : 'font-medium'}`}>{n.title}</span>
                  {n.pinned ? (
                    <Pin className="size-3.5 shrink-0 text-brand" aria-label={t('Pinned')} />
                  ) : null}
                </span>
                <span className="text-xs text-muted">{timeAgo(n.publishedAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">{t('No notices from the school right now.')}</p>
      )}
    </Card>
  );
}
