import { shiftDay } from '../../lib/DayPicker';
import { dateFormat } from '../../lib/dates';
import { t } from '../../lib/i18n';

const dayName = () =>
  dateFormat({
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

/** "Today", "Yesterday", or e.g. "Wed, 9 Dec". */
export function dayLabel(iso: string, today: string) {
  if (iso === today) return t('Today');
  if (iso === shiftDay(today, -1)) return t('Yesterday');
  return dayName().format(new Date(`${iso}T00:00:00Z`));
}
