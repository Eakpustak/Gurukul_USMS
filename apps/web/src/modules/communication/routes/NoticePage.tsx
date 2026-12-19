import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { ArrowLeft, Archive, Megaphone, Pin, Send, Trash2, Pencil } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  COMMUNICATION_FLAGS,
  COMMUNICATION_PERMISSIONS,
  PARENT_AUDIENCES,
  todayIst,
  type Notice,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  Switch,
  toast,
} from '@usms/ui';
import { useCan, useFlag } from '../../../lib/bootstrap';
import { formatDate, formatIst, timeAgo } from '../../../lib/format';
import { t } from '../../../lib/i18n';
import {
  useMessageChannels,
  useMarkNoticeRead,
  useNotice,
  useNoticeAction,
  useNoticeAudiences,
  useUpdateNotice,
} from '../api';
import { audienceText } from '../audience';
import { NoticeDialog } from '../compose';
import { MessageDialog, MessageList } from '../messages';

const LIST: string = '/notices';

export default function NoticePage() {
  const { id } = useParams({ strict: false }) as { id?: string };
  const q = useNotice(id);
  const markRead = useMarkNoticeRead();
  const marked = useRef<string | null>(null);

  // Opening a notice addressed to me is the read receipt (once per visit).
  useEffect(() => {
    const n = q.data;
    if (!n || n.readAt || n.status !== 'published' || marked.current === n.id) return;
    marked.current = n.id;
    markRead.mutate(n.id);
  }, [q.data, markRead]);

  return (
    <div className="flex flex-col gap-6">
      <Link
        to={LIST}
        className="flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text"
      >
        <ArrowLeft className="size-4" /> {t('Notices')}
      </Link>
      {q.isError ? (
        (q.error as { status?: number }).status === 404 ? (
          <Card>
            <EmptyState icon={<Megaphone />} title={t('Notice not found')}>
              {t('It may have been archived, or it isn’t addressed to you.')}
            </EmptyState>
          </Card>
        ) : (
          <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
        )
      ) : !q.data ? (
        <div className="flex max-w-3xl flex-col gap-3">
          <Skeleton className="h-9 w-2/3" />
          <Skeleton className="h-48" />
        </div>
      ) : (
        <NoticeView n={q.data} />
      )}
    </div>
  );
}

function NoticeView({ n }: { n: Notice }) {
  const audiences = useNoticeAudiences(n.canManage);
  const audience = audienceText(n, audiences.data);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <article className="flex max-w-3xl flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {n.status === 'draft' ? <Badge tone="warning">Draft</Badge> : null}
          {n.status === 'archived' ? <Badge>{t('Archived')}</Badge> : null}
          {n.pinned ? (
            <Badge tone="brand">
              <Pin /> {t('Pinned')}
            </Badge>
          ) : null}
          {n.expired && n.status === 'published' ? <Badge>{t('Expired')}</Badge> : null}
        </div>
        <h1 className="text-[2rem] font-semibold leading-tight">{n.title}</h1>
        <p className="text-sm text-muted">
          {n.publishedAt ? (
            <>
              {n.publishedBy ? `${n.publishedBy} · ` : ''}
              <time dateTime={n.publishedAt} title={formatIst(n.publishedAt)}>
                {timeAgo(n.publishedAt)}
              </time>
            </>
          ) : (
            `Not published · edited ${timeAgo(n.updatedAt)}`
          )}
          {n.canManage ? ` · For ${audience}` : ''}
          {n.expiresOn ? ` · ${t('Shown until {date}', { date: formatDate(n.expiresOn) })}` : ''}
        </p>
        <Card className="p-5 sm:p-6">
          <div className="whitespace-pre-wrap break-words text-[1.071rem] leading-relaxed">
            {n.body}
          </div>
        </Card>
      </article>

      {n.canManage ? (
        <aside className="flex flex-col gap-4">
          <ManagePanel n={n} />
          <SendPanel n={n} />
          {n.receipts ? <Receipts r={n.receipts} /> : null}
        </aside>
      ) : null}
    </div>
  );
}

/** Published parent notices: send them by SMS / email too, and see what went out. */
function SendPanel({ n }: { n: Notice }) {
  const sender = useCan(COMMUNICATION_PERMISSIONS.messageSend);
  const on = useFlag(COMMUNICATION_FLAGS.messages);
  const can = sender && on && n.status === 'published' && PARENT_AUDIENCES.includes(n.audience);
  const channels = useMessageChannels(can);
  const [open, setOpen] = useState(false);
  if (!can) return null;
  const ready = channels.data && (channels.data.sms.available || channels.data.email.available);
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">SMS & email</h2>
        <Button size="sm" variant="outline" disabled={!ready} onClick={() => setOpen(true)}>
          <Send className="size-4" /> Send
        </Button>
      </div>
      {channels.data && !ready ? (
        <p className="text-xs text-muted">{channels.data.sms.reason}</p>
      ) : null}
      <MessageList noticeId={n.id} />
      {open && channels.data ? (
        <MessageDialog open channels={channels.data} notice={n} onClose={() => setOpen(false)} />
      ) : null}
    </Card>
  );
}

function ManagePanel({ n }: { n: Notice }) {
  const navigate = useNavigate();
  const action = useNoticeAction(n.id);
  const update = useUpdateNotice(n.id);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<'archive' | 'delete' | null>(null);
  const [lastDay, setLastDay] = useState(n.expiresOn ?? '');

  const run = (a: 'publish' | 'archive' | 'delete') =>
    action.mutate(a, {
      onSuccess: () => {
        setConfirm(null);
        toast.success(
          a === 'publish'
            ? 'Notice published'
            : a === 'archive'
              ? 'Notice archived'
              : 'Draft deleted',
        );
        if (a === 'delete') void navigate({ to: LIST });
      },
      onError: (err) => toast.error(err.message),
    });

  const save = (patch: { pinned?: boolean; expiresOn?: string | null }) =>
    update.mutate(patch, { onError: (err) => toast.error(err.message) });

  return (
    <Card className="flex flex-col gap-4 p-5">
      <h2 className="text-sm font-semibold">Manage</h2>
      {n.status === 'draft' ? (
        <div className="flex flex-col gap-2">
          <Button variant="primary" onClick={() => run('publish')} loading={action.isPending}>
            <Send className="size-4" /> Publish
          </Button>
          <Button variant="outline" onClick={() => setEditing(true)}>
            <Pencil className="size-4" /> Edit draft
          </Button>
          <Button variant="ghost" onClick={() => setConfirm('delete')}>
            <Trash2 className="size-4" /> Delete draft
          </Button>
        </div>
      ) : n.status === 'published' ? (
        <div className="flex flex-col gap-4">
          <label className="flex items-center justify-between gap-3">
            <span className="text-sm">Pin to top</span>
            <Switch
              checked={n.pinned}
              disabled={update.isPending}
              onCheckedChange={(v) => save({ pinned: v })}
              aria-label="Pin to top"
            />
          </label>
          <Field label="Last day shown" hint="Leave empty to keep it showing.">
            {(p) => (
              <div className="flex gap-2">
                <Input
                  {...p}
                  type="date"
                  min={todayIst()}
                  value={lastDay}
                  onChange={(e) => setLastDay(e.target.value)}
                />
                <Button
                  variant="soft"
                  disabled={lastDay === (n.expiresOn ?? '') || update.isPending}
                  onClick={() => save({ expiresOn: lastDay || null })}
                >
                  Save
                </Button>
              </div>
            )}
          </Field>
          <p className="text-xs text-muted">
            The text can't change after publishing. To correct it, archive this one and publish a
            new notice.
          </p>
          <Button variant="outline" onClick={() => setConfirm('archive')}>
            <Archive className="size-4" /> Archive
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted">
          Archived {n.archivedAt ? timeAgo(n.archivedAt) : ''}. It no longer shows to anyone; read
          receipts are kept.
        </p>
      )}

      {editing ? <NoticeDialog open notice={n} onClose={() => setEditing(false)} /> : null}

      <Dialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent
          title={confirm === 'delete' ? 'Delete this draft?' : 'Archive this notice?'}
          description={
            confirm === 'delete'
              ? "The draft is removed. This can't be undone."
              : 'It disappears from everyone’s notices. You keep it, with its read receipts.'
          }
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirm(null)}>
                Cancel
              </Button>
              <Button
                variant={confirm === 'delete' ? 'destructive' : 'primary'}
                loading={action.isPending}
                onClick={() => confirm && run(confirm)}
              >
                {confirm === 'delete' ? 'Delete' : 'Archive'}
              </Button>
            </>
          }
        />
      </Dialog>
    </Card>
  );
}

function Receipts({ r }: { r: NonNullable<Notice['receipts']> }) {
  const [show, setShow] = useState<'unread' | 'read'>('unread');
  const list = show === 'read' ? r.readers : r.unread;
  const pct = r.total ? Math.round((r.read / r.total) * 100) : 0;
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold">Read receipts</h2>
        <span className="tabular text-sm text-muted">
          <span className="text-text">{r.read}</span> of {r.total}
        </span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-surface-3"
        role="progressbar"
        aria-label="Read so far"
        aria-valuemin={0}
        aria-valuemax={r.total}
        aria-valuenow={r.read}
      >
        <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
      </div>
      <div role="tablist" aria-label="Receipts" className="flex gap-1">
        {(
          [
            ['unread', `Not read (${r.unread.length})`],
            ['read', `Read (${r.readers.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={show === key}
            onClick={() => setShow(key)}
            className={`min-h-9 rounded-[var(--radius-input)] px-3 text-sm focus-visible:outline-none focus-visible:shadow-focus ${
              show === key ? 'bg-surface-3 font-medium' : 'text-muted hover:text-text'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {list.length ? (
        <ul className="flex max-h-80 flex-col overflow-y-auto text-sm">
          {list.map((p) => (
            <li key={p.userId} className="flex justify-between gap-3 py-1.5">
              <span className="truncate">{p.name}</span>
              {'readAt' in p && typeof p.readAt === 'string' ? (
                <span className="shrink-0 text-xs text-muted">{timeAgo(p.readAt)}</span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">
          {show === 'unread' ? 'Everyone has read it.' : 'Nobody has opened it yet.'}
        </p>
      )}
    </Card>
  );
}
