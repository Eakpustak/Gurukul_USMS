import { useNavigate, useSearch } from '@tanstack/react-router';
import { CalendarDays, ChevronLeft, ChevronRight, MapPin, Plus } from 'lucide-react';
import { useState } from 'react';
import { EVENT_CATEGORY_LABEL, type SchoolEvent } from '@usms/shared';
import { Badge, Button, EmptyState, ErrorState, Skeleton, cn } from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { dateFormat } from '../../../lib/dates';
import { formatDate } from '../../../lib/format';
import { t } from '../../../lib/i18n';
import { addMonths, agenda, monthRange, timeRange, type AgendaItem } from '../agenda';
import { useEvents } from '../api';
import { EventEditor } from '../EventEditor';

// Module routes are registered at runtime, so their paths aren't in the router's literal types.
const PAGE: string = '/events';
// Made when drawn, so they follow the parent's language.
const utc = (date: string) => new Date(`${date}T00:00:00Z`);
const monthName = (date: string) =>
  dateFormat({ month: 'long', year: 'numeric', timeZone: 'UTC' }).format(utc(date));
const dayName = (date: string) =>
  dateFormat({ weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    utc(date),
  );
const thisMonth = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).slice(0, 7);

const isMonth = (m: unknown): m is string =>
  typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

export default function EventsPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { month?: string };
  const month = isMonth(search.month) ? search.month : thisMonth();
  const { from, to } = monthRange(month);
  const q = useEvents(from, to);
  const [editing, setEditing] = useState<{ event: SchoolEvent | null; date: string } | null>(null);

  const go = (m: string) =>
    void navigate({ to: PAGE, search: { month: m } as never, replace: true });
  const canManage = q.data?.canManage ?? false;
  const today = q.data?.today ?? '';
  const days = q.data ? agenda(q.data) : [];

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">{t('Events')}</h1>
          <p className="text-sm text-muted">
            {t('School events and holidays.')}{' '}
            {canManage ? 'Holidays are changed in the school calendar.' : null}
          </p>
        </div>
        {canManage ? (
          <Button
            variant="primary"
            onClick={() =>
              setEditing({
                event: null,
                date: today && today >= from && today <= to ? today : from,
              })
            }
          >
            <Plus /> Add event
          </Button>
        ) : null}
      </header>

      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          aria-label={t('Previous month')}
          onClick={() => go(addMonths(month, -1))}
        >
          <ChevronLeft />
        </Button>
        <h2 className="min-w-40 text-center font-medium" aria-live="polite">
          {monthName(from)}
        </h2>
        <Button
          variant="outline"
          size="icon"
          aria-label={t('Next month')}
          onClick={() => go(addMonths(month, 1))}
        >
          <ChevronRight />
        </Button>
        {month !== thisMonth() ? (
          <Button variant="ghost" size="sm" onClick={() => go(thisMonth())}>
            {t('This month')}
          </Button>
        ) : null}
      </div>

      {q.isPending ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-16 w-full rounded-[10px]" />
          ))}
        </div>
      ) : q.isError ? (
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : !days.length ? (
        <EmptyState icon={<CalendarDays />} title={t('Nothing this month')}>
          {canManage ? 'Add a PTM, exam week, sports day or trip.' : t('Check back later.')}
        </EmptyState>
      ) : (
        <ol className="flex flex-col gap-4">
          {days.map((d) => (
            <li key={d.date} className="flex flex-col gap-2 sm:flex-row sm:gap-4">
              <div
                className={cn(
                  'shrink-0 text-sm font-medium sm:w-28 sm:pt-3',
                  d.date === today ? 'text-brand-text' : 'text-muted',
                )}
              >
                {d.date === today ? t('Today') : dayName(d.date)}
              </div>
              <ul className="flex flex-1 flex-col gap-2">
                {d.items.map((item) => (
                  <li key={`${item.kind}-${item.id}`}>
                    <Item
                      item={item}
                      onEdit={
                        canManage && item.kind === 'event' && item.source === 'event'
                          ? () => setEditing({ event: item, date: item.startDate })
                          : undefined
                      }
                    />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}

      <EventEditor
        open={Boolean(editing)}
        event={editing?.event ?? null}
        date={editing?.date ?? from}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}

/** "Class 8 · A", "Class 8 · A, Class 8 · B", "Class 8 · A +3". */
function sectionsText(list: { label: string }[]) {
  if (!list.length) return t('Chosen classes');
  if (list.length <= 2) return list.map((x) => x.label).join(', ');
  return `${list[0]!.label} +${list.length - 1}`;
}

function Item({ item, onEdit }: { item: AgendaItem; onEdit?: () => void }) {
  const multi =
    item.endDate !== item.startDate ? t('till {date}', { date: formatDate(item.endDate) }) : null;
  if (item.kind === 'holiday') {
    return (
      <div className="flex min-h-12 items-center gap-3 rounded-[10px] border border-dashed border-border px-4 py-3">
        <span className="min-w-0 flex-1 font-medium">{item.title}</span>
        {multi ? <span className="text-[0.929rem] text-muted">{multi}</span> : null}
        <Badge tone="outline">{t('Holiday')}</Badge>
      </div>
    );
  }
  const time = timeRange(item);
  const body = (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 font-medium">{item.title}</span>
        {item.audience === 'staff' && item.source === 'event' ? (
          <Badge tone="info">Staff only</Badge>
        ) : null}
        {item.audience === 'sections' ? (
          <Badge tone="info" title={item.audienceSections.map((x) => x.label).join(', ')}>
            {sectionsText(item.audienceSections)}
          </Badge>
        ) : null}
        <Badge tone="brand">
          {item.source === 'substitution' ? 'For you' : t(EVENT_CATEGORY_LABEL[item.category])}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[0.929rem] text-muted">
        <span>{time ?? t('All day')}</span>
        {multi ? <span>{multi}</span> : null}
        {item.location ? (
          <span className="inline-flex items-center gap-1">
            <MapPin className="size-3.5" aria-hidden /> {item.location}
          </span>
        ) : null}
      </div>
      {item.description ? (
        <p className="whitespace-pre-line text-sm text-text/90">{item.description}</p>
      ) : null}
    </>
  );
  const cls =
    'flex w-full flex-col gap-1.5 rounded-[10px] border border-border bg-surface-1 px-4 py-3 text-left shadow-card';
  return onEdit ? (
    <button
      type="button"
      onClick={onEdit}
      className={cn(
        cls,
        'transition-colors duration-[120ms] hover:border-border-strong hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
      )}
    >
      <span className="sr-only">Change</span>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}
