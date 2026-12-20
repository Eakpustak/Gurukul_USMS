import { t } from '../../lib/i18n';
import { Link } from '@tanstack/react-router';
import { CalendarDays } from 'lucide-react';
import { Card, ErrorState, Skeleton } from '@usms/ui';
import { useEvents } from './api';
import { UpcomingList } from './UpcomingList';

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
      <UpcomingList data={q.data} />
    </Card>
  );
}
