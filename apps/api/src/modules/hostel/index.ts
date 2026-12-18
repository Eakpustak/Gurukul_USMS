// Public API of hostel — the ONLY file other modules may import (MODULES.md §5).
import type { Db } from '../../platform/db/index.js';
import { stayMonths, yearMonths, type StayMonth } from './services/stays.service.js';

export type { StayMonth };

/**
 * For fees (hostel.md §13 (2)): the months each boarder stays in a year, with the room type's
 * monthly fee for each (null when that fee isn't set).
 */
export function hostelStayMonths(
  db: Db,
  year: { id: string; startDate: string; endDate: string },
  studentIds?: string[],
): Promise<Map<string, StayMonth[]>> {
  return stayMonths(db, year, studentIds);
}

/** The year's 12 charging months (YYYY-MM). */
export function hostelYearMonths(startDate: string): string[] {
  return yearMonths(startDate);
}
