// Public API of timetable — the ONLY file other modules may import (MODULES.md §5).
import { fromMinutes } from '@usms/shared';
import type { Db } from '../../platform/db/index.js';
import { listYearClasses } from '../academics/index.js';
import { academicYearOn } from '../core-settings/index.js';
import { staffOfUser } from '../staff/index.js';
import { coverRepo, fromDbDate } from './repo/cover.repo.js';
import { gridRepo } from './repo/grid.repo.js';
import { versionOn } from './services/versions.service.js';

export interface CoverTaken {
  id: string;
  date: string;
  periodName: string;
  start: string;
  end: string;
  subjectName: string;
  sections: string[];
  updatedAt: string;
}

/** Periods a signed-in teacher takes as a substitute, for their own events calendar. */
export async function coversTakenBy(
  db: Db,
  userId: string,
  from: string,
  to: string,
): Promise<CoverTaken[]> {
  const me = await staffOfUser(db, userId);
  if (!me) return [];
  return (await coverRepo.between(db, from, to))
    .filter((c) => c.substituteId === me.id)
    .map((c) => ({
      id: c.id,
      date: fromDbDate(c.date),
      periodName: c.periodName,
      start: fromMinutes(c.startMin),
      end: fromMinutes(c.endMin),
      subjectName: c.subjectName,
      sections: c.sections,
      updatedAt: c.updatedAt.toISOString(),
    }));
}

export interface TeacherPeriod {
  periodName: string;
  start: string;
  end: string;
  subjectName: string;
  group: string | null;
  sections: string[];
}

/**
 * A teacher's lessons on each of some days, from the timetable version in effect on that day
 * (days with no year or version give an empty list). The caller passes school days only. Used by
 * staff leave (optional with timetable) to show periods left uncovered.
 */
export async function teacherLessonsOn(
  db: Db,
  staffId: string,
  dates: string[],
): Promise<Map<string, TeacherPeriod[]>> {
  const out = new Map<string, TeacherPeriod[]>();
  const labels = new Map<string, Map<string, string>>();
  for (const date of dates) {
    const year = await academicYearOn(db, date);
    const version = year ? await versionOn(db, year.id, date) : null;
    if (!year || !version) {
      out.set(date, []);
      continue;
    }
    if (!labels.has(year.id)) {
      const m = new Map<string, string>();
      for (const c of await listYearClasses(db, year.id))
        for (const s of c.sections) m.set(s.id, `${c.label}-${s.name}`);
      labels.set(year.id, m);
    }
    const names = labels.get(year.id)!;
    const weekday = ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
    const rows = await gridRepo.ofTeacher(db, version.id, staffId, weekday);
    out.set(
      date,
      rows
        .map((l) => ({
          periodName: l.period.name,
          start: fromMinutes(l.period.startMin),
          end: fromMinutes(l.period.endMin),
          subjectName: l.subject.name,
          group: l.groupName,
          sections: l.sections.map((s) => names.get(s.sectionId) ?? 'Another section').sort(),
        }))
        .sort((a, b) => a.start.localeCompare(b.start)),
    );
  }
  return out;
}
