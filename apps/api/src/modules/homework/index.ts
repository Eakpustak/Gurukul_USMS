// Public API of homework — the ONLY file other modules may import (MODULES.md §5).
import type { Tx } from '../../platform/context.js';
import type { Db } from '../../platform/db/index.js';
import { fromDbDate, homeworkRepo } from './repo/homework.repo.js';

/**
 * Active homework a section was set on some IST days, by day (oldest set first). Used by the
 * class diary (optional with homework) to show "Homework set today" on a page.
 */
export async function homeworkSetOn(db: Db | Tx, sectionId: string, dates: string[]) {
  const out = new Map<string, Array<{ subjectName: string; title: string; dueOn: string }>>();
  if (!dates.length) return out;
  const rows = await homeworkRepo.setOn(db, sectionId, dates);
  for (const r of rows) {
    const day = fromDbDate(r.setOn);
    out.set(day, [
      ...(out.get(day) ?? []),
      { subjectName: r.subject.name, title: r.title, dueOn: fromDbDate(r.dueOn) },
    ]);
  }
  return out;
}
