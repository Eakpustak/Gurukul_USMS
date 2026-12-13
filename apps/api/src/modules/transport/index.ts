// Public API of transport — the ONLY file other modules may import (MODULES.md §5).
import type { Db } from '../../platform/db/index.js';
import { rideMonths, yearMonths, type RideMonth } from './services/months.js';

export type { RideMonth };

/**
 * For fees (transport.md §13 (6), (10)–(14)): the months each student rides in a year, with
 * the monthly fare for each under the school's fare rule (null when that fare isn't set).
 */
export function transportRideMonths(
  db: Db,
  year: { id: string; startDate: string; endDate: string },
  studentIds?: string[],
): Promise<Map<string, RideMonth[]>> {
  return rideMonths(db, year, studentIds);
}

/** The year's 12 charging months (YYYY-MM): a monthly head's n-th charge is the n-th month. */
export function transportYearMonths(startDate: string): string[] {
  return yearMonths(startDate);
}
