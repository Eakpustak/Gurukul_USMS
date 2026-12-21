import { t } from '../../lib/i18n';
import { Link, useNavigate } from '@tanstack/react-router';
import { Popover } from 'radix-ui';
import { Bell, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CORE_PERMISSIONS, type Notification } from '@usms/shared';
import { Avatar, Button, Skeleton, Segmented, cn } from '@usms/ui';
import { describeAudit } from '../../lib/audit-text';
import { hasPermission, useBootstrap } from '../../lib/bootstrap';
import { formatIst, timeAgo } from '../../lib/format';
import {
  useAudit,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
} from '../../lib/queries';

const SEEN_KEY = 'usms.activity.seen';

function readSeen(): number {
  try {
    return Number(localStorage.getItem(SEEN_KEY)) || 0;
  } catch {
    return 0;
  }
}

type Tab = 'mine' | 'activity';

/**
 * The bell. "For you" is the signed-in user's own inbox (core.notifications), live over SSE.
 * People who can read the audit log also get "Activity", the latest audit entries
 * (unread there is per device).
 */
export function NotificationCenter() {
  const { data: boot } = useBootstrap();
  const canAudit = hasPermission(boot?.permissions, CORE_PERMISSIONS.auditRead);
  const mine = useNotifications();
  const [tab, setTab] = useState<Tab>('mine');
  const [open, setOpen] = useState(false);
  const unread = mine.data?.unread ?? 0;

  const label = (
    <>
      {/* Text, not aria-label: the spoken name then can't differ from the badge shown. */}
      <span className="sr-only">
        {unread ? t('Notifications, {n} unread', { n: unread }) : t('Notifications')}
      </span>
      <Bell />
      {unread ? (
        <span
          aria-hidden
          className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[0.714rem] font-semibold leading-none text-on-brand ring-2 ring-bg"
        >
          {unread > 9 ? '9+' : unread}
        </span>
      ) : null}
    </>
  );

  return (
    <>
      {/* Phones open the whole page; a wide screen has room for the short list. */}
      <Button asChild variant="ghost" size="icon" className="relative lg:hidden">
        <Link to="/notifications">{label}</Link>
      </Button>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <Button variant="ghost" size="icon" className="relative hidden lg:inline-flex">
            {label}
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="end"
            sideOffset={8}
            className="z-50 flex w-[min(92vw,380px)] flex-col rounded-[var(--radius-card)] bg-surface-1 shadow-pop animate-rise motion-reduce:animate-none"
          >
            <div className="flex items-center gap-1 border-b border-border px-2 py-2">
              <Segmented
                label={t('Notifications')}
                className="flex-1"
                options={[
                  { value: 'mine', label: t('For you'), count: unread || undefined },
                  ...(canAudit ? [{ value: 'activity' as const, label: 'Activity' }] : []),
                ]}
                value={tab}
                onChange={setTab}
              />
              {tab === 'mine' && unread ? <MarkAllRead /> : null}
            </div>

            {tab === 'mine' || !canAudit ? (
              <MyNotifications
                loading={mine.isLoading}
                rows={mine.data?.data ?? []}
                onOpenLink={() => setOpen(false)}
              />
            ) : (
              <ActivityFeed />
            )}
            {tab === 'mine' || !canAudit ? (
              <Popover.Close asChild>
                <Link
                  to="/notifications"
                  className="border-t border-border px-4 py-3 text-center text-sm text-muted hover:bg-surface-2 hover:text-text"
                >
                  {t('See all notifications')}
                </Link>
              </Popover.Close>
            ) : null}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </>
  );
}

export function MarkAllRead() {
  const all = useMarkAllNotificationsRead();
  return (
    <button
      type="button"
      onClick={() => all.mutate()}
      disabled={all.isPending}
      className="px-2 text-xs text-muted hover:text-text disabled:opacity-50"
    >
      {t('Mark all read')}
    </button>
  );
}

/**
 * The signed-in person's notifications. Each opens what it is about: its link may carry a tab
 * (`?tab=leave`) or a parent-home card (`#health.child`), so it is followed as a whole address.
 * `full` is the page: every line of the text, no inner scroll.
 */
export function MyNotifications({
  loading,
  rows,
  onOpenLink,
  full = false,
}: {
  loading: boolean;
  rows: Notification[];
  onOpenLink?: () => void;
  full?: boolean;
}) {
  const read = useMarkNotificationRead();
  const navigate = useNavigate();

  const openItem = (n: Notification) => {
    if (!n.readAt) read.mutate(n.id);
    if (n.link) {
      onOpenLink?.();
      void navigate({ href: n.link });
    }
  };

  return (
    <div className={full ? 'p-1' : 'max-h-[60vh] overflow-y-auto p-2'} role="tabpanel">
      {loading ? (
        <div className="flex flex-col gap-2 p-2">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="px-3 py-8 text-center text-sm text-muted">
          {t('You’re all caught up. Things that need you will show up here.')}
        </p>
      ) : (
        <ol className={full ? 'flex flex-col divide-y divide-border' : 'flex flex-col'}>
          {rows.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => openItem(n)}
                className={cn(
                  'flex w-full gap-3 rounded-[var(--radius-input)] px-2 py-2.5 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand',
                  full && 'touch:min-h-14 py-3.5',
                )}
              >
                <div className="min-w-0 flex-1 text-sm leading-snug">
                  <p className={n.readAt ? 'text-muted' : 'font-medium'}>{n.title}</p>
                  {n.body ? (
                    <p
                      className={
                        full ? 'whitespace-pre-line text-muted' : 'line-clamp-2 text-muted'
                      }
                    >
                      {n.body}
                    </p>
                  ) : null}
                  <time
                    dateTime={n.createdAt}
                    title={formatIst(n.createdAt)}
                    className="text-xs text-muted"
                  >
                    {timeAgo(n.createdAt)}
                  </time>
                </div>
                {!n.readAt ? (
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand">
                    <span className="sr-only">{t('Unread')}</span>
                  </span>
                ) : null}
                {n.link ? (
                  <ChevronRight aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
                ) : null}
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** The latest audit entries — unchanged behaviour from before, now a tab. */
export function ActivityFeed({ full = false }: { full?: boolean }) {
  const { data: boot } = useBootstrap();
  const q = useAudit({}, 8, true);
  const [seen, setSeen] = useState(readSeen);
  const rows = q.data?.pages[0]?.data ?? [];
  const moduleName = (k: string) => boot?.modules.find((m) => m.key === k)?.name ?? k;
  const markSeen = () => {
    const now = Date.now();
    setSeen(now);
    try {
      localStorage.setItem(SEEN_KEY, String(now));
    } catch {
      /* private mode */
    }
  };
  // Leaving the tab (or closing the bell) counts as having seen it — works on touch too.
  useEffect(
    () => () => {
      try {
        localStorage.setItem(SEEN_KEY, String(Date.now()));
      } catch {
        /* private mode */
      }
    },
    [],
  );

  return (
    <>
      <div className={full ? 'p-1' : 'max-h-[60vh] overflow-y-auto p-2'} role="tabpanel">
        {q.isLoading ? (
          <div className="flex flex-col gap-2 p-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-muted">
            No activity yet. Changes anyone makes will show up here.
          </p>
        ) : (
          <ol className="relative flex flex-col">
            {rows.map((r) => {
              const isNew = Date.parse(r.at) > seen;
              return (
                <li key={r.id} className="flex gap-3 rounded-[var(--radius-input)] px-2 py-2.5">
                  <Avatar name={r.actorName ?? 'System'} className="size-7 text-[0.714rem]" />
                  <div className="min-w-0 flex-1 text-sm leading-snug">
                    <p>
                      <span className="font-medium">{r.actorName ?? 'System'}</span>{' '}
                      <span className="text-muted">{describeAudit(r, moduleName)}</span>
                    </p>
                    <time dateTime={r.at} title={formatIst(r.at)} className="text-xs text-muted">
                      {timeAgo(r.at)}
                    </time>
                  </div>
                  {isNew ? (
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand">
                      <span className="sr-only">New</span>
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
      </div>
      {full ? (
        <Link
          to="/audit"
          onClick={markSeen}
          className="border-t border-border px-4 py-3 text-center text-sm text-muted hover:bg-surface-2 hover:text-text"
        >
          Open audit log
        </Link>
      ) : (
        <Popover.Close asChild>
          <Link
            to="/audit"
            onClick={markSeen}
            className="border-t border-border px-4 py-3 text-center text-sm text-muted hover:bg-surface-2 hover:text-text"
          >
            Open audit log
          </Link>
        </Popover.Close>
      )}
    </>
  );
}
