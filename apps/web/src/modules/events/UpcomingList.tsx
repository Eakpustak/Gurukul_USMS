import { dateFormat } from '../../lib/dates';
import { t } from '../../lib/i18n';
import type { useEvents } from './api';
import { agenda, timeRange } from './agenda';

const SHOWN = 4;
const dayName = (date: string) =>
  dateFormat({
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));

/** The next few events and holidays (parent home and staff dashboard). */
export function UpcomingList({
  data,
}: {
  data: NonNullable<ReturnType<typeof useEvents>['data']>;
}) {
  const items = agenda(data).flatMap((d) => d.items.map((i) => ({ date: d.date, i })));
  if (!items.length)
    return <p className="text-sm text-muted">{t('Nothing in the next 30 days.')}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {items.slice(0, SHOWN).map(({ date, i }) => (
        <li key={`${i.kind}-${i.id}`} className="flex items-baseline gap-3">
          <span
            className={`w-24 shrink-0 text-[0.929rem] ${date === data.today ? 'font-medium text-brand-text' : 'text-muted'}`}
          >
            {date === data.today ? t('Today') : dayName(date)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate">{i.title}</span>
            <span className="text-xs text-muted">
              {i.kind === 'holiday' ? t('Holiday · school closed') : (timeRange(i) ?? t('All day'))}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
