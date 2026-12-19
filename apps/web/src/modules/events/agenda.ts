import { t } from '../../lib/i18n';
import type { EventList, SchoolEvent } from '@usms/shared';

export type AgendaItem =
  | { kind: 'holiday'; id: string; title: string; startDate: string; endDate: string }
  | ({ kind: 'event' } & SchoolEvent);

export interface AgendaDay {
  date: string;
  items: AgendaItem[];
}

/**
 * Groups a list into days. Each item sits on its first day inside the range (a trip that
 * started before the range shows on the range's first day). Holidays first, then events
 * all-day first, then by start time.
 */
export function agenda(list: Pick<EventList, 'from' | 'to' | 'events' | 'holidays'>): AgendaDay[] {
  const days = new Map<string, AgendaItem[]>();
  const put = (item: AgendaItem) => {
    const d = item.startDate < list.from ? list.from : item.startDate;
    if (d > list.to) return;
    if (!days.has(d)) days.set(d, []);
    days.get(d)!.push(item);
  };
  for (const h of list.holidays) put({ kind: 'holiday', ...h });
  for (const e of list.events) put({ kind: 'event', ...e });
  const rank = (i: AgendaItem) =>
    i.kind === 'holiday' ? '0' : i.startTime ? `2${i.startTime}` : '1';
  return [...days]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, items]) => ({
      date,
      items: items.sort((a, b) => rank(a).localeCompare(rank(b)) || a.title.localeCompare(b.title)),
    }));
}

/** "9:30 – 12:00", "From 9:30", or null for all-day. */
export function timeRange(e: Pick<SchoolEvent, 'startTime' | 'endTime'>): string | null {
  const short = (s: string) => s.replace(/^0/, '');
  if (!e.startTime) return null;
  return e.endTime
    ? `${short(e.startTime)} – ${short(e.endTime)}`
    : t('From {time}', { time: short(e.startTime) });
}

/** Month bounds: first and last day of `YYYY-MM`. */
export function monthRange(month: string) {
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0));
  return { from: `${month}-01`, to: last.toISOString().slice(0, 10) };
}

export function addMonths(month: string, n: number) {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
