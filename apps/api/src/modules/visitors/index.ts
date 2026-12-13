// Public API of visitors — the ONLY file other modules may import (MODULES.md §5).
import type { PlatformContext } from '../../platform/context.js';
import { leftEarly } from './services/passes.service.js';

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
