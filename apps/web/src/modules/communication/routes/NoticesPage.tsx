import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Megaphone, Pin, Plus } from 'lucide-react';
import {
  COMMUNICATION_FLAGS,
  COMMUNICATION_PERMISSIONS,
  NOTICE_STATUSES,
  type NoticeStatus,
} from '@usms/shared';
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton } from '@usms/ui';
import { useCan, useFlag } from '../../../lib/bootstrap';
import { formatDate, timeAgo } from '../../../lib/format';
import { t } from '../../../lib/i18n';
import { useNoticeInbox, useNoticeManage } from '../api';
import { audienceText } from '../audience';
import { NoticeDialog } from '../compose';
import { MessagesTab } from '../messages';

const PAGE: string = '/notices';
const STATUS_LABEL: Record<NoticeStatus, string> = {
  draft: 'Drafts',
  published: 'Published',
  archived: 'Archived',
};

type Search = { tab?: 'manage' | 'messages'; status?: NoticeStatus; new?: string };

export default function NoticesPage() {
  const manager = useCan(COMMUNICATION_PERMISSIONS.noticeManage);
  const sender = useCan(COMMUNICATION_PERMISSIONS.messageSend);
  const messagesOn = useFlag(COMMUNICATION_FLAGS.messages);
  const showMessages = sender && messagesOn;
  const search = useSearch({ strict: false }) as Search;
  const navigate = useNavigate();
  const tab =
    manager && search.tab === 'manage'
      ? 'manage'
      : showMessages && search.tab === 'messages'
        ? 'messages'
        : 'inbox';
  const status = NOTICE_STATUSES.includes(search.status as NoticeStatus)
    ? search.status
    : undefined;
  const go = (s: Search) => void navigate({ to: PAGE, search: s as never, replace: true });
  const composing = manager && search.new === '1';

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-2xl flex-col gap-2">
          <h1 className="text-[2rem] font-semibold">{t('Notices')}</h1>
          <p className="text-muted">
            {manager
              ? 'Write once, send to the right people, and see who has read it.'
              : t('Notices from the school office, newest and pinned first.')}
          </p>
        </div>
        {manager ? (
          <Button variant="primary" onClick={() => go({ ...search, new: '1' })}>
            <Plus className="size-4" /> New notice
          </Button>
        ) : null}
      </header>

      <Card className="overflow-hidden">
        {manager || showMessages ? (
          <div
            role="tablist"
            aria-label="Notices"
            className="flex flex-wrap gap-1 border-b border-border p-2"
          >
            {(
              [
                ['inbox', 'For you', true],
                ['manage', 'All notices', manager],
                ['messages', 'SMS & email', showMessages],
              ] as const
            )
              .filter(([, , shown]) => shown)
              .map(([key, label]) => (
                <TabButton
                  key={key}
                  on={tab === key}
                  onClick={() => go(key === 'inbox' ? {} : { tab: key })}
                >
                  {label}
                </TabButton>
              ))}
          </div>
        ) : null}
        {tab === 'manage' ? (
          <ManageList status={status} onStatus={(s) => go({ tab: 'manage', status: s })} />
        ) : tab === 'messages' ? (
          <MessagesTab />
        ) : (
          <Inbox />
        )}
      </Card>

      {composing ? (
        <NoticeDialog
          open
          onClose={() => go({ ...search, new: undefined })}
          onSaved={(id) => void navigate({ to: `/notices/${id}` as string })}
        />
      ) : null}
    </div>
  );
}

function TabButton({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      role="tab"
      aria-selected={on}
      onClick={onClick}
      className={`flex min-h-9 touch:min-h-11 items-center gap-1.5 rounded-[var(--radius-input)] px-3 text-sm transition-colors focus-visible:outline-none focus-visible:shadow-focus ${
        on ? 'bg-surface-3 font-medium text-text' : 'text-muted hover:text-text'
      }`}
    >
      {children}
    </button>
  );
}

function Loading() {
  return (
    <div className="flex flex-col gap-3 p-5" aria-busy>
      <Skeleton className="h-16" />
      <Skeleton className="h-16" />
      <Skeleton className="h-16" />
    </div>
  );
}

function Inbox() {
  const q = useNoticeInbox();
  if (q.isError) return <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Loading />;
  if (!q.data.data.length) {
    return (
      <EmptyState icon={<Megaphone />} title={t('No notices for you')}>
        {t('When the office publishes a notice for you, it shows up here and in the bell.')}
      </EmptyState>
    );
  }
  return (
    <ul className="divide-y divide-border">
      {q.data.data.map((n) => (
        <li key={n.id}>
          <Link
            to={`/notices/${n.id}` as string}
            className="flex gap-3 px-5 py-4 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:bg-surface-2"
          >
            <span
              aria-hidden
              className={`mt-2 size-2 shrink-0 rounded-full ${n.readAt ? 'bg-transparent' : 'bg-brand'}`}
            />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className={`truncate ${n.readAt ? 'text-text' : 'font-semibold text-text'}`}>
                  {n.title}
                </span>
                {n.pinned ? (
                  <Badge tone="brand">
                    <Pin /> {t('Pinned')}
                  </Badge>
                ) : null}
                {n.readAt ? null : <span className="sr-only">{t('(unread)')}</span>}
              </span>
              <span className="line-clamp-2 text-sm text-muted">{n.excerpt}</span>
              <span className="text-xs text-muted">
                {n.publishedBy ? `${n.publishedBy} · ` : ''}
                {timeAgo(n.publishedAt)}
                {n.expiresOn ? ` · ${t('until {date}', { date: formatDate(n.expiresOn) })}` : ''}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ManageList({
  status,
  onStatus,
}: {
  status: NoticeStatus | undefined;
  onStatus: (s: NoticeStatus | undefined) => void;
}) {
  const q = useNoticeManage(status, true);
  return (
    <>
      <div className="flex flex-wrap gap-1 border-b border-border px-3 py-2" aria-label="Status">
        <TabButton on={!status} onClick={() => onStatus(undefined)}>
          All
        </TabButton>
        {NOTICE_STATUSES.map((s) => (
          <TabButton key={s} on={status === s} onClick={() => onStatus(s)}>
            {STATUS_LABEL[s]}
          </TabButton>
        ))}
      </div>
      {q.isError ? (
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Loading />
      ) : !q.data.data.length ? (
        <EmptyState icon={<Megaphone />} title="No notices yet">
          Use “New notice” to write one. Save it as a draft or publish it straight away.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-border">
          {q.data.data.map((n) => (
            <li key={n.id}>
              <Link
                to={`/notices/${n.id}` as string}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:bg-surface-2"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium">{n.title}</span>
                    {n.pinned ? <Pin className="size-3.5 text-brand" aria-label="Pinned" /> : null}
                  </span>
                  <span className="text-xs text-muted">
                    {audienceText(n, undefined, true)}
                    {' · '}
                    {n.publishedAt ? timeAgo(n.publishedAt) : `edited ${timeAgo(n.updatedAt)}`}
                  </span>
                </span>
                {n.reads ? (
                  <span className="tabular text-sm text-muted">
                    Read <span className="text-text">{n.reads.read}</span> of {n.reads.total}
                  </span>
                ) : null}
                <Badge
                  tone={
                    n.status === 'published'
                      ? 'success'
                      : n.status === 'draft'
                        ? 'warning'
                        : 'neutral'
                  }
                >
                  {n.status === 'draft'
                    ? 'Draft'
                    : n.status === 'published'
                      ? 'Published'
                      : 'Archived'}
                </Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
