// Public API of visitors — the ONLY file other modules may import (MODULES.md §5).
import type { PlatformContext } from '../../platform/context.js';
import { leftEarly } from './services/passes.service.js';
import { pickupRepo } from './repo/pickup.repo.js';

/**
 * Children handed over on a gate pass that day: student → earliest handover time (HH:MM, IST)
 * and who collected them, e.g. "Vikram Sharma (Uncle)". For the attendance register.
 */
export function leftEarlyOn(
  ctx: PlatformContext,
  studentIds: string[],
  date: string,
): Promise<Map<string, { at: string; with: string }>> {
  return leftEarly(ctx, studentIds, date);
}

/**
 * Who may collect a child besides the guardians: people the office added to the pickup list and
 * not removed, as "Name (Relation)" (visitors.md §13 (5); hostel outings, hostel.md §13 (6)).
 */
export async function pickupPeople(ctx: PlatformContext, studentId: string): Promise<string[]> {
  const rows = await pickupRepo.ofStudent(ctx.db, studentId);
  return rows.filter((r) => !r.removedAt).map((r) => `${r.name} (${r.relation})`);
}
