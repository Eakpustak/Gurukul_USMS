import { dateFormat } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { Link } from '@tanstack/react-router';
import { CalendarDays } from 'lucide-react';
import { Card, ErrorState, Skeleton } from '@usms/ui';
import { agenda, timeRange } from './agenda';
import { useEvents } from './api';

const SHOWN = 4;
const dayName = (date: string) =>
  dateFormat({
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));

/**
 * Parent home card: the next 30 days of school events and holidays. School-wide, so it is the
 * same for every child and doesn't refetch on switching child.
 */
export default function ChildEventsCard() {
  const q = useEvents();
  if (q.isError) {
    return (
      <Card className="p-5">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  }
  if (!q.data) return <Skeleton className="h-40" aria-busy />;
  const items = agenda(q.data).flatMap((d) => d.items.map((i) => ({ date: d.date, i })));

  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-medium text-muted">
          <CalendarDays className="size-4" aria-hidden /> {t('Coming up')}
        </h2>
        <Link to={'/events' as string} className="text-[0.929rem] text-brand-text hover:underline">
          {t('Calendar')}
        </Link>
      </div>
      {items.length ? (
        <ul className="flex flex-col gap-2">
          {items.slice(0, SHOWN).map(({ date, i }) => (
            <li key={`${i.kind}-${i.id}`} className="flex items-baseline gap-3">
              <span
                className={`w-24 shrink-0 text-[0.929rem] ${date === q.data.today ? 'font-medium text-brand-text' : 'text-muted'}`}
              >
                {date === q.data.today ? t('Today') : dayName(date)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{i.title}</span>
                <span className="text-xs text-muted">
                  {i.kind === 'holiday'
                    ? t('Holiday · school closed')
                    : (timeRange(i) ?? t('All day'))}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">{t('Nothing in the next 30 days.')}</p>
      )}
    </Card>
  );
}
