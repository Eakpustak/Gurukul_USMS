import { Link } from '@tanstack/react-router';
import { Pin } from 'lucide-react';
import type { NoticeInbox } from '@usms/shared';
import { timeAgo } from '../../lib/format';
import { t } from '../../lib/i18n';

export const NOTICES_SHOWN = 3;

/** The newest notices, unread ones marked (parent home and staff dashboard). */
export function NoticeList({ data }: { data: NoticeInbox }) {
  const list = data.data.slice(0, NOTICES_SHOWN);
  if (!list.length)
    return <p className="text-sm text-muted">{t('No notices from the school right now.')}</p>;
  return (
    <ul className="-mx-2 flex flex-col">
      {list.map((n) => (
        <li key={n.id}>
          <Link
            to={`/notices/${n.id}` as string}
            className="flex min-h-12 flex-col gap-0.5 rounded-md px-2 py-2 hover:bg-surface-2 focus-visible:outline-none focus-visible:shadow-focus"
          >
            <span className="flex items-center gap-2">
              {!n.readAt ? (
                <span className="size-2 shrink-0 rounded-full bg-brand" aria-label={t('Unread')} />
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
  );
}
