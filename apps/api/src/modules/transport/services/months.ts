import type { Db } from '../../../platform/db/index.js';
import { ridersRepo } from '../repo/riders.repo.js';
import { transportRepo } from '../repo/transport.repo.js';

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The year's 12 charging months (YYYY-MM) from the month it starts in. */
export function yearMonths(startDate: string): string[] {
  const y = Number(startDate.slice(0, 4));
  const m = Number(startDate.slice(5, 7)) - 1;
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(y, m + i, 1));
    return d.toISOString().slice(0, 7);
  });
}

const lastDay = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

export interface RideMonth {
  /** YYYY-MM */
  month: string;
  /** Monthly fare under the school's rule; null when that fare isn't set. */
  farePaise: number | null;
}

/**
 * Months each student rides in a year and the fare for each (transport.md §13 (6)): a month is
 * charged if they ride any day of it, at the record riding on its first day, or else the first
 * record starting in it (a change of stop takes effect from the next month).
 */
export async function rideMonths(
  db: Db,
  year: { id: string; startDate: string; endDate: string },
  studentIds?: string[],
): Promise<Map<string, RideMonth[]>> {
  const [rows, settings] = await Promise.all([
    ridersRepo.forFees(db, year.id, studentIds),
    transportRepo.settings(db),
  ]);
  const basis = settings?.fareBasis ?? 'stop';
  const flat = settings?.flatFarePaise ?? null;
  const byStudent = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = byStudent.get(r.studentId) ?? [];
    list.push(r);
    byStudent.set(r.studentId, list);
  }
  const months = yearMonths(year.startDate);
  const out = new Map<string, RideMonth[]>();
  for (const [studentId, spans] of byStudent) {
    const list: RideMonth[] = [];
    for (const month of months) {
      const first = `${month}-01` < year.startDate ? year.startDate : `${month}-01`;
      const last = lastDay(month) > year.endDate ? year.endDate : lastDay(month);
      if (first > last) continue;
      const covers = (s: (typeof spans)[number]) =>
        ymd(s.startsOn) <= first && (s.endsOn === null || ymd(s.endsOn) >= first);
      const starting = spans
        .filter((s) => ymd(s.startsOn) > first && ymd(s.startsOn) <= last)
        .sort((a, b) => a.startsOn.getTime() - b.startsOn.getTime());
      const s = spans.find(covers) ?? starting[0];
      if (!s) continue;
      const fare =
        basis === 'flat' ? flat : basis === 'route' ? s.route.farePaise : s.stop.farePaise;
      list.push({ month, farePaise: fare });
    }
    if (list.length) out.set(studentId, list);
  }
  return out;
}
