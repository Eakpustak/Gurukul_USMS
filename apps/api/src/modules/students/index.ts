// Public API of students — the ONLY file other modules may import (MODULES.md §5).
import type { PlatformContext } from '../../platform/context.js';
import { studentsService } from './services/students.service.js';

export type { RawRow } from './services/import-rows.js';

/** Bulk import of students: `plan` is a dry run, `commit` re-validates and writes. */
export function studentImports(ctx: PlatformContext) {
  const svc = studentsService(ctx);
  return { plan: svc.planImport, commit: svc.commitImport };
}
