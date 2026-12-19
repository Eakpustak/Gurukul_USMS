import type { Db } from '../../../platform/db/index.js';
import { listYearClasses } from '../../academics/index.js';
import { examsRepo, fromDbDate } from '../repo/exams.repo.js';

export interface PublishedExam {
  id: string;
  name: string;
  publishedAt: string;
  updatedAt: string;
  /** Classes with papers, in ladder order. */
  classes: Array<{
    id: string;
    label: string;
    sections: Array<{ id: string; name: string }>;
    papers: Array<{ date: string; startTime: string | null; subjectName: string }>;
  }>;
}

/** Published date sheets with papers from `from` to `to`, for the events calendar. */
export async function publishedExams(db: Db, from: string, to: string): Promise<PublishedExam[]> {
  const exams = await examsRepo.publishedBetween(db, from, to);
  const years = new Map<string, Awaited<ReturnType<typeof listYearClasses>>>();
  for (const e of exams)
    if (!years.has(e.academicYearId))
      years.set(e.academicYearId, await listYearClasses(db, e.academicYearId));
  return exams
    .map((e) => ({
      id: e.id,
      name: e.name,
      publishedAt: e.publishedAt!.toISOString(),
      updatedAt: e.updatedAt.toISOString(),
      classes: years
        .get(e.academicYearId)!
        .map((c) => ({
          id: c.id,
          label: c.label,
          sections: c.sections.map((s) => ({ id: s.id, name: s.name })),
          papers: e.papers
            .filter((p) => p.classId === c.id)
            .map((p) => ({
              date: fromDbDate(p.date),
              startTime: p.startTime,
              subjectName: p.subject.name,
            })),
        }))
        .filter((c) => c.papers.length),
    }))
    .filter((e) => e.classes.length);
}
