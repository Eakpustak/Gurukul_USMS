import { dateFormat } from '../../lib/dates';
import { t } from '../../lib/i18n';

const dayName = () =>
  dateFormat({
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

/** The ISO day `n` days after (or before) `iso`. */
export function shiftDay(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "Today", "Yesterday", or e.g. "Wed, 9 Dec". */
export function dayLabel(iso: string, today: string) {
  if (iso === today) return t('Today');
  if (iso === shiftDay(today, -1)) return t('Yesterday');
  return dayName().format(new Date(`${iso}T00:00:00Z`));
}
