import { dateFormat } from '../../lib/dates';
import { t } from '../../lib/i18n';

const dayName = () =>
  dateFormat({
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

/** "Today", "Tomorrow", or e.g. "Wed, 9 Dec". */
export function dueLabel(dueOn: string, today: string) {
  if (dueOn === today) return t('Today');
  const next = new Date(`${today}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  if (dueOn === next.toISOString().slice(0, 10)) return t('Tomorrow');
  return dayName().format(new Date(`${dueOn}T00:00:00Z`));
}
