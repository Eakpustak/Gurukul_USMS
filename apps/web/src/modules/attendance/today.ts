import { emptyCounts, type AttendanceCounts, type AttendanceDay } from '@usms/shared';

export interface TodayTile {
  /** Sections that have students (empty sections can't be marked, so they don't count). */
  total: number;
  marked: number;
  /** Not yet marked, in register order. */
  pending: { sectionId: string; label: string; students: number; canMark: boolean }[];
  /** Summed over marked sections. */
  counts: AttendanceCounts;
  /** Students in marked sections. */
  markedStudents: number;
}

/** Dashboard "Attendance today": how far the day's register has got. */
export function todayTile(d: AttendanceDay): TodayTile {
  const withStudents = d.sections.filter((s) => s.students > 0);
  const counts = emptyCounts();
  let markedStudents = 0;
  const pending: TodayTile['pending'] = [];
  for (const s of withStudents) {
    if (s.marked) {
      markedStudents += s.students;
      for (const k of Object.keys(counts) as (keyof AttendanceCounts)[])
        counts[k] += s.marked.counts[k];
    } else {
      pending.push({
        sectionId: s.sectionId,
        label: `${s.classLabel} · ${s.sectionName}`,
        students: s.students,
        canMark: s.canMark,
      });
    }
  }
  return {
    total: withStudents.length,
    marked: withStudents.length - pending.length,
    pending,
    counts,
    markedStudents,
  };
}
