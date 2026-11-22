// Public API of academics — the ONLY file other modules may import (MODULES.md §5).
import { classLabel } from '@usms/shared';
import type { Db } from '../../platform/db/index.js';
import { academicsRepo } from './repo/academics.repo.js';

/** Section → its class label and academic year, or null if it doesn't exist. */
export async function getSectionPlacement(db: Db, sectionId: string) {
  const s = await academicsRepo.findSectionPlacement(db, sectionId);
  if (!s) return null;
  return {
    sectionId: s.id,
    sectionName: s.name,
    classId: s.schoolClass.id,
    classLabel: classLabel(s.schoolClass.name, s.schoolClass.stream),
    yearId: s.schoolClass.academicYearId,
  };
}
