// Public API of rte — the ONLY file other modules may import (MODULES.md §5).
import type { AuditRequestMeta, PlatformContext } from '../../platform/context.js';
import { rteService } from './services/rte.service.js';

/**
 * Put an admitted student on the RTE register (rte.md §13 (3)) and ask for the RTE concession
 * for their admission year. A student already on the register is left as is (false).
 */
export async function markRte(
  ctx: PlatformContext,
  input: {
    studentId: string;
    yearId: string;
    allottedOn: string;
    allotmentRef: string | null;
    note: string | null;
  },
  meta: AuditRequestMeta,
): Promise<boolean> {
  try {
    await rteService(ctx).create(
      {
        studentId: input.studentId,
        allottedOn: input.allottedOn,
        allotmentRef: input.allotmentRef,
        note: input.note,
      },
      meta,
      input.yearId,
    );
    return true;
  } catch (e) {
    // Already on the register: nothing to add.
    if ((e as { status?: number }).status === 409) return false;
    throw e;
  }
}
