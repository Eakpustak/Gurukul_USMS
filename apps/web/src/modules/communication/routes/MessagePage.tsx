import { Link, useParams } from '@tanstack/react-router';
import { ArrowLeft, Mail, MessageSquareText, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import {
  DELIVERY_REPORTS,
  DELIVERY_STATUSES,
  MESSAGE_CHANNEL_LABEL,
  type DeliveryReport,
  type DeliveryStatus,
  type Message,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Skeleton,
  toast,
  Select,
  TableScroll,
} from '@usms/ui';
import { formatIst, timeAgo } from '../../../lib/format';
import { useMessage, useNoticeAudiences, useRetryMessage } from '../api';
import { DeliveryCounts } from '../messages';

const STATUS: Record<
  DeliveryStatus,
  { label: string; tone: 'neutral' | 'brand' | 'success' | 'danger' }
> = {
  queued: { label: 'Waiting', tone: 'neutral' },
  sending: { label: 'Sending', tone: 'brand' },
  sent: { label: 'Sent', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
};

/** The provider's report on a sent SMS (slice 6), shown in place of Sent. */
const REPORT: Record<DeliveryReport, { label: string; tone: 'success' | 'warning' }> = {
  delivered: { label: 'Delivered', tone: 'success' },
  undelivered: { label: 'Not delivered', tone: 'warning' },
};
type Filter = DeliveryStatus | DeliveryReport | 'all';

export default function MessagePage() {
  const { id } = useParams({ strict: false }) as { id?: string };
  const q = useMessage(id);
  return (
    <div className="flex flex-col gap-6">
      <Link
        to={'/notices' as string}
        search={{ tab: 'messages' } as never}
        className="flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text touch:min-h-11"
      >
        <ArrowLeft className="size-4" /> Messages
      </Link>
      {q.isError ? (
        (q.error as { status?: number }).status === 404 ? (
          <Card>
            <EmptyState icon={<MessageSquareText />} title="Message not found" />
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
        <MessageView m={q.data} />
      )}
    </div>
  );
}

function MessageView({ m }: { m: Message }) {
  const audiences = useNoticeAudiences(m.audience === 'sections');
  const retry = useRetryMessage(m.id);
  const [filter, setFilter] = useState<Filter>('all');
  const Icon = m.channel === 'sms' ? MessageSquareText : Mail;
  const names = new Map(
    audiences.data?.classes.flatMap((c) =>
      c.sections.map((s) => [s.id, `${c.classLabel} ${s.name}`]),
    ) ?? [],
  );
  const to =
    m.audience === 'parents'
      ? 'All parents'
      : `Parents of ${m.audienceSections.map((id) => names.get(id) ?? 'an old section').join(', ')}`;
  const rows =
    filter === 'all'
      ? m.deliveries
      : m.deliveries.filter((d) => d.status === filter || d.report === filter);
  const reported = m.counts.delivered + m.counts.undelivered > 0;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>
            <Icon /> {MESSAGE_CHANNEL_LABEL[m.channel]}
          </Badge>
          {m.status === 'sending' ? <Badge tone="brand">Going out</Badge> : null}
        </div>
        <h1 className="text-[2rem] font-semibold leading-tight">{m.title}</h1>
        <p className="text-sm text-muted">
          {m.createdBy ? `${m.createdBy} · ` : ''}
          <time dateTime={m.createdAt} title={formatIst(m.createdAt)}>
            {timeAgo(m.createdAt)}
          </time>
          {` · ${to} · ${m.recipients === 'primary' ? 'primary guardian' : 'all guardians'}`}
          {m.account === 'school'
            ? " · on the school's own account"
            : m.account === 'eakpustak'
              ? " · on EakPustak's account"
              : ' · development account'}
        </p>
        {m.noticeId ? (
          <Link
            to={`/notices/${m.noticeId}` as string}
            className="w-fit text-sm text-brand-text hover:underline"
          >
            About the notice “{m.noticeTitle}”
          </Link>
        ) : null}
      </header>

      <Card className="p-5">
        {m.subject ? <p className="mb-2 font-medium">{m.subject}</p> : null}
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-muted">
          {m.body}
        </p>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
          <DeliveryCounts m={m} />
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="delivery-filter">
              Show
            </label>
            <Select
              id="delivery-filter"
              value={filter}
              onChange={(e) => setFilter(e.target.value as Filter)}
              className="h-9 rounded-[var(--radius-input)] border border-border bg-surface-1 px-2 text-sm"
            >
              <option value="all">All</option>
              {DELIVERY_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS[s].label}
                </option>
              ))}
              {reported
                ? DELIVERY_REPORTS.map((r) => (
                    <option key={r} value={r}>
                      {REPORT[r].label}
                    </option>
                  ))
                : null}
            </Select>
            {m.counts.failed ? (
              <Button
                variant="outline"
                size="sm"
                loading={retry.isPending}
                onClick={() =>
                  retry.mutate(undefined, {
                    onSuccess: () => toast.success('Sending the failed ones again'),
                    onError: (e) => toast.error(e.message),
                  })
                }
              >
                <RotateCcw className="size-4" /> Send failed again
              </Button>
            ) : null}
          </div>
        </div>
        {rows.length ? (
          <TableScroll>
            <table className="table-cards w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr className="border-b border-border">
                  <th className="px-4 py-2 font-medium">To</th>
                  <th className="px-4 py-2 font-medium">About</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-2.5">
                      <span className="block">{d.name}</span>
                      <span className="tabular text-xs text-muted">{d.to}</span>
                    </td>
                    <td data-label="About" className="px-4 py-2.5 text-muted">
                      {d.about}
                    </td>
                    <td data-label="Status" className="px-4 py-2.5">
                      {d.report ? (
                        <Badge tone={REPORT[d.report].tone}>{REPORT[d.report].label}</Badge>
                      ) : (
                        <Badge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Badge>
                      )}
                      {d.error ? (
                        <span
                          className={`mt-1 block text-xs ${d.report === 'undelivered' ? 'text-warning' : 'text-danger'}`}
                        >
                          {d.error}
                        </span>
                      ) : null}
                      {d.sentAt ? (
                        <span className="mt-1 block text-xs text-muted">{formatIst(d.sentAt)}</span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        ) : (
          <p className="p-5 text-sm text-muted">Nothing here.</p>
        )}
      </Card>
      <p className="text-xs text-muted">
        “Sent” means your provider accepted the message. Whether it reached the phone or inbox is
        known to the provider.
      </p>
    </div>
  );
}
