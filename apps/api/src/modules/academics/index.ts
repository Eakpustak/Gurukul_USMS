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
    className: s.schoolClass.name,
    stream: s.schoolClass.stream,
    sortOrder: s.schoolClass.sortOrder,
    yearId: s.schoolClass.academicYearId,
  };
}

/** All classes of a year (ladder order) with their sections and subjects (by code). */
export async function listYearClasses(db: Db, academicYearId: string) {
  const rows = await academicsRepo.listClasses(db, academicYearId);
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    stream: c.stream,
    sortOrder: c.sortOrder,
    label: classLabel(c.name, c.stream),
    sections: c.sections.map((s) => ({ id: s.id, name: s.name })),
    subjects: c.subjects
      .map((x) => ({
        id: x.subject.id,
        code: x.subject.code,
        name: x.subject.name,
        isOptional: x.isOptional,
      }))
      .sort((a, b) => a.code.localeCompare(b.code)),
  }));
}

/** Subjects the section's class takes (empty if the section doesn't exist). */
export async function sectionSubjects(db: Db, sectionId: string) {
  const r = await academicsRepo.sectionSubjects(db, sectionId);
  return r?.schoolClass.subjects.map((x) => x.subject) ?? [];
}

/** One class with its label and academic year, or null if it doesn't exist. */
export async function getClass(db: Db, classId: string) {
  const c = await academicsRepo.findClass(db, classId);
  if (!c) return null;
  return {
    id: c.id,
    label: classLabel(c.name, c.stream),
    sortOrder: c.sortOrder,
    yearId: c.academicYearId,
  };
}
