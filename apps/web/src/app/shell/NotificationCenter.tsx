import { Link } from '@tanstack/react-router';
import { Popover } from 'radix-ui';
import { Bell } from 'lucide-react';
import { useState } from 'react';
import { CORE_PERMISSIONS } from '@usms/shared';
import { Avatar, Button, Skeleton } from '@usms/ui';
import { describeAudit } from '../../lib/audit-text';
import { hasPermission, useBootstrap } from '../../lib/bootstrap';
import { formatIst, timeAgo } from '../../lib/format';
import { useAudit } from '../../lib/queries';

const SEEN_KEY = 'usms.activity.seen';

function readSeen(): number {
  try {
    return Number(localStorage.getItem(SEEN_KEY)) || 0;
  } catch {
    return 0;
  }
}

/**
 * Activity inbox for people who can read the audit log. It reads the same feed as the
 * Audit page, so it stays live through SSE invalidation. "Unread" is per device.
 */
export function NotificationCenter() {
  const { data: boot } = useBootstrap();
  const canAudit = hasPermission(boot?.permissions, CORE_PERMISSIONS.auditRead);
  const q = useAudit({}, 8, canAudit);
  const [seen, setSeen] = useState(readSeen);
  if (!canAudit) return null;

  const rows = q.data?.pages[0]?.data ?? [];
  const unread = rows.filter((r) => Date.parse(r.at) > seen).length;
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

  return (
    <Popover.Root onOpenChange={(open) => (open ? undefined : markSeen())}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={unread ? `Activity, ${unread} new` : 'Activity'}
        >
          <Bell />
          {unread ? (
            <span
              aria-hidden
              className="absolute right-2 top-2 size-2 rounded-full bg-brand ring-2 ring-bg"
            />
          ) : null}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          className="z-50 flex w-[min(92vw,380px)] flex-col rounded-[var(--radius-card)] bg-surface-1 shadow-pop animate-rise"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <p className="text-sm font-medium">Activity</p>
            {unread ? (
              <button
                type="button"
                onClick={markSeen}
                className="text-xs text-muted hover:text-text"
              >
                Mark all read
              </button>
            ) : null}
          </div>

          <div className="max-h-[60vh] overflow-y-auto p-2">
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
                      <Avatar name={r.actorName ?? 'System'} className="size-7 text-[10px]" />
                      <div className="min-w-0 flex-1 text-sm leading-snug">
                        <p>
                          <span className="font-medium">{r.actorName ?? 'System'}</span>{' '}
                          <span className="text-muted">{describeAudit(r, moduleName)}</span>
                        </p>
                        <time
                          dateTime={r.at}
                          title={formatIst(r.at)}
                          className="text-xs text-muted"
                        >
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

          <Popover.Close asChild>
            <Link
              to="/audit"
              className="border-t border-border px-4 py-3 text-center text-sm text-muted hover:bg-surface-2 hover:text-text"
            >
              Open audit log
            </Link>
          </Popover.Close>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
